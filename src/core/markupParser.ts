import { normalizeIconKey } from './iconLibrary';
import {
  ESCAPABLE_CHARS,
  IS_DIGIT_RE,
  IS_LETTER_RE,
  isClosingMultiplicationStar,
  isEscaped,
  isLiteralMultiplicationStar,
  parseClosingColorTag,
  parseOpeningColorTag,
  type MarkupToken,
  type ParsedParagraph,
} from './markupHelpers';
import { pushWords } from './richTextLayout';

export {
  INLINE_COLOR_NAMES,
  resolveInlineColorValue,
  splitGraphemes,
  type LayoutLine,
  type MarkupToken,
  type ParsedParagraph,
  type RichTextLayout,
  type TextMeasurer,
} from './markupHelpers';
export { wrapSelectionWithColorMarkup, wrapSelectionWithMarkup } from './markupSelection';
export { layoutRichText, measureTokenWidth } from './richTextLayout';

function getStarRunBounds(
  text: string,
  pos: number
): { start: number; end: number; len: number } {
  let start = pos;
  while (start > 0 && text[start - 1] === '*' && !isEscaped(text, start - 1)) {
    start--;
  }
  let end = pos + 1;
  while (end < text.length && text[end] === '*') {
    end++;
  }
  return { start, end, len: end - start };
}

/**
 * Parses card description markup into paragraphs of word/space/icon tokens.
 * Supports:
 *   - Paragraphs separated by newlines (whitespace-only lines normalized to empty spacers)
 *   - ***bold italic*** spans
 *   - **bold** and *italic* spans (including nested **bold *italic*** and **bold *italic* end**)
 *   - Intraword `*` protection so math/dice formulas like `2*3 + 4*5` or `2*LVL + 1*STR` stay literal
 *   - Backslash escapes (`\*`, `\{`, `\}`, `\\`)
 *   - Case-insensitive {ATK}, {DEF}, {HP}, {MANA}, {DMG}, {FIRE}, {ICE}, {POISON}, {SHIELD}, {COIN}, {STAR}, {DRAW}
 */
export function parseMarkup(
  input: string,
  customIconKeys?: ReadonlySet<string>
): ParsedParagraph[] {
  const normalized = input.replace(/\r\n?/g, '\n');
  const rawParagraphs = normalized.split('\n');

  return rawParagraphs.map((paragraphText) => {
    if (/^-{3,}$/.test(paragraphText.trim())) {
      return { tokens: [], isDivider: true };
    }
    const bulletMatch = paragraphText.match(/^\s*(?:[-•])\s+(.+)$/);
    if (bulletMatch) {
      const bulletTokens = tokenizeInline(bulletMatch[1], customIconKeys);
      if (bulletTokens.some((t) => t.kind !== 'space')) {
        return { tokens: bulletTokens, isBullet: true };
      }
    }
    const starBulletMatch = paragraphText.match(/^\s*\*\s+(.+)$/);
    if (starBulletMatch) {
      const bulletTokens = tokenizeInline(starBulletMatch[1], customIconKeys);
      if (bulletTokens.some((t) => t.kind !== 'space')) {
        return { tokens: bulletTokens, isBullet: true };
      }
    }
    const tokens = tokenizeInline(paragraphText, customIconKeys);
    const hasContent = tokens.some((t) => t.kind !== 'space');
    return {
      tokens: hasContent ? tokens : [],
    };
  });
}

function advanceSingleAsteriskParity(
  text: string,
  start: number,
  end: number,
  initialOpen: boolean
): boolean {
  let italicOpen = initialOpen;
  let i = start;
  while (i < end) {
    if (text[i] === '\\' && i + 1 < end && ESCAPABLE_CHARS.has(text[i + 1])) {
      i += 2;
      continue;
    }
    if (text[i] === '*') {
      const run = getStarRunBounds(text, i);
      if (run.len >= 2) {
        i = run.end;
        continue;
      }
      if (!italicOpen) {
        const prevChar = i > 0 ? text[i - 1] : '';
        const nextChar = i + 1 < text.length ? text[i + 1] : '';
        if (!isLiteralMultiplicationStar(prevChar, nextChar) && nextChar && !/\s/.test(nextChar)) {
          italicOpen = true;
        }
      } else {
        const prevChar = i > 0 ? text[i - 1] : '';
        if (
          prevChar &&
          !isEscaped(text, i) &&
          !/\s/.test(prevChar) &&
          !isClosingMultiplicationStar(text, i)
        ) {
          italicOpen = false;
        }
      }
    }
    i++;
  }
  return italicOpen;
}

function advanceDoubleAsteriskParity(
  text: string,
  start: number,
  end: number,
  initialOpen: boolean
): boolean {
  let boldOpen = initialOpen;
  let i = start;
  while (i < end) {
    if (text[i] === '\\' && i + 1 < end && ESCAPABLE_CHARS.has(text[i + 1])) {
      i += 2;
      continue;
    }
    if (text[i] === '*') {
      const run = getStarRunBounds(text, i);
      if (run.len >= 3) {
        i = run.end;
        continue;
      }
      if (run.len === 2) {
        if (!boldOpen) {
          const prevChar = i > 0 ? text[i - 1] : '';
          const nextChar = i + 2 < text.length ? text[i + 2] : '';
          const isExponentOp =
            IS_DIGIT_RE.test(prevChar) && (IS_DIGIT_RE.test(nextChar) || IS_LETTER_RE.test(nextChar));
          if (!isExponentOp && nextChar && !/\s/.test(nextChar)) {
            boldOpen = true;
          }
        } else {
          const prevChar = i > 0 ? text[i - 1] : '';
          const nextChar = i + 2 < text.length ? text[i + 2] : '';
          const isExponentOp =
            IS_DIGIT_RE.test(prevChar) && (IS_DIGIT_RE.test(nextChar) || IS_LETTER_RE.test(nextChar));
          if (prevChar && !isEscaped(text, i) && !/\s/.test(prevChar) && !isExponentOp) {
            boldOpen = false;
          }
        }
        i = run.end;
        continue;
      }
    }
    i++;
  }
  return boldOpen;
}

interface DelimiterExhaustedState {
  triple: number;
  double: number;
  single: number;
  deadStates: Set<number>;
  tripleCloseCache: Map<number, number>;
  colorCloseMap: Map<number, { closeStart: number; closeEnd: number }> | null;
}

function createExhaustedState(
  colorCloseMap: Map<number, { closeStart: number; closeEnd: number }> | null = null
): DelimiterExhaustedState {
  return {
    triple: Infinity,
    double: Infinity,
    single: Infinity,
    deadStates: new Set<number>(),
    tripleCloseCache: new Map<number, number>(),
    colorCloseMap,
  };
}

function buildColorCloseMap(
  segment: string
): Map<number, { closeStart: number; closeEnd: number }> {
  const map = new Map<number, { closeStart: number; closeEnd: number }>();
  const stack: number[] = [];
  let i = 0;
  while (i < segment.length) {
    if (segment[i] === '\\' && i + 1 < segment.length && ESCAPABLE_CHARS.has(segment[i + 1])) {
      i += 2;
      continue;
    }
    if (segment[i] === '[') {
      const closeEnd = parseClosingColorTag(segment, i);
      if (closeEnd !== null) {
        const openEnd = stack.pop();
        if (openEnd !== undefined) {
          map.set(openEnd, { closeStart: i, closeEnd });
        }
        i = closeEnd;
        continue;
      }
      const openTag = parseOpeningColorTag(segment, i);
      if (openTag) {
        stack.push(openTag.endIndex);
        i = openTag.endIndex;
        continue;
      }
    }
    i++;
  }
  return map;
}

function findClosingColorTag(
  segment: string,
  fromIndex: number,
  exhausted: DelimiterExhaustedState,
  baseText: string = segment,
  baseOffset = 0
): { closeStart: number; closeEnd: number } | null {
  if (!exhausted.colorCloseMap) {
    exhausted.colorCloseMap = buildColorCloseMap(baseText);
  }
  const hit = exhausted.colorCloseMap.get(baseOffset + fromIndex);
  if (!hit) return null;
  const closeStart = hit.closeStart - baseOffset;
  const closeEnd = hit.closeEnd - baseOffset;
  if (closeStart < fromIndex || closeEnd > segment.length) {
    return null;
  }
  return { closeStart, closeEnd };
}

const NESTED_TRIPLE_BOUNDARY_RE = /[\s([{「『（【《〈〔｛‘“"']/;

function findClosingDelimiter(
  text: string,
  fromIndex: number,
  marker: '***' | '**' | '*',
  exhausted: DelimiterExhaustedState
): number {
  if (marker === '***') {
    if (fromIndex >= exhausted.triple) return -1;
    const cached = exhausted.tripleCloseCache.get(fromIndex);
    if (cached !== undefined) return cached;
  }
  if (marker === '**' && fromIndex >= exhausted.double) return -1;
  if (marker === '*' && fromIndex >= exhausted.single) return -1;

  let idx = fromIndex;
  let singleParityPos = fromIndex;
  let singleParityOpen = false;
  let doubleParityPos = fromIndex;
  let doubleParityOpen = false;
  let nonStarCheckPos = fromIndex;
  let sawNonStarSinceFrom = false;
  let skippedTriple = false;
  const visitedStates: number[] = [];

  const isUnclosedSingleUpTo = (pos: number): boolean => {
    if (pos > singleParityPos) {
      singleParityOpen = advanceSingleAsteriskParity(text, singleParityPos, pos, singleParityOpen);
      singleParityPos = pos;
    }
    return singleParityOpen;
  };

  const isUnclosedDoubleUpTo = (pos: number): boolean => {
    if (pos > doubleParityPos) {
      doubleParityOpen = advanceDoubleAsteriskParity(text, doubleParityPos, pos, doubleParityOpen);
      doubleParityPos = pos;
    }
    return doubleParityOpen;
  };

  const hasNonStarUpTo = (pos: number): boolean => {
    if (!sawNonStarSinceFrom && pos > nonStarCheckPos) {
      for (let k = nonStarCheckPos; k < pos; k++) {
        if (text[k] !== '*') {
          sawNonStarSinceFrom = true;
          break;
        }
      }
      nonStarCheckPos = pos;
    }
    return sawNonStarSinceFrom;
  };

  const failAndMemoize = (): number => {
    for (const s of visitedStates) {
      exhausted.deadStates.add(s);
    }
    if (marker === '***') {
      exhausted.triple = Math.min(exhausted.triple, fromIndex);
      exhausted.tripleCloseCache.set(fromIndex, -1);
    }
    if (marker === '**' && !skippedTriple) exhausted.double = Math.min(exhausted.double, fromIndex);
    if (marker === '*' && !skippedTriple) {
      exhausted.single = Math.min(exhausted.single, fromIndex);
    }
    return -1;
  };

  while (idx < text.length) {
    if ((marker === '**' || marker === '*') && idx > fromIndex && hasNonStarUpTo(idx)) {
      const parity = marker === '**' ? isUnclosedSingleUpTo(idx) : isUnclosedDoubleUpTo(idx);
      const stateKey = idx * 4 + (marker === '**' ? 2 : 0) + (parity ? 1 : 0);
      if (exhausted.deadStates.has(stateKey)) {
        return failAndMemoize();
      }
      visitedStates.push(stateKey);
    }

    const found = text.indexOf(marker, idx);
    if (found === -1) {
      return failAndMemoize();
    }

    if (isEscaped(text, found)) {
      idx = found + 1;
      continue;
    }

    const run = getStarRunBounds(text, found);
    if (run.len >= 4) {
      idx = run.end;
      continue;
    }

    if (marker === '**') {
      // Skip nested `***bold-italic***` spans inside `**bold**` (e.g. `**a ***b*** c**`)
      const prevCh = found > 0 ? text[found - 1] ?? '' : '';
      const validNestedBoundary = found === fromIndex || NESTED_TRIPLE_BOUNDARY_RE.test(prevCh);
      if (
        text[found + 2] === '*' &&
        Boolean(text[found + 3]) &&
        !/\s/.test(text[found + 3] ?? '') &&
        validNestedBoundary &&
        found + 3 < exhausted.triple &&
        !isUnclosedSingleUpTo(found)
      ) {
        const innerClose = findClosingDelimiter(text, found + 3, '***', exhausted);
        if (innerClose !== -1) {
          skippedTriple = true;
          idx = innerClose + 3;
          continue;
        }
      }
      if (found > fromIndex) {
        const prevChar = text[found - 1] ?? '';
        const nextChar = text[found + 2] ?? '';
        const isExponentOp =
          IS_DIGIT_RE.test(prevChar) && (IS_DIGIT_RE.test(nextChar) || IS_LETTER_RE.test(nextChar));
        if (!/\s/.test(prevChar) && !isExponentOp) {
          // If closing `**` collides with a trailing `***` (e.g. `**Bold *italic***`),
          // leave the first `*` inside to close the inner `*italic*` span when unclosed.
          if (text[found + 2] === '*' && isUnclosedSingleUpTo(found)) {
            const shifted = found + 1;
            const inner = text.slice(fromIndex, shifted);
            if (!/^\*+$/.test(inner)) {
              return shifted;
            }
          }
          const inner = text.slice(fromIndex, found);
          if (!/^\*+$/.test(inner)) {
            return found;
          }
        }
      }
    } else if (marker === '*') {
      // If closing `*` collides with trailing `***` (e.g. `*italic **bold***`),
      // let `**` stay inside to close the inner `**bold**` span when unclosed.
      if (
        text[found + 1] === '*' &&
        text[found + 2] === '*' &&
        found > fromIndex &&
        !/\s/.test(text[found - 1] ?? '') &&
        isUnclosedDoubleUpTo(found)
      ) {
        return found + 2;
      }
      // Skip nested `***bold***` spans when `***` opens inside `*italic*`
      const prevCh = found > 0 ? text[found - 1] ?? '' : '';
      const validNestedBoundary = found === fromIndex || NESTED_TRIPLE_BOUNDARY_RE.test(prevCh);
      if (
        text[found + 1] === '*' &&
        text[found + 2] === '*' &&
        Boolean(text[found + 3]) &&
        !/\s/.test(text[found + 3] ?? '') &&
        validNestedBoundary &&
        found + 3 < exhausted.triple
      ) {
        const innerClose = findClosingDelimiter(text, found + 3, '***', exhausted);
        if (innerClose !== -1) {
          skippedTriple = true;
          idx = innerClose + 3;
          continue;
        }
      }
      // Skip standalone '**' pairs, but allow closing '*' before '***' (e.g. `*italic***bold**`)
      if (text[found + 1] === '*' && text[found + 2] !== '*') {
        idx = found + 2;
        continue;
      }
      const prevChar = text[found - 1] ?? '';
      if (found > fromIndex && !/\s/.test(prevChar)) {
        if (!isClosingMultiplicationStar(text, found)) {
          return found;
        }
      }
    } else {
      const prevChar = text[found - 1] ?? '';
      if (found > fromIndex && !/\s/.test(prevChar)) {
        const inner = text.slice(fromIndex, found);
        if (!/^\*+$/.test(inner)) {
          exhausted.tripleCloseCache.set(fromIndex, found);
          return found;
        }
      }
    }
    idx = found + marker.length;
  }
  return failAndMemoize();
}

function tokenizeInline(line: string, customIconKeys?: ReadonlySet<string>): MarkupToken[] {
  const tokens: MarkupToken[] = [];
  const exhausted = createExhaustedState();
  parseInlineSegment(line, false, false, tokens, customIconKeys, exhausted, undefined, line, 0);
  return tokens;
}

function parseInlineSegment(
  segment: string,
  bold: boolean,
  italic: boolean,
  target: MarkupToken[],
  customIconKeys?: ReadonlySet<string>,
  exhausted: DelimiterExhaustedState = createExhaustedState(),
  color?: string,
  baseText: string = segment,
  baseOffset = 0
): void {
  let i = 0;
  let plainBuffer = '';

  const flushPlain = () => {
    if (plainBuffer.length > 0) {
      pushWords(target, plainBuffer, bold, italic, color);
      plainBuffer = '';
    }
  };

  while (i < segment.length) {
    // 0. Backslash escape for literal syntax characters (\*, \{, \}, \[, \], \\)
    if (segment[i] === '\\' && i + 1 < segment.length && ESCAPABLE_CHARS.has(segment[i + 1])) {
      plainBuffer += segment[i + 1];
      i += 2;
      continue;
    }

    // 1. Inline icon token: {KEY} (case-insensitive built-in or user custom icon key)
    if (segment[i] === '{') {
      let closeBrace = -1;
      const searchEnd = Math.min(segment.length, i + 18);
      for (let k = i + 1; k < searchEnd; k++) {
        if (segment[k] === '}') {
          closeBrace = k;
          break;
        }
      }
      if (closeBrace > i + 1) {
        const inner = segment.slice(i + 1, closeBrace);
        if (/^[a-zA-Z0-9_]{1,16}$/.test(inner)) {
          const iconKey = normalizeIconKey(inner);
          if (iconKey) {
            flushPlain();
            target.push({ kind: 'icon', icon: iconKey, ...(color ? { color } : {}) });
            i = closeBrace + 1;
            continue;
          }
          const upper = inner.toUpperCase();
          if (customIconKeys?.has(upper)) {
            flushPlain();
            target.push({ kind: 'icon', icon: upper, isCustom: true, ...(color ? { color } : {}) });
            i = closeBrace + 1;
            continue;
          }
        }
      }
    }

    // 1b. Inline color span: [#RRGGBB]...[/], [#RGB]...[/], [color=#HEX]...[/color], [red]...[/]
    if (segment[i] === '[') {
      const openTag = parseOpeningColorTag(segment, i);
      if (openTag) {
        const closeMatch = findClosingColorTag(
          segment,
          openTag.endIndex,
          exhausted,
          baseText,
          baseOffset
        );
        if (closeMatch) {
          flushPlain();
          parseInlineSegment(
            segment.slice(openTag.endIndex, closeMatch.closeStart),
            bold,
            italic,
            target,
            customIconKeys,
            createExhaustedState(exhausted.colorCloseMap),
            openTag.color,
            baseText,
            baseOffset + openTag.endIndex
          );
          i = closeMatch.closeEnd;
          continue;
        }
        // Unclosed opening color tag: emit literal `[` and continue cleanly in O(N)
        plainBuffer += '[';
        i++;
        continue;
      }
    }

    // 2. Runs of 4+ consecutive asterisks (e.g. **** or ******) are always literal
    if (segment.startsWith('****', i)) {
      while (i < segment.length && segment[i] === '*') {
        plainBuffer += segment[i];
        i++;
      }
      continue;
    }

    // 3. ***bold italic*** (require non-whitespace after opening '***')
    if (segment.startsWith('***', i)) {
      const nextChar = segment[i + 3] ?? '';
      if (nextChar && !/\s/.test(nextChar)) {
        const close = findClosingDelimiter(segment, i + 3, '***', exhausted);
        const outerItalic = findClosingDelimiter(segment, i + 1, '*', exhausted);
        const innerBold =
          outerItalic !== -1 ? findClosingDelimiter(segment, i + 3, '**', exhausted) : -1;
        const hasBoldInItalic =
          outerItalic !== -1 &&
          innerBold !== -1 &&
          innerBold < outerItalic &&
          (close === -1 || outerItalic < close || outerItalic === close + 2);

        const outerBold = findClosingDelimiter(segment, i + 2, '**', exhausted);
        const innerItalic =
          outerBold !== -1 ? findClosingDelimiter(segment, i + 3, '*', exhausted) : -1;
        const hasItalicInBold =
          outerBold !== -1 &&
          innerItalic !== -1 &&
          innerItalic < outerBold &&
          (close === -1 || outerBold < close || outerBold === close + 1);

        if (hasBoldInItalic && (!hasItalicInBold || outerItalic <= outerBold)) {
          flushPlain();
          parseInlineSegment(
            segment.slice(i + 1, outerItalic),
            bold,
            true,
            target,
            customIconKeys,
            createExhaustedState(exhausted.colorCloseMap),
            color,
            baseText,
            baseOffset + i + 1
          );
          i = outerItalic + 1;
          continue;
        }
        if (hasItalicInBold) {
          flushPlain();
          parseInlineSegment(
            segment.slice(i + 2, outerBold),
            true,
            italic,
            target,
            customIconKeys,
            createExhaustedState(exhausted.colorCloseMap),
            color,
            baseText,
            baseOffset + i + 2
          );
          i = outerBold + 2;
          continue;
        }
        if (close !== -1) {
          flushPlain();
          parseInlineSegment(
            segment.slice(i + 3, close),
            true,
            true,
            target,
            customIconKeys,
            createExhaustedState(exhausted.colorCloseMap),
            color,
            baseText,
            baseOffset + i + 3
          );
          i = close + 3;
          continue;
        }
      }
      // Unclosed `***`: emit all three stars literally so it never falls through into `**bold**`
      plainBuffer += '***';
      i += 3;
      continue;
    }

    // 4. **bold** (require non-whitespace after opening '**', and protect digit**digit / digit**ident)
    if (segment.startsWith('**', i)) {
      const prevChar = i > 0 ? segment[i - 1] : '';
      const nextChar = segment[i + 2] ?? '';
      if (IS_DIGIT_RE.test(prevChar) && (IS_DIGIT_RE.test(nextChar) || IS_LETTER_RE.test(nextChar))) {
        plainBuffer += '**';
        i += 2;
        continue;
      }
      if (nextChar && !/\s/.test(nextChar)) {
        const close = findClosingDelimiter(segment, i + 2, '**', exhausted);
        if (close !== -1) {
          flushPlain();
          parseInlineSegment(
            segment.slice(i + 2, close),
            true,
            italic,
            target,
            customIconKeys,
            createExhaustedState(exhausted.colorCloseMap),
            color,
            baseText,
            baseOffset + i + 2
          );
          i = close + 2;
          continue;
        }
      }
      // Unclosed `**`: emit both stars as literal so the 2nd `*` doesn't accidentally pair as italic
      plainBuffer += '**';
      i += 2;
      continue;
    }

    // 5. *italic* (require non-multiplication '*' and non-whitespace after opening '*')
    if (segment[i] === '*' && !segment.startsWith('**', i)) {
      const prevChar = i > 0 ? segment[i - 1] : '';
      const nextChar = segment[i + 1] ?? '';
      if (!isLiteralMultiplicationStar(prevChar, nextChar) && nextChar && !/\s/.test(nextChar)) {
        const close = findClosingDelimiter(segment, i + 1, '*', exhausted);
        if (close !== -1) {
          flushPlain();
          parseInlineSegment(
            segment.slice(i + 1, close),
            bold,
            true,
            target,
            customIconKeys,
            createExhaustedState(exhausted.colorCloseMap),
            color,
            baseText,
            baseOffset + i + 1
          );
          i = close + 1;
          continue;
        }
      }
    }

    plainBuffer += segment[i];
    i++;
  }

  flushPlain();
}
