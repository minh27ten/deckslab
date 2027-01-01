import { resolveCardFontFamilies, resolveElementFontFamily } from './fontUtils';
import { clampFiniteNumber, resolveCardFormatSpec, resolveRarityVisual } from './presets';
import { getMeasureContext } from './rendererCache';
import { clampMediaScale } from './transformUtils';
import type {
  CardFormatSpec,
  CardState,
  DraggableElementId,
  ImageOverlayLayer,
  LayoutMetrics,
  Rect,
  ResizableElementId,
} from './types';

export type { LayoutMetrics, Rect } from './types';

export function computeSafeAreaRect(m: LayoutMetrics, spec: CardFormatSpec): Rect {
  return {
    x: m.ox + spec.safePx,
    y: m.oy + spec.safePx,
    w: Math.max(1, m.tw - spec.safePx * 2),
    h: Math.max(1, m.th - spec.safePx * 2),
  };
}

export function computeRarityMetrics(
  card: CardState,
  u: number,
  borderPx: number,
  safePx: number,
  bleedX: number,
  tw: number,
  artRect: Rect,
  titleRect: Rect,
  defaultTitleRight: number
): { rect: Rect; tagW: number; cx: number; cy: number } {
  const rarity = card.style.showRarityBadge
    ? resolveRarityVisual(card.content.rarity, card.customRarities)
    : null;
  const label = (rarity?.label ?? 'COMMON').toUpperCase();
  const baseFonts = resolveCardFontFamilies(card);
  const rarityFontFamily = resolveElementFontFamily(card, 'rarity', baseFonts.monoFamily);
  const mCtx = getMeasureContext();

  if (card.preset === 'tcg') {
    const cx = artRect.x + artRect.w - 30 * u;
    const cy = artRect.y + artRect.h;
    return { rect: { x: cx - 18 * u, y: cy - 18 * u, w: 36 * u, h: 36 * u }, tagW: 36 * u, cx, cy };
  }
  if (card.preset === 'noir') {
    const halfW = 16 * u;
    const noirStrokeInner =
      Math.max(38 * u, borderPx * 0.5 + 18 * u) + Math.max(3, borderPx * 0.55) * 0.5;
    const innerFrameRight = bleedX + tw - noirStrokeInner;
    const safeRight = bleedX + tw - safePx;
    const rightInset = Math.max(
      halfW + 10 * u,
      defaultTitleRight - safeRight + halfW,
      defaultTitleRight - innerFrameRight + halfW
    );
    const cx = Math.max(titleRect.x + halfW + 4 * u, titleRect.x + titleRect.w - rightInset);
    const cy = titleRect.y + titleRect.h * 0.5;
    return { rect: { x: cx - halfW, y: cy - halfW, w: 32 * u, h: 32 * u }, tagW: 32 * u, cx, cy };
  }
  if (card.preset === 'minimal') {
    const halfW = 14 * u;
    const minStrokeInner =
      Math.max(14 * u, borderPx * 0.45) + Math.max(2, borderPx * 0.35) * 0.5;
    const innerFrameRight = bleedX + tw - minStrokeInner;
    const safeRight = bleedX + tw - safePx;
    const rightInset = Math.max(
      halfW + 10 * u,
      defaultTitleRight - safeRight + halfW,
      defaultTitleRight - innerFrameRight + halfW
    );
    const cx = Math.max(titleRect.x + halfW + 4 * u, titleRect.x + titleRect.w - rightInset);
    const cy = titleRect.y + titleRect.h * 0.5;
    return { rect: { x: cx - halfW, y: cy - halfW, w: 28 * u, h: 28 * u }, tagW: 28 * u, cx, cy };
  }
  if (card.preset === 'zine') {
    const fontSize = Math.max(9, Math.round(17 * u));
    const maxBadgeW = Math.min(200 * u, artRect.w * 0.48);
    let lw = Math.min(maxBadgeW, Math.max(54 * u, label.length * fontSize * 0.62 + 22 * u));
    if (mCtx) {
      mCtx.font = `700 ${fontSize}px ${rarityFontFamily}`;
      lw = Math.min(maxBadgeW, mCtx.measureText(label).width + 22 * u);
    }
    const lh = 30 * u;
    const rx = artRect.x + artRect.w - 18 * u;
    const ry = artRect.y + 22 * u;
    const padY = 6 * u;
    const tiltDrop = lw * Math.sin(0.07);
    return {
      rect: { x: rx - lw, y: ry - lh * 0.5 - padY, w: lw, h: lh + padY * 2 + tiltDrop },
      tagW: lw,
      cx: rx,
      cy: ry,
    };
  }
  // pixel / scifi
  const isPixel = card.preset === 'pixel';
  const tagFontSize = Math.max(10, Math.round((isPixel ? 13.5 : 14.5) * u));
  const maxTagW = Math.min(196 * u, titleRect.w * 0.38);
  const padExtra = (isPixel ? 16 : 18) * u;
  let tagW = Math.min(maxTagW, Math.max(48 * u, label.length * tagFontSize * 0.62 + padExtra));
  if (mCtx) {
    mCtx.font = `700 ${tagFontSize}px ${rarityFontFamily}`;
    tagW = Math.min(maxTagW, mCtx.measureText(label).width + padExtra);
  }
  const tagH = Math.max(18, (isPixel ? 24 : 26) * u);
  const rightMargin = (isPixel ? 10 : 12) * u;
  const tx = titleRect.x + titleRect.w - tagW - rightMargin;
  const ty = titleRect.y + (titleRect.h - tagH) * 0.5 + (isPixel ? 2 * u : 0);
  return {
    rect: { x: tx, y: ty, w: tagW, h: tagH },
    tagW,
    cx: tx + tagW * 0.5,
    cy: ty + tagH * 0.5,
  };
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * Shared single-source-of-truth insets for the title/subtitle text region, ensuring
 * `computeLayout` hit boxes and `drawTitleLayer` always match even under extreme drags.
 */
export function computeTitleTextInsets(
  card: CardState,
  titleRect: Rect,
  costRect: Rect,
  rarityRect: Rect,
  u: number
): {
  leftInset: number;
  rightReserve: number;
  titleTextX: number;
  titleTextW: number;
} {
  const costVisible =
    card.style.showCostBadge &&
    card.layers.some((l) => l.id === 'cost' && l.visible) &&
    card.content.cost.trim().length > 0;
  const costCx = costRect.x + costRect.w * 0.5;
  const costOverlapsTitleY =
    costVisible &&
    costRect.y + costRect.h > titleRect.y &&
    costRect.y < titleRect.y + titleRect.h;
  const costOnLeft = costOverlapsTitleY && costCx < titleRect.x + titleRect.w * 0.45;
  const costOnRight = costOverlapsTitleY && costCx > titleRect.x + titleRect.w * 0.55;
  let leftInset = costOnLeft
    ? Math.min(titleRect.w * 0.42, Math.max(16 * u, costRect.x + costRect.w - titleRect.x + 12 * u))
    : 16 * u;
  const baseRightReserve = card.preset === 'zine' ? 16 * u : 18 * u;
  let rightReserve = costOnRight
    ? Math.min(
        titleRect.w * 0.42,
        Math.max(18 * u, titleRect.x + titleRect.w - costRect.x + 12 * u)
      )
    : baseRightReserve;
  const rarityActive =
    card.style.showRarityBadge &&
    resolveRarityVisual(card.content.rarity, card.customRarities) !== null &&
    (card.preset === 'pixel' ||
      card.preset === 'scifi' ||
      card.preset === 'noir' ||
      card.preset === 'minimal');
  if (rarityActive && rectsOverlap(rarityRect, titleRect)) {
    const rarityOnLeft = rarityRect.x + rarityRect.w * 0.5 < titleRect.x + titleRect.w * 0.5;
    if (rarityOnLeft) {
      const rarLeftReserve = Math.max(0, rarityRect.x + rarityRect.w - titleRect.x + 10 * u);
      leftInset = Math.max(leftInset, Math.min(titleRect.w * 0.48, rarLeftReserve));
    } else {
      const rarReserve = Math.max(0, titleRect.x + titleRect.w - rarityRect.x + 10 * u);
      rightReserve = Math.max(rightReserve, Math.min(titleRect.w * 0.48, rarReserve));
    }
  }
  const titleTextX = titleRect.x + leftInset;
  let titleTextW = titleRect.w - leftInset - rightReserve;
  const minTitleW = Math.min(titleRect.w, 24 * u);
  if (titleTextW < minTitleW) {
    const totalReserves = leftInset + rightReserve;
    const maxReserves = Math.max(0, titleRect.w - minTitleW);
    if (totalReserves > 0) {
      const ratio = maxReserves / totalReserves;
      leftInset *= ratio;
      rightReserve *= ratio;
    }
    titleTextW = Math.max(0, titleRect.w - leftInset - rightReserve);
    return { leftInset, rightReserve, titleTextX: titleRect.x + leftInset, titleTextW };
  }
  return { leftInset, rightReserve, titleTextX, titleTextW };
}

export function computeStatPillBaseY(
  footerRect: Rect,
  oy: number,
  th: number,
  u: number,
  pillH: number
): number {
  const statMinH = Math.max(28, Math.round(32 * u));
  const basePillH = Math.max(
    statMinH,
    footerRect.h > 0 ? Math.min(footerRect.h * 0.84, 62 * u) : 44 * u
  );
  const basePillY = footerRect.y + (footerRect.h - basePillH) * 0.5;
  const maxPillBottom = oy + th - 6 * u;
  return pillH > basePillH && basePillY + pillH > maxPillBottom
    ? Math.min(basePillY, Math.max(oy + 6 * u, maxPillBottom - pillH))
    : basePillY;
}

export function getFooterSideGap(preset: CardState['preset'], u: number): number {
  if (preset === 'scifi') return 12 * u;
  if (preset === 'noir' || preset === 'minimal') return 10 * u;
  return 8 * u;
}

export function computeLayout(card: CardState, includeBleed: boolean): LayoutMetrics {
  const spec = resolveCardFormatSpec(card.format, card.customSize, card.bleedPreset);
  const tw = spec.trimWidthPx;
  const th = spec.trimHeightPx;
  const bleedX = includeBleed ? (spec.bleedWidthPx - tw) / 2 : 0;
  const bleedY = includeBleed ? (spec.bleedHeightPx - th) / 2 : 0;
  const totalW = includeBleed ? spec.bleedWidthPx : tw;
  const totalH = includeBleed ? spec.bleedHeightPx : th;

  const u = Math.min(tw, th * 0.78) / 750; // 1.0 on Poker (750x1050)
  const rawBorderW = clampFiniteNumber(card.style.borderWidth, 2, 16, 6);
  const borderPx = Math.max(3, rawBorderW * 3.1 * u);
  // Reserve extra safe padding for Zine's offset hard shadows and thick outer borders
  const zineShadowPad = card.preset === 'zine' ? 9 * u : 0;
  const outerFrameInset =
    card.preset === 'noir'
      ? Math.max(38 * u, borderPx * 0.5 + 18 * u)
      : Math.max(18 * u, borderPx * 0.5 + 4 * u);
  const borderInnerClearance = outerFrameInset + borderPx * 0.5 + 10 * u;
  const safeMarginX = spec.safePx + 6 * u + zineShadowPad;
  const padX = Math.max(
    safeMarginX,
    borderInnerClearance,
    Math.min(tw * 0.068, Math.max(safeMarginX, 90 * u))
  );
  const innerW = Math.max(48, tw - padX * 2);
  const isSquare = card.format === 'square' || Math.abs(tw - th) < 40;
  const isCompactAspect = isSquare || tw > th;
  const showFooter = card.style.showStatsFooter;
  const statsLayerVisible = card.layers.some((l) => l.id === 'stats' && l.visible);
  const { statLeftLabel, statLeftValue, statRightLabel, statRightValue, footerText } =
    card.content;
  const hasLeftStat =
    statLeftLabel.trim().length > 0 || statLeftValue.trim().length > 0;
  const hasRightStat =
    statRightLabel.trim().length > 0 || statRightValue.trim().length > 0;
  const hasAnyStat = hasLeftStat || hasRightStat;
  const hasFooterText = footerText.trim().length > 0;

  const safeTop = Math.max(spec.safePx + 5 * u, borderInnerClearance);
  const safeBottom = Math.max(
    spec.safePx + 5 * u + zineShadowPad,
    borderInnerClearance + zineShadowPad
  );

  let titleY = Math.max(safeTop, th * 0.056);
  let titleH = Math.min(130 * u, th * (isSquare ? 0.105 : 0.088));
  let artTop = titleY + titleH + th * 0.012;

  if (card.preset === 'pixel') {
    titleY = Math.max(safeTop, th * 0.058);
    titleH = Math.min(130 * u, th * (isSquare ? 0.108 : 0.088));
    artTop = titleY + titleH + th * 0.014;
  } else if (card.preset === 'zine') {
    titleY = Math.max(safeTop, th * 0.052);
    titleH = Math.min(135 * u, th * (isSquare ? 0.115 : 0.098));
    artTop = titleY + titleH + th * 0.014;
  } else if (card.preset === 'scifi') {
    titleY = Math.max(safeTop, th * 0.06);
    titleH = Math.min(130 * u, th * (isSquare ? 0.11 : 0.092));
    artTop = titleY + titleH + th * 0.014;
  } else if (card.preset === 'noir') {
    titleY = Math.max(safeTop, th * 0.058);
    titleH = Math.min(130 * u, th * (isSquare ? 0.108 : 0.09));
    artTop = titleY + titleH + th * 0.014;
  } else if (card.preset === 'minimal') {
    titleY = Math.max(safeTop, th * 0.054);
    titleH = Math.min(130 * u, th * (isSquare ? 0.104 : 0.086));
    artTop = titleY + titleH + th * 0.014;
  }

  const footerH = !statsLayerVisible
    ? 0
    : showFooter && hasAnyStat
      ? Math.min(130 * u, th * (isSquare ? 0.11 : 0.088))
      : hasFooterText
        ? Math.min(64 * u, th * 0.042)
        : 0;
  const footerGap = footerH > 0 ? th * 0.014 : 0;
  const footerY = th - footerH - Math.max(safeBottom, th * 0.048);

  const rawArtPctNum = Number.isFinite(card.style.artHeightPct) ? card.style.artHeightPct : 39;
  const rawArtPct = Math.min(60, Math.max(20, rawArtPctNum)) / 100;
  const effectiveArtPct = isCompactAspect ? rawArtPct * 0.86 : rawArtPct;
  const availableMainH = Math.max(36, footerY - footerGap - artTop - th * 0.016);
  const minBodyH = Math.min(availableMainH * 0.48, Math.max(60 * u, th * 0.13));
  const minArtH = Math.min(availableMainH * 0.5, Math.max(70 * u, th * 0.18));
  const maxArtH = Math.max(minArtH, availableMainH - minBodyH);
  const artH = Math.min(maxArtH, Math.max(minArtH, th * effectiveArtPct));

  const bodyTop = artTop + artH + th * 0.016;
  const bodyH = Math.max(Math.min(54 * u, availableMainH * 0.45), footerY - bodyTop - footerGap);

  const costRadius = Math.max(12, Math.min(titleH * 0.54, Math.max(22, 41 * u)));
  // Keep Cost badge & outer stroke strictly inside -3mm safe margin
  const costX = Math.max(
    bleedX + spec.safePx + costRadius + 4 * u,
    bleedX + padX + costRadius * 0.88
  );
  const baseCostCenter = {
    x: costX,
    y: bleedY + titleY + titleH * 0.5,
    r: costRadius,
  };

  const offsets = card.layout?.offsets ?? {};
  const sizeDeltas = card.layout?.sizeDeltas ?? {};
  const off = (id: DraggableElementId) => offsets[id] ?? { x: 0, y: 0 };
  const sz = (id: ResizableElementId) => sizeDeltas[id] ?? { dw: 0, dh: 0 };

  const artOff = off('artBox');
  const titleOff = off('title');
  const subOff = off('subtitle');
  const costOff = off('cost');
  const rarityOff = off('rarity');
  const bodyOff = off('body');
  const statLeftOff = off('statLeft');
  const statRightOff = off('statRight');
  const footerOff = off('footer');

  const artSz = sz('artBox');
  const titleSz = sz('title');
  const subSz = sz('subtitle');
  const costSz = sz('cost');
  const rarSz = sz('rarity');
  const bodySz = sz('body');
  const statLeftSz = sz('statLeft');
  const statRightSz = sz('statRight');
  const footerSz = sz('footer');

  const artRect: Rect = {
    x: bleedX + padX + artOff.x,
    y: bleedY + artTop + artOff.y,
    w: Math.max(90 * u, innerW + artSz.dw),
    h: Math.max(60 * u, artH + artSz.dh),
  };
  const titleRect: Rect = {
    x: bleedX + padX + titleOff.x,
    y: bleedY + titleY + titleOff.y,
    w: Math.max(100 * u, innerW + titleSz.dw),
    h: Math.max(Math.max(24, 42 * u), titleH + titleSz.dh),
  };
  const bodyRect: Rect = {
    x: bleedX + padX + bodyOff.x,
    y: bleedY + bodyTop + bodyOff.y,
    w: Math.max(100 * u, innerW + bodySz.dw),
    h: Math.max(54 * u, bodyH + bodySz.dh),
  };
  const footerRect: Rect = {
    x: bleedX + padX,
    y: bleedY + footerY,
    w: innerW,
    h: footerH,
  };
  const costCenter = {
    x: baseCostCenter.x + costOff.x,
    y: baseCostCenter.y + costOff.y,
    r: baseCostCenter.r,
  };
  const costW = Math.max(24, costCenter.r * 2 + costSz.dw);
  const costH = Math.max(24, costCenter.r * 2 + costSz.dh);
  const costRect: Rect = {
    x: costCenter.x - costW * 0.5,
    y: costCenter.y - costH * 0.5,
    w: costW,
    h: costH,
  };

  const hasTitle = card.content.title.trim().length > 0;
  const hasSub = card.content.subtitle.trim().length > 0;
  const pillW = Math.min(185 * u, innerW * 0.34);
  const pillH = footerH > 0 ? Math.min(footerH * 0.84, 62 * u) : 44 * u;
  const statMinW = Math.min(innerW * 0.44, Math.max(36, Math.round(76 * u)));
  const statMinH = Math.max(28, Math.round(32 * u));
  const statLeftW = Math.max(statMinW, pillW + statLeftSz.dw);
  const statLeftH = Math.max(statMinH, Math.max(statMinH, pillH) + statLeftSz.dh);
  const statRightW = Math.max(statMinW, pillW + statRightSz.dw);
  const statRightH = Math.max(statMinH, Math.max(statMinH, pillH) + statRightSz.dh);
  const leftPillY = computeStatPillBaseY(footerRect, bleedY, th, u, statLeftH) + statLeftOff.y;
  const rightPillY = computeStatPillBaseY(footerRect, bleedY, th, u, statRightH) + statRightOff.y;

  const rarityInfo = computeRarityMetrics(
    card,
    u,
    borderPx,
    spec.safePx,
    bleedX,
    tw,
    artRect,
    titleRect,
    bleedX + padX + innerW
  );
  const rarityRect: Rect = {
    x: rarityInfo.rect.x + rarityOff.x,
    y: rarityInfo.rect.y + rarityOff.y,
    w: Math.max(20 * u, rarityInfo.rect.w + rarSz.dw),
    h: Math.max(18 * u, rarityInfo.rect.h + rarSz.dh),
  };

  const { titleTextX, titleTextW } = computeTitleTextInsets(
    card,
    titleRect,
    costRect,
    rarityRect,
    u
  );

  const footerSideGap = getFooterSideGap(card.preset, u);
  const pixelLeftReserve =
    card.preset === 'pixel' ? Math.min(statLeftW, Math.max(24, statLeftW - 10 * u)) + 12 * u : statLeftW + footerSideGap;
  const pixelRightReserve =
    card.preset === 'pixel' ? Math.min(statRightW, Math.max(24, statRightW - 10 * u)) + 12 * u : statRightW + footerSideGap;
  const pixelEmptyReserve = card.preset === 'pixel' && showFooter && hasAnyStat ? 10 * u : 0;
  const footerLeftReserve = showFooter && hasLeftStat ? pixelLeftReserve : pixelEmptyReserve;
  const footerRightReserve = showFooter && hasRightStat ? pixelRightReserve : pixelEmptyReserve;
  const rawFooterMidW = footerRect.w - footerLeftReserve - footerRightReserve;
  const baseSubH = hasTitle ? titleRect.h * 0.44 : titleRect.h * 0.58;
  const hasFooterSizeDelta = footerSz.dw !== 0 || footerSz.dh !== 0;
  const footerBaseW = rawFooterMidW >= 24 ? rawFooterMidW : Math.max(48 * u, 24);
  const footerMinW = Math.min(48 * u, footerBaseW);

  const elementRects: Record<DraggableElementId, Rect> = {
    artBox: { ...artRect },
    title: {
      x: titleTextX,
      y: titleRect.y,
      w: titleTextW,
      h: hasSub ? titleRect.h * (hasTitle ? 0.56 : 0.42) : titleRect.h,
    },
    subtitle: {
      x: titleTextX + subOff.x,
      y:
        (hasTitle ? titleRect.y + titleRect.h * 0.56 : titleRect.y + titleRect.h * 0.42) +
        subOff.y,
      w: Math.max(48 * u, Math.max(48 * u, titleTextW) + subSz.dw),
      h: Math.max(16 * u, baseSubH + subSz.dh),
    },
    cost: costRect,
    rarity: rarityRect,
    body: { ...bodyRect },
    statLeft: {
      x: footerRect.x + statLeftOff.x,
      y: leftPillY,
      w: statLeftW,
      h: statLeftH,
    },
    statRight: {
      x: footerRect.x + footerRect.w - statRightW + statRightOff.x,
      y: rightPillY,
      w: statRightW,
      h: statRightH,
    },
    footer:
      rawFooterMidW < 24 && !hasFooterSizeDelta
        ? { x: footerRect.x + footerLeftReserve + footerOff.x, y: footerRect.y + footerOff.y, w: 0, h: 0 }
        : {
            x: footerRect.x + footerLeftReserve + footerOff.x,
            y: footerRect.y + footerOff.y,
            w: Math.max(footerMinW, footerBaseW + footerSz.dw),
            h: Math.max(20 * u, Math.max(footerH, 32 * u) + footerSz.dh),
          },
  };

  return {
    totalW,
    totalH,
    ox: bleedX,
    oy: bleedY,
    tw,
    th,
    u,
    borderPx,
    artRect,
    titleRect,
    bodyRect,
    footerRect,
    costCenter,
    elementRects,
  };
}

export function computeOverlayBaseGeometry(
  overlay: ImageOverlayLayer,
  m: LayoutMetrics,
  imgW: number,
  imgH: number
): { cx: number; cy: number; baseW: number; baseH: number } {
  const safeW = Number.isFinite(imgW) && imgW > 0 ? imgW : 1;
  const safeH = Number.isFinite(imgH) && imgH > 0 ? imgH : 1;
  const ovX = Number.isFinite(overlay.x) ? overlay.x : 0;
  const ovY = Number.isFinite(overlay.y) ? overlay.y : 0;

  if (overlay.clipToArtBox) {
    const baseScale = Math.min(m.artRect.w / safeW, m.artRect.h / safeH) * 0.85;
    return {
      cx: m.artRect.x + m.artRect.w * 0.5 + (ovX / 100) * m.artRect.w * 0.5,
      cy: m.artRect.y + m.artRect.h * 0.5 + (ovY / 100) * m.artRect.h * 0.5,
      baseW: safeW * baseScale,
      baseH: safeH * baseScale,
    };
  }

  const baseScale = Math.min((m.tw * 0.65) / safeW, (m.th * 0.65) / safeH);
  return {
    cx: m.ox + m.tw * 0.5 + (ovX / 100) * m.tw * 0.5,
    cy: m.oy + m.th * 0.5 + (ovY / 100) * m.th * 0.5,
    baseW: safeW * baseScale,
    baseH: safeH * baseScale,
  };
}

/**
 * Computes the logical 300-DPI bounding box for a composite image overlay layer,
 * shared identically by Canvas rendering and pointer hit-testing/selection boxes.
 */
export function computeOverlayDrawRect(
  overlay: ImageOverlayLayer,
  m: LayoutMetrics,
  imgW: number,
  imgH: number
): Rect {
  const scaleFactorX = clampMediaScale(overlay.scaleX ?? overlay.scale, 100) / 100;
  const scaleFactorY = clampMediaScale(overlay.scaleY ?? overlay.scale, 100) / 100;
  const { cx, cy, baseW, baseH } = computeOverlayBaseGeometry(overlay, m, imgW, imgH);
  const drawW = baseW * scaleFactorX;
  const drawH = baseH * scaleFactorY;
  return { x: cx - drawW * 0.5, y: cy - drawH * 0.5, w: drawW, h: drawH };
}

/**
 * Computes tight interactive resize delta bounds for `ResizableElementId` so dragging past
 * minimum dimensions never builds up dead-zone offsets.
 */
export function getElementResizeBounds(
  card: CardState,
  includeBleed: boolean,
  id: ResizableElementId
): { minDw: number; maxDw: number; minDh: number; maxDh: number } {
  const { [id]: _ignoredDelta, ...remainingSizeDeltas } = card.layout.sizeDeltas ?? {};
  const baseCard: CardState = {
    ...card,
    layout: {
      ...card.layout,
      sizeDeltas: remainingSizeDeltas,
    },
  };
  const mBase = computeLayout(baseCard, includeBleed);
  const u = mBase.u;
  const maxDw = Math.max(120, Math.round(mBase.tw * 0.6));
  const maxDh = Math.max(120, Math.round(mBase.th * 0.6));

  let minDw = -320;
  let minDh = -320;

  if (id === 'artBox') {
    minDw = Math.min(0, Math.ceil(90 * u - mBase.artRect.w));
    minDh = Math.min(0, Math.ceil(60 * u - mBase.artRect.h));
  } else if (id === 'title') {
    minDw = Math.min(0, Math.ceil(100 * u - mBase.titleRect.w));
    minDh = Math.min(0, Math.ceil(Math.max(24, 42 * u) - mBase.titleRect.h));
  } else if (id === 'subtitle') {
    const baseRect = mBase.elementRects.subtitle;
    minDw = Math.min(0, Math.ceil(48 * u - baseRect.w));
    minDh = Math.min(0, Math.ceil(16 * u - baseRect.h));
  } else if (id === 'cost') {
    const baseRect = mBase.elementRects.cost;
    minDw = Math.min(0, Math.ceil(24 - baseRect.w));
    minDh = Math.min(0, Math.ceil(24 - baseRect.h));
  } else if (id === 'rarity') {
    const baseRect = mBase.elementRects.rarity;
    minDw = Math.min(0, Math.ceil(20 * u - baseRect.w));
    minDh = Math.min(0, Math.ceil(18 * u - baseRect.h));
  } else if (id === 'body') {
    minDw = Math.min(0, Math.ceil(100 * u - mBase.bodyRect.w));
    minDh = Math.min(0, Math.ceil(54 * u - mBase.bodyRect.h));
  } else if (id === 'statLeft' || id === 'statRight') {
    const baseRect = mBase.elementRects[id];
    const minW = Math.min(mBase.footerRect.w * 0.44, Math.max(36, Math.round(76 * u)));
    const minH = Math.max(28, Math.round(32 * u));
    minDw = Math.min(0, Math.ceil(minW - baseRect.w));
    minDh = Math.min(0, Math.ceil(minH - baseRect.h));
  } else if (id === 'footer') {
    const baseRect = mBase.elementRects.footer;
    const baseW = baseRect.w > 0 ? baseRect.w : Math.max(48 * u, 24);
    const minW = Math.min(48 * u, baseW);
    const baseH = baseRect.h > 0 ? baseRect.h : Math.max(mBase.footerRect.h, 32 * u);
    minDw = Math.min(0, Math.ceil(minW - baseW));
    minDh = Math.min(0, Math.ceil(20 * u - baseH));
  }

  return { minDw, maxDw, minDh, maxDh };
}
