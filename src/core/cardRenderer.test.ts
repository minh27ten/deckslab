import test from 'node:test';
import assert from 'node:assert/strict';
import {
  paintFoilLayersOntoCanvas,
  renderCardToCanvas,
  renderFoilSnapshotToCanvas,
  resolveEffectiveTextEffect,
  toLowInkCardState,
} from './cardRenderer';
import { paintFoilLayerShapes } from './foilCanvasRenderer';
import { createDefaultFoilLayers, createFoilLayer } from './foilStyles';
import { resolveBgRgba, resolveBorderRgba, resolveTextRgba } from './rendererPrimitives';
import { createBlankCard } from './sampleCards';
import type { FoilLayerConfig } from './types';

function createMockCanvas2d(record?: {
  fillRects?: Array<{ x: number; y: number; w: number; h: number }>;
  compositeOps?: string[];
  alphas?: number[];
  draws?: number;
}) {
  const noop = () => {};
  const grad = () => ({ addColorStop: noop });
  const state: Record<string, unknown> = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    font: '12px sans-serif',
  };
  const ctx = new Proxy(
    {
      fillRect: (x: number, y: number, w: number, h: number) => {
        if (record?.compositeOps) {
          record.compositeOps.push(String(state.globalCompositeOperation));
        }
        if (record?.alphas) {
          record.alphas.push(Number(state.globalAlpha));
        }
        record?.fillRects?.push({ x, y, w, h });
      },
      drawImage: () => {
        if (record) record.draws = (record.draws ?? 0) + 1;
      },
      createLinearGradient: grad,
      createRadialGradient: grad,
      measureText: (txt: string) => ({ width: txt.length * 7 }),
      save: noop,
      restore: noop,
    },
    {
      get(obj, prop) {
        if (prop in obj) return obj[prop as keyof typeof obj];
        if (prop in state) return state[prop as string];
        return noop;
      },
      set(_obj, prop, value) {
        state[prop as string] = value;
        return true;
      },
    }
  ) as unknown as CanvasRenderingContext2D;

  const canvas = {
    width: 0,
    height: 0,
    getContext: (kind: string) => (kind === '2d' ? ctx : null),
  } as unknown as HTMLCanvasElement;

  return { ctx, canvas };
}

test('toLowInkCardState strips foil, effects, and normalizes palette while preserving fontId', () => {
  const card = createBlankCard('tcg', 'poker');
  card.artwork.backdrop = 'dark';
  card.style.foilMode = 'holo';
  card.style.foilLayers = createDefaultFoilLayers('holo');
  card.style.textEffect = {
    strokeWidth: 2,
    strokeColor: '#FF0000',
    shadowOpacity: 60,
    shadowColor: '#000000',
    shadowBlur: 4,
    shadowOffsetX: 1,
    shadowOffsetY: 2,
  };
  card.style.elementStyles = {
    title: {
      bgColor: '#123456',
      bgOpacity: 80,
      textColor: '#ABCDEF',
      textOpacity: 90,
      borderColor: '#654321',
      borderOpacity: 75,
      fontId: 'orbitron',
    },
  };

  const lowInk = toLowInkCardState(card);
  assert.equal(lowInk.artwork.backdrop, 'light');
  assert.equal(lowInk.style.backgroundColor, '#FFFFFF');
  assert.equal(lowInk.style.panelColor, '#FFFFFF');
  assert.equal(lowInk.style.accentColor, '#111111');
  assert.equal(lowInk.style.frameColor, '#111111');
  assert.equal(lowInk.style.textColor, '#111111');
  assert.equal(lowInk.style.textEffect, undefined);
  assert.equal(lowInk.style.foilMode, 'none');
  assert.deepEqual(lowInk.style.foilLayers, []);
  assert.equal(lowInk.style.elementStyles?.title?.bgColor, '#FFFFFF');
  assert.equal(lowInk.style.elementStyles?.title?.textColor, '#111111');
  assert.equal(lowInk.style.elementStyles?.title?.fontId, 'orbitron');
});

test('resolveEffectiveTextEffect merges element override and disables when lowInk is true', () => {
  const card = createBlankCard('tcg', 'poker');
  assert.equal(resolveEffectiveTextEffect(card, 'title', false), null);

  card.style.textEffect = {
    strokeWidth: 12,
    strokeColor: '#112233',
    shadowOpacity: 150,
    shadowColor: 'bad-color',
    shadowBlur: 4,
    shadowOffsetX: 20,
    shadowOffsetY: -20,
  };
  card.style.elementStyles = {
    title: {
      textEffect: {
        strokeWidth: 3,
      },
    },
  };

  assert.equal(resolveEffectiveTextEffect(card, 'title', true), null);

  const resolved = resolveEffectiveTextEffect(card, 'title', false);
  assert.ok(resolved);
  assert.equal(resolved.strokeWidth, 3);
  assert.equal(resolved.strokeColor, '#112233');
  assert.equal(resolved.shadowOpacity, 100);
  assert.equal(resolved.shadowColor, '#000000');
  assert.equal(resolved.shadowOffsetX, 12);
  assert.equal(resolved.shadowOffsetY, -12);
});

test('paintFoilLayersOntoCanvas paints enabled layers on scratch and direct paths', () => {
  const layers: FoilLayerConfig[] = [
    ...createDefaultFoilLayers('holo'),
    ...createDefaultFoilLayers('gold'),
    ...createDefaultFoilLayers('prismatic'),
    ...createDefaultFoilLayers('scanline'),
    ...createDefaultFoilLayers('sparkle'),
    {
      id: 'disabled-layer',
      type: 'holo',
      enabled: false,
      opacity: 80,
      colorPrimary: '#FF0000',
      colorSecondary: '#00FF00',
    },
  ];

  // Single-pass fallback (no scratchCanvas): 1 fillRect per enabled layer (5 enabled)
  const fallbackRec = { fillRects: [] as Array<{ x: number; y: number; w: number; h: number }> };
  const fallback = createMockCanvas2d(fallbackRec);
  paintFoilLayersOntoCanvas(fallback.ctx, layers, 375, 525, { rx: 6, ry: -10, lx: 55, ly: 40 }, null);
  assert.equal(fallbackRec.fillRects.length, 5);

  // Scratch canvas path: holo/gold/prismatic paint 2 fillRects each + scanline/sparkle 1 each = 8
  const mainRec = { draws: 0 };
  const main = createMockCanvas2d(mainRec);
  const scratchRec = { fillRects: [] as Array<{ x: number; y: number; w: number; h: number }> };
  const scratch = createMockCanvas2d(scratchRec);
  scratch.canvas.width = 375;
  scratch.canvas.height = 525;
  paintFoilLayersOntoCanvas(main.ctx, layers, 375, 525, { rx: 6, ry: -10, lx: 55, ly: 40 }, scratch.canvas);
  assert.equal(mainRec.draws, 5);
  assert.equal(scratchRec.fillRects.length, 8);
});

test('renderFoilSnapshotToCanvas clamps oversized targets and applies active foil mode', () => {
  const card = createBlankCard('tcg', 'poker');
  const { canvas } = createMockCanvas2d();

  const res = renderFoilSnapshotToCanvas(canvas, card, 'holo', {
    targetWidth: 10000,
    targetHeight: 14000,
  });

  assert.ok(res.width <= 4096);
  assert.ok(res.height <= 4096);
  assert.ok(res.width * res.height <= 12_000_000);
  assert.ok(res.effectiveDpi >= 72);

  const liveRes = renderFoilSnapshotToCanvas(canvas, card, 'gold', {
    targetWidth: 300,
    targetHeight: 420,
    isExport: false,
  });
  assert.equal(liveRes.width, 300);
  assert.equal(liveRes.height, 420);
});

test('v1.3.2 M5: toLowInkCardState omits implicit white bg on unstyled footer and subtitle', () => {
  const card = createBlankCard('pixel', 'poker');
  const lowInk = toLowInkCardState(card);
  assert.equal(lowInk.style.elementStyles?.footer?.bgColor, undefined);
  assert.equal(lowInk.style.elementStyles?.footer?.bgOpacity, undefined);
  assert.equal(lowInk.style.elementStyles?.subtitle?.bgColor, undefined);

  card.style.elementStyles = {
    footer: { bgColor: '#FF2E93', bgOpacity: 80 },
  };
  const lowInkExplicit = toLowInkCardState(card);
  assert.equal(lowInkExplicit.style.elementStyles?.footer?.bgColor, '#FFFFFF');
  assert.equal(lowInkExplicit.style.elementStyles?.footer?.bgOpacity, 100);
});

test('v1.3.3 H2/L3: resolve*Rgba scales monotonically with presetAlpha & renderFoilSnapshotToCanvas skips foil under lowInk', () => {
  const card = createBlankCard('tcg', 'poker');
  const parseAlpha = (rgba: string) => Number(rgba.match(/([\d.]+)\)$/)?.[1] ?? NaN);

  const bg100 = parseAlpha(resolveBgRgba(card, 'background', '#FF0000', 100, 0.35));
  const bg95 = parseAlpha(resolveBgRgba(card, 'background', '#FF0000', 95, 0.35));
  const bg50 = parseAlpha(resolveBgRgba(card, 'background', '#FF0000', 50, 0.35));
  const bg0 = parseAlpha(resolveBgRgba(card, 'background', '#FF0000', 0, 0.35));
  assert.ok(bg100 > bg95 && bg95 > bg50 && bg50 > bg0 && bg0 === 0);

  const txt95 = parseAlpha(resolveTextRgba(card, 'body', '#000000', 95, 0.45));
  const brd95 = parseAlpha(resolveBorderRgba(card, 'frame', '#000000', 95, 0.28));
  assert.ok(txt95 < 0.45 && brd95 < 0.28);

  // L3: lowInk snapshot must skip foil composite passes (compositeOps must not include screen/overlay)
  const rec = { compositeOps: [] as string[] };
  const { canvas } = createMockCanvas2d(rec);
  renderFoilSnapshotToCanvas(canvas, card, 'holo', {
    targetWidth: 240,
    targetHeight: 336,
    lowInk: true,
  });
  assert.equal(rec.compositeOps.includes('screen'), false);
  assert.equal(rec.compositeOps.includes('overlay'), false);
});

test('v1.3.4 Batch 2 cardRenderer: preserves adaptive ink under textOpacity overrides, scales zine/scifi opacity, clips art borders to safeRect, and guards tiny foil gradients', () => {
  // H5: tcg dark footer with textOpacity override must still pick white contrast ink rather than corrupted black
  const darkTcg = createBlankCard('tcg', 'poker');
  darkTcg.style.backgroundColor = '#111827';
  darkTcg.style.textColor = '#111111';
  darkTcg.style.elementStyles = {
    footer: { textOpacity: 80 },
    statLeft: { textOpacity: 75 },
  };
  darkTcg.content.footerText = 'DARK FOOTER';
  darkTcg.content.statLeftLabel = 'ATK';
  darkTcg.content.statLeftValue = '10';

  const fillsByText: Array<{ text: string; fillStyle: string }> = [];
  const rectClips: Array<{ x: number; y: number; w: number; h: number }> = [];
  const radialRadii: Array<{ r0: number; r1: number }> = [];
  const state: Record<string, unknown> = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    font: '12px sans-serif',
  };
  const noop = () => {};
  const ctx = new Proxy(
    {
      fillText: (text: string) => {
        fillsByText.push({ text, fillStyle: String(state.fillStyle) });
      },
      rect: (x: number, y: number, w: number, h: number) => {
        rectClips.push({ x, y, w, h });
      },
      createLinearGradient: () => ({ addColorStop: noop }),
      createRadialGradient: (_x0: number, _y0: number, r0: number, _x1: number, _y1: number, r1: number) => {
        radialRadii.push({ r0, r1 });
        return { addColorStop: noop };
      },
      measureText: (txt: string) => ({ width: txt.length * 7 }),
      save: noop,
      restore: noop,
    },
    {
      get(obj, prop) {
        if (prop in obj) return obj[prop as keyof typeof obj];
        if (prop in state) return state[prop as string];
        return noop;
      },
      set(_obj, prop, value) {
        state[prop as string] = value;
        return true;
      },
    }
  ) as unknown as CanvasRenderingContext2D;
  const mockCanvas = {
    width: 0,
    height: 0,
    getContext: (kind: string) => (kind === '2d' ? ctx : null),
  } as unknown as HTMLCanvasElement;

  renderCardToCanvas(mockCanvas, darkTcg, {
    includeBleed: false,
    clipToSafeArea: true,
    isExport: false,
  });
  const footerDraw = fillsByText.find((f) => f.text === 'DARK FOOTER');
  assert.ok(
    footerDraw && /^rgba\(255,\s*255,\s*255,\s*0\.\d+\)$/.test(footerDraw.fillStyle),
    `expected white footer ink, got ${footerDraw?.fillStyle}`
  );

  // M13: clipToSafeArea emits safeRect clip inside drawFrameLayer when frame is rendered
  assert.ok(rectClips.length > 0);

  // M16: zine cost drop shadow reflects frameOpacity (e.g. 50%) rather than solid opaque frameColor
  fillsByText.length = 0;
  const zine = createBlankCard('zine', 'poker');
  zine.content.cost = '3';
  zine.style.frameOpacity = 50;
  zine.style.elementStyles = { subtitle: { textOpacity: 60 } };
  zine.content.subtitle = 'SUB';
  const zineFillRects: Array<{ fillStyle: string; w: number; h: number }> = [];
  const zCtx = new Proxy(
    {
      fillRect: (_x: number, _y: number, w: number, h: number) => {
        zineFillRects.push({ fillStyle: String(state.fillStyle), w, h });
      },
      fillText: (text: string) => {
        fillsByText.push({ text, fillStyle: String(state.fillStyle) });
      },
      createLinearGradient: () => ({ addColorStop: noop }),
      createRadialGradient: () => ({ addColorStop: noop }),
      measureText: (txt: string) => ({ width: txt.length * 7 }),
      save: noop,
      restore: noop,
    },
    {
      get(obj, prop) {
        if (prop in obj) return obj[prop as keyof typeof obj];
        if (prop in state) return state[prop as string];
        return noop;
      },
      set(_obj, prop, value) {
        state[prop as string] = value;
        return true;
      },
    }
  ) as unknown as CanvasRenderingContext2D;
  renderCardToCanvas(
    { width: 0, height: 0, getContext: () => zCtx } as unknown as HTMLCanvasElement,
    zine,
    { includeBleed: false, clipToSafeArea: true, isExport: false }
  );
  assert.ok(zineFillRects.some((r) => r.fillStyle.endsWith(',0.5)') || r.fillStyle.endsWith(', 0.5)')));

  // L8: zero/tiny foil layer dimensions safely short-circuit and clamp inner radial radii < outer radii
  assert.equal(paintFoilLayerShapes(ctx, createFoilLayer('scanline'), 0, 100, { rx: 0, ry: 0, lx: 50, ly: 50 }), 'source-over');
  paintFoilLayerShapes(ctx, createFoilLayer('scanline'), 8, 8, { rx: 0, ry: 0, lx: 50, ly: 50 });
  paintFoilLayerShapes(ctx, createFoilLayer('sparkle'), 8, 8, { rx: 0, ry: 0, lx: 50, ly: 50 });
  assert.ok(radialRadii.every((r) => r.r0 < r.r1));
});
