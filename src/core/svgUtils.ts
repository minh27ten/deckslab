import { MAX_DATA_URL_CHARS } from './sanitizePrimitives';

function decodeBase64Utf8(base64Payload: string): string | null {
  let cleaned = base64Payload.replace(/\s+/g, '');
  if (/%[0-9A-Fa-f]{2}/.test(cleaned)) {
    cleaned = decodeURIComponent(cleaned).replace(/\s+/g, '');
  }
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    const code = binary.charCodeAt(i);
    // Reject UTF-16 BOMs or XML-1.0-illegal C0 control bytes (e.g., NUL 0x00, ESC 0x1B)
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) return null;
    bytes[i] = code;
  }
  if (
    bytes.length >= 2 &&
    ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))
  ) {
    return null;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const CHUNK = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK)));
  }
  return btoa(parts.join(''));
}

const XML_ILLEGAL_C0_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;

function decodePercentPayloadSafe(payload: string): string | null {
  try {
    const decoded = decodeURIComponent(payload);
    return XML_ILLEGAL_C0_RE.test(decoded) ? null : decoded;
  } catch {
    // Decode contiguous valid UTF-8 %XX runs while preserving literal unescaped `%` (e.g. `width="100%"`),
    // and fail closed on any invalid UTF-8 byte sequence (such as `%FF` or UTF-16 BOM `%FF%FE`).
    let out = '';
    let i = 0;
    while (i < payload.length) {
      if (payload[i] === '%' && i + 2 < payload.length && /^[0-9A-Fa-f]{2}$/.test(payload.slice(i + 1, i + 3))) {
        const bytes: number[] = [];
        while (
          i + 2 < payload.length &&
          payload[i] === '%' &&
          /^[0-9A-Fa-f]{2}$/.test(payload.slice(i + 1, i + 3))
        ) {
          bytes.push(parseInt(payload.slice(i + 1, i + 3), 16));
          i += 3;
        }
        for (let b = 0; b < bytes.length; b++) {
          if (bytes[b] < 0x20 && bytes[b] !== 0x09 && bytes[b] !== 0x0a && bytes[b] !== 0x0d) {
            return null;
          }
        }
        if (
          bytes.length >= 2 &&
          ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))
        ) {
          return null;
        }
        try {
          if (typeof TextDecoder !== 'undefined') {
            out += new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
          } else {
            const hex = bytes.map((b) => `%${b.toString(16).padStart(2, '0')}`).join('');
            out += decodeURIComponent(hex);
          }
        } catch {
          return null;
        }
        continue;
      }
      out += payload[i];
      i++;
    }
    return XML_ILLEGAL_C0_RE.test(out) ? null : out;
  }
}

function normalizeSvgDataUrlHeader(dataUrl: string): { normalizedDataUrl: string; normalizedHeader: string } {
  const commaIdx = dataUrl.indexOf(',');
  const normalizedHeader =
    commaIdx === -1
      ? dataUrl.replace(/[\u0000-\u0020]+/g, '')
      : dataUrl.slice(0, commaIdx).replace(/[\u0000-\u0020]+/g, '');
  const normalizedDataUrl =
    commaIdx === -1 ? normalizedHeader : `${normalizedHeader}${dataUrl.slice(commaIdx)}`;
  return { normalizedDataUrl, normalizedHeader };
}

function decodeSvgPayload(dataUrl: string): string | null {
  if (!/^data:image\/svg\+xml/i.test(dataUrl)) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(5, commaIdx);
  const parts = header.split(';').map((p) => p.trim());
  if (!parts[0] || parts[0].toLowerCase() !== 'image/svg+xml') return null;

  let isBase64 = false;
  for (let i = 1; i < parts.length; i++) {
    const param = parts[i];
    if (!param) continue;
    const lower = param.toLowerCase();
    if (lower === 'base64') {
      isBase64 = true;
    } else if (lower.startsWith('charset=')) {
      const cs = lower.slice(8).replace(/^["']|["']$/g, '').trim();
      if (cs !== 'utf-8' && cs !== 'utf8') {
        return null;
      }
    }
  }

  const payload = dataUrl.slice(commaIdx + 1);
  const decoded = isBase64 ? decodeBase64Utf8(payload) : decodePercentPayloadSafe(payload);
  if (!decoded || XML_ILLEGAL_C0_RE.test(decoded)) return null;
  return decoded;
}

const NAMED_XML_ENTITIES: Record<string, string> = {
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  amp: '&',
};

function decodeXmlEntitiesForValue(text: string): string {
  return text.replace(
    /&(?:#(?:x([0-9a-fA-F]+)|(\d+))|(quot|apos|lt|gt|amp));/gi,
    (full, hex, dec, named) => {
      if (named) {
        return NAMED_XML_ENTITIES[named.toLowerCase()] ?? full;
      }
      const cp = hex ? parseInt(hex, 16) : parseInt(dec, 10);
      if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
        return full;
      }
      try {
        return String.fromCodePoint(cp);
      } catch {
        return full;
      }
    }
  );
}

function endsWithCssUrlFnName(tail: string): boolean {
  const match = /((?:\\[0-9a-fA-F]{1,6}[ \t\n]?|\\[^\n0-9a-fA-F]|[A-Za-z0-9_-])+)$/.exec(tail);
  if (!match) return false;
  const prefixIdx = match.index - 1;
  if (prefixIdx >= 0 && /[A-Za-z0-9_-]/.test(tail[prefixIdx])) return false;
  const unescaped = match[1]
    .replace(/\\([0-9a-fA-F]{1,6})[ \t\n]?/g, (full, hex) => {
      const cp = parseInt(hex, 16);
      if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff) return full;
      try {
        return String.fromCodePoint(cp);
      } catch {
        return full;
      }
    })
    .replace(/\\([^\n0-9a-fA-F])/g, '$1');
  return unescaped.toLowerCase() === 'url';
}

function consumeCssEscape(str: string, pos: number): number {
  if (pos + 1 >= str.length) return str.length;
  if (/[0-9A-Fa-f]/.test(str[pos + 1])) {
    let k = pos + 1;
    while (k < str.length && k < pos + 7 && /[0-9A-Fa-f]/.test(str[k])) {
      k++;
    }
    if (k < str.length && (str[k] === ' ' || str[k] === '\t' || str[k] === '\n')) {
      k++;
    }
    return k;
  }
  return pos + 2;
}

function stripCssComments(text: string): string {
  const normalized = text.replace(/\r\n?|[\f]/g, '\n');
  const chunks: string[] = [];
  let recentTail = '';
  const pushChunk = (s: string) => {
    if (!s) return;
    chunks.push(s);
    recentTail =
      s.length >= 64
        ? s.slice(-64)
        : recentTail.length + s.length > 64
          ? (recentTail + s).slice(-64)
          : recentTail + s;
  };
  let segStart = 0;
  let i = 0;
  let quote: '"' | "'" | null = null;
  while (i < normalized.length) {
    const ch = normalized[i];
    if (quote) {
      if (ch === '\\') {
        i = consumeCssEscape(normalized, i);
        continue;
      }
      if (ch === quote || ch === '\n') {
        quote = null;
      }
      i++;
      continue;
    }
    if (ch === '\\') {
      i = consumeCssEscape(normalized, i);
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      i++;
      continue;
    }
    // Unquoted CSS url(...) tokens treat `/*` literally until `)` per CSS Syntax Level 3 §4.3.6
    if (ch === '(') {
      if (i > segStart) {
        pushChunk(normalized.slice(segStart, i));
        segStart = i;
      }
      if (endsWithCssUrlFnName(recentTail)) {
        let peek = i + 1;
        while (peek < normalized.length && (normalized[peek] === ' ' || normalized[peek] === '\t' || normalized[peek] === '\n')) {
          peek++;
        }
        if (peek < normalized.length && normalized[peek] !== '"' && normalized[peek] !== "'") {
          const urlStart = i;
          i = peek;
          while (i < normalized.length) {
            const uCh = normalized[i];
            if (uCh === '\\') {
              i = consumeCssEscape(normalized, i);
              continue;
            }
            i++;
            if (uCh === ')') break;
          }
          pushChunk(normalized.slice(urlStart, i));
          segStart = i;
          continue;
        }
      }
    }
    if (ch === '/' && normalized[i + 1] === '*') {
      if (i > segStart) {
        pushChunk(normalized.slice(segStart, i));
      }
      const end = normalized.indexOf('*/', i + 2);
      if (end === -1) {
        segStart = normalized.length;
        break;
      }
      i = end + 2;
      segStart = i;
      continue;
    }
    i++;
  }
  if (segStart < normalized.length) {
    chunks.push(normalized.slice(segStart));
  }
  return chunks.join('');
}

function unescapeCssForInspection(text: string): string {
  const normalized = text.replace(/\r\n?|[\f]/g, '\n');
  let out = '';
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i];
    if (ch === '\\' && i + 1 < normalized.length) {
      const next = normalized[i + 1];
      if (next === '\n') {
        i += 2;
        continue;
      }
      const hexMatch = /^([0-9a-fA-F]{1,6})[ \t\n]?/.exec(normalized.slice(i + 1, i + 8));
      if (hexMatch) {
        const cp = parseInt(hexMatch[1], 16);
        if (!Number.isFinite(cp) || cp === 0 || (cp >= 0xd800 && cp <= 0xdfff) || cp > 0x10ffff) {
          out += '\uFFFD';
        } else {
          try {
            out += String.fromCodePoint(cp);
          } catch {
            out += '\uFFFD';
          }
        }
        i += 1 + hexMatch[0].length;
        continue;
      }
      out += next;
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function unescapeCssPreservingStructure(text: string, commentsAlreadyStripped = false): string {
  const stripped = (commentsAlreadyStripped ? text : stripCssComments(text)).replace(/\r\n?|[\f]/g, '\n');
  let out = '';
  let i = 0;
  while (i < stripped.length) {
    const ch = stripped[i];
    if (ch === '\\' && i + 1 < stripped.length) {
      const next = stripped[i + 1];
      if (next === '\n') {
        i += 2;
        continue;
      }
      const hexMatch = /^([0-9a-fA-F]{1,6})[ \t\n]?/.exec(stripped.slice(i + 1, i + 8));
      if (hexMatch) {
        const cp = parseInt(hexMatch[1], 16);
        if (Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff) {
          try {
            const decoded = String.fromCodePoint(cp);
            if (decoded === '\n' || decoded === '\r' || decoded === '\f') {
              // Keep line-break hex escapes escaped so CSS <bad-string-token> rules cannot desync quotes
              out += `\\${cp.toString(16)}`;
            } else if (
              decoded === '"' ||
              decoded === "'" ||
              decoded === '\\' ||
              decoded === '(' ||
              decoded === ')'
            ) {
              out += `\\${decoded}`;
            } else {
              out += decoded;
            }
            i += 1 + hexMatch[0].length;
            continue;
          } catch {
            // Preserve invalid codepoint escape verbatim
          }
        }
        out += ch;
        i++;
        continue;
      }
      if (next === '"' || next === "'" || next === '\\' || next === '(' || next === ')') {
        out += `\\${next}`;
      } else {
        out += next;
      }
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function parseViewBoxValue(raw: string | undefined): { width: number; height: number } | null {
  if (!raw) return null;
  const parts = raw
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const vbW = parts[2];
  const vbH = parts[3];
  if (vbW <= 0 || vbH <= 0) return null;
  return { width: vbW, height: vbH };
}

const CSS_UNIT_TO_PX: Record<string, number> = {
  '': 1,
  px: 1,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
};

function parseNumericAttrValue(rawVal: string | undefined): number | null {
  if (!rawVal) return null;
  const match = rawVal
    .trim()
    .match(/^((?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))\s*(px|pt|pc|in|cm|mm)?$/i);
  if (!match) return null;
  const raw = Number(match[1]);
  const unit = (match[2] ?? '').toLowerCase();
  const scale = CSS_UNIT_TO_PX[unit] ?? 1;
  const val = raw * scale;
  return Number.isFinite(val) && val > 0 ? val : null;
}

function findDoctypeEnd(decoded: string, start: number): number {
  let i = start + 9;
  let bracketDepth = 0;
  let quote: '"' | "'" | null = null;

  while (i < decoded.length) {
    const ch = decoded[i];
    if (quote) {
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (decoded.startsWith('<!--', i)) {
      const commentEnd = decoded.indexOf('-->', i + 4);
      if (commentEnd === -1) return -1;
      i = commentEnd + 3;
      continue;
    }
    if (decoded.startsWith('<?', i)) {
      const piEnd = decoded.indexOf('?>', i + 2);
      if (piEnd === -1) return -1;
      i = piEnd + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '[') {
      bracketDepth++;
    } else if (ch === ']' && bracketDepth > 0) {
      bracketDepth--;
    } else if (ch === '>' && bracketDepth === 0) {
      return i + 1;
    }
    i++;
  }
  return -1;
}

const STICKY_WS_RE = /\s+/y;
const STICKY_DOCTYPE_RE = /<!DOCTYPE\b/iy;
const STICKY_ROOT_SVG_RE = /<((?:[a-zA-Z0-9_-]+:)?svg)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/iy;

function findRootSvgTag(
  decoded: string
): { index: number; fullMatch: string; tagName: string; attrs: string } | null {
  let pos = decoded.startsWith('\uFEFF') ? 1 : 0;
  const len = decoded.length;
  while (pos < len) {
    STICKY_WS_RE.lastIndex = pos;
    const ws = STICKY_WS_RE.exec(decoded);
    if (ws) {
      pos = STICKY_WS_RE.lastIndex;
      continue;
    }
    if (decoded.startsWith('<!--', pos)) {
      const end = decoded.indexOf('-->', pos + 4);
      if (end === -1) return null;
      pos = end + 3;
      continue;
    }
    if (decoded.startsWith('<?', pos)) {
      const end = decoded.indexOf('?>', pos + 2);
      if (end === -1) return null;
      pos = end + 2;
      continue;
    }
    STICKY_DOCTYPE_RE.lastIndex = pos;
    if (STICKY_DOCTYPE_RE.test(decoded)) {
      const end = findDoctypeEnd(decoded, pos);
      if (end === -1) return null;
      pos = end;
      continue;
    }
    break;
  }

  STICKY_ROOT_SVG_RE.lastIndex = pos;
  const match = STICKY_ROOT_SVG_RE.exec(decoded);
  if (!match) return null;
  return { index: pos, fullMatch: match[0], tagName: match[1], attrs: match[2] };
}

function scaleToMaxSide(w: number, h: number, maxSide: number): { width: number; height: number } {
  if (w >= h) {
    return {
      width: maxSide,
      height: Math.max(1, Math.round(maxSide * (h / w))),
    };
  }
  return {
    width: Math.max(1, Math.round(maxSide * (w / h))),
    height: maxSide,
  };
}

function formatPositiveViewBoxDim(n: number): string {
  const fixed = Number(n.toFixed(2));
  if (fixed > 0 && Number.isFinite(fixed)) return String(fixed);
  const prec = Number(n.toPrecision(4));
  if (prec > 0 && Number.isFinite(prec)) return String(prec);
  return '1';
}

export interface SvgSafetyReport {
  hasExternalRefs: boolean;
  hasForeignObject: boolean;
}

const SAFE_RASTER_DATA_URI_RE =
  /^data:image\/(?:png|jpe?g|webp|gif|avif|bmp)(?:;[a-z0-9=+.-]+)*,[a-z0-9+/=_%~.-]*$/i;
const SAFE_BACKGROUND_COLOR_RE =
  /^(?:none|transparent|#[0-9a-f]{3,8}|(?:rgba?|hsla?)\(\s*[0-9.+%\s,/deg-]+\))$/i;
const SAFE_W3C_SVG_DOCTYPE_RE =
  /^<!DOCTYPE\s+svg\s+PUBLIC\s+(?:"-\/\/W3C\/\/DTD SVG (?:1\.(?:0|1(?:\s+(?:Tiny|Basic))?)|20010904)\/\/EN"|'-\/\/W3C\/\/DTD SVG (?:1\.(?:0|1(?:\s+(?:Tiny|Basic))?)|20010904)\/\/EN')(?:\s+(?:"https?:\/\/www\.w3\.org\/(?:Graphics\/SVG\/1\.1|TR\/2001\/REC-SVG-20010904)\/DTD\/svg1[01](?:-(?:tiny|basic))?\.dtd"|'https?:\/\/www\.w3\.org\/(?:Graphics\/SVG\/1\.1|TR\/2001\/REC-SVG-20010904)\/DTD\/svg1[01](?:-(?:tiny|basic))?\.dtd'))?\s*>$/i;
const EXPLICIT_UNSAFE_REF_RE =
  /^(?:(?:https?|file|ftp|blob|javascript|vbscript):|\/\/|data:(?!image\/(?:png|jpe?g|webp|gif|avif|bmp|svg\+xml)[;,]))/i;
const CSS_URL_PRESENTATION_ATTRS = new Set([
  'style',
  'filter',
  'fill',
  'stroke',
  'clip-path',
  'mask',
  'marker',
  'marker-start',
  'marker-mid',
  'marker-end',
  'cursor',
  'shape-inside',
  'shape-subtract',
]);
const UNSAFE_EMBED_TAGS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'applet',
  'base',
  'link',
  'meta',
]);
const URL_BEARING_ATTRS = new Set([
  'href',
  'src',
  'action',
  'poster',
  'data',
  'formaction',
  'ping',
  'background',
]);
const XML_NAME_START_RE = /[\p{L}_:]/u;
const XML_NAME_CHAR_RE = /[\p{L}\p{N}_.:-]/u;

function compactUrlValue(rawVal: string): string {
  return rawVal.replace(/[\u0000-\u0020]+/g, '').trim();
}

function compactSvgDataUrlValue(rawVal: string): string {
  const commaIdx = rawVal.indexOf(',');
  if (commaIdx === -1) {
    return rawVal.replace(/[\u0000-\u0020]+/g, '').trim();
  }
  const header = rawVal.slice(0, commaIdx).replace(/[\u0000-\u0020]+/g, '');
  const body = rawVal.slice(commaIdx).replace(/[\u0000-\u001F]+/g, '').trim();
  return `${header}${body}`;
}

function isUnsafeSvgRefValue(rawVal: string, depth: number): boolean {
  const val = compactUrlValue(rawVal);
  if (!val) return false;
  if (val.startsWith('#')) {
    return !/^#[^\s()"'\\;,/<>]+$/.test(val);
  }
  if (SAFE_RASTER_DATA_URI_RE.test(val)) return false;
  if (/^data:image\/svg\+xml/i.test(val)) {
    if (depth >= 2) return true;
    const svgVal = compactSvgDataUrlValue(rawVal);
    const nested = inspectSvgSafetyInternal(svgVal, depth + 1);
    return nested.hasExternalRefs || nested.hasForeignObject;
  }
  return true;
}

function matchCssFunctionAt(css: string, pos: number, fnNames: readonly string[]): number | null {
  if (pos > 0 && /[a-z0-9_-]/i.test(css[pos - 1])) {
    return null;
  }
  const remaining = css.length - pos;
  for (const name of fnNames) {
    if (remaining <= name.length) continue;
    if (css.slice(pos, pos + name.length).toLowerCase() !== name) continue;
    let p = pos + name.length;
    while (p < css.length && /\s/.test(css[p])) p++;
    if (p < css.length && css[p] === '(') {
      return p + 1;
    }
  }
  return null;
}

function extractBalancedParenCalls(rawCss: string, fnNames: readonly string[]): string[] {
  const css = rawCss.replace(/\r\n?|[\f]/g, '\n');
  const argsList: string[] = [];
  let i = 0;
  while (i < css.length) {
    const ch = css[i];
    if (ch === '\\') {
      i = consumeCssEscape(css, i);
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      let closed = false;
      while (i < css.length) {
        if (css[i] === '\\') {
          i = consumeCssEscape(css, i);
          continue;
        }
        if (css[i] === quote || css[i] === '\n') {
          // CSS Syntax Level 3 §4.3.5: unescaped newline terminates a string (<bad-string-token>)
          closed = true;
          i++;
          break;
        }
        i++;
      }
      if (!closed) {
        argsList.push('https://malformed.invalid/');
        break;
      }
      continue;
    }

    const argStart = matchCssFunctionAt(css, i, fnNames);
    if (argStart !== null) {
      let j = argStart;
      let depth = 1;
      let quote: '"' | "'" | null = null;
      let hadBadString = false;
      while (j < css.length && depth > 0) {
        const inner = css[j];
        if (inner === '\\') {
          j = consumeCssEscape(css, j);
          continue;
        }
        if (quote) {
          if (inner === quote) {
            quote = null;
          } else if (inner === '\n') {
            quote = null;
            hadBadString = true;
          }
        } else if (inner === '"' || inner === "'") {
          quote = inner;
        } else if (inner === '(') {
          depth++;
        } else if (inner === ')') {
          depth--;
          if (depth === 0) break;
        }
        j++;
      }
      if (depth !== 0 || quote !== null) {
        // Malformed / unclosed function call or string — treat as unsafe
        argsList.push('https://malformed.invalid/');
        break;
      }
      if (hadBadString) {
        argsList.push('https://malformed.invalid/');
      }
      argsList.push(css.slice(argStart, j));
      i = j + 1;
      continue;
    }
    i++;
  }
  return argsList;
}

function extractCssQuotedStrings(rawText: string): string[] {
  const text = rawText.replace(/\r\n?|[\f]/g, '\n');
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\') {
      i = consumeCssEscape(text, i);
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      const start = i;
      let closed = false;
      while (i < text.length) {
        if (text[i] === '\\') {
          i = consumeCssEscape(text, i);
          continue;
        }
        if (text[i] === quote || text[i] === '\n') {
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        out.push('https://malformed.invalid/');
        break;
      }
      out.push(text.slice(start, i));
    }
    i++;
  }
  return out;
}

function stripCssTypeFunctions(rawArgs: string): string {
  const args = rawArgs.replace(/\r\n?|[\f]/g, '\n');
  const chunks: string[] = [];
  let segStart = 0;
  let i = 0;
  while (i < args.length) {
    const ch = args[i];
    if (ch === '\\') {
      i = consumeCssEscape(args, i);
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      while (i < args.length) {
        if (args[i] === '\\') {
          i = consumeCssEscape(args, i);
          continue;
        }
        if (args[i] === quote || args[i] === '\n') {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    const argStart = matchCssFunctionAt(args, i, ['type']);
    if (argStart !== null) {
      let j = argStart;
      while (j < args.length && /\s/.test(args[j])) j++;
      if (j < args.length && (args[j] === '"' || args[j] === "'")) {
        const innerQ = args[j];
        j++;
        let closed = false;
        while (j < args.length) {
          if (args[j] === '\\') {
            j = consumeCssEscape(args, j);
            continue;
          }
          if (args[j] === innerQ) {
            closed = true;
            j++;
            break;
          }
          if (args[j] === '\n') {
            break;
          }
          j++;
        }
        if (closed) {
          while (j < args.length && /\s/.test(args[j])) j++;
          if (j < args.length && args[j] === ')') {
            if (i > segStart) chunks.push(args.slice(segStart, i));
            i = j + 1;
            segStart = i;
            continue;
          }
        }
      }
    }
    i++;
  }
  if (segStart < args.length) {
    chunks.push(args.slice(segStart));
  }
  return chunks.join('');
}

function unwrapOuterCssQuotes(arg: string): string {
  const trimmed = arg.trim();
  if (trimmed.length >= 2 && (trimmed[0] === '"' || trimmed[0] === "'")) {
    const quote = trimmed[0];
    let i = 1;
    while (i < trimmed.length) {
      if (trimmed[i] === '\\' && i + 1 < trimmed.length) {
        i += 2;
        continue;
      }
      if (trimmed[i] === quote) {
        if (i === trimmed.length - 1) {
          return trimmed.slice(1, -1);
        }
        return 'https://malformed.invalid/';
      }
      i++;
    }
    return 'https://malformed.invalid/';
  }
  return trimmed;
}

function hasUnsafeCss(rawCss: string, depth: number): boolean {
  const commentStripped = stripCssComments(rawCss);
  const css = unescapeCssPreservingStructure(commentStripped, true);
  if (/@import\b/i.test(css)) return true;

  for (const source of [commentStripped, css]) {
    const urlArgs = extractBalancedParenCalls(source, ['url']);
    for (const rawArg of urlArgs) {
      const val = unwrapOuterCssQuotes(rawArg);
      const unescapedVal = unescapeCssForInspection(val);
      if (isUnsafeSvgRefValue(val, depth) || isUnsafeSvgRefValue(unescapedVal, depth)) {
        return true;
      }
    }

    const imageSetArgs = extractBalancedParenCalls(source, ['-webkit-image-set', 'image-set']);
    for (const args of imageSetArgs) {
      // Fail closed on var(...)/env(...) substitution inside image-set(...) options
      if (extractBalancedParenCalls(args, ['var', 'env']).length > 0) {
        return true;
      }
      const argsWithoutType = stripCssTypeFunctions(args);
      const quoted = extractCssQuotedStrings(argsWithoutType);
      for (const val of quoted) {
        const unescapedVal = unescapeCssForInspection(val);
        if (isUnsafeSvgRefValue(val, depth) || isUnsafeSvgRefValue(unescapedVal, depth)) {
          return true;
        }
      }
      // Also inspect bare url(...) tokens inside image-set
      const nestedUrlArgs = extractBalancedParenCalls(args, ['url']);
      for (const nestedArg of nestedUrlArgs) {
        const val = unwrapOuterCssQuotes(nestedArg);
        const unescapedVal = unescapeCssForInspection(val);
        if (isUnsafeSvgRefValue(val, depth) || isUnsafeSvgRefValue(unescapedVal, depth)) {
          return true;
        }
      }
    }
  }

  return false;
}

function parseTagAttributesLinear(
  src: string,
  startPos: number
): { attrs: { name: string; value: string }[]; endPos: number; selfClosing: boolean } | null {
  const len = src.length;
  let pos = startPos;
  const attrs: { name: string; value: string }[] = [];
  let selfClosing = false;

  while (pos < len) {
    while (pos < len && /\s/.test(src[pos])) pos++;
    if (pos >= len) return null;

    const ch = src[pos];
    if (ch === '>') {
      return { attrs, endPos: pos + 1, selfClosing };
    }
    if (ch === '/') {
      pos++;
      while (pos < len && /\s/.test(src[pos])) pos++;
      if (pos < len && src[pos] === '>') {
        return { attrs, endPos: pos + 1, selfClosing: true };
      }
      return null;
    }

    if (!XML_NAME_START_RE.test(ch)) {
      return null;
    }
    const nameStart = pos;
    pos++;
    while (pos < len && XML_NAME_CHAR_RE.test(src[pos])) pos++;
    const name = src.slice(nameStart, pos);

    while (pos < len && /\s/.test(src[pos])) pos++;
    let rawVal = '';
    if (pos < len && src[pos] === '=') {
      pos++;
      while (pos < len && /\s/.test(src[pos])) pos++;
      if (pos >= len) return null;
      const q = src[pos];
      if (q === '"' || q === "'") {
        pos++;
        const valStart = pos;
        const closeQuote = src.indexOf(q, valStart);
        if (closeQuote === -1) return null;
        rawVal = src.slice(valStart, closeQuote);
        pos = closeQuote + 1;
      } else {
        const valStart = pos;
        while (pos < len && !/[\s>]/.test(src[pos])) {
          if (src[pos] === '/' && pos + 1 < len && src[pos + 1] === '>') break;
          pos++;
        }
        rawVal = src.slice(valStart, pos);
      }
    }

    attrs.push({ name, value: decodeXmlEntitiesForValue(rawVal) });
  }
  return null;
}

function readStyleElementBodyLinear(
  src: string,
  startPos: number
): { cssBody: string; endPos: number } | null {
  const len = src.length;
  let pos = startPos;
  const parts: string[] = [];

  while (pos < len) {
    const nextLt = src.indexOf('<', pos);
    if (nextLt === -1) return null;
    if (nextLt > pos) {
      parts.push(decodeXmlEntitiesForValue(src.slice(pos, nextLt)));
    }
    if (src.startsWith('<![CDATA[', nextLt)) {
      const cdataEnd = src.indexOf(']]>', nextLt + 9);
      if (cdataEnd === -1) return null;
      parts.push(src.slice(nextLt + 9, cdataEnd));
      pos = cdataEnd + 3;
      continue;
    }
    if (src.startsWith('<!--', nextLt)) {
      const commentEnd = src.indexOf('-->', nextLt + 4);
      if (commentEnd === -1) return null;
      pos = commentEnd + 3;
      continue;
    }
    if (src.startsWith('<?', nextLt)) {
      const piEnd = src.indexOf('?>', nextLt + 2);
      if (piEnd === -1) return null;
      const piContent = src.slice(nextLt + 2, piEnd).trimStart();
      if (/^xml-stylesheet(?:\s|$)/i.test(piContent)) return null;
      pos = piEnd + 2;
      continue;
    }
    if (src.startsWith('</', nextLt)) {
      const gt = src.indexOf('>', nextLt + 2);
      if (gt === -1) return null;
      const closeTag = src.slice(nextLt + 2, gt).trim();
      if (/^(?:[\p{L}\p{N}_-]+:)?style$/iu.test(closeTag)) {
        return { cssBody: parts.join(''), endPos: gt + 1 };
      }
      return null;
    }
    // Any nested XML/SVG/HTML tag inside <style> (e.g. <script>, <foreignObject>, <image>) fails closed
    return null;
  }
  return null;
}

type SvgRejectionReason =
  | 'decode'
  | 'foreignObject'
  | 'scriptOrHandler'
  | 'stylesheet'
  | 'embedTag'
  | 'baseOrSrcset'
  | 'doctype'
  | 'externalUrl'
  | 'malformed';

interface DetailedSvgSafetyReport extends SvgSafetyReport {
  reason?: SvgRejectionReason;
}

function parseSrcsetCandidateUrls(srcset: string): string[] {
  const urls: string[] = [];
  let i = 0;
  const len = srcset.length;
  while (i < len) {
    while (i < len && (srcset[i] === ',' || /\s/.test(srcset[i]))) i++;
    if (i >= len) break;
    const start = i;
    if (/^data:/i.test(srcset.slice(i, i + 5))) {
      while (i < len && !/\s/.test(srcset[i])) i++;
    } else {
      while (i < len && !/\s/.test(srcset[i]) && srcset[i] !== ',') i++;
    }
    const urlToken = srcset.slice(start, i);
    if (urlToken) urls.push(urlToken);
    while (i < len && srcset[i] !== ',') i++;
    if (i < len && srcset[i] === ',') i++;
  }
  return urls;
}

function inspectSvgSafetyInternal(
  dataUrl: string,
  depth: number,
  preNormalized?: { normalizedDataUrl: string; normalizedHeader: string }
): DetailedSvgSafetyReport {
  const { normalizedDataUrl, normalizedHeader } = preNormalized ?? normalizeSvgDataUrlHeader(dataUrl);
  if (!/^data:image\/svg\+xml(?:[;,]|$)/i.test(normalizedHeader)) {
    if (/^\s*data:\s*image\/svg\+xml/i.test(dataUrl)) {
      return { hasExternalRefs: true, hasForeignObject: false, reason: 'decode' };
    }
    return depth > 0
      ? { hasExternalRefs: true, hasForeignObject: false, reason: 'externalUrl' }
      : { hasExternalRefs: false, hasForeignObject: false };
  }
  try {
    const decoded = decodeSvgPayload(normalizedDataUrl);
    if (!decoded) {
      return { hasExternalRefs: true, hasForeignObject: false, reason: 'decode' };
    }

    let hasForeignObject = false;
    let hasExternalRefs = false;
    let reason: SvgRejectionReason | undefined;
    const setUnsafe = (r: SvgRejectionReason) => {
      hasExternalRefs = true;
      if (!reason) reason = r;
    };
    let i = 0;
    const len = decoded.length;

    while (i < len) {
      const lt = decoded.indexOf('<', i);
      if (lt === -1) break;
      i = lt;

      // Comments (fail closed if unclosed)
      if (decoded.startsWith('<!--', i)) {
        const end = decoded.indexOf('-->', i + 4);
        if (end === -1) {
          return { hasExternalRefs: true, hasForeignObject, reason: reason ?? 'malformed' };
        }
        i = end + 3;
        continue;
      }

      // CDATA sections
      if (decoded.startsWith('<![CDATA[', i)) {
        const end = decoded.indexOf(']]>', i + 9);
        if (end === -1) {
          return { hasExternalRefs: true, hasForeignObject, reason: reason ?? 'malformed' };
        }
        i = end + 3;
        continue;
      }

      // Processing instructions (`<?xml ...?>`, block `<?xml-stylesheet ...?>` and non-UTF-8 encodings)
      if (decoded.startsWith('<?', i)) {
        const end = decoded.indexOf('?>', i + 2);
        if (end === -1) {
          return { hasExternalRefs: true, hasForeignObject, reason: reason ?? 'malformed' };
        }
        const piContent = decoded.slice(i + 2, end).trimStart();
        if (/^xml-stylesheet(?:\s|$)/i.test(piContent)) {
          setUnsafe('stylesheet');
        } else if (/^xml(?:\s|$)/i.test(piContent)) {
          const encMatch = /\bencoding\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(piContent);
          if (encMatch) {
            const enc = (encMatch[1] ?? encMatch[2] ?? '').trim();
            if (!/^utf-?8$/i.test(enc)) {
              setUnsafe('malformed');
              return { hasExternalRefs: true, hasForeignObject, reason: reason ?? 'malformed' };
            }
          }
        }
        i = end + 2;
        continue;
      }

      // DOCTYPE / declarations (`<!DOCTYPE ...>`, `<!ENTITY ...>`)
      if (decoded.startsWith('<!', i)) {
        const prefixSlice = decoded.slice(i, i + 10);
        if (/^<!DOCTYPE(?:\s|$|\[)/i.test(prefixSlice)) {
          const end = findDoctypeEnd(decoded, i);
          if (end === -1) {
            return { hasExternalRefs: true, hasForeignObject, reason: reason ?? 'doctype' };
          }
          const decl = decoded.slice(i, end);
          if (/<!(?:ENTITY|ATTLIST)\b/i.test(decl)) {
            setUnsafe('doctype');
          } else if (/<\?xml-stylesheet(?:\s|$)/i.test(decl)) {
            setUnsafe('stylesheet');
          } else if (/\b(?:SYSTEM|PUBLIC)\b/i.test(decl) && !SAFE_W3C_SVG_DOCTYPE_RE.test(decl.trim())) {
            setUnsafe('doctype');
          }
          i = end;
          continue;
        }
        // Scan other declarations linearly
        let pos = i + 2;
        let quote: '"' | "'" | null = null;
        while (pos < len) {
          const c = decoded[pos];
          if (quote) {
            if (c === quote) quote = null;
          } else if (c === '"' || c === "'") {
            quote = c;
          } else if (c === '>') {
            break;
          }
          pos++;
        }
        if (pos >= len) {
          return { hasExternalRefs: true, hasForeignObject, reason: reason ?? 'malformed' };
        }
        const declBody = decoded.slice(i, pos + 1);
        if (/<!(?:ENTITY|ATTLIST)\b/i.test(declBody)) {
          setUnsafe('doctype');
        }
        i = pos + 1;
        continue;
      }

      // Closing tag `</...>`
      if (decoded.startsWith('</', i)) {
        const gt = decoded.indexOf('>', i + 2);
        if (gt === -1) {
          return { hasExternalRefs: true, hasForeignObject, reason: reason ?? 'malformed' };
        }
        i = gt + 1;
        continue;
      }

      // Opening tag `<tagName ...>` (fail closed on unexpected/malformed `<`)
      if (i + 1 >= len || !XML_NAME_START_RE.test(decoded[i + 1])) {
        return { hasExternalRefs: true, hasForeignObject, reason: reason ?? 'malformed' };
      }

      let nameEnd = i + 2;
      while (nameEnd < len && XML_NAME_CHAR_RE.test(decoded[nameEnd])) {
        nameEnd++;
      }
      const fullTagName = decoded.slice(i + 1, nameEnd);
      const colonIdx = fullTagName.indexOf(':');
      const localTagName = (colonIdx !== -1 ? fullTagName.slice(colonIdx + 1) : fullTagName).toLowerCase();

      const parsedTag = parseTagAttributesLinear(decoded, nameEnd);
      if (!parsedTag) {
        return { hasExternalRefs: true, hasForeignObject, reason: reason ?? 'malformed' };
      }

      if (localTagName === 'foreignobject') {
        hasForeignObject = true;
        if (!reason) reason = 'foreignObject';
      }
      if (UNSAFE_EMBED_TAGS.has(localTagName)) {
        setUnsafe(localTagName === 'script' ? 'scriptOrHandler' : 'embedTag');
      }

      const isSmilTag =
        localTagName === 'set' ||
        localTagName === 'animate' ||
        localTagName === 'animatemotion' ||
        localTagName === 'animatetransform';

      let smilTargetAttr = '';
      const smilValueCandidates: { attr: string; value: string }[] = [];

      for (const attr of parsedTag.attrs) {
        const lowerAttr = attr.name.toLowerCase();
        if (lowerAttr === 'xmlns' || lowerAttr.startsWith('xmlns:')) {
          continue;
        }
        const attrColon = lowerAttr.indexOf(':');
        const localAttr = attrColon !== -1 ? lowerAttr.slice(attrColon + 1) : lowerAttr;
        const attrVal = attr.value;

        if (/^on[a-z]{2,}$/.test(lowerAttr)) {
          setUnsafe('scriptOrHandler');
          break;
        }

        if (lowerAttr === 'xml:base' && attrVal.trim().length > 0) {
          setUnsafe('baseOrSrcset');
          break;
        }

        if (CSS_URL_PRESENTATION_ATTRS.has(localAttr) && hasUnsafeCss(attrVal, depth)) {
          setUnsafe('externalUrl');
          break;
        }

        if (localAttr === 'srcset') {
          const candidates = parseSrcsetCandidateUrls(attrVal);
          for (const urlPart of candidates) {
            if (urlPart && isUnsafeSvgRefValue(urlPart, depth)) {
              setUnsafe('baseOrSrcset');
              break;
            }
          }
          if (hasExternalRefs) break;
        }

        if (URL_BEARING_ATTRS.has(localAttr)) {
          if (localAttr === 'background') {
            const compactBg = compactUrlValue(attrVal);
            if (
              compactBg &&
              (hasUnsafeCss(attrVal, depth) ||
                (!SAFE_BACKGROUND_COLOR_RE.test(compactBg) && isUnsafeSvgRefValue(attrVal, depth)))
            ) {
              setUnsafe('externalUrl');
              break;
            }
          } else if (localAttr === 'data' && localTagName !== 'object') {
            const compactData = compactUrlValue(attrVal);
            if (EXPLICIT_UNSAFE_REF_RE.test(compactData) || /^data:image\/svg\+xml/i.test(compactData)) {
              if (isUnsafeSvgRefValue(attrVal, depth)) {
                setUnsafe('externalUrl');
                break;
              }
            }
          } else if (isUnsafeSvgRefValue(attrVal, depth)) {
            setUnsafe('externalUrl');
            break;
          }
        }

        if (isSmilTag) {
          if (localAttr === 'attributename') {
            smilTargetAttr = attrVal.trim().toLowerCase();
          } else if (
            localAttr === 'to' ||
            localAttr === 'from' ||
            localAttr === 'values' ||
            localAttr === 'by'
          ) {
            smilValueCandidates.push({ attr: localAttr, value: attrVal });
          }
        }
      }

      if (!hasExternalRefs && isSmilTag) {
        const targetLocal = smilTargetAttr.includes(':')
          ? smilTargetAttr.slice(smilTargetAttr.indexOf(':') + 1)
          : smilTargetAttr;
        if (/^on[a-z]{2,}$/.test(targetLocal)) {
          setUnsafe('scriptOrHandler');
        } else if (smilValueCandidates.length > 0) {
          const targetsRefAttr =
            URL_BEARING_ATTRS.has(targetLocal) ||
            targetLocal === 'srcset' ||
            smilTargetAttr === 'xml:base';
          for (const candidate of smilValueCandidates) {
            const parts =
              candidate.attr === 'values'
                ? candidate.value.split(';')
                : [candidate.value];
            for (const part of parts) {
              const compact = compactUrlValue(part);
              if (!compact) continue;
              if (targetLocal === 'srcset') {
                const srcsetUrls = parseSrcsetCandidateUrls(part);
                if (srcsetUrls.some((u) => isUnsafeSvgRefValue(u, depth))) {
                  setUnsafe('baseOrSrcset');
                  break;
                }
              } else if (targetsRefAttr) {
                if (isUnsafeSvgRefValue(part, depth)) {
                  setUnsafe('externalUrl');
                  break;
                }
              } else if (EXPLICIT_UNSAFE_REF_RE.test(compact) || hasUnsafeCss(part, depth)) {
                setUnsafe('externalUrl');
                break;
              }
            }
            if (hasExternalRefs) break;
          }
        }
      }

      if (hasExternalRefs) break;

      if (localTagName === 'style' && !parsedTag.selfClosing) {
        const styleBody = readStyleElementBodyLinear(decoded, parsedTag.endPos);
        if (!styleBody) {
          setUnsafe('malformed');
          break;
        }
        if (hasUnsafeCss(styleBody.cssBody, depth)) {
          setUnsafe(/@import\b/i.test(unescapeCssPreservingStructure(styleBody.cssBody)) ? 'stylesheet' : 'externalUrl');
          break;
        }
        i = styleBody.endPos;
        continue;
      }

      i = parsedTag.endPos;
    }

    return { hasExternalRefs, hasForeignObject, ...(reason ? { reason } : {}) };
  } catch {
    return { hasExternalRefs: true, hasForeignObject: false, reason: 'malformed' };
  }
}

/**
 * Inspects an inline SVG data URL for references or elements (`<foreignObject>`,
 * external/relative links, DTD entities, SMIL href animations, CSS url()/@import/image-set,
 * nested unsafe SVGs) that can taint a 2D Canvas. Fails closed if decoding fails.
 */
export function inspectSvgSafety(dataUrl: string): SvgSafetyReport {
  const { hasExternalRefs, hasForeignObject } = inspectSvgSafetyInternal(dataUrl, 0);
  return { hasExternalRefs, hasForeignObject };
}

/**
 * Returns true if an inline SVG data URL references external or unsafe URLs
 * that would taint a 2D Canvas.
 */
export function hasExternalSvgReferences(dataUrl: string): boolean {
  return inspectSvgSafety(dataUrl).hasExternalRefs;
}

/**
 * Returns a specific human-readable security/format diagnosis when an SVG data URL
 * is rejected by `inspectSvgSafety`, or `null` if the SVG is safe.
 */
export function diagnoseUnsafeSvgDataUrl(dataUrl: string): string | null {
  const { normalizedDataUrl, normalizedHeader } = normalizeSvgDataUrlHeader(dataUrl);
  const isSvgHeader = /^data:image\/svg\+xml(?:[;,]|$)/i.test(normalizedHeader);
  if (!isSvgHeader && !/^\s*data:\s*image\/svg\+xml/i.test(dataUrl)) return null;
  const safety = isSvgHeader
    ? inspectSvgSafetyInternal(normalizedDataUrl, 0, { normalizedDataUrl, normalizedHeader })
    : ({ hasExternalRefs: true, hasForeignObject: false, reason: 'decode' } as const);
  if (!safety.hasExternalRefs && !safety.hasForeignObject) return null;

  if (safety.reason === 'decode') {
    return 'SVG payload has invalid UTF-8, NUL bytes, or corrupt Base64/URL encoding.';
  }
  if (safety.hasForeignObject || safety.reason === 'foreignObject') {
    return 'SVG contains <foreignObject> HTML embeds, which taint offline Canvas exports.';
  }
  if (safety.reason === 'scriptOrHandler') {
    return 'SVG contains <script> or inline event handlers (on*=), which are blocked for security.';
  }
  if (safety.reason === 'stylesheet') {
    return 'SVG contains external stylesheets (@import or <?xml-stylesheet?>), which are blocked offline.';
  }
  if (safety.reason === 'embedTag') {
    return 'SVG contains embedded or metadata elements (<iframe>, <object>, <embed>, <base>, <link>, <meta>), which are blocked.';
  }
  if (safety.reason === 'baseOrSrcset') {
    return 'SVG contains xml:base or srcset references, which are blocked for offline Canvas safety.';
  }
  if (safety.reason === 'doctype') {
    return 'SVG contains <!DOCTYPE>/<!ENTITY> declarations (tip: export as plain SVG without Illustrator/DTD headers).';
  }
  return 'SVG contains external URLs or malformed XML/CSS markup that cannot be rendered safely offline.';
}

/**
 * Normalizes uploaded SVGs for deterministic high-DPI Canvas rasterization:
 * - Skips leading BOM, XML comments/declarations, and internal DOCTYPE entity blocks
 * - Converts CSS physical units (mm, cm, in, pt, pc) and scales to `maxSide` (1200px default, 128px for inline icons)
 * - Synthesizes `viewBox` when scaling numeric/unit/dimensionless SVGs and injects `xmlns` if missing
 * - Preserves namespace prefixes on `<prefix:svg>` root tags
 * - Uses compact UTF-8 Base64 encoding for large SVGs to prevent URL inflation past upload limits
 */
function ensureSvgBase64CharsetUtf8(url: string): string {
  const commaIdx = url.indexOf(',');
  if (commaIdx === -1) return url;
  const header = url.slice(0, commaIdx);
  if (/;base64$/i.test(header) && !/;charset=/i.test(header)) {
    const withCharset = `${header.slice(0, -7)};charset=utf-8;base64${url.slice(commaIdx)}`;
    if (withCharset.length <= MAX_DATA_URL_CHARS || url.length > MAX_DATA_URL_CHARS) {
      return withCharset;
    }
  }
  return url;
}

export function normalizeSvgDataUrlIfNeeded(dataUrl: string, maxSide = 1200): string {
  const { normalizedDataUrl } = normalizeSvgDataUrlHeader(dataUrl);
  if (!/^data:image\/svg\+xml/i.test(normalizedDataUrl)) return dataUrl;
  try {
    const decoded = decodeSvgPayload(normalizedDataUrl);
    if (!decoded) return dataUrl;

    const root = findRootSvgTag(decoded);
    if (!root) return dataUrl;
    const { index, fullMatch, tagName, attrs } = root;

    const parsedAttrs = parseTagAttributesLinear(attrs + '>', 0);
    if (!parsedAttrs) return dataUrl;
    const attrList = parsedAttrs.attrs;
    const findAttrVal = (targetLower: string): string | undefined => {
      for (const a of attrList) {
        if (a.name.toLowerCase() === targetLower) return a.value;
      }
      return undefined;
    };

    const existingW = parseNumericAttrValue(findAttrVal('width'));
    const existingH = parseNumericAttrValue(findAttrVal('height'));
    const viewBox = parseViewBoxValue(findAttrVal('viewbox'));
    const colonIdx = tagName.indexOf(':');
    const rootPrefix = colonIdx !== -1 ? tagName.slice(0, colonIdx) : null;
    const expectedXmlnsAttr = rootPrefix ? `xmlns:${rootPrefix.toLowerCase()}` : 'xmlns';
    const hasXmlns = attrList.some((a) => a.name.toLowerCase() === expectedXmlnsAttr);
    const xmlnsAttrToInject = hasXmlns
      ? ''
      : rootPrefix
        ? ` xmlns:${rootPrefix}="http://www.w3.org/2000/svg"`
        : ' xmlns="http://www.w3.org/2000/svg"';
    const safeMaxSide = Number.isFinite(maxSide)
      ? Math.max(32, Math.min(4096, Math.round(maxSide)))
      : 1200;

    let targetW: number;
    let targetH: number;
    let synthesizedViewBox: string | null = null;

    if (viewBox) {
      if (existingW && existingH) {
        if (
          Math.max(existingW, existingH) >= Math.min(1000, safeMaxSide) &&
          Math.max(existingW, existingH) <= 4096 &&
          safeMaxSide >= 1000
        ) {
          if (hasXmlns) return ensureSvgBase64CharsetUtf8(normalizedDataUrl);
          targetW = Math.max(1, Math.round(existingW));
          targetH = Math.max(1, Math.round(existingH));
        } else {
          // Preserve explicit width/height aspect ratio rather than warping to viewBox ratio
          const scaled = scaleToMaxSide(existingW, existingH, safeMaxSide);
          targetW = scaled.width;
          targetH = scaled.height;
        }
      } else {
        const scaled = scaleToMaxSide(viewBox.width, viewBox.height, safeMaxSide);
        targetW = scaled.width;
        targetH = scaled.height;
      }
    } else if (existingW && existingH) {
      if (
        Math.max(existingW, existingH) >= Math.min(1000, safeMaxSide) &&
        Math.max(existingW, existingH) <= 4096 &&
        safeMaxSide >= 1000
      ) {
        if (hasXmlns) return ensureSvgBase64CharsetUtf8(normalizedDataUrl);
        targetW = Math.max(1, Math.round(existingW));
        targetH = Math.max(1, Math.round(existingH));
      } else {
        const roundedW = formatPositiveViewBoxDim(existingW);
        const roundedH = formatPositiveViewBoxDim(existingH);
        synthesizedViewBox = `0 0 ${roundedW} ${roundedH}`;
        const scaled = scaleToMaxSide(existingW, existingH, safeMaxSide);
        targetW = scaled.width;
        targetH = scaled.height;
      }
    } else if (existingW || existingH) {
      const side = (existingW ?? existingH)!;
      const roundedSide = formatPositiveViewBoxDim(side);
      synthesizedViewBox = `0 0 ${roundedSide} ${roundedSide}`;
      targetW = safeMaxSide;
      targetH = targetW;
    } else {
      const defaultSide = Math.min(800, safeMaxSide);
      synthesizedViewBox = `0 0 ${defaultSide} ${defaultSide}`;
      targetW = defaultSide;
      targetH = defaultSide;
    }

    const trimmedAttrs = attrs.trimEnd();
    const isSelfClosing = trimmedAttrs.endsWith('/');
    const escapeAttrVal = (v: string) =>
      v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const keptAttrs = attrList
      .filter((a) => {
        const lower = a.name.toLowerCase();
        if (lower === 'width' || lower === 'height') return false;
        if (synthesizedViewBox && lower === 'viewbox') return false;
        return true;
      })
      .map((a) => ` ${a.name}="${escapeAttrVal(a.value)}"`)
      .join('');

    const extraParts = [
      xmlnsAttrToInject,
      synthesizedViewBox ? ` viewBox="${synthesizedViewBox}"` : '',
      ` width="${targetW}"`,
      ` height="${targetH}"`,
    ].join('');

    const rebuiltTag = `<${tagName}${keptAttrs}${extraParts}${isSelfClosing ? ' /' : ''}>`;
    const patched =
      decoded.slice(0, index) + rebuiltTag + decoded.slice(index + fullMatch.length);

    if (patched.length <= 4096) {
      const encodedUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(patched)}`;
      if (encodedUri.length <= MAX_DATA_URL_CHARS || dataUrl.length > MAX_DATA_URL_CHARS) {
        return encodedUri;
      }
      return dataUrl;
    }
    const base64Candidate = `data:image/svg+xml;charset=utf-8;base64,${encodeBase64Utf8(patched)}`;
    if (base64Candidate.length <= MAX_DATA_URL_CHARS) {
      return base64Candidate;
    }
    const uriFallback = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(patched)}`;
    if (uriFallback.length <= MAX_DATA_URL_CHARS) {
      return uriFallback;
    }
    return normalizedDataUrl.length <= MAX_DATA_URL_CHARS ? normalizedDataUrl : dataUrl;
  } catch {
    return dataUrl;
  }
}
