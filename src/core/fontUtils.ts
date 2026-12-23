import { FONT_PAIRINGS, type FontPairingSpec } from './fontPairings';
import { isPrototypePollutionKey, sanitizeSingleLine } from './sanitizePrimitives';
import type { CardState, ColorStyleTargetId, CustomFontDef, CustomFontFormat } from './types';

export const BUILTIN_ELEMENT_FONT_IDS = ['crimson-pro', 'space-mono', 'dm-sans'] as const;
export type BuiltinElementFontId = (typeof BUILTIN_ELEMENT_FONT_IDS)[number];

export const BUILTIN_ELEMENT_FONTS: Record<
  BuiltinElementFontId,
  { label: string; family: string }
> = {
  'crimson-pro': {
    label: 'Crimson Pro (Serif)',
    family: '"Crimson Pro", Georgia, "Times New Roman", serif',
  },
  'space-mono': {
    label: 'Space Mono (Mono)',
    family: '"Space Mono", "Cascadia Mono", Consolas, monospace',
  },
  'dm-sans': {
    label: 'DM Sans (Sans)',
    family: '"DM Sans", "Space Mono", "Segoe UI", Arial, sans-serif',
  },
};

export function isBuiltinElementFontId(id: string): id is BuiltinElementFontId {
  return (
    id === 'crimson-pro' || id === 'space-mono' || id === 'dm-sans'
  );
}

export const MAX_CUSTOM_FONTS = 8;
export const MAX_CUSTOM_FONT_BYTES = 4 * 1024 * 1024;
export const MAX_CUSTOM_FONT_DATA_URL_CHARS = 6_000_000;

const FONT_EXTENSION_RE = /\.(ttf|otf|woff|woff2)$/i;
const DISALLOWED_MIME_PREFIXES = ['text/', 'image/', 'video/', 'audio/'];
const DISALLOWED_EXACT_MIMES = new Set([
  'application/javascript',
  'application/ecmascript',
  'application/json',
  'application/xml',
  'application/xhtml+xml',
  'application/pdf',
  'application/zip',
]);

const FONT_MIME_SEGMENTS: Record<CustomFontFormat, readonly [string, string]> = {
  truetype: ['font', 'ttf'],
  opentype: ['font', 'otf'],
  woff: ['font', 'woff'],
  woff2: ['font', 'woff2'],
};

const FONT_DATA_URL_HEADER_RE =
  /^data:(?:font|application)\/(?:x-font-|font-)?(ttf|otf|woff|woff2|truetype|opentype|sfnt|octet-stream);base64,([A-Za-z0-9+/]+={0,2})$/;

const SAFE_FAMILY_RE = /^DeckSlabCustom_[A-Za-z0-9_]{1,49}$/;

interface RegisteredFontEntry {
  face: FontFace;
  dataUrl: string;
  familyName: string;
}

interface InFlightFontLoad {
  dataUrl: string;
  familyName: string;
  promise: Promise<{ ok: boolean; error?: string }>;
}

const registeredFontFaces = new Map<string, RegisteredFontEntry>();
const fontOpEpoch = new Map<string, number>();
const inFlightFontLoads = new Map<string, InFlightFontLoad>();
let syncFontGen = 0;

function buildFontMimeType(format: CustomFontFormat): string {
  const [kind, sub] = FONT_MIME_SEGMENTS[format];
  return `${kind}/${sub}`;
}

/**
 * Inspects binary font headers to validate `.ttf`, `.otf`, `.woff`, or `.woff2` payloads.
 */
export function detectFontBinaryFormat(bytes: Uint8Array): CustomFontFormat | null {
  if (bytes.length < 12) return null;
  const b0 = bytes[0];
  const b1 = bytes[1];
  const b2 = bytes[2];
  const b3 = bytes[3];

  // TrueType sfnt (0x00010000), Apple 'true' (0x74727565), or 'typ1' (0x74797031)
  if (
    (b0 === 0x00 && b1 === 0x01 && b2 === 0x00 && b3 === 0x00) ||
    (b0 === 0x74 && b1 === 0x72 && b2 === 0x75 && b3 === 0x65) ||
    (b0 === 0x74 && b1 === 0x79 && b2 === 0x70 && b3 === 0x31)
  ) {
    return 'truetype';
  }
  // OpenType CFF 'OTTO'
  if (b0 === 0x4f && b1 === 0x54 && b2 === 0x54 && b3 === 0x4f) {
    return 'opentype';
  }
  // WOFF 'wOFF'
  if (b0 === 0x77 && b1 === 0x4f && b2 === 0x46 && b3 === 0x46) {
    return 'woff';
  }
  // WOFF2 'wOF2'
  if (b0 === 0x77 && b1 === 0x4f && b2 === 0x46 && b3 === 0x32) {
    return 'woff2';
  }
  return null;
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array | null {
  try {
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(b64, 'base64'));
    }
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

export function decodeFontDataUrlToBytes(dataUrl: string): Uint8Array | null {
  const match = FONT_DATA_URL_HEADER_RE.exec(dataUrl);
  if (!match) return null;
  return base64ToUint8(match[2]);
}

export function isSafeFontDataUrl(raw: unknown): { valid: boolean; format?: CustomFontFormat } {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_CUSTOM_FONT_DATA_URL_CHARS) {
    return { valid: false };
  }
  const match = FONT_DATA_URL_HEADER_RE.exec(raw);
  if (!match) return { valid: false };
  const b64 = match[2];
  if (b64.length < 16 || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
    return { valid: false };
  }
  const headBytes = base64ToUint8(b64.slice(0, 24));
  if (!headBytes) return { valid: false };
  const detected = detectFontBinaryFormat(headBytes);
  if (!detected) return { valid: false };
  return { valid: true, format: detected };
}

function sanitizeFontDisplayName(raw: string): string {
  const stripped = raw
    .replace(FONT_EXTENSION_RE, '')
    .replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ')
    .trim();
  return (stripped || 'Custom Font').slice(0, 40);
}

export function buildSafeFontFamilyName(name: string, existingFamilies: ReadonlySet<string>): string {
  const existingLower = new Set<string>();
  for (const fam of existingFamilies) {
    existingLower.add(fam.toLowerCase());
  }
  const slug =
    name
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24) || 'Font';
  let idx = 1;
  let candidate = `DeckSlabCustom_${slug}`;
  while (existingLower.has(candidate.toLowerCase())) {
    candidate = `DeckSlabCustom_${slug}_${++idx}`;
  }
  return candidate.slice(0, 64);
}

export function isValidFontMimeForFile(mimeRaw: string): boolean {
  const mime = mimeRaw.trim().toLowerCase().split(';')[0];
  if (!mime) return true;
  if (DISALLOWED_EXACT_MIMES.has(mime)) return false;
  if (DISALLOWED_MIME_PREFIXES.some((p) => mime.startsWith(p))) return false;
  return (
    mime.startsWith('font/') ||
    mime === 'application/octet-stream' ||
    mime === 'application/font-woff' ||
    mime === 'application/font-woff2' ||
    mime === 'application/font-sfnt' ||
    mime === 'application/x-font-ttf' ||
    mime === 'application/x-font-truetype' ||
    mime === 'application/x-font-opentype' ||
    mime === 'application/x-font-woff' ||
    mime === 'application/vnd.ms-fontobject'
  );
}

export async function validateFontFileAndBuildDef(
  file: File,
  existingFonts: readonly CustomFontDef[]
): Promise<{ ok: true; font: CustomFontDef; buffer: ArrayBuffer } | { ok: false; error: string }> {
  if (!FONT_EXTENSION_RE.test(file.name)) {
    return { ok: false, error: 'Unsupported font file. Use .ttf, .otf, .woff, or .woff2.' };
  }
  if (!isValidFontMimeForFile(file.type || '')) {
    return { ok: false, error: `Invalid font MIME type (${file.type}).` };
  }
  if (file.size <= 0) {
    return { ok: false, error: 'Font file is empty (0 bytes).' };
  }
  if (file.size > MAX_CUSTOM_FONT_BYTES) {
    return { ok: false, error: 'Font file exceeds 4 MB limit.' };
  }
  if (existingFonts.length >= MAX_CUSTOM_FONTS) {
    return { ok: false, error: `Custom font limit (${MAX_CUSTOM_FONTS}) reached.` };
  }

  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    return { ok: false, error: `Could not read font file "${file.name}".` };
  }

  const bytes = new Uint8Array(buffer);
  const detected = detectFontBinaryFormat(bytes);
  if (!detected) {
    return {
      ok: false,
      error: `Corrupted or invalid font binary "${file.name}" (unrecognized TTF/OTF/WOFF header).`,
    };
  }

  const dataUrl = `data:${buildFontMimeType(detected)};base64,${uint8ToBase64(bytes)}`;
  if (dataUrl.length > MAX_CUSTOM_FONT_DATA_URL_CHARS) {
    return { ok: false, error: 'Encoded font exceeds 6 MB data limit.' };
  }

  const name = sanitizeFontDisplayName(file.name);
  const takenIds = new Set(existingFonts.map((f) => f.id.toLowerCase()));
  const takenFamilies = new Set(existingFonts.map((f) => f.familyName));
  const baseIdSlug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28) || 'font';
  let id = `cfont-${baseIdSlug}`;
  let idx = 2;
  while (takenIds.has(id.toLowerCase())) {
    id = `cfont-${baseIdSlug}-${idx++}`;
  }

  const familyName = buildSafeFontFamilyName(name, takenFamilies);
  return {
    ok: true,
    buffer,
    font: {
      id,
      name,
      familyName,
      dataUrl,
      format: detected,
    },
  };
}

export function sanitizeCustomFonts(raw: unknown): CustomFontDef[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomFontDef[] = [];
  const seenIds = new Set<string>();
  const seenFamiliesLower = new Set<string>();
  const limit = Math.min(raw.length, 32);
  for (let i = 0; i < limit; i++) {
    if (out.length >= MAX_CUSTOM_FONTS) break;
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const f = item as Record<string, unknown>;
    const check = isSafeFontDataUrl(f.dataUrl);
    if (!check.valid || !check.format) continue;

    const rawId = sanitizeSingleLine(f.id, 48, '').trim();
    let id =
      rawId && !isPrototypePollutionKey(rawId)
        ? rawId
        : `cfont-${out.length + 1}`;
    let dupIdx = 2;
    while (seenIds.has(id.toLowerCase())) {
      id = `cfont-${out.length + 1}-${dupIdx++}`;
    }
    seenIds.add(id.toLowerCase());

    const name = typeof f.name === 'string' ? sanitizeFontDisplayName(f.name) : `Font ${out.length + 1}`;
    const rawFam = typeof f.familyName === 'string' ? f.familyName.trim() : '';
    const familyName =
      SAFE_FAMILY_RE.test(rawFam) && !seenFamiliesLower.has(rawFam.toLowerCase())
        ? rawFam
        : buildSafeFontFamilyName(name, seenFamiliesLower);
    seenFamiliesLower.add(familyName.toLowerCase());

    out.push({
      id,
      name,
      familyName,
      dataUrl: f.dataUrl as string,
      format: check.format,
    });
  }
  return out;
}

export async function registerCustomFontFace(
  def: CustomFontDef,
  preloadedBuffer?: ArrayBuffer
): Promise<{ ok: boolean; error?: string }> {
  if (
    typeof document === 'undefined' ||
    typeof FontFace === 'undefined' ||
    !('fonts' in document)
  ) {
    return { ok: true };
  }
  if (!SAFE_FAMILY_RE.test(def.familyName)) {
    return { ok: false, error: 'Invalid font family identifier.' };
  }
  const existing = registeredFontFaces.get(def.id);
  if (existing && existing.dataUrl === def.dataUrl && existing.familyName === def.familyName) {
    return { ok: true };
  }
  const inFlight = inFlightFontLoads.get(def.id);
  if (inFlight && inFlight.dataUrl === def.dataUrl && inFlight.familyName === def.familyName) {
    return inFlight.promise;
  }

  const myEpoch = (fontOpEpoch.get(def.id) ?? 0) + 1;
  fontOpEpoch.set(def.id, myEpoch);
  inFlightFontLoads.delete(def.id);

  if (existing) {
    try {
      document.fonts.delete(existing.face);
    } catch {
      /* noop */
    }
    registeredFontFaces.delete(def.id);
  }

  let sourceBytes: BufferSource;
  if (preloadedBuffer) {
    sourceBytes = preloadedBuffer;
  } else {
    const decoded = decodeFontDataUrlToBytes(def.dataUrl);
    if (!decoded || !detectFontBinaryFormat(decoded)) {
      return { ok: false, error: `Corrupted custom font "${def.name}".` };
    }
    sourceBytes = decoded as Uint8Array<ArrayBuffer>;
  }

  let settled = false;
  let loadPromise!: Promise<{ ok: boolean; error?: string }>;
  loadPromise = (async (): Promise<{ ok: boolean; error?: string }> => {
    try {
      const face = new FontFace(def.familyName, sourceBytes);
      const loaded = await face.load();
      if (fontOpEpoch.get(def.id) !== myEpoch) {
        return { ok: false, error: 'Font registration superseded.' };
      }
      const stale = registeredFontFaces.get(def.id);
      if (stale) {
        try {
          document.fonts.delete(stale.face);
        } catch {
          /* noop */
        }
        registeredFontFaces.delete(def.id);
      }
      document.fonts.add(loaded);
      registeredFontFaces.set(def.id, {
        face: loaded,
        dataUrl: def.dataUrl,
        familyName: def.familyName,
      });
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: `Failed to decode custom font "${def.name}". File may be corrupted.`,
      };
    } finally {
      settled = true;
      if (inFlightFontLoads.get(def.id)?.promise === loadPromise) {
        inFlightFontLoads.delete(def.id);
      }
    }
  })();

  if (!settled) {
    inFlightFontLoads.set(def.id, {
      dataUrl: def.dataUrl,
      familyName: def.familyName,
      promise: loadPromise,
    });
  }
  return loadPromise;
}

export function unregisterCustomFontFace(id: string): void {
  fontOpEpoch.set(id, (fontOpEpoch.get(id) ?? 0) + 1);
  inFlightFontLoads.delete(id);
  const existing = registeredFontFaces.get(id);
  if (!existing) return;
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      document.fonts.delete(existing.face);
    } catch {
      /* noop */
    }
  }
  registeredFontFaces.delete(id);
}

export function clearCustomFontFaces(): void {
  syncFontGen++;
  for (const id of Array.from(registeredFontFaces.keys())) {
    unregisterCustomFontFace(id);
  }
  for (const id of Array.from(inFlightFontLoads.keys())) {
    unregisterCustomFontFace(id);
  }
}

export async function ensureCustomFontFacesLoaded(fonts: readonly CustomFontDef[]): Promise<number> {
  let newlyLoaded = 0;
  for (const font of fonts) {
    const existing = registeredFontFaces.get(font.id);
    if (existing && existing.dataUrl === font.dataUrl && existing.familyName === font.familyName) {
      continue;
    }
    const res = await registerCustomFontFace(font);
    if (res.ok) newlyLoaded++;
  }
  return newlyLoaded;
}

export async function syncCustomFontFaces(fonts: readonly CustomFontDef[]): Promise<number> {
  const myGen = ++syncFontGen;
  const activeIds = new Set(fonts.map((f) => f.id));
  for (const existingId of Array.from(registeredFontFaces.keys())) {
    if (!activeIds.has(existingId)) {
      unregisterCustomFontFace(existingId);
    }
  }
  for (const pendingId of Array.from(inFlightFontLoads.keys())) {
    if (!activeIds.has(pendingId)) {
      unregisterCustomFontFace(pendingId);
    }
  }
  let newlyLoaded = 0;
  for (const font of fonts) {
    if (myGen !== syncFontGen) return newlyLoaded;
    const existing = registeredFontFaces.get(font.id);
    if (existing && existing.dataUrl === font.dataUrl && existing.familyName === font.familyName) {
      continue;
    }
    const res = await registerCustomFontFace(font);
    if (myGen !== syncFontGen) return newlyLoaded;
    if (res.ok) newlyLoaded++;
  }
  return newlyLoaded;
}

export function resolveCardFontFamilies(card: CardState): FontPairingSpec {
  const pairingId = card.style.fontPairing;
  const base = Object.prototype.hasOwnProperty.call(FONT_PAIRINGS, pairingId)
    ? FONT_PAIRINGS[pairingId]
    : FONT_PAIRINGS['classic-rpg'];
  const customId = card.style.customFontId;
  if (!customId || !card.customFonts?.length) return base;
  const custom = card.customFonts.find((f) => f.id === customId);
  if (!custom || !SAFE_FAMILY_RE.test(custom.familyName)) return base;
  const fam = `"${custom.familyName}"`;
  return {
    ...base,
    headingFamily: `${fam}, ${base.headingFamily}`,
    bodyFamily: `${fam}, ${base.bodyFamily}`,
  };
}

export function resolveElementFontFamily(
  card: CardState,
  targetId: ColorStyleTargetId,
  fallbackFamily: string
): string {
  const fontId = card.style.elementStyles?.[targetId]?.fontId;
  if (!fontId) return fallbackFamily;
  if (isBuiltinElementFontId(fontId)) {
    return BUILTIN_ELEMENT_FONTS[fontId].family;
  }
  const custom = card.customFonts?.find((f) => f.id === fontId);
  if (custom && SAFE_FAMILY_RE.test(custom.familyName)) {
    return `"${custom.familyName}", ${fallbackFamily}`;
  }
  return fallbackFamily;
}
