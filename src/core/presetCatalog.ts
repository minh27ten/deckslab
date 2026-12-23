import {
  hexLuminance,
  normalizeHexColor,
  pickWcagContrastInk,
  shiftHexColor,
} from './colorUtils';
import { createDefaultFoilLayers, DEFAULT_FOIL_LAYER_PRESETS, derivePrimaryFoilMode } from './foilStyles';
import { syncOverlayBaseLayersToOrder } from './overlayOrder';
import { sanitizeSingleLine, slugifyFilename } from './sanitizePrimitives';
import type {
  ArtworkBackdrop,
  BuiltInRarity,
  CardLayoutOverrides,
  CardState,
  CardStyleConfig,
  ColorStyleTargetId,
  CustomFrameConfig,
  CustomPresetDef,
  CustomRarityDef,
  DraggableElementId,
  FoilLayerConfig,
  FoilMode,
  LayerConfig,
  LayerId,
  PresetId,
  ResizableElementId,
  RgbaColorOverride,
  TextEffectConfig,
} from './types';

export const RARITY_LIST: Exclude<BuiltInRarity, 'None'>[] = [
  'Common',
  'Uncommon',
  'Rare',
  'Legendary',
];

export const BUILT_IN_RARITY_LIST: BuiltInRarity[] = [
  'None',
  'Common',
  'Uncommon',
  'Rare',
  'Legendary',
];

export const RARITY_COLORS: Record<
  Exclude<BuiltInRarity, 'None'>,
  { badge: string; border: string; text: string; glow: string }
> = {
  Common: {
    badge: '#64748B',
    border: '#94A3B8',
    text: '#FFFFFF',
    glow: '#CBD5E1',
  },
  Uncommon: {
    badge: '#16A34A',
    border: '#22C55E',
    text: '#FFFFFF',
    glow: '#86EFAC',
  },
  Rare: {
    badge: '#2563EB',
    border: '#3B82F6',
    text: '#FFFFFF',
    glow: '#93C5FD',
  },
  Legendary: {
    badge: '#D97706',
    border: '#F59E0B',
    text: '#111111',
    glow: '#FDE047',
  },
};

export interface ResolvedRarityVisual {
  label: string;
  badge: string;
  border: string;
  text: string;
  glow: string;
}

const RESERVED_RARITY_NAMES = new Set(['none', 'common', 'uncommon', 'rare', 'legendary']);

export function isReservedRarityName(name: string): boolean {
  return RESERVED_RARITY_NAMES.has(name.trim().toLowerCase());
}

export function resolveRarityVisual(
  rarity: string,
  customRarities: readonly CustomRarityDef[] = []
): ResolvedRarityVisual | null {
  const trimmed = rarity.trim();
  if (!trimmed || trimmed.toLowerCase() === 'none') {
    return null;
  }

  const lower = trimmed.toLowerCase();
  const custom = customRarities.find(
    (r) => r.id.toLowerCase() === lower || r.label.toLowerCase() === lower
  );
  if (custom) {
    return {
      label: custom.label,
      badge: custom.badge,
      border: custom.border,
      text: custom.text,
      glow: custom.glow,
    };
  }

  const builtIn = RARITY_LIST.find((r) => r.toLowerCase() === lower);
  if (builtIn) {
    return {
      label: builtIn,
      ...RARITY_COLORS[builtIn],
    };
  }

  return {
    label: 'Common',
    ...RARITY_COLORS.Common,
  };
}

export function createCustomRarityDef(
  label: string,
  badgeHex: string,
  existingIds: readonly string[] = []
): CustomRarityDef {
  const cleanLabel = sanitizeSingleLine(label, 24, 'Custom').trim() || 'Custom';
  const badge = normalizeHexColor(badgeHex, '#FF2E93');
  const lum = hexLuminance(badge) ?? 120;
  const text = pickWcagContrastInk(badge, '#111111', '#FFFFFF');
  const border = lum > 190 ? shiftHexColor(badge, -36) : shiftHexColor(badge, 32);
  const glow = shiftHexColor(badge, 72);

  const baseSlug = slugifyFilename(cleanLabel) || 'custom';
  let candidate = `custom-${baseSlug}`;
  let idx = 2;
  const taken = new Set(existingIds.map((x) => x.toLowerCase()));
  while (taken.has(candidate.toLowerCase())) {
    candidate = `custom-${baseSlug}-${idx++}`;
  }

  return {
    id: candidate,
    label: cleanLabel,
    badge,
    border,
    text,
    glow,
  };
}

export const DRAGGABLE_ELEMENT_IDS: DraggableElementId[] = [
  'artBox',
  'title',
  'subtitle',
  'cost',
  'rarity',
  'body',
  'statLeft',
  'statRight',
  'footer',
];

export const RESIZABLE_ELEMENT_IDS: ResizableElementId[] = [...DRAGGABLE_ELEMENT_IDS];

export const COLOR_STYLE_TARGET_IDS: readonly ColorStyleTargetId[] = [
  'background',
  'artwork',
  'frame',
  'title',
  'subtitle',
  'cost',
  'rarity',
  'body',
  'statLeft',
  'statRight',
  'footer',
];

export const TEXT_STYLE_TARGET_IDS: readonly ColorStyleTargetId[] = [
  'title',
  'subtitle',
  'cost',
  'rarity',
  'body',
  'statLeft',
  'statRight',
  'footer',
];

export function createDefaultLayoutOverrides(): CardLayoutOverrides {
  return {
    offsets: {},
    sizeDeltas: {},
    titleAlign: 'left',
    subtitleAlign: 'left',
    footerAlign: 'center',
    statLeftAlign: 'left',
    statRightAlign: 'right',
    bodyVerticalAlign: 'middle',
  };
}

export function createDefaultCustomFrame(): CustomFrameConfig {
  return {
    enabled: false,
    dataUrl: null,
    fileName: null,
    fit: 'stretch',
    opacity: 100,
    hidePresetFrame: false,
    scaleToBleed: false,
    widthPct: 100,
    heightPct: 100,
  };
}

export interface PresetDefinition {
  id: PresetId;
  name: string;
  tag: string;
  description: string;
  swatchColors: [string, string, string];
  defaultStyle: CardStyleConfig;
}

export const CARD_PRESETS: Record<PresetId, PresetDefinition> = {
  tcg: {
    id: 'tcg',
    name: 'TCG / Roguelike',
    tag: 'STRATEGY',
    description: 'Framed fantasy card with crested cost badge, title ribbon & dual stat pills.',
    swatchColors: ['#1D1726', '#E8A317', '#F5EBD4'],
    defaultStyle: {
      backgroundColor: '#1E1828',
      panelColor: '#F5EBD4',
      accentColor: '#E8A317',
      frameColor: '#3B2D4E',
      textColor: '#1B1410',
      statLeftColor: '#991B1B',
      statRightColor: '#1E3A8A',
      fontPairing: 'classic-rpg',
      borderWidth: 8,
      artHeightPct: 40,
      bodyFontScale: 100,
      bodyAlign: 'left',
      showCostBadge: true,
      showStatsFooter: true,
      showRarityBadge: true,
      foilMode: 'holo',
      foilLayers: createDefaultFoilLayers('holo'),
    },
  },
  pixel: {
    id: 'pixel',
    name: 'Pixel / Retro RPG',
    tag: '16-BIT',
    description: 'Double-stepped pixel border, dither header strip & classic RPG stat bar.',
    swatchColors: ['#101828', '#38BDF8', '#E2E8F0'],
    defaultStyle: {
      backgroundColor: '#131C31',
      panelColor: '#0A1224',
      accentColor: '#38BDF8',
      frameColor: '#E2E8F0',
      textColor: '#F8FAFC',
      statLeftColor: '#38BDF8',
      statRightColor: '#FACC15',
      fontPairing: 'mono-tech',
      borderWidth: 8,
      artHeightPct: 39,
      bodyFontScale: 100,
      bodyAlign: 'left',
      showCostBadge: true,
      showStatsFooter: true,
      showRarityBadge: true,
      foilMode: 'scanline',
      foilLayers: createDefaultFoilLayers('scanline'),
    },
  },
  zine: {
    id: 'zine',
    name: 'Brutalist Zine / OSR',
    tag: 'INDIE',
    description: 'Stark yellow/black/pink blocks, heavy rules & stamped rarity tag.',
    swatchColors: ['#FFE600', '#FF2E93', '#000000'],
    defaultStyle: {
      backgroundColor: '#FFE600',
      panelColor: '#FFFFFF',
      accentColor: '#FF2E93',
      frameColor: '#000000',
      textColor: '#000000',
      statLeftColor: '#000000',
      statRightColor: '#FF2E93',
      fontPairing: 'bold-display',
      borderWidth: 10,
      artHeightPct: 37,
      bodyFontScale: 100,
      bodyAlign: 'left',
      showCostBadge: true,
      showStatsFooter: true,
      showRarityBadge: true,
      foilMode: 'prismatic',
      foilLayers: createDefaultFoilLayers('prismatic'),
    },
  },
  scifi: {
    id: 'scifi',
    name: 'Sci-Fi / Cyber HUD',
    tag: 'TACTICAL',
    description: 'Chamfered chassis, telemetry header bar & barcode serial footer.',
    swatchColors: ['#090D16', '#00F0FF', '#FF2E93'],
    defaultStyle: {
      backgroundColor: '#090D16',
      panelColor: '#091120',
      accentColor: '#00F0FF',
      frameColor: '#1E293B',
      textColor: '#E2F1FF',
      statLeftColor: '#00F0FF',
      statRightColor: '#FF2E93',
      fontPairing: 'mono-tech',
      borderWidth: 7,
      artHeightPct: 38,
      bodyFontScale: 100,
      bodyAlign: 'left',
      showCostBadge: true,
      showStatsFooter: true,
      showRarityBadge: true,
      foilMode: 'holo',
      foilLayers: createDefaultFoilLayers('holo'),
    },
  },
  noir: {
    id: 'noir',
    name: 'Gothic Noir / Tarot',
    tag: 'ARCANA',
    description: 'Obsidian vignette, gilded corner filigree & ornate diamond crest.',
    swatchColors: ['#121016', '#C9A227', '#8B1E3F'],
    defaultStyle: {
      backgroundColor: '#121016',
      panelColor: '#1D1824',
      accentColor: '#C9A227',
      frameColor: '#8B1E3F',
      textColor: '#F5EFE6',
      statLeftColor: '#8B1E3F',
      statRightColor: '#C9A227',
      fontPairing: 'classic-rpg',
      borderWidth: 7,
      artHeightPct: 41,
      bodyFontScale: 100,
      bodyAlign: 'center',
      showCostBadge: true,
      showStatsFooter: true,
      showRarityBadge: true,
      foilMode: 'gold',
      foilLayers: createDefaultFoilLayers('gold'),
    },
  },
  minimal: {
    id: 'minimal',
    name: 'Modern Euro / Clean',
    tag: 'TABLETOP',
    description: 'Crisp high-contrast Eurogame boardgame card with airy geometric panels.',
    swatchColors: ['#F8F7F2', '#0369A1', '#1E293B'],
    defaultStyle: {
      backgroundColor: '#F8F7F2',
      panelColor: '#FFFFFF',
      accentColor: '#0EA5E9',
      frameColor: '#1E293B',
      textColor: '#0F172A',
      statLeftColor: '#0369A1',
      statRightColor: '#1E293B',
      fontPairing: 'bold-display',
      borderWidth: 6,
      artHeightPct: 39,
      bodyFontScale: 100,
      bodyAlign: 'left',
      showCostBadge: true,
      showStatsFooter: true,
      showRarityBadge: true,
      foilMode: 'none',
      foilLayers: [],
    },
  },
};

export const FOIL_MODES: FoilMode[] = ['none', 'holo', 'gold', 'prismatic', 'scanline', 'sparkle'];

export const PRESET_ORDER: PresetId[] = ['tcg', 'pixel', 'zine', 'scifi', 'noir', 'minimal'];

export function createDefaultLayers(): LayerConfig[] {
  return [
    { id: 'background', label: 'Background', visible: true },
    { id: 'artwork', label: 'Artwork', visible: true },
    { id: 'frame', label: 'Frame & Border', visible: true },
    { id: 'title', label: 'Title & Type', visible: true },
    { id: 'cost', label: 'Cost Badge', visible: true },
    { id: 'body', label: 'Body Text', visible: true },
    { id: 'stats', label: 'Stats Footer', visible: true },
  ];
}

function areFoilLayersDefaultForMode(
  layers: readonly FoilLayerConfig[],
  mode: FoilMode
): boolean {
  if (mode === 'none') {
    return layers.every((l) => !l.enabled);
  }
  const enabled = layers.filter((l) => l.enabled);
  if (enabled.length !== 1) return false;
  const first = enabled[0];
  const preset = DEFAULT_FOIL_LAYER_PRESETS[mode];
  return (
    first.type === mode &&
    first.colorPrimary === preset.colorPrimary &&
    first.colorSecondary === preset.colorSecondary &&
    first.opacity === preset.opacity
  );
}

/**
 * Switches the card's visual preset cleanly while preserving user content, artwork, format, and layers.
 * Re-selecting the already-active preset is a safe no-op so user style tweaks are never wiped accidentally.
 */
export function applyPresetToCard(card: CardState, presetId: PresetId): CardState {
  if (card.preset === presetId) {
    return card;
  }
  const prevDefaults = CARD_PRESETS[card.preset].defaultStyle;
  const preset = CARD_PRESETS[presetId];
  const prevDefaultBackdrop: ArtworkBackdrop =
    card.preset === 'zine' || card.preset === 'minimal' ? 'light' : 'dark';
  const nextDefaultBackdrop: ArtworkBackdrop =
    presetId === 'zine' || presetId === 'minimal' ? 'light' : 'dark';
  const shouldSyncBackdrop =
    card.artwork.backdrop === undefined || card.artwork.backdrop === prevDefaultBackdrop;
  const shouldSyncFoil =
    card.style.foilMode === prevDefaults.foilMode &&
    areFoilLayersDefaultForMode(card.style.foilLayers ?? [], prevDefaults.foilMode);

  const shouldSyncBodyAlign = card.style.bodyAlign === prevDefaults.bodyAlign;
  const nextFoilLayers = shouldSyncFoil
    ? preset.defaultStyle.foilLayers.map((l) => ({ ...l }))
    : (card.style.foilLayers ?? []).map((l) => ({ ...l }));

  return {
    ...card,
    preset: presetId,
    artwork: shouldSyncBackdrop
      ? { ...card.artwork, backdrop: nextDefaultBackdrop }
      : card.artwork,
    style: {
      ...preset.defaultStyle,
      bodyAlign: shouldSyncBodyAlign ? preset.defaultStyle.bodyAlign : card.style.bodyAlign,
      artHeightPct: card.style.artHeightPct,
      bodyFontScale: card.style.bodyFontScale,
      showCostBadge: card.style.showCostBadge,
      showStatsFooter: card.style.showStatsFooter,
      showRarityBadge: card.style.showRarityBadge,
      foilMode: shouldSyncFoil ? preset.defaultStyle.foilMode : card.style.foilMode,
      foilLayers: nextFoilLayers,
    },
  };
}

function cloneLayoutOverrides(layout: CardState['layout']): CardState['layout'] {
  const clonedOffsets: CardState['layout']['offsets'] = {};
  for (const [k, v] of Object.entries(layout.offsets ?? {})) {
    if (v) clonedOffsets[k as keyof typeof clonedOffsets] = { ...v };
  }
  const clonedSizes: CardState['layout']['sizeDeltas'] = {};
  for (const [k, v] of Object.entries(layout.sizeDeltas ?? {})) {
    if (v) clonedSizes[k as keyof typeof clonedSizes] = { ...v };
  }
  return {
    ...layout,
    offsets: clonedOffsets,
    sizeDeltas: clonedSizes,
  };
}

function cloneTextEffect(fx: TextEffectConfig | undefined): TextEffectConfig | undefined {
  if (!fx || Object.keys(fx).length === 0) return undefined;
  return { ...fx };
}

function cloneElementStyles(
  styles: CardStyleConfig['elementStyles']
): CardStyleConfig['elementStyles'] | undefined {
  if (!styles) return undefined;
  const out: Partial<Record<ColorStyleTargetId, RgbaColorOverride>> = {};
  let any = false;
  for (const id of COLOR_STYLE_TARGET_IDS) {
    const entry = styles[id];
    if (entry && Object.keys(entry).length > 0) {
      const nextTextEffect = cloneTextEffect(entry.textEffect);
      out[id] = {
        ...entry,
        ...(nextTextEffect ? { textEffect: nextTextEffect } : {}),
      };
      if (!nextTextEffect) {
        delete out[id]!.textEffect;
      }
      any = true;
    }
  }
  return any ? out : undefined;
}

export function createCustomPresetFromCard(
  name: string,
  tag: string,
  card: CardState,
  existingIds: readonly string[] = []
): CustomPresetDef {
  const cleanName = sanitizeSingleLine(name, 28, '').trim() || 'Custom Style';
  const cleanTag = (sanitizeSingleLine(tag, 10, '').trim() || 'CUSTOM').toUpperCase();
  const baseSlug = slugifyFilename(cleanName) || 'preset';
  let id = `preset-${baseSlug}`;
  let idx = 2;
  const taken = new Set(existingIds.map((x) => x.toLowerCase()));
  while (taken.has(id.toLowerCase())) {
    id = `preset-${baseSlug}-${idx++}`;
  }

  return {
    id,
    name: cleanName,
    tag: cleanTag,
    basePreset: card.preset,
    swatchColors: [
      card.style.backgroundColor,
      card.style.accentColor,
      card.style.frameColor,
    ],
    style: {
      ...card.style,
      elementStyles: cloneElementStyles(card.style.elementStyles),
      ...(card.style.textEffect ? { textEffect: cloneTextEffect(card.style.textEffect) } : {}),
      foilLayers: (card.style.foilLayers ?? []).map((l) => ({ ...l })),
    },
    layout: cloneLayoutOverrides(card.layout),
    customFrame:
      card.customFrame.enabled && Boolean(card.customFrame.dataUrl)
        ? { ...card.customFrame }
        : undefined,
    format: card.format,
    customSize: card.format === 'custom' ? { ...card.customSize } : undefined,
    bleedPreset: card.bleedPreset ?? 'standard',
  };
}

export function applyCustomPresetToCard(
  card: CardState,
  preset: CustomPresetDef
): CardState {
  const rawFoilLayers = preset.style.foilLayers;
  const resolvedFoilLayers =
    Array.isArray(rawFoilLayers) && rawFoilLayers.length > 0
      ? rawFoilLayers.map((l) => ({ ...l }))
      : preset.style.foilMode && preset.style.foilMode !== 'none'
        ? createDefaultFoilLayers(preset.style.foilMode)
        : [];
  const nextStyle: CardStyleConfig = {
    ...preset.style,
    elementStyles: cloneElementStyles(preset.style.elementStyles),
    ...(preset.style.textEffect ? { textEffect: cloneTextEffect(preset.style.textEffect) } : {}),
    foilLayers: resolvedFoilLayers,
    foilMode: derivePrimaryFoilMode(resolvedFoilLayers),
  };
  const prevDefaultBackdrop: ArtworkBackdrop =
    card.preset === 'zine' || card.preset === 'minimal' ? 'light' : 'dark';
  const nextDefaultBackdrop: ArtworkBackdrop =
    preset.basePreset === 'zine' || preset.basePreset === 'minimal' ? 'light' : 'dark';
  const shouldSyncBackdrop =
    card.artwork.backdrop === undefined || card.artwork.backdrop === prevDefaultBackdrop;
  const updated: CardState = {
    ...card,
    preset: preset.basePreset,
    format: preset.format ?? card.format,
    customSize: preset.customSize ? { ...preset.customSize } : card.customSize,
    bleedPreset: preset.bleedPreset ?? (preset.format ? 'standard' : card.bleedPreset),
    artwork: shouldSyncBackdrop
      ? { ...card.artwork, backdrop: nextDefaultBackdrop }
      : card.artwork,
    style: nextStyle,
    layout: preset.layout ? cloneLayoutOverrides(preset.layout) : card.layout,
    customFrame: preset.customFrame
      ? { ...preset.customFrame }
      : { ...card.customFrame, enabled: false },
  };
  return setCostBadgeVisible(updated, nextStyle.showCostBadge);
}

/**
 * Restores colors, font pairing, border width, proportions, and alignment to the active preset defaults
 * while preserving structural module toggles (`showCostBadge`, `showStatsFooter`, `showRarityBadge`).
 */
export function resetStyleToPreset(card: CardState): CardState {
  const defaults = CARD_PRESETS[card.preset].defaultStyle;
  return {
    ...card,
    style: {
      ...defaults,
      foilLayers: defaults.foilLayers.map((l) => ({ ...l })),
      showCostBadge: card.style.showCostBadge,
      showStatsFooter: card.style.showStatsFooter,
      showRarityBadge: card.style.showRarityBadge,
    },
    layout: {
      ...card.layout,
      bodyVerticalAlign: 'middle',
    },
  };
}

/**
 * Resets all dragged offsets, element size deltas, and composite overlay positions
 * back to default layout coordinates while preserving text alignments.
 */
export function resetElementPositionsOnly(card: CardState): CardState {
  return {
    ...card,
    layout: {
      ...card.layout,
      offsets: {},
      sizeDeltas: {},
    },
    overlays: (card.overlays ?? []).map((ov) => ({
      ...ov,
      x: 0,
      y: 0,
    })),
  };
}

/**
 * Clears all direct-canvas element position offsets, size deltas, overlay positions, and resets text alignments back to defaults.
 */
export function resetLayoutOverrides(card: CardState): CardState {
  return {
    ...card,
    style: {
      ...card.style,
      bodyAlign: CARD_PRESETS[card.preset].defaultStyle.bodyAlign,
    },
    layout: createDefaultLayoutOverrides(),
    overlays: (card.overlays ?? []).map((ov) => ({
      ...ov,
      x: 0,
      y: 0,
    })),
  };
}

export function hasAnyLayoutOffset(layout: CardLayoutOverrides | undefined): boolean {
  if (!layout?.offsets) return false;
  return Object.values(layout.offsets).some(
    (off) => off && (Math.abs(off.x) > 0.01 || Math.abs(off.y) > 0.01)
  );
}

export function hasAnyLayoutAdjustment(layout: CardLayoutOverrides | undefined): boolean {
  if (hasAnyLayoutOffset(layout)) return true;
  if (!layout?.sizeDeltas) return false;
  return Object.values(layout.sizeDeltas).some(
    (sz) => sz && (Math.abs(sz.dw) > 0.01 || Math.abs(sz.dh) > 0.01)
  );
}

/**
 * Keeps `style.showCostBadge` and the `cost` layer's visibility in lockstep so
 * Inspector and Layers sidebar never disagree.
 */
export function setCostBadgeVisible(card: CardState, visible: boolean): CardState {
  return {
    ...card,
    style: {
      ...card.style,
      showCostBadge: visible,
    },
    layers: card.layers.map((layer) =>
      layer.id === 'cost' ? { ...layer, visible } : layer
    ),
  };
}

export function moveLayer(
  layers: LayerConfig[],
  id: LayerId,
  direction: 'up' | 'down'
): LayerConfig[] {
  const index = layers.findIndex((l) => l.id === id);
  if (index === -1) return layers;
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= layers.length) return layers;

  const next = [...layers];
  const [item] = next.splice(index, 1);
  next.splice(targetIndex, 0, item);
  return next;
}

/**
 * Moves a layer in visual Z-order:
 *   - 'forward': moves toward the end of the paint array (renders on top / higher in UI stack)
 *   - 'backward': moves toward index 0 (renders behind / lower in UI stack)
 */
export function moveLayerVisual(
  layers: LayerConfig[],
  id: LayerId,
  direction: 'forward' | 'backward'
): LayerConfig[] {
  return moveLayer(layers, id, direction === 'forward' ? 'down' : 'up');
}

export function getLayerIdForElement(id: DraggableElementId, preset: PresetId): LayerId {
  switch (id) {
    case 'artBox':
      return 'artwork';
    case 'title':
    case 'subtitle':
      return 'title';
    case 'cost':
      return 'cost';
    case 'body':
      return 'body';
    case 'statLeft':
    case 'statRight':
    case 'footer':
      return 'stats';
    case 'rarity':
      return preset === 'pixel' || preset === 'scifi' || preset === 'noir' || preset === 'minimal'
        ? 'title'
        : 'frame';
  }
}

export function toggleLayerVisibility(layers: LayerConfig[], id: LayerId): LayerConfig[] {
  return layers.map((layer) =>
    layer.id === id ? { ...layer, visible: !layer.visible } : layer
  );
}

/**
 * Restores default layer Z-order and visibility while keeping Cost Badge state and overlay anchors in sync.
 */
export function resetLayersToDefault(card: CardState): CardState {
  const defaultLayers = createDefaultLayers();
  return {
    ...card,
    style: {
      ...card.style,
      showCostBadge: true,
    },
    layers: defaultLayers,
    overlays: syncOverlayBaseLayersToOrder(card.overlays ?? [], defaultLayers),
  };
}

/**
 * Strips dead custom artwork/frame payloads when disabled or reverted
 * so exported `.deckslab.json` and `localStorage` drafts stay compact.
 */
export function prepareCardForExportJson(
  card: CardState,
  options: { stripDisabledFrame?: boolean; stripRevertedArt?: boolean } = {}
): CardState {
  const { stripDisabledFrame = true, stripRevertedArt = true } = options;
  const stripArt =
    stripRevertedArt &&
    card.artwork.mode !== 'custom' &&
    Boolean(card.artwork.customDataUrl || card.artwork.customFileName);
  const stripFrame =
    stripDisabledFrame &&
    !card.customFrame.enabled &&
    Boolean(card.customFrame.dataUrl || card.customFrame.fileName);

  if (!stripArt && !stripFrame) {
    return card;
  }

  return {
    ...card,
    artwork: stripArt
      ? {
          ...card.artwork,
          customDataUrl: null,
          customFileName: null,
        }
      : card.artwork,
    customFrame: stripFrame
      ? {
          ...card.customFrame,
          dataUrl: null,
          fileName: null,
        }
      : card.customFrame,
  };
}
