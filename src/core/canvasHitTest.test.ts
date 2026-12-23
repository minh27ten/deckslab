import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clientToLogicalCoords,
  hitTestCanvasAll,
  pointInRect,
  pointInRotatedRect,
} from './canvasHitTest';
import { computeLayout, computeSafeAreaRect } from './cardLayout';
import { groupOverlaysByBaseLayer, resolveCardFormatSpec } from './presets';
import { createBlankCard } from './sampleCards';

test('pointInRect and pointInRotatedRect handle unrotated and rotated hit boxes', () => {
  const r = { x: 10, y: 20, w: 100, h: 40 };
  assert.equal(pointInRect(10, 20, r), true);
  assert.equal(pointInRect(111, 20, r), false);
  // Center is (60, 40): rotating 90deg turns 100x40 into 40x100 around (60, 40)
  // So (60, 5) is outside unrotated (y=5 < 20), but inside 90deg rotated box (y in [-10, 90])
  assert.equal(pointInRotatedRect(60, 5, r, 0), false);
  assert.equal(pointInRotatedRect(60, 5, r, 90), true);
});

test('clientToLogicalCoords scales client coordinates cleanly and guards zero-sized rects', () => {
  assert.equal(
    clientToLogicalCoords(10, 10, { left: 0, top: 0, width: 0, height: 100 }, 750, 1050),
    null
  );
  const pt = clientToLogicalCoords(
    150,
    220,
    { left: 100, top: 20, width: 375, height: 525 },
    750,
    1050
  );
  assert.deepEqual(pt, { lx: 100, ly: 400 });
});

test('hitTestCanvasAll prioritizes overlays and artBox rim vs artwork interior cleanly', () => {
  const card = createBlankCard('tcg', 'poker');
  card.overlays = [
    {
      id: 'ov-1',
      name: 'Crest',
      dataUrl: 'data:image/png;base64,AAAA',
      visible: true,
      clipToArtBox: false,
      baseLayer: card.layers.length,
      localZIndex: 1,
      x: 0,
      y: 0,
      scale: 100,
      rotation: 0,
      opacity: 100,
      flipX: false,
      flipY: false,
      blendMode: 'source-over',
    },
  ];
  const layout = computeLayout(card, false);
  const centerX = layout.artRect.x + layout.artRect.w * 0.5;
  const centerY = layout.artRect.y + layout.artRect.h * 0.5;

  const hitsCenter = hitTestCanvasAll({
    lx: centerX,
    ly: centerY,
    card,
    layout,
    overlaysByBaseLayer: groupOverlaysByBaseLayer(card.overlays, card.layers.length),
    overlayRects: { 'ov-1': { x: centerX - 20, y: centerY - 20, w: 40, h: 40 } },
    artworkLayerVisible: true,
    costLayerVisible: true,
    statsLayerVisible: true,
    rarityVisible: true,
    titleLayerVisible: true,
    bodyLayerVisible: true,
    artMoveMode: false,
  });
  assert.deepEqual(hitsCenter.slice(0, 3), [
    { kind: 'overlay', id: 'ov-1' },
    { kind: 'artwork' },
    { kind: 'element', id: 'artBox' },
  ]);

  // Clicking on the art rim prioritizes artBox before artwork pan
  const hitsRim = hitTestCanvasAll({
    lx: layout.artRect.x + 2,
    ly: layout.artRect.y + 2,
    card,
    layout,
    overlaysByBaseLayer: new Map(),
    overlayRects: {},
    artworkLayerVisible: true,
    costLayerVisible: true,
    statsLayerVisible: true,
    rarityVisible: true,
    titleLayerVisible: true,
    bodyLayerVisible: true,
    artMoveMode: false,
  });
  assert.deepEqual(hitsRim.slice(0, 2), [
    { kind: 'element', id: 'artBox' },
    { kind: 'artwork' },
  ]);
});

test('v1.3.2 M3: hitTestCanvasAll respects safeRect clipping while keeping frame-hosted rarity clickable', () => {
  const card = createBlankCard('tcg', 'poker');
  card.content.rarity = 'Rare';
  card.overlays = [
    {
      id: 'ov-margin',
      name: 'Margin',
      dataUrl: 'data:image/png;base64,AAAA',
      visible: true,
      clipToArtBox: false,
      baseLayer: card.layers.length,
      localZIndex: 1,
      x: 0,
      y: 0,
      scale: 100,
      rotation: 0,
      opacity: 100,
      flipX: false,
      flipY: false,
      blendMode: 'source-over',
    },
  ];
  const layout = computeLayout(card, false);
  const spec = resolveCardFormatSpec(card.format);
  const safeRect = computeSafeAreaRect(layout, spec);
  const rar = layout.elementRects.rarity;
  const marginX = 4;
  const marginY = rar.y + rar.h * 0.5;

  // Point inside card trim margin (outside safeRect) skips clipped overlay and clipped elements
  const marginHits = hitTestCanvasAll({
    lx: marginX,
    ly: marginY,
    card,
    layout,
    overlaysByBaseLayer: groupOverlaysByBaseLayer(card.overlays, card.layers.length),
    overlayRects: { 'ov-margin': { x: 0, y: 0, w: layout.tw, h: layout.th } },
    artworkLayerVisible: true,
    costLayerVisible: true,
    statsLayerVisible: true,
    rarityVisible: true,
    titleLayerVisible: true,
    bodyLayerVisible: true,
    artMoveMode: false,
    safeRect,
  });
  assert.equal(marginHits.some((h) => h.kind === 'overlay'), false);

  // Frame-hosted rarity badge overlapping outside safeRect remains clickable
  const rarHits = hitTestCanvasAll({
    lx: rar.x + rar.w * 0.5,
    ly: rar.y + rar.h * 0.5,
    card,
    layout,
    overlaysByBaseLayer: groupOverlaysByBaseLayer(card.overlays, card.layers.length),
    overlayRects: { 'ov-margin': { x: 0, y: 0, w: layout.tw, h: layout.th } },
    artworkLayerVisible: true,
    costLayerVisible: true,
    statsLayerVisible: true,
    rarityVisible: true,
    titleLayerVisible: true,
    bodyLayerVisible: true,
    artMoveMode: false,
    safeRect: { x: safeRect.x + 200, y: safeRect.y, w: 10, h: safeRect.h },
  });
  assert.deepEqual(rarHits, [{ kind: 'element', id: 'rarity' }]);
});

test('v1.3.3 M5: hitTestCanvasAll rejects 0x0 rects, hits stats top-down, orders pixel/scifi title above rarity, and covers lower titleRect', () => {
  assert.equal(pointInRect(10, 10, { x: 10, y: 10, w: 0, h: 0 }), false);

  // stats: footer overlaps statRight overlaps statLeft -> footer first, then statRight, then statLeft
  const tcg = createBlankCard('tcg', 'poker');
  tcg.content.statLeftLabel = 'ATK';
  tcg.content.statLeftValue = '3';
  tcg.content.statRightLabel = 'DEF';
  tcg.content.statRightValue = '4';
  tcg.content.footerText = 'SET';
  const baseLayout = computeLayout(tcg, false);
  const sharedRect = { x: 100, y: 800, w: 150, h: 60 };
  const statsLayout = {
    ...baseLayout,
    elementRects: {
      ...baseLayout.elementRects,
      statLeft: sharedRect,
      statRight: sharedRect,
      footer: sharedRect,
    },
  };
  const statHits = hitTestCanvasAll({
    lx: 150,
    ly: 830,
    card: tcg,
    layout: statsLayout,
    overlaysByBaseLayer: new Map(),
    overlayRects: {},
    artworkLayerVisible: true,
    costLayerVisible: true,
    statsLayerVisible: true,
    rarityVisible: true,
    titleLayerVisible: true,
    bodyLayerVisible: true,
    artMoveMode: false,
  });
  assert.deepEqual(
    statHits.filter((h) => h.kind === 'element').map((h) => h.id).slice(0, 3),
    ['footer', 'statRight', 'statLeft']
  );

  // pixel/scifi: title & subtitle render above rarity; lower titleRect remains clickable when subtitle offset away
  const scifi = createBlankCard('scifi', 'poker');
  scifi.content.title = 'Nova';
  scifi.content.subtitle = 'Unit';
  scifi.content.rarity = 'Rare';
  scifi.layout.offsets = { subtitle: { x: 0, y: 180 } };
  const scifiLayout = computeLayout(scifi, false);
  const lowerTitleY = scifiLayout.titleRect.y + scifiLayout.titleRect.h * 0.8;
  const titleHits = hitTestCanvasAll({
    lx: scifiLayout.titleRect.x + scifiLayout.titleRect.w * 0.5,
    ly: lowerTitleY,
    card: scifi,
    layout: scifiLayout,
    overlaysByBaseLayer: new Map(),
    overlayRects: {},
    artworkLayerVisible: true,
    costLayerVisible: true,
    statsLayerVisible: true,
    rarityVisible: true,
    titleLayerVisible: true,
    bodyLayerVisible: true,
    artMoveMode: false,
  });
  assert.equal(titleHits[0]?.kind, 'element');
  if (titleHits[0]?.kind === 'element') {
    assert.equal(titleHits[0].id, 'title');
  }

  const rarCenter = {
    x: scifiLayout.elementRects.rarity.x + scifiLayout.elementRects.rarity.w * 0.5,
    y: scifiLayout.elementRects.rarity.y + scifiLayout.elementRects.rarity.h * 0.5,
  };
  const rarVsTitleHits = hitTestCanvasAll({
    lx: rarCenter.x,
    ly: rarCenter.y,
    card: scifi,
    layout: scifiLayout,
    overlaysByBaseLayer: new Map(),
    overlayRects: {},
    artworkLayerVisible: true,
    costLayerVisible: true,
    statsLayerVisible: true,
    rarityVisible: true,
    titleLayerVisible: true,
    bodyLayerVisible: true,
    artMoveMode: false,
  });
  const titleIdx = rarVsTitleHits.findIndex((h) => h.kind === 'element' && h.id === 'title');
  const rarIdx = rarVsTitleHits.findIndex((h) => h.kind === 'element' && h.id === 'rarity');
  assert.ok(titleIdx !== -1 && rarIdx !== -1 && rarIdx < titleIdx);

  // H7/L5: when elementRects.title explicitly overlaps rarity, title stays above rarity; zero-size rotated rects never hit
  const overlapScifi = createBlankCard('scifi', 'poker');
  overlapScifi.content.title = 'Nova';
  overlapScifi.content.rarity = 'Rare';
  overlapScifi.layout.offsets = { rarity: { x: -280, y: 0 } };
  overlapScifi.layout.sizeDeltas = { rarity: { dw: 180, dh: 0 } };
  const overlapLayout = computeLayout(overlapScifi, false);
  const overlapHits = hitTestCanvasAll({
    lx: overlapLayout.elementRects.rarity.x + 2,
    ly: overlapLayout.elementRects.rarity.y + 4,
    card: overlapScifi,
    layout: overlapLayout,
    overlaysByBaseLayer: new Map(),
    overlayRects: {},
    artworkLayerVisible: true,
    costLayerVisible: true,
    statsLayerVisible: true,
    rarityVisible: true,
    titleLayerVisible: true,
    bodyLayerVisible: true,
    artMoveMode: false,
  });
  const overlapTitleIdx = overlapHits.findIndex((h) => h.kind === 'element' && h.id === 'title');
  const overlapRarIdx = overlapHits.findIndex((h) => h.kind === 'element' && h.id === 'rarity');
  assert.ok(overlapTitleIdx !== -1 && overlapRarIdx !== -1 && overlapTitleIdx < overlapRarIdx);
  assert.equal(pointInRotatedRect(10, 10, { x: 10, y: 10, w: 0, h: 20 }, 30), false);
  assert.equal(pointInRotatedRect(10, 10, { x: 10, y: 10, w: 20, h: -4 }, 30), false);
});
