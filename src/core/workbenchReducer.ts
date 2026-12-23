import { mergeCustomIcons } from './iconLibrary';
import { COLOR_STYLE_TARGET_IDS } from './presets';
import { cloneCardState, SAMPLE_CARDS } from './sampleCards';
import type {
  CardContentConfig,
  CardFormatId,
  CardLayoutOverrides,
  CardState,
  CardStyleConfig,
  CustomCardSize,
  TextEffectConfig,
} from './types';

function areTextEffectsEqual(a?: TextEffectConfig, b?: TextEffectConfig): boolean {
  if (a === b) return true;
  if (
    (a?.strokeWidth ?? 0) !== (b?.strokeWidth ?? 0) ||
    (a?.strokeColor ?? '') !== (b?.strokeColor ?? '') ||
    (a?.shadowOpacity ?? 0) !== (b?.shadowOpacity ?? 0) ||
    (a?.shadowColor ?? '') !== (b?.shadowColor ?? '') ||
    (a?.shadowBlur ?? 4) !== (b?.shadowBlur ?? 4) ||
    (a?.shadowOffsetX ?? 0) !== (b?.shadowOffsetX ?? 0) ||
    (a?.shadowOffsetY ?? 2) !== (b?.shadowOffsetY ?? 2)
  ) {
    return false;
  }
  return true;
}

export const MAX_HISTORY = 40;
export const COALESCE_WINDOW_MS = 500;
export const CONTINUOUS_COALESCE_WINDOW_MS = 1200;
export const LARGE_IMAGE_CHAR_THRESHOLD = 4_000_000;

const mergePreservedCustomIcons = mergeCustomIcons;

export function areLayoutsEqual(a: CardLayoutOverrides, b: CardLayoutOverrides): boolean {
  if (a === b) return true;
  if (
    a.titleAlign !== b.titleAlign ||
    a.subtitleAlign !== b.subtitleAlign ||
    a.footerAlign !== b.footerAlign ||
    a.statLeftAlign !== b.statLeftAlign ||
    a.statRightAlign !== b.statRightAlign ||
    a.bodyVerticalAlign !== b.bodyVerticalAlign
  ) {
    return false;
  }
  const aOff = a.offsets;
  const bOff = b.offsets;
  for (const k of new Set([...Object.keys(aOff), ...Object.keys(bOff)]) as Set<keyof typeof aOff>) {
    const ao = aOff[k];
    const bo = bOff[k];
    if (ao === bo) continue;
    if ((ao?.x ?? 0) !== (bo?.x ?? 0) || (ao?.y ?? 0) !== (bo?.y ?? 0)) return false;
  }
  const aSz = a.sizeDeltas;
  const bSz = b.sizeDeltas;
  for (const k of new Set([...Object.keys(aSz), ...Object.keys(bSz)]) as Set<keyof typeof aSz>) {
    const asd = aSz[k];
    const bsd = bSz[k];
    if (asd === bsd) continue;
    if ((asd?.dw ?? 0) !== (bsd?.dw ?? 0) || (asd?.dh ?? 0) !== (bsd?.dh ?? 0)) return false;
  }
  return true;
}

export function areCardStylesEqual(as: CardStyleConfig, bs: CardStyleConfig): boolean {
  if (as === bs) return true;
  if (
    as.backgroundColor !== bs.backgroundColor ||
    (as.backgroundOpacity ?? 100) !== (bs.backgroundOpacity ?? 100) ||
    as.panelColor !== bs.panelColor ||
    (as.panelOpacity ?? 100) !== (bs.panelOpacity ?? 100) ||
    as.accentColor !== bs.accentColor ||
    (as.accentOpacity ?? 100) !== (bs.accentOpacity ?? 100) ||
    as.frameColor !== bs.frameColor ||
    (as.frameOpacity ?? 100) !== (bs.frameOpacity ?? 100) ||
    as.textColor !== bs.textColor ||
    (as.textOpacity ?? 100) !== (bs.textOpacity ?? 100) ||
    as.statLeftColor !== bs.statLeftColor ||
    (as.statLeftOpacity ?? 100) !== (bs.statLeftOpacity ?? 100) ||
    as.statRightColor !== bs.statRightColor ||
    (as.statRightOpacity ?? 100) !== (bs.statRightOpacity ?? 100) ||
    (as.customFontId ?? null) !== (bs.customFontId ?? null) ||
    !areTextEffectsEqual(as.textEffect, bs.textEffect) ||
    as.fontPairing !== bs.fontPairing ||
    as.borderWidth !== bs.borderWidth ||
    as.artHeightPct !== bs.artHeightPct ||
    as.bodyFontScale !== bs.bodyFontScale ||
    as.bodyAlign !== bs.bodyAlign ||
    as.showCostBadge !== bs.showCostBadge ||
    as.showStatsFooter !== bs.showStatsFooter ||
    as.showRarityBadge !== bs.showRarityBadge ||
    as.foilMode !== bs.foilMode ||
    as.foilLayers.length !== bs.foilLayers.length
  ) {
    return false;
  }
  const aElemStyles = as.elementStyles ?? {};
  const bElemStyles = bs.elementStyles ?? {};
  for (const targetId of COLOR_STYLE_TARGET_IDS) {
    const ae = aElemStyles[targetId];
    const be = bElemStyles[targetId];
    if (ae === be) continue;
    if (
      ae?.bgColor !== be?.bgColor ||
      ae?.bgOpacity !== be?.bgOpacity ||
      ae?.textColor !== be?.textColor ||
      ae?.textOpacity !== be?.textOpacity ||
      ae?.borderColor !== be?.borderColor ||
      ae?.borderOpacity !== be?.borderOpacity ||
      (ae?.fontId ?? null) !== (be?.fontId ?? null) ||
      !areTextEffectsEqual(ae?.textEffect, be?.textEffect)
    ) {
      return false;
    }
  }
  for (let i = 0; i < as.foilLayers.length; i++) {
    const al = as.foilLayers[i];
    const bl = bs.foilLayers[i];
    if (
      al.id !== bl.id ||
      al.type !== bl.type ||
      al.enabled !== bl.enabled ||
      al.colorPrimary !== bl.colorPrimary ||
      al.colorSecondary !== bl.colorSecondary ||
      al.opacity !== bl.opacity
    ) {
      return false;
    }
  }
  return true;
}

export function areCardStatesEqual(
  a: CardState,
  b: CardState,
  options?: { ignoreDescription?: boolean; ignoreCustomIcons?: boolean }
): boolean {
  if (a === b) return true;
  if (
    a.schemaVersion !== b.schemaVersion ||
    a.format !== b.format ||
    a.preset !== b.preset ||
    (a.bleedPreset ?? 'standard') !== (b.bleedPreset ?? 'standard') ||
    a.customSize.widthMm !== b.customSize.widthMm ||
    a.customSize.heightMm !== b.customSize.heightMm ||
    a.customSize.lockAspect !== b.customSize.lockAspect
  ) {
    return false;
  }

  const ac = a.content;
  const bc = b.content;
  if (
    ac.title !== bc.title ||
    ac.subtitle !== bc.subtitle ||
    ac.cost !== bc.cost ||
    ac.rarity !== bc.rarity ||
    (!options?.ignoreDescription && ac.description !== bc.description) ||
    ac.statLeftLabel !== bc.statLeftLabel ||
    ac.statLeftValue !== bc.statLeftValue ||
    ac.statRightLabel !== bc.statRightLabel ||
    ac.statRightValue !== bc.statRightValue ||
    ac.footerText !== bc.footerText
  ) {
    return false;
  }

  const aa = a.artwork;
  const ba = b.artwork;
  if (
    aa.mode !== ba.mode ||
    aa.proceduralId !== ba.proceduralId ||
    aa.customDataUrl !== ba.customDataUrl ||
    aa.customFileName !== ba.customFileName ||
    aa.fit !== ba.fit ||
    aa.backdrop !== ba.backdrop ||
    aa.zoom !== ba.zoom ||
    (aa.scaleX ?? aa.zoom) !== (ba.scaleX ?? ba.zoom) ||
    (aa.scaleY ?? aa.zoom) !== (ba.scaleY ?? ba.zoom) ||
    (aa.opacity ?? 100) !== (ba.opacity ?? 100) ||
    aa.panX !== ba.panX ||
    aa.panY !== ba.panY ||
    aa.flipX !== ba.flipX ||
    aa.flipY !== ba.flipY ||
    aa.rotation !== ba.rotation
  ) {
    return false;
  }

  if (!areCardStylesEqual(a.style, b.style)) {
    return false;
  }

  if (a.layers.length !== b.layers.length) return false;
  for (let i = 0; i < a.layers.length; i++) {
    if (
      a.layers[i].id !== b.layers[i].id ||
      a.layers[i].label !== b.layers[i].label ||
      a.layers[i].visible !== b.layers[i].visible
    ) {
      return false;
    }
  }

  if (!areLayoutsEqual(a.layout, b.layout)) {
    return false;
  }

  const af = a.customFrame;
  const bf = b.customFrame;
  if (
    af.enabled !== bf.enabled ||
    af.dataUrl !== bf.dataUrl ||
    af.fileName !== bf.fileName ||
    af.fit !== bf.fit ||
    af.opacity !== bf.opacity ||
    af.hidePresetFrame !== bf.hidePresetFrame ||
    af.scaleToBleed !== bf.scaleToBleed ||
    af.widthPct !== bf.widthPct ||
    af.heightPct !== bf.heightPct
  ) {
    return false;
  }

  if (a.overlays.length !== b.overlays.length) return false;
  for (let i = 0; i < a.overlays.length; i++) {
    const ao = a.overlays[i];
    const bo = b.overlays[i];
    if (
      ao.id !== bo.id ||
      ao.name !== bo.name ||
      ao.dataUrl !== bo.dataUrl ||
      ao.visible !== bo.visible ||
      ao.clipToArtBox !== bo.clipToArtBox ||
      ao.baseLayer !== bo.baseLayer ||
      ao.anchorLayerId !== bo.anchorLayerId ||
      ao.localZIndex !== bo.localZIndex ||
      ao.x !== bo.x ||
      ao.y !== bo.y ||
      ao.scale !== bo.scale ||
      (ao.scaleX ?? ao.scale) !== (bo.scaleX ?? bo.scale) ||
      (ao.scaleY ?? ao.scale) !== (bo.scaleY ?? bo.scale) ||
      ao.rotation !== bo.rotation ||
      ao.opacity !== bo.opacity ||
      ao.flipX !== bo.flipX ||
      ao.flipY !== bo.flipY ||
      ao.blendMode !== bo.blendMode
    ) {
      return false;
    }
  }

  if (a.customRarities.length !== b.customRarities.length) return false;
  for (let i = 0; i < a.customRarities.length; i++) {
    const ar = a.customRarities[i];
    const br = b.customRarities[i];
    if (
      ar.id !== br.id ||
      ar.label !== br.label ||
      ar.badge !== br.badge ||
      ar.border !== br.border ||
      ar.text !== br.text ||
      ar.glow !== br.glow
    ) {
      return false;
    }
  }

  if (!options?.ignoreCustomIcons) {
    const aIcons = a.customIcons ?? [];
    const bIcons = b.customIcons ?? [];
    if (aIcons.length !== bIcons.length) return false;
    for (let i = 0; i < aIcons.length; i++) {
      const ai = aIcons[i];
      const bi = bIcons[i];
      if (ai.key !== bi.key || ai.label !== bi.label || ai.dataUrl !== bi.dataUrl) {
        return false;
      }
    }
  }

  const aFonts = a.customFonts ?? [];
  const bFonts = b.customFonts ?? [];
  if (aFonts.length !== bFonts.length) return false;
  for (let i = 0; i < aFonts.length; i++) {
    const af = aFonts[i];
    const bf = bFonts[i];
    if (
      af.id !== bf.id ||
      af.name !== bf.name ||
      af.familyName !== bf.familyName ||
      af.dataUrl !== bf.dataUrl ||
      af.format !== bf.format
    ) {
      return false;
    }
  }

  return true;
}

export const CONTINUOUS_COALESCE_KEYS = new Set([
  'artwork:panX,panY',
  'artwork:panX',
  'artwork:panY',
  'artwork:zoom',
  'artwork:scale',
  'artwork:scaleX',
  'artwork:scaleY',
  'artwork:opacity',
  'artwork:rotation',
  'style:borderWidth',
  'style:artHeightPct',
  'style:bodyFontScale',
  'style:foilLayers',
  'style:backgroundColor',
  'style:backgroundOpacity',
  'style:panelColor',
  'style:panelOpacity',
  'style:accentColor',
  'style:accentOpacity',
  'style:frameColor',
  'style:frameOpacity',
  'style:textColor',
  'style:textOpacity',
  'style:statLeftColor',
  'style:statLeftOpacity',
  'style:statRightColor',
  'style:statRightOpacity',
  'style:textEffect',
  'frame:opacity',
  'frame:size',
  'frame:scaleX',
  'frame:scaleY',
  'layout:offset',
  'layout:offset:artBox',
  'layout:offset:title',
  'layout:offset:subtitle',
  'layout:offset:cost',
  'layout:offset:rarity',
  'layout:offset:body',
  'layout:offset:statLeft',
  'layout:offset:statRight',
  'layout:offset:footer',
  'layout:size',
  'layout:size:artBox',
  'layout:size:title',
  'layout:size:subtitle',
  'layout:size:cost',
  'layout:size:rarity',
  'layout:size:body',
  'layout:size:statLeft',
  'layout:size:statRight',
  'layout:size:footer',
  'card:customSize',
  'overlay:transform',
]);

function isContinuousCoalesceKey(key: string | null): boolean {
  if (!key) return false;
  return (
    CONTINUOUS_COALESCE_KEYS.has(key) ||
    key.startsWith('overlay:transform:') ||
    key.startsWith('overlay:move:') ||
    key.startsWith('overlay:scale:') ||
    key.startsWith('overlay:scaleX:') ||
    key.startsWith('overlay:scaleY:') ||
    key.startsWith('overlay:rotate:') ||
    key.startsWith('overlay:opacity:') ||
    key.startsWith('style:foil:') ||
    key.startsWith('style:element:') ||
    key.startsWith('style:textEffect:')
  );
}

export interface HistoryEntry {
  card: CardState;
  label?: string;
  artPruned?: boolean;
  iconsPruned?: boolean;
  sampleId?: string | null;
  slotId?: string | null;
  isBootDraft?: boolean;
}

export interface WorkbenchState {
  card: CardState;
  activeSampleId: string | null;
  activeSlotId?: string | null;
  isBootDraft?: boolean;
  past: HistoryEntry[];
  future: HistoryEntry[];
  preEditFuture?: HistoryEntry[] | null;
  preEditMeta?: {
    hasModified: boolean;
    activeSampleId: string | null;
    restoredPrunedArt: boolean;
    isBootDraft?: boolean;
  } | null;
  lastCommitAt: number;
  lastCoalesceKey: string | null;
  hasModified: boolean;
  restoredWithoutLargeArt: boolean;
  restoredPrunedArt: boolean;
  lastUndoRedoLabel: string | null;
  lastUndoRedoTick: number;
}

export type WorkbenchAction =
  | {
      type: 'UPDATE_CARD';
      updater: (prev: CardState) => CardState;
      coalesceKey: string | null;
      label?: string;
      now: number;
      noTimeout?: boolean;
    }
  | {
      type: 'CANCEL_INLINE_EDIT';
      coalesceKey: string;
      snapshot: Partial<CardContentConfig>;
    }
  | {
      type: 'CANCEL_CUSTOM_SIZE';
      snapshot: { format: CardFormatId; customSize: CustomCardSize };
    }
  | {
      type: 'CANCEL_COALESCED_EDIT';
      coalesceKey: string;
      fallbackUpdater?: (prev: CardState) => CardState;
    }
  | { type: 'COMMIT_INLINE_EDIT' }
  | { type: 'SET_ACTIVE_SLOT'; slotId: string | null }
  | {
      type: 'HYDRATE_ASSETS';
      updater: (
        prev: CardState,
        ctx?: { isActive: boolean; isBootDraft: boolean }
      ) => CardState;
    }
  | {
      type: 'LOAD_SAMPLE';
      card: CardState;
      sampleId: string | null;
      slotId?: string | null;
      label?: string;
    }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'RESET_WORKSPACE' };

const COALESCE_LABELS: Record<string, string> = {
  format: 'Card Format',
  preset: 'Card Preset',
  layers: 'Layer Order/Visibility',
  'reset-layers': 'Reset Layers',
  'reset-style': 'Reset Style',
  'reset-layout': 'Reset Layout',
  'reset-positions': 'Reset Positions',
  'card:customSize': 'Custom Card Size',
  'layout:size': 'Resize Element',
  'layout:size:artBox': 'Resize Art Box',
  'layout:size:title': 'Resize Title',
  'layout:size:body': 'Resize Body Box',
  'layout:size:statLeft': 'Resize Stat Left',
  'layout:size:statRight': 'Resize Stat Right',
  'load-json': 'Load JSON',
  'upload-artwork': 'Upload Artwork',
  'upload-frame': 'Upload Custom Frame',
  'upload-overlays': 'Composite Images',
  'content:title': 'Title',
  'content:subtitle': 'Subtitle',
  'content:cost': 'Cost',
  'content:rarity': 'Rarity',
  'content:description': 'Description',
  'content:statLeftLabel': 'Stat Left',
  'content:statLeftValue': 'Stat Left',
  'content:statRightLabel': 'Stat Right',
  'content:statRightValue': 'Stat Right',
  'content:footerText': 'Footer Text',
  'artwork:panX,panY': 'Pan Artwork',
  'artwork:panX': 'Pan Artwork X',
  'artwork:panY': 'Pan Artwork Y',
  'artwork:zoom': 'Artwork Zoom',
  'artwork:scale': 'Artwork Scale',
  'artwork:scaleX': 'Artwork Scale X',
  'artwork:scaleY': 'Artwork Scale Y',
  'artwork:opacity': 'Artwork Opacity',
  'artwork:fit': 'Artwork Fit',
  'artwork:backdrop': 'Artwork Backdrop',
  'artwork:flipX': 'Flip Artwork H',
  'artwork:flipY': 'Flip Artwork V',
  'artwork:rotation': 'Rotate Artwork',
  'artwork:mode,proceduralId': 'Procedural Artwork',
  'artwork:mode,customDataUrl,customFileName': 'Revert Artwork',
  'inline:customSize': 'Custom Card Size',
  'inline:customSize:w': 'Custom Card Width',
  'inline:customSize:h': 'Custom Card Height',
  'style:backgroundColor': 'Card Background',
  'style:panelColor': 'Panel Color',
  'style:accentColor': 'Accent Color',
  'style:frameColor': 'Frame Color',
  'style:textColor': 'Text Color',
  'style:statLeftColor': 'Stat Left Color',
  'style:statRightColor': 'Stat Right Color',
  'style:fontPairing': 'Font Pairing',
  'style:bodyAlign': 'Body Align',
  'style:borderWidth': 'Border Width',
  'style:artHeightPct': 'Art Box Height',
  'style:bodyFontScale': 'Text Scale',
  'style:showCostBadge': 'Cost Badge',
  'style:showRarityBadge': 'Rarity Badge',
  'style:showStatsFooter': 'Stat Pills',
  'style:foilMode': 'Foil Finish',
  'style:foilLayers': 'Foil Stack & Colors',
  'style:textEffect': 'Text Effect',
  'style:backgroundOpacity': 'Background Opacity',
  'style:panelOpacity': 'Panel Opacity',
  'style:accentOpacity': 'Accent Opacity',
  'style:frameOpacity': 'Frame Opacity',
  'style:textOpacity': 'Text Opacity',
  'style:statLeftOpacity': 'Stat Left Opacity',
  'style:statRightOpacity': 'Stat Right Opacity',
  'frame:opacity': 'Frame Opacity',
  'frame:size': 'Custom Frame Size',
  'frame:scaleX': 'Custom Frame Width',
  'frame:scaleY': 'Custom Frame Height',
  'layout:offset': 'Move Card Element',
  'layout:offset:artBox': 'Move Art Box',
  'layout:offset:title': 'Move Title',
  'layout:offset:subtitle': 'Move Subtitle',
  'layout:offset:cost': 'Move Cost Badge',
  'layout:offset:rarity': 'Move Rarity Badge',
  'layout:offset:body': 'Move Body Box',
  'layout:offset:statLeft': 'Move Stat Left',
  'layout:offset:statRight': 'Move Stat Right',
  'layout:offset:footer': 'Move Footer',
  'layout:size:subtitle': 'Resize Subtitle',
  'layout:size:cost': 'Resize Cost Badge',
  'layout:size:rarity': 'Resize Rarity Badge',
  'layout:size:footer': 'Resize Footer',
  'overlay:scale': 'Composite Scale',
  'overlay:transform': 'Adjust Composite Image',
  'inline:title': 'Inline Edit Title',
  'inline:subtitle': 'Inline Edit Subtitle',
  'inline:cost': 'Inline Edit Cost',
  'inline:body': 'Inline Edit Description',
  'inline:statLeft': 'Inline Edit Stat Left',
  'inline:statRight': 'Inline Edit Stat Right',
  'inline:footer': 'Inline Edit Footer',
  'inline:art:scale': 'Artwork Scale',
  'inline:art:rotation': 'Artwork Rotation',
  'inline:overlay:scale': 'Composite Scale',
  'inline:overlay:rotation': 'Composite Rotation',
  'inline:style:backgroundColor': 'Card Background',
  'inline:style:panelColor': 'Panel Color',
  'inline:style:accentColor': 'Accent Color',
  'inline:style:frameColor': 'Frame Color',
  'inline:style:textColor': 'Text Color',
  'inline:style:statLeftColor': 'Stat Left Color',
  'inline:style:statRightColor': 'Stat Right Color',
  'inline:style:borderWidth': 'Border Width',
  'inline:style:artHeightPct': 'Art Box Height',
  'inline:style:bodyFontScale': 'Text Scale',
};

export function describeActionLabel(coalesceKey: string | null, explicit?: string): string {
  if (explicit) return explicit;
  if (coalesceKey) {
    if (Object.prototype.hasOwnProperty.call(COALESCE_LABELS, coalesceKey)) {
      return COALESCE_LABELS[coalesceKey];
    }
    if (coalesceKey.startsWith('content:description:')) return 'Description';
    if (coalesceKey.startsWith('overlay:move:')) return 'Move Composite Image';
    if (
      coalesceKey.startsWith('overlay:scale:') ||
      coalesceKey.startsWith('overlay:scaleX:') ||
      coalesceKey.startsWith('overlay:scaleY:')
    ) {
      return 'Scale Composite Image';
    }
    if (coalesceKey.startsWith('overlay:rotate:')) return 'Rotate Composite Image';
    if (coalesceKey.startsWith('overlay:opacity:')) return 'Composite Opacity';
    if (coalesceKey.startsWith('style:foil:')) return 'Foil Stack & Colors';
    if (coalesceKey.startsWith('style:textEffect:')) return 'Text Effect';
    if (coalesceKey.startsWith('style:element:')) return 'Element Style';
    if (coalesceKey.startsWith('frame:scale')) return 'Custom Frame Scale';
    if (coalesceKey.startsWith('inline:style:foil:')) return 'Foil Stack & Colors';
    if (coalesceKey.startsWith('inline:style:textEffect:')) return 'Text Effect';
    if (coalesceKey.startsWith('inline:style:')) {
      const styleKey = coalesceKey.slice('inline:'.length);
      if (Object.prototype.hasOwnProperty.call(COALESCE_LABELS, styleKey)) {
        return COALESCE_LABELS[styleKey];
      }
      return 'Card Style';
    }
    if (coalesceKey.startsWith('inline:artwork:') || coalesceKey.startsWith('inline:art:')) {
      return 'Artwork Transform';
    }
    if (coalesceKey.startsWith('inline:overlay:') || coalesceKey.startsWith('inline:overlay-')) {
      return 'Composite Transform';
    }
  }
  return 'Card Edit';
}

function collectCardLargePayloads(card: CardState): string[] {
  const urls: string[] = [];
  if (card.artwork.customDataUrl) urls.push(card.artwork.customDataUrl);
  if (card.customFrame?.dataUrl) urls.push(card.customFrame.dataUrl);
  for (const ov of card.overlays ?? []) {
    if (ov.dataUrl) urls.push(ov.dataUrl);
  }
  for (const ic of card.customIcons ?? []) {
    if (ic.dataUrl) urls.push(ic.dataUrl);
  }
  for (const cf of card.customFonts ?? []) {
    if (cf.dataUrl) urls.push(cf.dataUrl);
  }
  return urls;
}

/**
 * Bounds memory used by multi-MB base64 payloads (`artwork`, `customFrame`, `imageOverlays`,
 * `customIcons`) in undo/redo stacks: keeps the active card's payloads plus at most 2 recent
 * distinct artwork URLs (or 1 if >4 MB payloads exist), while stripping stale non-active heavy
 * frame/overlay/icon binaries past the retention budget.
 */
export function pruneHistoryImageMemory(
  entries: HistoryEntry[],
  active: CardState | string | null
): HistoryEntry[] {
  const activeCard = typeof active === 'object' && active !== null ? active : null;
  const activeArtUrl = activeCard
    ? activeCard.artwork.customDataUrl
    : (active as string | null);

  const retainedArt = new Set<string>();
  const retainedHeavy = new Set<string>();
  if (activeArtUrl) {
    retainedArt.add(activeArtUrl);
    retainedHeavy.add(activeArtUrl);
  }
  if (activeCard) {
    for (const url of collectCardLargePayloads(activeCard)) {
      retainedHeavy.add(url);
    }
  }

  let hasLargeArt = Boolean(activeArtUrl && activeArtUrl.length > LARGE_IMAGE_CHAR_THRESHOLD);
  if (!hasLargeArt) {
    for (const entry of entries) {
      const artUrl = entry.card.artwork.customDataUrl;
      if (artUrl && artUrl.length > LARGE_IMAGE_CHAR_THRESHOLD) {
        hasLargeArt = true;
        break;
      }
    }
  }
  const maxHistoryDistinctArt = hasLargeArt ? 1 : 2;
  const maxTotalDistinctArt = maxHistoryDistinctArt + (activeArtUrl ? 1 : 0);

  let heavyBytes = 0;
  const MAX_HISTORY_EXTRA_HEAVY_CHARS = 24_000_000;
  const MOST_RECENT_RESCUE_BUDGET_CHARS = 36_000_000;
  const OLDER_RESERVE_FLOOR_CHARS = 2_000_000;

  const tryRetainHeavy = (url: string, entryBudget: number): boolean => {
    if (retainedHeavy.has(url)) return true;
    if (heavyBytes + url.length > entryBudget) return false;
    retainedHeavy.add(url);
    heavyBytes += url.length;
    return true;
  };

  const out: HistoryEntry[] = new Array(entries.length);
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    const isMostRecent = i === entries.length - 1;
    const entryBudget = isMostRecent
      ? MOST_RECENT_RESCUE_BUDGET_CHARS
      : MAX_HISTORY_EXTRA_HEAVY_CHARS;
    let nextCard = entry.card;
    let pruned = Boolean(entry.artPruned);
    let iconsPruned = Boolean(entry.iconsPruned);

    const artUrl = entry.card.artwork.customDataUrl;
    if (artUrl && !retainedArt.has(artUrl)) {
      if (retainedArt.size < maxTotalDistinctArt) {
        retainedArt.add(artUrl);
        retainedHeavy.add(artUrl);
      } else {
        const wasCustomMode = nextCard.artwork.mode === 'custom';
        nextCard = {
          ...nextCard,
          artwork: {
            ...nextCard.artwork,
            mode: 'procedural',
            customDataUrl: null,
            customFileName: null,
          },
        };
        if (wasCustomMode) {
          pruned = true;
        }
      }
    }

    const frameUrl = entry.card.customFrame?.dataUrl;
    if (frameUrl && !retainedHeavy.has(frameUrl)) {
      if (!tryRetainHeavy(frameUrl, entryBudget)) {
        const wasEnabled = Boolean(nextCard.customFrame?.enabled);
        nextCard = {
          ...nextCard,
          customFrame: {
            ...nextCard.customFrame,
            enabled: false,
            dataUrl: null,
            fileName: null,
          },
        };
        if (wasEnabled) {
          pruned = true;
        }
      }
    }

    if ((entry.card.overlays ?? []).length > 0) {
      const keptOverlays = entry.card.overlays.filter((ov) => {
        if (tryRetainHeavy(ov.dataUrl, entryBudget)) return true;
        pruned = true;
        return false;
      });
      if (keptOverlays.length !== entry.card.overlays.length) {
        nextCard = { ...nextCard, overlays: keptOverlays };
      }
    }

    if ((entry.card.customIcons ?? []).length > 0) {
      const keptIcons = entry.card.customIcons.filter((ic) => {
        if (tryRetainHeavy(ic.dataUrl, entryBudget)) return true;
        pruned = true;
        iconsPruned = true;
        return false;
      });
      if (keptIcons.length !== entry.card.customIcons.length) {
        nextCard = { ...nextCard, customIcons: keptIcons };
      }
    }

    if ((entry.card.customFonts ?? []).length > 0) {
      const keptFonts = (entry.card.customFonts ?? []).filter((cf) => {
        if (tryRetainHeavy(cf.dataUrl, entryBudget)) return true;
        pruned = true;
        return false;
      });
      if (keptFonts.length !== (entry.card.customFonts ?? []).length) {
        nextCard = { ...nextCard, customFonts: keptFonts };
      }
    }

    if (isMostRecent && heavyBytes > MAX_HISTORY_EXTRA_HEAVY_CHARS - OLDER_RESERVE_FLOOR_CHARS) {
      // Isolate most-recent rescue overrun once per entry so older small assets aren't collateral-pruned
      heavyBytes = MAX_HISTORY_EXTRA_HEAVY_CHARS - OLDER_RESERVE_FLOOR_CHARS;
    }

    out[i] =
      nextCard === entry.card
        ? entry
        : {
            ...entry,
            card: nextCard,
            artPruned: pruned,
            ...(iconsPruned ? { iconsPruned: true } : {}),
          };
  }
  return out;
}

export function workbenchReducer(state: WorkbenchState, action: WorkbenchAction): WorkbenchState {
  switch (action.type) {
    case 'HYDRATE_ASSETS': {
      const nextCard = action.updater(state.card, {
        isActive: true,
        isBootDraft: Boolean(state.isBootDraft),
      });
      let pastChanged = false;
      const nextPast = state.past.map((entry) => {
        const updated = action.updater(entry.card, {
          isActive: false,
          isBootDraft: Boolean(entry.isBootDraft),
        });
        if (updated === entry.card) return entry;
        pastChanged = true;
        return { ...entry, card: updated };
      });
      let futureChanged = false;
      const nextFuture = state.future.map((entry) => {
        const updated = action.updater(entry.card, {
          isActive: false,
          isBootDraft: Boolean(entry.isBootDraft),
        });
        if (updated === entry.card) return entry;
        futureChanged = true;
        return { ...entry, card: updated };
      });
      let preEditFutureChanged = false;
      const nextPreEditFuture = state.preEditFuture
        ? state.preEditFuture.map((entry) => {
            const updated = action.updater(entry.card, {
              isActive: false,
              isBootDraft: Boolean(entry.isBootDraft),
            });
            if (updated === entry.card) return entry;
            preEditFutureChanged = true;
            return { ...entry, card: updated };
          })
        : state.preEditFuture;
      if (nextCard === state.card && !pastChanged && !futureChanged && !preEditFutureChanged) {
        return state;
      }
      return {
        ...state,
        card: nextCard,
        past: pastChanged ? nextPast : state.past,
        future: futureChanged ? nextFuture : state.future,
        ...(preEditFutureChanged ? { preEditFuture: nextPreEditFuture } : {}),
      };
    }

    case 'COMMIT_INLINE_EDIT': {
      if (
        state.lastCoalesceKey === null &&
        state.lastCommitAt === 0 &&
        !state.preEditFuture &&
        !state.preEditMeta
      ) {
        return state;
      }
      const canZeroDiffPop =
        state.lastCoalesceKey !== null &&
        (state.lastCoalesceKey.startsWith('inline:') ||
          state.lastCoalesceKey === 'card:customSize' ||
          isContinuousCoalesceKey(state.lastCoalesceKey));
      if (canZeroDiffPop && state.past.length > 0) {
        const previous = state.past[state.past.length - 1];
        if (areCardStatesEqual(state.card, previous.card)) {
          const restoredMeta = state.preEditMeta;
          return {
            ...state,
            card: previous.card,
            activeSampleId: restoredMeta ? restoredMeta.activeSampleId : (previous.sampleId ?? null),
            hasModified: restoredMeta ? restoredMeta.hasModified : state.hasModified,
            restoredPrunedArt: restoredMeta ? restoredMeta.restoredPrunedArt : Boolean(previous.artPruned),
            isBootDraft: restoredMeta?.isBootDraft ?? previous.isBootDraft,
            activeSlotId: previous.slotId !== undefined ? previous.slotId : (state.activeSlotId ?? null),
            past: state.past.slice(0, -1),
            future: state.preEditFuture ?? state.future,
            preEditFuture: null,
            preEditMeta: null,
            lastCommitAt: 0,
            lastCoalesceKey: null,
          };
        }
      }
      return {
        ...state,
        preEditFuture: null,
        preEditMeta: null,
        lastCommitAt: 0,
        lastCoalesceKey: null,
      };
    }

    case 'SET_ACTIVE_SLOT': {
      if ((state.activeSlotId ?? null) === action.slotId) return state;
      return {
        ...state,
        activeSlotId: action.slotId,
      };
    }

    case 'UPDATE_CARD': {
      const nextCard = action.updater(state.card);
      if (nextCard === state.card) return state;

      const isInlineSession = action.coalesceKey?.startsWith('inline:') ?? false;
      const savesPreEditSession =
        isInlineSession ||
        action.coalesceKey === 'card:customSize' ||
        isContinuousCoalesceKey(action.coalesceKey);
      const windowMs = isContinuousCoalesceKey(action.coalesceKey)
        ? CONTINUOUS_COALESCE_WINDOW_MS
        : COALESCE_WINDOW_MS;

      const elapsed = action.now - state.lastCommitAt;
      const shouldCoalesce =
        action.coalesceKey !== null &&
        state.lastCoalesceKey === action.coalesceKey &&
        (isInlineSession || Boolean(action.noTimeout) || (elapsed >= 0 && elapsed < windowMs)) &&
        state.past.length > 0;

      const label = describeActionLabel(action.coalesceKey, action.label);
      const nextPast = shouldCoalesce
        ? state.past
        : pruneHistoryImageMemory(
            [
              ...state.past,
              {
                card: cloneCardState(state.card),
                label,
                ...(state.restoredPrunedArt ? { artPruned: true } : {}),
                sampleId: state.activeSampleId ?? null,
                slotId: state.activeSlotId ?? null,
                ...(state.isBootDraft ? { isBootDraft: true } : {}),
              },
            ].slice(-MAX_HISTORY),
            nextCard
          );
      const nextPreEditFuture = savesPreEditSession
        ? shouldCoalesce
          ? state.preEditFuture ?? null
          : state.future
        : null;
      const nextPreEditMeta = savesPreEditSession
        ? shouldCoalesce
          ? state.preEditMeta ?? null
          : {
              hasModified: state.hasModified,
              activeSampleId: state.activeSampleId,
              restoredPrunedArt: state.restoredPrunedArt,
              isBootDraft: state.isBootDraft,
            }
        : null;

      return {
        card: nextCard,
        activeSampleId: null,
        activeSlotId: state.activeSlotId ?? null,
        isBootDraft: state.isBootDraft,
        past: nextPast,
        future: [],
        preEditFuture: nextPreEditFuture,
        preEditMeta: nextPreEditMeta,
        lastCommitAt: action.now,
        lastCoalesceKey: action.coalesceKey,
        hasModified: true,
        restoredWithoutLargeArt: false,
        restoredPrunedArt: false,
        lastUndoRedoLabel: null,
        lastUndoRedoTick: state.lastUndoRedoTick,
      };
    }

    case 'CANCEL_INLINE_EDIT': {
      // Never revert after inline session was already committed or superseded
      if (state.lastCoalesceKey !== action.coalesceKey) {
        return state;
      }
      const entries = Object.entries(action.snapshot) as [
        keyof CardContentConfig,
        CardContentConfig[keyof CardContentConfig],
      ][];
      const differs = entries.some(([k, v]) => state.card.content[k] !== v);
      const restoredFuture = state.preEditFuture ?? state.future;
      const restoredMeta = state.preEditMeta;
      if (state.past.length > 0) {
        const previous = state.past[state.past.length - 1];
        const prevMatchesSnapshot = entries.every(([k, v]) => previous.card.content[k] === v);
        if (prevMatchesSnapshot) {
          return {
            ...state,
            card: previous.card,
            activeSampleId: restoredMeta ? restoredMeta.activeSampleId : state.activeSampleId,
            hasModified: restoredMeta ? restoredMeta.hasModified : state.hasModified,
            restoredPrunedArt: restoredMeta ? restoredMeta.restoredPrunedArt : Boolean(previous.artPruned),
            activeSlotId: previous.slotId !== undefined ? previous.slotId : (state.activeSlotId ?? null),
            past: state.past.slice(0, -1),
            future: restoredFuture,
            preEditFuture: null,
            preEditMeta: null,
            lastCommitAt: 0,
            lastCoalesceKey: null,
          };
        }
      }
      if (!differs) {
        return {
          ...state,
          activeSampleId: restoredMeta ? restoredMeta.activeSampleId : state.activeSampleId,
          hasModified: restoredMeta ? restoredMeta.hasModified : state.hasModified,
          restoredPrunedArt: restoredMeta ? restoredMeta.restoredPrunedArt : state.restoredPrunedArt,
          future: restoredFuture,
          preEditFuture: null,
          preEditMeta: null,
          lastCommitAt: 0,
          lastCoalesceKey: null,
        };
      }
      return {
        ...state,
        card: {
          ...state.card,
          content: { ...state.card.content, ...action.snapshot },
        },
        activeSampleId: restoredMeta ? restoredMeta.activeSampleId : state.activeSampleId,
        hasModified: restoredMeta ? restoredMeta.hasModified : state.hasModified,
        restoredPrunedArt: restoredMeta ? restoredMeta.restoredPrunedArt : state.restoredPrunedArt,
        future: restoredFuture,
        preEditFuture: null,
        preEditMeta: null,
        lastCommitAt: 0,
        lastCoalesceKey: null,
      };
    }

    case 'CANCEL_CUSTOM_SIZE': {
      if (
        state.lastCoalesceKey !== 'card:customSize' &&
        !state.lastCoalesceKey?.startsWith('inline:customSize')
      ) {
        return state;
      }
      const { format, customSize } = action.snapshot;
      const differs =
        state.card.format !== format ||
        state.card.customSize.widthMm !== customSize.widthMm ||
        state.card.customSize.heightMm !== customSize.heightMm ||
        state.card.customSize.lockAspect !== customSize.lockAspect;
      const restoredFuture = state.preEditFuture ?? state.future;
      const restoredMeta = state.preEditMeta;
      if (state.past.length > 0) {
        const previous = state.past[state.past.length - 1];
        const prevMatchesSnapshot =
          previous.card.format === format &&
          previous.card.customSize.widthMm === customSize.widthMm &&
          previous.card.customSize.heightMm === customSize.heightMm &&
          previous.card.customSize.lockAspect === customSize.lockAspect;
        if (prevMatchesSnapshot) {
          return {
            ...state,
            card: previous.card,
            activeSampleId: restoredMeta ? restoredMeta.activeSampleId : state.activeSampleId,
            hasModified: restoredMeta ? restoredMeta.hasModified : state.hasModified,
            restoredPrunedArt: restoredMeta ? restoredMeta.restoredPrunedArt : Boolean(previous.artPruned),
            activeSlotId: previous.slotId !== undefined ? previous.slotId : (state.activeSlotId ?? null),
            past: state.past.slice(0, -1),
            future: restoredFuture,
            preEditFuture: null,
            preEditMeta: null,
            lastCommitAt: 0,
            lastCoalesceKey: null,
          };
        }
      }
      if (!differs) {
        return {
          ...state,
          activeSampleId: restoredMeta ? restoredMeta.activeSampleId : state.activeSampleId,
          hasModified: restoredMeta ? restoredMeta.hasModified : state.hasModified,
          restoredPrunedArt: restoredMeta ? restoredMeta.restoredPrunedArt : state.restoredPrunedArt,
          future: restoredFuture,
          preEditFuture: null,
          preEditMeta: null,
          lastCommitAt: 0,
          lastCoalesceKey: null,
        };
      }
      return {
        ...state,
        card: {
          ...state.card,
          format,
          customSize: { ...customSize },
        },
        activeSampleId: restoredMeta ? restoredMeta.activeSampleId : state.activeSampleId,
        hasModified: restoredMeta ? restoredMeta.hasModified : state.hasModified,
        restoredPrunedArt: restoredMeta ? restoredMeta.restoredPrunedArt : state.restoredPrunedArt,
        future: restoredFuture,
        preEditFuture: null,
        preEditMeta: null,
        lastCommitAt: 0,
        lastCoalesceKey: null,
      };
    }

    case 'CANCEL_COALESCED_EDIT': {
      if (state.lastCoalesceKey !== action.coalesceKey) {
        return state;
      }
      const restoredFuture = state.preEditFuture ?? state.future;
      const restoredMeta = state.preEditMeta;
      if (state.past.length > 0) {
        const previous = state.past[state.past.length - 1];
        return {
          ...state,
          card: previous.card,
          activeSampleId: restoredMeta ? restoredMeta.activeSampleId : state.activeSampleId,
          hasModified: restoredMeta ? restoredMeta.hasModified : state.hasModified,
          restoredPrunedArt: restoredMeta ? restoredMeta.restoredPrunedArt : Boolean(previous.artPruned),
          activeSlotId: previous.slotId !== undefined ? previous.slotId : (state.activeSlotId ?? null),
          past: state.past.slice(0, -1),
          future: restoredFuture,
          preEditFuture: null,
          preEditMeta: null,
          lastCommitAt: 0,
          lastCoalesceKey: null,
        };
      }
      return {
        ...state,
        card: action.fallbackUpdater ? action.fallbackUpdater(state.card) : state.card,
        activeSampleId: restoredMeta ? restoredMeta.activeSampleId : state.activeSampleId,
        hasModified: restoredMeta ? restoredMeta.hasModified : state.hasModified,
        restoredPrunedArt: restoredMeta ? restoredMeta.restoredPrunedArt : state.restoredPrunedArt,
        future: restoredFuture,
        preEditFuture: null,
        preEditMeta: null,
        lastCommitAt: 0,
        lastCoalesceKey: null,
      };
    }

    case 'LOAD_SAMPLE': {
      const label = action.label ?? 'Load Sample';
      const nextPast = pruneHistoryImageMemory(
        [
          ...state.past,
          {
            card: cloneCardState(state.card),
            label,
            ...(state.restoredPrunedArt ? { artPruned: true } : {}),
            sampleId: state.activeSampleId ?? null,
            slotId: state.activeSlotId ?? null,
            ...(state.isBootDraft ? { isBootDraft: true } : {}),
          },
        ].slice(-MAX_HISTORY),
        action.card
      );
      return {
        card: action.card,
        activeSampleId: action.sampleId,
        activeSlotId: action.slotId !== undefined ? action.slotId : null,
        isBootDraft: false,
        past: nextPast,
        future: [],
        preEditFuture: null,
        preEditMeta: null,
        lastCommitAt: 0,
        lastCoalesceKey: null,
        hasModified: true,
        restoredWithoutLargeArt: false,
        restoredPrunedArt: false,
        lastUndoRedoLabel: null,
        lastUndoRedoTick: state.lastUndoRedoTick,
      };
    }

    case 'UNDO': {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      const baseUndoLabel = previous.label ? `Undid: ${previous.label}` : 'Undid last edit';
      const undoLabel = previous.artPruned ? `${baseUndoLabel} · old media pruned` : baseUndoLabel;
      const restoredCard = previous.iconsPruned
        ? {
            ...previous.card,
            customIcons: mergePreservedCustomIcons(
              previous.card.customIcons ?? [],
              state.card.customIcons ?? []
            ),
          }
        : previous.card;
      return {
        card: restoredCard,
        activeSampleId: previous.sampleId ?? null,
        activeSlotId: previous.slotId !== undefined ? previous.slotId : (state.activeSlotId ?? null),
        isBootDraft: Boolean(previous.isBootDraft),
        past: state.past.slice(0, -1),
        future: pruneHistoryImageMemory(
          [
            ...state.future,
            {
              card: cloneCardState(state.card),
              label: previous.label,
              artPruned: state.restoredPrunedArt,
              sampleId: state.activeSampleId ?? null,
              slotId: state.activeSlotId ?? null,
              ...(state.isBootDraft ? { isBootDraft: true } : {}),
            },
          ].slice(-MAX_HISTORY),
          restoredCard
        ),
        preEditFuture: null,
        preEditMeta: null,
        lastCommitAt: 0,
        lastCoalesceKey: null,
        hasModified: true,
        restoredWithoutLargeArt: false,
        restoredPrunedArt: Boolean(previous.artPruned),
        lastUndoRedoLabel: undoLabel,
        lastUndoRedoTick: state.lastUndoRedoTick + 1,
      };
    }

    case 'REDO': {
      if (state.future.length === 0) return state;
      const next = state.future[state.future.length - 1];
      const baseRedoLabel = next.label ? `Redid: ${next.label}` : 'Redid edit';
      const redoLabel = next.artPruned ? `${baseRedoLabel} · old media pruned` : baseRedoLabel;
      const restoredCard = next.iconsPruned
        ? {
            ...next.card,
            customIcons: mergePreservedCustomIcons(
              next.card.customIcons ?? [],
              state.card.customIcons ?? []
            ),
          }
        : next.card;
      return {
        card: restoredCard,
        activeSampleId: next.sampleId ?? null,
        activeSlotId: next.slotId !== undefined ? next.slotId : (state.activeSlotId ?? null),
        isBootDraft: Boolean(next.isBootDraft),
        past: pruneHistoryImageMemory(
          [
            ...state.past,
            {
              card: cloneCardState(state.card),
              label: next.label,
              artPruned: state.restoredPrunedArt,
              sampleId: state.activeSampleId ?? null,
              slotId: state.activeSlotId ?? null,
              ...(state.isBootDraft ? { isBootDraft: true } : {}),
            },
          ].slice(-MAX_HISTORY),
          restoredCard
        ),
        future: state.future.slice(0, -1),
        preEditFuture: null,
        preEditMeta: null,
        lastCommitAt: 0,
        lastCoalesceKey: null,
        hasModified: true,
        restoredWithoutLargeArt: false,
        restoredPrunedArt: Boolean(next.artPruned),
        lastUndoRedoLabel: redoLabel,
        lastUndoRedoTick: state.lastUndoRedoTick + 1,
      };
    }

    case 'RESET_WORKSPACE': {
      const resetCard = cloneCardState(SAMPLE_CARDS[0].card);
      resetCard.customIcons = (state.card.customIcons ?? []).map((ic) => ({ ...ic }));
      const nextPast = pruneHistoryImageMemory(
        [
          ...state.past,
          {
            card: cloneCardState(state.card),
            label: 'Reset Workspace',
            ...(state.restoredPrunedArt ? { artPruned: true } : {}),
            sampleId: state.activeSampleId ?? null,
            slotId: state.activeSlotId ?? null,
            ...(state.isBootDraft ? { isBootDraft: true } : {}),
          },
        ].slice(-MAX_HISTORY),
        resetCard
      );
      return {
        card: resetCard,
        activeSampleId: SAMPLE_CARDS[0].id,
        activeSlotId: null,
        isBootDraft: false,
        past: nextPast,
        future: [],
        preEditFuture: null,
        preEditMeta: null,
        lastCommitAt: 0,
        lastCoalesceKey: null,
        hasModified: false,
        restoredWithoutLargeArt: false,
        restoredPrunedArt: false,
        lastUndoRedoLabel: null,
        lastUndoRedoTick: state.lastUndoRedoTick,
      };
    }
  }
}
