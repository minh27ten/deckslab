import type { Rect } from './types';

export const MIN_MEDIA_SCALE = 10;
export const MAX_MEDIA_SCALE = 300;
export const ROTATION_QUICK_STEP_DEG = 45;
export const ROTATION_SHIFT_SNAP_DEG = 15;

export interface MediaTransform {
  scale: number;
  scaleX?: number;
  scaleY?: number;
  rotation: number;
  flipX: boolean;
  flipY: boolean;
}

/**
 * Clamps and rounds media scale percentage to [10, 300].
 */
export function clampMediaScale(value: unknown, fallback = 100): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.round(Math.min(MAX_MEDIA_SCALE, Math.max(MIN_MEDIA_SCALE, value)));
}

/**
 * Normalizes rotation degrees to [0, 359] (or [0, 360] when `preserve360` is true
 * so 0-360° sliders/inputs never snap back from 360° to 0° mid-drag).
 */
export function normalizeRotationDeg(
  value: unknown,
  options?: { preserve360?: boolean; fallback?: number }
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return options?.fallback ?? 0;
  }
  const rounded = Math.round(value);
  if (options?.preserve360 && rounded === 360) {
    return 360;
  }
  return ((rounded % 360) + 360) % 360;
}

/**
 * Snaps an angle to clean multiples of `step` (default 15°) clamped to [0, 360].
 */
export function snapRotationDeg(deg: number, step = ROTATION_SHIFT_SNAP_DEG): number {
  if (!Number.isFinite(deg)) return 0;
  const safeStep = Number.isFinite(step) ? Math.max(1, step) : ROTATION_SHIFT_SNAP_DEG;
  const clamped = Math.min(360, Math.max(0, deg));
  const snapped = Math.round(clamped / safeStep) * safeStep;
  return Math.min(360, Math.max(0, snapped));
}

/**
 * Steps a snapped rotation angle by `deltaDeg` modulo 360 so pressing Shift+ArrowDown
 * at `0°` wraps cleanly to `345°` instead of getting stuck at `0°`.
 */
export function stepSnappedRotationDeg(
  currentDeg: number,
  deltaDeg: number,
  step = ROTATION_SHIFT_SNAP_DEG
): number {
  if (!Number.isFinite(currentDeg) || !Number.isFinite(deltaDeg)) return 0;
  const safeStep = Number.isFinite(step) ? Math.max(1, step) : ROTATION_SHIFT_SNAP_DEG;
  const normalized = normalizeRotationDeg(currentDeg);
  if (deltaDeg === 0) return normalized;
  if (deltaDeg > 0) {
    const steps = Math.max(1, Math.round(deltaDeg / safeStep));
    const snapped = (Math.floor(normalized / safeStep) + steps) * safeStep;
    return ((snapped % 360) + 360) % 360;
  }
  const steps = Math.max(1, Math.round(-deltaDeg / safeStep));
  const snapped = (Math.ceil(normalized / safeStep) - steps) * safeStep;
  return ((snapped % 360) + 360) % 360;
}

/**
 * Cycles quick-rotate through 45° notches (45, 90, 135, 180, 225, 270, 315, 0),
 * or steps in reverse when `reverse` is true.
 */
export function stepRotation45(currentDeg: number, reverse = false): number {
  const cur = normalizeRotationDeg(currentDeg);
  if (!reverse) {
    return ((Math.floor(cur / ROTATION_QUICK_STEP_DEG) + 1) * ROTATION_QUICK_STEP_DEG) % 360;
  }
  return (
    ((Math.ceil(cur / ROTATION_QUICK_STEP_DEG) - 1) * ROTATION_QUICK_STEP_DEG + 360) % 360
  );
}

/**
 * Computes the 2D affine matrix `[a, b, c, d, 0, 0]` for `R(theta) * S(fx * s, fy * s)`
 * so Scale, Rotate, and Flip compose cleanly around the element center without
 * overwriting or canceling each other.
 */
export function computeMediaTransformMatrix(
  transform: MediaTransform
): [number, number, number, number, number, number] {
  const sx = clampMediaScale(transform.scaleX ?? transform.scale, 100) / 100;
  const sy = clampMediaScale(transform.scaleY ?? transform.scale, 100) / 100;
  const rad = (normalizeRotationDeg(transform.rotation) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const fx = transform.flipX ? -1 : 1;
  const fy = transform.flipY ? -1 : 1;

  const a = cos * fx * sx;
  const b = sin * fx * sx;
  const c = -sin * fy * sy;
  const d = cos * fy * sy;

  return [a, b, c, d, 0, 0];
}

/**
 * Applies `computeMediaTransformMatrix` to a local `(x, y)` point around origin `(0, 0)`.
 */
export function transformLocalPoint(
  x: number,
  y: number,
  transform: MediaTransform
): { x: number; y: number } {
  const [a, b, c, d, e, f] = computeMediaTransformMatrix(transform);
  return {
    x: a * x + c * y + e,
    y: b * x + d * y + f,
  };
}

/**
 * Applies centered Translation -> Rotation -> Scaled Flip on a Canvas 2D context.
 */
export function applyMediaTransformToCanvas(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  transform: MediaTransform
): void {
  const scaleX = clampMediaScale(transform.scaleX ?? transform.scale, 100) / 100;
  const scaleY = clampMediaScale(transform.scaleY ?? transform.scale, 100) / 100;
  const rad = (normalizeRotationDeg(transform.rotation) * Math.PI) / 180;
  const sx = (transform.flipX ? -1 : 1) * scaleX;
  const sy = (transform.flipY ? -1 : 1) * scaleY;

  ctx.translate(cx, cy);
  if (rad !== 0) {
    ctx.rotate(rad);
  }
  ctx.scale(sx, sy);
}

/**
 * Computes the axis-aligned bounding box of a rectangle rotated around its center.
 */
export function computeRotatedAABB(rect: Rect, rotationDeg: number): Rect {
  const deg = normalizeRotationDeg(rotationDeg);
  if (deg === 0 || deg === 180) {
    return { ...rect };
  }
  const rad = (deg * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));
  const w = rect.w * absCos + rect.h * absSin;
  const h = rect.w * absSin + rect.h * absCos;
  const cx = rect.x + rect.w * 0.5;
  const cy = rect.y + rect.h * 0.5;
  return {
    x: cx - w * 0.5,
    y: cy - h * 0.5,
    w,
    h,
  };
}
