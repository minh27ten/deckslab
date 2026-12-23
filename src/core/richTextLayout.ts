import {
  CJK_NO_LINE_END_RE,
  CJK_NO_LINE_START_RE,
  CJK_OR_SEA_SCRIPT_RE,
  endsWithNoLineEnd,
  QUANTIFIER_TOKEN_RE,
  sharedWordSegmenter,
  splitGraphemes,
  startsWithNoLineStart,
  type LayoutLine,
  type MarkupToken,
  type ParsedParagraph,
  type RichTextLayout,
  type TextMeasurer,
} from './markupHelpers';

function splitCjkOrSeaWords(text: string): string[] {
  if (!CJK_OR_SEA_SCRIPT_RE.test(text)) {
    return [text];
  }
  const rawSegments = sharedWordSegmenter
    ? Array.from(sharedWordSegmenter.segment(text), (s) => s.segment)
    : splitGraphemes(text);
  const grouped: string[] = [];
  for (const seg of rawSegments) {
    if (!seg) continue;
    if (grouped.length > 0 && startsWithNoLineStart(seg)) {
      grouped[grouped.length - 1] += seg;
    } else if (grouped.length > 0 && endsWithNoLineEnd(grouped[grouped.length - 1])) {
      grouped[grouped.length - 1] += seg;
    } else {
      grouped.push(seg);
    }
  }
  return grouped;
}

function splitWordSoftBreaks(word: string): string[] {
  if (CJK_OR_SEA_SCRIPT_RE.test(word)) {
    return splitCjkOrSeaWords(word);
  }
  // Allow soft wrap after `-` or `/` in long compound identifiers without breaking `-5` or short tokens
  if (word.length > 6 && /[/-]/.test(word)) {
    const parts = word.split(/(?<=[/-])(?=.)/);
    if (parts.length > 1 && parts[0].length > 1) {
      return parts;
    }
  }
  return [word];
}

export function pushWords(
  target: MarkupToken[],
  raw: string,
  bold: boolean,
  italic: boolean,
  color?: string
): void {
  // Preserve non-breaking spaces (\u00A0) inside tokens; break only on regular/tab/fullwidth spaces
  const parts = raw.split(/([ \t\r\n\f\v\u3000]+)/);
  for (const part of parts) {
    if (part.length === 0) continue;
    if (/^[ \t\r\n\f\v\u3000]+$/.test(part)) {
      target.push({ kind: 'space', bold, italic, ...(color ? { color } : {}) });
    } else {
      const segments = splitWordSoftBreaks(part);
      for (const seg of segments) {
        if (seg.length > 0) {
          target.push({ kind: 'text', text: seg, bold, italic, ...(color ? { color } : {}) });
        }
      }
    }
  }
}

/**
 * Measures token width at a given font size.
 */
export function measureTokenWidth(
  token: MarkupToken,
  fontSize: number,
  measurer: TextMeasurer
): number {
  if (token.kind === 'icon') {
    return fontSize * 1.18;
  }
  if (token.kind === 'space') {
    return measurer.measureText(' ', fontSize, token.bold, token.italic);
  }
  return measurer.measureText(token.text, fontSize, token.bold, token.italic);
}

function fitsBox(candidate: RichTextLayout, maxWidth: number, maxHeight: number): boolean {
  if (candidate.totalHeight > maxHeight) return false;
  for (const lines of candidate.paragraphs) {
    for (const line of lines) {
      if (line.width > maxWidth + 0.5) return false;
    }
  }
  return true;
}

/**
 * Wraps parsed paragraphs into lines fitting maxWidth, binary-searching fontSize
 * between minFontSize and maxFontSize so text fits BOTH maxWidth and maxHeight without clipping.
 */
export function layoutRichText(
  paragraphs: ParsedParagraph[],
  maxWidth: number,
  maxHeight: number,
  maxFontSize: number,
  minFontSize: number,
  measurer: TextMeasurer,
  lineHeightMultiplier = 1.34
): RichTextLayout {
  const safeMaxWidth = Math.max(8, maxWidth);
  const safeMaxHeight = Math.max(8, maxHeight);
  const effectiveMinSize = Math.min(
    minFontSize,
    Math.max(6, Math.floor(safeMaxHeight / lineHeightMultiplier))
  );
  const hiSize = Math.max(effectiveMinSize, maxFontSize);

  const measureCache = new Map<string, number>();
  const cachedMeasurer: TextMeasurer = {
    measureText: (text, fontSize, bold, italic) => {
      const key = `${fontSize}|${bold ? 1 : 0}${italic ? 1 : 0}|${text}`;
      const hit = measureCache.get(key);
      if (hit !== undefined) return hit;
      const w = measurer.measureText(text, fontSize, bold, italic);
      measureCache.set(key, w);
      return w;
    },
  };

  const maxCandidate = wrapAtFontSize(
    paragraphs,
    safeMaxWidth,
    hiSize,
    cachedMeasurer,
    lineHeightMultiplier
  );
  if (fitsBox(maxCandidate, safeMaxWidth, safeMaxHeight)) {
    return { ...maxCandidate, overflowed: false };
  }

  const minCandidate = wrapAtFontSize(
    paragraphs,
    safeMaxWidth,
    effectiveMinSize,
    cachedMeasurer,
    lineHeightMultiplier
  );
  if (!fitsBox(minCandidate, safeMaxWidth, safeMaxHeight)) {
    return { ...minCandidate, overflowed: true };
  }

  // Binary search down to 0.5px precision
  let lo = effectiveMinSize;
  let hi = hiSize;
  let bestFit = minCandidate;

  for (let iter = 0; iter < 14 && hi - lo > 0.5; iter++) {
    const mid = Math.round(((lo + hi) * 0.5) * 2) / 2;
    if (mid <= lo || mid >= hi) break;
    const candidate = wrapAtFontSize(
      paragraphs,
      safeMaxWidth,
      mid,
      cachedMeasurer,
      lineHeightMultiplier
    );
    if (fitsBox(candidate, safeMaxWidth, safeMaxHeight)) {
      bestFit = candidate;
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return { ...bestFit, overflowed: false };
}

interface WrapUnit {
  tokens: MarkupToken[];
  width: number;
  isSpace: boolean;
}

function buildWrapUnits(
  tokens: MarkupToken[],
  maxWidth: number,
  fontSize: number,
  measurer: TextMeasurer
): WrapUnit[] {
  const rawUnits: WrapUnit[] = [];
  let i = 0;

  while (i < tokens.length) {
    const tok = tokens[i];
    if (tok.kind === 'space') {
      rawUnits.push({
        tokens: [tok],
        width: measureTokenWidth(tok, fontSize, measurer),
        isSpace: true,
      });
      i++;
      continue;
    }

    const cluster: MarkupToken[] = [];
    let clusterWidth = 0;
    while (i < tokens.length && tokens[i].kind !== 'space') {
      const cur = tokens[i];
      const w = measureTokenWidth(cur, fontSize, measurer);
      if (cur.kind === 'text' && w > maxWidth) {
        let carriedPrefix: MarkupToken[] = [];
        let carriedWidth = 0;
        if (cluster.length > 0) {
          const lastInCluster = cluster[cluster.length - 1];
          if (lastInCluster.kind === 'text' && endsWithNoLineEnd(lastInCluster.text)) {
            const popped = cluster.pop()!;
            const poppedW = measureTokenWidth(popped, fontSize, measurer);
            clusterWidth -= poppedW;
            carriedPrefix = [popped];
            carriedWidth = poppedW;
          }
          if (cluster.length > 0) {
            rawUnits.push({ tokens: cluster.slice(), width: clusterWidth, isSpace: false });
            cluster.length = 0;
            clusterWidth = 0;
          }
        }
        const splitChunks = splitLongTextToken(
          cur,
          maxWidth,
          fontSize,
          measurer,
          Math.max(1, maxWidth - carriedWidth)
        );
        for (let ci = 0; ci < splitChunks.length; ci++) {
          const chunk = splitChunks[ci];
          if (ci === 0 && carriedPrefix.length > 0) {
            rawUnits.push({
              tokens: [...carriedPrefix, chunk.token],
              width: carriedWidth + chunk.width,
              isSpace: false,
            });
          } else {
            rawUnits.push({
              tokens: [chunk.token],
              width: chunk.width,
              isSpace: false,
            });
          }
        }
        i++;
        continue;
      }

      if (cluster.length > 0) {
        const prevTok = cluster[cluster.length - 1];
        const mustStayAttached = cur.kind === 'text' && startsWithNoLineStart(cur.text);
        const canBreakBetween =
          !mustStayAttached &&
          !(prevTok.kind === 'text' && endsWithNoLineEnd(prevTok.text)) &&
          ((prevTok.kind === 'text' &&
            cur.kind === 'text' &&
            (((CJK_OR_SEA_SCRIPT_RE.test(prevTok.text) || CJK_OR_SEA_SCRIPT_RE.test(cur.text)) &&
              !startsWithNoLineStart(cur.text)) ||
              ((prevTok.text.endsWith('-') || prevTok.text.endsWith('/')) &&
                !startsWithNoLineStart(cur.text)))) ||
            (prevTok.kind === 'text' &&
              cur.kind === 'icon' &&
              CJK_OR_SEA_SCRIPT_RE.test(prevTok.text)) ||
            (prevTok.kind === 'icon' &&
              cur.kind === 'text' &&
              CJK_OR_SEA_SCRIPT_RE.test(cur.text) &&
              !startsWithNoLineStart(cur.text)));
        if (canBreakBetween || (!mustStayAttached && clusterWidth + w > maxWidth)) {
          rawUnits.push({ tokens: cluster.slice(), width: clusterWidth, isSpace: false });
          cluster.length = 0;
          clusterWidth = 0;
        }
      }

      cluster.push(cur);
      clusterWidth += w;
      i++;
    }

    if (cluster.length > 0) {
      rawUnits.push({ tokens: cluster, width: clusterWidth, isSpace: false });
    }
  }

  // Merge `[numeric/dice quantifier] + [space] + [icon cluster]` into one non-breaking unit when it fits maxWidth
  const merged: WrapUnit[] = [];
  let u = 0;
  while (u < rawUnits.length) {
    const cur = rawUnits[u];
    const sp = rawUnits[u + 1];
    const next = rawUnits[u + 2];

    if (
      !cur.isSpace &&
      sp?.isSpace &&
      next &&
      !next.isSpace &&
      cur.tokens.length === 1 &&
      cur.tokens[0].kind === 'text' &&
      next.tokens.some((t) => t.kind === 'icon') &&
      QUANTIFIER_TOKEN_RE.test(cur.tokens[0].text) &&
      cur.width + sp.width + next.width <= maxWidth
    ) {
      merged.push({
        tokens: [...cur.tokens, ...sp.tokens, ...next.tokens],
        width: cur.width + sp.width + next.width,
        isSpace: false,
      });
      u += 3;
      continue;
    }

    merged.push(cur);
    u++;
  }

  return merged;
}

function splitLongTextToken(
  token: Extract<MarkupToken, { kind: 'text' }>,
  maxWidth: number,
  fontSize: number,
  measurer: TextMeasurer,
  firstMaxWidth: number = maxWidth
): { token: Extract<MarkupToken, { kind: 'text' }>; width: number }[] {
  const graphemes = splitGraphemes(token.text);
  const simpleOneToOne = graphemes.length === token.text.length;
  const sliceRange = (s: number, e: number) =>
    simpleOneToOne ? token.text.slice(s, e) : graphemes.slice(s, e).join('');
  const result: { token: Extract<MarkupToken, { kind: 'text' }>; width: number }[] = [];
  let start = 0;

  while (start < graphemes.length) {
    const chunkMaxWidth = start === 0 ? firstMaxWidth : maxWidth;
    let bestEnd = start + 1;
    let bestText = graphemes[start];
    let bestWidth = measurer.measureText(bestText, fontSize, token.bold, token.italic);

    if (bestWidth <= chunkMaxWidth && start + 1 < graphemes.length) {
      let step = 1;
      let lo = start + 1;
      let hi = graphemes.length;
      while (start + step <= graphemes.length) {
        const endIdx = start + step;
        const candidate = sliceRange(start, endIdx);
        const w = measurer.measureText(candidate, fontSize, token.bold, token.italic);
        if (w <= chunkMaxWidth) {
          bestEnd = endIdx;
          bestText = candidate;
          bestWidth = w;
          lo = endIdx + 1;
          if (endIdx === graphemes.length) {
            hi = endIdx - 1;
            break;
          }
          step *= 2;
        } else {
          hi = endIdx - 1;
          break;
        }
      }

      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const candidate = sliceRange(start, mid);
        const w = measurer.measureText(candidate, fontSize, token.bold, token.italic);
        if (w <= chunkMaxWidth) {
          bestEnd = mid;
          bestText = candidate;
          bestWidth = w;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }

      const origEnd = bestEnd;
      const origText = bestText;
      const origWidth = bestWidth;
      while (
        bestEnd < graphemes.length &&
        bestEnd > start + 1 &&
        (CJK_NO_LINE_START_RE.test(graphemes[bestEnd]) ||
          CJK_NO_LINE_END_RE.test(graphemes[bestEnd - 1]))
      ) {
        bestEnd -= 1;
      }
      if (
        bestEnd === start + 1 &&
        origEnd > start + 1 &&
        (CJK_NO_LINE_START_RE.test(graphemes[bestEnd]) ||
          CJK_NO_LINE_END_RE.test(graphemes[bestEnd - 1]))
      ) {
        bestEnd = origEnd;
        bestText = origText;
        bestWidth = origWidth;
      } else if (bestEnd !== origEnd) {
        bestText = sliceRange(start, bestEnd);
        bestWidth = measurer.measureText(bestText, fontSize, token.bold, token.italic);
      }
    }

    result.push({
      token: {
        kind: 'text',
        text: bestText,
        bold: token.bold,
        italic: token.italic,
        ...(token.color ? { color: token.color } : {}),
      },
      width: bestWidth,
    });
    start = bestEnd;
  }

  return result;
}

function wrapAtFontSize(
  paragraphs: ParsedParagraph[],
  maxWidth: number,
  fontSize: number,
  measurer: TextMeasurer,
  lineHeightMultiplier: number
): RichTextLayout {
  const lineHeight = fontSize * lineHeightMultiplier;
  const spacerHeight = fontSize * 0.55;
  const dividerHeight = fontSize * 0.65;
  const paragraphGap = fontSize * 0.45;
  const bulletIndent = fontSize * 0.95;
  const laidOutParagraphs: LayoutLine[][] = [];
  let totalHeight = 0;

  paragraphs.forEach((para, pIdx) => {
    const lines: LayoutLine[] = [];
    if (para.isDivider) {
      lines.push({ tokens: [], width: 0, isDivider: true });
      laidOutParagraphs.push(lines);
      totalHeight += dividerHeight;
      return;
    }

    if (para.tokens.length === 0) {
      lines.push({ tokens: [], width: 0, isSpacer: true });
      laidOutParagraphs.push(lines);
      totalHeight += spacerHeight;
      return;
    }

    const isBullet = Boolean(para.isBullet);
    const wrapMaxWidth = isBullet ? Math.max(1, maxWidth - bulletIndent) : maxWidth;
    const units = buildWrapUnits(para.tokens, wrapMaxWidth, fontSize, measurer);
    let currentTokens: MarkupToken[] = [];
    let currentWidth = 0;

    const pushLine = (tokens: MarkupToken[], width: number) => {
      const tokenWidths = tokens.map((t) => measureTokenWidth(t, fontSize, measurer));
      lines.push({
        tokens,
        tokenWidths,
        width: isBullet ? width + bulletIndent : width,
        ...(isBullet ? { isBullet: true, isBulletFirst: lines.length === 0 } : {}),
      });
    };

    for (const unit of units) {
      if (unit.isSpace && currentTokens.length === 0) {
        continue;
      }

      if (currentTokens.length > 0 && currentWidth + unit.width > wrapMaxWidth) {
        while (
          currentTokens.length > 0 &&
          currentTokens[currentTokens.length - 1].kind === 'space'
        ) {
          const removed = currentTokens.pop()!;
          currentWidth -= measureTokenWidth(removed, fontSize, measurer);
        }

        pushLine(currentTokens, currentWidth);
        currentTokens = [];
        currentWidth = 0;

        if (unit.isSpace) {
          continue;
        }
      }

      currentTokens.push(...unit.tokens);
      currentWidth += unit.width;
    }

    if (currentTokens.length > 0) {
      while (
        currentTokens.length > 0 &&
        currentTokens[currentTokens.length - 1].kind === 'space'
      ) {
        const removed = currentTokens.pop()!;
        currentWidth -= measureTokenWidth(removed, fontSize, measurer);
      }
      if (currentTokens.length > 0) {
        pushLine(currentTokens, currentWidth);
      }
    }

    laidOutParagraphs.push(lines);
    totalHeight += lines.length * lineHeight;
    const nextPara = paragraphs[pIdx + 1];
    if (nextPara && nextPara.tokens.length > 0) {
      totalHeight += paragraphGap;
    }
  });

  return {
    fontSize,
    lineHeight,
    paragraphGap,
    paragraphs: laidOutParagraphs,
    totalHeight,
    overflowed: false,
  };
}
