import type { CSSProperties } from 'react';
import type { FoilEffectType, FoilLayerConfig, FoilMode } from './types';

export const FOIL_EFFECT_ORDER: FoilEffectType[] = [
  'holo',
  'gold',
  'prismatic',
  'scanline',
  'sparkle',
];

export const FOIL_EFFECT_META: Record<
  FoilEffectType,
  { label: string; fullLabel: string }
> = {
  holo: { label: 'Holo', fullLabel: 'Holo Rainbow' },
  gold: { label: 'Gold', fullLabel: 'Gold Metallic' },
  prismatic: { label: 'Prism', fullLabel: 'Prismatic Diagonal' },
  scanline: { label: 'Scan', fullLabel: 'Retro Scanline' },
  sparkle: { label: 'Sparkle', fullLabel: 'Glitter & Sparkle' },
};

export const DEFAULT_FOIL_LAYER_PRESETS: Record<
  FoilEffectType,
  Omit<FoilLayerConfig, 'id' | 'enabled'>
> = {
  holo: {
    type: 'holo',
    colorPrimary: '#FF0080',
    colorSecondary: '#00FFC3',
    opacity: 72,
  },
  gold: {
    type: 'gold',
    colorPrimary: '#FFD740',
    colorSecondary: '#FFFACD',
    opacity: 86,
  },
  prismatic: {
    type: 'prismatic',
    colorPrimary: '#FF2E93',
    colorSecondary: '#00F0FF',
    opacity: 58,
  },
  scanline: {
    type: 'scanline',
    colorPrimary: '#00FFC8',
    colorSecondary: '#FF2E93',
    opacity: 78,
  },
  sparkle: {
    type: 'sparkle',
    colorPrimary: '#FFFFFF',
    colorSecondary: '#FFE600',
    opacity: 86,
  },
};

export function hexToRgba(hex: string, alpha: number): string {
  const safeAlpha = Number.isFinite(alpha) ? Math.max(0, Math.min(1, alpha)) : 1;
  if (typeof hex !== 'string') return `rgba(0, 0, 0, ${safeAlpha})`;
  const cleaned = hex.replace('#', '').trim();
  if (/^[0-9A-Fa-f]{3}$/.test(cleaned)) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${safeAlpha})`;
  }
  if (!/^[0-9A-Fa-f]{6}$/.test(cleaned)) return `rgba(0, 0, 0, ${safeAlpha})`;
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${safeAlpha})`;
}

export function createFoilLayer(type: FoilEffectType, idSuffix?: string): FoilLayerConfig {
  const safeType: FoilEffectType = Object.prototype.hasOwnProperty.call(
    DEFAULT_FOIL_LAYER_PRESETS,
    type
  )
    ? type
    : 'holo';
  const preset = DEFAULT_FOIL_LAYER_PRESETS[safeType];
  return {
    id: idSuffix ? `foil-${safeType}-${idSuffix}` : `foil-${safeType}`,
    type: preset.type,
    enabled: true,
    colorPrimary: preset.colorPrimary,
    colorSecondary: preset.colorSecondary,
    opacity: preset.opacity,
  };
}

export function createDefaultFoilLayers(activeMode: FoilMode): FoilLayerConfig[] {
  if (
    activeMode === 'none' ||
    !Object.prototype.hasOwnProperty.call(DEFAULT_FOIL_LAYER_PRESETS, activeMode)
  ) {
    return [];
  }
  return [createFoilLayer(activeMode as FoilEffectType)];
}

export function derivePrimaryFoilMode(layers: readonly FoilLayerConfig[]): FoilMode {
  const firstEnabled = layers.find((l) => l.enabled);
  return firstEnabled ? firstEnabled.type : 'none';
}

export function toggleFoilEffectLayer(
  layers: readonly FoilLayerConfig[],
  type: FoilEffectType
): FoilLayerConfig[] {
  if (!Object.prototype.hasOwnProperty.call(DEFAULT_FOIL_LAYER_PRESETS, type)) {
    return [...layers];
  }
  const hasAny = layers.some((l) => l.type === type);
  if (!hasAny) {
    return [...layers, createFoilLayer(type)];
  }
  const anyEnabled = layers.some((l) => l.type === type && l.enabled);
  if (anyEnabled) {
    return layers.map((l) => (l.type === type ? { ...l, enabled: false } : l));
  }
  let activated = false;
  return layers.map((l) => {
    if (!activated && l.type === type) {
      activated = true;
      return { ...l, enabled: true };
    }
    return l;
  });
}

export function isFoilEffectActive(
  layers: readonly FoilLayerConfig[],
  type: FoilEffectType
): boolean {
  return layers.some((l) => l.enabled && l.type === type);
}

/**
 * Generates dynamic CSS background/blend styling for each active Foil/Sparkle layer,
 * synchronized with `--foil-x`, `--foil-y`, `--foil-bg-x`, and `--foil-bg-y` tilt vars.
 */
export function buildFoilOverlayCssStyle(layer: FoilLayerConfig): CSSProperties {
  const rawOpacity = Number.isFinite(layer.opacity) ? layer.opacity : 70;
  const alphaScale = Math.max(0.1, Math.min(1, rawOpacity / 100));
  const c1 = layer.colorPrimary;
  const c2 = layer.colorSecondary;

  switch (layer.type) {
    case 'holo': {
      const mid = '#FFE600';
      const violet = '#B400FF';
      return {
        backgroundImage: [
          `repeating-linear-gradient(115deg, ${hexToRgba(c1, 0.36)} 0%, ${hexToRgba(mid, 0.34)} 14%, ${hexToRgba(c2, 0.36)} 28%, rgba(0, 140, 255, 0.35) 42%, ${hexToRgba(violet, 0.35)} 56%, ${hexToRgba(c1, 0.36)} 70%)`,
          `radial-gradient(circle at var(--foil-x, 50%) var(--foil-y, 50%), rgba(255, 255, 255, 0.55) 0%, rgba(255, 255, 255, 0.08) 38%, rgba(0, 0, 0, 0.12) 85%)`,
        ].join(', '),
        backgroundSize: '260% 260%, 100% 100%',
        backgroundPosition: 'var(--foil-bg-x, 50%) var(--foil-bg-y, 50%), center',
        mixBlendMode: 'color-dodge',
        opacity: alphaScale,
      };
    }

    case 'gold': {
      return {
        backgroundImage: [
          `linear-gradient(125deg, rgba(120, 78, 10, 0.22) 0%, ${hexToRgba(c1, 0.58)} 26%, ${hexToRgba(c2, 0.74)} 48%, ${hexToRgba(c1, 0.5)} 68%, rgba(95, 58, 5, 0.28) 100%)`,
          `radial-gradient(circle at var(--foil-x, 50%) var(--foil-y, 50%), ${hexToRgba(c2, 0.62)} 0%, ${hexToRgba(c1, 0.16)} 45%, transparent 75%)`,
        ].join(', '),
        backgroundSize: '240% 240%, 100% 100%',
        backgroundPosition: 'var(--foil-bg-x, 50%) var(--foil-bg-y, 50%), center',
        mixBlendMode: 'overlay',
        opacity: alphaScale,
      };
    }

    case 'prismatic': {
      return {
        backgroundImage: [
          `repeating-linear-gradient(45deg, ${hexToRgba(c1, 0.4)} 0px, ${hexToRgba(c2, 0.4)} 18px, rgba(255, 230, 0, 0.38) 36px, rgba(160, 80, 255, 0.38) 54px, ${hexToRgba(c1, 0.4)} 72px)`,
          `linear-gradient(-45deg, transparent 20%, rgba(255, 255, 255, 0.65) 50%, transparent 80%)`,
        ].join(', '),
        backgroundSize: '200% 200%, 260% 260%',
        backgroundPosition:
          'var(--foil-bg-x, 50%) var(--foil-bg-y, 50%), var(--foil-bg-y, 50%) var(--foil-bg-x, 50%)',
        mixBlendMode: 'hard-light',
        opacity: alphaScale,
      };
    }

    case 'scanline': {
      return {
        backgroundImage: [
          `repeating-linear-gradient(to bottom, rgba(0, 0, 0, 0.24) 0px, rgba(0, 0, 0, 0.24) 2px, rgba(255, 255, 255, 0.08) 2px, rgba(255, 255, 255, 0.08) 4px)`,
          `radial-gradient(circle at var(--foil-x, 50%) var(--foil-y, 50%), ${hexToRgba(c1, 0.38)} 0%, ${hexToRgba(c2, 0.18)} 45%, transparent 80%)`,
        ].join(', '),
        mixBlendMode: 'normal',
        opacity: alphaScale,
      };
    }

    case 'sparkle': {
      return {
        backgroundImage: [
          `radial-gradient(circle at 22% 28%, ${hexToRgba(c1, 0.92)} 0px, transparent 3px)`,
          `radial-gradient(circle at 74% 18%, ${hexToRgba(c2, 0.9)} 0px, transparent 3.5px)`,
          `radial-gradient(circle at 46% 62%, ${hexToRgba(c1, 0.85)} 0px, transparent 2.8px)`,
          `radial-gradient(circle at 82% 72%, ${hexToRgba(c2, 0.88)} 0px, transparent 3.2px)`,
          `radial-gradient(circle at 18% 78%, ${hexToRgba(c1, 0.85)} 0px, transparent 2.6px)`,
          `radial-gradient(circle at 58% 36%, ${hexToRgba(c2, 0.82)} 0px, transparent 2.4px)`,
          `radial-gradient(circle at var(--foil-x, 50%) var(--foil-y, 50%), ${hexToRgba(c1, 0.45)} 0%, ${hexToRgba(c2, 0.22)} 34%, transparent 68%)`,
        ].join(', '),
        backgroundSize:
          '92px 92px, 128px 128px, 108px 108px, 144px 144px, 116px 116px, 84px 84px, 100% 100%',
        backgroundPosition: [
          'var(--foil-bg-x, 50%) var(--foil-bg-y, 50%)',
          'calc(var(--foil-bg-x, 50%) * -1) calc(var(--foil-bg-y, 50%) * 1.1)',
          'calc(var(--foil-bg-x, 50%) * 0.7) calc(var(--foil-bg-y, 50%) * -0.8)',
          'calc(var(--foil-bg-x, 50%) * 1.3) var(--foil-bg-y, 50%)',
          'var(--foil-bg-y, 50%) var(--foil-bg-x, 50%)',
          'calc(var(--foil-bg-x, 50%) * -0.5) calc(var(--foil-bg-y, 50%) * -0.5)',
          'center',
        ].join(', '),
        mixBlendMode: 'screen',
        opacity: alphaScale,
      };
    }

    default:
      return { opacity: 0 };
  }
}
