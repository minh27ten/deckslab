import {
  CARD_FORMATS,
  resolveCardFormatSpec,
  sanitizeBleedPreset,
  sanitizeCustomSize,
} from './cardFormats';
import {
  hexLuminance,
  normalizeHexColor,
  pickWcagContrastInk,
  shiftHexColor,
} from './colorUtils';
import {
  createDefaultFoilLayers,
  DEFAULT_FOIL_LAYER_PRESETS,
  derivePrimaryFoilMode,
  FOIL_EFFECT_ORDER,
} from './foilStyles';
import { FONT_PAIRINGS } from './fontPairings';
import { isBuiltinElementFontId, sanitizeCustomFonts } from './fontUtils';
import { MAX_CUSTOM_ICONS, sanitizeCustomIconKey } from './iconLibrary';
import { normalizeOverlayZOrder, VALID_BLEND_MODES } from './overlayOrder';
import {
  CARD_PRESETS,
  COLOR_STYLE_TARGET_IDS,
  createCustomPresetFromCard,
  createDefaultCustomFrame,
  createDefaultLayers,
  createDefaultLayoutOverrides,
  DRAGGABLE_ELEMENT_IDS,
  FOIL_MODES,
  isReservedRarityName,
  RARITY_LIST,
  RESIZABLE_ELEMENT_IDS,
} from './presetCatalog';
import {
  clampFiniteNumber,
  clampString,
  CURRENT_SCHEMA_VERSION,
  hasOwn,
  isPrototypePollutionKey,
  MAX_CUSTOM_PRESETS,
  MAX_CUSTOM_RARITIES,
  MAX_DATA_URL_CHARS,
  MAX_IMAGE_OVERLAYS,
  sanitizeSingleLine,
  slugifyFilename,
} from './sanitizePrimitives';
import { inspectSvgSafety, normalizeSvgDataUrlIfNeeded } from './svgUtils';
import { clampMediaScale, normalizeRotationDeg } from './transformUtils';
import type {
  ArtworkBackdrop,
  BleedPresetId,
  CardFormatId,
  CardFormatSpec,
  CardLayoutOverrides,
  CardState,
  CardStyleConfig,
  ColorStyleTargetId,
  CustomCardSize,
  CustomFrameConfig,
  CustomIconDef,
  CustomPresetDef,
  CustomRarityDef,
  DraggableElementId,
  ElementOffset,
  ElementSizeDelta,
  FoilEffectType,
  FoilLayerConfig,
  FoilMode,
  FontPairingId,
  ImageBlendMode,
  ImageOverlayLayer,
  LayerConfig,
  LayerId,
  PresetId,
  Rarity,
  ResizableElementId,
  RgbaColorOverride,
  StandardCardFormatId,
  TextAlign,
  TextEffectConfig,
  VerticalAlign,
} from './types';

function sanitizeTextAlign(value: unknown, fallback: TextAlign): TextAlign {
  if (value === 'left' || value === 'center' || value === 'right') return value;
  return fallback;
}

function sanitizeVerticalAlign(value: unknown, fallback: VerticalAlign): VerticalAlign {
  if (value === 'top' || value === 'middle' || value === 'bottom') return value;
  return fallback;
}

export function sanitizeTextEffect(raw: unknown): TextEffectConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const e = raw as Record<string, unknown>;
  const out: TextEffectConfig = {};
  if (typeof e.strokeWidth === 'number' && Number.isFinite(e.strokeWidth)) {
    const sw = Math.round(clampFiniteNumber(e.strokeWidth, 0, 8, 0) * 10) / 10;
    if (sw > 0) out.strokeWidth = sw;
  }
  if (typeof e.strokeColor === 'string') {
    const norm = normalizeHexColor(e.strokeColor, '');
    if (norm) out.strokeColor = norm;
  }
  if (typeof e.shadowOpacity === 'number' && Number.isFinite(e.shadowOpacity)) {
    const so = Math.round(clampFiniteNumber(e.shadowOpacity, 0, 100, 0));
    if (so > 0) out.shadowOpacity = so;
  }
  if (typeof e.shadowColor === 'string') {
    const norm = normalizeHexColor(e.shadowColor, '');
    if (norm) out.shadowColor = norm;
  }
  if (typeof e.shadowBlur === 'number' && Number.isFinite(e.shadowBlur)) {
    out.shadowBlur = Math.round(clampFiniteNumber(e.shadowBlur, 0, 16, 4));
  }
  if (typeof e.shadowOffsetX === 'number' && Number.isFinite(e.shadowOffsetX)) {
    out.shadowOffsetX = Math.round(clampFiniteNumber(e.shadowOffsetX, -12, 12, 0));
  }
  if (typeof e.shadowOffsetY === 'number' && Number.isFinite(e.shadowOffsetY)) {
    out.shadowOffsetY = Math.round(clampFiniteNumber(e.shadowOffsetY, -12, 12, 2));
  }
  const hasActiveStroke = (out.strokeWidth ?? 0) > 0;
  const hasActiveShadow = (out.shadowOpacity ?? 0) > 0;
  const hasAnyColorOrOffset =
    out.strokeColor !== undefined ||
    out.shadowColor !== undefined ||
    out.shadowBlur !== undefined ||
    out.shadowOffsetX !== undefined ||
    out.shadowOffsetY !== undefined;
  return hasActiveStroke || hasActiveShadow || hasAnyColorOrOffset ? out : undefined;
}

export function sanitizeElementStyles(
  raw: unknown,
  validCustomFontIds?: ReadonlySet<string>
): Partial<Record<ColorStyleTargetId, RgbaColorOverride>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const src = raw as Record<string, unknown>;
  const out: Partial<Record<ColorStyleTargetId, RgbaColorOverride>> = {};
  for (const id of COLOR_STYLE_TARGET_IDS) {
    if (!hasOwn(src, id)) continue;
    const entry = src[id];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const e = entry as Record<string, unknown>;
    const next: RgbaColorOverride = {};
    if (typeof e.bgColor === 'string') {
      const norm = normalizeHexColor(e.bgColor, '');
      if (norm) next.bgColor = norm;
    }
    if (typeof e.bgOpacity === 'number' && Number.isFinite(e.bgOpacity)) {
      next.bgOpacity = Math.round(clampFiniteNumber(e.bgOpacity, 0, 100, 100));
    }
    if (typeof e.textColor === 'string') {
      const norm = normalizeHexColor(e.textColor, '');
      if (norm) next.textColor = norm;
    }
    if (typeof e.textOpacity === 'number' && Number.isFinite(e.textOpacity)) {
      next.textOpacity = Math.round(clampFiniteNumber(e.textOpacity, 0, 100, 100));
    }
    if (typeof e.borderColor === 'string') {
      const norm = normalizeHexColor(e.borderColor, '');
      if (norm) next.borderColor = norm;
    }
    if (typeof e.borderOpacity === 'number' && Number.isFinite(e.borderOpacity)) {
      next.borderOpacity = Math.round(clampFiniteNumber(e.borderOpacity, 0, 100, 100));
    }
    if (typeof e.fontId === 'string') {
      const trimmedFont = e.fontId.trim().slice(0, 48);
      if (
        trimmedFont &&
        !isPrototypePollutionKey(trimmedFont) &&
        (isBuiltinElementFontId(trimmedFont) ||
          !validCustomFontIds ||
          validCustomFontIds.has(trimmedFont))
      ) {
        next.fontId = trimmedFont;
      }
    }
    const sanitizedTextEffect = sanitizeTextEffect(e.textEffect);
    if (sanitizedTextEffect) {
      next.textEffect = sanitizedTextEffect;
    }
    if (Object.keys(next).length > 0) {
      out[id] = next;
    }
  }
  return out;
}

const DATA_URL_HEADER_PREFIX_RE =
  /^[ \t\r\n]*data:[ \t\r\n]*image\/(png|jpeg|jpg|webp|svg\+xml|avif|gif|bmp)(?=[ \t\r\n;,]|$)/i;
const DATA_URL_PARAM_NAME_CHAR_RE = /^[a-zA-Z0-9.+-]$/;

function isAsciiDataUrlWs(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n';
}

function parseImageDataUrlHeader(value: string): { valid: boolean; isSvg: boolean } {
  const commaIdx = value.indexOf(',');
  const headerSlice = commaIdx === -1 ? value.slice(0, 512) : value.slice(0, commaIdx);
  const prefixMatch = DATA_URL_HEADER_PREFIX_RE.exec(headerSlice);
  if (!prefixMatch) {
    return { valid: false, isSvg: /^\s*data:\s*image\/svg\+xml/i.test(headerSlice) };
  }
  const isSvg = prefixMatch[1].toLowerCase() === 'svg+xml';
  if (commaIdx === -1) {
    return { valid: false, isSvg };
  }

  let i = prefixMatch[0].length;
  const len = headerSlice.length;
  while (i < len) {
    while (i < len && isAsciiDataUrlWs(headerSlice[i])) i++;
    if (i >= len) break;
    if (headerSlice[i] !== ';') {
      return { valid: false, isSvg };
    }
    i++;
    while (i < len && isAsciiDataUrlWs(headerSlice[i])) i++;
    if (i >= len) break;
    if (headerSlice[i] === ';') continue;

    const nameStart = i;
    while (i < len && DATA_URL_PARAM_NAME_CHAR_RE.test(headerSlice[i])) i++;
    if (i === nameStart) {
      return { valid: false, isSvg };
    }
    while (i < len && isAsciiDataUrlWs(headerSlice[i])) i++;
    if (i < len && headerSlice[i] === '=') {
      i++;
      while (i < len && isAsciiDataUrlWs(headerSlice[i])) i++;
      if (i >= len) return { valid: false, isSvg };
      const q = headerSlice[i];
      if (q === '"' || q === "'") {
        i++;
        const closeQuote = headerSlice.indexOf(q, i);
        if (closeQuote === -1) {
          return { valid: false, isSvg };
        }
        i = closeQuote + 1;
      } else {
        const valStart = i;
        while (i < len && headerSlice[i] !== ';' && headerSlice[i] !== '"' && headerSlice[i] !== "'") {
          const ch = headerSlice[i];
          if (/\s/.test(ch) && !isAsciiDataUrlWs(ch)) {
            return { valid: false, isSvg };
          }
          i++;
        }
        if (i === valStart) {
          return { valid: false, isSvg };
        }
      }
      while (i < len && isAsciiDataUrlWs(headerSlice[i])) i++;
    }
    if (i < len && headerSlice[i] !== ';') {
      return { valid: false, isSvg };
    }
  }
  return { valid: true, isSvg };
}

export function isSafeImageDataUrl(
  value: unknown,
  unsafeStats?: { strippedSvgCount: number }
): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_DATA_URL_CHARS) {
    return false;
  }
  const { valid, isSvg } = parseImageDataUrlHeader(value);
  if (!valid) {
    if (unsafeStats && isSvg) {
      const safety = inspectSvgSafety(value);
      if (safety.hasExternalRefs || safety.hasForeignObject) {
        unsafeStats.strippedSvgCount++;
      }
    }
    return false;
  }
  if (isSvg) {
    const safety = inspectSvgSafety(value);
    if (safety.hasExternalRefs || safety.hasForeignObject) {
      if (unsafeStats) unsafeStats.strippedSvgCount++;
      return false;
    }
  }
  return true;
}

function sanitizeCustomRarities(raw: unknown): CustomRarityDef[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomRarityDef[] = [];
  const seenIds = new Set<string>();
  const scanLimit = Math.min(raw.length, 128);
  for (let i = 0; i < scanLimit; i++) {
    const item = raw[i];
    if (out.length >= MAX_CUSTOM_RARITIES) break;
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const r = item as Record<string, unknown>;
    const label = sanitizeSingleLine(r.label, 24, '').trim();
    if (!label || isReservedRarityName(label)) continue;
    const rawId = sanitizeSingleLine(r.id, 40, '').trim();
    const safeRawId =
      rawId && !isPrototypePollutionKey(rawId) && !isReservedRarityName(rawId) ? rawId : '';
    const fallbackRarityId = `custom-${slugifyFilename(label)}`;
    const id =
      safeRawId ||
      (!isPrototypePollutionKey(fallbackRarityId) ? fallbackRarityId : `custom-rarity-${i + 1}`);
    if (isPrototypePollutionKey(id) || isReservedRarityName(id) || seenIds.has(id.toLowerCase())) {
      continue;
    }
    seenIds.add(id.toLowerCase());
    const badge = normalizeHexColor(r.badge, '#FF2E93');
    const lum = hexLuminance(badge) ?? 120;
    out.push({
      id,
      label,
      badge,
      border: normalizeHexColor(r.border, shiftHexColor(badge, lum > 190 ? -36 : 32)),
      text: normalizeHexColor(r.text, pickWcagContrastInk(badge, '#111111', '#FFFFFF')),
      glow: normalizeHexColor(r.glow, shiftHexColor(badge, 72)),
    });
  }
  return out;
}

export function sanitizeCustomIcons(
  raw: unknown,
  unsafeStats?: { strippedSvgCount: number }
): CustomIconDef[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomIconDef[] = [];
  const seen = new Set<string>();
  const scanLimit = Math.min(raw.length, 128);
  for (let i = 0; i < scanLimit; i++) {
    if (out.length >= MAX_CUSTOM_ICONS) break;
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const ic = item as Record<string, unknown>;
    if (!isSafeImageDataUrl(ic.dataUrl, unsafeStats)) continue;
    const normalizedIconUrl = normalizeSvgDataUrlIfNeeded(ic.dataUrl, 128);
    if (normalizedIconUrl.length > MAX_DATA_URL_CHARS) continue;
    const rawKey =
      typeof ic.key === 'string' && ic.key.trim()
        ? ic.key
        : typeof ic.label === 'string'
          ? ic.label
          : '';
    const key = sanitizeCustomIconKey(rawKey, seen);
    seen.add(key);
    out.push({
      key,
      label: sanitizeSingleLine(ic.label, 32, '').trim() || key,
      dataUrl: normalizedIconUrl,
    });
  }
  return out;
}

function sanitizeFoilLayers(raw: unknown, fallbackMode: FoilMode): FoilLayerConfig[] {
  if (!Array.isArray(raw)) {
    return createDefaultFoilLayers(fallbackMode);
  }
  if (raw.length === 0) {
    return [];
  }
  const out: FoilLayerConfig[] = [];
  const seenTypes = new Set<FoilEffectType>();
  const seenIds = new Set<string>();
  const scanLimit = Math.min(raw.length, 64);
  for (let i = 0; i < scanLimit; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const f = item as Record<string, unknown>;
    if (typeof f.type !== 'string' || !FOIL_EFFECT_ORDER.includes(f.type as FoilEffectType)) {
      continue;
    }
    const type = f.type as FoilEffectType;
    if (seenTypes.has(type)) continue;
    seenTypes.add(type);
    const defaults = DEFAULT_FOIL_LAYER_PRESETS[type];
    const baseId = sanitizeSingleLine(f.id, 48, `foil-${type}`).trim() || `foil-${type}`;
    let id = baseId;
    let idIdx = 2;
    while (seenIds.has(id)) {
      id = `${baseId.slice(0, 40)}-${idIdx++}`;
    }
    seenIds.add(id);
    out.push({
      id,
      type,
      enabled: typeof f.enabled === 'boolean' ? f.enabled : true,
      colorPrimary: normalizeHexColor(f.colorPrimary, defaults.colorPrimary),
      colorSecondary: normalizeHexColor(f.colorSecondary, defaults.colorSecondary),
      opacity: Math.round(clampFiniteNumber(f.opacity, 10, 100, defaults.opacity)),
    });
  }
  return out.length > 0 ? out : createDefaultFoilLayers(fallbackMode);
}

function sanitizeLayoutOverrides(raw: unknown, spec?: CardFormatSpec): CardLayoutOverrides {
  const defaults = createDefaultLayoutOverrides();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }
  const maxX = Math.max(600, Math.round((spec?.trimWidthPx ?? 750) * 0.75));
  const maxY = Math.max(800, Math.round((spec?.trimHeightPx ?? 1050) * 0.75));
  const maxDim = Math.max(spec?.trimWidthPx ?? 750, spec?.trimHeightPx ?? 1050);
  const maxSizeDelta = Math.max(480, Math.round(maxDim * 0.6));
  const minSizeDelta = -Math.max(480, Math.round(maxDim * 0.96));

  const l = raw as Record<string, unknown>;
  const offsets: Partial<Record<DraggableElementId, ElementOffset>> = {};
  if (l.offsets && typeof l.offsets === 'object' && !Array.isArray(l.offsets)) {
    const rawOffsets = l.offsets as Record<string, unknown>;
    for (const id of DRAGGABLE_ELEMENT_IDS) {
      const entry = rawOffsets[id];
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const eo = entry as Record<string, unknown>;
        const x = Math.round(clampFiniteNumber(eo.x, -maxX, maxX, 0));
        const y = Math.round(clampFiniteNumber(eo.y, -maxY, maxY, 0));
        if (x !== 0 || y !== 0) {
          offsets[id] = { x, y };
        }
      }
    }
  }

  const sizeDeltas: Partial<Record<ResizableElementId, ElementSizeDelta>> = {};
  if (l.sizeDeltas && typeof l.sizeDeltas === 'object' && !Array.isArray(l.sizeDeltas)) {
    const rawSizes = l.sizeDeltas as Record<string, unknown>;
    for (const id of RESIZABLE_ELEMENT_IDS) {
      const entry = rawSizes[id];
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const es = entry as Record<string, unknown>;
        const dw = Math.round(clampFiniteNumber(es.dw, minSizeDelta, maxSizeDelta, 0));
        const dh = Math.round(clampFiniteNumber(es.dh, minSizeDelta, maxSizeDelta, 0));
        if (dw !== 0 || dh !== 0) {
          sizeDeltas[id] = { dw, dh };
        }
      }
    }
  }

  return {
    offsets,
    sizeDeltas,
    titleAlign: sanitizeTextAlign(l.titleAlign, defaults.titleAlign),
    subtitleAlign: sanitizeTextAlign(l.subtitleAlign, defaults.subtitleAlign),
    footerAlign: sanitizeTextAlign(l.footerAlign, defaults.footerAlign),
    statLeftAlign: sanitizeTextAlign(l.statLeftAlign, defaults.statLeftAlign),
    statRightAlign: sanitizeTextAlign(l.statRightAlign, defaults.statRightAlign),
    bodyVerticalAlign: sanitizeVerticalAlign(l.bodyVerticalAlign, defaults.bodyVerticalAlign),
  };
}

function sanitizeCustomFrame(
  raw: unknown,
  unsafeStats?: { strippedSvgCount: number }
): CustomFrameConfig {
  const defaults = createDefaultCustomFrame();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }
  const f = raw as Record<string, unknown>;
  const hasSafeData = isSafeImageDataUrl(
    f.dataUrl,
    Boolean(f.enabled) ? unsafeStats : undefined
  );
  const rawNormalizedFrameUrl = hasSafeData ? normalizeSvgDataUrlIfNeeded(f.dataUrl as string) : null;
  const dataUrl =
    rawNormalizedFrameUrl && rawNormalizedFrameUrl.length <= MAX_DATA_URL_CHARS
      ? rawNormalizedFrameUrl
      : null;
  const fit =
    f.fit === 'cover' || f.fit === 'contain' || f.fit === 'stretch' ? f.fit : defaults.fit;
  return {
    enabled: Boolean(f.enabled) && Boolean(dataUrl),
    dataUrl,
    fileName: dataUrl ? sanitizeSingleLine(f.fileName, 160, 'custom-frame') : null,
    fit,
    opacity: Math.round(clampFiniteNumber(f.opacity, 0, 100, defaults.opacity)),
    hidePresetFrame: Boolean(f.hidePresetFrame),
    scaleToBleed: Boolean(f.scaleToBleed),
    widthPct: Math.round(clampFiniteNumber(f.widthPct, 50, 150, 100)),
    heightPct: Math.round(clampFiniteNumber(f.heightPct, 50, 150, 100)),
  };
}

function sanitizeCardStyleFields(
  s: Record<string, unknown>,
  defaultStyle: CardStyleConfig,
  fontPairing: FontPairingId,
  foilMode: FoilMode,
  foilLayers: FoilLayerConfig[],
  showCostBadge: boolean,
  customFontId?: string,
  elementStyles?: Partial<Record<ColorStyleTargetId, RgbaColorOverride>>
): CardStyleConfig {
  const textEffect = sanitizeTextEffect(s.textEffect);
  return {
    backgroundColor: normalizeHexColor(s.backgroundColor, defaultStyle.backgroundColor),
    ...(typeof s.backgroundOpacity === 'number' && Number.isFinite(s.backgroundOpacity)
      ? { backgroundOpacity: Math.round(clampFiniteNumber(s.backgroundOpacity, 0, 100, 100)) }
      : {}),
    panelColor: normalizeHexColor(s.panelColor, defaultStyle.panelColor),
    ...(typeof s.panelOpacity === 'number' && Number.isFinite(s.panelOpacity)
      ? { panelOpacity: Math.round(clampFiniteNumber(s.panelOpacity, 0, 100, 100)) }
      : {}),
    accentColor: normalizeHexColor(s.accentColor, defaultStyle.accentColor),
    ...(typeof s.accentOpacity === 'number' && Number.isFinite(s.accentOpacity)
      ? { accentOpacity: Math.round(clampFiniteNumber(s.accentOpacity, 0, 100, 100)) }
      : {}),
    frameColor: normalizeHexColor(s.frameColor, defaultStyle.frameColor),
    ...(typeof s.frameOpacity === 'number' && Number.isFinite(s.frameOpacity)
      ? { frameOpacity: Math.round(clampFiniteNumber(s.frameOpacity, 0, 100, 100)) }
      : {}),
    textColor: normalizeHexColor(s.textColor, defaultStyle.textColor),
    ...(typeof s.textOpacity === 'number' && Number.isFinite(s.textOpacity)
      ? { textOpacity: Math.round(clampFiniteNumber(s.textOpacity, 0, 100, 100)) }
      : {}),
    statLeftColor: normalizeHexColor(s.statLeftColor, defaultStyle.statLeftColor),
    ...(typeof s.statLeftOpacity === 'number' && Number.isFinite(s.statLeftOpacity)
      ? { statLeftOpacity: Math.round(clampFiniteNumber(s.statLeftOpacity, 0, 100, 100)) }
      : {}),
    statRightColor: normalizeHexColor(s.statRightColor, defaultStyle.statRightColor),
    ...(typeof s.statRightOpacity === 'number' && Number.isFinite(s.statRightOpacity)
      ? { statRightOpacity: Math.round(clampFiniteNumber(s.statRightOpacity, 0, 100, 100)) }
      : {}),
    ...(elementStyles && Object.keys(elementStyles).length > 0 ? { elementStyles } : {}),
    fontPairing,
    ...(customFontId ? { customFontId } : {}),
    ...(textEffect ? { textEffect } : {}),
    borderWidth: Math.round(clampFiniteNumber(s.borderWidth, 2, 16, defaultStyle.borderWidth)),
    artHeightPct: Math.round(clampFiniteNumber(s.artHeightPct, 20, 60, defaultStyle.artHeightPct)),
    bodyFontScale: Math.round(clampFiniteNumber(s.bodyFontScale, 70, 130, defaultStyle.bodyFontScale)),
    bodyAlign: sanitizeTextAlign(s.bodyAlign, defaultStyle.bodyAlign),
    showCostBadge,
    showStatsFooter:
      typeof s.showStatsFooter === 'boolean' ? s.showStatsFooter : defaultStyle.showStatsFooter,
    showRarityBadge:
      typeof s.showRarityBadge === 'boolean' ? s.showRarityBadge : defaultStyle.showRarityBadge,
    foilMode,
    foilLayers,
  };
}

export function sanitizeOverlays(
  raw: unknown,
  layers: readonly LayerConfig[] = createDefaultLayers(),
  unsafeStats?: { strippedSvgCount: number }
): ImageOverlayLayer[] {
  if (!Array.isArray(raw)) return [];
  const maxLayer = Math.max(1, layers.length);
  const out: ImageOverlayLayer[] = [];
  const seenIds = new Set<string>();
  const scanLimit = Math.min(raw.length, 64);
  for (let i = 0; i < scanLimit; i++) {
    const item = raw[i];
    if (out.length >= MAX_IMAGE_OVERLAYS) break;
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const ov = item as Record<string, unknown>;
    if (!isSafeImageDataUrl(ov.dataUrl, unsafeStats)) continue;
    const normalizedOverlayUrl = normalizeSvgDataUrlIfNeeded(ov.dataUrl);
    if (normalizedOverlayUrl.length > MAX_DATA_URL_CHARS) continue;
    let id =
      sanitizeSingleLine(ov.id, 48, `overlay-${out.length + 1}`).trim() ||
      `overlay-${out.length + 1}`;
    if (isPrototypePollutionKey(id) || id in Object.prototype || seenIds.has(id)) {
      let suffix = out.length + 1;
      while (seenIds.has(`overlay-${suffix}`)) suffix++;
      id = `overlay-${suffix}`;
    }
    seenIds.add(id);
    const blendMode =
      typeof ov.blendMode === 'string' && VALID_BLEND_MODES.includes(ov.blendMode as ImageBlendMode)
        ? (ov.blendMode as ImageBlendMode)
        : 'source-over';

    let baseLayer = maxLayer;
    let anchorLayerId: LayerId | undefined;
    if (typeof ov.anchorLayerId === 'string') {
      const anchorIdx = layers.findIndex((l) => l.id === ov.anchorLayerId);
      if (anchorIdx !== -1) {
        baseLayer = anchorIdx + 1;
        anchorLayerId = layers[anchorIdx].id;
      }
    }
    if (!anchorLayerId && typeof ov.baseLayer === 'number' && Number.isFinite(ov.baseLayer)) {
      baseLayer = Math.min(maxLayer, Math.max(1, Math.round(ov.baseLayer)));
      anchorLayerId = layers[baseLayer - 1]?.id;
    } else if (!anchorLayerId && typeof ov.anchorLayer === 'string') {
      const legacyIdx = layers.findIndex((l) => l.id === ov.anchorLayer);
      if (legacyIdx !== -1) {
        baseLayer = legacyIdx + 1;
        anchorLayerId = layers[legacyIdx].id;
      }
    }
    if (!anchorLayerId) {
      anchorLayerId = layers[baseLayer - 1]?.id;
    }

    const localZIndex =
      typeof ov.localZIndex === 'number' && Number.isFinite(ov.localZIndex)
        ? Math.round(ov.localZIndex)
        : out.length;

    const scale = clampMediaScale(ov.scale, 100);
    const scaleX =
      typeof ov.scaleX === 'number' && Number.isFinite(ov.scaleX)
        ? clampMediaScale(ov.scaleX, scale)
        : undefined;
    const scaleY =
      typeof ov.scaleY === 'number' && Number.isFinite(ov.scaleY)
        ? clampMediaScale(ov.scaleY, scale)
        : undefined;

    out.push({
      id,
      name:
        sanitizeSingleLine(ov.name, 120, `Layer ${out.length + 1}`).trim() ||
        `Layer ${out.length + 1}`,
      dataUrl: normalizedOverlayUrl,
      visible: typeof ov.visible === 'boolean' ? ov.visible : true,
      clipToArtBox: typeof ov.clipToArtBox === 'boolean' ? ov.clipToArtBox : false,
      baseLayer,
      ...(anchorLayerId ? { anchorLayerId } : {}),
      localZIndex,
      x: Math.round(clampFiniteNumber(ov.x, -200, 200, 0)),
      y: Math.round(clampFiniteNumber(ov.y, -200, 200, 0)),
      scale,
      ...(scaleX !== undefined ? { scaleX } : {}),
      ...(scaleY !== undefined ? { scaleY } : {}),
      rotation: normalizeRotationDeg(ov.rotation, { preserve360: true }),
      opacity: Math.round(clampFiniteNumber(ov.opacity, 0, 100, 100)),
      flipX: Boolean(ov.flipX),
      flipY: Boolean(ov.flipY),
      blendMode,
    });
  }
  return normalizeOverlayZOrder(out, maxLayer);
}

export function validateCustomPresetJson(
  raw: unknown,
  outReport?: { strippedUnsafeSvgCount: number }
): CustomPresetDef[] {
  const items = Array.isArray(raw) ? raw : [raw];
  const out: CustomPresetDef[] = [];
  const seen = new Set<string>();
  const scanLimit = Math.min(items.length, 256);

  for (let i = 0; i < scanLimit; i++) {
    const item = items[i];
    if (out.length >= MAX_CUSTOM_PRESETS) break;
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rawObj = item as Record<string, unknown>;
    const obj =
      rawObj.card &&
      typeof rawObj.card === 'object' &&
      !Array.isArray(rawObj.card) &&
      typeof rawObj.format !== 'string'
        ? (rawObj.card as Record<string, unknown>)
        : rawObj;

    // Allow importing a standard .deckslab.json card (root or wrapped `{ card }`) as a reusable preset
    if (typeof obj.format === 'string' && obj.content && typeof obj.preset === 'string') {
      const validated = validateCardJson(obj);
      if (validated.ok) {
        if (outReport && validated.strippedUnsafeSvgCount) {
          outReport.strippedUnsafeSvgCount += validated.strippedUnsafeSvgCount;
        }
        const created = createCustomPresetFromCard(
          validated.card.content.title || 'Imported Style',
          'IMPORTED',
          validated.card,
          Array.from(seen)
        );
        seen.add(created.id.toLowerCase());
        out.push(created);
      }
      continue;
    }

    const hasValidBasePreset =
      typeof obj.basePreset === 'string' && hasOwn(CARD_PRESETS, obj.basePreset);
    const hasStyleBlock = Boolean(
      obj.style && typeof obj.style === 'object' && !Array.isArray(obj.style) && Object.keys(obj.style).length > 0
    );
    if (!hasValidBasePreset && !hasStyleBlock) {
      continue;
    }

    const basePreset: PresetId = hasValidBasePreset ? (obj.basePreset as PresetId) : 'tcg';
    const name = sanitizeSingleLine(obj.name, 28, '').trim();
    if (!name) continue;
    const tag = (sanitizeSingleLine(obj.tag, 10, '').trim() || 'CUSTOM').toUpperCase();
    const rawPresetId = sanitizeSingleLine(obj.id, 48, '').trim();
    const idRaw = (
      rawPresetId && !isPrototypePollutionKey(rawPresetId)
        ? rawPresetId
        : `preset-${slugifyFilename(name)}`
    ).slice(0, 48);
    let id = idRaw;
    let idx = 2;
    while (seen.has(id.toLowerCase())) {
      const suffix = `-${idx++}`;
      id = `${idRaw.slice(0, Math.max(1, 48 - suffix.length))}${suffix}`;
    }
    seen.add(id.toLowerCase());

    const defaultStyle = CARD_PRESETS[basePreset].defaultStyle;
    const s = (
      obj.style && typeof obj.style === 'object' && !Array.isArray(obj.style) ? obj.style : {}
    ) as Record<string, unknown>;
    const fontPairing: FontPairingId =
      typeof s.fontPairing === 'string' && hasOwn(FONT_PAIRINGS, s.fontPairing)
        ? (s.fontPairing as FontPairingId)
        : defaultStyle.fontPairing;
    const rawFoilMode: FoilMode =
      typeof s.foilMode === 'string' && FOIL_MODES.includes(s.foilMode as FoilMode)
        ? (s.foilMode as FoilMode)
        : defaultStyle.foilMode;
    const foilLayers = sanitizeFoilLayers(s.foilLayers, rawFoilMode);
    const customFontId =
      typeof s.customFontId === 'string' &&
      s.customFontId.trim() &&
      !isPrototypePollutionKey(s.customFontId.trim())
        ? s.customFontId.trim().slice(0, 48)
        : undefined;
    const elemStyles = s.elementStyles ? sanitizeElementStyles(s.elementStyles) : undefined;
    const showCostBadge =
      typeof s.showCostBadge === 'boolean' ? s.showCostBadge : defaultStyle.showCostBadge;
    const style = sanitizeCardStyleFields(
      s,
      defaultStyle,
      fontPairing,
      derivePrimaryFoilMode(foilLayers),
      foilLayers,
      showCostBadge,
      customFontId,
      elemStyles
    );

    const presetFormat: CardFormatId | undefined =
      obj.format === 'custom'
        ? 'custom'
        : typeof obj.format === 'string' && hasOwn(CARD_FORMATS, obj.format)
          ? (obj.format as StandardCardFormatId)
          : undefined;
    const presetCustomSize: CustomCardSize | undefined =
      presetFormat === 'custom' ? sanitizeCustomSize(obj.customSize) : undefined;
    const presetBleed: BleedPresetId | undefined =
      obj.bleedPreset !== undefined ? sanitizeBleedPreset(obj.bleedPreset) : undefined;
    const presetSpec = resolveCardFormatSpec(
      presetFormat ?? 'poker',
      presetCustomSize,
      presetBleed ?? 'standard'
    );
    const frameUnsafeStats = outReport ? { strippedSvgCount: 0 } : undefined;
    const sanitizedFrame = obj.customFrame
      ? sanitizeCustomFrame(obj.customFrame, frameUnsafeStats)
      : undefined;
    if (outReport && frameUnsafeStats?.strippedSvgCount) {
      outReport.strippedUnsafeSvgCount += frameUnsafeStats.strippedSvgCount;
    }

    out.push({
      id,
      name,
      tag,
      basePreset,
      swatchColors: [style.backgroundColor, style.accentColor, style.frameColor],
      style,
      ...(obj.layout ? { layout: sanitizeLayoutOverrides(obj.layout, presetSpec) } : {}),
      ...(sanitizedFrame && sanitizedFrame.enabled && sanitizedFrame.dataUrl
        ? { customFrame: sanitizedFrame }
        : {}),
      ...(presetFormat === 'custom'
        ? { format: 'custom' as const, customSize: presetCustomSize! }
        : presetFormat
          ? { format: presetFormat }
          : {}),
      ...(presetBleed ? { bleedPreset: presetBleed } : {}),
    });
  }

  return out;
}

/**
 * Validates and hydrates a parsed JSON object into a safe CardState.
 */
export function validateCardJson(
  raw: unknown,
  options?: { preserveRevertedArt?: boolean; preserveDanglingCustomFontIds?: boolean }
):
  | { ok: true; card: CardState; newerSchemaVersion?: number; strippedUnsafeSvgCount?: number }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'JSON root must be an object.' };
  }
  const rootObj = raw as Record<string, unknown>;
  const obj =
    rootObj.card &&
    typeof rootObj.card === 'object' &&
    !Array.isArray(rootObj.card) &&
    typeof rootObj.format !== 'string'
      ? (rootObj.card as Record<string, unknown>)
      : rootObj;

  const format: CardFormatId | null =
    obj.format === 'custom'
      ? 'custom'
      : typeof obj.format === 'string' && hasOwn(CARD_FORMATS, obj.format)
        ? (obj.format as StandardCardFormatId)
        : null;
  if (!format) {
    return { ok: false, error: 'Invalid or missing card format.' };
  }

  const preset =
    typeof obj.preset === 'string' && hasOwn(CARD_PRESETS, obj.preset)
      ? (obj.preset as PresetId)
      : null;
  if (!preset) {
    return { ok: false, error: 'Invalid or missing preset ID.' };
  }

  if (!obj.content || typeof obj.content !== 'object' || Array.isArray(obj.content)) {
    return { ok: false, error: 'Missing card content block.' };
  }
  const c = obj.content as Record<string, unknown>;
  const unsafeStats = { strippedSvgCount: 0 };
  const customRarities = sanitizeCustomRarities(obj.customRarities);
  const customIcons = sanitizeCustomIcons(obj.customIcons, unsafeStats);
  const customFonts = sanitizeCustomFonts(obj.customFonts);

  let rarity: Rarity = 'Common';
  if (typeof c.rarity === 'string') {
    const trimmedRarity = c.rarity.trim();
    if (!trimmedRarity || trimmedRarity.toLowerCase() === 'none') {
      rarity = 'None';
    } else {
      const builtInMatch = RARITY_LIST.find(
        (r) => r.toLowerCase() === trimmedRarity.toLowerCase()
      );
      if (builtInMatch) {
        rarity = builtInMatch;
      } else {
        const customMatch = customRarities.find(
          (r) =>
            r.id.toLowerCase() === trimmedRarity.toLowerCase() ||
            r.label.toLowerCase() === trimmedRarity.toLowerCase()
        );
        if (customMatch) {
          rarity = customMatch.id;
        }
      }
    }
  }

  const defaultStyle = CARD_PRESETS[preset].defaultStyle;
  const s = (
    obj.style && typeof obj.style === 'object' && !Array.isArray(obj.style) ? obj.style : {}
  ) as Record<string, unknown>;
  const fontPairing: FontPairingId =
    typeof s.fontPairing === 'string' && hasOwn(FONT_PAIRINGS, s.fontPairing)
      ? (s.fontPairing as FontPairingId)
      : defaultStyle.fontPairing;

  const a = (
    obj.artwork && typeof obj.artwork === 'object' && !Array.isArray(obj.artwork)
      ? obj.artwork
      : {}
  ) as Record<string, unknown>;
  const shouldInspectArt = a.mode === 'custom' || Boolean(options?.preserveRevertedArt);
  const hasSafeCustomCandidate =
    shouldInspectArt && isSafeImageDataUrl(a.customDataUrl, unsafeStats);
  const rawNormalizedArtUrl = hasSafeCustomCandidate
    ? normalizeSvgDataUrlIfNeeded(a.customDataUrl as string)
    : null;
  const normalizedCustomDataUrl =
    rawNormalizedArtUrl && rawNormalizedArtUrl.length <= MAX_DATA_URL_CHARS
      ? rawNormalizedArtUrl
      : null;
  const hasSafeCustom = Boolean(normalizedCustomDataUrl);
  const artMode = a.mode === 'custom' && hasSafeCustom ? 'custom' : 'procedural';
  const validProc = ['solar-flare', 'ironclad-golem', 'void-breach', 'zine-obelisk'];
  const presetDefaultProc: Record<PresetId, CardState['artwork']['proceduralId']> = {
    tcg: 'solar-flare',
    pixel: 'ironclad-golem',
    zine: 'zine-obelisk',
    scifi: 'void-breach',
    noir: 'void-breach',
    minimal: 'solar-flare',
  };
  const proceduralId =
    typeof a.proceduralId === 'string' && validProc.includes(a.proceduralId)
      ? (a.proceduralId as CardState['artwork']['proceduralId'])
      : presetDefaultProc[preset];
  const validBackdrops: ArtworkBackdrop[] = ['dark', 'light', 'transparent'];
  const backdrop: ArtworkBackdrop =
    typeof a.backdrop === 'string' && validBackdrops.includes(a.backdrop as ArtworkBackdrop)
      ? (a.backdrop as ArtworkBackdrop)
      : preset === 'zine' || preset === 'minimal'
        ? 'light'
        : 'dark';
  const rotation = normalizeRotationDeg(a.rotation, { preserve360: true });

  const defaultLayers = createDefaultLayers();
  let layers: LayerConfig[] = defaultLayers;
  if (Array.isArray(obj.layers)) {
    const validIds = new Set<string>(defaultLayers.map((l) => l.id));
    const parsedLayers: LayerConfig[] = [];
    const seen = new Set<string>();
    const layerScanLimit = Math.min(obj.layers.length, 64);
    for (let i = 0; i < layerScanLimit; i++) {
      const entry = obj.layers[i];
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const e = entry as Record<string, unknown>;
        if (typeof e.id === 'string' && validIds.has(e.id) && !seen.has(e.id)) {
          seen.add(e.id);
          const fallback = defaultLayers.find((d) => d.id === e.id)!;
          parsedLayers.push({
            id: fallback.id,
            label: fallback.label,
            visible: typeof e.visible === 'boolean' ? e.visible : true,
          });
        }
      }
    }
    for (const def of defaultLayers) {
      if (!seen.has(def.id)) parsedLayers.push(def);
    }
    layers = parsedLayers;
  }

  const parsedShowCost =
    typeof s.showCostBadge === 'boolean' ? s.showCostBadge : defaultStyle.showCostBadge;
  const parsedCostLayer = layers.find((l) => l.id === 'cost')?.visible ?? true;
  const syncedCostVisible = parsedShowCost && parsedCostLayer;
  layers = layers.map((l) =>
    l.id === 'cost' ? { ...l, visible: syncedCostVisible } : l
  );

  const rawFoilMode: FoilMode =
    typeof s.foilMode === 'string' && FOIL_MODES.includes(s.foilMode as FoilMode)
      ? (s.foilMode as FoilMode)
      : defaultStyle.foilMode;
  const foilLayers = sanitizeFoilLayers(s.foilLayers, rawFoilMode);
  const foilMode = derivePrimaryFoilMode(foilLayers);

  const newerSchemaVersion =
    typeof obj.schemaVersion === 'number' &&
    Number.isFinite(obj.schemaVersion) &&
    obj.schemaVersion > CURRENT_SCHEMA_VERSION
      ? obj.schemaVersion
      : undefined;

  const customSize = sanitizeCustomSize(obj.customSize);
  const bleedPreset = sanitizeBleedPreset(obj.bleedPreset);
  const resolvedSpec = resolveCardFormatSpec(format, customSize, bleedPreset);
  const customFrame = sanitizeCustomFrame(obj.customFrame, unsafeStats);
  const overlays = sanitizeOverlays(
    obj.overlays ?? obj.imageOverlays ?? a.imageOverlays,
    layers,
    unsafeStats
  );
  const strippedUnsafeSvgCount = unsafeStats.strippedSvgCount;
  const validCustomFontIds = options?.preserveDanglingCustomFontIds
    ? undefined
    : new Set(customFonts.map((cf) => cf.id));
  const sanitizedElemStyles = s.elementStyles
    ? sanitizeElementStyles(s.elementStyles, validCustomFontIds)
    : undefined;
  const rawCustomFontId =
    typeof s.customFontId === 'string' ? s.customFontId.trim().slice(0, 48) : '';
  const validCustomFontId =
    rawCustomFontId &&
    !isPrototypePollutionKey(rawCustomFontId) &&
    (options?.preserveDanglingCustomFontIds || customFonts.some((cf) => cf.id === rawCustomFontId))
      ? rawCustomFontId
      : undefined;
  const style = sanitizeCardStyleFields(
    s,
    defaultStyle,
    fontPairing,
    foilMode,
    foilLayers,
    syncedCostVisible,
    validCustomFontId,
    sanitizedElemStyles
  );

  return {
    ok: true,
    ...(newerSchemaVersion !== undefined ? { newerSchemaVersion } : {}),
    ...(strippedUnsafeSvgCount > 0 ? { strippedUnsafeSvgCount } : {}),
    card: {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      format,
      customSize,
      ...(bleedPreset !== 'standard' ? { bleedPreset } : {}),
      preset,
      content: {
        title: sanitizeSingleLine(c.title, 120, 'UNTITLED CARD'),
        subtitle: sanitizeSingleLine(c.subtitle, 120, 'Card Type'),
        cost: sanitizeSingleLine(c.cost, 4, '1'),
        rarity,
        description: clampString(c.description, 4000, ''),
        statLeftLabel: sanitizeSingleLine(c.statLeftLabel, 6, 'ATK'),
        statLeftValue: sanitizeSingleLine(c.statLeftValue, 5, '0'),
        statRightLabel: sanitizeSingleLine(c.statRightLabel, 6, 'DEF'),
        statRightValue: sanitizeSingleLine(c.statRightValue, 5, '0'),
        footerText: sanitizeSingleLine(c.footerText, 80, 'DECKSLAB // 001'),
      },
      artwork: {
        mode: artMode,
        proceduralId,
        customDataUrl: normalizedCustomDataUrl,
        customFileName: hasSafeCustom
          ? sanitizeSingleLine(a.customFileName, 160, 'artwork')
          : null,
        fit: a.fit === 'contain' ? 'contain' : 'cover',
        backdrop,
        zoom: clampMediaScale(a.zoom, 100),
        ...(typeof a.scaleX === 'number' && Number.isFinite(a.scaleX)
          ? { scaleX: clampMediaScale(a.scaleX, clampMediaScale(a.zoom, 100)) }
          : {}),
        ...(typeof a.scaleY === 'number' && Number.isFinite(a.scaleY)
          ? { scaleY: clampMediaScale(a.scaleY, clampMediaScale(a.zoom, 100)) }
          : {}),
        ...(typeof a.opacity === 'number' && Number.isFinite(a.opacity)
          ? { opacity: Math.round(clampFiniteNumber(a.opacity, 0, 100, 100)) }
          : {}),
        panX: Math.round(clampFiniteNumber(a.panX, -200, 200, 0)),
        panY: Math.round(clampFiniteNumber(a.panY, -200, 200, 0)),
        flipX: Boolean(a.flipX),
        flipY: Boolean(a.flipY),
        rotation,
      },
      style,
      layers,
      layout: sanitizeLayoutOverrides(obj.layout, resolvedSpec),
      customFrame,
      overlays,
      customRarities,
      customIcons,
      ...(customFonts.length > 0 ? { customFonts } : {}),
    },
  };
}
