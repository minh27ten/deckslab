import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_ELEMENT_FONT_IDS,
  BUILTIN_ELEMENT_FONTS,
  clearCustomFontFaces,
  detectFontBinaryFormat,
  ensureCustomFontFacesLoaded,
  isBuiltinElementFontId,
  isSafeFontDataUrl,
  isValidFontMimeForFile,
  MAX_CUSTOM_FONT_BYTES,
  MAX_CUSTOM_FONTS,
  registerCustomFontFace,
  resolveCardFontFamilies,
  resolveElementFontFamily,
  sanitizeCustomFonts,
  syncCustomFontFaces,
  unregisterCustomFontFace,
  validateFontFileAndBuildDef,
} from './fontUtils';
import { CORE_DEFAULT_FONT_FAMILIES } from './presets';
import { createBlankCard } from './sampleCards';

function makeFontBytes(magic: [number, number, number, number], totalLen = 64): Uint8Array {
  const bytes = new Uint8Array(totalLen);
  bytes[0] = magic[0];
  bytes[1] = magic[1];
  bytes[2] = magic[2];
  bytes[3] = magic[3];
  return bytes;
}

function makeFakeFontFile(
  name: string,
  bytes: Uint8Array,
  type = ''
): File {
  return {
    name,
    type,
    size: bytes.byteLength,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  } as unknown as File;
}

test('fontUtils detects magic headers for ttf, otf, woff, woff2 and rejects invalid payloads', () => {
  assert.equal(detectFontBinaryFormat(makeFontBytes([0x00, 0x01, 0x00, 0x00])), 'truetype');
  assert.equal(detectFontBinaryFormat(makeFontBytes([0x74, 0x72, 0x75, 0x65])), 'truetype');
  assert.equal(detectFontBinaryFormat(makeFontBytes([0x4f, 0x54, 0x54, 0x4f])), 'opentype');
  assert.equal(detectFontBinaryFormat(makeFontBytes([0x77, 0x4f, 0x46, 0x46])), 'woff');
  assert.equal(detectFontBinaryFormat(makeFontBytes([0x77, 0x4f, 0x46, 0x32])), 'woff2');

  assert.equal(detectFontBinaryFormat(makeFontBytes([0x00, 0x01, 0x00, 0x00], 8)), null);
  assert.equal(detectFontBinaryFormat(makeFontBytes([0x50, 0x4b, 0x03, 0x04])), null); // ZIP magic
  assert.equal(detectFontBinaryFormat(makeFontBytes([0x89, 0x50, 0x4e, 0x47])), null); // PNG magic
});

test('fontUtils validates MIME types, rejects corrupted/oversized files, and builds CustomFontDef cleanly', async () => {
  assert.equal(isValidFontMimeForFile('font/ttf'), true);
  assert.equal(isValidFontMimeForFile(''), true);
  assert.equal(isValidFontMimeForFile('application/font-woff'), true);
  assert.equal(isValidFontMimeForFile('application/octet-stream'), true);
  assert.equal(isValidFontMimeForFile('text/html'), false);
  assert.equal(isValidFontMimeForFile('image/png'), false);

  const badExtRes = await validateFontFileAndBuildDef(
    makeFakeFontFile('bad.exe', makeFontBytes([0x00, 0x01, 0x00, 0x00], 64), 'application/octet-stream'),
    []
  );
  assert.equal(badExtRes.ok, false);

  const emptyRes = await validateFontFileAndBuildDef(
    makeFakeFontFile('empty.ttf', new Uint8Array(0), 'font/ttf'),
    []
  );
  assert.equal(emptyRes.ok, false);

  const corruptRes = await validateFontFileAndBuildDef(
    makeFakeFontFile('corrupt.ttf', makeFontBytes([0x25, 0x50, 0x44, 0x46], 64), 'font/ttf'),
    []
  );
  assert.equal(corruptRes.ok, false);

  const oversizedFile = {
    name: 'huge.ttf',
    type: 'font/ttf',
    size: MAX_CUSTOM_FONT_BYTES + 1,
    arrayBuffer: async () => new ArrayBuffer(0),
  } as unknown as File;
  const overRes = await validateFontFileAndBuildDef(oversizedFile, []);
  assert.equal(overRes.ok, false);

  const validRes = await validateFontFileAndBuildDef(
    makeFakeFontFile('Rune Display.ttf', makeFontBytes([0x00, 0x01, 0x00, 0x00], 64), 'font/ttf'),
    []
  );
  assert.equal(validRes.ok, true);
  if (validRes.ok) {
    assert.equal(validRes.font.format, 'truetype');
    assert.equal(validRes.font.name, 'Rune Display');
    assert.equal(isSafeFontDataUrl(validRes.font.dataUrl).valid, true);
    assert.ok(validRes.font.familyName.startsWith('DeckSlabCustom_'));
  }

  // Enforces MAX_CUSTOM_FONTS cap
  const fullList = Array.from({ length: MAX_CUSTOM_FONTS }, (_, idx) => ({
    id: `f-${idx}`,
    name: `Font ${idx}`,
    familyName: `DeckSlabCustom_f_${idx}`,
    dataUrl: validRes.ok ? validRes.font.dataUrl : '',
    format: 'truetype' as const,
  }));
  const capRes = await validateFontFileAndBuildDef(
    makeFakeFontFile('Another.otf', makeFontBytes([0x4f, 0x54, 0x54, 0x4f], 64), 'font/otf'),
    fullList
  );
  assert.equal(capRes.ok, false);
});

test('fontUtils sanitizes stored customFonts and resolves card fonts cleanly with 3-font defaults', async () => {
  const validPayload = await validateFontFileAndBuildDef(
    makeFakeFontFile('PixelSans.woff', makeFontBytes([0x77, 0x4f, 0x46, 0x46], 48), 'font/woff'),
    []
  );
  assert.equal(validPayload.ok, true);
  if (!validPayload.ok) return;

  const cleaned = sanitizeCustomFonts([
    {
      id: '__proto__',
      name: 'Unsafe Proto',
      familyName: 'Unsafe',
      dataUrl: validPayload.font.dataUrl,
      format: 'woff',
    },
    {
      id: 'bad-url',
      name: 'XSS Font',
      familyName: 'XSS',
      dataUrl: 'javascript:alert(1)',
      format: 'truetype',
    },
    validPayload.font,
  ]);
  assert.equal(cleaned.length, 2);
  assert.ok(cleaned.every((f) => f.id !== '__proto__'));

  const card = createBlankCard('tcg', 'poker');
  const defaultFonts = resolveCardFontFamilies(card);
  assert.equal(CORE_DEFAULT_FONT_FAMILIES.length, 3);
  assert.equal(defaultFonts.headingFamily.includes('Crimson Pro'), true);

  card.customFonts = [validPayload.font];
  card.style.customFontId = validPayload.font.id;
  const customFonts = resolveCardFontFamilies(card);
  assert.ok(customFonts.headingFamily.startsWith(`"${validPayload.font.familyName}"`));
  assert.ok(customFonts.bodyFamily.startsWith(`"${validPayload.font.familyName}"`));
});

test('fontUtils registerCustomFontFace fails closed when FontFace decode fails and cleans up state', async () => {
  const validPayload = await validateFontFileAndBuildDef(
    makeFakeFontFile('TestFont.ttf', makeFontBytes([0x00, 0x01, 0x00, 0x00], 64), 'font/ttf'),
    []
  );
  assert.equal(validPayload.ok, true);
  if (!validPayload.ok) return;

  // In Node without document/FontFace, registration returns ok:true graceful no-op
  const noDom = await registerCustomFontFace(validPayload.font, validPayload.buffer);
  assert.equal(noDom.ok, true);

  const prevDoc = (globalThis as { document?: unknown }).document;
  const prevFontFace = (globalThis as { FontFace?: unknown }).FontFace;
  const fontSet = new Set<unknown>();
  try {
    (globalThis as { document: unknown }).document = {
      fonts: {
        add: (f: unknown) => fontSet.add(f),
        delete: (f: unknown) => fontSet.delete(f),
      },
    };
    class MockFontFace {
      family: string;
      constructor(family: string, _source: BufferSource) {
        this.family = family;
      }
      async load() {
        if (this.family.includes('fail')) {
          throw new Error('corrupt sfnt table');
        }
        return this;
      }
    }
    (globalThis as { FontFace: unknown }).FontFace = MockFontFace;

    const okRes = await registerCustomFontFace(validPayload.font, validPayload.buffer);
    assert.equal(okRes.ok, true);
    assert.equal(fontSet.size, 1);

    await syncCustomFontFaces([]);
    assert.equal(fontSet.size, 0);

    const failDef = { ...validPayload.font, id: 'fail-id', familyName: 'DeckSlabCustom_fail' };
    const failRes = await registerCustomFontFace(failDef, validPayload.buffer);
    assert.equal(failRes.ok, false);
    assert.equal(fontSet.size, 0);

    await registerCustomFontFace(validPayload.font, validPayload.buffer);
    assert.equal(fontSet.size, 1);
    unregisterCustomFontFace(validPayload.font.id);
    assert.equal(fontSet.size, 0);
  } finally {
    clearCustomFontFaces();
    if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = prevDoc;
    if (prevFontFace === undefined) delete (globalThis as { FontFace?: unknown }).FontFace;
    else (globalThis as { FontFace?: unknown }).FontFace = prevFontFace;
  }
});

test('v1.2 fontUtils supports built-in per-element fonts and element font resolution fallback', () => {
  assert.equal(BUILTIN_ELEMENT_FONT_IDS.length, 3);
  assert.equal(isBuiltinElementFontId('crimson-pro'), true);
  assert.equal(isBuiltinElementFontId('space-mono'), true);
  assert.equal(isBuiltinElementFontId('custom-font-1'), false);

  const card = createBlankCard();
  card.customFonts = [
    {
      id: 'cfont-1',
      name: 'Display Rune',
      familyName: 'DeckSlabCustom_cfont1',
      format: 'truetype',
      dataUrl: 'data:font/ttf;base64,AAEAAA==',
    },
  ];
  card.style.elementStyles = {
    title: { fontId: 'space-mono' },
    cost: { fontId: 'cfont-1' },
    footer: { fontId: 'deleted-font-id' },
  };

  assert.equal(
    resolveElementFontFamily(card, 'title', BUILTIN_ELEMENT_FONTS['crimson-pro'].family),
    BUILTIN_ELEMENT_FONTS['space-mono'].family
  );
  assert.equal(
    resolveElementFontFamily(card, 'cost', BUILTIN_ELEMENT_FONTS['space-mono'].family),
    '"DeckSlabCustom_cfont1", "Space Mono", "Cascadia Mono", Consolas, monospace'
  );
  assert.equal(
    resolveElementFontFamily(card, 'footer', BUILTIN_ELEMENT_FONTS['space-mono'].family),
    BUILTIN_ELEMENT_FONTS['space-mono'].family
  );
  assert.equal(
    resolveElementFontFamily(card, 'body', BUILTIN_ELEMENT_FONTS['dm-sans'].family),
    BUILTIN_ELEMENT_FONTS['dm-sans'].family
  );
  assert.ok(CORE_DEFAULT_FONT_FAMILIES.length === 3);
});

test('v1.3.1 C1/H4: sanitizeCustomFonts handles duplicate IDs without hang & ensureCustomFontFacesLoaded preserves workbench fonts', async () => {
  const validDataUrl = `data:font/ttf;base64,${btoa(
    String.fromCharCode(...makeFontBytes([0x00, 0x01, 0x00, 0x00], 64))
  )}`;
  const dupInput = Array.from({ length: 4 }, (_, i) => ({
    id: 'same-id',
    name: `Font ${i + 1}`,
    familyName: `DeckSlabCustom_same${i}`,
    format: 'truetype' as const,
    dataUrl: validDataUrl,
  }));
  const sanitized = sanitizeCustomFonts(dupInput);
  assert.equal(sanitized.length, 4);
  assert.equal(new Set(sanitized.map((f) => f.id)).size, 4);

  const prevDoc = (globalThis as { document?: unknown }).document;
  const prevFontFace = (globalThis as { FontFace?: unknown }).FontFace;
  try {
    const fontSet = new Set<unknown>();
    (globalThis as { document?: unknown }).document = {
      fonts: {
        add: (f: unknown) => fontSet.add(f),
        delete: (f: unknown) => fontSet.delete(f),
      },
    };
    let resolveDelayed!: () => void;
    let delayFirst = true;
    (globalThis as { FontFace?: unknown }).FontFace = class FakeFontFace {
      family: string;
      status = 'loaded';
      constructor(family: string) {
        this.family = family;
      }
      load() {
        if (delayFirst) {
          delayFirst = false;
          return new Promise<FakeFontFace>((resolve) => {
            resolveDelayed = () => resolve(this);
          });
        }
        return Promise.resolve(this);
      }
    };

    const [fontA, fontB] = sanitized;
    const inflight = syncCustomFontFaces([fontA]);
    unregisterCustomFontFace(fontA.id);
    resolveDelayed();
    await inflight;
    assert.equal(fontSet.size, 0, 'unregistered font must not resurrect after async load');

    await syncCustomFontFaces([fontA]);
    assert.equal(fontSet.size, 1);
    await ensureCustomFontFacesLoaded([fontB]);
    assert.equal(fontSet.size, 2, 'additive preload must preserve existing workbench fonts');
  } finally {
    clearCustomFontFaces();
    if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = prevDoc;
    if (prevFontFace === undefined) delete (globalThis as { FontFace?: unknown }).FontFace;
    else (globalThis as { FontFace?: unknown }).FontFace = prevFontFace;
  }
});

test('v1.3.2 H3/L2: superseding syncCustomFontFaces cancels remaining loads & isSafeFontDataUrl rejects mid-string =', async () => {
  const midPad = `data:font/ttf;base64,AAEAAA==${'AAAA'.repeat(4)}`;
  assert.equal(isSafeFontDataUrl(midPad).valid, false);

  const validDataUrl = `data:font/ttf;base64,${btoa(
    String.fromCharCode(...makeFontBytes([0x00, 0x01, 0x00, 0x00], 64))
  )}`;
  const fontA = {
    id: 'race-a',
    name: 'Race A',
    familyName: 'DeckSlabCustom_racea',
    format: 'truetype' as const,
    dataUrl: validDataUrl,
  };
  const fontB = {
    id: 'race-b',
    name: 'Race B',
    familyName: 'DeckSlabCustom_raceb',
    format: 'truetype' as const,
    dataUrl: validDataUrl,
  };

  const prevDoc = (globalThis as { document?: unknown }).document;
  const prevFontFace = (globalThis as { FontFace?: unknown }).FontFace;
  try {
    const fontSet = new Set<unknown>();
    (globalThis as { document?: unknown }).document = {
      fonts: {
        add: (f: unknown) => fontSet.add(f),
        delete: (f: unknown) => fontSet.delete(f),
      },
    };
    let resolveFirst!: () => void;
    let firstCall = true;
    (globalThis as { FontFace?: unknown }).FontFace = class RaceFontFace {
      family: string;
      constructor(family: string) {
        this.family = family;
      }
      load() {
        if (firstCall) {
          firstCall = false;
          return new Promise<RaceFontFace>((resolve) => {
            resolveFirst = () => resolve(this);
          });
        }
        return Promise.resolve(this);
      }
    };

    const call1 = syncCustomFontFaces([fontA, fontB]);
    const call2 = syncCustomFontFaces([]);
    resolveFirst();
    await Promise.all([call1, call2]);
    assert.equal(fontSet.size, 0, 'superseded syncCustomFontFaces must not leak Font B');
  } finally {
    clearCustomFontFaces();
    if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = prevDoc;
    if (prevFontFace === undefined) delete (globalThis as { FontFace?: unknown }).FontFace;
    else (globalThis as { FontFace?: unknown }).FontFace = prevFontFace;
  }
});

test('v1.3.3 L2: isSafeFontDataUrl accepts legacy application/font-woff2 and application/font-sfnt MIME prefixes', () => {
  const woff2B64 = btoa(String.fromCharCode(...makeFontBytes([0x77, 0x4f, 0x46, 0x32], 64)));
  const sfntB64 = btoa(String.fromCharCode(...makeFontBytes([0x00, 0x01, 0x00, 0x00], 64)));

  assert.equal(isSafeFontDataUrl(`data:application/font-woff2;base64,${woff2B64}`).valid, true);
  assert.equal(isSafeFontDataUrl(`data:application/font-sfnt;base64,${sfntB64}`).valid, true);
  assert.equal(isSafeFontDataUrl(`data:font/woff2;base64,${woff2B64}`).valid, true);
  assert.equal(isSafeFontDataUrl('data:application/font-sfnt;base64,invalid!!').valid, false);
});

test('v1.3.4 M1/M2: sanitizeCustomFonts enforces safe DeckSlabCustom_ families & registerCustomFontFace cleans sync throw and stale retry', async () => {
  const validDataUrl = `data:font/ttf;base64,${btoa(
    String.fromCharCode(...makeFontBytes([0x00, 0x01, 0x00, 0x00], 64))
  )}`;

  // M1: leading-digit, CSS keyword, system family names, case-insensitive duplicates, and control chars in id
  const sanitized = sanitizeCustomFonts([
    {
      id: 'bad\u0007\nid',
      name: 'Alpha',
      familyName: '123Invalid',
      format: 'truetype',
      dataUrl: validDataUrl,
    },
    {
      id: 'kw-font',
      name: 'Beta',
      familyName: 'inherit',
      format: 'truetype',
      dataUrl: validDataUrl,
    },
    {
      id: 'sys-font',
      name: 'Gamma',
      familyName: 'Georgia',
      format: 'truetype',
      dataUrl: validDataUrl,
    },
    {
      id: 'case-1',
      name: 'Delta',
      familyName: 'DeckSlabCustom_Foo',
      format: 'truetype',
      dataUrl: validDataUrl,
    },
    {
      id: 'case-2',
      name: 'Delta2',
      familyName: 'DeckSlabCustom_foo',
      format: 'truetype',
      dataUrl: validDataUrl,
    },
  ]);
  assert.equal(sanitized.length, 5);
  assert.equal(sanitized[0].id, 'bad id');
  assert.ok(/^DeckSlabCustom_[A-Za-z0-9_]+$/.test(sanitized[0].familyName));
  assert.ok(/^DeckSlabCustom_[A-Za-z0-9_]+$/.test(sanitized[1].familyName));
  assert.ok(/^DeckSlabCustom_[A-Za-z0-9_]+$/.test(sanitized[2].familyName));
  assert.equal(sanitized[3].familyName, 'DeckSlabCustom_Foo');
  assert.notEqual(sanitized[4].familyName.toLowerCase(), sanitized[3].familyName.toLowerCase());

  // M2: synchronous new FontFace throw must not leak inFlightFontLoads or permanently cache failure
  const prevDoc = (globalThis as { document?: unknown }).document;
  const prevFontFace = (globalThis as { FontFace?: unknown }).FontFace;
  try {
    const fontSet = new Set<unknown>();
    (globalThis as { document?: unknown }).document = {
      fonts: {
        add: (f: unknown) => fontSet.add(f),
        delete: (f: unknown) => fontSet.delete(f),
      },
    };
    let shouldThrowSync = true;
    let ctorCount = 0;
    let resolveSlow!: () => void;
    let slowNext = false;
    (globalThis as { FontFace?: unknown }).FontFace = class TestFontFace {
      family: string;
      constructor(family: string) {
        ctorCount++;
        if (shouldThrowSync) {
          throw new Error('sync ctor fail');
        }
        this.family = family;
      }
      load() {
        if (slowNext) {
          slowNext = false;
          return new Promise<TestFontFace>((resolve) => {
            resolveSlow = () => resolve(this);
          });
        }
        return Promise.resolve(this);
      }
    };

    const fontDef = sanitized[3];
    const first = await registerCustomFontFace(fontDef);
    assert.equal(first.ok, false);
    assert.equal(ctorCount, 1);

    shouldThrowSync = false;
    const retry = await registerCustomFontFace(fontDef);
    assert.equal(retry.ok, true);
    assert.equal(ctorCount, 2);
    assert.equal(fontSet.size, 1);

    // M2: superseding in-flight load with corrupt dataUrl clears stale inFlight entry
    unregisterCustomFontFace(fontDef.id);
    slowNext = true;
    const slowPromise = registerCustomFontFace(fontDef);
    const badRes = await registerCustomFontFace({
      ...fontDef,
      dataUrl: 'data:font/ttf;base64,INVALID',
    });
    assert.equal(badRes.ok, false);
    const retryAfterCorrupt = await registerCustomFontFace(fontDef);
    assert.equal(retryAfterCorrupt.ok, true);
    resolveSlow();
    const slowRes = await slowPromise;
    assert.equal(slowRes.ok, false);
  } finally {
    clearCustomFontFaces();
    if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = prevDoc;
    if (prevFontFace === undefined) delete (globalThis as { FontFace?: unknown }).FontFace;
    else (globalThis as { FontFace?: unknown }).FontFace = prevFontFace;
  }
});
