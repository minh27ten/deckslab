import {
  clampFiniteNumber,
  hasOwn,
  MAX_CUSTOM_MM,
  MIN_CUSTOM_MM,
  MM_TO_PX_300DPI,
} from './sanitizePrimitives';
import type {
  BleedPresetId,
  CardFormatId,
  CardFormatSpec,
  CustomCardSize,
  StandardCardFormatId,
} from './types';

export interface PodBleedPresetSpec {
  id: BleedPresetId;
  label: string;
  shortLabel: string;
  bleedMm: number;
  bleedPx: number;
  safeMm: number;
  safePx: number;
  cornerRadiusMm: number;
  cornerRadiusPx: number;
}

export const BLEED_PRESET_ORDER: readonly BleedPresetId[] = [
  'standard',
  'mpc',
  'tgc',
  'drivethru',
];

export const POD_BLEED_PRESETS: Record<BleedPresetId, PodBleedPresetSpec> = {
  standard: {
    id: 'standard',
    label: 'Standard (2.5 mm)',
    shortLabel: 'STD 2.5mm',
    bleedMm: 2.5,
    bleedPx: 29.5,
    safeMm: 3.0,
    safePx: 35.4,
    cornerRadiusMm: 3.0,
    cornerRadiusPx: 35.4,
  },
  mpc: {
    id: 'mpc',
    label: 'MakePlayingCards (3.05 mm)',
    shortLabel: 'MPC 3mm',
    bleedMm: 3.05,
    bleedPx: 36,
    safeMm: 3.0,
    safePx: 35.4,
    cornerRadiusMm: 3.2,
    cornerRadiusPx: 37.8,
  },
  tgc: {
    id: 'tgc',
    label: 'The Game Crafter (1/8″ / 3.18 mm)',
    shortLabel: 'TGC 3.2mm',
    bleedMm: 3.175,
    bleedPx: 37.5,
    safeMm: 3.175,
    safePx: 37.5,
    cornerRadiusMm: 3.175,
    cornerRadiusPx: 37.5,
  },
  drivethru: {
    id: 'drivethru',
    label: 'DriveThruCards (1/8″ / 3.18 mm)',
    shortLabel: 'DTC 3.2mm',
    bleedMm: 3.175,
    bleedPx: 37.5,
    safeMm: 3.175,
    safePx: 37.5,
    cornerRadiusMm: 3.0,
    cornerRadiusPx: 35.4,
  },
};

export function sanitizeBleedPreset(raw: unknown): BleedPresetId {
  if (raw === 'mpc' || raw === 'tgc' || raw === 'drivethru' || raw === 'standard') {
    return raw;
  }
  return 'standard';
}

export const CARD_FORMATS: Record<StandardCardFormatId, CardFormatSpec> = {
  poker: {
    id: 'poker',
    label: 'Poker (63.5 × 88.9 mm)',
    compactLabel: 'Poker 63.5×88.9mm',
    shortLabel: 'Poker',
    dimensionsMm: '63.5 × 88.9 mm',
    trimWidthPx: 750,
    trimHeightPx: 1050,
    bleedWidthPx: 809,
    bleedHeightPx: 1109,
    bleedPx: 29.5,
    safePx: 35.4,
    bleedMm: 2.5,
    safeMm: 3.0,
    cornerRadiusMm: 3.0,
    cornerRadiusPx: 35.4,
    bleedPreset: 'standard',
    bleedPresetLabel: 'STD 2.5mm',
  },
  tarot: {
    id: 'tarot',
    label: 'Tarot (70 × 120 mm)',
    compactLabel: 'Tarot 70×120mm',
    shortLabel: 'Tarot',
    dimensionsMm: '70 × 120 mm',
    trimWidthPx: 827,
    trimHeightPx: 1417,
    bleedWidthPx: 886,
    bleedHeightPx: 1476,
    bleedPx: 29.5,
    safePx: 35.4,
    bleedMm: 2.5,
    safeMm: 3.0,
    cornerRadiusMm: 3.0,
    cornerRadiusPx: 35.4,
    bleedPreset: 'standard',
    bleedPresetLabel: 'STD 2.5mm',
  },
  mini: {
    id: 'mini',
    label: 'Mini (41 × 63 mm)',
    compactLabel: 'Mini 41×63mm',
    shortLabel: 'Mini',
    dimensionsMm: '41 × 63 mm',
    trimWidthPx: 484,
    trimHeightPx: 744,
    bleedWidthPx: 543,
    bleedHeightPx: 803,
    bleedPx: 29.5,
    safePx: 35.4,
    bleedMm: 2.5,
    safeMm: 3.0,
    cornerRadiusMm: 3.0,
    cornerRadiusPx: 35.4,
    bleedPreset: 'standard',
    bleedPresetLabel: 'STD 2.5mm',
  },
  square: {
    id: 'square',
    label: 'Square (70 × 70 mm)',
    compactLabel: 'Square 70×70mm',
    shortLabel: 'Square',
    dimensionsMm: '70 × 70 mm',
    trimWidthPx: 827,
    trimHeightPx: 827,
    bleedWidthPx: 886,
    bleedHeightPx: 886,
    bleedPx: 29.5,
    safePx: 35.4,
    bleedMm: 2.5,
    safeMm: 3.0,
    cornerRadiusMm: 3.0,
    cornerRadiusPx: 35.4,
    bleedPreset: 'standard',
    bleedPresetLabel: 'STD 2.5mm',
  },
};

export const FORMAT_ORDER: StandardCardFormatId[] = ['poker', 'tarot', 'mini', 'square'];
export const ALL_FORMAT_ORDER: CardFormatId[] = ['poker', 'tarot', 'mini', 'square', 'custom'];

export const QUICK_CUSTOM_SIZES: { label: string; widthMm: number; heightMm: number }[] = [
  { label: 'Bridge', widthMm: 57, heightMm: 89 },
  { label: 'Euro', widthMm: 59, heightMm: 92 },
  { label: 'Landscape', widthMm: 88.9, heightMm: 63.5 },
  { label: 'Jumbo', widthMm: 89, heightMm: 127 },
];

export function createDefaultCustomSize(): CustomCardSize {
  return {
    widthMm: 63.5,
    heightMm: 88.9,
    lockAspect: false,
  };
}

function formatDimensionMm(mm: number): string {
  const rounded2 = Math.round(mm * 100) / 100;
  if (Math.abs(rounded2 - Math.round(rounded2)) < 0.005) {
    return String(Math.round(rounded2));
  }
  const rounded1 = Math.round(rounded2 * 10) / 10;
  if (Math.abs(rounded2 - rounded1) < 0.005) {
    return rounded1.toFixed(1);
  }
  return rounded2.toFixed(2);
}

export function sanitizeCustomSize(raw: unknown): CustomCardSize {
  const def = createDefaultCustomSize();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def;
  const obj = raw as Record<string, unknown>;
  const widthMm =
    Math.round(clampFiniteNumber(obj.widthMm, MIN_CUSTOM_MM, MAX_CUSTOM_MM, def.widthMm) * 100) /
    100;
  const heightMm =
    Math.round(clampFiniteNumber(obj.heightMm, MIN_CUSTOM_MM, MAX_CUSTOM_MM, def.heightMm) * 100) /
    100;
  return {
    widthMm,
    heightMm,
    lockAspect: Boolean(obj.lockAspect),
  };
}

export function resolveCardFormatSpec(
  formatId: CardFormatId,
  customSize?: CustomCardSize,
  bleedPreset: BleedPresetId = 'standard'
): CardFormatSpec {
  const safePreset = sanitizeBleedPreset(bleedPreset);
  const bleedSpec = POD_BLEED_PRESETS[safePreset];

  if (formatId !== 'custom') {
    const base =
      typeof formatId === 'string' && hasOwn(CARD_FORMATS, formatId)
        ? CARD_FORMATS[formatId]
        : CARD_FORMATS.poker;
    if (safePreset === 'standard') {
      return base;
    }
    const bleedTotal = Math.round(bleedSpec.bleedPx * 2);
    const minDim = Math.min(base.trimWidthPx, base.trimHeightPx);
    const safePx = Math.min(bleedSpec.safePx, minDim * 0.12);
    const cornerRadiusPx = Math.min(bleedSpec.cornerRadiusPx, minDim * 0.15);
    return {
      ...base,
      bleedWidthPx: base.trimWidthPx + bleedTotal,
      bleedHeightPx: base.trimHeightPx + bleedTotal,
      bleedPx: bleedSpec.bleedPx,
      safePx,
      bleedMm: bleedSpec.bleedMm,
      safeMm: Number((safePx / MM_TO_PX_300DPI).toFixed(2)),
      cornerRadiusMm: bleedSpec.cornerRadiusMm,
      cornerRadiusPx,
      bleedPreset: safePreset,
      bleedPresetLabel: bleedSpec.shortLabel,
    };
  }
  const size = sanitizeCustomSize(customSize);
  const trimWidthPx = Math.max(295, Math.round(size.widthMm * MM_TO_PX_300DPI));
  const trimHeightPx = Math.max(295, Math.round(size.heightMm * MM_TO_PX_300DPI));
  const bleedPx = bleedSpec.bleedPx;
  const bleedTotal = Math.round(bleedPx * 2);
  const minDim = Math.min(trimWidthPx, trimHeightPx);
  const safePx = Math.min(bleedSpec.safePx, minDim * 0.12);
  const cornerRadiusPx = Math.min(bleedSpec.cornerRadiusPx, minDim * 0.15);
  const wStr = formatDimensionMm(size.widthMm);
  const hStr = formatDimensionMm(size.heightMm);
  return {
    id: 'custom',
    label: `Custom (${wStr} × ${hStr} mm)`,
    compactLabel: `Custom ${wStr}×${hStr}mm`,
    shortLabel: 'Custom',
    dimensionsMm: `${wStr} × ${hStr} mm`,
    trimWidthPx,
    trimHeightPx,
    bleedWidthPx: trimWidthPx + bleedTotal,
    bleedHeightPx: trimHeightPx + bleedTotal,
    bleedPx,
    safePx,
    bleedMm: bleedSpec.bleedMm,
    safeMm: Number((safePx / MM_TO_PX_300DPI).toFixed(2)),
    cornerRadiusMm: bleedSpec.cornerRadiusMm,
    cornerRadiusPx,
    bleedPreset: safePreset,
    bleedPresetLabel: bleedSpec.shortLabel,
  };
}

export function getExportPixelDimensions(
  formatId: CardFormatId,
  includeBleed: boolean,
  customSize?: CustomCardSize,
  bleedPreset: BleedPresetId = 'standard'
): { width: number; height: number } {
  const spec = resolveCardFormatSpec(formatId, customSize, bleedPreset);
  return includeBleed
    ? { width: spec.bleedWidthPx, height: spec.bleedHeightPx }
    : { width: spec.trimWidthPx, height: spec.trimHeightPx };
}
