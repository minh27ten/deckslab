export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
/** Covers worst-case Base64 expansion (~1.34x) of MAX_UPLOAD_BYTES plus MIME header */
export const MAX_DATA_URL_CHARS = 17_500_000;
export const MAX_JSON_FILE_BYTES = 128 * 1024 * 1024;
export const MAX_DRAFT_IMAGE_CHARS = 1_500_000;
export const MAX_IMAGE_OVERLAYS = 12;
export const MAX_CUSTOM_RARITIES = 16;
export const MAX_CUSTOM_PRESETS = 24;
export const MIN_STAGE_ZOOM = 20;
export const MAX_STAGE_ZOOM = 200;
export const MIN_CUSTOM_MM = 25;
export const MAX_CUSTOM_MM = 220;
export const MM_TO_PX_300DPI = 300 / 25.4;
export const CURRENT_SCHEMA_VERSION = 9;

export const hasOwn = (obj: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key);

export function isPrototypePollutionKey(value: string): boolean {
  return value === '__proto__' || value === 'constructor' || value === 'prototype';
}

export function clampFiniteNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

function sliceCodePoints(text: string, maxLen: number): string {
  if (maxLen <= 0) return '';
  if (text.length <= maxLen) return text;
  let count = 0;
  let i = 0;
  while (i < text.length && count < maxLen) {
    const cp = text.codePointAt(i)!;
    i += cp > 0xffff ? 2 : 1;
    count++;
  }
  return i < text.length ? text.slice(0, i) : text;
}

export function clampString(value: unknown, maxLen: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  return sliceCodePoints(value, maxLen);
}

/**
 * Sanitizes single-line fields (Title, Subtitle, Cost, Stats, Footer) by collapsing
 * line breaks/tabs to spaces and stripping ASCII control characters.
 */
export function sanitizeSingleLine(
  value: unknown,
  maxLen: number,
  fallback: string
): string {
  if (typeof value !== 'string') return fallback;
  if (maxLen <= 0) return '';
  let out = '';
  let outCodePoints = 0;
  let i = 0;
  while (i < value.length && outCodePoints < maxLen) {
    const code = value.charCodeAt(i);
    if (code === 0x0d || code === 0x0a || code === 0x09) {
      out += ' ';
      outCodePoints++;
      i++;
      while (i < value.length) {
        const nextCode = value.charCodeAt(i);
        if (nextCode === 0x0d || nextCode === 0x0a || nextCode === 0x09) {
          i++;
        } else {
          break;
        }
      }
      continue;
    }
    if (code < 0x20 || code === 0x7f) {
      i++;
      continue;
    }
    const cp = value.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    out += value.slice(i, i + step);
    outCodePoints++;
    i += step;
  }
  return out;
}

const WINDOWS_RESERVED_FILENAME_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function fnv1aHash6(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36).padStart(6, '0').slice(0, 6);
}

export function slugifyFilename(title: string): string {
  const normalized = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd');
  const hadNonLatinLetters = /\p{L}/u.test(normalized.replace(/[A-Za-z]/g, ''));
  const cleaned = normalized
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const trimmed = title.trim();
  let slug = 'deckslab-card';
  if (cleaned) {
    if (hadNonLatinLetters) {
      const prefix = cleaned.slice(0, 73).replace(/-+$/g, '') || 'card';
      slug = `${prefix}-${fnv1aHash6(trimmed)}`;
    } else {
      slug = cleaned;
    }
  } else if (/[\p{L}\p{N}]/u.test(trimmed)) {
    slug = `deckslab-card-${fnv1aHash6(trimmed)}`;
  }

  if (slug.length > 80) {
    slug = slug.slice(0, 80).replace(/-+$/g, '') || 'deckslab-card';
  }
  if (WINDOWS_RESERVED_FILENAME_RE.test(slug)) {
    slug = `card-${slug}`;
  }
  return slug;
}
