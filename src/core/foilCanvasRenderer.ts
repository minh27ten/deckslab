import { hexToRgba } from './foilStyles';
import type { FoilLayerConfig, FoilTiltState, RenderCardResult } from './types';

export const MAX_SNAPSHOT_PIXELS = 12_000_000;
export const MAX_SNAPSHOT_DIM = 4096;
const SCRATCH_SOFT_CAP = 6_500_000;

export interface FoilSnapshotResult extends RenderCardResult {
  width: number;
  height: number;
  effectiveDpi: number;
}

export function drawSparkleStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - radius);
  ctx.quadraticCurveTo(cx + radius * 0.16, cy - radius * 0.16, cx + radius, cy);
  ctx.quadraticCurveTo(cx + radius * 0.16, cy + radius * 0.16, cx, cy + radius);
  ctx.quadraticCurveTo(cx - radius * 0.16, cy + radius * 0.16, cx - radius, cy);
  ctx.quadraticCurveTo(cx - radius * 0.16, cy - radius * 0.16, cx, cy - radius);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function createAngledGradient(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cssDeg: number,
  shiftX: number,
  shiftY: number,
  spanScale = 1.6
): CanvasGradient {
  const rad = ((cssDeg - 90) * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const halfLen = (Math.abs(width * dx) + Math.abs(height * dy)) * 0.5 * spanScale;
  const cx = width * 0.5 + shiftX;
  const cy = height * 0.5 + shiftY;
  return ctx.createLinearGradient(
    cx - dx * halfLen,
    cy - dy * halfLen,
    cx + dx * halfLen,
    cy + dy * halfLen
  );
}

export function paintFoilLayerShapes(
  ctx: CanvasRenderingContext2D,
  layer: FoilLayerConfig,
  width: number,
  height: number,
  tilt: FoilTiltState,
  singlePassFallback = false
): GlobalCompositeOperation {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return 'source-over';
  }
  const safeRx = Number.isFinite(tilt.rx) ? Math.max(-45, Math.min(45, tilt.rx)) : 0;
  const safeRy = Number.isFinite(tilt.ry) ? Math.max(-45, Math.min(45, tilt.ry)) : 0;
  const safeLx = Number.isFinite(tilt.lx) ? Math.max(5, Math.min(95, tilt.lx)) : 50;
  const safeLy = Number.isFinite(tilt.ly) ? Math.max(5, Math.min(95, tilt.ly)) : 50;
  // Invert signs so gradient motion matches CSS `--foil-bg-x`/`--foil-bg-y` shift direction (260% bgSize -> 1.6x travel)
  const shiftX = -(safeRy / 20) * width * 0.65;
  const shiftY = -(-safeRx / 18) * height * 0.65;
  const specX = (safeLx / 100) * width;
  const specY = (safeLy / 100) * height;
  const c1 = layer.colorPrimary;
  const c2 = layer.colorSecondary;
  const minDim = Math.max(1, Math.min(width, height));

  if (layer.type === 'holo') {
    if (!singlePassFallback) {
      const spec = ctx.createRadialGradient(
        specX,
        specY,
        0,
        specX,
        specY,
        Math.max(width, height) * 0.6
      );
      spec.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
      spec.addColorStop(0.38, 'rgba(255, 255, 255, 0.08)');
      spec.addColorStop(0.85, 'rgba(0, 0, 0, 0.12)');
      spec.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
      ctx.fillStyle = spec;
      ctx.fillRect(0, 0, width, height);
    }

    const grad = createAngledGradient(ctx, width, height, 115, shiftX, shiftY, 2.6);
    const stops = [
      hexToRgba(c1, 0.36),
      'rgba(255, 230, 0, 0.34)',
      hexToRgba(c2, 0.36),
      'rgba(0, 140, 255, 0.35)',
      'rgba(180, 0, 255, 0.35)',
    ];
    for (let rep = 0; rep < 2; rep++) {
      for (let i = 0; i < stops.length; i++) {
        grad.addColorStop((rep * stops.length + i) / (stops.length * 2), stops[i]);
      }
    }
    grad.addColorStop(1, stops[0]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    return 'color-dodge';
  }

  if (layer.type === 'gold') {
    if (!singlePassFallback) {
      const spec = ctx.createRadialGradient(
        specX,
        specY,
        0,
        specX,
        specY,
        Math.max(width, height) * 0.65
      );
      spec.addColorStop(0, hexToRgba(c2, 0.62));
      spec.addColorStop(0.45, hexToRgba(c1, 0.16));
      spec.addColorStop(0.75, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = spec;
      ctx.fillRect(0, 0, width, height);
    }

    const grad = createAngledGradient(ctx, width, height, 125, shiftX, shiftY, 1.8);
    grad.addColorStop(0, 'rgba(120, 78, 10, 0.22)');
    grad.addColorStop(0.26, hexToRgba(c1, 0.58));
    grad.addColorStop(0.48, hexToRgba(c2, 0.74));
    grad.addColorStop(0.68, hexToRgba(c1, 0.5));
    grad.addColorStop(1, 'rgba(95, 58, 5, 0.28)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    return 'overlay';
  }

  if (layer.type === 'prismatic') {
    if (!singlePassFallback) {
      const flash = createAngledGradient(ctx, width, height, -45, shiftY * 0.5, shiftX * 0.5, 1.4);
      flash.addColorStop(0.2, 'rgba(255,255,255,0)');
      flash.addColorStop(0.5, 'rgba(255,255,255,0.65)');
      flash.addColorStop(0.8, 'rgba(255,255,255,0)');
      ctx.fillStyle = flash;
      ctx.fillRect(0, 0, width, height);
    }

    const diagGrad = createAngledGradient(ctx, width, height, 45, shiftX * 0.45, shiftY * 0.45, 2.0);
    const bandColors = [
      hexToRgba(c1, 0.4),
      hexToRgba(c2, 0.4),
      'rgba(255, 230, 0, 0.38)',
      'rgba(160, 80, 255, 0.38)',
    ];
    const cycles = Math.max(5, Math.round((Math.hypot(width, height) * 2) / Math.max(24, minDim * 0.22)));
    const steps = cycles * bandColors.length;
    for (let i = 0; i <= steps; i++) {
      diagGrad.addColorStop(i / steps, bandColors[i % bandColors.length]);
    }
    ctx.fillStyle = diagGrad;
    ctx.fillRect(0, 0, width, height);
    return 'hard-light';
  }

  if (layer.type === 'scanline') {
    const step = Math.max(2, Math.round(height / 360));
    const scanOuterR = Math.max(2, Math.max(width, height) * 0.65);
    const scanInnerR = Math.min(10, scanOuterR * 0.4);
    const rad = ctx.createRadialGradient(
      specX,
      specY,
      scanInnerR,
      specX,
      specY,
      scanOuterR
    );
    rad.addColorStop(0, hexToRgba(c1, 0.38));
    rad.addColorStop(0.45, hexToRgba(c2, 0.18));
    rad.addColorStop(0.8, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    ctx.beginPath();
    for (let y = 0; y < height; y += step * 2) {
      ctx.rect(0, y, width, step);
    }
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.beginPath();
    for (let y = step; y < height; y += step * 2) {
      ctx.rect(0, y, width, step);
    }
    ctx.fill();
    return 'source-over';
  }

  if (layer.type !== 'sparkle') {
    return 'source-over';
  }

  const sparkleOuterR = Math.max(2, Math.max(width, height) * 0.58);
  const sparkleInnerR = Math.min(8, sparkleOuterR * 0.4);
  const rad = ctx.createRadialGradient(
    specX,
    specY,
    sparkleInnerR,
    specX,
    specY,
    sparkleOuterR
  );
  rad.addColorStop(0, hexToRgba(c1, 0.45));
  rad.addColorStop(0.34, hexToRgba(c2, 0.22));
  rad.addColorStop(0.68, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, width, height);

  const count = 96;
  const posMod = (v: number, m: number) => ((v % m) + m) % m;
  for (let i = 0; i < count; i++) {
    const hx = ((i * 73 + 19) % 97) / 97;
    const hy = ((i * 137 + 41) % 89) / 89;
    const px = posMod(hx * width + shiftX * (0.25 + (i % 4) * 0.14), width);
    const py = posMod(hy * height + shiftY * (0.25 + (i % 3) * 0.14), height);
    const dist = Math.hypot(px - specX, py - specY);
    const proximity = Math.max(0.45, 1 - dist / (Math.max(width, height) * 0.85));
    const col = i % 2 === 0 ? c1 : c2;
    if (i % 8 === 0) {
      drawSparkleStar(
        ctx,
        px,
        py,
        (minDim * 0.0085 + (i % 3) * minDim * 0.002) * proximity,
        hexToRgba(col, 0.88 * proximity)
      );
    } else {
      ctx.fillStyle = hexToRgba(col, 0.85 * proximity);
      ctx.beginPath();
      ctx.arc(px, py, Math.max(1.5, minDim * 0.0032 * proximity), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return 'screen';
}

export function paintSingleFoilLayer(
  ctx: CanvasRenderingContext2D,
  layer: FoilLayerConfig,
  width: number,
  height: number,
  tilt: FoilTiltState,
  scratchCanvas: HTMLCanvasElement | null
): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return;
  }
  const rawOpacity = Number.isFinite(layer.opacity) ? layer.opacity : 70;
  const opacityScale = Math.max(0.1, Math.min(1, rawOpacity / 100));

  if (scratchCanvas && scratchCanvas.width > 0 && scratchCanvas.height > 0) {
    const lctx = scratchCanvas.getContext('2d');
    if (lctx) {
      const sw = scratchCanvas.width;
      const sh = scratchCanvas.height;
      lctx.clearRect(0, 0, sw, sh);
      const blendMode = paintFoilLayerShapes(lctx, layer, sw, sh, tilt);
      ctx.save();
      ctx.globalCompositeOperation = blendMode;
      ctx.globalAlpha = opacityScale;
      if (sw === width && sh === height) {
        ctx.drawImage(scratchCanvas, 0, 0);
      } else {
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(scratchCanvas, 0, 0, width, height);
      }
      ctx.restore();
      return;
    }
  }

  const blendMode: GlobalCompositeOperation =
    layer.type === 'holo'
      ? 'color-dodge'
      : layer.type === 'gold'
        ? 'overlay'
        : layer.type === 'prismatic'
          ? 'hard-light'
          : layer.type === 'scanline'
            ? 'source-over'
            : 'screen';
  ctx.save();
  ctx.globalCompositeOperation = blendMode;
  ctx.globalAlpha = opacityScale;
  paintFoilLayerShapes(ctx, layer, width, height, tilt, true);
  ctx.restore();
}

export function paintFoilLayersOntoCanvas(
  ctx: CanvasRenderingContext2D,
  foilLayers: readonly FoilLayerConfig[],
  width: number,
  height: number,
  tilt: FoilTiltState,
  scratchCanvas: HTMLCanvasElement | null
): void {
  for (const layer of foilLayers) {
    if (layer.enabled) {
      paintSingleFoilLayer(ctx, layer, width, height, tilt, scratchCanvas);
    }
  }
}

export function computeFoilSnapshotDims(
  baseW: number,
  baseH: number,
  rawW?: number,
  rawH?: number
): { width: number; height: number; effectiveDpi: number } {
  const hasTargetW = typeof rawW === 'number' && Number.isFinite(rawW) && rawW > 0;
  const hasTargetH = typeof rawH === 'number' && Number.isFinite(rawH) && rawH > 0;
  let width = hasTargetW
    ? Math.max(1, Math.round(rawW))
    : hasTargetH
      ? Math.max(1, Math.round(rawH * (baseW / Math.max(1, baseH))))
      : baseW * 2;
  let height = hasTargetH
    ? Math.max(1, Math.round(rawH))
    : hasTargetW
      ? Math.max(1, Math.round(rawW * (baseH / Math.max(1, baseW))))
      : baseH * 2;
  const maxCurrentDim = Math.max(width, height);
  if (maxCurrentDim > MAX_SNAPSHOT_DIM) {
    const dimScale = MAX_SNAPSHOT_DIM / maxCurrentDim;
    width = Math.max(1, Math.floor(width * dimScale));
    height = Math.max(1, Math.floor(height * dimScale));
  }
  const pixelArea = width * height;
  if (pixelArea > MAX_SNAPSHOT_PIXELS) {
    const areaScale = Math.sqrt(MAX_SNAPSHOT_PIXELS / pixelArea);
    width = Math.max(1, Math.floor(width * areaScale));
    height = Math.max(1, Math.floor(height * areaScale));
  }
  const effectiveDpi = Math.max(72, Math.round(300 * (width / Math.max(1, baseW))));
  return { width, height, effectiveDpi };
}

export function applyFoilLayersWithScratch(
  ctx: CanvasRenderingContext2D,
  activeLayers: readonly FoilLayerConfig[],
  width: number,
  height: number,
  tilt: FoilTiltState
): void {
  const area = width * height;
  let scratchCanvas: HTMLCanvasElement | null =
    typeof document !== 'undefined' && area <= MAX_SNAPSHOT_PIXELS
      ? document.createElement('canvas')
      : null;
  if (scratchCanvas) {
    scratchCanvas.width = width;
    scratchCanvas.height = height;
    if (!scratchCanvas.getContext('2d')) {
      const retryScales =
        area > SCRATCH_SOFT_CAP ? [Math.sqrt(SCRATCH_SOFT_CAP / area), 0.5, 0.25] : [0.5, 0.25];
      let allocated = false;
      for (const s of retryScales) {
        scratchCanvas.width = Math.max(1, Math.floor(width * s));
        scratchCanvas.height = Math.max(1, Math.floor(height * s));
        if (scratchCanvas.getContext('2d')) {
          allocated = true;
          break;
        }
      }
      if (!allocated) {
        scratchCanvas.width = 0;
        scratchCanvas.height = 0;
        scratchCanvas = null;
      }
    }
  }
  try {
    paintFoilLayersOntoCanvas(ctx, activeLayers, width, height, tilt, scratchCanvas);
  } finally {
    if (scratchCanvas) {
      scratchCanvas.width = 0;
      scratchCanvas.height = 0;
    }
  }
}
