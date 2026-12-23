import { normalizeHexColor } from './colorUtils';

export type MarkupToken =
  | {
      kind: 'text';
      text: string;
      bold: boolean;
      italic: boolean;
      color?: string;
    }
  | {
      kind: 'icon';
      icon: string;
      isCustom?: boolean;
      color?: string;
    }
  | {
      kind: 'space';
      bold: boolean;
      italic: boolean;
      color?: string;
    };

export const INLINE_COLOR_NAMES: Readonly<Record<string, string>> = Object.freeze({
  red: '#DC2626',
  blue: '#2563EB',
  green: '#16A34A',
  gold: '#D97706',
  yellow: '#EAB308',
  purple: '#9333EA',
  cyan: '#0891B2',
  pink: '#FF2E93',
  orange: '#EA580C',
  gray: '#64748B',
  white: '#FFFFFF',
  black: '#111111',
  accent: 'accent',
});

export interface ParsedParagraph {
  tokens: MarkupToken[];
  isDivider?: boolean;
  isBullet?: boolean;
}

export interface LayoutLine {
  tokens: MarkupToken[];
  tokenWidths?: number[];
  width: number;
  isSpacer?: boolean;
  isDivider?: boolean;
  isBullet?: boolean;
  isBulletFirst?: boolean;
}

export interface RichTextLayout {
  fontSize: number;
  lineHeight: number;
  paragraphGap: number;
  paragraphs: LayoutLine[][];
  totalHeight: number;
  overflowed: boolean;
}

export interface TextMeasurer {
  measureText: (text: string, fontSize: number, bold: boolean, italic: boolean) => number;
}

export const IS_LATIN_ALNUM_RE = /[A-Za-z0-9_]/;
export const IS_DIGIT_RE = /\d/;
export const IS_LETTER_RE = /\p{L}/u;

export function isLiteralMultiplicationStar(prevChar: string, nextChar: string): boolean {
  if (IS_LATIN_ALNUM_RE.test(prevChar) && IS_LATIN_ALNUM_RE.test(nextChar)) return true;
  if (IS_LATIN_ALNUM_RE.test(prevChar) && (nextChar === '(' || nextChar === '[' || nextChar === '{')) {
    return true;
  }
  if (IS_DIGIT_RE.test(prevChar) && /[\p{L}\p{N}_(\[{]/u.test(nextChar)) return true;
  if (prevChar === '}' && /[\p{L}\p{N}_(\[{]/u.test(nextChar)) return true;
  if (
    (prevChar === ')' || prevChar === ']') &&
    (IS_DIGIT_RE.test(nextChar) ||
      nextChar === '(' ||
      nextChar === '[' ||
      nextChar === '{' ||
      /^[A-Z]$/.test(nextChar))
  ) {
    return true;
  }
  if (IS_LETTER_RE.test(prevChar) && IS_DIGIT_RE.test(nextChar)) {
    return true;
  }
  return false;
}

export function isClosingMultiplicationStar(text: string, found: number): boolean {
  const prevChar = found > 0 ? text[found - 1] : '';
  const nextChar = text[found + 1] ?? '';
  const beforePrevChar = found >= 2 ? text[found - 2] : '';

  if (nextChar === '(' || nextChar === '[' || nextChar === '{') {
    if (IS_DIGIT_RE.test(prevChar)) return true;
    if (prevChar === ')' || prevChar === ']' || prevChar === '}') return true;
    if (
      IS_LATIN_ALNUM_RE.test(prevChar) &&
      (!beforePrevChar || (!IS_LETTER_RE.test(beforePrevChar) && !IS_DIGIT_RE.test(beforePrevChar)))
    ) {
      return true;
    }
    return false;
  }
  if (IS_DIGIT_RE.test(prevChar) && /[\p{L}\p{N}_(\[{]/u.test(nextChar)) return true;
  if (
    prevChar === '}' &&
    (IS_DIGIT_RE.test(nextChar) ||
      nextChar === '(' ||
      nextChar === '[' ||
      nextChar === '{' ||
      (/^[A-Z]$/.test(nextChar) && !IS_LETTER_RE.test(text[found + 2] ?? '')))
  ) {
    return true;
  }
  if (
    (prevChar === ')' || prevChar === ']') &&
    (IS_DIGIT_RE.test(nextChar) ||
      nextChar === '(' ||
      nextChar === '[' ||
      nextChar === '{' ||
      /^[A-Z]$/.test(nextChar))
  ) {
    return true;
  }
  if (IS_LETTER_RE.test(prevChar) && IS_DIGIT_RE.test(nextChar)) return true;
  return false;
}

export const QUANTIFIER_TOKEN_RE = /^[+-]?(?:\d+(?:[dD]\d+)?(?:[XN]|%)?|[XN]%?|%)$/i;
export const CJK_NO_LINE_START_RE =
  /^[。、，．！？：；」』）】》〉〕｝’”…々ーっゃゅょッャュョ・〜.,!?:;)\]}\u2019\u201D]$/;
export const CJK_NO_LINE_END_RE = /^[「『（【《〈〔｛‘“(\[{]$/;
export const CJK_OR_SEA_SCRIPT_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
export const ESCAPABLE_CHARS = new Set(['*', '{', '}', '[', ']', '\\', '-', '•']);
export const sharedGraphemeSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;
export const sharedWordSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'word' })
    : null;

export function startsWithNoLineStart(text: string): boolean {
  if (!text) return false;
  const first = sharedGraphemeSegmenter
    ? sharedGraphemeSegmenter.segment(text)[Symbol.iterator]().next().value?.segment ?? text[0]
    : text[0];
  return CJK_NO_LINE_START_RE.test(first);
}

export function endsWithNoLineEnd(text: string): boolean {
  if (!text) return false;
  if (text.length === 1) return CJK_NO_LINE_END_RE.test(text);
  const last = text[text.length - 1];
  return CJK_NO_LINE_END_RE.test(last);
}

export function isEscaped(text: string, index: number): boolean {
  let backslashes = 0;
  let pos = index - 1;
  while (pos >= 0 && text[pos] === '\\') {
    backslashes++;
    pos--;
  }
  return backslashes % 2 === 1;
}

export function splitGraphemes(text: string): string[] {
  if (sharedGraphemeSegmenter) {
    return Array.from(sharedGraphemeSegmenter.segment(text), (seg) => seg.segment);
  }
  return Array.from(text);
}

export function normalizeInlineHexColor(raw: string): string | null {
  const normalized = normalizeHexColor(raw, '');
  return normalized || null;
}

export function resolveInlineColorValue(rawTag: string): string | null {
  const cleaned = rawTag.trim().replace(/^color=/i, '').trim();
  const hex = normalizeInlineHexColor(cleaned);
  if (hex) return hex;
  const lower = cleaned.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(INLINE_COLOR_NAMES, lower)) {
    return INLINE_COLOR_NAMES[lower];
  }
  return null;
}

export function parseOpeningColorTag(
  segment: string,
  startIndex: number
): { color: string; endIndex: number } | null {
  if (segment[startIndex] !== '[') return null;
  let closeBracket = -1;
  const searchEnd = Math.min(segment.length, startIndex + 25);
  for (let k = startIndex + 1; k < searchEnd; k++) {
    if (segment[k] === ']') {
      closeBracket = k;
      break;
    }
  }
  if (closeBracket === -1) return null;
  const inner = segment.slice(startIndex + 1, closeBracket);
  if (!inner || inner.startsWith('/') || /[\s\[\]]/.test(inner)) return null;
  const color = resolveInlineColorValue(inner);
  if (!color) return null;
  return { color, endIndex: closeBracket + 1 };
}

export function parseClosingColorTag(segment: string, startIndex: number): number | null {
  if (segment[startIndex] !== '[' || segment[startIndex + 1] !== '/') return null;
  let closeBracket = -1;
  const searchEnd = Math.min(segment.length, startIndex + 15);
  for (let k = startIndex + 2; k < searchEnd; k++) {
    if (segment[k] === ']') {
      closeBracket = k;
      break;
    }
  }
  if (closeBracket === -1) return null;
  const inner = segment.slice(startIndex + 2, closeBracket).trim().toLowerCase();
  if (
    inner === '' ||
    inner === 'color' ||
    Object.prototype.hasOwnProperty.call(INLINE_COLOR_NAMES, inner)
  ) {
    return closeBracket + 1;
  }
  return null;
}
