import {
  ESCAPABLE_CHARS,
  IS_DIGIT_RE,
  IS_LETTER_RE,
  isClosingMultiplicationStar,
  isEscaped,
  isLiteralMultiplicationStar,
  normalizeInlineHexColor,
  parseClosingColorTag,
  parseOpeningColorTag,
  resolveInlineColorValue,
} from './markupHelpers';

export interface SelectionWrapResult {
  text: string;
  selectionStart: number;
  selectionEnd: number;
  truncated: boolean;
}

function hasInternalUnescapedMarker(inner: string, marker: '**' | '*'): boolean {
  let i = 0;
  while (i < inner.length) {
    if (inner[i] === '\\' && i + 1 < inner.length) {
      i += 2;
      continue;
    }
    if (inner[i] === '*') {
      let run = 0;
      while (i + run < inner.length && inner[i + run] === '*') run++;
      if (marker === '**') {
        if (run === 2) {
          const prevCh = i > 0 ? inner[i - 1] : '';
          const nextCh = i + 2 < inner.length ? inner[i + 2] : '';
          const isExponentOp =
            IS_DIGIT_RE.test(prevCh) && (IS_DIGIT_RE.test(nextCh) || IS_LETTER_RE.test(nextCh));
          if (!isExponentOp) return true;
        } else if (run === 3) {
          return true;
        }
      } else {
        if (run === 1) {
          const prevCh = i > 0 ? inner[i - 1] : '';
          const nextCh = i + 1 < inner.length ? inner[i + 1] : '';
          if (isLiteralMultiplicationStar(prevCh, nextCh)) {
            i++;
            continue;
          }
        }
        if (run === 1 || run === 3) return true;
      }
      i += run;
      continue;
    }
    i++;
  }
  return false;
}

function stripInternalMarker(inner: string, marker: '**' | '*'): string {
  let out = '';
  let i = 0;
  while (i < inner.length) {
    if (inner[i] === '\\' && i + 1 < inner.length) {
      out += inner.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (inner[i] === '*') {
      let run = 0;
      while (i + run < inner.length && inner[i + run] === '*') run++;
      if (marker === '**') {
        if (run === 2) {
          const prevCh = i > 0 ? inner[i - 1] : '';
          const nextCh = i + 2 < inner.length ? inner[i + 2] : '';
          const isExponentOp =
            IS_DIGIT_RE.test(prevCh) && (IS_DIGIT_RE.test(nextCh) || IS_LETTER_RE.test(nextCh));
          if (isExponentOp) {
            out += '**';
          }
        } else if (run === 3) {
          out += '*';
        } else {
          out += inner.slice(i, i + run);
        }
      } else {
        if (run === 1) {
          const prevCh = i > 0 ? inner[i - 1] : '';
          const nextCh = i + 1 < inner.length ? inner[i + 1] : '';
          if (isLiteralMultiplicationStar(prevCh, nextCh)) {
            out += '*';
          }
        } else if (run === 3) {
          out += '**';
        } else {
          out += inner.slice(i, i + run);
        }
      }
      i += run;
      continue;
    }
    out += inner[i];
    i++;
  }
  return out;
}

function hasExactWrappingMarker(str: string, marker: '**' | '*'): boolean {
  if (marker === '**') {
    if (str.length <= 4 || !str.startsWith('**') || !str.endsWith('**')) return false;
    if (str.startsWith('****') || str.endsWith('****')) return false;
    if (isEscaped(str, str.length - 2)) return false;
    return !hasInternalUnescapedMarker(str.slice(2, -2), '**');
  }
  if (str.length <= 2 || !str.startsWith('*') || !str.endsWith('*')) return false;
  if (str.startsWith('****') || str.endsWith('****')) return false;
  if ((str.startsWith('**') && !str.startsWith('***')) || (str.endsWith('**') && !str.endsWith('***'))) {
    return false;
  }
  if (isEscaped(str, str.length - 1)) return false;
  return !hasInternalUnescapedMarker(str.slice(1, -1), '*');
}

function isOpeningStarMarkerAtLineEnd(beforeWithoutMarker: string, marker: '**' | '*'): boolean {
  const lastNl = beforeWithoutMarker.lastIndexOf('\n');
  const rawLinePrefix = lastNl === -1 ? beforeWithoutMarker : beforeWithoutMarker.slice(lastNl + 1);
  const linePrefix = rawLinePrefix.replace(/^\s*[-•*]\s+/, '');
  let boldOpen = false;
  let italicOpen = false;
  let i = 0;
  while (i < linePrefix.length) {
    if (linePrefix[i] === '\\' && i + 1 < linePrefix.length) {
      i += 2;
      continue;
    }
    if (linePrefix[i] === '*') {
      let run = 0;
      while (i + run < linePrefix.length && linePrefix[i + run] === '*') run++;
      if (run === 3) {
        const prevCh = i > 0 ? linePrefix[i - 1] : '';
        const nextCh = i + 3 < linePrefix.length ? linePrefix[i + 3] : '';
        if (!boldOpen && !italicOpen) {
          if (nextCh && !/\s/.test(nextCh)) {
            boldOpen = true;
            italicOpen = true;
          }
        } else if (prevCh && !/\s/.test(prevCh)) {
          boldOpen = !boldOpen;
          italicOpen = !italicOpen;
        }
      } else if (run === 2) {
        const prevCh = i > 0 ? linePrefix[i - 1] : '';
        const nextCh = i + 2 < linePrefix.length ? linePrefix[i + 2] : '';
        const isExponentOp =
          IS_DIGIT_RE.test(prevCh) && (IS_DIGIT_RE.test(nextCh) || IS_LETTER_RE.test(nextCh));
        if (!isExponentOp) {
          if (!boldOpen) {
            if (nextCh && !/\s/.test(nextCh)) boldOpen = true;
          } else if (prevCh && !/\s/.test(prevCh)) {
            boldOpen = false;
          }
        }
      } else if (run === 1) {
        const prevCh = i > 0 ? linePrefix[i - 1] : '';
        const nextCh = i + 1 < linePrefix.length ? linePrefix[i + 1] : '';
        if (!italicOpen) {
          if (!isLiteralMultiplicationStar(prevCh, nextCh) && nextCh && !/\s/.test(nextCh)) {
            italicOpen = true;
          }
        } else if (prevCh && !/\s/.test(prevCh) && !isClosingMultiplicationStar(linePrefix, i)) {
          italicOpen = false;
        }
      }
      i += run;
      continue;
    }
    i++;
  }
  return marker === '**' ? !boldOpen : !italicOpen;
}

function applyMultiLineSelectionWrapper(
  text: string,
  safeStart: number,
  safeEnd: number,
  before: string,
  rawSel: string,
  after: string,
  atLineStart: boolean,
  atLineEnd: boolean,
  maxLength: number,
  hasWrapper: (content: string) => boolean,
  unwrapContent: (content: string) => string,
  wrapContent: (content: string) => string
): SelectionWrapResult {
  const rawLines = rawSel.split('\n');
  const parsedLines = rawLines.map((line, idx) => {
    const lineStartsAtStart = idx > 0 || atLineStart;
    const lineEndsAtEnd = idx < rawLines.length - 1 || atLineEnd;
    const lTrimmed = line.trim();
    if (!lTrimmed || (lineStartsAtStart && lineEndsAtEnd && /^-{3,}$/.test(lTrimmed))) {
      return { raw: line, prefix: '', content: '', trail: '', skip: true };
    }
    const bulletMatch = lineStartsAtStart ? line.match(/^(\s*[-•*]\s+)(.+?)(\s*)$/) : null;
    if (bulletMatch) {
      return {
        raw: line,
        prefix: bulletMatch[1],
        content: bulletMatch[2].trim(),
        trail: bulletMatch[3],
        skip: false,
      };
    }
    const lLead = line.match(/^\s+/)?.[0] ?? '';
    const lTrail = line.match(/\s+$/)?.[0] ?? '';
    return { raw: line, prefix: lLead, content: lTrimmed, trail: lTrail, skip: false };
  });
  const wrappable = parsedLines.filter((p) => !p.skip);
  if (wrappable.length === 0) {
    return { text, selectionStart: safeStart, selectionEnd: safeEnd, truncated: false };
  }
  const allWrapped = wrappable.every((p) => hasWrapper(p.content));
  const wrappedLines = parsedLines
    .map((p) => {
      if (p.skip) return p.raw;
      if (allWrapped) {
        return `${p.prefix}${unwrapContent(p.content)}${p.trail}`;
      }
      if (hasWrapper(p.content)) {
        return p.raw;
      }
      return `${p.prefix}${wrapContent(p.content)}${p.trail}`;
    })
    .join('\n');
  const candidate = `${before}${wrappedLines}${after}`;
  if (candidate.length <= maxLength) {
    return {
      text: candidate,
      selectionStart: before.length,
      selectionEnd: before.length + wrappedLines.length,
      truncated: false,
    };
  }
  return { text, selectionStart: safeStart, selectionEnd: safeEnd, truncated: true };
}

/**
 * Wraps a text selection with `**` (bold) or `*` (italic) markup while keeping
 * leading/trailing whitespace outside the delimiters so `parseMarkup` always parses it cleanly.
 */
export function wrapSelectionWithMarkup(
  text: string,
  start: number,
  end: number,
  marker: '**' | '*',
  maxLength = 4000
): SelectionWrapResult {
  const safeStart = Math.max(0, Math.min(start, text.length));
  const safeEnd = Math.max(safeStart, Math.min(end, text.length));
  const before = text.slice(0, safeStart);
  const rawSel = text.slice(safeStart, safeEnd);
  const after = text.slice(safeEnd);

  const atLineStart = before.length === 0 || before.endsWith('\n');
  const atLineEnd = after.length === 0 || after.startsWith('\n');

  const leadMatch = rawSel.match(/^\s+/);
  const trailMatch = rawSel.match(/\s+$/);
  const leadWs = leadMatch ? leadMatch[0] : '';
  const core = rawSel.trim();
  const trailWs = core.length > 0 && trailMatch ? trailMatch[0] : '';

  if (core.includes('\n')) {
    return applyMultiLineSelectionWrapper(
      text,
      safeStart,
      safeEnd,
      before,
      rawSel,
      after,
      atLineStart,
      atLineEnd,
      maxLength,
      (c) => hasExactWrappingMarker(c, marker),
      (c) => c.slice(marker.length, -marker.length),
      (c) => {
        const cleaned = hasInternalUnescapedMarker(c, marker) ? stripInternalMarker(c, marker) : c;
        const innerLine = cleaned.length > 0 ? cleaned : 'text';
        return `${marker}${innerLine}${marker}`;
      }
    );
  }

  if (core.length > 0 && atLineStart && atLineEnd && /^-{3,}$/.test(core)) {
    return { text, selectionStart: safeStart, selectionEnd: safeEnd, truncated: false };
  }

  const singleBulletMatch =
    atLineStart ? (rawSel.match(/^(\s*[-•*]\s+)(.+?)(\s*)$/) ?? null) : null;
  if (singleBulletMatch && singleBulletMatch[2].trim().length > 0) {
    const bulletPrefix = singleBulletMatch[1];
    const bulletCore = singleBulletMatch[2].trim();
    const bulletLeadWs = singleBulletMatch[2].match(/^\s+/)?.[0] ?? '';
    const bulletTrailWs = `${singleBulletMatch[2].match(/\s+$/)?.[0] ?? ''}${singleBulletMatch[3]}`;
    if (hasExactWrappingMarker(bulletCore, marker)) {
      const innerBullet = bulletCore.slice(marker.length, -marker.length);
      const unwrapped = `${before}${bulletPrefix}${bulletLeadWs}${innerBullet}${bulletTrailWs}${after}`;
      const nextStart = before.length + bulletPrefix.length + bulletLeadWs.length;
      return {
        text: unwrapped,
        selectionStart: nextStart,
        selectionEnd: nextStart + innerBullet.length,
        truncated: false,
      };
    }
    const strippedBulletCore = hasInternalUnescapedMarker(bulletCore, marker)
      ? stripInternalMarker(bulletCore, marker)
      : bulletCore;
    const cleanBulletCore = strippedBulletCore.length > 0 ? strippedBulletCore : 'text';
    const wrappedBullet = `${marker}${cleanBulletCore}${marker}`;
    const candidate = `${before}${bulletPrefix}${bulletLeadWs}${wrappedBullet}${bulletTrailWs}${after}`;
    if (candidate.length <= maxLength) {
      const innerStart = before.length + bulletPrefix.length + bulletLeadWs.length + marker.length;
      return {
        text: candidate,
        selectionStart: innerStart,
        selectionEnd: innerStart + cleanBulletCore.length,
        truncated: false,
      };
    }
    return { text, selectionStart: safeStart, selectionEnd: safeEnd, truncated: true };
  }

  const inclusiveMarkerEscaped = leadWs.length === 0 && isEscaped(before, before.length);
  if (core.length > 0 && !inclusiveMarkerEscaped && hasExactWrappingMarker(core, marker)) {
    const innerCore = core.slice(marker.length, -marker.length);
    const unwrapped = `${before}${leadWs}${innerCore}${trailWs}${after}`;
    const nextStart = before.length + leadWs.length;
    return {
      text: unwrapped,
      selectionStart: nextStart,
      selectionEnd: nextStart + innerCore.length,
      truncated: false,
    };
  }

  if (
    core.length > 0 &&
    leadWs.length === 0 &&
    trailWs.length === 0 &&
    before.endsWith(marker) &&
    after.startsWith(marker)
  ) {
    let beforeStars = 0;
    while (beforeStars < before.length && before[before.length - 1 - beforeStars] === '*') {
      beforeStars++;
    }
    let afterStars = 0;
    while (afterStars < after.length && after[afterStars] === '*') {
      afterStars++;
    }
    const beforeRunStart = before.length - beforeStars;
    const effectiveBeforeStars = isEscaped(before, beforeRunStart)
      ? Math.max(0, beforeStars - 1)
      : beforeStars;
    const afterEscaped = isEscaped(core, core.length);
    const validOuterStars =
      !afterEscaped &&
      (effectiveBeforeStars === marker.length || effectiveBeforeStars === 3) &&
      (afterStars === marker.length || afterStars === 3) &&
      isOpeningStarMarkerAtLineEnd(before.slice(0, before.length - marker.length), marker);
    if (validOuterStars) {
      if (!hasInternalUnescapedMarker(core, marker)) {
        const unwrapped = `${before.slice(0, -marker.length)}${core}${after.slice(marker.length)}`;
        const nextStart = before.length - marker.length;
        return {
          text: unwrapped,
          selectionStart: nextStart,
          selectionEnd: nextStart + core.length,
          truncated: false,
        };
      }
      const mergedCore = stripInternalMarker(core, marker);
      const nextText = `${before}${mergedCore}${after}`;
      return {
        text: nextText,
        selectionStart: before.length,
        selectionEnd: before.length + mergedCore.length,
        truncated: false,
      };
    }
  }

  if (rawSel.length > 0 && core.length === 0) {
    const wsLead = /\S$/.test(before) ? ' ' : '';
    const wsTrail = /^\S/.test(after) ? ' ' : '';
    const inner = 'text';
    const candidate = `${before}${wsLead}${marker}${inner}${marker}${wsTrail}${after}`;
    if (candidate.length <= maxLength) {
      const innerStart = before.length + wsLead.length + marker.length;
      return {
        text: candidate,
        selectionStart: innerStart,
        selectionEnd: innerStart + inner.length,
        truncated: false,
      };
    }
    return { text, selectionStart: safeStart, selectionEnd: safeEnd, truncated: true };
  }

  const cleanedCore =
    core.length > 0 && hasInternalUnescapedMarker(core, marker)
      ? stripInternalMarker(core, marker)
      : core;
  const inner = cleanedCore.length > 0 ? cleanedCore : 'text';
  const wrapped = `${marker}${inner}${marker}`;
  const candidate = `${before}${leadWs}${wrapped}${trailWs}${after}`;

  if (candidate.length <= maxLength) {
    const innerStart = before.length + leadWs.length + marker.length;
    return {
      text: candidate,
      selectionStart: innerStart,
      selectionEnd: innerStart + inner.length,
      truncated: false,
    };
  }

  return {
    text,
    selectionStart: safeStart,
    selectionEnd: safeEnd,
    truncated: true,
  };
}

/**
 * Wraps or toggles an inline color tag `[tag]...[/]` around a text selection while keeping
 * leading/trailing whitespace and bullet prefixes outside the delimiters.
 */
export function wrapSelectionWithColorMarkup(
  text: string,
  start: number,
  end: number,
  colorTag: string,
  maxLength = 4000
): SelectionWrapResult {
  const safeStart = Math.max(0, Math.min(start, text.length));
  const safeEnd = Math.max(safeStart, Math.min(end, text.length));
  const cleanedTag = colorTag
    .trim()
    .replace(/^\[+|\]+$/g, '')
    .trim()
    .replace(/^color=/i, '')
    .trim();
  if (!resolveInlineColorValue(cleanedTag)) {
    return { text, selectionStart: safeStart, selectionEnd: safeEnd, truncated: false };
  }
  const normalizedHex = normalizeInlineHexColor(cleanedTag);
  const tagName = normalizedHex ?? cleanedTag.toLowerCase();
  const openTag = `[${tagName}]`;
  const closeTag = '[/]';

  const before = text.slice(0, safeStart);
  const rawSel = text.slice(safeStart, safeEnd);
  const after = text.slice(safeEnd);
  const atLineStart = before.length === 0 || before.endsWith('\n');
  const atLineEnd = after.length === 0 || after.startsWith('\n');

  const leadMatch = rawSel.match(/^\s+/);
  const trailMatch = rawSel.match(/\s+$/);
  const leadWs = leadMatch ? leadMatch[0] : '';
  const core = rawSel.trim();
  const trailWs = core.length > 0 && trailMatch ? trailMatch[0] : '';

  const hasBalancedColorSpans = (inner: string): boolean => {
    let depth = 0;
    let i = 0;
    while (i < inner.length) {
      if (inner[i] === '\\' && i + 1 < inner.length && ESCAPABLE_CHARS.has(inner[i + 1])) {
        i += 2;
        continue;
      }
      if (inner[i] === '[') {
        const closeEnd = parseClosingColorTag(inner, i);
        if (closeEnd !== null) {
          depth--;
          if (depth < 0) return false;
          i = closeEnd;
          continue;
        }
        const openMatch = parseOpeningColorTag(inner, i);
        if (openMatch) {
          depth++;
          i = openMatch.endIndex;
          continue;
        }
      }
      i++;
    }
    return depth === 0;
  };

  const findTrailingColorCloseStart = (str: string): number => {
    const lastOpen = str.lastIndexOf('[');
    if (lastOpen === -1) return -1;
    const closeEnd = parseClosingColorTag(str, lastOpen);
    return closeEnd === str.length ? lastOpen : -1;
  };

  const hasExactColorWrapper = (str: string): boolean => {
    const low = str.toLowerCase();
    const lowOpen = openTag.toLowerCase();
    if (!low.startsWith(lowOpen)) return false;
    const closeStart = findTrailingColorCloseStart(str);
    if (closeStart <= openTag.length) return false;
    const inner = str.slice(openTag.length, closeStart);
    if (isEscaped(inner, inner.length)) return false;
    return hasBalancedColorSpans(inner);
  };

  const stripColorWrapper = (str: string): string => {
    const closeStart = findTrailingColorCloseStart(str);
    return closeStart > openTag.length ? str.slice(openTag.length, closeStart) : str;
  };

  if (core.includes('\n')) {
    return applyMultiLineSelectionWrapper(
      text,
      safeStart,
      safeEnd,
      before,
      rawSel,
      after,
      atLineStart,
      atLineEnd,
      maxLength,
      hasExactColorWrapper,
      stripColorWrapper,
      (c) => `${openTag}${c}${closeTag}`
    );
  }

  if (core.length > 0 && atLineStart && atLineEnd && /^-{3,}$/.test(core)) {
    return { text, selectionStart: safeStart, selectionEnd: safeEnd, truncated: false };
  }

  const singleBulletMatch =
    atLineStart ? (rawSel.match(/^(\s*[-•*]\s+)(.+?)(\s*)$/) ?? null) : null;
  if (singleBulletMatch && singleBulletMatch[2].trim().length > 0) {
    const bulletPrefix = singleBulletMatch[1];
    const bulletCore = singleBulletMatch[2].trim();
    const bulletLeadWs = singleBulletMatch[2].match(/^\s+/)?.[0] ?? '';
    const bulletTrailWs = `${singleBulletMatch[2].match(/\s+$/)?.[0] ?? ''}${singleBulletMatch[3]}`;
    if (hasExactColorWrapper(bulletCore)) {
      const inner = stripColorWrapper(bulletCore);
      const unwrapped = `${before}${bulletPrefix}${bulletLeadWs}${inner}${bulletTrailWs}${after}`;
      const nextStart = before.length + bulletPrefix.length + bulletLeadWs.length;
      return {
        text: unwrapped,
        selectionStart: nextStart,
        selectionEnd: nextStart + inner.length,
        truncated: false,
      };
    }
    const candidate = `${before}${bulletPrefix}${bulletLeadWs}${openTag}${bulletCore}${closeTag}${bulletTrailWs}${after}`;
    if (candidate.length <= maxLength) {
      const innerStart = before.length + bulletPrefix.length + bulletLeadWs.length + openTag.length;
      return {
        text: candidate,
        selectionStart: innerStart,
        selectionEnd: innerStart + bulletCore.length,
        truncated: false,
      };
    }
    return { text, selectionStart: safeStart, selectionEnd: safeEnd, truncated: true };
  }

  const inclusiveColorEscaped = leadWs.length === 0 && isEscaped(before, before.length);
  if (core.length > 0 && !inclusiveColorEscaped && hasExactColorWrapper(core)) {
    const innerCore = stripColorWrapper(core);
    const unwrapped = `${before}${leadWs}${innerCore}${trailWs}${after}`;
    const nextStart = before.length + leadWs.length;
    return {
      text: unwrapped,
      selectionStart: nextStart,
      selectionEnd: nextStart + innerCore.length,
      truncated: false,
    };
  }

  const afterColorCloseEnd = parseClosingColorTag(after, 0);
  if (
    core.length > 0 &&
    leadWs.length === 0 &&
    trailWs.length === 0 &&
    before.toLowerCase().endsWith(openTag.toLowerCase()) &&
    afterColorCloseEnd !== null
  ) {
    if (
      !isEscaped(before, before.length - openTag.length) &&
      !isEscaped(core, core.length) &&
      hasBalancedColorSpans(core)
    ) {
      const unwrapped = `${before.slice(0, -openTag.length)}${core}${after.slice(afterColorCloseEnd)}`;
      const nextStart = before.length - openTag.length;
      return {
        text: unwrapped,
        selectionStart: nextStart,
        selectionEnd: nextStart + core.length,
        truncated: false,
      };
    }
  }

  if (rawSel.length > 0 && core.length === 0) {
    const wsLead = /\S$/.test(before) ? ' ' : '';
    const wsTrail = /^\S/.test(after) ? ' ' : '';
    const inner = 'text';
    const candidate = `${before}${wsLead}${openTag}${inner}${closeTag}${wsTrail}${after}`;
    if (candidate.length <= maxLength) {
      const innerStart = before.length + wsLead.length + openTag.length;
      return {
        text: candidate,
        selectionStart: innerStart,
        selectionEnd: innerStart + inner.length,
        truncated: false,
      };
    }
    return { text, selectionStart: safeStart, selectionEnd: safeEnd, truncated: true };
  }

  const inner = core.length > 0 ? core : 'text';
  const candidate = `${before}${leadWs}${openTag}${inner}${closeTag}${trailWs}${after}`;
  if (candidate.length <= maxLength) {
    const innerStart = before.length + leadWs.length + openTag.length;
    return {
      text: candidate,
      selectionStart: innerStart,
      selectionEnd: innerStart + inner.length,
      truncated: false,
    };
  }

  return {
    text,
    selectionStart: safeStart,
    selectionEnd: safeEnd,
    truncated: true,
  };
}
