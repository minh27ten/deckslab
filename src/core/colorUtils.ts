import { hexToRgba } from './foilStyles';

export function shiftHexColor(hex: string, delta: number): string {
  const raw = hex.replace('#', '').trim();
  if (!/^(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/.test(raw)) return hex;
  const cleaned =
    raw.length === 3 ? `${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}` : raw;
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0');
  return `#${toHex(r + delta)}${toHex(g + delta)}${toHex(b + delta)}`.toUpperCase();
}

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9A-Fa-f]{6}$/.test(value);
}

export interface ParsedCssColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export function parseCssColorRgb(color: string): ParsedCssColor | null {
  if (typeof color !== 'string') return null;
  const trimmed = color.trim();
  const hexRaw = trimmed.startsWith('#') ? trimmed.slice(1) : '';
  if (hexRaw && /^(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/.test(hexRaw)) {
    const cleaned =
      hexRaw.length === 3
        ? `${hexRaw[0]}${hexRaw[0]}${hexRaw[1]}${hexRaw[1]}${hexRaw[2]}${hexRaw[2]}`
        : hexRaw;
    return {
      r: parseInt(cleaned.slice(0, 2), 16),
      g: parseInt(cleaned.slice(2, 4), 16),
      b: parseInt(cleaned.slice(4, 6), 16),
      a: 1,
    };
  }
  const rgbaMatch =
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([+-]?(?:\d+\.?\d*|\.\d+)))?\s*\)$/i.exec(
      trimmed
    );
  if (!rgbaMatch) return null;
  const r = Math.max(0, Math.min(255, Number(rgbaMatch[1])));
  const g = Math.max(0, Math.min(255, Number(rgbaMatch[2])));
  const b = Math.max(0, Math.min(255, Number(rgbaMatch[3])));
  const aRaw = rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1;
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) || !Number.isFinite(aRaw)) {
    return null;
  }
  return {
    r,
    g,
    b,
    a: Math.max(0, Math.min(1, aRaw)),
  };
}

export function scaleColorAlpha(color: string, factor: number): string {
  const safeFactor = Number.isFinite(factor) ? Math.max(0, Math.min(1, factor)) : 1;
  const parsed = parseCssColorRgb(color);
  if (!parsed) {
    return hexToRgba(color, safeFactor);
  }
  const nextAlpha = Math.max(0, Math.min(1, Number((parsed.a * safeFactor).toFixed(4))));
  return `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${nextAlpha})`;
}

export function hexLuminance(hex: string): number | null {
  const parsed = parseCssColorRgb(hex);
  if (!parsed) return null;
  return 0.299 * parsed.r + 0.587 * parsed.g + 0.114 * parsed.b;
}

export function getHexLuminanceDelta(hexA: string, hexB: string): number | null {
  const lumA = hexLuminance(hexA);
  const lumB = hexLuminance(hexB);
  if (lumA === null || lumB === null) return null;
  return Math.abs(lumA - lumB);
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const parsed = parseCssColorRgb(hex);
  if (!parsed) return null;
  return [parsed.r, parsed.g, parsed.b];
}

export function getWcagRelativeLuminance(hex: string): number | null {
  const rgb = parseHexRgb(hex);
  if (!rgb) return null;
  const toLinear = (c: number) => {
    const srgb = c / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(rgb[0]) + 0.7152 * toLinear(rgb[1]) + 0.0722 * toLinear(rgb[2]);
}

export function getWcagContrastRatio(hexA: string, hexB: string): number | null {
  const lumA = getWcagRelativeLuminance(hexA);
  const lumB = getWcagRelativeLuminance(hexB);
  if (lumA === null || lumB === null) return null;
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function pickWcagContrastInk(bgHex: string, dark = '#111111', light = '#FFFFFF'): string {
  const darkRatio = getWcagContrastRatio(bgHex, dark);
  const lightRatio = getWcagContrastRatio(bgHex, light);
  if (darkRatio === null || lightRatio === null) {
    const lum = hexLuminance(bgHex);
    return lum !== null && lum > 155 ? dark : light;
  }
  return darkRatio >= lightRatio ? dark : light;
}

/**
 * Normalizes 6-digit (`#RRGGBB`) and 3-digit (`#RGB`) hex strings to uppercase `#RRGGBB`.
 */
export function normalizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (/^#[0-9A-Fa-f]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toUpperCase();
  }
  return fallback;
}

export function rgbaFromHexAndOpacity(
  hex: string,
  opacityPct?: number,
  baseAlpha = 1
): string {
  const safeHex = normalizeHexColor(hex, '#000000');
  const pct =
    typeof opacityPct === 'number' && Number.isFinite(opacityPct)
      ? Math.max(0, Math.min(100, opacityPct)) / 100
      : 1;
  const safeBase = Number.isFinite(baseAlpha) ? Math.max(0, Math.min(1, baseAlpha)) : 1;
  return hexToRgba(safeHex, pct * safeBase);
}
