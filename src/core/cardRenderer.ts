import { createDefaultFoilLayers, hexToRgba } from './foilStyles';
import {
  applyFoilLayersWithScratch,
  computeFoilSnapshotDims,
  paintFoilLayersOntoCanvas,
  type FoilSnapshotResult,
} from './foilCanvasRenderer';
import { resolveCardFontFamilies, resolveElementFontFamily } from './fontUtils';
import { drawCanvasIcon } from './iconLibrary';
import {
  layoutRichText,
  measureTokenWidth,
  parseMarkup,
  splitGraphemes,
  type LayoutLine,
  type MarkupToken,
  type TextMeasurer,
} from './markupParser';
import {
  getWcagContrastRatio,
  groupOverlaysByBaseLayer,
  resolveCardFormatSpec,
  resolveRarityVisual,
  rgbaFromHexAndOpacity,
  scaleColorAlpha,
} from './presets';
import { drawProceduralArt } from './proceduralArt';
import {
  computeLayout,
  computeOverlayBaseGeometry,
  computeOverlayDrawRect,
  computeSafeAreaRect,
  computeTitleTextInsets,
  getElementResizeBounds,
} from './cardLayout';
import {
  backgroundCache,
  clearRendererCaches,
  getMeasureContext,
  getProceduralCacheStats,
  MAX_BG_CACHE_BYTES,
  MAX_CACHE_ENTRIES,
  MAX_TEXT_LAYOUT_CACHE,
  proceduralCache,
  safeDrawImage,
  setBoundedCache,
  textLayoutCache,
} from './rendererCache';
import {
  alignedX,
  buildCanvasFont,
  ensureLegibleOnDark,
  getContrastInk,
  hasReadableContrast,
  isLightHexColor,
  isRtlDominantText,
  paintStyledText,
  resolveBgRgba,
  resolveBorderRgba,
  resolveEffectiveTextEffect,
  resolveTextRgba,
  RTL_CHAR_RE,
  safeColorHex,
  shadeHex,
  toLowInkCardState,
  traceChamferRect,
  traceRoundedRect,
  drawSteppedRectStroke,
  type ResolvedTextEffect,
} from './rendererPrimitives';
import { applyMediaTransformToCanvas, clampMediaScale } from './transformUtils';
import type {
  CardFormatSpec,
  CardState,
  FoilLayerConfig,
  FoilMode,
  FoilTiltState,
  ImageOverlayLayer,
  InlineIconKey,
  LayerId,
  LayoutMetrics,
  PresetId,
  Rect,
  RenderCardOptions,
  RenderCardResult,
  TextAlign,
} from './types';

export type { LayoutMetrics, Rect } from './types';
export type { FoilSnapshotResult, ResolvedTextEffect };
export {
  clearRendererCaches,
  computeLayout,
  computeOverlayDrawRect,
  computeSafeAreaRect,
  getElementResizeBounds,
  getProceduralCacheStats,
  paintFoilLayersOntoCanvas,
  resolveEffectiveTextEffect,
  setBoundedCache,
  toLowInkCardState,
};

interface RenderRuntimeContext {
  spec: CardFormatSpec;
  safeRect: Rect | null;
  previewScale: number;
  isExport: boolean;
  artworkError: boolean;
  artworkLoading: boolean;
  fontsVersion: number;
  lowInk: boolean;
}

/**
 * Deterministic High-DPI HTML5 Canvas 2D card renderer.
 * Renders the exact same layout for both live preview and full 300 DPI PNG export.
 */
export function renderCardToCanvas(
  canvas: HTMLCanvasElement,
  card: CardState,
  options: RenderCardOptions
): RenderCardResult {
  const lowInk = Boolean(options.lowInk);
  const effectiveCard = lowInk ? toLowInkCardState(card) : card;
  const layout = options.layout ?? computeLayout(effectiveCard, options.includeBleed);
  const rawW = options.targetWidth;
  const rawH = options.targetHeight;
  const hasTargetW = typeof rawW === 'number' && Number.isFinite(rawW) && rawW > 0;
  const hasTargetH = typeof rawH === 'number' && Number.isFinite(rawH) && rawH > 0;
  const targetW = hasTargetW
    ? Math.max(1, Math.round(rawW))
    : hasTargetH
      ? Math.max(1, Math.round(rawH * (layout.totalW / Math.max(1, layout.totalH))))
      : layout.totalW;
  const targetH = hasTargetH
    ? Math.max(1, Math.round(rawH))
    : hasTargetW
      ? Math.max(1, Math.round(rawW * (layout.totalH / Math.max(1, layout.totalW))))
      : layout.totalH;

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    if (options.isExport) {
      throw new Error('CANVAS_CONTEXT_UNAVAILABLE');
    }
    return { textOverflowed: false, bodyFontSize: 20, truncatedFields: [] };
  }

  const result: RenderCardResult = {
    textOverflowed: false,
    bodyFontSize: 20,
    truncatedFields: [],
  };

  const cardSpec = resolveCardFormatSpec(
    effectiveCard.format,
    effectiveCard.customSize,
    effectiveCard.bleedPreset
  );
  const clipSafe = options.clipToSafeArea ?? !options.includeBleed;
  const safeRect = clipSafe ? computeSafeAreaRect(layout, cardSpec) : null;

  const runtime: RenderRuntimeContext = {
    spec: cardSpec,
    safeRect,
    isExport: Boolean(options.isExport),
    previewScale: options.isExport ? 1 : Math.min(1, targetW / layout.totalW),
    artworkError: Boolean(options.artworkError),
    artworkLoading: Boolean(options.artworkLoading),
    fontsVersion: options.fontsVersion ?? 0,
    lowInk,
  };

  ctx.save();
  try {
    ctx.clearRect(0, 0, targetW, targetH);

    const scaleX = targetW / layout.totalW;
    const scaleY = targetH / layout.totalH;
    ctx.scale(scaleX, scaleY);

    const frameLayerVisible = effectiveCard.layers.some((l) => l.id === 'frame' && l.visible);
    const suppressPresetArtShape = Boolean(
      frameLayerVisible &&
        effectiveCard.customFrame?.enabled &&
        effectiveCard.customFrame.hidePresetFrame &&
        options.customFrameImage &&
        options.customFrameImage.complete &&
        options.customFrameImage.naturalWidth > 0 &&
        options.customFrameImage.naturalHeight > 0
    );

    const overlaysByLayer = groupOverlaysByBaseLayer(
      effectiveCard.overlays ?? [],
      effectiveCard.layers.length
    );
    const artworkLayerVisible = effectiveCard.layers.some((l) => l.id === 'artwork' && l.visible);

    for (let layerIdx = 0; layerIdx < effectiveCard.layers.length; layerIdx++) {
      const layer = effectiveCard.layers[layerIdx];
      if (layer.visible) {
        const shouldClipLayer =
          safeRect !== null && layer.id !== 'background' && layer.id !== 'frame';
        if (shouldClipLayer) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(safeRect.x, safeRect.y, safeRect.w, safeRect.h);
          ctx.clip();
          renderLayer(ctx, layer.id, effectiveCard, layout, options, runtime, result);
          ctx.restore();
        } else {
          renderLayer(ctx, layer.id, effectiveCard, layout, options, runtime, result);
        }
      }
      const layerOverlays = overlaysByLayer.get(layerIdx + 1) ?? [];
      for (const ov of layerOverlays) {
        if (!ov.visible) continue;
        if (ov.clipToArtBox && !artworkLayerVisible) continue;
        const overlayImg =
          options.overlayImages && Object.prototype.hasOwnProperty.call(options.overlayImages, ov.id)
            ? options.overlayImages[ov.id]
            : undefined;
        drawSingleImageOverlay(
          ctx,
          ov,
          overlayImg,
          layout,
          effectiveCard.preset,
          suppressPresetArtShape,
          ov.clipToArtBox,
          safeRect,
          lowInk
        );
      }
    }
  } finally {
    ctx.restore();
  }
  return result;
}

function recordTruncation(result: RenderCardResult, field: string): void {
  if (!result.truncatedFields.includes(field)) {
    result.truncatedFields.push(field);
  }
}

function getTextEffectClipPad(
  effect: ResolvedTextEffect | null | undefined,
  u: number,
  basePadX: number,
  basePadY = basePadX
): { left: number; right: number; top: number; bottom: number } {
  if (!effect) {
    return { left: basePadX, right: basePadX, top: basePadY, bottom: basePadY };
  }
  const strokePad = effect.strokeWidth > 0 ? effect.strokeWidth * u + 2 * u : 0;
  const blurPad = effect.shadowOpacity > 0 ? effect.shadowBlur * u * 1.5 : 0;
  const offX = effect.shadowOpacity > 0 ? effect.shadowOffsetX * u : 0;
  const offY = effect.shadowOpacity > 0 ? effect.shadowOffsetY * u : 0;
  return {
    left: Math.max(basePadX, strokePad + blurPad + Math.max(0, -offX)),
    right: Math.max(basePadX, strokePad + blurPad + Math.max(0, offX)),
    top: Math.max(basePadY, strokePad + blurPad + Math.max(0, -offY)),
    bottom: Math.max(basePadY, strokePad + blurPad + Math.max(0, offY)),
  };
}

function renderLayer(
  ctx: CanvasRenderingContext2D,
  layerId: LayerId,
  card: CardState,
  m: LayoutMetrics,
  options: RenderCardOptions,
  runtime: RenderRuntimeContext,
  result: RenderCardResult
): void {
  switch (layerId) {
    case 'background':
      drawBackgroundLayer(ctx, card, m, runtime);
      break;
    case 'artwork': {
      const frameLayerVisible = card.layers.some((l) => l.id === 'frame' && l.visible);
      const hasLoadedCustomFrame = Boolean(
        frameLayerVisible &&
          card.customFrame?.enabled &&
          options.customFrameImage &&
          options.customFrameImage.complete &&
          options.customFrameImage.naturalWidth > 0 &&
          options.customFrameImage.naturalHeight > 0
      );
      drawArtworkLayer(
        ctx,
        card,
        m,
        options.customImage ?? null,
        runtime,
        hasLoadedCustomFrame
      );
      break;
    }
    case 'frame':
      drawFrameLayer(
        ctx,
        card,
        m,
        options.customFrameImage ?? null,
        result,
        runtime.lowInk,
        runtime.spec,
        runtime.safeRect
      );
      break;
    case 'title':
      drawTitleLayer(ctx, card, m, result, runtime.lowInk);
      break;
    case 'cost':
      if (card.style.showCostBadge) {
        drawCostLayer(ctx, card, m, result, runtime.lowInk);
      }
      break;
    case 'body':
      drawBodyLayer(ctx, card, m, result, runtime, options.customIconImages ?? {});
      break;
    case 'stats':
      drawStatsFooterLayer(ctx, card, m, result, runtime.lowInk);
      break;
  }
}

/* ============================================================================
 * 1. BACKGROUND LAYER (Preview-quantized cache; 1:1 300 DPI during export)
 * ============================================================================ */
function drawBackgroundLayer(
  ctx: CanvasRenderingContext2D,
  card: CardState,
  m: LayoutMetrics,
  runtime: RenderRuntimeContext
): void {
  if (runtime.lowInk) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, m.totalW, m.totalH);
    return;
  }
  if (runtime.isExport || typeof document === 'undefined') {
    paintBackground(ctx, card, m);
    return;
  }

  const { backgroundColor, accentColor, frameColor } = card.style;
  const bgOv = card.style.elementStyles?.background;
  const frameOv = card.style.elementStyles?.frame;
  const activeRarity = card.style.showRarityBadge
    ? resolveRarityVisual(card.content.rarity, card.customRarities)
    : null;
  const rarityKey = card.preset === 'scifi' ? (activeRarity?.border ?? 'none') : 'any';
  const cacheScale = Math.max(0.25, Math.min(1, Math.round(runtime.previewScale * 20) / 20));
  const cw = Math.max(1, Math.round(m.totalW * cacheScale));
  const ch = Math.max(1, Math.round(m.totalH * cacheScale));
  const cacheKey = `${card.format}|${card.preset}|${m.tw}x${m.th}|${cw}x${ch}|${m.ox},${m.oy}|${backgroundColor}:${card.style.backgroundOpacity ?? 100}|${accentColor}:${card.style.accentOpacity ?? 100}|${frameColor}:${card.style.frameOpacity ?? 100}|${bgOv?.bgColor ?? ''}:${bgOv?.bgOpacity ?? ''}|${frameOv?.borderColor ?? ''}:${frameOv?.borderOpacity ?? ''}|${rarityKey}`;

  const cached = backgroundCache.get(cacheKey);
  if (cached) {
    backgroundCache.delete(cacheKey);
    backgroundCache.set(cacheKey, cached);
    ctx.drawImage(cached, 0, 0, m.totalW, m.totalH);
    return;
  }

  const offscreen = document.createElement('canvas');
  offscreen.width = cw;
  offscreen.height = ch;
  const octx = offscreen.getContext('2d');
  if (octx) {
    octx.save();
    octx.scale(cw / m.totalW, ch / m.totalH);
    paintBackground(octx, card, m);
    octx.restore();
    setBoundedCache(backgroundCache, cacheKey, offscreen, MAX_CACHE_ENTRIES, MAX_BG_CACHE_BYTES);
    ctx.drawImage(offscreen, 0, 0, m.totalW, m.totalH);
    return;
  }
  offscreen.width = 0;
  offscreen.height = 0;

  paintBackground(ctx, card, m);
}

function paintBackground(
  ctx: CanvasRenderingContext2D,
  card: CardState,
  m: LayoutMetrics
): void {
  const { backgroundColor, accentColor, frameColor } = card.style;
  const bgFill = resolveBgRgba(
    card,
    'background',
    backgroundColor,
    card.style.backgroundOpacity,
    1
  );
  const accentRgba = (alpha = 1) =>
    rgbaFromHexAndOpacity(accentColor, card.style.accentOpacity, alpha);
  const frameRgba = (alpha = 1) =>
    resolveBorderRgba(card, 'frame', frameColor, card.style.frameOpacity, alpha);
  const rarity = card.style.showRarityBadge
    ? resolveRarityVisual(card.content.rarity, card.customRarities)
    : null;

  ctx.save();
  ctx.fillStyle = bgFill;
  ctx.fillRect(0, 0, m.totalW, m.totalH);

  if (card.preset === 'tcg') {
    const grad = ctx.createRadialGradient(
      m.ox + m.tw * 0.5,
      m.oy + m.th * 0.35,
      Math.min(m.tw, m.th) * 0.1,
      m.ox + m.tw * 0.5,
      m.oy + m.th * 0.5,
      Math.hypot(m.tw * 0.5, m.th * 0.65)
    );
    grad.addColorStop(0, accentRgba(0.22));
    grad.addColorStop(0.55, frameRgba(0.35));
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, m.totalW, m.totalH);

    ctx.strokeStyle = accentRgba(0.08);
    ctx.lineWidth = 1.5 * m.u;
    const step = Math.max(16, 48 * m.u);
    const minK = Math.floor((-m.ox - m.totalH) / step);
    const maxK = Math.ceil((m.totalW - m.ox + m.totalH) / step);
    ctx.beginPath();
    for (let k = minK; k <= maxK; k++) {
      const xAtOy = m.ox + k * step;
      const x1Top = xAtOy - m.oy;
      ctx.moveTo(x1Top, 0);
      ctx.lineTo(x1Top + m.totalH, m.totalH);
      const x2Top = xAtOy + m.oy;
      ctx.moveTo(x2Top, 0);
      ctx.lineTo(x2Top - m.totalH, m.totalH);
    }
    ctx.stroke();
  } else if (card.preset === 'pixel') {
    const cell = Math.max(6, Math.round(10 * m.u));
    ctx.fillStyle = accentRgba(0.12);
    const startCol = Math.floor(-m.ox / cell);
    const endCol = Math.ceil((m.totalW - m.ox) / cell);
    const startRow = Math.floor(-m.oy / cell);
    const endRow = Math.ceil((m.totalH - m.oy) / cell);
    ctx.beginPath();
    for (let row = startRow; row < endRow; row++) {
      const y = m.oy + row * cell;
      if (y >= m.oy + m.th * 0.18 && y <= m.oy + m.th * 0.86) continue;
      for (let col = startCol; col < endCol; col++) {
        if (((col + row) & 1) === 0) {
          ctx.rect(m.ox + col * cell, y, cell, cell);
        }
      }
    }
    ctx.fill();
  } else if (card.preset === 'zine') {
    ctx.fillStyle = accentRgba(0.18);
    ctx.fillRect(0, m.oy + m.th * 0.54, m.totalW, m.totalH - (m.oy + m.th * 0.54));

    ctx.fillStyle = 'rgba(0, 0, 0, 0.09)';
    const dotStep = Math.max(10, 18 * m.u, Math.max(m.tw, m.th) / 72);
    const dotSize = Math.max(1.5, 3 * m.u);
    const startCol = Math.floor(-m.ox / dotStep - 0.5);
    const endCol = Math.ceil((m.totalW - m.ox) / dotStep);
    const startRow = Math.floor(-m.oy / dotStep - 0.5);
    const endRow = Math.ceil((m.totalH - m.oy) / dotStep);
    ctx.beginPath();
    for (let row = startRow; row < endRow; row++) {
      const y = m.oy + (row + 0.5) * dotStep;
      for (let col = startCol; col < endCol; col++) {
        ctx.rect(m.ox + (col + 0.5) * dotStep, y, dotSize, dotSize);
      }
    }
    ctx.fill();
  } else if (card.preset === 'scifi') {
    ctx.strokeStyle = accentRgba(0.09);
    ctx.lineWidth = 1.2 * m.u;
    const grid = Math.max(12, 34 * m.u);
    const startX = m.ox + Math.floor(-m.ox / grid) * grid;
    const startY = m.oy + Math.floor(-m.oy / grid) * grid;
    ctx.beginPath();
    for (let x = startX; x < m.totalW; x += grid) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, m.totalH);
    }
    for (let y = startY; y < m.totalH; y += grid) {
      ctx.moveTo(0, y);
      ctx.lineTo(m.totalW, y);
    }
    ctx.stroke();
    if (rarity) {
      const glow = ctx.createRadialGradient(
        m.ox + m.tw * 0.85,
        m.oy + m.th * 0.12,
        10,
        m.ox + m.tw * 0.85,
        m.oy + m.th * 0.12,
        m.tw * 0.6
      );
      glow.addColorStop(0, hexToRgba(rarity.border, 0.25));
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, m.totalW, m.totalH);
    }
  } else if (card.preset === 'noir') {
    const vig = ctx.createRadialGradient(
      m.ox + m.tw * 0.5,
      m.oy + m.th * 0.35,
      Math.min(m.tw, m.th) * 0.12,
      m.ox + m.tw * 0.5,
      m.oy + m.th * 0.5,
      Math.hypot(m.tw * 0.5, m.th * 0.65)
    );
    vig.addColorStop(0, frameRgba(0.28));
    vig.addColorStop(0.6, accentRgba(0.08));
    vig.addColorStop(1, 'rgba(0,0,0,0.62)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, m.totalW, m.totalH);
  } else if (card.preset === 'minimal') {
    ctx.fillStyle = accentRgba(0.1);
    ctx.fillRect(0, 0, m.totalW, m.oy + m.th * 0.18);
  }

  ctx.restore();
}


/* ============================================================================
 * 2. ARTWORK LAYER (Procedural Built-In Art + Custom Image + Multi-Overlays)
 * ============================================================================ */
function clipToArtBoxShape(
  ctx: CanvasRenderingContext2D,
  preset: PresetId,
  m: LayoutMetrics,
  suppressPresetArtShape: boolean
): void {
  const { artRect } = m;
  if (!suppressPresetArtShape && preset === 'scifi') {
    traceChamferRect(ctx, artRect.x, artRect.y, artRect.w, artRect.h, 20 * m.u);
    ctx.clip();
  } else if (!suppressPresetArtShape && preset === 'tcg') {
    traceRoundedRect(ctx, artRect.x, artRect.y, artRect.w, artRect.h, 8 * m.u);
    ctx.clip();
  } else if (!suppressPresetArtShape && preset === 'minimal') {
    traceRoundedRect(ctx, artRect.x, artRect.y, artRect.w, artRect.h, 12 * m.u);
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(artRect.x, artRect.y, artRect.w, artRect.h);
    ctx.clip();
  }
}

function drawSingleImageOverlay(
  ctx: CanvasRenderingContext2D,
  overlay: ImageOverlayLayer,
  img: HTMLImageElement | undefined,
  m: LayoutMetrics,
  preset: PresetId = 'tcg',
  suppressPresetArtShape = false,
  applyArtClip = false,
  safeClipRect: Rect | null = null,
  lowInk = false
): void {
  if (
    !overlay.visible ||
    !img ||
    !img.complete ||
    img.naturalWidth === 0 ||
    img.naturalHeight === 0
  ) {
    return;
  }
  const { cx, cy, baseW, baseH } = computeOverlayBaseGeometry(
    overlay,
    m,
    img.naturalWidth,
    img.naturalHeight
  );

  ctx.save();
  if (safeClipRect) {
    ctx.beginPath();
    ctx.rect(safeClipRect.x, safeClipRect.y, safeClipRect.w, safeClipRect.h);
    ctx.clip();
  }
  if (applyArtClip) {
    clipToArtBoxShape(ctx, preset, m, suppressPresetArtShape);
  }
  const rawOpacity = Number.isFinite(overlay.opacity) ? overlay.opacity : 100;
  ctx.globalAlpha = Math.max(0, Math.min(1, rawOpacity / 100)) * (lowInk ? 0.32 : 1);
  ctx.globalCompositeOperation = lowInk ? 'source-over' : overlay.blendMode || 'source-over';
  if (lowInk && 'filter' in ctx) {
    ctx.filter = 'grayscale(100%) contrast(115%)';
  }
  applyMediaTransformToCanvas(ctx, cx, cy, {
    scale: overlay.scale,
    scaleX: overlay.scaleX ?? overlay.scale,
    scaleY: overlay.scaleY ?? overlay.scale,
    rotation: overlay.rotation,
    flipX: overlay.flipX,
    flipY: overlay.flipY,
  });
  safeDrawImage(ctx, img, -baseW * 0.5, -baseH * 0.5, baseW, baseH);
  ctx.restore();
}

function drawArtworkLayer(
  ctx: CanvasRenderingContext2D,
  card: CardState,
  m: LayoutMetrics,
  customImage: HTMLImageElement | null,
  runtime: RenderRuntimeContext,
  hasLoadedCustomFrame: boolean
): void {
  const { artRect } = m;
  const { mode, proceduralId, fit, zoom, panX, panY } = card.artwork;
  const suppressPresetArtShape = Boolean(hasLoadedCustomFrame && card.customFrame.hidePresetFrame);

  ctx.save();
  clipToArtBoxShape(ctx, card.preset, m, suppressPresetArtShape);

  const artElemStyle = card.style.elementStyles?.artwork;
  const backdrop =
    card.artwork.backdrop ??
    (card.preset === 'zine' || card.preset === 'minimal' ? 'light' : 'dark');
  if (artElemStyle?.bgColor || artElemStyle?.bgOpacity !== undefined) {
    const fallbackBackdropHex = backdrop === 'light' ? '#FFFFFF' : '#0D1117';
    const fallbackAlpha = backdrop === 'transparent' && !artElemStyle?.bgColor ? 0 : 1;
    if (fallbackAlpha > 0 || artElemStyle?.bgColor) {
      ctx.fillStyle = resolveBgRgba(
        card,
        'artwork',
        fallbackBackdropHex,
        artElemStyle?.bgOpacity ?? 100,
        1
      );
      ctx.fillRect(artRect.x, artRect.y, artRect.w, artRect.h);
    }
  } else if (backdrop === 'dark') {
    ctx.fillStyle = '#0D1117';
    ctx.fillRect(artRect.x, artRect.y, artRect.w, artRect.h);
  } else if (backdrop === 'light') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(artRect.x, artRect.y, artRect.w, artRect.h);
  }

  const artScaleX = clampMediaScale(card.artwork.scaleX ?? zoom, 100);
  const artScaleY = clampMediaScale(card.artwork.scaleY ?? zoom, 100);
  const scaleFactor = Math.max(artScaleX, artScaleY) / 100;
  const safePanX = Number.isFinite(panX) ? panX : 0;
  const safePanY = Number.isFinite(panY) ? panY : 0;
  const offsetX = (safePanX / 100) * artRect.w * 0.5;
  const offsetY = (safePanY / 100) * artRect.h * 0.5;
  const artworkTransform = {
    scale: zoom,
    scaleX: artScaleX,
    scaleY: artScaleY,
    rotation: card.artwork.rotation ?? 0,
    flipX: Boolean(card.artwork.flipX),
    flipY: Boolean(card.artwork.flipY),
  };
  const artOpacity =
    typeof card.artwork.opacity === 'number' && Number.isFinite(card.artwork.opacity)
      ? Math.max(0, Math.min(1, card.artwork.opacity / 100))
      : 1;

  if (mode === 'custom' && runtime.artworkError) {
    drawArtworkStatusCard(
      ctx,
      artRect,
      'IMAGE DECODE ERROR',
      card.artwork.customFileName || 'Unsupported or corrupt image file',
      '#FF2E93',
      m.u
    );
  } else if (
    mode === 'custom' &&
    customImage &&
    customImage.complete &&
    customImage.naturalWidth > 0 &&
    customImage.naturalHeight > 0
  ) {
    const imgW = customImage.naturalWidth;
    const imgH = customImage.naturalHeight;
    const baseScale =
      fit === 'cover'
        ? Math.max(artRect.w / imgW, artRect.h / imgH)
        : Math.min(artRect.w / imgW, artRect.h / imgH);

    const baseW = imgW * baseScale;
    const baseH = imgH * baseScale;
    const cx = artRect.x + artRect.w * 0.5 + offsetX;
    const cy = artRect.y + artRect.h * 0.5 + offsetY;

    ctx.save();
    ctx.globalAlpha *= artOpacity * (runtime.lowInk ? 0.28 : 1);
    if (runtime.lowInk && 'filter' in ctx) {
      ctx.filter = 'grayscale(100%) contrast(115%)';
    }
    applyMediaTransformToCanvas(ctx, cx, cy, artworkTransform);
    safeDrawImage(ctx, customImage, -baseW * 0.5, -baseH * 0.5, baseW, baseH);
    ctx.restore();
  } else if (mode === 'custom' && (runtime.artworkLoading || card.artwork.customDataUrl)) {
    drawArtworkStatusCard(
      ctx,
      artRect,
      'LOADING ARTWORK...',
      card.artwork.customFileName || '',
      '#FFE600',
      m.u
    );
  } else {
    const baseW = artRect.w;
    const baseH = artRect.h;
    const cx = artRect.x + artRect.w * 0.5 + offsetX;
    const cy = artRect.y + artRect.h * 0.5 + offsetY;

    ctx.save();
    ctx.globalAlpha *= artOpacity * (runtime.lowInk ? 0.28 : 1);
    if (runtime.lowInk && 'filter' in ctx) {
      ctx.filter = 'grayscale(100%) contrast(115%)';
    }
    applyMediaTransformToCanvas(ctx, cx, cy, artworkTransform);
    drawCachedProceduralArt(
      ctx,
      proceduralId,
      baseW,
      baseH,
      -baseW * 0.5,
      -baseH * 0.5,
      baseW,
      baseH,
      runtime.isExport,
      scaleFactor
    );
    ctx.restore();
  }

  if (!runtime.lowInk && !suppressPresetArtShape && card.preset === 'tcg' && backdrop === 'dark') {
    const innerShadow = ctx.createLinearGradient(
      artRect.x,
      artRect.y,
      artRect.x,
      artRect.y + artRect.h
    );
    innerShadow.addColorStop(0, 'rgba(0,0,0,0.32)');
    innerShadow.addColorStop(0.12, 'rgba(0,0,0,0)');
    innerShadow.addColorStop(0.86, 'rgba(0,0,0,0)');
    innerShadow.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = innerShadow;
    ctx.fillRect(artRect.x, artRect.y, artRect.w, artRect.h);
  }

  ctx.restore();
}

function drawArtworkStatusCard(
  ctx: CanvasRenderingContext2D,
  artRect: Rect,
  heading: string,
  detail: string,
  badgeColor: string,
  u: number
): void {
  ctx.fillStyle = '#111827';
  ctx.fillRect(artRect.x, artRect.y, artRect.w, artRect.h);

  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = Math.max(2, 6 * u);
  const step = Math.max(4, 28 * u);
  ctx.beginPath();
  for (let d = -artRect.h; d < artRect.w + artRect.h; d += step) {
    ctx.moveTo(artRect.x + d, artRect.y);
    ctx.lineTo(artRect.x + d - artRect.h, artRect.y + artRect.h);
  }
  ctx.stroke();

  const cx = artRect.x + artRect.w * 0.5;
  const cy = artRect.y + artRect.h * 0.5;
  const boxW = Math.min(artRect.w * 0.82, 420 * u);
  const boxH = Math.min(74 * u, Math.max(24, artRect.h - 8));
  ctx.fillStyle = badgeColor;
  ctx.fillRect(cx - boxW * 0.5, cy - boxH * 0.5, boxW, boxH);
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = Math.max(2, 3.5 * u);
  ctx.strokeRect(cx - boxW * 0.5, cy - boxH * 0.5, boxW, boxH);

  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const headFont = Math.max(9, Math.min(Math.round(boxH * 0.34), Math.round(18 * u)));
  ctx.font = `700 ${headFont}px "Space Mono", monospace`;
  ctx.fillText(heading, cx, detail ? cy - boxH * 0.16 : cy, Math.max(8, boxW - 20 * u));
  if (detail) {
    const detFont = Math.max(7, Math.min(Math.round(boxH * 0.24), Math.round(13 * u)));
    ctx.font = `700 ${detFont}px "Space Mono", monospace`;
    ctx.fillText(detail, cx, cy + boxH * 0.2, Math.max(8, boxW - 20 * u));
  }
}

/**
 * Caches procedural artwork keyed by quantized `artRect` dimensions so dragging
 * Border Width / Art Height / Zoom / Pan sliders hits the cache smoothly.
 */
function drawCachedProceduralArt(
  ctx: CanvasRenderingContext2D,
  artId: CardState['artwork']['proceduralId'],
  baseW: number,
  baseH: number,
  dx: number,
  dy: number,
  drawW: number,
  drawH: number,
  isExport: boolean,
  zoomFactor = 1
): void {
  const isPixelArt = artId === 'ironclad-golem';
  const safeBaseW = Math.max(1, baseW);
  const safeBaseH = Math.max(1, baseH);
  if (isExport || typeof document === 'undefined') {
    ctx.save();
    if (isPixelArt) ctx.imageSmoothingEnabled = false;
    ctx.translate(dx, dy);
    ctx.scale(drawW / safeBaseW, drawH / safeBaseH);
    drawProceduralArt(ctx, artId, 0, 0, safeBaseW, safeBaseH);
    ctx.restore();
    return;
  }

  const maxCacheSide = 896;
  const desiredW = Math.max(1, safeBaseW * Math.max(1, zoomFactor));
  const desiredH = Math.max(1, safeBaseH * Math.max(1, zoomFactor));
  const maxBase = Math.max(1, desiredW, desiredH);
  const bucketStep = 128;
  const longSide = Math.min(
    maxCacheSide,
    Math.max(bucketStep, Math.ceil(Math.min(maxBase, maxCacheSide) / bucketStep) * bucketStep)
  );
  const cw =
    safeBaseW >= safeBaseH
      ? longSide
      : Math.max(1, Math.round((longSide * safeBaseW) / Math.max(1, safeBaseH)));
  const ch =
    safeBaseH > safeBaseW
      ? longSide
      : Math.max(1, Math.round((longSide * safeBaseH) / Math.max(1, safeBaseW)));

  const qBaseW = Math.max(16, Math.round(safeBaseW / 16) * 16);
  const qBaseH = Math.max(16, Math.round(safeBaseH / 16) * 16);
  const key = `${artId}|${qBaseW}x${qBaseH}|${cw}x${ch}`;
  const cached = proceduralCache.get(key);
  if (cached) {
    proceduralCache.delete(key);
    proceduralCache.set(key, cached);
    const prevSmooth = ctx.imageSmoothingEnabled;
    if (isPixelArt) ctx.imageSmoothingEnabled = false;
    ctx.drawImage(cached, dx, dy, drawW, drawH);
    ctx.imageSmoothingEnabled = prevSmooth;
    return;
  }

  const offscreen = document.createElement('canvas');
  offscreen.width = cw;
  offscreen.height = ch;
  const octx = offscreen.getContext('2d');
  if (octx) {
    octx.save();
    octx.scale(cw / safeBaseW, ch / safeBaseH);
    drawProceduralArt(octx, artId, 0, 0, safeBaseW, safeBaseH);
    octx.restore();
    setBoundedCache(proceduralCache, key, offscreen, MAX_CACHE_ENTRIES, 24 * 1024 * 1024);
    const prevSmooth = ctx.imageSmoothingEnabled;
    if (isPixelArt) ctx.imageSmoothingEnabled = false;
    ctx.drawImage(offscreen, dx, dy, drawW, drawH);
    ctx.imageSmoothingEnabled = prevSmooth;
    return;
  }
  offscreen.width = 0;
  offscreen.height = 0;

  ctx.save();
  ctx.translate(dx, dy);
  ctx.scale(drawW / safeBaseW, drawH / safeBaseH);
  drawProceduralArt(ctx, artId, 0, 0, safeBaseW, safeBaseH);
  ctx.restore();
}

/* ============================================================================
 * 3. FRAME & BORDER LAYER (Outer stroke strictly bounded inside Trim edge)
 * ============================================================================ */
function drawCustomFrameImage(
  ctx: CanvasRenderingContext2D,
  card: CardState,
  m: LayoutMetrics,
  customFrameImage: HTMLImageElement,
  spec: CardFormatSpec,
  lowInk = false
): void {
  const cf = card.customFrame;
  const bleedPadX = (spec.bleedWidthPx - m.tw) / 2;
  const bleedPadY = (spec.bleedHeightPx - m.th) / 2;
  const targetX = cf.scaleToBleed ? m.ox - bleedPadX : m.ox;
  const targetY = cf.scaleToBleed ? m.oy - bleedPadY : m.oy;
  const targetW = cf.scaleToBleed ? spec.bleedWidthPx : m.tw;
  const targetH = cf.scaleToBleed ? spec.bleedHeightPx : m.th;
  const rawWPct = Number.isFinite(cf.widthPct) ? cf.widthPct! : 100;
  const rawHPct = Number.isFinite(cf.heightPct) ? cf.heightPct! : 100;
  const rawOpacity = Number.isFinite(cf.opacity) ? cf.opacity : 100;
  const scaleWPct = Math.max(50, Math.min(150, rawWPct)) / 100;
  const scaleHPct = Math.max(50, Math.min(150, rawHPct)) / 100;
  const boxW = targetW * scaleWPct;
  const boxH = targetH * scaleHPct;
  const boxX = targetX + (targetW - boxW) * 0.5;
  const boxY = targetY + (targetH - boxH) * 0.5;
  const imgW = customFrameImage.naturalWidth;
  const imgH = customFrameImage.naturalHeight;
  if (imgW <= 0 || imgH <= 0) return;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, rawOpacity / 100)) * (lowInk ? 0.55 : 1);
  if (lowInk && 'filter' in ctx) {
    ctx.filter = 'grayscale(100%) contrast(115%)';
  }
  const boundX = cf.scaleToBleed ? 0 : m.ox;
  const boundY = cf.scaleToBleed ? 0 : m.oy;
  const boundW = cf.scaleToBleed ? m.totalW : m.tw;
  const boundH = cf.scaleToBleed ? m.totalH : m.th;
  const clipLeft = Math.max(boundX, boxX);
  const clipTop = Math.max(boundY, boxY);
  const clipRight = Math.min(boundX + boundW, boxX + boxW);
  const clipBottom = Math.min(boundY + boundH, boxY + boxH);
  ctx.beginPath();
  ctx.rect(clipLeft, clipTop, Math.max(0, clipRight - clipLeft), Math.max(0, clipBottom - clipTop));
  ctx.clip();

  if (cf.fit === 'stretch') {
    safeDrawImage(ctx, customFrameImage, boxX, boxY, boxW, boxH);
  } else {
    const scale =
      cf.fit === 'cover'
        ? Math.max(boxW / imgW, boxH / imgH)
        : Math.min(boxW / imgW, boxH / imgH);
    const dw = imgW * scale;
    const dh = imgH * scale;
    safeDrawImage(
      ctx,
      customFrameImage,
      boxX + (boxW - dw) * 0.5,
      boxY + (boxH - dh) * 0.5,
      dw,
      dh
    );
  }
  ctx.restore();
}

function drawFrameLayer(
  ctx: CanvasRenderingContext2D,
  card: CardState,
  m: LayoutMetrics,
  customFrameImage: HTMLImageElement | null,
  result: RenderCardResult,
  lowInk = false,
  spec?: CardFormatSpec,
  safeRect: Rect | null = null
): void {
  const resolvedSpec =
    spec ?? resolveCardFormatSpec(card.format, card.customSize, card.bleedPreset);
  const { frameColor: rawFrameColor, accentColor: rawAccentColor } = card.style;
  const frameColor = resolveBorderRgba(
    card,
    'frame',
    rawFrameColor,
    card.style.frameOpacity,
    1
  );
  const accentColor = rgbaFromHexAndOpacity(rawAccentColor, card.style.accentOpacity, 1);
  const rarStyle = card.style.elementStyles?.rarity;
  const rarity = card.style.showRarityBadge
    ? resolveRarityVisual(card.content.rarity, card.customRarities)
    : null;
  const rarRect = m.elementRects.rarity;
  const rarBg = lowInk ? '#FFFFFF' : rarity ? resolveBgRgba(card, 'rarity', rarity.badge, undefined, 1) : '';
  const rarBorder = lowInk ? '#111111' : rarity ? resolveBorderRgba(card, 'rarity', rarity.border, undefined, 1) : '';
  const rarText = lowInk ? '#111111' : rarity ? resolveTextRgba(card, 'rarity', rarity.text, undefined, 1) : '';
  const b = m.borderPx;
  const hasLoadedCustomFrame = Boolean(
    card.customFrame?.enabled &&
      customFrameImage &&
      customFrameImage.complete &&
      customFrameImage.naturalWidth > 0 &&
      customFrameImage.naturalHeight > 0
  );
  const drawPresetFrame = !(hasLoadedCustomFrame && card.customFrame.hidePresetFrame);
  const maybeDrawCustomFrame = () => {
    if (hasLoadedCustomFrame && customFrameImage) {
      drawCustomFrameImage(ctx, card, m, customFrameImage, resolvedSpec, lowInk);
    }
  };
  const withArtSafeClip = (draw: () => void) => {
    if (!safeRect) {
      draw();
      return;
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(safeRect.x, safeRect.y, safeRect.w, safeRect.h);
    ctx.clip();
    draw();
    ctx.restore();
  };

  ctx.save();

  if (card.preset === 'tcg') {
    if (drawPresetFrame) {
      const outerStroke = b;
      const inset = Math.max(18 * m.u, outerStroke * 0.5 + 4 * m.u);
      const fx = m.ox + inset;
      const fy = m.oy + inset;
      const fw = m.tw - inset * 2;
      const fh = m.th - inset * 2;

      traceRoundedRect(ctx, fx, fy, fw, fh, 18 * m.u);
      ctx.strokeStyle = frameColor;
      ctx.lineWidth = outerStroke;
      ctx.stroke();

      traceRoundedRect(ctx, fx + b * 0.45, fy + b * 0.45, fw - b * 0.9, fh - b * 0.9, 12 * m.u);
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = Math.max(2, 3.2 * m.u);
      ctx.stroke();

      withArtSafeClip(() => {
        traceRoundedRect(ctx, m.artRect.x, m.artRect.y, m.artRect.w, m.artRect.h, 8 * m.u);
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = Math.max(3, 5.5 * m.u);
        ctx.stroke();

        traceRoundedRect(
          ctx,
          m.artRect.x - 3 * m.u,
          m.artRect.y - 3 * m.u,
          m.artRect.w + 6 * m.u,
          m.artRect.h + 6 * m.u,
          10 * m.u
        );
        ctx.strokeStyle = '#0A0810';
        ctx.lineWidth = Math.max(2, 2.5 * m.u);
        ctx.stroke();
      });
    }

    maybeDrawCustomFrame();

    if (rarity) {
      const gx = rarRect.x + rarRect.w * 0.5;
      const gy = rarRect.y + rarRect.h * 0.5;
      const rx = Math.max(6 * m.u, rarRect.w * 0.39);
      const ry = Math.max(6 * m.u, rarRect.h * 0.39);
      ctx.fillStyle = rarBg;
      ctx.strokeStyle =
        rarStyle?.borderColor || rarStyle?.borderOpacity !== undefined ? rarBorder : '#111111';
      ctx.lineWidth = 2.5 * m.u;
      ctx.beginPath();
      ctx.moveTo(gx, gy - ry);
      ctx.lineTo(gx + rx, gy);
      ctx.lineTo(gx, gy + ry);
      ctx.lineTo(gx - rx, gy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else if (card.preset === 'pixel') {
    const step = Math.max(6, Math.round(9 * m.u));
    const outerStroke = Math.max(4, b * 0.65);
    const inset = Math.max(18 * m.u, outerStroke * 0.5 + 4 * m.u);
    const fx = m.ox + inset;
    const fy = m.oy + inset;
    const fw = m.tw - inset * 2;
    const fh = m.th - inset * 2;
    const innerPad = Math.max(step * 1.4, outerStroke * 0.5 + Math.max(3, 4 * m.u));

    if (drawPresetFrame) {
      drawSteppedRectStroke(ctx, fx, fy, fw, fh, step, frameColor, outerStroke);
      drawSteppedRectStroke(
        ctx,
        fx + innerPad,
        fy + innerPad,
        fw - innerPad * 2,
        fh - innerPad * 2,
        step * 0.8,
        accentColor,
        Math.max(2, 3.2 * m.u)
      );

      withArtSafeClip(() => {
        ctx.strokeStyle = frameColor;
        ctx.lineWidth = Math.max(4, 6 * m.u);
        ctx.strokeRect(m.artRect.x, m.artRect.y, m.artRect.w, m.artRect.h);
        ctx.strokeStyle = '#090D16';
        ctx.lineWidth = Math.max(2, 2.5 * m.u);
        ctx.strokeRect(
          m.artRect.x + 4 * m.u,
          m.artRect.y + 4 * m.u,
          m.artRect.w - 8 * m.u,
          m.artRect.h - 8 * m.u
        );
      });

      if (rarity) {
        const stud = step * 1.1;
        const studOffset = Math.max(step, outerStroke * 0.5 + 3 * m.u);
        ctx.fillStyle = rarBorder;
        ctx.fillRect(fx + studOffset, fy + studOffset, stud, stud);
        ctx.fillRect(fx + fw - studOffset - stud, fy + studOffset, stud, stud);
        ctx.fillRect(fx + studOffset, fy + fh - studOffset - stud, stud, stud);
        ctx.fillRect(fx + fw - studOffset - stud, fy + fh - studOffset - stud, stud, stud);
      }
    }

    maybeDrawCustomFrame();
  } else if (card.preset === 'zine') {
    const fonts = resolveCardFontFamilies(card);
    const rarityFontFamily = resolveElementFontFamily(card, 'rarity', fonts.monoFamily);
    const rarityTextEffect = resolveEffectiveTextEffect(card, 'rarity', lowInk);
    if (drawPresetFrame) {
      const outerStroke = Math.max(6, b * 0.9);
      const inset = Math.max(18 * m.u, outerStroke * 0.5 + 4 * m.u);
      const fx = m.ox + inset;
      const fy = m.oy + inset;
      const fw = m.tw - inset * 2;
      const fh = m.th - inset * 2;

      ctx.strokeStyle = frameColor;
      ctx.lineWidth = outerStroke;
      ctx.strokeRect(fx, fy, fw, fh);

      withArtSafeClip(() => {
        const sh = 8 * m.u;
        ctx.fillStyle = frameColor;
        ctx.fillRect(m.artRect.x + m.artRect.w, m.artRect.y + sh, sh, m.artRect.h);
        ctx.fillRect(m.artRect.x + sh, m.artRect.y + m.artRect.h, m.artRect.w, sh);
        ctx.strokeStyle = frameColor;
        ctx.lineWidth = Math.max(5, 7 * m.u);
        ctx.strokeRect(m.artRect.x, m.artRect.y, m.artRect.w, m.artRect.h);
      });
    }

    maybeDrawCustomFrame();

    if (rarity) {
      ctx.save();
      const rx = rarRect.x + rarRect.w;
      const ry = rarRect.y + rarRect.h * 0.5;
      ctx.translate(rx, ry);
      ctx.rotate(-0.07);
      const label = rarity.label.toUpperCase();
      const lw = Math.max(20 * m.u, rarRect.w);
      const lh = Math.max(18 * m.u, rarRect.h * 0.72);
      const fontSize = Math.max(9, Math.min(Math.round(lh * 0.6), Math.round(17 * m.u)));
      ctx.fillStyle = rarBg;
      ctx.fillRect(-lw, -lh * 0.5, lw, lh);
      ctx.strokeStyle =
        rarStyle?.borderColor || rarStyle?.borderOpacity !== undefined ? rarBorder : frameColor;
      ctx.lineWidth = 3 * m.u;
      ctx.strokeRect(-lw, -lh * 0.5, lw, lh);
      if (
        drawFittedSingleLineText(
          ctx,
          label,
          -lw * 0.5,
          1 * m.u,
          Math.max(4, lw - 12 * m.u),
          fontSize,
          Math.max(8, Math.round(10 * m.u)),
          '700',
          rarityFontFamily,
          rarText,
          'center',
          'middle',
          rarityTextEffect,
          m.u
        )
      ) {
        recordTruncation(result, 'Rarity');
      }
      ctx.restore();
    }
  } else if (card.preset === 'scifi') {
    if (drawPresetFrame) {
      const outerStroke = Math.max(5, b * 0.85);
      const inset = Math.max(18 * m.u, outerStroke * 0.5 + 4 * m.u);
      const fx = m.ox + inset;
      const fy = m.oy + inset;
      const fw = m.tw - inset * 2;
      const fh = m.th - inset * 2;
      const cut = 28 * m.u;

      traceChamferRect(ctx, fx, fy, fw, fh, cut);
      ctx.strokeStyle = frameColor;
      ctx.lineWidth = outerStroke;
      ctx.stroke();

      traceChamferRect(ctx, fx + 5 * m.u, fy + 5 * m.u, fw - 10 * m.u, fh - 10 * m.u, cut * 0.85);
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = Math.max(2, 2.5 * m.u);
      ctx.stroke();

      withArtSafeClip(() => {
        traceChamferRect(ctx, m.artRect.x, m.artRect.y, m.artRect.w, m.artRect.h, 20 * m.u);
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = Math.max(2.5, 3.5 * m.u);
        ctx.stroke();

        if (rarity) {
          const barW = Math.min(90 * m.u, Math.max(0, m.artRect.w - 28 * m.u));
          if (barW > 0) {
            ctx.fillStyle = rarBorder;
            ctx.fillRect(
              m.artRect.x + m.artRect.w - barW - 14 * m.u,
              m.artRect.y - 4 * m.u,
              barW,
              8 * m.u
            );
          }
        }
      });
    }

    maybeDrawCustomFrame();
  } else if (card.preset === 'noir') {
    if (drawPresetFrame) {
      const inset = Math.max(18 * m.u, b * 0.5 + 4 * m.u);
      const fx = m.ox + inset;
      const fy = m.oy + inset;
      const fw = m.tw - inset * 2;
      const fh = m.th - inset * 2;

      ctx.strokeStyle = accentColor;
      ctx.lineWidth = Math.max(3, b * 0.55);
      ctx.strokeRect(fx, fy, fw, fh);

      ctx.strokeStyle = scaleColorAlpha(accentColor, 0.5);
      ctx.lineWidth = 1.5 * m.u;
      ctx.strokeRect(fx + 8 * m.u, fy + 8 * m.u, fw - 16 * m.u, fh - 16 * m.u);

      // Diamond corner flourishes
      const d = 10 * m.u;
      const corners = [
        [fx, fy],
        [fx + fw, fy],
        [fx, fy + fh],
        [fx + fw, fy + fh],
      ];
      ctx.fillStyle = accentColor;
      for (const [cx, cy] of corners) {
        ctx.beginPath();
        ctx.moveTo(cx, cy - d);
        ctx.lineTo(cx + d, cy);
        ctx.lineTo(cx, cy + d);
        ctx.lineTo(cx - d, cy);
        ctx.closePath();
        ctx.fill();
      }

      withArtSafeClip(() => {
        ctx.strokeStyle = frameColor;
        ctx.lineWidth = 5 * m.u;
        ctx.strokeRect(m.artRect.x, m.artRect.y, m.artRect.w, m.artRect.h);
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = 2 * m.u;
        ctx.strokeRect(
          m.artRect.x + 4 * m.u,
          m.artRect.y + 4 * m.u,
          m.artRect.w - 8 * m.u,
          m.artRect.h - 8 * m.u
        );
      });
    }

    maybeDrawCustomFrame();
  } else if (card.preset === 'minimal') {
    if (drawPresetFrame) {
      const inset = Math.max(14 * m.u, b * 0.45);
      const fx = m.ox + inset;
      const fy = m.oy + inset;
      const fw = m.tw - inset * 2;
      const fh = m.th - inset * 2;

      traceRoundedRect(ctx, fx, fy, fw, fh, 14 * m.u);
      ctx.strokeStyle = frameColor;
      ctx.lineWidth = Math.max(2, b * 0.35);
      ctx.stroke();

      withArtSafeClip(() => {
        traceRoundedRect(ctx, m.artRect.x, m.artRect.y, m.artRect.w, m.artRect.h, 12 * m.u);
        ctx.strokeStyle = scaleColorAlpha(frameColor, 0.28);
        ctx.lineWidth = Math.max(2, 2.5 * m.u);
        ctx.stroke();
      });
    }

    maybeDrawCustomFrame();
  }

  ctx.restore();
}


/* ============================================================================
 * 4. TITLE & TYPE LAYER
 * ============================================================================ */
function drawTitleLayer(
  ctx: CanvasRenderingContext2D,
  card: CardState,
  m: LayoutMetrics,
  result: RenderCardResult,
  lowInk = false
): void {
  const { titleRect } = m;
  const fonts = resolveCardFontFamilies(card);
  const titleFontFamily = resolveElementFontFamily(card, 'title', fonts.headingFamily);
  const subBodyFontFamily = resolveElementFontFamily(card, 'subtitle', fonts.bodyFamily);
  const subMonoFontFamily = resolveElementFontFamily(card, 'subtitle', fonts.monoFamily);
  const rarityFontFamily = resolveElementFontFamily(card, 'rarity', fonts.monoFamily);
  const titleEffect = resolveEffectiveTextEffect(card, 'title', lowInk);
  const subEffect = resolveEffectiveTextEffect(card, 'subtitle', lowInk);
  const rarityEffect = resolveEffectiveTextEffect(card, 'rarity', lowInk);
  const { accentColor, frameColor, panelColor, textColor, showRarityBadge } = card.style;
  const titleStyle = card.style.elementStyles?.title;
  const subStyle = card.style.elementStyles?.subtitle;
  const rarStyle = card.style.elementStyles?.rarity;
  const titleBgOverride = Boolean(titleStyle?.bgColor || titleStyle?.bgOpacity !== undefined);
  const titlePanelBg = (alpha = 1) =>
    resolveBgRgba(card, 'title', panelColor, card.style.panelOpacity, alpha);
  const titleBorderRgba = (fallbackHex: string, alpha = 1) =>
    resolveBorderRgba(card, 'title', fallbackHex, card.style.accentOpacity, alpha);
  const titleInk = resolveTextRgba(card, 'title', textColor, card.style.textOpacity, 1);
  const hasExplicitSubInk = Boolean(subStyle?.textColor || subStyle?.textOpacity !== undefined);
  const resolveSubInk = (fallbackHex: string, baseAlpha = 1, applyCardTextOpacity = false) =>
    hasExplicitSubInk
      ? resolveTextRgba(card, 'subtitle', fallbackHex, card.style.textOpacity, baseAlpha)
      : applyCardTextOpacity || baseAlpha < 1
        ? rgbaFromHexAndOpacity(
            fallbackHex,
            applyCardTextOpacity ? card.style.textOpacity : 100,
            baseAlpha
          )
        : fallbackHex;
  const subFillBg =
    subStyle?.bgColor || (subStyle?.bgOpacity !== undefined && subStyle.bgOpacity > 0)
      ? resolveBgRgba(card, 'subtitle', panelColor, subStyle.bgOpacity, 1)
      : null;
  const rarity = showRarityBadge
    ? resolveRarityVisual(card.content.rarity, card.customRarities)
    : null;
  const rarBg = lowInk ? '#FFFFFF' : rarity ? resolveBgRgba(card, 'rarity', rarity.badge, undefined, 1) : '';
  const rarBorder = lowInk ? '#111111' : rarity ? resolveBorderRgba(card, 'rarity', rarity.border, undefined, 1) : '';
  const rarText = lowInk ? '#111111' : rarity ? resolveTextRgba(card, 'rarity', rarity.text, undefined, 1) : '';
  const titleAlign: TextAlign = card.layout?.titleAlign ?? 'left';
  const subtitleAlign: TextAlign = card.layout?.subtitleAlign ?? 'left';
  const subOffset = card.layout?.offsets?.subtitle ?? { x: 0, y: 0 };
  const subRect = m.elementRects.subtitle;
  const subBoxW = subRect.w;
  const subBoxH = subRect.h;
  const { titleTextX, titleTextW } = computeTitleTextInsets(
    card,
    titleRect,
    m.elementRects.cost,
    m.elementRects.rarity,
    m.u
  );

  ctx.save();

  const drawSubtitleBg = () => {
    if (subFillBg && card.content.subtitle.trim()) {
      ctx.fillStyle = subFillBg;
      ctx.fillRect(subRect.x, subRect.y, subBoxW, subBoxH);
    }
  };

  if (card.preset === 'tcg') {
    traceRoundedRect(ctx, titleRect.x, titleRect.y, titleRect.w, titleRect.h, 8 * m.u);
    if (titleBgOverride) {
      ctx.fillStyle = titlePanelBg(1);
    } else {
      const ribbonGrad = ctx.createLinearGradient(
        titleRect.x,
        titleRect.y,
        titleRect.x,
        titleRect.y + titleRect.h
      );
      ribbonGrad.addColorStop(0, rgbaFromHexAndOpacity(shadeHex(panelColor, 10), card.style.panelOpacity));
      ribbonGrad.addColorStop(1, rgbaFromHexAndOpacity(shadeHex(panelColor, -18), card.style.panelOpacity));
      ctx.fillStyle = ribbonGrad;
    }
    ctx.fill();
    ctx.strokeStyle = titleBorderRgba(accentColor, 1);
    ctx.lineWidth = 3.5 * m.u;
    ctx.stroke();

    drawSubtitleBg();

    const tcgSubBg = subStyle?.bgColor ?? titleStyle?.bgColor ?? panelColor;
    const tcgSubFallback = hasReadableContrast(textColor, tcgSubBg)
      ? textColor
      : getContrastInk(tcgSubBg, '#111111', '#F8FAFC');

    drawFittedTitleAndSubtitle(
      ctx,
      card.content.title,
      card.content.subtitle,
      titleTextX,
      titleRect.y,
      titleTextW,
      titleRect.h,
      titleFontFamily,
      fonts.headingWeight,
      subBodyFontFamily,
      titleInk,
      resolveSubInk(tcgSubFallback, 0.72, true),
      m.u,
      result,
      titleAlign,
      subtitleAlign,
      subOffset,
      subBoxW,
      subBoxH,
      titleEffect,
      subEffect
    );
  } else if (card.preset === 'noir') {
    ctx.fillStyle = titlePanelBg(0.96);
    ctx.fillRect(titleRect.x, titleRect.y, titleRect.w, titleRect.h);
    ctx.strokeStyle = titleBorderRgba(accentColor, 1);
    ctx.lineWidth = 2.5 * m.u;
    ctx.strokeRect(titleRect.x, titleRect.y, titleRect.w, titleRect.h);
    ctx.strokeStyle = titleBorderRgba(accentColor, 0.35);
    ctx.lineWidth = 1.2 * m.u;
    ctx.strokeRect(titleRect.x + 5 * m.u, titleRect.y + 5 * m.u, titleRect.w - 10 * m.u, titleRect.h - 10 * m.u);

    drawSubtitleBg();

    const noirSubBg = subStyle?.bgColor ?? titleStyle?.bgColor ?? panelColor;
    const noirTitleBg = titleStyle?.bgColor ?? panelColor;
    const noirSubFallback = hasReadableContrast(accentColor, noirSubBg)
      ? accentColor
      : getContrastInk(noirSubBg, '#111111', '#F8FAFC');
    const noirSubInk = resolveSubInk(noirSubFallback);
    drawFittedTitleAndSubtitle(
      ctx,
      card.content.title,
      card.content.subtitle,
      titleTextX,
      titleRect.y,
      titleTextW,
      titleRect.h,
      titleFontFamily,
      fonts.headingWeight,
      subBodyFontFamily,
      titleInk,
      noirSubInk,
      m.u,
      result,
      titleAlign,
      subtitleAlign,
      subOffset,
      subBoxW,
      subBoxH,
      titleEffect,
      subEffect
    );
    if (rarity) {
      const rx = m.elementRects.rarity.w * 0.38;
      const ry = m.elementRects.rarity.h * 0.38;
      const bx = m.elementRects.rarity.x + m.elementRects.rarity.w * 0.5;
      const by = m.elementRects.rarity.y + m.elementRects.rarity.h * 0.5;
      const diamondStroke = lowInk
        ? '#111111'
        : rarStyle?.borderColor || rarStyle?.borderOpacity !== undefined
          ? rarBorder
          : hasReadableContrast(rarity.glow, noirTitleBg)
            ? rarity.glow
            : isLightHexColor(noirTitleBg)
              ? hasReadableContrast(accentColor, noirTitleBg)
                ? accentColor
                : '#111111'
              : ensureLegibleOnDark(accentColor, '#F8FAFC', noirTitleBg);
      ctx.fillStyle = rarBg;
      ctx.beginPath();
      ctx.moveTo(bx, by - ry);
      ctx.lineTo(bx + rx, by);
      ctx.lineTo(bx, by + ry);
      ctx.lineTo(bx - rx, by);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = diamondStroke;
      ctx.lineWidth = 2.5 * m.u;
      ctx.stroke();

      ctx.fillStyle = lowInk ? '#111111' : rarity.glow;
      ctx.beginPath();
      ctx.arc(bx, by, Math.max(2, Math.min(rx, ry) * 0.25), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (card.preset === 'minimal') {
    traceRoundedRect(ctx, titleRect.x, titleRect.y, titleRect.w, titleRect.h, 10 * m.u);
    ctx.fillStyle = titlePanelBg(1);
    ctx.fill();
    ctx.strokeStyle =
      titleStyle?.borderColor || titleStyle?.borderOpacity !== undefined
        ? titleBorderRgba(frameColor, 1)
        : rgbaFromHexAndOpacity(frameColor, card.style.frameOpacity, 0.25);
    ctx.lineWidth = 2 * m.u;
    ctx.stroke();

    drawSubtitleBg();

    const minimalSubBg = subStyle?.bgColor ?? titleStyle?.bgColor ?? panelColor;
    const minimalSubFallback = hasReadableContrast(textColor, minimalSubBg)
      ? textColor
      : getContrastInk(minimalSubBg, '#111111', '#F8FAFC');

    drawFittedTitleAndSubtitle(
      ctx,
      card.content.title,
      card.content.subtitle,
      titleTextX,
      titleRect.y,
      titleTextW,
      titleRect.h,
      titleFontFamily,
      fonts.headingWeight,
      subMonoFontFamily,
      titleInk,
      resolveSubInk(minimalSubFallback, 0.65, true),
      m.u,
      result,
      titleAlign,
      subtitleAlign,
      subOffset,
      subBoxW,
      subBoxH,
      titleEffect,
      subEffect
    );
    if (rarity) {
      const rxDot = Math.max(4, m.elementRects.rarity.w * 0.25);
      const ryDot = Math.max(4, m.elementRects.rarity.h * 0.25);
      const rx = m.elementRects.rarity.x + m.elementRects.rarity.w * 0.5;
      const ry = m.elementRects.rarity.y + m.elementRects.rarity.h * 0.5;
      ctx.fillStyle = rarBg;
      ctx.beginPath();
      ctx.ellipse(rx, ry, rxDot, ryDot, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = rarBorder;
      ctx.lineWidth = 2 * m.u;
      ctx.stroke();
    }
  } else if (card.preset === 'pixel') {
    ctx.fillStyle = titlePanelBg(1);
    ctx.fillRect(titleRect.x, titleRect.y, titleRect.w, titleRect.h);
    ctx.strokeStyle =
      titleStyle?.borderColor || titleStyle?.borderOpacity !== undefined
        ? titleBorderRgba(frameColor, 1)
        : rgbaFromHexAndOpacity(frameColor, card.style.frameOpacity, 1);
    ctx.lineWidth = 4 * m.u;
    ctx.strokeRect(titleRect.x, titleRect.y, titleRect.w, titleRect.h);

    ctx.fillStyle = rgbaFromHexAndOpacity(accentColor, card.style.accentOpacity, 1);
    ctx.fillRect(titleRect.x + 4 * m.u, titleRect.y + 4 * m.u, titleRect.w - 8 * m.u, 5 * m.u);

    drawSubtitleBg();

    if (rarity) {
      const tagText = rarity.label.toUpperCase();
      const { x: tx, y: ty, w: tagW, h: tagH } = m.elementRects.rarity;
      const tagFontSize = Math.max(9, Math.min(Math.round(tagH * 0.62), Math.round(13.5 * m.u)));
      ctx.fillStyle = rarBg;
      ctx.fillRect(tx, ty, tagW, tagH);
      ctx.strokeStyle =
        rarStyle?.borderColor || rarStyle?.borderOpacity !== undefined ? rarBorder : frameColor;
      ctx.lineWidth = 2 * m.u;
      ctx.strokeRect(tx, ty, tagW, tagH);
      if (
        drawFittedSingleLineText(
          ctx,
          tagText,
          tx + tagW * 0.5,
          ty + tagH * 0.5 + 0.5 * m.u,
          Math.max(8, tagW - 8 * m.u),
          tagFontSize,
          Math.max(9, Math.round(10 * m.u)),
          '700',
          rarityFontFamily,
          rarText,
          'center',
          'middle',
          rarityEffect,
          m.u
        )
      ) {
        recordTruncation(result, 'Rarity');
      }
    }

    const pixelSubBg = subStyle?.bgColor ?? titleStyle?.bgColor ?? panelColor;
    const pixelSubFallback = hasReadableContrast(accentColor, pixelSubBg)
      ? accentColor
      : getContrastInk(pixelSubBg, '#0F172A', '#F8FAFC');
    const pixelSubInk = resolveSubInk(pixelSubFallback);
    drawFittedTitleAndSubtitle(
      ctx,
      card.content.title.toUpperCase(),
      card.content.subtitle,
      titleTextX,
      titleRect.y + 3 * m.u,
      titleTextW,
      titleRect.h - 4 * m.u,
      titleFontFamily,
      fonts.headingWeight,
      subMonoFontFamily,
      titleInk,
      pixelSubInk,
      m.u,
      result,
      titleAlign,
      subtitleAlign,
      subOffset,
      subBoxW,
      subBoxH,
      titleEffect,
      subEffect
    );
  } else if (card.preset === 'zine') {
    const zineBoxFillHex = titleStyle?.bgColor ?? frameColor;
    const zineSubBgHex = subStyle?.bgColor ?? zineBoxFillHex;
    const zineBoxFill = resolveBgRgba(card, 'title', frameColor, card.style.frameOpacity, 1);
    const zineLight = isLightHexColor(zineBoxFillHex);
    const zineTitleFallback = hasReadableContrast(textColor, zineBoxFillHex)
      ? textColor
      : zineLight
        ? '#000000'
        : '#FFFFFF';
    const zineTitleInk =
      titleStyle?.textColor || titleStyle?.textOpacity !== undefined
        ? resolveTextRgba(card, 'title', zineTitleFallback, card.style.textOpacity, 1)
        : zineTitleFallback;
    const zineSubFallback = hasReadableContrast('#FFE600', zineSubBgHex)
      ? '#FFE600'
      : getContrastInk(zineSubBgHex, '#111111', '#FFFFFF');
    const zineSubInk = resolveSubInk(zineSubFallback);

    ctx.fillStyle = rgbaFromHexAndOpacity(accentColor, card.style.accentOpacity, 1);
    ctx.fillRect(titleRect.x + 6 * m.u, titleRect.y + 6 * m.u, titleRect.w, titleRect.h);
    ctx.fillStyle = zineBoxFill;
    ctx.fillRect(titleRect.x, titleRect.y, titleRect.w, titleRect.h);
    if (
      titleStyle?.borderColor ||
      titleStyle?.borderOpacity !== undefined ||
      !hasReadableContrast(zineBoxFillHex, card.style.backgroundColor)
    ) {
      ctx.strokeStyle =
        titleStyle?.borderColor || titleStyle?.borderOpacity !== undefined
          ? titleBorderRgba(frameColor, 1)
          : getContrastInk(card.style.backgroundColor, '#000000', '#FFFFFF');
      ctx.lineWidth = 4 * m.u;
      ctx.strokeRect(titleRect.x, titleRect.y, titleRect.w, titleRect.h);
    }

    drawSubtitleBg();

    drawFittedTitleAndSubtitle(
      ctx,
      card.content.title.toUpperCase(),
      card.content.subtitle.toUpperCase(),
      titleTextX,
      titleRect.y,
      titleTextW,
      titleRect.h,
      titleFontFamily,
      fonts.headingWeight,
      subMonoFontFamily,
      zineTitleInk,
      zineSubInk,
      m.u,
      result,
      titleAlign,
      subtitleAlign,
      subOffset,
      subBoxW,
      subBoxH,
      titleEffect,
      subEffect
    );
  } else if (card.preset === 'scifi') {
    traceChamferRect(ctx, titleRect.x, titleRect.y, titleRect.w, titleRect.h, 14 * m.u);
    ctx.fillStyle = titlePanelBg(0.94);
    ctx.fill();
    ctx.strokeStyle = titleBorderRgba(accentColor, 1);
    ctx.lineWidth = 2.5 * m.u;
    ctx.stroke();

    drawSubtitleBg();

    if (rarity) {
      const tagText = rarity.label.toUpperCase();
      const { x: tx, y: ty, w: tagW, h: tagH } = m.elementRects.rarity;
      const tagFontSize = Math.max(9, Math.min(Math.round(tagH * 0.62), Math.round(14.5 * m.u)));
      ctx.fillStyle = rarBg;
      ctx.fillRect(tx, ty, tagW, tagH);
      if (rarStyle?.borderColor || rarStyle?.borderOpacity !== undefined) {
        ctx.strokeStyle = rarBorder;
        ctx.lineWidth = 2 * m.u;
        ctx.strokeRect(tx, ty, tagW, tagH);
      }
      if (
        drawFittedSingleLineText(
          ctx,
          tagText,
          tx + tagW * 0.5,
          ty + tagH * 0.5 + 0.5 * m.u,
          Math.max(8, tagW - 10 * m.u),
          tagFontSize,
          Math.max(9, Math.round(10.5 * m.u)),
          '700',
          rarityFontFamily,
          rarText,
          'center',
          'middle',
          rarityEffect,
          m.u
        )
      ) {
        recordTruncation(result, 'Rarity');
      }
    }

    const scifiSubBg = subStyle?.bgColor ?? titleStyle?.bgColor ?? panelColor;
    const scifiSubFallback = isLightHexColor(scifiSubBg)
      ? hasReadableContrast(accentColor, scifiSubBg)
        ? accentColor
        : getContrastInk(scifiSubBg, '#0F172A', '#F8FAFC')
      : ensureLegibleOnDark(accentColor, '#00F0FF', scifiSubBg);
    const scifiSubInk = resolveSubInk(scifiSubFallback);

    drawFittedTitleAndSubtitle(
      ctx,
      card.content.title.toUpperCase(),
      card.content.subtitle,
      titleTextX,
      titleRect.y,
      titleTextW,
      titleRect.h,
      titleFontFamily,
      fonts.headingWeight,
      subMonoFontFamily,
      titleInk,
      scifiSubInk,
      m.u,
      result,
      titleAlign,
      subtitleAlign,
      subOffset,
      subBoxW,
      subBoxH,
      titleEffect,
      subEffect
    );
  }

  ctx.restore();
}


/**
 * Draws single-line text by stepping down font size to `minSize` and cleanly
 * truncating with an ellipsis if it still exceeds `maxW` (never squishes characters).
 * Returns true if truncation occurred.
 */
function drawFittedSingleLineText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxW: number,
  maxSize: number,
  minSize: number,
  weight: string,
  family: string,
  color: string,
  align: CanvasTextAlign = 'left',
  baseline: CanvasTextBaseline = 'middle',
  textEffect?: ResolvedTextEffect | null,
  effectScale = 1
): boolean {
  const raw = (text || '').trimEnd();
  if (!raw) return false;
  if (maxW < 4) return true;
  const safeW = Math.max(4, maxW);
  const floor = Math.max(7, Math.min(Math.round(maxSize), Math.round(minSize)));
  const ceiling = Math.max(floor, Math.round(maxSize));
  const measureCtx = getMeasureContext() ?? ctx;

  let loSize = floor;
  let hiSize = ceiling;
  let size = floor;
  while (loSize <= hiSize) {
    const mid = (loSize + hiSize) >> 1;
    measureCtx.font = `${weight} ${mid}px ${family}`;
    if (measureCtx.measureText(raw).width <= safeW) {
      size = mid;
      loSize = mid + 1;
    } else {
      hiSize = mid - 1;
    }
  }

  measureCtx.font = `${weight} ${size}px ${family}`;
  let finalText = raw;
  let wasTruncated = false;
  if (measureCtx.measureText(finalText).width > safeW) {
    const graphemes = splitGraphemes(finalText);
    if (graphemes.length > 1) {
      wasTruncated = true;
      let lo = 1;
      let hi = graphemes.length - 1;
      let best = '…';
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const candidate = `${graphemes.slice(0, mid).join('').trimEnd()}…`;
        if (measureCtx.measureText(candidate).width <= safeW) {
          best = candidate;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      finalText = best;
    } else {
      wasTruncated = true;
    }
  }

  const isRtl = isRtlDominantText(finalText);
  const prevDir = ctx.direction;
  if (isRtl && 'direction' in ctx) {
    ctx.direction = 'rtl';
  }
  ctx.font = `${weight} ${size}px ${family}`;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  paintStyledText(ctx, finalText, x, y, color, textEffect, effectScale);
  if (isRtl && 'direction' in ctx) {
    ctx.direction = prevDir;
  }
  return wasTruncated;
}

function drawFittedTitleAndSubtitle(
  ctx: CanvasRenderingContext2D,
  title: string,
  subtitle: string,
  x: number,
  y: number,
  maxW: number,
  h: number,
  headingFamily: string,
  headingWeight: string,
  subFamily: string,
  titleColor: string,
  subColor: string,
  u: number,
  result: RenderCardResult,
  titleAlign: TextAlign = 'left',
  subtitleAlign: TextAlign = 'left',
  subOffset: { x: number; y: number } = { x: 0, y: 0 },
  subMaxW = maxW,
  subBoxH?: number,
  titleEffect?: ResolvedTextEffect | null,
  subEffect?: ResolvedTextEffect | null
): void {
  if (maxW < 6) return;
  const safeW = Math.max(6, maxW);
  const safeSubW = Math.max(6, subMaxW);
  const hasTitle = title.trim().length > 0;
  const hasSub = subtitle.trim().length > 0;
  const alignX = (align: TextAlign, boxX: number, boxW = safeW) =>
    align === 'center' ? boxX + boxW * 0.5 : align === 'right' ? boxX + boxW : boxX;

  if (hasTitle) {
    const titleClip = getTextEffectClipPad(titleEffect, u, 2);
    ctx.save();
    ctx.beginPath();
    ctx.rect(
      x - titleClip.left,
      y - titleClip.top,
      safeW + titleClip.left + titleClip.right,
      h + titleClip.top + titleClip.bottom
    );
    ctx.clip();
    const titleY = hasSub ? y + h * 0.36 : y + h * 0.52;
    const titleCap = Math.max(9, Math.round(hasSub ? h * 0.42 : h * 0.68));
    const titleMin = Math.min(titleCap, Math.max(9, Math.round(h * 0.34)), Math.max(12, Math.round(18 * u)));
    const titleMax = Math.max(titleMin, Math.min(titleCap, Math.round(35 * u)));
    if (
      drawFittedSingleLineText(
        ctx,
        title,
        alignX(titleAlign, x),
        titleY,
        safeW,
        titleMax,
        titleMin,
        headingWeight,
        headingFamily,
        titleColor,
        titleAlign,
        'middle',
        titleEffect,
        u
      )
    ) {
      recordTruncation(result, 'Title');
    }
    ctx.restore();
  }

  if (hasSub) {
    const subX = x + subOffset.x;
    const defaultSubClipH = Math.max(14, hasTitle ? h * 0.44 : h * 0.58);
    const effSubClipH = subBoxH !== undefined ? Math.max(12, subBoxH) : defaultSubClipH;
    const subY = (hasTitle ? y + h * 0.56 : y + h * 0.42) + effSubClipH * 0.5 + subOffset.y;
    const subClip = getTextEffectClipPad(subEffect, u, 4, 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(
      subX - subClip.left,
      subY - effSubClipH * 0.5 - subClip.top,
      safeSubW + subClip.left + subClip.right,
      effSubClipH + subClip.top + subClip.bottom
    );
    ctx.clip();
    const subCap = Math.max(8, Math.round(effSubClipH * 0.68));
    const subMin = Math.min(subCap, Math.max(8, Math.round(effSubClipH * 0.54)), Math.max(11, Math.round(14 * u)));
    const subMax = Math.max(subMin, Math.min(subCap, Math.round(19 * u)));
    if (
      drawFittedSingleLineText(
        ctx,
        subtitle,
        alignX(subtitleAlign, subX, safeSubW),
        subY,
        safeSubW,
        subMax,
        subMin,
        '700',
        subFamily,
        subColor,
        subtitleAlign,
        'middle',
        subEffect,
        u
      )
    ) {
      recordTruncation(result, 'Subtitle');
    }
    ctx.restore();
  }
}

/* ============================================================================
 * 5. COST BADGE LAYER (synced to selected Font Pairing + Adaptive Ink)
 * ============================================================================ */
function drawCostLayer(
  ctx: CanvasRenderingContext2D,
  card: CardState,
  m: LayoutMetrics,
  result: RenderCardResult,
  lowInk = false
): void {
  const costText = card.content.cost.trim();
  if (!costText) return;

  const costRect = m.elementRects.cost;
  const x = costRect.x + costRect.w * 0.5;
  const y = costRect.y + costRect.h * 0.5;
  const rx = costRect.w * 0.5;
  const ry = costRect.h * 0.5;
  const r = Math.min(rx, ry);
  const { accentColor, panelColor, frameColor } = card.style;
  const costStyle = card.style.elementStyles?.cost;
  const hasExplicitCostBg = Boolean(costStyle?.bgColor || costStyle?.bgOpacity !== undefined);
  const hasExplicitCostInk = Boolean(costStyle?.textColor || costStyle?.textOpacity !== undefined);
  const costBg = (fallbackHex: string, alpha = 1) =>
    resolveBgRgba(card, 'cost', fallbackHex, card.style.accentOpacity, alpha);
  const costBorder = (fallbackHex: string, alpha = 1) =>
    resolveBorderRgba(card, 'cost', fallbackHex, card.style.frameOpacity, alpha);
  const costInk = (fallbackHex: string) =>
    hasExplicitCostInk
      ? resolveTextRgba(card, 'cost', fallbackHex, card.style.textOpacity, 1)
      : fallbackHex;
  const fonts = resolveCardFontFamilies(card);
  const costFontFamily = resolveElementFontFamily(card, 'cost', fonts.headingFamily);
  const costEffect = resolveEffectiveTextEffect(card, 'cost', lowInk);
  const rarity = card.style.showRarityBadge
    ? resolveRarityVisual(card.content.rarity, card.customRarities)
    : null;

  ctx.save();

  const safeAccent = safeColorHex(costStyle?.bgColor ?? accentColor, '#E8A317');
  if (card.preset === 'tcg') {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 2;
      const px = x + Math.cos(a) * rx;
      const py = y + Math.sin(a) * ry;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    if (hasExplicitCostBg) {
      ctx.fillStyle = costBg(accentColor, 1);
    } else {
      const gemGrad = ctx.createRadialGradient(x - rx * 0.25, y - ry * 0.25, r * 0.1, x, y, Math.max(rx, ry));
      gemGrad.addColorStop(0, '#FFF8D6');
      gemGrad.addColorStop(0.35, safeAccent);
      gemGrad.addColorStop(1, shadeHex(safeAccent, -95));
      ctx.fillStyle = gemGrad;
    }
    ctx.fill();
    ctx.strokeStyle =
      costStyle?.borderColor || costStyle?.borderOpacity !== undefined ? costBorder('#111111') : '#111111';
    ctx.lineWidth = 4 * m.u;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(x, y, rx * 0.72, ry * 0.72, 0, 0, Math.PI * 2);
    ctx.fillStyle = hasExplicitCostBg ? costBg('#1B1424', 1) : '#1B1424';
    ctx.fill();
    ctx.strokeStyle =
      costStyle?.borderColor || costStyle?.borderOpacity !== undefined
        ? costBorder(accentColor)
        : rarity
          ? rarity.glow
          : accentColor;
    ctx.lineWidth = 2.5 * m.u;
    ctx.stroke();

    const tcgCostInk = costInk(
      costStyle?.bgColor ? getContrastInk(costStyle.bgColor, '#000000', '#FFFFFF') : '#FFFFFF'
    );
    if (drawCostNumber(ctx, costText, x, y + 1 * m.u, r * 0.92, tcgCostInk, costFontFamily, fonts.headingWeight, rx * 1.35, costEffect, m.u)) {
      recordTruncation(result, 'Cost');
    }
  } else if (card.preset === 'pixel') {
    const sw = rx * 1.62;
    const sh = ry * 1.62;
    const step = Math.max(5, Math.round(7 * m.u));
    ctx.fillStyle = costBg(accentColor, 1);
    ctx.fillRect(x - sw * 0.5, y - sh * 0.5, sw, sh);
    drawSteppedRectStroke(
      ctx,
      x - sw * 0.5,
      y - sh * 0.5,
      sw,
      sh,
      step,
      costStyle?.borderColor || costStyle?.borderOpacity !== undefined ? costBorder('#FFFFFF') : '#FFFFFF',
      4 * m.u
    );
    ctx.fillStyle = hasExplicitCostBg ? costBg('#0F172A', 1) : '#0F172A';
    ctx.fillRect(x - sw * 0.38, y - sh * 0.38, sw * 0.76, sh * 0.76);

    const pixelCostInk = costInk(
      costStyle?.bgColor ? getContrastInk(costStyle.bgColor, '#000000', '#FFE600') : '#FFE600'
    );
    if (drawCostNumber(ctx, costText, x, y + 1 * m.u, r * 0.88, pixelCostInk, costFontFamily, fonts.headingWeight, sw * 0.72, costEffect, m.u)) {
      recordTruncation(result, 'Cost');
    }
  } else if (card.preset === 'zine') {
    const sw = rx * 1.66;
    const sh = ry * 1.66;
    ctx.fillStyle = rgbaFromHexAndOpacity(frameColor, card.style.frameOpacity, 1);
    ctx.fillRect(x - sw * 0.5 + 5 * m.u, y - sh * 0.5 + 5 * m.u, sw, sh);
    ctx.fillStyle = costBg(accentColor, 1);
    ctx.fillRect(x - sw * 0.5, y - sh * 0.5, sw, sh);
    ctx.strokeStyle = costBorder(frameColor, 1);
    ctx.lineWidth = 4 * m.u;
    ctx.strokeRect(x - sw * 0.5, y - sh * 0.5, sw, sh);

    const zineInk = costInk(getContrastInk(costStyle?.bgColor ?? accentColor, '#000000', '#FFFFFF'));
    if (drawCostNumber(ctx, costText, x, y + 1 * m.u, r * 0.92, zineInk, costFontFamily, fonts.headingWeight, sw * 0.86, costEffect, m.u)) {
      recordTruncation(result, 'Cost');
    }
  } else if (card.preset === 'scifi') {
    const sw = rx * 1.68;
    const sh = ry * 1.68;
    traceChamferRect(ctx, x - sw * 0.5, y - sh * 0.5, sw, sh, 14 * m.u);
    ctx.fillStyle = hasExplicitCostBg ? costBg('#06101E', 1) : '#06101E';
    ctx.fill();
    ctx.strokeStyle = costBorder(accentColor, 1);
    ctx.lineWidth = 3.5 * m.u;
    ctx.stroke();

    const scifiInk = costInk(
      costStyle?.bgColor
        ? getContrastInk(costStyle.bgColor, '#06101E', '#E2F1FF')
        : ensureLegibleOnDark(accentColor, '#E2F1FF', '#06101E')
    );
    if (drawCostNumber(ctx, costText, x, y + 1 * m.u, r * 0.88, scifiInk, costFontFamily, fonts.headingWeight, sw * 0.86, costEffect, m.u)) {
      recordTruncation(result, 'Cost');
    }
  } else if (card.preset === 'noir') {
    ctx.beginPath();
    ctx.moveTo(x, y - ry);
    ctx.lineTo(x + rx, y);
    ctx.lineTo(x, y + ry);
    ctx.lineTo(x - rx, y);
    ctx.closePath();
    ctx.fillStyle = resolveBgRgba(card, 'cost', panelColor, card.style.panelOpacity, 1);
    ctx.fill();
    ctx.strokeStyle = costBorder(accentColor, 1);
    ctx.lineWidth = 3 * m.u;
    ctx.stroke();

    const noirCostBg = costStyle?.bgColor ?? panelColor;
    const noirCostInk = costInk(
      hasReadableContrast(accentColor, noirCostBg)
        ? accentColor
        : getContrastInk(noirCostBg, '#111111', '#FFFFFF')
    );
    if (drawCostNumber(ctx, costText, x, y + 1 * m.u, r * 0.86, noirCostInk, costFontFamily, fonts.headingWeight, rx * 1.35, costEffect, m.u)) {
      recordTruncation(result, 'Cost');
    }
  } else if (card.preset === 'minimal') {
    ctx.beginPath();
    ctx.ellipse(x, y, rx * 0.88, ry * 0.88, 0, 0, Math.PI * 2);
    ctx.fillStyle = costBg(accentColor, 1);
    ctx.fill();
    ctx.strokeStyle = costBorder(frameColor, 1);
    ctx.lineWidth = 2.5 * m.u;
    ctx.stroke();

    const minInk = costInk(getContrastInk(costStyle?.bgColor ?? accentColor, '#111827', '#FFFFFF'));
    if (drawCostNumber(ctx, costText, x, y + 1 * m.u, r * 0.88, minInk, costFontFamily, fonts.headingWeight, rx * 1.45, costEffect, m.u)) {
      recordTruncation(result, 'Cost');
    }
  }

  ctx.restore();
}


function drawCostNumber(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  baseSize: number,
  color: string,
  family: string,
  weight: string,
  maxWidth = baseSize * 1.45,
  textEffect?: ResolvedTextEffect | null,
  effectScale = 1
): boolean {
  const graphemeCount = splitGraphemes(text).length;
  const size = graphemeCount > 2 ? baseSize * 0.68 : graphemeCount === 2 ? baseSize * 0.82 : baseSize;
  return drawFittedSingleLineText(
    ctx,
    text,
    cx,
    cy,
    Math.max(8, maxWidth),
    size,
    baseSize * 0.48,
    weight,
    family,
    color,
    'center',
    'middle',
    textEffect,
    effectScale
  );
}

/* ============================================================================
 * 6. BODY TEXT LAYER (Markup Parser + Inline Vector Icons + Print Typography)
 * ============================================================================ */
function drawBodyLayer(
  ctx: CanvasRenderingContext2D,
  card: CardState,
  m: LayoutMetrics,
  result: RenderCardResult,
  runtime: RenderRuntimeContext,
  customIconImages: Record<string, HTMLImageElement> = {}
): void {
  const { bodyRect } = m;
  const { accentColor, frameColor, panelColor, textColor, bodyAlign } = card.style;
  const bodyStyle = card.style.elementStyles?.body;
  const bodyBgOverride = Boolean(bodyStyle?.bgColor || bodyStyle?.bgOpacity !== undefined);
  const bodyPanelBg = (alpha = 1) =>
    resolveBgRgba(card, 'body', panelColor, card.style.panelOpacity, alpha);
  const bodyBorderRgba = (fallbackHex: string, alpha = 1) =>
    resolveBorderRgba(card, 'body', fallbackHex, card.style.accentOpacity, alpha);
  const fonts = resolveCardFontFamilies(card);
  const bodyFontFamily = resolveElementFontFamily(card, 'body', fonts.bodyFamily);
  const bodyEffect = resolveEffectiveTextEffect(card, 'body', runtime.lowInk);
  const bodyTextOpacity = bodyStyle?.textOpacity ?? card.style.textOpacity;
  const onDarkBg = runtime.lowInk ? false : !isLightHexColor(bodyStyle?.bgColor ?? panelColor);

  ctx.save();

  const bodyInk = resolveTextRgba(card, 'body', textColor, card.style.textOpacity, 1);
  let padX = 20 * m.u;
  let padY = 18 * m.u;

  if (card.preset === 'tcg') {
    traceRoundedRect(ctx, bodyRect.x, bodyRect.y, bodyRect.w, bodyRect.h, 8 * m.u);
    if (bodyBgOverride) {
      ctx.fillStyle = bodyPanelBg(1);
    } else {
      const panelGrad = ctx.createLinearGradient(
        bodyRect.x,
        bodyRect.y,
        bodyRect.x,
        bodyRect.y + bodyRect.h
      );
      panelGrad.addColorStop(0, rgbaFromHexAndOpacity(shadeHex(panelColor, 6), card.style.panelOpacity));
      panelGrad.addColorStop(1, rgbaFromHexAndOpacity(shadeHex(panelColor, -22), card.style.panelOpacity));
      ctx.fillStyle = panelGrad;
    }
    ctx.fill();
    ctx.strokeStyle = bodyBorderRgba(accentColor, 1);
    ctx.lineWidth = 3.5 * m.u;
    ctx.stroke();

    ctx.strokeStyle = bodyBorderRgba(accentColor, 0.45);
    ctx.lineWidth = 1.5 * m.u;
    ctx.beginPath();
    ctx.moveTo(bodyRect.x + 16 * m.u, bodyRect.y + 10 * m.u);
    ctx.lineTo(bodyRect.x + bodyRect.w - 16 * m.u, bodyRect.y + 10 * m.u);
    ctx.moveTo(bodyRect.x + 16 * m.u, bodyRect.y + bodyRect.h - 10 * m.u);
    ctx.lineTo(bodyRect.x + bodyRect.w - 16 * m.u, bodyRect.y + bodyRect.h - 10 * m.u);
    ctx.stroke();
  } else if (card.preset === 'pixel') {
    ctx.fillStyle = bodyPanelBg(1);
    ctx.fillRect(bodyRect.x, bodyRect.y, bodyRect.w, bodyRect.h);
    ctx.strokeStyle =
      bodyStyle?.borderColor || bodyStyle?.borderOpacity !== undefined
        ? bodyBorderRgba(frameColor, 1)
        : rgbaFromHexAndOpacity(frameColor, card.style.frameOpacity, 1);
    ctx.lineWidth = 4 * m.u;
    ctx.strokeRect(bodyRect.x, bodyRect.y, bodyRect.w, bodyRect.h);
    ctx.strokeStyle = rgbaFromHexAndOpacity(accentColor, card.style.accentOpacity, 1);
    ctx.lineWidth = 2 * m.u;
    ctx.strokeRect(
      bodyRect.x + 6 * m.u,
      bodyRect.y + 6 * m.u,
      bodyRect.w - 12 * m.u,
      bodyRect.h - 12 * m.u
    );
    padX = 26 * m.u;
    padY = 22 * m.u;
  } else if (card.preset === 'zine') {
    ctx.fillStyle = rgbaFromHexAndOpacity(frameColor, card.style.frameOpacity, 1);
    ctx.fillRect(bodyRect.x + 7 * m.u, bodyRect.y + 7 * m.u, bodyRect.w, bodyRect.h);
    ctx.fillStyle = bodyPanelBg(1);
    ctx.fillRect(bodyRect.x, bodyRect.y, bodyRect.w, bodyRect.h);
    ctx.strokeStyle =
      bodyStyle?.borderColor || bodyStyle?.borderOpacity !== undefined
        ? bodyBorderRgba(frameColor, 1)
        : rgbaFromHexAndOpacity(frameColor, card.style.frameOpacity, 1);
    ctx.lineWidth = 5 * m.u;
    ctx.strokeRect(bodyRect.x, bodyRect.y, bodyRect.w, bodyRect.h);
  } else if (card.preset === 'scifi') {
    traceChamferRect(ctx, bodyRect.x, bodyRect.y, bodyRect.w, bodyRect.h, 16 * m.u);
    ctx.fillStyle = bodyPanelBg(0.94);
    ctx.fill();
    ctx.strokeStyle = bodyBorderRgba(accentColor, 1);
    ctx.lineWidth = 2.5 * m.u;
    ctx.stroke();

    const scifiBarH = Math.max(0, bodyRect.h - 36 * m.u);
    if (scifiBarH > 0) {
      ctx.fillStyle = rgbaFromHexAndOpacity(accentColor, card.style.accentOpacity, 1);
      ctx.fillRect(bodyRect.x + 12 * m.u, bodyRect.y + 18 * m.u, 4 * m.u, scifiBarH);
    }
    padX = 28 * m.u;
  } else if (card.preset === 'noir') {
    ctx.fillStyle = bodyPanelBg(0.96);
    ctx.fillRect(bodyRect.x, bodyRect.y, bodyRect.w, bodyRect.h);
    ctx.strokeStyle = bodyBorderRgba(accentColor, 1);
    ctx.lineWidth = 2.5 * m.u;
    ctx.strokeRect(bodyRect.x, bodyRect.y, bodyRect.w, bodyRect.h);
    ctx.strokeStyle = bodyBorderRgba(accentColor, 0.35);
    ctx.lineWidth = 1.2 * m.u;
    ctx.strokeRect(bodyRect.x + 6 * m.u, bodyRect.y + 6 * m.u, bodyRect.w - 12 * m.u, bodyRect.h - 12 * m.u);
    padX = 24 * m.u;
    padY = 20 * m.u;
  } else if (card.preset === 'minimal') {
    traceRoundedRect(ctx, bodyRect.x, bodyRect.y, bodyRect.w, bodyRect.h, 12 * m.u);
    ctx.fillStyle = bodyPanelBg(1);
    ctx.fill();
    ctx.strokeStyle =
      bodyStyle?.borderColor || bodyStyle?.borderOpacity !== undefined
        ? bodyBorderRgba(frameColor, 1)
        : rgbaFromHexAndOpacity(frameColor, card.style.frameOpacity, 0.25);
    ctx.lineWidth = 2 * m.u;
    ctx.stroke();
    padX = 22 * m.u;
    padY = 18 * m.u;
  }

  const effPadX = Math.min(padX, Math.max(4, Math.floor(bodyRect.w * 0.08)));
  const effLeftPad =
    card.preset === 'scifi' && bodyRect.w >= 48 * m.u
      ? Math.max(effPadX, Math.min(bodyRect.w * 0.3, 20 * m.u))
      : effPadX;
  const effPadY = Math.min(padY, Math.max(4, Math.floor(bodyRect.h * 0.16)));
  const contentX = bodyRect.x + effLeftPad;
  const contentY = bodyRect.y + effPadY;
  const contentW = Math.max(8, bodyRect.w - effLeftPad - effPadX);
  const contentH = Math.max(8, bodyRect.h - effPadY * 2);

  const bodyClip = getTextEffectClipPad(bodyEffect, m.u, 2 * m.u);
  ctx.beginPath();
  ctx.rect(
    contentX - bodyClip.left,
    contentY - bodyClip.top,
    contentW + bodyClip.left + bodyClip.right,
    contentH + bodyClip.top + bodyClip.bottom
  );
  ctx.clip();

  const measureCtx = getMeasureContext() ?? ctx;
  const measureSharesCtx = measureCtx === ctx;
  let lastMeasureFont = '';
  const measurer: TextMeasurer = {
    measureText: (text, fontSize, bold, italic) => {
      const nextFont = buildCanvasFont(bodyFontFamily, fontSize, bold, italic);
      if (measureSharesCtx || nextFont !== lastMeasureFont) {
        measureCtx.font = nextFont;
        lastMeasureFont = nextFont;
      }
      return measureCtx.measureText(text).width;
    },
  };

  const tarotBoost = card.format === 'tarot' ? 1.08 : 1.0;
  const rawBodyScale = Number.isFinite(card.style.bodyFontScale) ? card.style.bodyFontScale : 100;
  const fontScale = Math.min(130, Math.max(70, rawBodyScale)) / 100;
  const minFontSize = Math.max(6, Math.min(contentH * 0.72, Math.round(18 * m.u * Math.min(1, fontScale))));
  const maxFontSize = Math.max(
    minFontSize,
    Math.round(
      (card.preset === 'pixel' || card.preset === 'scifi' ? 31 : 36) * m.u * tarotBoost * fontScale
    )
  );

  const desc = card.content.description || '';
  const customIcons = card.customIcons;
  let customIconKeySet: Set<string>;
  let customIconSig = '';
  if (!customIcons || customIcons.length === 0) {
    customIconKeySet = new Set();
  } else {
    customIconKeySet = new Set(
      customIcons.map((ic) => ic.key.trim().toUpperCase()).filter(Boolean)
    );
    customIconSig = Array.from(customIconKeySet).sort().join(',');
  }
  const layoutKey = `${desc}\0${customIconSig}\0${Math.round(contentW * 10)}\0${Math.round(contentH * 10)}\0${maxFontSize}\0${minFontSize}\0${bodyFontFamily}\0${card.style.customFontId ?? ''}\0${runtime.fontsVersion}`;
  let layout = runtime.isExport ? undefined : textLayoutCache.get(layoutKey);
  if (layout) {
    textLayoutCache.delete(layoutKey);
    textLayoutCache.set(layoutKey, layout);
  } else {
    const trimmedDesc = desc.replace(/[\r\n\s]+$/g, '');
    const paragraphs = parseMarkup(trimmedDesc, customIconKeySet);
    layout = layoutRichText(
      paragraphs,
      contentW,
      contentH,
      maxFontSize,
      minFontSize,
      measurer,
      1.34
    );
    if (!runtime.isExport) {
      setBoundedCache(textLayoutCache, layoutKey, layout, MAX_TEXT_LAYOUT_CACHE);
    }
  }

  result.bodyFontSize = layout.fontSize;

  const verticalSlack = Math.max(0, contentH - layout.totalHeight);
  const maxBottomY = contentY + contentH;
  const verticalAlign = card.layout?.bodyVerticalAlign ?? 'middle';
  type DrawEntry =
    | { kind: 'line'; line: LayoutLine; y: number }
    | { kind: 'spacer' }
    | { kind: 'divider'; y: number };
  const buildDrawable = (skipLeadingSpacers: boolean): { entries: DrawEntry[]; truncated: boolean } => {
    let curY =
      verticalAlign === 'top'
        ? contentY
        : verticalAlign === 'bottom'
          ? contentY + verticalSlack
          : contentY + verticalSlack * 0.42;
    const entries: DrawEntry[] = [];
    let trunc = false;

    for (let pIdx = 0; pIdx < layout.paragraphs.length; pIdx++) {
      const lines = layout.paragraphs[pIdx];
      const isDividerPara = lines.length === 1 && lines[0].isDivider;
      if (isDividerPara) {
        if (curY + layout.fontSize * 0.4 > maxBottomY) {
          trunc = true;
          break;
        }
        entries.push({ kind: 'divider', y: curY });
        curY += layout.fontSize * 0.65;
        continue;
      }

      const isSpacerPara = lines.length === 1 && lines[0].isSpacer;
      if (isSpacerPara) {
        if (skipLeadingSpacers && entries.length === 0) {
          continue;
        }
        entries.push({ kind: 'spacer' });
        curY += layout.fontSize * 0.55;
        continue;
      }

      for (let lIdx = 0; lIdx < lines.length; lIdx++) {
        const line = lines[lIdx];
        if (curY + layout.fontSize * 1.18 > maxBottomY) {
          trunc = true;
          break;
        }
        entries.push({ kind: 'line', line, y: curY });
        curY += layout.lineHeight;
      }
      if (trunc) break;

      const nextLines = layout.paragraphs[pIdx + 1];
      const nextIsNonEmpty =
        nextLines && !(nextLines.length === 1 && (nextLines[0].isSpacer || nextLines[0].isDivider));
      if (nextIsNonEmpty) {
        curY += layout.paragraphGap;
      }
    }
    return { entries, truncated: trunc };
  };

  let built = buildDrawable(false);
  if (
    built.truncated &&
    !built.entries.some((e) => e.kind === 'line') &&
    built.entries.some((e) => e.kind === 'spacer') &&
    layout.paragraphs.some((p) => p.some((l) => !l.isSpacer && !l.isDivider))
  ) {
    built = buildDrawable(true);
  }
  const drawable = built.entries;
  const truncatedByHeight = built.truncated;
  const horizontalOverflow = drawable.some(
    (entry) => entry.kind === 'line' && entry.line.width > contentW + 0.5
  );

  result.textOverflowed = truncatedByHeight || horizontalOverflow;

  let lastLineEntryIdx = -1;
  for (let idx = drawable.length - 1; idx >= 0; idx--) {
    if (drawable[idx].kind === 'line') {
      lastLineEntryIdx = idx;
      break;
    }
  }

  if ((truncatedByHeight || horizontalOverflow) && lastLineEntryIdx >= 0) {
    for (let idx = 0; idx < drawable.length; idx++) {
      const entry = drawable[idx];
      if (entry.kind !== 'line') continue;
      if ((truncatedByHeight && idx === lastLineEntryIdx) || entry.line.width > contentW + 0.5) {
        entry.line = appendEllipsisToLine(entry.line, contentW, layout.fontSize, measurer);
      }
    }
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  for (const entry of drawable) {
    if (entry.kind === 'spacer') continue;
    if (entry.kind === 'divider') {
      const ruleY = Math.round(entry.y + layout.fontSize * 0.3);
      ctx.fillStyle = scaleColorAlpha(bodyInk, 0.34);
      ctx.fillRect(contentX + contentW * 0.08, ruleY, contentW * 0.84, Math.max(1.5, 2 * m.u));
      continue;
    }
    const baselineY = entry.y + layout.fontSize * 0.92;
    const isRtlLine = isRtlTokenLine(entry.line.tokens);
    const bulletIndent = entry.line.isBullet ? layout.fontSize * 0.95 : 0;
    const textOnlyWidth = Math.max(0, entry.line.width - bulletIndent);
    const effectiveAlign: TextAlign =
      isRtlLine && bodyAlign === 'left' ? 'right' : bodyAlign;
    const preserveBulletIndent =
      entry.line.isBulletFirst || (isRtlLine ? effectiveAlign === 'right' : effectiveAlign === 'left');
    const effectiveLineWidth = preserveBulletIndent ? entry.line.width : textOnlyWidth;
    const lineStartX =
      effectiveAlign === 'center'
        ? contentX + Math.max(0, (contentW - effectiveLineWidth) * 0.5)
        : effectiveAlign === 'right'
          ? contentX + Math.max(0, contentW - effectiveLineWidth)
          : contentX;

    if (entry.line.isBulletFirst) {
      ctx.fillStyle = bodyInk;
      ctx.beginPath();
      const bulletCx = isRtlLine
        ? lineStartX + effectiveLineWidth - layout.fontSize * 0.32
        : lineStartX + layout.fontSize * 0.32;
      ctx.arc(
        bulletCx,
        baselineY - layout.fontSize * 0.3,
        Math.max(2, layout.fontSize * 0.14),
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    const activeIndent =
      !isRtlLine && (effectiveAlign === 'left' || entry.line.isBulletFirst) ? bulletIndent : 0;
    let cursorX = lineStartX + activeIndent;
    const prevDir = ctx.direction;
    if (isRtlLine && 'direction' in ctx) {
      ctx.direction = 'rtl';
    }
    if (isRtlLine) {
      const drawItems = reorderRtlTokens(entry.line.tokens, entry.line.tokenWidths);
      for (let ti = 0; ti < drawItems.length; ti++) {
        const item = drawItems[ti];
        const resolvedTokenColor =
          !runtime.lowInk && item.token.color
            ? item.token.color === 'accent'
              ? rgbaFromHexAndOpacity(card.style.accentColor, bodyTextOpacity, 1)
              : rgbaFromHexAndOpacity(item.token.color, bodyTextOpacity, 1)
            : bodyInk;
        cursorX += drawMarkupToken(
          ctx,
          item.token,
          cursorX,
          baselineY,
          layout.fontSize,
          bodyFontFamily,
          resolvedTokenColor,
          measurer,
          onDarkBg,
          customIconImages,
          item.width,
          true,
          bodyEffect,
          m.u,
          runtime.lowInk
        );
      }
    } else {
      const tokens = entry.line.tokens;
      const tokenWidths = entry.line.tokenWidths;
      for (let ti = 0; ti < tokens.length; ti++) {
        const token = tokens[ti];
        const resolvedTokenColor =
          !runtime.lowInk && token.color
            ? token.color === 'accent'
              ? rgbaFromHexAndOpacity(card.style.accentColor, bodyTextOpacity, 1)
              : rgbaFromHexAndOpacity(token.color, bodyTextOpacity, 1)
            : bodyInk;
        cursorX += drawMarkupToken(
          ctx,
          token,
          cursorX,
          baselineY,
          layout.fontSize,
          bodyFontFamily,
          resolvedTokenColor,
          measurer,
          onDarkBg,
          customIconImages,
          tokenWidths?.[ti],
          false,
          bodyEffect,
          m.u,
          runtime.lowInk
        );
      }
    }
    if (isRtlLine && 'direction' in ctx) {
      ctx.direction = prevDir;
    }
  }

  ctx.restore();
}

function isRtlTokenLine(tokens: readonly MarkupToken[]): boolean {
  const nonRtlLetterRe = /[\p{L}]/u;
  let rtlCount = 0;
  let ltrCount = 0;
  for (const tok of tokens) {
    if (tok.kind !== 'text') continue;
    if (RTL_CHAR_RE.test(tok.text)) rtlCount++;
    else if (nonRtlLetterRe.test(tok.text)) ltrCount++;
  }
  return rtlCount > 0 && rtlCount >= ltrCount;
}

function reorderRtlTokens(
  tokens: readonly MarkupToken[],
  tokenWidths?: readonly number[]
): { token: MarkupToken; width?: number }[] {
  const ltrRe = /[A-Za-z0-9]/;
  const mathOpRe = /^[+\-*/×÷:=]$/;
  const items = tokens
    .map((token, idx) => ({ token, width: tokenWidths?.[idx] }))
    .reverse();

  const isLtrRunToken = (tok: MarkupToken) =>
    tok.kind === 'text' && ltrRe.test(tok.text) && !RTL_CHAR_RE.test(tok.text);

  const isBridgeToken = (tok: MarkupToken) =>
    tok.kind === 'space' || (tok.kind === 'text' && mathOpRe.test(tok.text.trim()));

  let i = 0;
  while (i < items.length) {
    if (!isLtrRunToken(items[i].token)) {
      i++;
      continue;
    }
    let end = i;
    let j = i + 1;
    while (j < items.length) {
      const curTok = items[j].token;
      if (isLtrRunToken(curTok)) {
        end = j;
        j++;
      } else if (isBridgeToken(curTok) && j + 1 < items.length) {
        let look = j + 1;
        while (look < items.length && isBridgeToken(items[look].token)) {
          look++;
        }
        if (look < items.length && isLtrRunToken(items[look].token)) {
          end = look;
          j = look + 1;
        } else {
          break;
        }
      } else {
        break;
      }
    }
    if (end > i) {
      let lo = i;
      let hi = end;
      while (lo < hi) {
        const tmp = items[lo];
        items[lo] = items[hi];
        items[hi] = tmp;
        lo++;
        hi--;
      }
    }
    i = end + 1;
  }

  return items;
}

function appendEllipsisToLine(
  line: LayoutLine,
  maxWidth: number,
  fontSize: number,
  measurer: TextMeasurer
): LayoutLine {
  const ellipsisToken: MarkupToken = { kind: 'text', text: '…', bold: false, italic: false };
  const ellWidth = measureTokenWidth(ellipsisToken, fontSize, measurer);
  const bulletIndent = line.isBullet ? fontSize * 0.95 : 0;
  const availWidth = Math.max(12, maxWidth - bulletIndent);
  const tokens = line.tokens.slice();
  let width = Math.max(0, line.width - bulletIndent);
  let lastPopped: MarkupToken | null = null;

  while (tokens.length > 0 && width + ellWidth > availWidth) {
    const last = tokens.pop()!;
    width -= measureTokenWidth(last, fontSize, measurer);
    lastPopped = last;
  }
  while (tokens.length > 0 && tokens[tokens.length - 1].kind === 'space') {
    const sp = tokens.pop()!;
    width -= measureTokenWidth(sp, fontSize, measurer);
  }

  if (tokens.length === 0 && lastPopped && lastPopped.kind === 'text' && lastPopped.text.length > 1) {
    const graphemes = splitGraphemes(lastPopped.text);
    let lo = 1;
    let hi = graphemes.length - 1;
    let bestPrefix = '';
    let bestWidth = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const candidate = graphemes.slice(0, mid).join('');
      const cw = measurer.measureText(candidate, fontSize, lastPopped.bold, lastPopped.italic);
      if (cw + ellWidth <= availWidth) {
        bestPrefix = candidate;
        bestWidth = cw;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (bestPrefix) {
      tokens.push({
        kind: 'text',
        text: bestPrefix,
        bold: lastPopped.bold,
        italic: lastPopped.italic,
        ...(lastPopped.color ? { color: lastPopped.color } : {}),
      });
      width = bestWidth;
    }
  }

  tokens.push(ellipsisToken);
  return {
    ...line,
    tokens,
    tokenWidths: undefined,
    width: Math.max(0, width + ellWidth + bulletIndent),
  };
}


function drawMarkupToken(
  ctx: CanvasRenderingContext2D,
  token: MarkupToken,
  x: number,
  baselineY: number,
  fontSize: number,
  fontFamily: string,
  color: string,
  measurer: TextMeasurer,
  onDarkBg: boolean,
  customIconImages: Record<string, HTMLImageElement> = {},
  precomputedWidth?: number,
  isRtlLine = false,
  textEffect?: ResolvedTextEffect | null,
  effectScale = 1,
  lowInk = false
): number {
  const width = precomputedWidth ?? measureTokenWidth(token, fontSize, measurer);
  if (token.kind === 'space') {
    return width;
  }
  if (token.kind === 'icon') {
    const iconSize = fontSize * 1.06;
    const cx = x + width * 0.5;
    const cy = baselineY - fontSize * 0.34;
    if (token.isCustom) {
      const img = customIconImages[token.icon];
      if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const aspect = img.naturalWidth / img.naturalHeight;
        const dw = aspect >= 1 ? iconSize : iconSize * aspect;
        const dh = aspect >= 1 ? iconSize / aspect : iconSize;
        ctx.save();
        if (onDarkBg) {
          const ctm = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
          const ctmScale = ctm ? Math.max(0.05, Math.hypot(ctm.a, ctm.b)) : 1;
          ctx.shadowColor = 'rgba(255, 255, 255, 0.55)';
          ctx.shadowBlur = Math.max(1.0, iconSize * 0.1 * ctmScale);
        }
        if (lowInk) {
          ctx.globalAlpha *= 0.72;
          if ('filter' in ctx) ctx.filter = 'grayscale(100%)';
        }
        safeDrawImage(ctx, img, cx - dw * 0.5, cy - dh * 0.5, dw, dh);
        ctx.restore();
      } else {
        ctx.save();
        ctx.strokeStyle = onDarkBg ? '#FFFFFF' : '#111111';
        ctx.lineWidth = Math.max(1.2, iconSize * 0.08);
        ctx.strokeRect(cx - iconSize * 0.42, cy - iconSize * 0.42, iconSize * 0.84, iconSize * 0.84);
        ctx.restore();
      }
      return width;
    }
    if (lowInk) {
      ctx.save();
      ctx.globalAlpha *= 0.72;
      if ('filter' in ctx) ctx.filter = 'grayscale(100%)';
      drawCanvasIcon(
        ctx,
        token.icon as InlineIconKey,
        cx,
        cy,
        iconSize,
        onDarkBg
      );
      ctx.restore();
    } else {
      drawCanvasIcon(
        ctx,
        token.icon as InlineIconKey,
        cx,
        cy,
        iconSize,
        onDarkBg
      );
    }
    return width;
  }

  ctx.font = buildCanvasFont(fontFamily, fontSize, token.bold, token.italic);
  if (isRtlLine && 'direction' in ctx) {
    const isAsciiLtrToken =
      /[A-Za-z0-9]/.test(token.text) && !RTL_CHAR_RE.test(token.text);
    ctx.direction = isAsciiLtrToken ? 'ltr' : 'rtl';
    paintStyledText(ctx, token.text, x, baselineY, color, textEffect, effectScale);
  } else {
    paintStyledText(ctx, token.text, x, baselineY, color, textEffect, effectScale);
  }
  return width;
}

/* ============================================================================
 * 7. STATS FOOTER LAYER (Adaptive contrast, single-stat aware, zero forced watermark)
 * ============================================================================ */
function drawStatsFooterLayer(
  ctx: CanvasRenderingContext2D,
  card: CardState,
  m: LayoutMetrics,
  result: RenderCardResult,
  lowInk = false
): void {
  const { footerRect } = m;
  const footerElRect = m.elementRects.footer;
  if (footerRect.h <= 0 && footerElRect.h <= 0) return;
  const {
    accentColor,
    frameColor,
    panelColor,
    showStatsFooter,
    backgroundColor,
    statLeftColor,
    statRightColor,
  } = card.style;
  const fonts = resolveCardFontFamilies(card);
  const statLeftValueFont = resolveElementFontFamily(card, 'statLeft', fonts.headingFamily);
  const statLeftLabelFont = resolveElementFontFamily(card, 'statLeft', fonts.monoFamily);
  const statRightValueFont = resolveElementFontFamily(card, 'statRight', fonts.headingFamily);
  const statRightLabelFont = resolveElementFontFamily(card, 'statRight', fonts.monoFamily);
  const footerFontFamily = resolveElementFontFamily(card, 'footer', fonts.monoFamily);
  const statLeftEffect = resolveEffectiveTextEffect(card, 'statLeft', lowInk);
  const statRightEffect = resolveEffectiveTextEffect(card, 'statRight', lowInk);
  const footerEffect = resolveEffectiveTextEffect(card, 'footer', lowInk);
  const { statLeftLabel, statLeftValue, statRightLabel, statRightValue, footerText } =
    card.content;
  const trimmedFooter = footerText.trim();
  const hasLeft = statLeftLabel.trim().length > 0 || statLeftValue.trim().length > 0;
  const hasRight = statRightLabel.trim().length > 0 || statRightValue.trim().length > 0;
  const hasAnyStat = hasLeft || hasRight;

  const offLeft = card.layout?.offsets?.statLeft ?? { x: 0, y: 0 };
  const offRight = card.layout?.offsets?.statRight ?? { x: 0, y: 0 };
  const offFooter = card.layout?.offsets?.footer ?? { x: 0, y: 0 };
  const statLeftAlign: TextAlign = card.layout?.statLeftAlign ?? 'left';
  const statRightAlign: TextAlign = card.layout?.statRightAlign ?? 'right';
  const footerAlign: TextAlign = card.layout?.footerAlign ?? 'center';

  const slStyle = card.style.elementStyles?.statLeft;
  const srStyle = card.style.elementStyles?.statRight;
  const ftStyle = card.style.elementStyles?.footer;
  const slBgRgba = (fallbackHex: string, fallbackOpacity?: number, alpha = 1) =>
    resolveBgRgba(card, 'statLeft', fallbackHex, fallbackOpacity, alpha);
  const srBgRgba = (fallbackHex: string, fallbackOpacity?: number, alpha = 1) =>
    resolveBgRgba(card, 'statRight', fallbackHex, fallbackOpacity, alpha);
  const slBorderRgba = (fallbackHex: string, alpha = 1) =>
    resolveBorderRgba(card, 'statLeft', fallbackHex, card.style.accentOpacity, alpha);
  const srBorderRgba = (fallbackHex: string, alpha = 1) =>
    resolveBorderRgba(card, 'statRight', fallbackHex, card.style.accentOpacity, alpha);
  const hasSlText = Boolean(slStyle?.textColor || slStyle?.textOpacity !== undefined);
  const hasSrText = Boolean(srStyle?.textColor || srStyle?.textOpacity !== undefined);
  const slTextRgba = (fallbackHex: string, baseAlpha = 1) =>
    hasSlText
      ? resolveTextRgba(card, 'statLeft', fallbackHex, card.style.textOpacity, baseAlpha)
      : baseAlpha < 1
        ? rgbaFromHexAndOpacity(fallbackHex, 100, baseAlpha)
        : fallbackHex;
  const srTextRgba = (fallbackHex: string, baseAlpha = 1) =>
    hasSrText
      ? resolveTextRgba(card, 'statRight', fallbackHex, card.style.textOpacity, baseAlpha)
      : baseAlpha < 1
        ? rgbaFromHexAndOpacity(fallbackHex, 100, baseAlpha)
        : fallbackHex;
  const hasFtText = Boolean(ftStyle?.textColor || ftStyle?.textOpacity !== undefined);
  const footerInkRgba = (fallbackHex: string, baseAlpha = 1) =>
    hasFtText
      ? resolveTextRgba(card, 'footer', fallbackHex, card.style.textOpacity, baseAlpha)
      : baseAlpha < 1
        ? rgbaFromHexAndOpacity(fallbackHex, 100, baseAlpha)
        : fallbackHex;
  const footerBgRgba =
    ftStyle?.bgColor || (ftStyle?.bgOpacity !== undefined && ftStyle.bgOpacity > 0)
      ? resolveBgRgba(card, 'footer', panelColor, ftStyle.bgOpacity, 1)
      : null;
  const drawFooterBgRect = (fx: number, fy: number, fw: number, fh: number) => {
    if (!footerBgRgba || fw <= 0 || fh <= 0) return;
    ctx.fillStyle = footerBgRgba;
    ctx.fillRect(fx, fy, fw, fh);
  };
  const drawCenteredFooterBand = (
    leftReserve: number,
    rightReserve: number,
    fallbackY: number,
    fallbackH: number,
    text: string,
    maxFontPx: number,
    minFontPx: number,
    inkColor: string,
    enforceMinMidW = true
  ) => {
    if (!text) return;
    const rawMidW = footerElRect.w > 0 ? footerElRect.w : footerRect.w - leftReserve - rightReserve;
    if (enforceMinMidW && rawMidW < 24) {
      recordTruncation(result, 'Footer');
      return;
    }
    const midX = footerElRect.w > 0 ? footerElRect.x : footerRect.x + leftReserve + offFooter.x;
    const midY = footerElRect.h > 0 ? footerElRect.y : fallbackY;
    const midH = footerElRect.h > 0 ? footerElRect.h : fallbackH;
    drawFooterBgRect(midX, midY, rawMidW, midH);
    if (
      drawFittedSingleLineText(
        ctx,
        text,
        alignedX(midX, rawMidW, footerAlign),
        midY + midH * 0.5,
        rawMidW,
        maxFontPx,
        minFontPx,
        '700',
        footerFontFamily,
        inkColor,
        footerAlign,
        'middle',
        footerEffect,
        m.u
      )
    ) {
      recordTruncation(result, 'Footer');
    }
  };

  ctx.save();

  const ftBgHex = ftStyle?.bgColor ?? backgroundColor;
  const ftLightBg = isLightHexColor(ftBgHex);
  const pixelFtBgHex = ftStyle?.bgColor ?? panelColor;
  const pixelFtLight = isLightHexColor(pixelFtBgHex);

  if (!showStatsFooter || !hasAnyStat) {
    drawCenteredFooterBand(
      0,
      0,
      footerRect.y + offFooter.y,
      footerRect.h,
      trimmedFooter,
      Math.max(8, Math.round(15 * m.u)),
      Math.max(7, Math.round(11 * m.u)),
      footerInkRgba(ftLightBg ? '#111111' : '#FFFFFF', ftLightBg ? 1 : 0.85),
      false
    );
    ctx.restore();
    return;
  }

  const basePillW = Math.min(185 * m.u, footerRect.w * 0.34);
  const statMinH = Math.max(28, Math.round(32 * m.u));
  const basePillH = Math.max(statMinH, Math.min(footerRect.h * 0.84, 62 * m.u));
  const pillY = footerRect.y + (footerRect.h - basePillH) * 0.5;
  const leftRect = m.elementRects.statLeft;
  const rightRect = m.elementRects.statRight;
  const leftPillW = Math.max(28, leftRect.w || basePillW);
  const leftPillH = Math.max(24, leftRect.h || basePillH);
  const rightPillW = Math.max(28, rightRect.w || basePillW);
  const rightPillH = Math.max(24, rightRect.h || basePillH);
  const leftPillY = leftRect.y;
  const rightPillY = rightRect.y;

  if (card.preset === 'tcg') {
    if (hasLeft) {
      const effectiveFillHex = slStyle?.bgColor ?? statLeftColor;
      const tcgLeftLight = isLightHexColor(effectiveFillHex);
      const tcgLeftLabelHex = tcgLeftLight ? '#111111' : '#FFFFFF';
      const tcgLeftValueHex = getContrastInk(effectiveFillHex, '#111111', '#FFFFFF');
      if (
        drawTcgStatPill(
          ctx,
          footerRect.x + offLeft.x,
          leftPillY,
          leftPillW,
          leftPillH,
          statLeftLabel,
          statLeftValue,
          slBgRgba(statLeftColor, card.style.statLeftOpacity, 1),
          slBorderRgba(accentColor, 1),
          statLeftLabelFont,
          statLeftValueFont,
          fonts.headingWeight,
          m.u,
          statLeftAlign,
          hasSlText ? slTextRgba(tcgLeftLabelHex, tcgLeftLight ? 0.82 : 0.85) : undefined,
          hasSlText ? slTextRgba(tcgLeftValueHex) : undefined,
          effectiveFillHex,
          statLeftEffect
        )
      ) {
        recordTruncation(result, 'Stats');
      }
    }
    if (hasRight) {
      const effectiveFillHex = srStyle?.bgColor ?? statRightColor;
      const tcgRightLight = isLightHexColor(effectiveFillHex);
      const tcgRightLabelHex = tcgRightLight ? '#111111' : '#FFFFFF';
      const tcgRightValueHex = getContrastInk(effectiveFillHex, '#111111', '#FFFFFF');
      if (
        drawTcgStatPill(
          ctx,
          footerRect.x + footerRect.w - rightPillW + offRight.x,
          rightPillY,
          rightPillW,
          rightPillH,
          statRightLabel,
          statRightValue,
          srBgRgba(statRightColor, card.style.statRightOpacity, 1),
          srBorderRgba(accentColor, 1),
          statRightLabelFont,
          statRightValueFont,
          fonts.headingWeight,
          m.u,
          statRightAlign,
          hasSrText ? srTextRgba(tcgRightLabelHex, tcgRightLight ? 0.82 : 0.85) : undefined,
          hasSrText ? srTextRgba(tcgRightValueHex) : undefined,
          effectiveFillHex,
          statRightEffect
        )
      ) {
        recordTruncation(result, 'Stats');
      }
    }

    if (trimmedFooter) {
      drawCenteredFooterBand(
        hasLeft ? leftPillW + 8 * m.u : 0,
        hasRight ? rightPillW + 8 * m.u : 0,
        footerRect.y + offFooter.y,
        footerRect.h,
        trimmedFooter,
        Math.max(8, Math.round(15 * m.u)),
        Math.max(7, Math.round(11 * m.u)),
        footerInkRgba(ftLightBg ? '#111111' : '#FFFFFF', ftLightBg ? 1 : 0.85)
      );
    }
  } else if (card.preset === 'pixel') {
    const maxPillBottom = m.oy + m.th - 6 * m.u;
    const undraggedLeftY =
      leftPillH > basePillH && pillY + leftPillH > maxPillBottom
        ? Math.min(pillY, Math.max(m.oy + 6 * m.u, maxPillBottom - leftPillH))
        : pillY;
    const undraggedRightY =
      rightPillH > basePillH && pillY + rightPillH > maxPillBottom
        ? Math.min(pillY, Math.max(m.oy + 6 * m.u, maxPillBottom - rightPillH))
        : pillY;
    const activeTops = [
      ...(hasLeft ? [undraggedLeftY] : []),
      ...(hasRight ? [undraggedRightY] : []),
      footerRect.y,
    ];
    const activeBottoms = [
      ...(hasLeft ? [undraggedLeftY + leftPillH] : []),
      ...(hasRight ? [undraggedRightY + rightPillH] : []),
      footerRect.y + Math.max(footerRect.h, basePillH),
    ];
    const barTop = Math.max(m.oy + 4 * m.u, Math.min(...activeTops));
    const barBottom = Math.min(m.oy + m.th - 4 * m.u, Math.max(...activeBottoms));
    const barH = Math.max(basePillH, barBottom - barTop);
    const barY = barTop;
    ctx.fillStyle = rgbaFromHexAndOpacity(panelColor, card.style.panelOpacity, 1);
    ctx.fillRect(footerRect.x, barY, footerRect.w, barH);
    ctx.strokeStyle = rgbaFromHexAndOpacity(frameColor, card.style.frameOpacity, 1);
    ctx.lineWidth = 4 * m.u;
    ctx.strokeRect(footerRect.x, barY, footerRect.w, barH);

    const blockWL = Math.min(leftPillW, Math.max(24, leftPillW - 10 * m.u));
    const blockWR = Math.min(rightPillW, Math.max(24, rightPillW - 10 * m.u));
    if (hasLeft) {
      const lx = footerRect.x + 6 * m.u + offLeft.x;
      const ly = leftPillY + 6 * m.u;
      const bh = Math.max(16, leftPillH - 12 * m.u);
      ctx.fillStyle = slBgRgba(statLeftColor, card.style.statLeftOpacity, 1);
      ctx.fillRect(lx, ly, blockWL, bh);
      if (slStyle?.borderColor || slStyle?.borderOpacity !== undefined) {
        ctx.strokeStyle = slBorderRgba(frameColor, 1);
        ctx.lineWidth = 2 * m.u;
        ctx.strokeRect(lx, ly, blockWL, bh);
      }
      const textX =
        statLeftAlign === 'center'
          ? lx + blockWL * 0.5
          : statLeftAlign === 'right'
            ? lx + blockWL - 8 * m.u
            : lx + 8 * m.u;
      const maxStatFont = Math.max(7, Math.round(bh * 0.62));
      const statMaxSize = Math.min(maxStatFont, Math.round(20 * m.u));
      const statMinSize = Math.min(statMaxSize, Math.max(8, Math.round(12 * m.u)));
      if (
        drawFittedSingleLineText(
          ctx,
          `${statLeftLabel} ${statLeftValue}`.trim(),
          textX,
          ly + bh * 0.5 + 1 * m.u,
          Math.max(8, blockWL - 16 * m.u),
          Math.max(statMinSize, statMaxSize),
          statMinSize,
          fonts.headingWeight,
          statLeftValueFont,
          slTextRgba(getContrastInk(slStyle?.bgColor ?? statLeftColor, '#090D16', '#FFFFFF')),
          statLeftAlign,
          'middle',
          statLeftEffect,
          m.u
        )
      ) {
        recordTruncation(result, 'Stats');
      }
    }

    if (hasRight) {
      const rx = footerRect.x + footerRect.w - blockWR - 6 * m.u + offRight.x;
      const ry = rightPillY + 6 * m.u;
      const bh = Math.max(16, rightPillH - 12 * m.u);
      ctx.fillStyle = srBgRgba(statRightColor, card.style.statRightOpacity, 1);
      ctx.fillRect(rx, ry, blockWR, bh);
      if (srStyle?.borderColor || srStyle?.borderOpacity !== undefined) {
        ctx.strokeStyle = srBorderRgba(frameColor, 1);
        ctx.lineWidth = 2 * m.u;
        ctx.strokeRect(rx, ry, blockWR, bh);
      }
      const textX =
        statRightAlign === 'center'
          ? rx + blockWR * 0.5
          : statRightAlign === 'right'
            ? rx + blockWR - 8 * m.u
            : rx + 8 * m.u;
      const maxStatFont = Math.max(7, Math.round(bh * 0.62));
      const statMaxSize = Math.min(maxStatFont, Math.round(20 * m.u));
      const statMinSize = Math.min(statMaxSize, Math.max(8, Math.round(12 * m.u)));
      if (
        drawFittedSingleLineText(
          ctx,
          `${statRightLabel} ${statRightValue}`.trim(),
          textX,
          ry + bh * 0.5 + 1 * m.u,
          Math.max(8, blockWR - 16 * m.u),
          Math.max(statMinSize, statMaxSize),
          statMinSize,
          fonts.headingWeight,
          statRightValueFont,
          srTextRgba(getContrastInk(srStyle?.bgColor ?? statRightColor, '#090D16', '#FFFFFF')),
          statRightAlign,
          'middle',
          statRightEffect,
          m.u
        )
      ) {
        recordTruncation(result, 'Stats');
      }
    }

    if (trimmedFooter) {
      drawCenteredFooterBand(
        hasLeft ? blockWL + 12 * m.u : 10 * m.u,
        hasRight ? blockWR + 12 * m.u : 10 * m.u,
        footerRect.y + offFooter.y,
        footerRect.h,
        trimmedFooter,
        Math.max(8, Math.round(14.5 * m.u)),
        Math.max(7, Math.round(12 * m.u)),
        footerInkRgba(pixelFtLight ? '#0F172A' : '#CBD5E1')
      );
    }
  } else if (card.preset === 'zine') {
    const zineStroke = rgbaFromHexAndOpacity(frameColor, card.style.frameOpacity, 1);
    if (hasLeft) {
      if (
        drawZineStatBox(
          ctx,
          footerRect.x + offLeft.x,
          leftPillY,
          leftPillW,
          leftPillH,
          statLeftLabel,
          statLeftValue,
          slBgRgba(statLeftColor, card.style.statLeftOpacity, 1),
          slTextRgba(getContrastInk(slStyle?.bgColor ?? statLeftColor, '#000000', '#FFE600')),
          slStyle?.borderColor || slStyle?.borderOpacity !== undefined ? slBorderRgba(frameColor, 1) : zineStroke,
          statLeftLabelFont,
          statLeftValueFont,
          fonts.headingWeight,
          m.u,
          statLeftAlign,
          statLeftEffect
        )
      ) {
        recordTruncation(result, 'Stats');
      }
    }
    if (hasRight) {
      if (
        drawZineStatBox(
          ctx,
          footerRect.x + footerRect.w - rightPillW + offRight.x,
          rightPillY,
          rightPillW,
          rightPillH,
          statRightLabel,
          statRightValue,
          srBgRgba(statRightColor, card.style.statRightOpacity, 1),
          srTextRgba(getContrastInk(srStyle?.bgColor ?? statRightColor, '#000000', '#FFFFFF')),
          srStyle?.borderColor || srStyle?.borderOpacity !== undefined ? srBorderRgba(frameColor, 1) : zineStroke,
          statRightLabelFont,
          statRightValueFont,
          fonts.headingWeight,
          m.u,
          statRightAlign,
          statRightEffect
        )
      ) {
        recordTruncation(result, 'Stats');
      }
    }

    if (trimmedFooter) {
      drawCenteredFooterBand(
        hasLeft ? leftPillW + 8 * m.u : 0,
        hasRight ? rightPillW + 8 * m.u : 0,
        pillY + offFooter.y,
        basePillH,
        trimmedFooter.toUpperCase(),
        Math.max(8, Math.round(15 * m.u)),
        Math.max(7, Math.round(11 * m.u)),
        footerInkRgba(ftLightBg ? '#000000' : '#FFFFFF')
      );
    }
  } else if (card.preset === 'scifi') {
    const cellWL = Math.max(28, leftPillW);
    const cellWR = Math.max(28, rightPillW);
    const slBgHex = slStyle?.bgColor ?? panelColor;
    const srBgHex = srStyle?.bgColor ?? panelColor;
    const slLight = isLightHexColor(slBgHex);
    const srLight = isLightHexColor(srBgHex);
    const leftStroke =
      slStyle?.borderColor || slStyle?.borderOpacity !== undefined
        ? slBorderRgba(statLeftColor, 1)
        : rgbaFromHexAndOpacity(
            slLight ? statLeftColor : ensureLegibleOnDark(statLeftColor, '#00F0FF', slBgHex),
            card.style.statLeftOpacity,
            1
          );
    const rightStroke =
      srStyle?.borderColor || srStyle?.borderOpacity !== undefined
        ? srBorderRgba(statRightColor, 1)
        : rgbaFromHexAndOpacity(
            srLight ? statRightColor : ensureLegibleOnDark(statRightColor, '#FF2E93', srBgHex),
            card.style.statRightOpacity,
            1
          );
    const barcodeAccent = ensureLegibleOnDark(accentColor, '#00F0FF', ftBgHex);

    const leftLabelAccentHex = slStyle?.borderColor ?? statLeftColor;
    const rightLabelAccentHex = srStyle?.borderColor ?? statRightColor;
    const slLabelFallback = slLight
      ? hasReadableContrast(leftLabelAccentHex, slBgHex)
        ? leftLabelAccentHex
        : '#0F172A'
      : ensureLegibleOnDark(leftLabelAccentHex, '#00F0FF', slBgHex);
    const srLabelFallback = srLight
      ? hasReadableContrast(rightLabelAccentHex, srBgHex)
        ? rightLabelAccentHex
        : '#0F172A'
      : ensureLegibleOnDark(rightLabelAccentHex, '#00F0FF', srBgHex);
    const slValFallback = getContrastInk(slBgHex, '#090D16', '#FFFFFF');
    const srValFallback = getContrastInk(srBgHex, '#090D16', '#FFFFFF');

    if (hasLeft) {
      if (
        drawScifiStatCell(
          ctx,
          footerRect.x + offLeft.x,
          leftPillY,
          cellWL,
          leftPillH,
          statLeftLabel,
          statLeftValue,
          leftStroke,
          slBgHex,
          statLeftLabelFont,
          statLeftValueFont,
          fonts.headingWeight,
          m.u,
          statLeftAlign,
          slBgRgba(panelColor, card.style.panelOpacity, 0.95),
          hasSlText ? slTextRgba(slLabelFallback) : undefined,
          hasSlText ? slTextRgba(slValFallback) : undefined,
          statLeftEffect,
          leftLabelAccentHex
        )
      ) {
        recordTruncation(result, 'Stats');
      }
    }
    if (hasRight) {
      if (
        drawScifiStatCell(
          ctx,
          footerRect.x + footerRect.w - cellWR + offRight.x,
          rightPillY,
          cellWR,
          rightPillH,
          statRightLabel,
          statRightValue,
          rightStroke,
          srBgHex,
          statRightLabelFont,
          statRightValueFont,
          fonts.headingWeight,
          m.u,
          statRightAlign,
          srBgRgba(panelColor, card.style.panelOpacity, 0.95),
          hasSrText ? srTextRgba(srLabelFallback) : undefined,
          hasSrText ? srTextRgba(srValFallback) : undefined,
          statRightEffect,
          rightLabelAccentHex
        )
      ) {
        recordTruncation(result, 'Stats');
      }
    }

    if (trimmedFooter) {
      const leftReserve = hasLeft ? cellWL + 12 * m.u : 0;
      const rightReserve = hasRight ? cellWR + 12 * m.u : 0;
      const midX = footerElRect.w > 0 ? footerElRect.x : footerRect.x + leftReserve + offFooter.x;
      const rawMidW = footerElRect.w > 0 ? footerElRect.w : footerRect.w - leftReserve - rightReserve;
      if (rawMidW >= 24) {
        const midW = rawMidW;
        const midY = footerElRect.h > 0 ? footerElRect.y : pillY + offFooter.y;
        const midH = footerElRect.h > 0 ? footerElRect.h : basePillH;
        drawFooterBgRect(midX, midY, midW, midH);
        const serialFontMax = Math.max(9, Math.min(Math.round(13.5 * m.u), Math.round(midH * 0.45)));
        const serialFontMin = Math.min(serialFontMax, Math.max(8, Math.round(11 * m.u)));
        if (midH >= 28) {
          const barH = Math.max(3, Math.min(midH * 0.34, midH - serialFontMax - 8 * m.u));
          const barY = midY + 3 * m.u;
          if (barH >= 3) {
            ctx.fillStyle = ftLightBg
              ? rgbaFromHexAndOpacity('#0F172A', card.style.accentOpacity, 1)
              : rgbaFromHexAndOpacity(barcodeAccent, card.style.accentOpacity, 0.85);
            let bx = midX;
            let idx = 0;
            while (bx < midX + midW - 4 * m.u) {
              const code = trimmedFooter.charCodeAt(idx % trimmedFooter.length) + idx * 17;
              const bw = ((code % 3) + 1) * 2.2 * m.u;
              const gap = (((code >> 2) % 2) + 1) * 2.4 * m.u;
              if (bx + bw <= midX + midW) {
                ctx.fillRect(bx, barY, bw, barH);
              }
              bx += bw + gap;
              idx++;
            }
          }
        }

        if (
          drawFittedSingleLineText(
            ctx,
            trimmedFooter.toUpperCase(),
            alignedX(midX, midW, footerAlign),
            midH >= 28 ? midY + midH - 2 * m.u : midY + midH * 0.5,
            midW,
            serialFontMax,
            serialFontMin,
            '700',
            footerFontFamily,
            footerInkRgba(
              hasReadableContrast(ftLightBg ? '#1E293B' : '#94A3B8', ftBgHex)
                ? ftLightBg
                  ? '#1E293B'
                  : '#94A3B8'
                : getContrastInk(ftBgHex, '#0F172A', '#F8FAFC')
            ),
            footerAlign,
            midH >= 28 ? 'bottom' : 'middle',
            footerEffect,
            m.u
          )
        ) {
          recordTruncation(result, 'Footer');
        }
      } else {
        recordTruncation(result, 'Footer');
      }
    }
  } else if (card.preset === 'noir') {
    const resolveNoirLabelInk = (bgHex: string) =>
      isLightHexColor(bgHex)
        ? '#111111'
        : (getWcagContrastRatio(accentColor, bgHex) ?? 0) >= 5.5
          ? accentColor
          : ensureLegibleOnDark(accentColor, '#FDE68A', bgHex);
    const resolveNoirValueFallback = (bgHex: string) =>
      hasReadableContrast(card.style.textColor, bgHex)
        ? card.style.textColor
        : getContrastInk(bgHex, '#111111', '#FFFFFF');
    const resolveNoirValueInk = (bgHex: string) =>
      rgbaFromHexAndOpacity(resolveNoirValueFallback(bgHex), card.style.textOpacity, 1);
    const noirFooterInk = footerInkRgba(
      ftLightBg
        ? '#111111'
        : ensureLegibleOnDark(accentColor, '#F8FAFC', ftBgHex)
    );
    if (hasLeft) {
      const lx = footerRect.x + offLeft.x;
      const ly = leftPillY;
      const slBgHex = slStyle?.bgColor ?? panelColor;
      ctx.fillStyle = slBgRgba(panelColor, card.style.panelOpacity, 1);
      ctx.fillRect(lx, ly, leftPillW, leftPillH);
      ctx.strokeStyle = slBorderRgba(statLeftColor, 1);
      ctx.lineWidth = 2.5 * m.u;
      ctx.strokeRect(lx, ly, leftPillW, leftPillH);
      if (
        drawStatSplitContent(
          ctx,
          lx,
          ly,
          leftPillW,
          leftPillH,
          statLeftLabel,
          statLeftValue,
          slTextRgba(resolveNoirLabelInk(slBgHex)),
          hasSlText ? slTextRgba(resolveNoirValueFallback(slBgHex)) : resolveNoirValueInk(slBgHex),
          statLeftLabelFont,
          statLeftValueFont,
          fonts.headingWeight,
          10 * m.u,
          Math.round(15 * m.u),
          Math.max(7, Math.round(11 * m.u)),
          Math.round(23 * m.u),
          Math.max(8, Math.round(13 * m.u)),
          0.52,
          0.52,
          statLeftAlign,
          statLeftEffect,
          m.u
        )
      ) {
        recordTruncation(result, 'Stats');
      }
    }
    if (hasRight) {
      const rx = footerRect.x + footerRect.w - rightPillW + offRight.x;
      const ry = rightPillY;
      const srBgHex = srStyle?.bgColor ?? panelColor;
      ctx.fillStyle = srBgRgba(panelColor, card.style.panelOpacity, 1);
      ctx.fillRect(rx, ry, rightPillW, rightPillH);
      ctx.strokeStyle = srBorderRgba(statRightColor, 1);
      ctx.lineWidth = 2.5 * m.u;
      ctx.strokeRect(rx, ry, rightPillW, rightPillH);
      if (
        drawStatSplitContent(
          ctx,
          rx,
          ry,
          rightPillW,
          rightPillH,
          statRightLabel,
          statRightValue,
          srTextRgba(resolveNoirLabelInk(srBgHex)),
          hasSrText ? srTextRgba(resolveNoirValueFallback(srBgHex)) : resolveNoirValueInk(srBgHex),
          statRightLabelFont,
          statRightValueFont,
          fonts.headingWeight,
          10 * m.u,
          Math.round(15 * m.u),
          Math.max(7, Math.round(11 * m.u)),
          Math.round(23 * m.u),
          Math.max(8, Math.round(13 * m.u)),
          0.52,
          0.52,
          statRightAlign,
          statRightEffect,
          m.u
        )
      ) {
        recordTruncation(result, 'Stats');
      }
    }
    if (trimmedFooter) {
      drawCenteredFooterBand(
        hasLeft ? leftPillW + 10 * m.u : 0,
        hasRight ? rightPillW + 10 * m.u : 0,
        footerRect.y + offFooter.y,
        footerRect.h,
        trimmedFooter,
        Math.max(8, Math.round(14 * m.u)),
        Math.max(7, Math.round(11 * m.u)),
        noirFooterInk
      );
    }
  } else if (card.preset === 'minimal') {
    const slBgHex = slStyle?.bgColor ?? panelColor;
    const srBgHex = srStyle?.bgColor ?? panelColor;
    const leftLabelInk = hasReadableContrast(statLeftColor, slBgHex)
      ? statLeftColor
      : getContrastInk(slBgHex, '#0F172A', '#F8FAFC');
    const rightLabelInk = hasReadableContrast(statRightColor, srBgHex)
      ? statRightColor
      : getContrastInk(srBgHex, '#0F172A', '#F8FAFC');
    const resolveMinValueFallback = (bgHex: string) =>
      hasReadableContrast(card.style.textColor, bgHex)
        ? card.style.textColor
        : getContrastInk(bgHex, '#0F172A', '#F8FAFC');
    const resolveMinValueInk = (bgHex: string) =>
      rgbaFromHexAndOpacity(resolveMinValueFallback(bgHex), card.style.textOpacity, 1);
    if (hasLeft) {
      const lx = footerRect.x + offLeft.x;
      const ly = leftPillY;
      traceRoundedRect(ctx, lx, ly, leftPillW, leftPillH, 10 * m.u);
      ctx.fillStyle = slBgRgba(panelColor, card.style.panelOpacity, 1);
      ctx.fill();
      ctx.strokeStyle = slBorderRgba(statLeftColor, 1);
      ctx.lineWidth = 2.5 * m.u;
      ctx.stroke();
      if (
        drawStatSplitContent(
          ctx,
          lx,
          ly,
          leftPillW,
          leftPillH,
          statLeftLabel,
          statLeftValue,
          slTextRgba(leftLabelInk),
          hasSlText ? slTextRgba(resolveMinValueFallback(slBgHex)) : resolveMinValueInk(slBgHex),
          statLeftLabelFont,
          statLeftValueFont,
          fonts.headingWeight,
          10 * m.u,
          Math.round(15 * m.u),
          Math.max(7, Math.round(11 * m.u)),
          Math.round(22 * m.u),
          Math.max(8, Math.round(13 * m.u)),
          0.52,
          0.52,
          statLeftAlign,
          statLeftEffect,
          m.u
        )
      ) {
        recordTruncation(result, 'Stats');
      }
    }
    if (hasRight) {
      const rx = footerRect.x + footerRect.w - rightPillW + offRight.x;
      const ry = rightPillY;
      traceRoundedRect(ctx, rx, ry, rightPillW, rightPillH, 10 * m.u);
      ctx.fillStyle = srBgRgba(panelColor, card.style.panelOpacity, 1);
      ctx.fill();
      ctx.strokeStyle = srBorderRgba(statRightColor, 1);
      ctx.lineWidth = 2.5 * m.u;
      ctx.stroke();
      if (
        drawStatSplitContent(
          ctx,
          rx,
          ry,
          rightPillW,
          rightPillH,
          statRightLabel,
          statRightValue,
          srTextRgba(rightLabelInk),
          hasSrText ? srTextRgba(resolveMinValueFallback(srBgHex)) : resolveMinValueInk(srBgHex),
          statRightLabelFont,
          statRightValueFont,
          fonts.headingWeight,
          10 * m.u,
          Math.round(15 * m.u),
          Math.max(7, Math.round(11 * m.u)),
          Math.round(22 * m.u),
          Math.max(8, Math.round(13 * m.u)),
          0.52,
          0.52,
          statRightAlign,
          statRightEffect,
          m.u
        )
      ) {
        recordTruncation(result, 'Stats');
      }
    }
    if (trimmedFooter) {
      drawCenteredFooterBand(
        hasLeft ? leftPillW + 10 * m.u : 0,
        hasRight ? rightPillW + 10 * m.u : 0,
        footerRect.y + offFooter.y,
        footerRect.h,
        trimmedFooter,
        Math.max(8, Math.round(14 * m.u)),
        Math.max(7, Math.round(11 * m.u)),
        footerInkRgba(
          hasReadableContrast(ftLightBg ? '#475569' : '#CBD5E1', ftBgHex)
            ? ftLightBg
              ? '#475569'
              : '#CBD5E1'
            : getContrastInk(ftBgHex, '#0F172A', '#F8FAFC')
        )
      );
    }
  }

  ctx.restore();
}


function drawStatSplitContent(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  labelColor: string,
  valueColor: string,
  labelFamily: string,
  valueFamily: string,
  valueWeight: string,
  padX: number,
  labelSize: number,
  labelMin: number,
  valueSize: number,
  valueMin: number,
  labelYRatio = 0.52,
  valueYRatio = 0.52,
  align: TextAlign = 'left',
  textEffect?: ResolvedTextEffect | null,
  effectScale = 1
): boolean {
  const hasLbl = label.trim().length > 0;
  const hasVal = value.trim().length > 0;
  const safePadX = Math.min(padX, Math.max(4, w * 0.14));
  const innerW = Math.max(8, w - safePadX * 2);
  const innerH = Math.max(10, h - 6);
  const heightCap = Math.max(7, Math.floor(innerH * 0.62));
  const effLblMax = Math.max(7, Math.min(heightCap, Math.max(labelMin, labelSize)));
  const effLblMin = Math.min(effLblMax, Math.max(7, labelMin));
  const effValMax = Math.max(7, Math.min(heightCap, Math.max(valueMin, valueSize)));
  const effValMin = Math.min(effValMax, Math.max(7, valueMin));

  const statClip = textEffect ? getTextEffectClipPad(textEffect, effectScale, -2) : null;
  ctx.save();
  ctx.beginPath();
  if (statClip) {
    ctx.rect(
      x - statClip.left,
      y - statClip.top,
      Math.max(1, w + statClip.left + statClip.right),
      Math.max(1, h + statClip.top + statClip.bottom)
    );
  } else {
    ctx.rect(x + 2, y + 2, Math.max(1, w - 4), Math.max(1, h - 4));
  }
  ctx.clip();

  try {
    if (!hasLbl && hasVal) {
      return drawFittedSingleLineText(
        ctx,
        value,
        align === 'left' ? x + safePadX : align === 'right' ? x + w - safePadX : x + w * 0.5,
        y + h * valueYRatio,
        innerW,
        effValMax,
        effValMin,
        valueWeight,
        valueFamily,
        valueColor,
        align,
        'middle',
        textEffect,
        effectScale
      );
    }
    if (hasLbl && !hasVal) {
      return drawFittedSingleLineText(
        ctx,
        label.toUpperCase(),
        align === 'left' ? x + safePadX : align === 'right' ? x + w - safePadX : x + w * 0.5,
        y + h * labelYRatio,
        innerW,
        effLblMax,
        effLblMin,
        '700',
        labelFamily,
        labelColor,
        align,
        'middle',
        textEffect,
        effectScale
      );
    }

    if (align === 'center') {
      const combinedMax = Math.min(heightCap, Math.round((effLblMax + effValMax) * 0.48));
      const combinedMin = Math.min(combinedMax, Math.min(effLblMin, effValMin));
      return drawFittedSingleLineText(
        ctx,
        `${label.toUpperCase()} ${value}`.trim(),
        x + w * 0.5,
        y + h * valueYRatio,
        innerW,
        combinedMax,
        combinedMin,
        valueWeight,
        valueFamily,
        valueColor,
        'center',
        'middle',
        textEffect,
        effectScale
      );
    }

    const mCtx = getMeasureContext() ?? ctx;
    mCtx.font = `700 ${effLblMax}px ${labelFamily}`;
    const desiredLblW = mCtx.measureText(label.toUpperCase()).width;
    mCtx.font = `${valueWeight} ${effValMax}px ${valueFamily}`;
    const desiredValW = mCtx.measureText(value).width;
    const availW = Math.max(8, innerW - 4);
    let labelSlotW = availW * 0.48;
    let valueSlotW = availW * 0.48;
    if (desiredLblW + desiredValW <= availW) {
      const slack = availW - (desiredLblW + desiredValW);
      labelSlotW = desiredLblW + slack * 0.5;
      valueSlotW = desiredValW + slack * 0.5;
    } else {
      const minSlot = availW * 0.25;
      const totalDesired = Math.max(1, desiredLblW + desiredValW);
      const propLbl = availW * (desiredLblW / totalDesired);
      labelSlotW = Math.max(minSlot, Math.min(availW - minSlot, propLbl));
      valueSlotW = availW - labelSlotW;
    }

    if (align === 'right') {
      const t1 = drawFittedSingleLineText(
        ctx,
        value,
        x + safePadX,
        y + h * valueYRatio,
        valueSlotW,
        effValMax,
        effValMin,
        valueWeight,
        valueFamily,
        valueColor,
        'left',
        'middle',
        textEffect,
        effectScale
      );
      const t2 = drawFittedSingleLineText(
        ctx,
        label.toUpperCase(),
        x + w - safePadX,
        y + h * labelYRatio,
        labelSlotW,
        effLblMax,
        effLblMin,
        '700',
        labelFamily,
        labelColor,
        'right',
        'middle',
        textEffect,
        effectScale
      );
      return t1 || t2;
    }

    const t1 = drawFittedSingleLineText(
      ctx,
      label.toUpperCase(),
      x + safePadX,
      y + h * labelYRatio,
      labelSlotW,
      effLblMax,
      effLblMin,
      '700',
      labelFamily,
      labelColor,
      'left',
      'middle',
      textEffect,
      effectScale
    );
    const t2 = drawFittedSingleLineText(
      ctx,
      value,
      x + w - safePadX,
      y + h * valueYRatio,
      valueSlotW,
      effValMax,
      effValMin,
      valueWeight,
      valueFamily,
      valueColor,
      'right',
      'middle',
      textEffect,
      effectScale
    );
    return t1 || t2;
  } finally {
    ctx.restore();
  }
}

function drawTcgStatPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  fill: string,
  stroke: string,
  labelFamily: string,
  valueFamily: string,
  valueWeight: string,
  u: number,
  align: TextAlign = 'left',
  explicitLabelInk?: string,
  explicitValueInk?: string,
  contrastHex = fill,
  textEffect?: ResolvedTextEffect | null
): boolean {
  traceRoundedRect(ctx, x, y, w, h, 10 * u);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 3.5 * u;
  ctx.stroke();

  const ink = explicitValueInk ?? getContrastInk(contrastHex, '#111111', '#FFFFFF');
  const labelInk =
    explicitLabelInk ??
    (isLightHexColor(contrastHex) ? 'rgba(17,17,17,0.82)' : 'rgba(255,255,255,0.85)');

  return drawStatSplitContent(
    ctx,
    x,
    y,
    w,
    h,
    label,
    value,
    labelInk,
    ink,
    labelFamily,
    valueFamily,
    valueWeight,
    14 * u,
    Math.round(15 * u),
    Math.max(7, Math.round(11 * u)),
    Math.round(27 * u),
    Math.max(8, Math.round(14 * u)),
    0.52,
    0.52,
    align,
    textEffect,
    u
  );
}

function drawZineStatBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  bg: string,
  fg: string,
  strokeColor: string,
  labelFamily: string,
  valueFamily: string,
  valueWeight: string,
  u: number,
  align: TextAlign = 'left',
  textEffect?: ResolvedTextEffect | null
): boolean {
  ctx.fillStyle = strokeColor;
  ctx.fillRect(x + 5 * u, y + 5 * u, w, h);
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 4 * u;
  ctx.strokeRect(x, y, w, h);

  return drawStatSplitContent(
    ctx,
    x,
    y,
    w,
    h,
    label,
    value,
    fg,
    fg,
    labelFamily,
    valueFamily,
    valueWeight,
    12 * u,
    Math.round(14.5 * u),
    Math.max(7, Math.round(11 * u)),
    Math.round(25 * u),
    Math.max(8, Math.round(14 * u)),
    0.52,
    0.52,
    align,
    textEffect,
    u
  );
}

function drawScifiStatCell(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  accent: string,
  panelColor: string,
  labelFamily: string,
  valueFamily: string,
  valueWeight: string,
  u: number,
  align: TextAlign = 'left',
  explicitBg = hexToRgba(panelColor, 0.95),
  explicitLabelInk?: string,
  explicitValueInk?: string,
  textEffect?: ResolvedTextEffect | null,
  fallbackLabelAccentHex?: string
): boolean {
  traceChamferRect(ctx, x, y, w, h, 10 * u);
  ctx.fillStyle = explicitBg;
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.5 * u;
  ctx.stroke();

  const valInk = explicitValueInk ?? getContrastInk(panelColor, '#090D16', '#FFFFFF');
  const labelAccent = fallbackLabelAccentHex ?? accent;
  const lblInk =
    explicitLabelInk ??
    (isLightHexColor(panelColor)
      ? hasReadableContrast(labelAccent, panelColor)
        ? labelAccent
        : '#0F172A'
      : ensureLegibleOnDark(labelAccent, '#00F0FF', panelColor));

  return drawStatSplitContent(
    ctx,
    x,
    y,
    w,
    h,
    label,
    value,
    lblInk,
    valInk,
    labelFamily,
    valueFamily,
    valueWeight,
    12 * u,
    Math.round(13 * u),
    Math.max(7, Math.round(10 * u)),
    Math.round(22 * u),
    Math.max(8, Math.round(13 * u)),
    0.5,
    0.52,
    align,
    textEffect,
    u
  );
}

export function renderFoilSnapshotToCanvas(
  canvas: HTMLCanvasElement,
  card: CardState,
  foilModeOrLayers: FoilMode | readonly FoilLayerConfig[],
  options: Omit<RenderCardOptions, 'includeBleed'> & {
    tilt?: FoilTiltState;
    includeBleed?: boolean;
  }
): FoilSnapshotResult {
  const includeBleed = Boolean(options.includeBleed);
  const spec = resolveCardFormatSpec(card.format, card.customSize, card.bleedPreset);
  const baseW = includeBleed ? spec.bleedWidthPx : spec.trimWidthPx;
  const baseH = includeBleed ? spec.bleedHeightPx : spec.trimHeightPx;
  const { width, height, effectiveDpi } = computeFoilSnapshotDims(
    baseW,
    baseH,
    options.targetWidth,
    options.targetHeight
  );
  const res = renderCardToCanvas(canvas, card, {
    ...options,
    includeBleed,
    targetWidth: width,
    targetHeight: height,
    isExport: options.isExport ?? true,
  });

  if (options.lowInk) {
    return { ...res, width, height, effectiveDpi };
  }

  const activeLayers = Array.isArray(foilModeOrLayers)
    ? foilModeOrLayers.filter((l) => l.enabled)
    : createDefaultFoilLayers(foilModeOrLayers as FoilMode);

  if (activeLayers.length === 0) {
    return { ...res, width, height, effectiveDpi };
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { ...res, width, height, effectiveDpi };
  }

  const tilt = options.tilt ?? { rx: -8, ry: 12, lx: 62, ly: 64 };
  applyFoilLayersWithScratch(ctx, activeLayers, width, height, tilt);
  return { ...res, width, height, effectiveDpi };
}
