import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearRendererCaches,
  computeLayout,
  computeOverlayDrawRect,
  computeSafeAreaRect,
  getElementResizeBounds,
  getProceduralCacheStats,
  renderCardToCanvas,
  setBoundedCache,
} from './cardRenderer';
import {
  CARD_FORMATS,
  createCustomRarityDef,
  FORMAT_ORDER,
  getLayerIdForElement,
  PRESET_ORDER,
  RESIZABLE_ELEMENT_IDS,
  resolveCardFormatSpec,
  validateCardJson,
} from './presets';
import { createBlankCard } from './sampleCards';

test('computeLayout keeps all card regions inside safe bounds across all formats, presets, borders, and art heights', () => {
  for (const format of FORMAT_ORDER) {
    for (const preset of PRESET_ORDER) {
      for (const borderWidth of [2, 16]) {
        for (const artHeightPct of [20, 40, 60]) {
          for (const includeBleed of [false, true]) {
            const card = createBlankCard(preset, format);
            card.content.footerText = 'TEST // 01';
            card.style.borderWidth = borderWidth;
            card.style.artHeightPct = artHeightPct;

            const m = computeLayout(card, includeBleed);
            const spec = CARD_FORMATS[format];
            const safeLeft = m.ox + spec.safePx;
            const safeRight = m.ox + m.tw - spec.safePx;

            assert.ok(m.titleRect.x >= safeLeft, `${format}/${preset} titleRect.x inside safe`);
            assert.ok(
              m.titleRect.x + m.titleRect.w <= safeRight + 0.01,
              `${format}/${preset} titleRect.right inside safe`
            );
            assert.ok(m.artRect.h >= 70, `${format}/${preset} artRect.h >= 70`);
            assert.ok(m.bodyRect.h >= 60, `${format}/${preset} bodyRect.h >= 60`);
            assert.ok(
              m.bodyRect.y >= m.artRect.y + m.artRect.h,
              `${format}/${preset} bodyRect below artRect`
            );
            assert.ok(
              m.footerRect.y >= m.bodyRect.y + m.bodyRect.h,
              `${format}/${preset} footerRect below bodyRect`
            );
            assert.ok(
              m.costCenter.x - m.costCenter.r >= safeLeft - 0.01,
              `${format}/${preset} cost badge inside safe margin`
            );
          }
        }
      }
    }
  }
});

test('computeLayout reclaims footer space when stat pills are off and footerText is empty', () => {
  const withFooter = createBlankCard('tcg', 'poker');
  withFooter.style.showStatsFooter = false;
  withFooter.content.footerText = 'CORE // 01';
  const mWith = computeLayout(withFooter, false);

  const noFooter = createBlankCard('tcg', 'poker');
  noFooter.style.showStatsFooter = false;
  noFooter.content.footerText = '';
  const mWithout = computeLayout(noFooter, false);

  assert.ok(mWith.footerRect.h > 0);
  assert.equal(mWithout.footerRect.h, 0);
  assert.ok(mWithout.bodyRect.h > mWith.bodyRect.h);

  const blankPixel = createBlankCard('pixel', 'poker');
  const mBlankPixel = computeLayout(blankPixel, false);
  assert.equal(mBlankPixel.footerRect.h, 0);

  const bleedMetrics = computeLayout(blankPixel, true);
  assert.equal(bleedMetrics.ox, 29.5);
  assert.equal(bleedMetrics.oy, 29.5);
});

test('computeLayout shifts elementRects deterministically when layout offsets are applied', () => {
  const baseCard = createBlankCard('tcg', 'poker');
  baseCard.content.subtitle = 'Test Type';
  baseCard.content.statLeftLabel = 'ATK';
  baseCard.content.statLeftValue = '4';
  baseCard.content.footerText = 'CORE // 01';

  const m0 = computeLayout(baseCard, false);
  const shifted = createBlankCard('tcg', 'poker');
  shifted.content = { ...baseCard.content };
  shifted.layout.offsets = {
    title: { x: 24, y: -10 },
    cost: { x: -12, y: 15 },
    body: { x: 0, y: 30 },
    footer: { x: 16, y: -8 },
  };

  const m1 = computeLayout(shifted, false);
  assert.equal(m1.titleRect.x, m0.titleRect.x + 24);
  assert.equal(m1.titleRect.y, m0.titleRect.y - 10);
  assert.equal(m1.costCenter.x, m0.costCenter.x - 12);
  assert.equal(m1.costCenter.y, m0.costCenter.y + 15);
  assert.equal(m1.bodyRect.y, m0.bodyRect.y + 30);
  assert.equal(m1.elementRects.footer.x, m0.elementRects.footer.x + 16);
  assert.equal(m1.elementRects.footer.y, m0.elementRects.footer.y - 8);
});

test('computeLayout supports custom landscape & compact card dimensions and element sizeDeltas', () => {
  for (const size of [
    { widthMm: 100, heightMm: 70, lockAspect: false },
    { widthMm: 35, heightMm: 50, lockAspect: false },
  ]) {
    const spec = resolveCardFormatSpec('custom', size);
    for (const preset of PRESET_ORDER) {
      const card = createBlankCard(preset, 'custom');
      card.customSize = size;
      card.content.footerText = 'CUSTOM // 01';
      const m = computeLayout(card, false);
      assert.equal(m.tw, spec.trimWidthPx);
      assert.equal(m.th, spec.trimHeightPx);
      assert.ok(m.artRect.w > 80 && m.artRect.h >= 70, `${size.widthMm}x${size.heightMm}/${preset} artRect`);
      assert.ok(m.bodyRect.w > 80 && m.bodyRect.h >= 60, `${size.widthMm}x${size.heightMm}/${preset} bodyRect`);
      assert.ok(m.footerRect.y >= m.bodyRect.y + m.bodyRect.h, `${size.widthMm}x${size.heightMm}/${preset} footerRect`);
    }
  }

  const base = createBlankCard('tcg', 'poker');
  const mBase = computeLayout(base, false);
  const resized = createBlankCard('tcg', 'poker');
  resized.layout.sizeDeltas = {
    artBox: { dw: 20, dh: 30 },
    title: { dw: 14, dh: 12 },
    body: { dw: 24, dh: -16 },
    statLeft: { dw: 18, dh: 8 },
    statRight: { dw: 16, dh: 10 },
  };
  const mResized = computeLayout(resized, false);
  assert.equal(mResized.artRect.w, mBase.artRect.w + 20);
  assert.equal(mResized.artRect.h, mBase.artRect.h + 30);
  assert.equal(mResized.titleRect.w, mBase.titleRect.w + 14);
  assert.equal(mResized.titleRect.h, mBase.titleRect.h + 12);
  assert.equal(mResized.bodyRect.w, mBase.bodyRect.w + 24);
  assert.equal(mResized.bodyRect.h, mBase.bodyRect.h - 16);
  assert.equal(mResized.elementRects.statLeft.w, mBase.elementRects.statLeft.w + 18);
  assert.equal(mResized.elementRects.statRight.w, mBase.elementRects.statRight.w + 16);

  // Large positive & negative sizeDeltas up to [-320, 480] remain valid and non-NaN even on wide custom banners
  const banner = createBlankCard('scifi', 'custom');
  banner.customSize = { widthMm: 140, heightMm: 50, lockAspect: false };
  banner.layout.sizeDeltas = { body: { dw: 400, dh: -280 } };
  const mBanner = computeLayout(banner, true);
  assert.ok(Number.isFinite(mBanner.bodyRect.w) && mBanner.bodyRect.w > 0);
  assert.ok(Number.isFinite(mBanner.bodyRect.h) && mBanner.bodyRect.h > 0);
});

test('computeLayout handles extreme 25x220, 220x25, 25x25 custom cards, clamps borderWidth, enforces readable stat minHeight, and computes tight resize bounds', () => {
  for (const size of [
    { widthMm: 25, heightMm: 220, lockAspect: false },
    { widthMm: 220, heightMm: 25, lockAspect: false },
    { widthMm: 25, heightMm: 25, lockAspect: false },
  ]) {
    for (const preset of PRESET_ORDER) {
      const card = createBlankCard(preset, 'custom');
      card.customSize = size;
      card.style.borderWidth = 999; // Should be clamped safely
      card.content.statLeftLabel = 'ATK';
      card.content.statLeftValue = '4';
      card.content.statRightLabel = 'DEF';
      card.content.statRightValue = '2';
      card.content.footerText = 'EDGE // 01';
      const m = computeLayout(card, true);
      assert.ok(m.artRect.y >= m.titleRect.y + m.titleRect.h, `${size.widthMm}x${size.heightMm}/${preset} art below title`);
      assert.ok(m.bodyRect.y >= m.artRect.y + m.artRect.h, `${size.widthMm}x${size.heightMm}/${preset} body below art`);
      assert.ok(m.footerRect.y >= m.bodyRect.y + m.bodyRect.h, `${size.widthMm}x${size.heightMm}/${preset} footer below body`);
      assert.ok(m.elementRects.statRight.h >= 28, `${size.widthMm}x${size.heightMm}/${preset} statRight min height >= 28`);
    }
  }

  // Tight resize bounds match computeLayout minimums (no dead-zone accumulation)
  const poker = createBlankCard('tcg', 'poker');
  poker.content.statRightLabel = 'DEF';
  poker.content.statRightValue = '2';
  const statBounds = getElementResizeBounds(poker, false, 'statRight');
  poker.layout.sizeDeltas = { statRight: { dw: statBounds.minDw, dh: statBounds.minDh } };
  const mMin = computeLayout(poker, false);
  assert.ok(mMin.elementRects.statRight.h >= 28);
  assert.ok(statBounds.minDh > -320);
});

test('v0.12 layout handles landscape compact ratios, title height resize delta, top-anchored stat resize, and noir/minimal safe rarity bounds', () => {
  // Landscape card allocates sane compact title/footer instead of starving art/body
  const wide = createBlankCard('tcg', 'custom');
  wide.customSize = { widthMm: 140, heightMm: 60, lockAspect: false };
  const mWide = computeLayout(wide, false);
  assert.ok(mWide.titleRect.h <= 130);
  assert.ok(mWide.artRect.h >= 70);
  assert.ok(mWide.bodyRect.h >= 60);

  // Title height resize delta propagates accurately into titleRect.h
  const base = createBlankCard('tcg', 'poker');
  const mBase = computeLayout(base, false);
  const resized = createBlankCard('tcg', 'poker');
  resized.layout.sizeDeltas = { title: { dw: 0, dh: 12 } };
  const mResized = computeLayout(resized, false);
  assert.equal(mResized.titleRect.h, mBase.titleRect.h + 12);

  // Stat pill vertical resize keeps top edge anchored when growing/shrinking
  const statCard = createBlankCard('tcg', 'poker');
  statCard.content.statRightLabel = 'DEF';
  statCard.content.statRightValue = '5';
  const mStatBase = computeLayout(statCard, false);
  const statTall = cloneCardWithStatDelta(statCard, 18);
  const mStatTall = computeLayout(statTall, false);
  assert.equal(mStatTall.elementRects.statRight.y, mStatBase.elementRects.statRight.y);
  assert.equal(mStatTall.elementRects.statRight.h, mStatBase.elementRects.statRight.h + 18);

  // noir & minimal rarity badges stay inside safe inset bounds
  const mythicDef = createCustomRarityDef('Mythic', '#FF2E93');
  for (const preset of ['noir', 'minimal'] as const) {
    const c = createBlankCard(preset, 'poker');
    c.customRarities = [mythicDef];
    c.content.rarity = mythicDef.id;
    const m = computeLayout(c, false);
    const safeRight = m.ox + m.tw - resolveCardFormatSpec('poker').safePx;
    const rarRight = m.elementRects.rarity.x + m.elementRects.rarity.w;
    assert.ok(rarRight <= safeRight + 0.01, `${preset} rarity stays inside right safe margin`);
  }
});

function cloneCardWithStatDelta(card: ReturnType<typeof createBlankCard>, dh: number) {
  return {
    ...card,
    layout: {
      ...card.layout,
      sizeDeltas: {
        ...card.layout.sizeDeltas,
        statRight: { dw: 0, dh },
      },
    },
  };
}

test('v0.13 layout keeps default titleRect centered, clears thick noir/minimal borders, and bounds extreme scifi/pixel rarity drag', () => {
  for (const preset of ['tcg', 'pixel', 'zine', 'scifi', 'noir', 'minimal'] as const) {
    const c = createBlankCard(preset, 'poker');
    const m = computeLayout(c, false);
    const cardCenterX = m.ox + m.tw * 0.5;
    const titleBoxCenterX = m.titleRect.x + m.titleRect.w * 0.5;
    assert.ok(Math.abs(cardCenterX - titleBoxCenterX) <= 0.5, `${preset} default titleRect is centered`);
  }

  for (const preset of ['pixel', 'scifi'] as const) {
    const c = createBlankCard(preset, 'poker');
    c.layout.offsets.rarity = { x: -500, y: 0 };
    const m = computeLayout(c, false);
    assert.ok(m.elementRects.title.w >= 180 && m.elementRects.title.w >= m.titleRect.w * 0.35, `${preset} title retains readable width under extreme left rarity drag`);
  }

  const mythicDef = createCustomRarityDef('Mythic', '#FF2E93');
  for (const preset of ['noir', 'minimal'] as const) {
    const c = createBlankCard(preset, 'poker');
    c.style.borderWidth = 16;
    c.customRarities = [mythicDef];
    c.content.rarity = mythicDef.id;
    const m = computeLayout(c, false);
    const safeRight = m.ox + m.tw - resolveCardFormatSpec('poker').safePx;
    assert.ok(m.elementRects.rarity.x + m.elementRects.rarity.w <= safeRight + 0.01);
    const b = 16 * 3.1;
    const innerFrameRight =
      preset === 'noir'
        ? m.ox + m.tw - (Math.max(18 * m.u, b * 0.5 + 4 * m.u) + Math.max(3, b * 0.55) * 0.5)
        : m.ox + m.tw - (Math.max(14 * m.u, b * 0.45) + Math.max(2, b * 0.35) * 0.5);
    assert.ok(
      m.elementRects.rarity.x + m.elementRects.rarity.w <= innerFrameRight + 0.01,
      `${preset} rarity clears thick inner border stroke`
    );
  }
});

test('v0.14 noir/minimal rarity lives in titleRect and maps to title layer, and empty title uses top 42% hitbox', () => {
  for (const preset of ['noir', 'minimal'] as const) {
    assert.equal(getLayerIdForElement('rarity', preset), 'title');
    const c = createBlankCard(preset, 'mini');
    c.content.rarity = 'Epic';
    const m = computeLayout(c, false);
    const rar = m.elementRects.rarity;
    assert.ok(rar.y >= m.titleRect.y - 0.5 && rar.y + rar.h <= m.titleRect.y + m.titleRect.h + 0.5);
    assert.ok(
      m.elementRects.title.x + m.elementRects.title.w <= rar.x + 0.5,
      `${preset} mini title text inset stops before rarity badge`
    );
  }

  // Empty title keeps top 42% clickable region when subtitle is present
  const emptyTitle = createBlankCard('tcg', 'poker');
  emptyTitle.content.title = '   ';
  emptyTitle.content.subtitle = 'Sub';
  const mEmpty = computeLayout(emptyTitle, false);
  assert.ok(Math.abs(mEmpty.elementRects.title.h - mEmpty.titleRect.h * 0.42) < 0.5);
  assert.ok(mEmpty.elementRects.subtitle.y >= mEmpty.elementRects.title.y + mEmpty.elementRects.title.h - 0.5);
});

test('v0.15 setBoundedCache enforces byte budget and getProceduralCacheStats tracks cache size cleanly', () => {
  const prevCanvasDesc = Object.getOwnPropertyDescriptor(globalThis, 'HTMLCanvasElement');
  class FakeCanvas {
    width: number;
    height: number;
    constructor(w: number, h: number) {
      this.width = w;
      this.height = h;
    }
  }
  Object.defineProperty(globalThis, 'HTMLCanvasElement', {
    configurable: true,
    value: FakeCanvas,
  });

  try {
    clearRendererCaches();
    assert.deepEqual(getProceduralCacheStats(), { entries: 0, bytes: 0 });

    const testCache = new Map<string, HTMLCanvasElement>();
    // Each 100x100 canvas is 40,000 bytes; 50,000 byte budget keeps 1 latest entry
    const c1 = new FakeCanvas(100, 100) as unknown as HTMLCanvasElement;
    const c2 = new FakeCanvas(100, 100) as unknown as HTMLCanvasElement;
    setBoundedCache(testCache, 'k1', c1, 8, 50_000);
    setBoundedCache(testCache, 'k2', c2, 8, 50_000);
    assert.equal(testCache.has('k1'), false);
    assert.equal(testCache.has('k2'), true);
    assert.equal((c1 as unknown as FakeCanvas).width, 0);
    assert.equal((c2 as unknown as FakeCanvas).width, 100);
  } finally {
    if (prevCanvasDesc) {
      Object.defineProperty(globalThis, 'HTMLCanvasElement', prevCanvasDesc);
    } else {
      delete (globalThis as Record<string, unknown>).HTMLCanvasElement;
    }
  }
});

test('v0.16 cardLayout caps resize deltas proportionally on giant custom cards and keeps pixel footer inset', () => {
  const giant = createBlankCard('tcg', 'custom');
  giant.customSize = { widthMm: 220, heightMm: 220, lockAspect: false };
  const mGiant = computeLayout(giant, false);
  const bounds = getElementResizeBounds(giant, false, 'body');
  assert.equal(bounds.maxDw, Math.max(120, Math.round(mGiant.tw * 0.6)));
  assert.equal(bounds.maxDh, Math.max(120, Math.round(mGiant.th * 0.6)));

  const px = createBlankCard('pixel', 'poker');
  px.content.footerText = 'PX-01';
  const mPx = computeLayout(px, false);
  const innerInset = Math.max(14 * mPx.u, (px.style.borderWidth * 0.9 * mPx.u) * 0.6 + 6 * mPx.u);
  assert.ok(mPx.elementRects.footer.x >= mPx.ox + innerInset + 8 * mPx.u - 0.5);
});

test('v0.17 cardLayout tracks widened/dragged noir & minimal title for rarity anchor, aligns pixel footer reserve, and shifts taller stat pills upward', () => {
  // Widening/dragging noir & minimal title shifts rarity anchor without overlapping widened title box
  for (const preset of ['noir', 'minimal'] as const) {
    const base = createBlankCard(preset, 'poker');
    base.content.rarity = 'Rare';
    base.content.title = 'Short Title';
    const widened = createBlankCard(preset, 'poker');
    widened.content.rarity = 'Rare';
    widened.content.title = 'Short Title';
    widened.layout.sizeDeltas = { title: { dw: 24, dh: 0 } };
    const mBase = computeLayout(base, false);
    const mWide = computeLayout(widened, false);
    assert.ok(mWide.elementRects.rarity.x >= mBase.elementRects.rarity.x);
    assert.ok(
      mWide.elementRects.title.x + mWide.elementRects.title.w <= mWide.elementRects.rarity.x + 0.5,
      `${preset} widened title stays clear of rarity badge`
    );
  }

  // Pixel single-stat footer leaves footer rect inside inner margin without overlapping statLeft
  const pxStat = createBlankCard('pixel', 'poker');
  pxStat.content.statLeftLabel = 'ATK';
  pxStat.content.statLeftValue = '9';
  pxStat.content.statRightLabel = '';
  pxStat.content.statRightValue = '';
  pxStat.content.footerText = 'CARD #001';
  const mPxStat = computeLayout(pxStat, false);
  assert.ok(
    mPxStat.elementRects.footer.x >= mPxStat.elementRects.statLeft.x + mPxStat.elementRects.statLeft.w - 0.5
  );

  // Tall statLeft (dh > 0) shifts top y upward once bottom would exceed maxPillBottom; dh < 0 stays below base bottom
  const statBase = createBlankCard('tcg', 'poker');
  statBase.content.statLeftLabel = 'ATK';
  statBase.content.statLeftValue = '10';
  const mStatBase = computeLayout(statBase, false);

  const statTall = createBlankCard('tcg', 'poker');
  statTall.content.statLeftLabel = 'ATK';
  statTall.content.statLeftValue = '10';
  statTall.layout.sizeDeltas = { statLeft: { dw: 0, dh: 80 } };
  const mStatTall = computeLayout(statTall, false);
  assert.ok(mStatTall.elementRects.statLeft.h > mStatBase.elementRects.statLeft.h);
  assert.ok(mStatTall.elementRects.statLeft.y < mStatBase.elementRects.statLeft.y);
  assert.ok(
    mStatTall.elementRects.statLeft.y + mStatTall.elementRects.statLeft.h <=
      mStatTall.oy + mStatTall.th - 6 * mStatTall.u + 0.5
  );

  const statShort = createBlankCard('tcg', 'poker');
  statShort.content.statLeftLabel = 'ATK';
  statShort.content.statLeftValue = '10';
  statShort.layout.sizeDeltas = { statLeft: { dw: 0, dh: -10 } };
  const mStatShort = computeLayout(statShort, false);
  assert.ok(mStatShort.elementRects.statLeft.h < mStatBase.elementRects.statLeft.h);
  assert.equal(mStatShort.elementRects.statLeft.y, mStatBase.elementRects.statLeft.y);
});

test('v0.19 cardRenderer applies statLeft/statRight vertical offsets once across all presets and keeps pixel footer bar bounded', () => {
  interface RecordedDrawCall {
    fillRects: Array<{ x: number; y: number; w: number; h: number }>;
    fillTexts: Array<{ text: string; x: number; y: number }>;
  }

  const createMockCanvas = (rec: RecordedDrawCall): HTMLCanvasElement => {
    const gradientStub = { addColorStop: () => {} };
    const noop = () => {};
    const target: Record<string, unknown> = {
      font: '700 12px monospace',
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      textAlign: 'left',
      textBaseline: 'alphabetic',
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      imageSmoothingEnabled: true,
      shadowBlur: 0,
      shadowColor: 'transparent',
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      clearRect: noop,
      save: noop,
      restore: noop,
      scale: noop,
      translate: noop,
      rotate: noop,
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      arc: noop,
      arcTo: noop,
      quadraticCurveTo: noop,
      bezierCurveTo: noop,
      rect: noop,
      clip: noop,
      fill: noop,
      stroke: noop,
      setLineDash: noop,
      drawImage: noop,
      createLinearGradient: () => gradientStub,
      createRadialGradient: () => gradientStub,
      measureText: (text: string) => ({ width: text.length * 7 }),
      fillRect: (x: number, y: number, w: number, h: number) => {
        rec.fillRects.push({ x, y, w, h });
      },
      strokeRect: noop,
      fillText: (text: string, x: number, y: number) => {
        rec.fillTexts.push({ text, x, y });
      },
    };
    const ctx = new Proxy(target, {
      get(obj, prop) {
        if (prop in obj) return obj[prop as string];
        return noop;
      },
    }) as unknown as CanvasRenderingContext2D;
    return {
      width: 0,
      height: 0,
      getContext: (kind: string) => (kind === '2d' ? ctx : null),
    } as unknown as HTMLCanvasElement;
  };

  for (const preset of PRESET_ORDER) {
    const rec: RecordedDrawCall = { fillRects: [], fillTexts: [] };
    const canvas = createMockCanvas(rec);
    const card = createBlankCard(preset, 'poker');
    card.layers = card.layers.map((l) => ({ ...l, visible: l.id === 'stats' }));
    card.content.statLeftLabel = 'ATK';
    card.content.statLeftValue = 'LVAL';
    card.content.statRightLabel = 'DEF';
    card.content.statRightValue = 'RVAL';
    card.layout.offsets.statLeft = { x: 0, y: -120 };
    card.layout.offsets.statRight = { x: 0, y: -120 };

    const m = computeLayout(card, false);
    renderCardToCanvas(canvas, card, { includeBleed: false, layout: m, isExport: true });

    const leftTexts = rec.fillTexts.filter((t) => t.text.includes('LVAL'));
    const rightTexts = rec.fillTexts.filter((t) => t.text.includes('RVAL'));
    assert.ok(leftTexts.length > 0, `${preset} rendered left stat value`);
    assert.ok(rightTexts.length > 0, `${preset} rendered right stat value`);
    for (const t of leftTexts) {
      assert.ok(
        t.y >= m.elementRects.statLeft.y && t.y <= m.elementRects.statLeft.y + m.elementRects.statLeft.h,
        `${preset} left stat text y (${t.y}) stays inside statLeft box [${m.elementRects.statLeft.y}, ${m.elementRects.statLeft.y + m.elementRects.statLeft.h}]`
      );
    }
    for (const t of rightTexts) {
      assert.ok(
        t.y >= m.elementRects.statRight.y && t.y <= m.elementRects.statRight.y + m.elementRects.statRight.h,
        `${preset} right stat text y (${t.y}) stays inside statRight box [${m.elementRects.statRight.y}, ${m.elementRects.statRight.y + m.elementRects.statRight.h}]`
      );
    }
  }

  // Dragging statLeft sharply upward on pixel must not stretch the footer panel bar into card body
  const pxRec: RecordedDrawCall = { fillRects: [], fillTexts: [] };
  const pxCanvas = createMockCanvas(pxRec);
  const pxCard = createBlankCard('pixel', 'poker');
  pxCard.layers = pxCard.layers.map((l) => ({ ...l, visible: l.id === 'stats' }));
  pxCard.content.statLeftLabel = 'ATK';
  pxCard.content.statLeftValue = '9';
  pxCard.layout.offsets.statLeft = { x: 0, y: -200 };
  const mPx = computeLayout(pxCard, false);
  renderCardToCanvas(pxCanvas, pxCard, { includeBleed: false, layout: mPx, isExport: true });

  const footerBarRect = pxRec.fillRects.find((r) => Math.abs(r.w - mPx.footerRect.w) < 0.5);
  assert.ok(footerBarRect, 'pixel footer bar was drawn');
  assert.ok(
    footerBarRect.y >= mPx.footerRect.y - 4 * mPx.u,
    `pixel footer bar y (${footerBarRect.y}) does not stretch upward toward dragged stat pill`
  );
  assert.ok(
    footerBarRect.h <= mPx.footerRect.h + 16 * mPx.u,
    `pixel footer bar height (${footerBarRect.h}) remains compact`
  );
});

test('v1.0 layout & renderer keep pixel footer full-width with empty stats, clamp statLeft Y inside frame, scale single-axis target dims, and relax shrink delta bounds', () => {
  // pixelEmptyReserve only applies when at least one stat is non-empty
  const pixelCard = createBlankCard('pixel', 'poker');
  pixelCard.content.statLeftLabel = '';
  pixelCard.content.statLeftValue = '';
  pixelCard.content.statRightLabel = '';
  pixelCard.content.statRightValue = '';
  pixelCard.content.footerText = 'ONLY FOOTER TEXT';
  const mEmptyStats = computeLayout(pixelCard, false);
  assert.equal(mEmptyStats.elementRects.footer.w, mEmptyStats.footerRect.w);

  // Oversized statLeft height delta clamps basePillY within safe card frame
  const extremeCard = createBlankCard('tcg', 'poker');
  extremeCard.content.statLeftLabel = 'ATK';
  extremeCard.content.statLeftValue = '9';
  extremeCard.layout.sizeDeltas = { statLeft: { dw: 0, dh: 1200 } };
  const mExtreme = computeLayout(extremeCard, false);
  assert.ok(mExtreme.elementRects.statLeft.y >= 0);

  // validateCardJson (via sanitizeLayoutOverrides) allows shrink deltas down to -96% of maxDim without over-clamping
  const validated = validateCardJson({
    ...pixelCard,
    layout: {
      ...pixelCard.layout,
      sizeDeltas: { body: { dw: -960, dh: -960 } },
    },
  });
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(validated.card.layout.sizeDeltas?.body?.dw, -960);
  }

  // Single-axis targetWidth preserves card aspect ratio on renderCardToCanvas
  const targetCanvas = {
    width: 0,
    height: 0,
    getContext: () => null,
  } as unknown as HTMLCanvasElement;
  const spec = resolveCardFormatSpec('poker');
  renderCardToCanvas(targetCanvas, pixelCard, {
    includeBleed: false,
    targetWidth: Math.round(spec.trimWidthPx * 0.5),
  });
  assert.equal(targetCanvas.width, Math.round(spec.trimWidthPx * 0.5));
  assert.equal(targetCanvas.height, Math.round(spec.trimHeightPx * 0.5));
});

test('v1.1 layout & renderer support 9-element free resizing, non-proportional overlay scaleX/scaleY, Safe Area clip, and scifi short body', () => {
  const baseCard = createBlankCard('tcg', 'poker');
  baseCard.content.subtitle = 'SUBTITLE';
  baseCard.content.cost = '3';
  baseCard.content.rarity = 'Rare';
  baseCard.content.footerText = 'SET // 001';
  baseCard.content.statLeftLabel = 'ATK';
  baseCard.content.statLeftValue = '4';
  baseCard.content.statRightLabel = 'DEF';
  baseCard.content.statRightValue = '5';
  const baseLayout = computeLayout(baseCard, false);

  // All 9 elements have valid resize bounds and respond to sizeDeltas independently
  for (const id of RESIZABLE_ELEMENT_IDS) {
    const b = getElementResizeBounds(baseCard, false, id);
    assert.ok(b.minDw < 0 && b.maxDw > 0, `${id} has valid dw bounds`);
    assert.ok(b.minDh < 0 && b.maxDh > 0, `${id} has valid dh bounds`);

    const resized = {
      ...baseCard,
      layout: {
        ...baseCard.layout,
        sizeDeltas: { [id]: { dw: 24, dh: 18 } },
      },
    };
    const nextLayout = computeLayout(resized, false);
    assert.equal(
      Math.round(nextLayout.elementRects[id].w - baseLayout.elementRects[id].w),
      24,
      `${id} width responds to dw`
    );
    assert.ok(
      nextLayout.elementRects[id].h >= baseLayout.elementRects[id].h + 8,
      `${id} height responds to dh`
    );
  }

  // Non-proportional overlay scaleX / scaleY
  const rect = computeOverlayDrawRect(
    {
      id: 'ov-free',
      name: 'Free',
      dataUrl: 'data:image/png;base64,AAAA',
      baseLayer: 1,
      localZIndex: 0,
      visible: true,
      clipToArtBox: false,
      x: 0,
      y: 0,
      scale: 100,
      scaleX: 200,
      scaleY: 50,
      rotation: 0,
      opacity: 100,
      flipX: false,
      flipY: false,
      blendMode: 'source-over',
    },
    baseLayout,
    100,
    100
  );
  assert.ok(Math.abs(rect.w / rect.h - 4) < 0.01, `expected 4:1 aspect ratio, got ${rect.w}:${rect.h}`);

  // computeSafeAreaRect computes strict safePx inset
  const spec = resolveCardFormatSpec('poker');
  const safeRect = computeSafeAreaRect(baseLayout, spec);
  assert.equal(safeRect.x, baseLayout.ox + spec.safePx);
  assert.equal(safeRect.y, baseLayout.oy + spec.safePx);
  assert.equal(safeRect.w, baseLayout.tw - spec.safePx * 2);
  assert.equal(safeRect.h, baseLayout.th - spec.safePx * 2);

  // Scifi short resized body & clipToSafeArea rendering never draw negative fillRect height
  const fillRectCalls: Array<{ w: number; h: number }> = [];
  const noop = () => {};
  const ctx = new Proxy(
    {
      fillStyle: '#000',
      strokeStyle: '#000',
      fillRect: (_x: number, _y: number, w: number, h: number) => {
        fillRectCalls.push({ w, h });
      },
      createLinearGradient: () => ({ addColorStop: noop }),
      createRadialGradient: () => ({ addColorStop: noop }),
      measureText: () => ({ width: 20 }),
    },
    {
      get(obj, prop) {
        if (prop in obj) return obj[prop as keyof typeof obj];
        return noop;
      },
    }
  ) as unknown as CanvasRenderingContext2D;
  const mockCanvas = {
    width: 0,
    height: 0,
    getContext: (kind: string) => (kind === '2d' ? ctx : null),
  } as unknown as HTMLCanvasElement;

  const scifiShort = createBlankCard('scifi', 'poker');
  scifiShort.layout.sizeDeltas = { body: { dw: 0, dh: -280 } };
  renderCardToCanvas(mockCanvas, scifiShort, {
    includeBleed: false,
    clipToSafeArea: true,
    isExport: false,
  });
  for (const r of fillRectCalls) {
    assert.ok(r.w >= 0 && r.h >= 0, `scifi fillRect dimensions must be non-negative: ${r.w}x${r.h}`);
  }
});

test('v1.3.2 M7/M9: title insets track resized cost badge & getElementResizeBounds preserves sibling sizeDeltas', () => {
  const card = createBlankCard('tcg', 'poker');
  card.content.cost = '9';
  card.content.title = 'Cost Inset';
  const base = computeLayout(card, false);

  const grownCost = {
    ...card,
    layout: {
      ...card.layout,
      sizeDeltas: { cost: { dw: 60, dh: 60 } },
    },
  };
  const grown = computeLayout(grownCost, false);
  assert.ok(grown.elementRects.title.w < base.elementRects.title.w, 'wider cost must shrink title text width');

  // M9: narrowing statLeft on mini format reveals footer; getElementResizeBounds('footer') must see sibling sizeDeltas
  const miniCard = createBlankCard('tcg', 'mini');
  miniCard.content.statLeftLabel = 'ATK';
  miniCard.content.statLeftValue = '1';
  miniCard.content.statRightLabel = 'DEF';
  miniCard.content.statRightValue = '2';
  miniCard.content.footerText = 'SET';
  miniCard.layout.sizeDeltas = {
    statLeft: { dw: -60, dh: 0 },
    statRight: { dw: -60, dh: 0 },
    footer: { dw: 40, dh: 0 },
  };
  const footerBounds = getElementResizeBounds(miniCard, false, 'footer');
  assert.ok(footerBounds.minDw < 0, `expected negative minDw for footer with narrowed stats, got ${footerBounds.minDw}`);
});

test('v1.3.3 M6: footer resize bounds allow height shrink even when collapsed & subtitle/footer widen with no dead zone', () => {
  const miniCollapsed = createBlankCard('tcg', 'mini');
  miniCollapsed.content.statLeftLabel = 'ATK';
  miniCollapsed.content.statLeftValue = '10';
  miniCollapsed.content.statRightLabel = 'DEF';
  miniCollapsed.content.statRightValue = '10';
  miniCollapsed.content.footerText = 'SET';
  miniCollapsed.layout.sizeDeltas = { footer: { dw: 0, dh: 30 } };
  const collapsedBounds = getElementResizeBounds(miniCollapsed, false, 'footer');
  assert.ok(collapsedBounds.minDh < 0, `expected negative minDh on collapsed footer, got ${collapsedBounds.minDh}`);

  const base = createBlankCard('tcg', 'poker');
  base.content.subtitle = 'Sub';
  base.content.cost = '9';
  base.layout.sizeDeltas = { cost: { dw: 420, dh: 0 } };
  const subAtZero = computeLayout(base, false).elementRects.subtitle.w;
  const widened = {
    ...base,
    layout: {
      ...base.layout,
      sizeDeltas: { ...base.layout.sizeDeltas, subtitle: { dw: 10, dh: 0 } },
    },
  };
  const subAtTen = computeLayout(widened, false).elementRects.subtitle.w;
  assert.ok(subAtTen > subAtZero, `expected subtitle width to grow immediately without dead zone (${subAtZero} -> ${subAtTen})`);
});

test('v1.3.4 M11/L8: tight footer avoids statRight overlap without sizeDeltas, 25mm footer resize has no dead zone, and custom safe margin cap is uniform', () => {
  // M11: when rawFooterMidW sits between 24 and 48*u, footer.w stays at rawFooterMidW rather than colliding with statRight
  const tightMini = createBlankCard('tcg', 'mini');
  tightMini.content.statLeftLabel = 'ATK';
  tightMini.content.statLeftValue = '10';
  tightMini.content.statRightLabel = 'DEF';
  tightMini.content.statRightValue = '10';
  tightMini.content.footerText = 'SET';
  tightMini.layout.sizeDeltas = {
    statLeft: { dw: 40, dh: 0 },
    statRight: { dw: 40, dh: 0 },
  };
  const mTight = computeLayout(tightMini, false);
  if (mTight.elementRects.footer.w > 0) {
    assert.ok(
      mTight.elementRects.footer.x + mTight.elementRects.footer.w <= mTight.elementRects.statRight.x + 1,
      `expected tight footer not to inflate past statRight (${mTight.elementRects.footer.x + mTight.elementRects.footer.w} vs ${mTight.elementRects.statRight.x})`
    );
  }

  // M11: 25x25mm footer resize starts changing immediately without dead zone
  const tiny25 = createBlankCard('tcg', 'custom');
  tiny25.customSize = { widthMm: 25, heightMm: 25, lockAspect: false };
  tiny25.content.footerText = '01';
  const tinyBaseW = computeLayout(tiny25, false).elementRects.footer.w;
  const tinyBounds = getElementResizeBounds(tiny25, false, 'footer');
  if (tinyBaseW > 0 && tinyBounds.minDw < 0) {
    tiny25.layout.sizeDeltas = { footer: { dw: -1, dh: 0 } };
    assert.ok(computeLayout(tiny25, false).elementRects.footer.w < tinyBaseW);
  }

  // L8: 25x25mm standard vs tgc share the uniform 0.12 safe margin cap
  const specStd = resolveCardFormatSpec('custom', { widthMm: 25, heightMm: 25, lockAspect: false }, 'standard');
  const specTgc = resolveCardFormatSpec('custom', { widthMm: 25, heightMm: 25, lockAspect: false }, 'tgc');
  assert.equal(specStd.safePx, Math.min(specStd.safePx, specStd.trimWidthPx * 0.12));
  assert.ok(specStd.safePx <= specTgc.safePx + 0.01);
});

test('noir poker back frame inset stays safely inside 3.0mm safe area across border widths 2..16', () => {
  for (const borderWidth of [2, 6, 12, 16]) {
    const card = createBlankCard('noir', 'poker');
    card.content.title = 'DECKSLAB';
    card.content.subtitle = 'OFFICIAL CARD BACK';
    card.content.footerText = 'DECKSLAB PRO // REVERSE';
    card.style.borderWidth = borderWidth;
    const m = computeLayout(card, false);
    const expectedInset = Math.max(38 * m.u, m.borderPx * 0.5 + 18 * m.u);
    assert.ok(expectedInset >= 38 * m.u - 0.01, `expected noir inset >= 38*u (got ${expectedInset})`);
    assert.ok(m.titleRect.x >= m.ox + expectedInset, `border ${borderWidth}: title left clipped noir frame`);
    assert.ok(m.titleRect.x + m.titleRect.w <= m.ox + m.tw - expectedInset + 0.01, `border ${borderWidth}: title right clipped noir frame`);
    assert.ok(m.artRect.h >= 70, `border ${borderWidth}: artRect collapsed`);
    assert.ok(m.bodyRect.h >= 60, `border ${borderWidth}: bodyRect collapsed`);
  }
});
