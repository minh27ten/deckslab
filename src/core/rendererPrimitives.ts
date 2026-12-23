import {
  clampFiniteNumber,
  COLOR_STYLE_TARGET_IDS,
  getWcagContrastRatio,
  hexLuminance,
  normalizeHexColor,
  pickWcagContrastInk,
  rgbaFromHexAndOpacity,
  shiftHexColor,
} from './presets';
import { hexToRgba } from './foilStyles';
import type { CardState, ColorStyleTargetId, TextAlign } from './types';

export const RTL_CHAR_RE = /[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/;

export interface ResolvedTextEffect {
  strokeWidth: number;
  strokeColor: string;
  shadowOpacity: number;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
}

export function resolveBgRgba(
  card: CardState,
  targetId: ColorStyleTargetId,
  fallbackHex: string,
  fallbackOpacityPct?: number,
  presetAlpha = 1
): string {
  const ov = card.style.elementStyles?.[targetId];
  const hex = ov?.bgColor ?? fallbackHex;
  const op = ov?.bgOpacity ?? fallbackOpacityPct;
  const effAlpha = ov?.bgOpacity !== undefined && presetAlpha >= 0.9 ? 1 : presetAlpha;
  return rgbaFromHexAndOpacity(hex, op, effAlpha);
}

export function resolveTextRgba(
  card: CardState,
  targetId: ColorStyleTargetId,
  fallbackHex: string,
  fallbackOpacityPct?: number,
  presetAlpha = 1
): string {
  const ov = card.style.elementStyles?.[targetId];
  const hex = ov?.textColor ?? fallbackHex;
  const op = ov?.textOpacity ?? fallbackOpacityPct;
  const effAlpha = ov?.textOpacity !== undefined && presetAlpha >= 0.9 ? 1 : presetAlpha;
  return rgbaFromHexAndOpacity(hex, op, effAlpha);
}

export function resolveBorderRgba(
  card: CardState,
  targetId: ColorStyleTargetId,
  fallbackHex: string,
  fallbackOpacityPct?: number,
  presetAlpha = 1
): string {
  const ov = card.style.elementStyles?.[targetId];
  const hex = ov?.borderColor ?? fallbackHex;
  const op = ov?.borderOpacity ?? fallbackOpacityPct;
  const effAlpha = ov?.borderOpacity !== undefined && presetAlpha >= 0.9 ? 1 : presetAlpha;
  return rgbaFromHexAndOpacity(hex, op, effAlpha);
}

export function safeColorHex(hex: string, fallback = '#000000'): string {
  if (typeof hex !== 'string') return fallback;
  const cleaned = hex.replace('#', '').trim();
  return normalizeHexColor(`#${cleaned}`, fallback);
}

export function resolveEffectiveTextEffect(
  card: CardState,
  targetId: ColorStyleTargetId,
  lowInk = false
): ResolvedTextEffect | null {
  if (lowInk) return null;
  const base = card.style.textEffect;
  const ov = card.style.elementStyles?.[targetId]?.textEffect;
  const strokeWidth = clampFiniteNumber(ov?.strokeWidth ?? base?.strokeWidth, 0, 8, 0);
  const shadowOpacity = clampFiniteNumber(ov?.shadowOpacity ?? base?.shadowOpacity, 0, 100, 0);
  if (strokeWidth <= 0 && shadowOpacity <= 0) return null;
  return {
    strokeWidth,
    strokeColor: safeColorHex(ov?.strokeColor ?? base?.strokeColor ?? '#000000', '#000000'),
    shadowOpacity,
    shadowColor: safeColorHex(ov?.shadowColor ?? base?.shadowColor ?? '#000000', '#000000'),
    shadowBlur: clampFiniteNumber(ov?.shadowBlur ?? base?.shadowBlur, 0, 16, 4),
    shadowOffsetX: clampFiniteNumber(ov?.shadowOffsetX ?? base?.shadowOffsetX, -12, 12, 0),
    shadowOffsetY: clampFiniteNumber(ov?.shadowOffsetY ?? base?.shadowOffsetY, -12, 12, 2),
  };
}

export function paintStyledText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fillStyle: string,
  effect?: ResolvedTextEffect | null,
  u = 1
): void {
  if (!effect) {
    ctx.fillStyle = fillStyle;
    ctx.fillText(text, x, y);
    return;
  }
  ctx.save();
  const ctm = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
  const ctmScale = ctm ? Math.max(0.05, Math.hypot(ctm.a, ctm.b)) : 1;
  const hasShadow = effect.shadowOpacity > 0;
  if (hasShadow) {
    ctx.shadowColor = hexToRgba(effect.shadowColor, effect.shadowOpacity / 100);
    ctx.shadowBlur = effect.shadowBlur * u * ctmScale;
    ctx.shadowOffsetX = effect.shadowOffsetX * u * ctmScale;
    ctx.shadowOffsetY = effect.shadowOffsetY * u * ctmScale;
  }
  if (effect.strokeWidth > 0) {
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = effect.strokeWidth * 2 * u;
    ctx.strokeStyle = effect.strokeColor;
    ctx.strokeText(text, x, y);
    if (hasShadow) {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    }
  }
  ctx.fillStyle = fillStyle;
  ctx.fillText(text, x, y);
  ctx.restore();
}

export function toLowInkCardState(card: CardState): CardState {
  const prevElemStyles = card.style.elementStyles ?? {};
  const nextElemStyles: CardState['style']['elementStyles'] = {};
  for (const id of COLOR_STYLE_TARGET_IDS) {
    const existing = prevElemStyles[id];
    const existingFontId = existing?.fontId;
    const omitImplicitBg =
      (id === 'footer' || id === 'subtitle') &&
      existing?.bgColor === undefined &&
      existing?.bgOpacity === undefined;
    nextElemStyles[id] = {
      ...(omitImplicitBg ? {} : { bgColor: '#FFFFFF', bgOpacity: 100 }),
      textColor: '#111111',
      textOpacity: 100,
      borderColor: '#111111',
      borderOpacity: 100,
      ...(existingFontId ? { fontId: existingFontId } : {}),
    };
  }
  return {
    ...card,
    artwork: {
      ...card.artwork,
      backdrop: 'light',
    },
    style: {
      ...card.style,
      backgroundColor: '#FFFFFF',
      backgroundOpacity: 100,
      panelColor: '#FFFFFF',
      panelOpacity: 100,
      accentColor: '#111111',
      accentOpacity: 100,
      frameColor: '#111111',
      frameOpacity: 100,
      textColor: '#111111',
      textOpacity: 100,
      statLeftColor: '#FFFFFF',
      statLeftOpacity: 100,
      statRightColor: '#FFFFFF',
      statRightOpacity: 100,
      elementStyles: nextElemStyles,
      textEffect: undefined,
      foilMode: 'none',
      foilLayers: [],
    },
  };
}

export function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const safeW = Math.max(0, w);
  const safeH = Math.max(0, h);
  const rad = Math.max(0, Math.min(r, safeW * 0.5, safeH * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + safeW - rad, y);
  ctx.quadraticCurveTo(x + safeW, y, x + safeW, y + rad);
  ctx.lineTo(x + safeW, y + safeH - rad);
  ctx.quadraticCurveTo(x + safeW, y + safeH, x + safeW - rad, y + safeH);
  ctx.lineTo(x + rad, y + safeH);
  ctx.quadraticCurveTo(x, y + safeH, x, y + safeH - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function traceChamferRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cut: number
): void {
  const safeW = Math.max(0, w);
  const safeH = Math.max(0, h);
  const c = Math.max(0, Math.min(cut, safeW * 0.35, safeH * 0.35));
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + safeW - c, y);
  ctx.lineTo(x + safeW, y + c);
  ctx.lineTo(x + safeW, y + safeH - c);
  ctx.lineTo(x + safeW - c, y + safeH);
  ctx.lineTo(x + c, y + safeH);
  ctx.lineTo(x, y + safeH - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

export function drawSteppedRectStroke(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rawStep: number,
  color: string,
  lineWidth: number
): void {
  const step = Math.max(1, Math.min(rawStep, w * 0.35, h * 0.35));
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  ctx.moveTo(x + step, y);
  ctx.lineTo(x + w - step, y);
  ctx.lineTo(x + w - step, y + step);
  ctx.lineTo(x + w, y + step);
  ctx.lineTo(x + w, y + h - step);
  ctx.lineTo(x + w - step, y + h - step);
  ctx.lineTo(x + w - step, y + h);
  ctx.lineTo(x + step, y + h);
  ctx.lineTo(x + step, y + h - step);
  ctx.lineTo(x, y + h - step);
  ctx.lineTo(x, y + step);
  ctx.lineTo(x + step, y + step);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

export function isLightHexColor(hex: string): boolean {
  const lum = hexLuminance(hex);
  return lum !== null && lum > 155;
}

export function getContrastInk(bgHex: string, dark = '#090D16', light = '#FFFFFF'): string {
  return pickWcagContrastInk(bgHex, dark, light);
}

export function ensureLegibleOnDark(hex: string, fallback = '#E2F1FF', bgHex?: string): string {
  const lum = hexLuminance(hex);
  if (lum === null || lum < 75) return fallback;
  if (bgHex) {
    const ratio = getWcagContrastRatio(hex, bgHex);
    if (ratio !== null && ratio < 4.5) {
      const fbRatio = getWcagContrastRatio(fallback, bgHex) ?? 0;
      if (fbRatio >= 4.5) return fallback;
      return pickWcagContrastInk(bgHex, '#0F172A', '#FFFFFF');
    }
  }
  return hex;
}

export function hasReadableContrast(hexA: string, hexB: string): boolean {
  const ratio = getWcagContrastRatio(hexA, hexB);
  if (ratio !== null) return ratio >= 3.5;
  const lumA = hexLuminance(hexA);
  const lumB = hexLuminance(hexB);
  if (lumA === null || lumB === null) return false;
  return Math.abs(lumA - lumB) >= 70;
}

export function shadeHex(hex: string, delta: number): string {
  return shiftHexColor(safeColorHex(hex, '#000000'), delta);
}

export function buildCanvasFont(
  family: string,
  size: number,
  bold: boolean,
  italic: boolean
): string {
  const style = italic ? 'italic' : 'normal';
  const weight = bold ? '700' : '400';
  return `${style} ${weight} ${size}px ${family}`;
}

export function alignedX(boxX: number, boxW: number, align: TextAlign): number {
  if (align === 'left') return boxX;
  if (align === 'right') return boxX + boxW;
  return boxX + boxW * 0.5;
}

export function isRtlDominantText(text: string): boolean {
  const letterRe = /[\p{L}]/u;
  let rtlCount = 0;
  let ltrCount = 0;
  for (const ch of text) {
    if (RTL_CHAR_RE.test(ch)) rtlCount++;
    else if (letterRe.test(ch)) ltrCount++;
  }
  return rtlCount > 0 && rtlCount >= ltrCount;
}
