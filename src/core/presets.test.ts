import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCssColorRgb, scaleColorAlpha } from './colorUtils';
import {
  appendOverlaysAtTopLayer,
  applyCustomPresetToCard,
  applyPresetToCard,
  canMoveOverlay,
  CARD_FORMATS,
  CARD_PRESETS,
  cloneOverlayForPaste,
  COLOR_STYLE_TARGET_IDS,
  CORE_DEFAULT_FONT_FAMILIES,
  createCustomPresetFromCard,
  createCustomRarityDef,
  createDefaultLayers,
  CURRENT_SCHEMA_VERSION,
  FONT_PAIRINGS,
  getExportPixelDimensions,
  getLayerIdForElement,
  getOverlaysForBaseLayer,
  getOverlayStackPosition,
  getWcagContrastRatio,
  groupOverlaysByBaseLayer,
  hasAnyLayoutAdjustment,
  hasAnyLayoutOffset,
  hexLuminance,
  isReservedRarityName,
  isSafeImageDataUrl,
  MAX_JSON_FILE_BYTES,
  moveLayer,
  moveLayerVisual,
  moveOverlayZOrder,
  normalizeHexColor,
  normalizeOverlayZOrder,
  pickWcagContrastInk,
  POD_BLEED_PRESETS,
  prepareCardForExportJson,
  PRESET_ORDER,
  RESIZABLE_ELEMENT_IDS,
  resetElementPositionsOnly,
  resetLayersToDefault,
  resetLayoutOverrides,
  resetStyleToPreset,
  resolveCardFormatSpec,
  resolveRarityVisual,
  rgbaFromHexAndOpacity,
  sanitizeBleedPreset,
  sanitizeCustomIcons,
  sanitizeElementStyles,
  sanitizeOverlays,
  sanitizeSingleLine,
  sanitizeTextEffect,
  setCostBadgeVisible,
  slugifyFilename,
  syncOverlayBaseLayersToOrder,
  toggleLayerVisibility,
  validateCardJson,
  validateCustomPresetJson,
} from './presets';
import { isInlineIconKey, sanitizeCustomIconKey } from './iconLibrary';
import { cloneCardState, createBlankCard, SAMPLE_CARDS } from './sampleCards';
import type { ImageOverlayLayer } from './types';

test('card formats define exact 300 DPI trim and 2.5mm bleed pixel dimensions', () => {
  assert.deepEqual(getExportPixelDimensions('poker', false), { width: 750, height: 1050 });
  assert.deepEqual(getExportPixelDimensions('poker', true), { width: 809, height: 1109 });
  assert.deepEqual(getExportPixelDimensions('tarot', false), { width: 827, height: 1417 });
  assert.deepEqual(getExportPixelDimensions('tarot', true), { width: 886, height: 1476 });
  assert.deepEqual(getExportPixelDimensions('mini', false), { width: 484, height: 744 });
  assert.deepEqual(getExportPixelDimensions('mini', true), { width: 543, height: 803 });
  assert.deepEqual(getExportPixelDimensions('square', false), { width: 827, height: 827 });
  assert.deepEqual(getExportPixelDimensions('square', true), { width: 886, height: 886 });
  assert.equal(Object.keys(CARD_FORMATS).length, 4);
});

test('applyPresetToCard and resetStyleToPreset preserve structure cleanly', () => {
  const original = cloneCardState(SAMPLE_CARDS[0].card);
  original.content.title = 'CUSTOM SPELL';
  original.artwork.zoom = 145;
  original.style.borderWidth = 14;
  original.style.bodyAlign = 'center';
  original.style.showCostBadge = false;

  const samePreset = applyPresetToCard(original, 'tcg');
  assert.equal(samePreset.style.borderWidth, 14);

  const reset = resetStyleToPreset(original);
  assert.equal(reset.style.borderWidth, 8);
  assert.equal(reset.style.bodyAlign, 'left');
  assert.equal(reset.style.showCostBadge, false);

  const switched = applyPresetToCard(original, 'zine');
  assert.equal(switched.preset, 'zine');
  assert.equal(switched.content.title, 'CUSTOM SPELL');
  assert.equal(switched.artwork.zoom, 145);
  assert.equal(switched.style.backgroundColor, '#FFE600');
  assert.equal(switched.style.bodyAlign, 'center');
});

test('layer visibility, visual z-order, and synced Cost Badge toggle work cleanly', () => {
  const layers = createDefaultLayers();
  const hidden = toggleLayerVisibility(layers, 'cost');
  assert.equal(hidden.find((l) => l.id === 'cost')?.visible, false);

  const movedUp = moveLayer(layers, 'body', 'up');
  assert.equal(movedUp[4].id, 'body');
  assert.equal(movedUp[5].id, 'cost');

  const broughtForward = moveLayerVisual(layers, 'background', 'forward');
  assert.equal(broughtForward[0].id, 'artwork');
  assert.equal(broughtForward[1].id, 'background');

  const clampedTop = moveLayerVisual(layers, 'stats', 'forward');
  assert.equal(clampedTop[clampedTop.length - 1].id, 'stats');

  const sample = cloneCardState(SAMPLE_CARDS[0].card);
  const costHidden = setCostBadgeVisible(sample, false);
  assert.equal(costHidden.style.showCostBadge, false);
  assert.equal(costHidden.layers.find((l) => l.id === 'cost')?.visible, false);

  costHidden.layers = moveLayerVisual(costHidden.layers, 'background', 'forward');
  const reset = resetLayersToDefault(costHidden);
  assert.equal(reset.style.showCostBadge, true);
  assert.equal(reset.layers[0].id, 'background');
  assert.equal(reset.layers.every((l) => l.visible), true);
});

test('slugifyFilename normalizes Vietnamese diacritics and disambiguates non-Latin titles', () => {
  assert.equal(slugifyFilename('VOID BREACH // 09'), 'void-breach-09');
  assert.equal(slugifyFilename('Hỏa Cầu Đỏ'), 'hoa-cau-do');
  assert.equal(slugifyFilename('   '), 'deckslab-card');
  assert.equal(slugifyFilename('---'), 'deckslab-card');

  const cjk1 = slugifyFilename('火球術');
  const cjk2 = slugifyFilename('水球術');
  assert.match(cjk1, /^deckslab-card-[0-9a-z]{6}$/);
  assert.notEqual(cjk1, cjk2);
});

test('prepareCardForExportJson strips dead custom artwork after reverting to procedural', () => {
  const card = cloneCardState(SAMPLE_CARDS[0].card);
  card.artwork.mode = 'procedural';
  card.artwork.customDataUrl = 'data:image/png;base64,AAAA';
  card.artwork.customFileName = 'unused.png';

  const cleaned = prepareCardForExportJson(card);
  assert.equal(cleaned.artwork.customDataUrl, null);
  assert.equal(cleaned.artwork.customFileName, null);
});

test('validateCardJson normalizes 3-digit hex, accepts 12MB base64, and sanitizes hostile values', () => {
  assert.equal(normalizeHexColor('#f2a', '#000000'), '#FF22AA');
  const maxImageDataUrl = `data:image/png;base64,${'A'.repeat(16_800_000)}`;
  assert.equal(isSafeImageDataUrl(maxImageDataUrl), true);
  assert.equal(isSafeImageDataUrl('data:image/avif;base64,AAAA'), true);

  const sample = cloneCardState(SAMPLE_CARDS[2].card);
  const hostile = {
    ...sample,
    content: {
      ...sample.content,
      cost: '999999999999',
    },
    artwork: {
      ...sample.artwork,
      mode: 'custom',
      customDataUrl: 'javascript:alert(1)',
      zoom: Number.NaN,
      panX: Number.POSITIVE_INFINITY,
      panY: -999,
    },
    style: {
      ...sample.style,
      backgroundColor: '#abc',
      frameColor: 'not-a-color',
      statLeftColor: '#123',
      borderWidth: Number.NaN,
      bodyAlign: 'center',
      showCostBadge: false,
    },
  };

  const validated = validateCardJson(hostile);
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(validated.card.content.cost, '9999');
    assert.equal(validated.card.artwork.mode, 'procedural');
    assert.equal(validated.card.artwork.customDataUrl, null);
    assert.equal(validated.card.artwork.zoom, 100);
    assert.equal(validated.card.artwork.panX, 0);
    assert.equal(validated.card.artwork.panY, -200);
    assert.equal(validated.card.style.backgroundColor, '#AABBCC');
    assert.equal(validated.card.style.frameColor, '#1E293B');
    assert.equal(validated.card.style.statLeftColor, '#112233');
    assert.equal(validated.card.style.statRightColor, '#FF2E93');
    assert.equal(validated.card.style.borderWidth, 7);
    assert.equal(validated.card.style.bodyAlign, 'center');
    assert.equal(validated.card.style.showCostBadge, false);
    assert.equal(validated.card.layers.find((l) => l.id === 'cost')?.visible, false);
  }

  const bad = validateCardJson({ format: 'invalid', preset: 'tcg' });
  assert.equal(bad.ok, false);

  const svgJsonCard = {
    ...sample,
    artwork: {
      ...sample.artwork,
      mode: 'custom',
      backdrop: 'transparent',
      customDataUrl:
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent('<svg viewBox="0 0 200 100"><rect/></svg>'),
    },
  };
  const svgValidated = validateCardJson(svgJsonCard);
  assert.equal(svgValidated.ok, true);
  if (svgValidated.ok) {
    assert.equal(svgValidated.card.artwork.backdrop, 'transparent');
    const decoded = decodeURIComponent(svgValidated.card.artwork.customDataUrl!.split(',')[1]);
    assert.match(decoded, /\bwidth="1200"/);
    assert.match(decoded, /\bheight="600"/);
  }
});

test('validateCardJson rejects arrays, sanitizes control chars, and preserves v0.4 backward compatibility', () => {
  const arrResult = validateCardJson([]);
  assert.equal(arrResult.ok, false);
  if (!arrResult.ok) {
    assert.equal(arrResult.error, 'JSON root must be an object.');
  }

  const v4Card = {
    schemaVersion: 3,
    format: 'poker',
    preset: 'tcg',
    content: {
      title: 'Fire\nBolt\tX\u0007',
      subtitle: 'Spell\nInstant',
      cost: '2\n',
      rarity: 'Rare',
      description: 'Line 1\nLine 2',
      statLeftLabel: 'ATK',
      statLeftValue: '4',
      statRightLabel: 'DEF',
      statRightValue: '1',
      footerText: 'CORE // 01\n',
    },
    style: {
      backgroundColor: '#1E1828',
      accentColor: '#E8A317',
      frameColor: '#3B2D4E',
      textColor: '#1B1410',
      fontPairing: 'classic-rpg',
      borderWidth: 8,
      bodyAlign: 'left',
      showCostBadge: true,
      showStatsFooter: true,
    },
  };

  const hydrated = validateCardJson(v4Card);
  assert.equal(hydrated.ok, true);
  if (hydrated.ok) {
    assert.equal(hydrated.card.schemaVersion, CURRENT_SCHEMA_VERSION);
    assert.equal(hydrated.card.content.title, 'Fire Bolt X');
    assert.equal(hydrated.card.content.description, 'Line 1\nLine 2');
    assert.equal(hydrated.card.style.panelColor, '#F5EBD4');
    assert.equal(hydrated.card.style.statLeftColor, '#991B1B');
    assert.equal(hydrated.card.style.statRightColor, '#1E3A8A');
    assert.equal(hydrated.card.style.artHeightPct, 40);
    assert.equal(hydrated.card.style.bodyFontScale, 100);
    assert.equal(hydrated.card.style.showRarityBadge, true);
    assert.equal(hydrated.card.style.foilMode, 'holo');
    assert.equal(hydrated.card.artwork.flipX, false);
    assert.equal(hydrated.card.artwork.flipY, false);
    assert.equal(hydrated.card.artwork.rotation, 0);
  }

  const blank = createBlankCard('zine', 'square');
  assert.equal(blank.preset, 'zine');
  assert.equal(blank.format, 'square');
  assert.equal(blank.content.title, 'UNTITLED CARD');
  assert.equal(blank.content.description, '');
  assert.equal(SAMPLE_CARDS.length, 6);
  assert.ok(SAMPLE_CARDS.some((s) => s.id === 'velvet-oath' && s.card.preset === 'noir'));
  assert.ok(SAMPLE_CARDS.some((s) => s.id === 'amber-guild' && s.card.preset === 'minimal'));
  for (const sample of SAMPLE_CARDS) {
    assert.equal(validateCardJson(sample.card).ok, true);
  }
});

test('v0.7 validation rejects array content, flags newer schemas, syncs preset defaults, and uses 700 headingWeight for DM Sans', () => {
  assert.equal(FONT_PAIRINGS['bold-display'].headingWeight, '700');
  assert.equal(FONT_PAIRINGS['classic-rpg'].headingWeight, '700');

  const arrayContent = validateCardJson({ format: 'poker', preset: 'tcg', content: [] });
  assert.equal(arrayContent.ok, false);

  const futureCard = validateCardJson({
    schemaVersion: CURRENT_SCHEMA_VERSION + 2,
    format: 'poker',
    preset: 'tcg',
    content: { title: 'Future Card' },
    artwork: { flipX: true, flipY: false, rotation: 90 },
  });
  assert.equal(futureCard.ok, true);
  if (futureCard.ok) {
    assert.equal(futureCard.newerSchemaVersion, CURRENT_SCHEMA_VERSION + 2);
    assert.equal(futureCard.card.artwork.flipX, true);
    assert.equal(futureCard.card.artwork.flipY, false);
    assert.equal(futureCard.card.artwork.rotation, 90);
  }

  const tcgSample = cloneCardState(SAMPLE_CARDS[0].card);
  const toZine = applyPresetToCard(tcgSample, 'zine');
  assert.equal(toZine.artwork.backdrop, 'light');
  assert.equal(toZine.style.foilMode, 'prismatic');

  const customFoil = cloneCardState(SAMPLE_CARDS[0].card);
  customFoil.style.foilMode = 'gold';
  customFoil.artwork.backdrop = 'transparent';
  const preserved = applyPresetToCard(customFoil, 'pixel');
  assert.equal(preserved.style.foilMode, 'gold');
  assert.equal(preserved.artwork.backdrop, 'transparent');
});

test('v0.8 supports None/custom rarities, layout overrides, customFrame, multi-overlays, and stacked foilLayers', () => {
  assert.equal(resolveRarityVisual('None', []), null);
  assert.equal(resolveRarityVisual('', []), null);

  const customDef = createCustomRarityDef('Mythic', '#ff2e93', []);
  assert.equal(customDef.label, 'Mythic');
  assert.equal(customDef.badge, '#FF2E93');
  const resolvedCustom = resolveRarityVisual(customDef.id, [customDef]);
  assert.ok(resolvedCustom);
  assert.equal(resolvedCustom.label, 'Mythic');
  assert.equal(resolvedCustom.badge, '#FF2E93');

  const card = cloneCardState(SAMPLE_CARDS[0].card);
  card.content.rarity = 'None';
  card.customRarities = [customDef];
  card.layout.offsets.title = { x: 18, y: -12 };
  card.layout.titleAlign = 'center';
  card.layout.footerAlign = 'right';
  card.style.bodyAlign = 'right';
  assert.equal(hasAnyLayoutOffset(card.layout), true);

  card.customFrame = {
    enabled: true,
    dataUrl: 'data:image/png;base64,AAAA',
    fileName: 'frame.png',
    fit: 'cover',
    opacity: 85,
    hidePresetFrame: true,
    scaleToBleed: false,
  };
  card.overlays = [
    {
      id: 'ov-1',
      name: 'badge.png',
      dataUrl: 'data:image/png;base64,BBBB',
      visible: true,
      clipToArtBox: false,
      baseLayer: 7,
      localZIndex: 0,
      x: 20,
      y: -15,
      scale: 120,
      rotation: 45,
      opacity: 90,
      flipX: true,
      flipY: false,
      blendMode: 'screen',
    },
  ];
  card.style.foilLayers = [
    {
      id: 'foil-holo',
      type: 'holo',
      enabled: true,
      colorPrimary: '#FF0080',
      colorSecondary: '#00FFC3',
      opacity: 72,
    },
    {
      id: 'foil-sparkle',
      type: 'sparkle',
      enabled: true,
      colorPrimary: '#FFFFFF',
      colorSecondary: '#FFE600',
      opacity: 90,
    },
  ];

  const validated = validateCardJson(card);
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(validated.card.content.rarity, 'None');
    assert.equal(validated.card.customRarities.length, 1);
    assert.deepEqual(validated.card.layout.offsets.title, { x: 18, y: -12 });
    assert.equal(validated.card.layout.titleAlign, 'center');
    assert.equal(validated.card.layout.footerAlign, 'right');
    assert.equal(validated.card.style.bodyAlign, 'right');
    assert.equal(validated.card.customFrame.enabled, true);
    assert.equal(validated.card.customFrame.fit, 'cover');
    assert.equal(validated.card.overlays.length, 1);
    assert.equal(validated.card.overlays[0].blendMode, 'screen');
    assert.equal(validated.card.style.foilLayers.length, 2);
  }

  const resetPos = resetLayoutOverrides(card);
  assert.equal(hasAnyLayoutOffset(resetPos.layout), false);
  assert.equal(resetPos.layout.titleAlign, 'left');
});

test('v0.9 supports 6 presets, custom card sizes, custom preset save/import, custom icons, sizeDeltas, and position-only reset', () => {
  assert.equal(PRESET_ORDER.length, 6);
  assert.ok(PRESET_ORDER.includes('noir'));
  assert.ok(PRESET_ORDER.includes('minimal'));
  assert.equal(CURRENT_SCHEMA_VERSION, 9);

  // Flexible custom dimensions with 25..220mm clamping
  const landscapeSpec = resolveCardFormatSpec('custom', {
    widthMm: 100,
    heightMm: 70,
    lockAspect: false,
  });
  assert.equal(landscapeSpec.trimWidthPx, Math.round((100 * 300) / 25.4));
  assert.equal(landscapeSpec.trimHeightPx, Math.round((70 * 300) / 25.4));

  const clampedSpec = resolveCardFormatSpec('custom', {
    widthMm: 5,
    heightMm: 999,
    lockAspect: false,
  });
  assert.equal(clampedSpec.dimensionsMm, '25 × 220 mm');

  // Personal Custom Preset create -> validate JSON -> apply
  const baseCard = cloneCardState(SAMPLE_CARDS[0].card);
  baseCard.preset = 'noir';
  baseCard.style.accentColor = '#00E5FF';
  baseCard.format = 'custom';
  baseCard.customSize = { widthMm: 80, heightMm: 110, lockAspect: true };
  baseCard.customFrame = {
    enabled: true,
    dataUrl: 'data:image/png;base64,AAAA',
    fileName: 'frame.png',
    fit: 'contain',
    opacity: 90,
    hidePresetFrame: false,
    scaleToBleed: false,
    widthPct: 120,
    heightPct: 85,
  };
  baseCard.layout.offsets.title = { x: 20, y: 12 };
  baseCard.layout.sizeDeltas = { artBox: { dw: 24, dh: -18 } };
  baseCard.layout.titleAlign = 'center';
  baseCard.customIcons = [
    { key: 'WIND', label: 'WIND', dataUrl: 'data:image/png;base64,CCCC' },
  ];

  const customPreset = createCustomPresetFromCard('Cyan Noir', 'NOIR', baseCard);
  const revalidatedPresets = validateCustomPresetJson(JSON.parse(JSON.stringify(customPreset)));
  assert.equal(revalidatedPresets.length, 1);
  assert.equal(revalidatedPresets[0].name, 'Cyan Noir');

  const target = cloneCardState(SAMPLE_CARDS[1].card);
  const applied = applyCustomPresetToCard(target, revalidatedPresets[0]);
  assert.equal(applied.preset, 'noir');
  assert.equal(applied.style.accentColor, '#00E5FF');
  assert.equal(applied.format, 'custom');
  assert.equal(applied.customSize.widthMm, 80);
  assert.equal(applied.customFrame.widthPct, 120);

  // Schema validation preserves v0.9 fields + imports card JSON cleanly
  const cardValidated = validateCardJson(baseCard);
  assert.equal(cardValidated.ok, true);
  if (cardValidated.ok) {
    assert.equal(cardValidated.card.format, 'custom');
    assert.equal(cardValidated.card.customSize.heightMm, 110);
    assert.equal(cardValidated.card.customIcons.length, 1);
    assert.equal(cardValidated.card.layout.sizeDeltas.artBox?.dw, 24);
    assert.equal(cardValidated.card.customFrame.widthPct, 120);
  }
  const importedFromCardJson = validateCustomPresetJson(baseCard);
  assert.equal(importedFromCardJson.length, 1);

  // resetElementPositionsOnly preserves alignments while clearing offsets, sizeDeltas, and overlay x/y
  baseCard.overlays = [
    {
      id: 'ov-1',
      name: 'orb.png',
      dataUrl: 'data:image/png;base64,DDDD',
      visible: true,
      clipToArtBox: true,
      baseLayer: 7,
      localZIndex: 0,
      x: 40,
      y: -30,
      scale: 100,
      rotation: 0,
      opacity: 100,
      flipX: false,
      flipY: false,
      blendMode: 'source-over',
    },
  ];
  assert.equal(hasAnyLayoutAdjustment(baseCard.layout), true);
  const posReset = resetElementPositionsOnly(baseCard);
  assert.equal(hasAnyLayoutAdjustment(posReset.layout), false);
  assert.equal(posReset.layout.titleAlign, 'center');
  assert.equal(posReset.overlays[0].x, 0);
  assert.equal(posReset.overlays[0].y, 0);

  // v0.10 regressions: minimal contrast, unsafe SVG rejection, stripDisabledFrame & clean custom preset switching
  const minimalPreset = CARD_PRESETS.minimal;
  assert.equal(minimalPreset.defaultStyle.statLeftColor, '#0369A1');

  const unsafeSvgUrl =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  assert.equal(isSafeImageDataUrl(unsafeSvgUrl), false);

  const disabledFrameCard = cloneCardState(baseCard);
  disabledFrameCard.customFrame.enabled = false;
  const keptFrameExport = prepareCardForExportJson(disabledFrameCard, {
    stripDisabledFrame: false,
  });
  assert.equal(keptFrameExport.customFrame.dataUrl, 'data:image/png;base64,AAAA');
  const strippedFrameExport = prepareCardForExportJson(disabledFrameCard);
  assert.equal(strippedFrameExport.customFrame.dataUrl, null);

  // Applying a custom preset without a customFrame clears stale frame overlay on target while keeping format
  const minimalCustomPreset = createCustomPresetFromCard(
    'Minimal Clean',
    'EURO',
    createBlankCard('minimal', 'poker')
  );
  const clearedFrameApplied = applyCustomPresetToCard(baseCard, minimalCustomPreset);
  assert.equal(clearedFrameApplied.customFrame.enabled, false);
  assert.equal(clearedFrameApplied.format, 'poker');
});

test('floating layer mapping, top 7/7 default, and micro-steps Z-index algorithm work cleanly', () => {
  assert.equal(getLayerIdForElement('artBox', 'tcg'), 'artwork');
  assert.equal(getLayerIdForElement('title', 'tcg'), 'title');
  assert.equal(getLayerIdForElement('cost', 'tcg'), 'cost');
  assert.equal(getLayerIdForElement('body', 'tcg'), 'body');
  assert.equal(getLayerIdForElement('statLeft', 'tcg'), 'stats');
  assert.equal(getLayerIdForElement('footer', 'tcg'), 'stats');
  assert.equal(getLayerIdForElement('rarity', 'tcg'), 'frame');
  assert.equal(getLayerIdForElement('rarity', 'scifi'), 'title');

  const layers = createDefaultLayers(); // [background(1), artwork(2), frame(3), title(4), cost(5), body(6), stats(7)]
  const makeOvRaw = (id: string) => ({
    id,
    name: `${id}.png`,
    dataUrl: 'data:image/png;base64,AAAA',
    visible: true,
    clipToArtBox: false,
    x: 0,
    y: 0,
    scale: 100,
    rotation: 0,
    opacity: 100,
    flipX: false,
    flipY: false,
    blendMode: 'source-over' as const,
  });

  // New overlays default to highest layer (7/7) and increment localZIndex
  let stack = appendOverlaysAtTopLayer([], [makeOvRaw('ov-a'), makeOvRaw('ov-b')], layers.length);
  assert.equal(stack.length, 2);
  assert.equal(stack[0].baseLayer, 7);
  assert.equal(stack[0].localZIndex, 0);
  assert.equal(stack[1].baseLayer, 7);
  assert.equal(stack[1].localZIndex, 1);

  // Add a 3rd overlay in layer 6/7 to verify cross-layer boundary micro-steps
  stack = normalizeOverlayZOrder([...stack, { ...makeOvRaw('ov-c'), baseLayer: 6, localZIndex: 0 }], 7);

  // Top overlay ov-b is at (7/7, #1): cannot move forward further
  assert.equal(canMoveOverlay(stack, layers, 'ov-b', 'forward'), false);
  assert.equal(canMoveOverlay(stack, layers, 'ov-b', 'backward'), true);

  // Step 1 Down: MUST swap localZIndex inside 7/7 first (staying on baseLayer 7!)
  stack = moveOverlayZOrder(stack, layers, 'ov-b', 'backward');
  let posB = getOverlayStackPosition(stack, layers, 'ov-b')!;
  let posA = getOverlayStackPosition(stack, layers, 'ov-a')!;
  assert.equal(posB.baseLayer, 7);
  assert.equal(posB.localZIndex, 0);
  assert.equal(posA.baseLayer, 7);
  assert.equal(posA.localZIndex, 1);

  // Step 2 Down (ov-b is now at bottom of 7/7): MUST jump to TOP of 6/7 (above ov-c)!
  stack = moveOverlayZOrder(stack, layers, 'ov-b', 'backward');
  posB = getOverlayStackPosition(stack, layers, 'ov-b')!;
  assert.equal(posB.baseLayer, 6);
  assert.equal(posB.localZIndex, 1);
  assert.deepEqual(
    getOverlaysForBaseLayer(stack, 6, 7).map((o) => o.id),
    ['ov-c', 'ov-b']
  );

  // Step 3 Down: swaps localZIndex with ov-c inside 6/7
  stack = moveOverlayZOrder(stack, layers, 'ov-b', 'backward');
  assert.deepEqual(
    getOverlaysForBaseLayer(stack, 6, 7).map((o) => o.id),
    ['ov-b', 'ov-c']
  );

  // Exact inverse: 3 Up steps return ov-b to top of 7/7
  for (let i = 0; i < 3; i++) {
    stack = moveOverlayZOrder(stack, layers, 'ov-b', 'forward');
  }
  posB = getOverlayStackPosition(stack, layers, 'ov-b')!;
  assert.equal(posB.baseLayer, 7);
  assert.equal(posB.localZIndex, 1);
  assert.deepEqual(
    getOverlaysForBaseLayer(stack, 7, 7).map((o) => o.id),
    ['ov-a', 'ov-b']
  );

  // Single overlay can traverse cleanly from 7/7 down to 1/7 and back
  let single: ImageOverlayLayer[] = appendOverlaysAtTopLayer([], [makeOvRaw('solo')], 7);
  for (let i = 0; i < 6; i++) {
    assert.equal(canMoveOverlay(single, layers, 'solo', 'backward'), true);
    single = moveOverlayZOrder(single, layers, 'solo', 'backward');
  }
  assert.equal(getOverlayStackPosition(single, layers, 'solo')?.baseLayer, 1);
  assert.equal(canMoveOverlay(single, layers, 'solo', 'backward'), false);

  // validateCardJson migrates legacy imageOverlays + anchorLayer + negative rotation + wide zoom/rotation
  const card = cloneCardState(SAMPLE_CARDS[0].card);
  const legacyCard = {
    ...card,
    artwork: { ...card.artwork, zoom: 280, rotation: 37 },
    imageOverlays: [
      { ...makeOvRaw('ov-legacy-body'), anchorLayer: 'body', rotation: -45, scale: 260 },
      { ...makeOvRaw('ov-legacy-top'), rotation: 360 },
    ],
  };
  delete (legacyCard as { overlays?: unknown }).overlays;

  const validated = validateCardJson(legacyCard);
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(validated.card.artwork.zoom, 280);
    assert.equal(validated.card.artwork.rotation, 37);
    assert.equal(validated.card.overlays.length, 2);
    const bodyOv = validated.card.overlays.find((o) => o.id === 'ov-legacy-body')!;
    const topOv = validated.card.overlays.find((o) => o.id === 'ov-legacy-top')!;
    assert.equal(bodyOv.baseLayer, 6);
    assert.equal(bodyOv.rotation, 315);
    assert.equal(bodyOv.scale, 260);
    assert.equal(topOv.baseLayer, 7);
    assert.equal(topOv.rotation, 360);
  }
});

test('v0.11 core regressions: custom preset cost-layer sync, Tarot/Custom offsets, slugify non-Latin/reserved, 3-digit hex, and overlay grouping', () => {
  // 1. applyCustomPresetToCard keeps layers[cost].visible synced with style.showCostBadge
  const hiddenCostCard = setCostBadgeVisible(createBlankCard('tcg', 'poker'), false);
  const withCostPreset = createCustomPresetFromCard(
    'With Cost',
    'TCG',
    setCostBadgeVisible(createBlankCard('tcg', 'poker'), true)
  );
  const applied = applyCustomPresetToCard(hiddenCostCard, withCostPreset);
  assert.equal(applied.style.showCostBadge, true);
  assert.equal(applied.layers.find((l) => l.id === 'cost')?.visible, true);

  // 2. validateCardJson preserves valid offsets on Tarot & 220x220mm Custom cards
  const bigCustom = createBlankCard('tcg', 'custom');
  bigCustom.customSize = { widthMm: 220, heightMm: 220, lockAspect: false };
  bigCustom.layout.offsets = { title: { x: 1400, y: -1500 } };
  const bigValidated = validateCardJson(bigCustom);
  assert.equal(bigValidated.ok, true);
  if (bigValidated.ok) {
    assert.deepEqual(bigValidated.card.layout.offsets.title, { x: 1400, y: -1500 });
  }

  // 3. slugifyFilename disambiguates non-Latin titles containing ASCII digits, caps length, and guards Windows reserved names
  const jp1 = slugifyFilename('炎の剣 1');
  const jp2 = slugifyFilename('氷の盾 1');
  assert.notEqual(jp1, jp2);
  assert.ok(jp1.startsWith('1-'));
  assert.equal(slugifyFilename('CON'), 'card-con');
  assert.equal(slugifyFilename('NUL'), 'card-nul');
  assert.ok(slugifyFilename('A'.repeat(150)).length <= 80);

  // 4. hexLuminance supports 3-digit hex
  assert.equal(hexLuminance('#fff'), 255);
  assert.equal(hexLuminance('#000'), 0);

  // 5. groupOverlaysByBaseLayer partitions cleanly in one pass
  const sampleOv = {
    id: 'o1',
    name: 'o1',
    dataUrl: 'data:image/png;base64,AAAA',
    visible: true,
    clipToArtBox: false,
    baseLayer: 3,
    localZIndex: 0,
    x: 0,
    y: 0,
    scale: 100,
    rotation: 0,
    opacity: 100,
    flipX: false,
    flipY: false,
    blendMode: 'source-over' as const,
  };
  const grouped = groupOverlaysByBaseLayer([sampleOv, { ...sampleOv, id: 'o2', baseLayer: 7 }], 7);
  assert.equal(grouped.get(3)?.length, 1);
  assert.equal(grouped.get(7)?.length, 1);
});

test('v0.12 WCAG contrast, reserved rarity guard, format-aware preset validation, non-Latin slug hash, and icon key idempotency', () => {
  // WCAG 2.1 contrast & ink choice
  assert.ok(getWcagContrastRatio('#000000', '#FFFFFF')! >= 20);
  assert.equal(pickWcagContrastInk('#FFE600'), '#111111');
  assert.equal(pickWcagContrastInk('#111827'), '#FFFFFF');

  // Reserved rarity names are blocked & stripped during card JSON sanitization
  assert.equal(isReservedRarityName('Common'), true);
  assert.equal(isReservedRarityName(' legendary '), true);
  assert.equal(isReservedRarityName('Mythic'), false);
  const rawWithReserved = createBlankCard('tcg', 'poker');
  rawWithReserved.customRarities = [
    createCustomRarityDef('Common', '#FF0000'),
    createCustomRarityDef('Mythic', '#FF2E93'),
  ];
  const sanitizedCardRes = validateCardJson(rawWithReserved);
  assert.equal(sanitizedCardRes.ok, true);
  if (sanitizedCardRes.ok) {
    assert.equal(sanitizedCardRes.card.customRarities.length, 1);
    assert.equal(sanitizedCardRes.card.customRarities[0].label, 'Mythic');
  }

  // Custom preset validation honors customSize offsets and drops disabled empty customFrame
  const customCard = createBlankCard('tcg', 'custom');
  customCard.customSize = { widthMm: 220, heightMm: 220, lockAspect: false };
  customCard.layout.offsets = { title: { x: 1100, y: -1100 } };
  customCard.customFrame = {
    enabled: false,
    dataUrl: null,
    fileName: null,
    opacity: 100,
    widthPct: 100,
    heightPct: 100,
    fit: 'stretch',
    scaleToBleed: true,
    hidePresetFrame: false,
  };
  const preset = createCustomPresetFromCard('Giant Custom', 'CUS', customCard);
  const validatedPresets = validateCustomPresetJson(preset);
  assert.equal(validatedPresets.length, 1);
  assert.deepEqual(validatedPresets[0].layout?.offsets?.title, { x: 1100, y: -1100 });
  assert.equal(validatedPresets[0].customFrame, undefined);

  // Long non-Latin title preserves unique hash before 80-char slice
  const longA = slugifyFilename(`${'a'.repeat(85)}炎`);
  const longB = slugifyFilename(`${'a'.repeat(85)}氷`);
  assert.ok(longA.length <= 80 && longB.length <= 80);
  assert.notEqual(longA, longB);

  // Custom icon key sanitization is idempotent & immune to Object.prototype pollution names
  assert.equal(isInlineIconKey('toString'), false);
  assert.equal(isInlineIconKey('ATK'), true);
  const k1 = sanitizeCustomIconKey('very-long-wind-orb-token-123456.png');
  const k2 = sanitizeCustomIconKey(k1);
  assert.equal(k1, k2);
  assert.ok(k1.length <= 16 && !k1.endsWith('_') && !k1.includes('__'));
});

test('v0.13 0.01mm customSize precision round-trips 300 DPI px values cleanly and presets deep-clone layout entries', () => {
  // 505 px -> 42.76 mm -> back to 505 px with 0.01 mm precision
  const mm505 = Math.round((505 / (300 / 25.4)) * 100) / 100;
  const spec505 = resolveCardFormatSpec('custom', { widthMm: mm505, heightMm: 88.9, lockAspect: false });
  assert.equal(spec505.trimWidthPx, 505);

  const src = createBlankCard('tcg', 'custom');
  src.layout.offsets = { title: { x: 12, y: -4 } };
  src.layout.sizeDeltas = { body: { dw: 10, dh: 20 } };
  const p = createCustomPresetFromCard('Clone Check', 'TCG', src);
  src.layout.offsets.title!.x = 99;
  src.layout.sizeDeltas.body!.dw = 77;
  assert.equal(p.layout?.offsets?.title?.x, 12);
  assert.equal(p.layout?.sizeDeltas?.body?.dw, 10);

  const dest = applyCustomPresetToCard(createBlankCard('noir', 'poker'), p);
  dest.layout.offsets.title!.x = -50;
  assert.equal(p.layout?.offsets?.title?.x, 12);
});

test('v0.14 presets enforce 128MB limit, sync bodyAlign & backdrop, map noir/minimal rarity to title layer, and harden validation', () => {
  assert.equal(MAX_JSON_FILE_BYTES, 128 * 1024 * 1024);
  assert.equal(getLayerIdForElement('rarity', 'noir'), 'title');
  assert.equal(getLayerIdForElement('rarity', 'minimal'), 'title');

  // applyPresetToCard syncs default bodyAlign, while preserving explicit user overrides
  const defaultSrc = createBlankCard('tcg', 'poker');
  assert.equal(
    applyPresetToCard(defaultSrc, 'pixel').style.bodyAlign,
    CARD_PRESETS.pixel.defaultStyle.bodyAlign
  );
  const customAlignSrc = createBlankCard('tcg', 'poker');
  customAlignSrc.style.bodyAlign = 'right';
  assert.equal(applyPresetToCard(customAlignSrc, 'pixel').style.bodyAlign, 'right');

  // applyCustomPresetToCard syncs artwork.backdrop
  const customWithLight = createCustomPresetFromCard('Light Art', 'USR', createBlankCard('minimal', 'poker'));
  const targetDark = createBlankCard('tcg', 'poker');
  const applied = applyCustomPresetToCard(targetDark, customWithLight);
  assert.equal(applied.artwork.backdrop, 'light');

  // validateCustomPresetJson accepts full card wrappers and sanitizes nested fields + strict hex
  const fullWrap = { card: createBlankCard('scifi', 'tarot') };
  const parsedWrap = validateCustomPresetJson(fullWrap);
  assert.equal(parsedWrap.length, 1);
  assert.equal(parsedWrap[0].basePreset, 'scifi');
  assert.equal(parsedWrap[0].format, 'tarot');

  // Reserved rarity ID & empty string normalization + strict hex rejection
  assert.equal(isReservedRarityName('mythic'), false);
  assert.equal(isReservedRarityName('Legendary'), true);
  assert.equal(normalizeHexColor('#ZZZZZZ', '#123456'), '#123456');

  const blankRarityBase = createBlankCard('tcg', 'poker');
  const cardWithBlankRarity = {
    ...blankRarityBase,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    content: { ...blankRarityBase.content, title: 'Test', rarity: '' },
  };
  const validated = validateCardJson(cardWithBlankRarity);
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(validated.card.content.rarity, 'None');
  }
});

test('v0.15 presets support stripRevertedArt option and report strippedUnsafeSvgCount', () => {
  const revertedCard = createBlankCard('tcg', 'poker');
  revertedCard.artwork.mode = 'procedural';
  revertedCard.artwork.customDataUrl = 'data:image/png;base64,AAAA';
  revertedCard.artwork.customFileName = 'old-art.png';

  const exportedDefault = prepareCardForExportJson(revertedCard);
  assert.equal(exportedDefault.artwork.customDataUrl, null);
  assert.equal(exportedDefault.artwork.customFileName, null);

  const draftPreserved = prepareCardForExportJson(revertedCard, { stripRevertedArt: false });
  assert.equal(draftPreserved.artwork.customDataUrl, 'data:image/png;base64,AAAA');
  assert.equal(draftPreserved.artwork.customFileName, 'old-art.png');

  const cardWithUnsafeSvg = createBlankCard('tcg', 'poker');
  cardWithUnsafeSvg.artwork = {
    ...cardWithUnsafeSvg.artwork,
    mode: 'custom',
    customDataUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    )}`,
    customFileName: 'bad.svg',
  };
  const checked = validateCardJson(cardWithUnsafeSvg);
  assert.equal(checked.ok, true);
  if (checked.ok) {
    assert.equal(checked.strippedUnsafeSvgCount, 1);
    assert.equal(checked.card.artwork.mode, 'procedural');
  }
});

test('v0.16 presets harden prototype keys, dedupe foil IDs, trim preset metadata, and reset bodyVerticalAlign', () => {
  // Prototype keys cannot hijack format lookup or validation
  const protoSpec = resolveCardFormatSpec('constructor' as never);
  assert.equal(protoSpec.id, 'poker');
  const protoRejected = validateCustomPresetJson({
    name: '  Custom   ',
    tag: '  tg ',
    basePreset: 'toString',
  });
  assert.equal(protoRejected.length, 0);

  const validTrimmed = validateCustomPresetJson({
    name: '  Custom   ',
    tag: '  tg ',
    basePreset: 'tcg',
  });
  assert.equal(validTrimmed.length, 1);
  assert.equal(validTrimmed[0].basePreset, 'tcg');
  assert.equal(validTrimmed[0].name, 'Custom');
  assert.equal(validTrimmed[0].tag, 'TG');

  // validateCardJson deduplicates duplicate foil layer IDs
  const dupFoilCard = {
    ...createBlankCard('tcg', 'poker'),
    schemaVersion: CURRENT_SCHEMA_VERSION,
  };
  dupFoilCard.style = {
    ...dupFoilCard.style,
    foilLayers: [
      { id: 'dup', type: 'holo', enabled: true, colorPrimary: '#FFFFFF', colorSecondary: '#000000', opacity: 80 },
      { id: 'dup', type: 'gold', enabled: true, colorPrimary: '#FFE600', colorSecondary: '#000000', opacity: 80 },
    ],
  };
  const dupChecked = validateCardJson(dupFoilCard);
  assert.equal(dupChecked.ok, true);
  if (dupChecked.ok) {
    const ids = dupChecked.card.style.foilLayers.map((l) => l.id);
    assert.equal(new Set(ids).size, ids.length);
  }

  // resetStyleToPreset resets bodyVerticalAlign back to middle
  const modified = createBlankCard('tcg', 'poker');
  modified.layout.bodyVerticalAlign = 'bottom';
  const reset = resetStyleToPreset(modified);
  assert.equal(reset.layout.bodyVerticalAlign, 'middle');
});

test('v0.17 presets guard undefined foilLayers, fall back empty icon key to label, preserve reverted draft art, and report single-pass unsafe SVG count', () => {
  // applyPresetToCard must not crash if legacy/malformed card lacks foilLayers
  const noFoilLayers = createBlankCard('tcg', 'poker');
  delete (noFoilLayers.style as unknown as { foilLayers?: unknown }).foilLayers;
  const switched = applyPresetToCard(noFoilLayers, 'noir');
  assert.ok(Array.isArray(switched.style.foilLayers));

  // sanitizeCustomIcons falls back to ic.label when ic.key is empty/whitespace and trims label
  const icons = sanitizeCustomIcons([
    { key: '   ', label: '  Flame Orb  ', dataUrl: 'data:image/png;base64,AAAA' },
  ]);
  assert.equal(icons.length, 1);
  assert.equal(icons[0].key, 'FLAME_ORB');
  assert.equal(icons[0].label, 'Flame Orb');

  // validateCardJson preserveRevertedArt option keeps vs strips reverted artwork
  const revertedCard = createBlankCard('tcg', 'poker');
  revertedCard.artwork.mode = 'procedural';
  revertedCard.artwork.customDataUrl = 'data:image/png;base64,AAAA';
  revertedCard.artwork.customFileName = 'cached.png';
  const defaultVal = validateCardJson(revertedCard);
  assert.equal(defaultVal.ok, true);
  if (defaultVal.ok) {
    assert.equal(defaultVal.card.artwork.customDataUrl, null);
  }
  const preservedVal = validateCardJson(revertedCard, { preserveRevertedArt: true });
  assert.equal(preservedVal.ok, true);
  if (preservedVal.ok) {
    assert.equal(preservedVal.card.artwork.customDataUrl, 'data:image/png;base64,AAAA');
    assert.equal(preservedVal.card.artwork.customFileName, 'cached.png');
  }

  // Single-pass strippedUnsafeSvgCount ignores inactive reverted art and counts active unsafe SVGs
  const badSvg = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
  )}`;
  const multiUnsafe = createBlankCard('tcg', 'poker');
  multiUnsafe.artwork = {
    ...multiUnsafe.artwork,
    mode: 'procedural',
    customDataUrl: badSvg,
    customFileName: 'reverted.svg',
  };
  multiUnsafe.customFrame = {
    ...multiUnsafe.customFrame,
    enabled: true,
    dataUrl: badSvg,
    fileName: 'frame.svg',
  };
  multiUnsafe.customIcons = [{ key: 'BAD', label: 'BAD', dataUrl: badSvg }];
  const res = validateCardJson(multiUnsafe);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.strippedUnsafeSvgCount, 2);
  }
});

test('v0.18 presets allow quoted charset in raster data URLs, preserve fractional newerSchemaVersion, cap IDs, report preset SVGs, and return identity on no-op z-move', () => {
  assert.equal(
    isSafeImageDataUrl('data:image/png; charset="utf-8" ;base64,AAAA'),
    true
  );

  const fracCard = {
    ...createBlankCard('noir', 'poker'),
    schemaVersion: CURRENT_SCHEMA_VERSION + 0.5,
  };
  fracCard.style = {
    ...fracCard.style,
    foilLayers: [{ type: 'unknown-fx', colorPrimary: '#112233' } as never],
  };
  const fracRes = validateCardJson(fracCard);
  assert.equal(fracRes.ok, true);
  if (fracRes.ok) {
    assert.equal(fracRes.newerSchemaVersion, CURRENT_SCHEMA_VERSION + 0.5);
    assert.ok(fracRes.card.style.foilLayers.length >= 1);
    assert.equal(fracRes.card.style.foilLayers[0].type, 'gold');
  }

  const rarity = createCustomRarityDef('  Mythic Gold  ', '#ff2e93', []);
  assert.equal(rarity.label, 'Mythic Gold');
  assert.ok(rarity.id.length <= 48);

  const badSvg = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
  )}`;
  const report = { strippedUnsafeSvgCount: 0 };
  const presetsOut = validateCustomPresetJson(
    {
      id: 'x'.repeat(80),
      name: 'Unsafe Preset',
      tag: 'TAG',
      basePreset: 'tcg',
      customFrame: { enabled: true, dataUrl: badSvg, fileName: 'bad.svg' },
    },
    report
  );
  assert.equal(presetsOut.length, 1);
  assert.ok(presetsOut[0].id.length <= 48);
  assert.equal(presetsOut[0].customFrame, undefined);
  assert.equal(report.strippedUnsafeSvgCount, 1);

  const sample = cloneCardState(SAMPLE_CARDS[0].card);
  const layers = createDefaultLayers();
  const sameOverlays = moveOverlayZOrder(sample.overlays, layers, 'missing-id', 'forward');
  assert.equal(sameOverlays, sample.overlays);

  const withoutLayers = { ...sample } as unknown as Record<string, unknown>;
  delete withoutLayers.layers;
  const cloned = cloneCardState(withoutLayers as never);
  assert.ok(Array.isArray(cloned.layers) && cloned.layers.length > 0);
});

test('v1.0.2 presets harden isSafeImageDataUrl linearity, sanitizeOverlays prototype keys, and UTF-16 surrogate slicing', () => {
  // Pathological whitespace-heavy invalid header must reject in linear time (<50ms) and reject NBSP
  const t0 = Date.now();
  const longBadUrl = `data:image/png;${' '.repeat(25000)}charset="unclosed`;
  assert.equal(isSafeImageDataUrl(longBadUrl), false);
  assert.ok(Date.now() - t0 < 100);
  assert.equal(isSafeImageDataUrl('data:image/png;\u00A0base64,AAAA'), false);

  // sanitizeOverlays renames Object.prototype-colliding overlay IDs to safe sequential IDs
  const cleanOverlays = sanitizeOverlays([
    { id: '__proto__', dataUrl: 'data:image/png;base64,AAAA' },
    { id: 'constructor', dataUrl: 'data:image/png;base64,AAAA' },
    { id: 'prototype', dataUrl: 'data:image/png;base64,AAAA' },
    { id: 'toString', dataUrl: 'data:image/png;base64,AAAA' },
    { id: 'crest-1', dataUrl: 'data:image/png;base64,AAAA' },
  ]);
  assert.equal(cleanOverlays.length, 5);
  assert.deepEqual(
    cleanOverlays.map((o) => o.id),
    ['overlay-1', 'overlay-2', 'overlay-3', 'overlay-4', 'crest-1']
  );

  // Surrogate pairs / astral emoji stay intact without trailing lone UTF-16 surrogates
  const sliced = sanitizeSingleLine('AB🔥CD', 3, 'fallback');
  assert.equal(sliced, 'AB🔥');
  assert.equal(sliced.includes('\uFFFD'), false);
  for (let i = 0; i < sliced.length; i++) {
    const code = sliced.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = sliced.charCodeAt(i + 1);
      assert.ok(next >= 0xdc00 && next <= 0xdfff);
      i++;
    } else {
      assert.ok(code < 0xdc00 || code > 0xdfff);
    }
  }
});

test('v1.1 presets enforce 3 core fonts, 9 resizable elements, decoupled RGBA styles, overlay paste clone, and anchorLayerId sync', () => {
  // Strictly 3 core default font families
  assert.deepEqual([...CORE_DEFAULT_FONT_FAMILIES], ['Crimson Pro', 'Space Mono', 'DM Sans']);
  for (const pair of Object.values(FONT_PAIRINGS)) {
    for (const fam of [pair.headingFamily, pair.bodyFamily, pair.monoFamily]) {
      assert.ok(
        CORE_DEFAULT_FONT_FAMILIES.some((coreFont) => fam.includes(coreFont)),
        `Font family "${fam}" must come from the 3 core defaults`
      );
    }
  }

  // All 9 draggable elements are resizable
  assert.equal(RESIZABLE_ELEMENT_IDS.length, 9);
  assert.equal(COLOR_STYLE_TARGET_IDS.length, 11);

  // Decoupled RGBA helpers & elementStyles sanitization
  assert.equal(rgbaFromHexAndOpacity('#ff0000', 50), 'rgba(255, 0, 0, 0.5)');
  const sanitizedStyles = sanitizeElementStyles({
    title: { bgColor: '#112233', bgOpacity: 40, textColor: '#ffffff', textOpacity: 150 },
    __proto__: { bgColor: '#000000' },
  });
  assert.ok(sanitizedStyles?.title);
  assert.equal(sanitizedStyles?.title?.bgColor, '#112233');
  assert.equal(sanitizedStyles?.title?.bgOpacity, 40);
  assert.equal(sanitizedStyles?.title?.textColor, '#FFFFFF');
  assert.equal(sanitizedStyles?.title?.textOpacity, 100);
  assert.equal(Object.prototype.hasOwnProperty.call(sanitizedStyles ?? {}, '__proto__'), false);

  // Deep clone overlay paste preserves properties and isolates mutations
  const layers = createDefaultLayers();
  const srcOverlay = {
    id: 'ov-1',
    name: 'Crest',
    dataUrl: 'data:image/png;base64,AAAA',
    anchorLayerId: 'frame' as const,
    baseLayer: layers.findIndex((l) => l.id === 'frame') + 1,
    localZIndex: 0,
    visible: true,
    clipToArtBox: true,
    x: 10,
    y: -15,
    scale: 120,
    scaleX: 145,
    scaleY: 85,
    rotation: 30,
    opacity: 75,
    flipX: true,
    flipY: false,
    blendMode: 'multiply' as const,
  };
  const pasted = cloneOverlayForPaste(srcOverlay, [srcOverlay], layers, { offsetStep: 16 });
  assert.notEqual(pasted.id, srcOverlay.id);
  assert.equal(pasted.name, 'Crest Copy');
  assert.equal(pasted.scaleX, 145);
  assert.equal(pasted.scaleY, 85);
  assert.equal(pasted.blendMode, 'multiply');
  assert.equal(pasted.opacity, 75);
  assert.equal(pasted.x, srcOverlay.x + 16);
  assert.equal(pasted.y, srcOverlay.y + 16);
  // Mutating pasted never affects source
  pasted.scaleX = 200;
  assert.equal(srcOverlay.scaleX, 145);

  // Layer reorder keeps overlay anchored to 'frame'
  const reorderedLayers = moveLayerVisual(layers, 'frame', 'forward');
  const synced = syncOverlayBaseLayersToOrder([srcOverlay, pasted], reorderedLayers);
  const newFrameSlot = reorderedLayers.findIndex((l) => l.id === 'frame') + 1;
  assert.equal(synced[0].baseLayer, newFrameSlot);
  assert.equal(synced[1].baseLayer, newFrameSlot);
  assert.equal(synced[0].anchorLayerId, 'frame');

  // validateCardJson preserves v1.1 fields cleanly
  const sample = cloneCardState(SAMPLE_CARDS[0].card);
  const validated = validateCardJson({
    ...sample,
    artwork: { ...sample.artwork, opacity: 65, scaleX: 140, scaleY: 90 },
    style: {
      ...sample.style,
      backgroundOpacity: 85,
      textOpacity: 92,
      elementStyles: {
        title: { bgColor: '#123456', bgOpacity: 50, textColor: '#FEDCBA', textOpacity: 80 },
      },
    },
    overlays: [srcOverlay],
  });
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(validated.card.artwork.opacity, 65);
    assert.equal(validated.card.artwork.scaleX, 140);
    assert.equal(validated.card.artwork.scaleY, 90);
    assert.equal(validated.card.style.backgroundOpacity, 85);
    assert.equal(validated.card.style.textOpacity, 92);
    assert.equal(validated.card.style.elementStyles?.title?.bgOpacity, 50);
    assert.equal(validated.card.overlays[0]?.scaleX, 145);
    assert.equal(validated.card.overlays[0]?.anchorLayerId, 'frame');
  }
});

test('v1.2 presets supports POD bleed specs, textEffect sanitization, and v1.2 card/preset round-trip', () => {
  assert.equal(POD_BLEED_PRESETS.standard.bleedMm, 2.5);
  assert.equal(POD_BLEED_PRESETS.mpc.bleedMm, 3.05);
  assert.equal(POD_BLEED_PRESETS.tgc.bleedMm, 3.175);
  assert.equal(POD_BLEED_PRESETS.drivethru.bleedMm, 3.175);

  assert.deepEqual(getExportPixelDimensions('poker', true, undefined, 'standard'), {
    width: 809,
    height: 1109,
  });
  assert.deepEqual(getExportPixelDimensions('poker', true, undefined, 'mpc'), {
    width: 822,
    height: 1122,
  });
  assert.deepEqual(getExportPixelDimensions('poker', true, undefined, 'tgc'), {
    width: 825,
    height: 1125,
  });
  assert.deepEqual(getExportPixelDimensions('poker', true, undefined, 'drivethru'), {
    width: 825,
    height: 1125,
  });

  assert.equal(sanitizeBleedPreset('mpc'), 'mpc');
  assert.equal(sanitizeBleedPreset('unknown-printer'), 'standard');

  const fx = sanitizeTextEffect({
    strokeWidth: 99,
    strokeColor: '#FF2E93',
    shadowColor: 'not-a-color',
    shadowOffsetX: -20,
    shadowOffsetY: 3,
    shadowBlur: 50,
    shadowOpacity: 150,
  });
  assert.deepEqual(fx, {
    strokeWidth: 8,
    strokeColor: '#FF2E93',
    shadowOffsetX: -12,
    shadowOffsetY: 3,
    shadowBlur: 16,
    shadowOpacity: 100,
  });
  assert.equal(sanitizeTextEffect({ strokeWidth: 0, shadowOpacity: 0 }), undefined);

  const sample = cloneCardState(SAMPLE_CARDS[0].card);
  const validated = validateCardJson({
    ...sample,
    bleedPreset: 'tgc',
    style: {
      ...sample.style,
      textEffect: { strokeWidth: 2, strokeColor: '#000000', shadowOpacity: 60 },
      elementStyles: {
        title: {
          fontId: 'crimson-pro',
          textEffect: { strokeWidth: 3, strokeColor: '#FFFFFF' },
        },
      },
    },
  });
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(validated.card.bleedPreset, 'tgc');
    assert.equal(validated.card.style.textEffect?.strokeWidth, 2);
    assert.equal(validated.card.style.elementStyles?.title?.fontId, 'crimson-pro');
    assert.equal(validated.card.style.elementStyles?.title?.textEffect?.strokeColor, '#FFFFFF');

    const customPreset = createCustomPresetFromCard('v1.2 Theme', 'V12', validated.card, ['tgc-custom']);
    const validPresets = validateCustomPresetJson([customPreset]);
    assert.equal(validPresets.length, 1);
    assert.equal(validPresets[0].bleedPreset, 'tgc');
    assert.equal(validPresets[0].style.textEffect?.strokeWidth, 2);
    assert.equal(validPresets[0].style.elementStyles?.title?.fontId, 'crimson-pro');
  }
});

test('Batch 1: validateCustomPresetJson & sanitizeCustomRarities reject prototype-pollution IDs', () => {
  const basePreset = createCustomPresetFromCard('Proto Check', 'PRT', cloneCardState(SAMPLE_CARDS[0].card));
  const unsafePresetPayload = [
    {
      ...basePreset,
      id: 'safe-preset',
      style: {
        ...basePreset.style,
        customFontId: '__proto__',
      },
    },
    {
      ...basePreset,
      id: 'constructor',
      name: 'Constructor Name',
    },
  ];
  const validatedPresets = validateCustomPresetJson(unsafePresetPayload);
  assert.equal(validatedPresets.length, 2);
  assert.equal(validatedPresets[0].style.customFontId, undefined);
  assert.notEqual(validatedPresets[1].id, 'constructor');

  const cardWithProtoRarity = validateCardJson({
    ...cloneCardState(SAMPLE_CARDS[0].card),
    customRarities: [
      { id: '__proto__', label: 'Proto Rarity', badge: '#FF2E93' },
      { id: 'constructor', label: 'Ctor Rarity', badge: '#FFE600' },
      { id: 'prototype', label: 'Proto2 Rarity', badge: '#00FF00' },
    ],
  });
  assert.equal(cardWithProtoRarity.ok, true);
  if (cardWithProtoRarity.ok) {
    assert.equal(cardWithProtoRarity.card.customRarities.length, 3);
    for (const r of cardWithProtoRarity.card.customRarities) {
      assert.ok(r.id !== '__proto__' && r.id !== 'constructor' && r.id !== 'prototype');
    }
  }
});

test('v1.3.1 H1/M1/M3: cloneOverlayForPaste long names terminate, CSS color utils handle rgb/rgba, and custom preset preserves standard bleed', () => {
  const layers = createDefaultLayers();
  const longBase = 'X'.repeat(116);
  const ov0 = {
    id: 'ov-0',
    name: longBase,
    dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    visible: true,
    clipToArtBox: false,
    baseLayer: 2,
    anchorLayerId: 'artwork' as const,
    localZIndex: 1,
    x: 0,
    y: 0,
    scale: 100,
    rotation: 0,
    opacity: 100,
    flipX: false,
    flipY: false,
    blendMode: 'source-over' as const,
  };
  const existing = [
    ov0,
    { ...ov0, id: 'ov-1', name: `${longBase.slice(0, 115)} Copy` },
    { ...ov0, id: 'ov-2', name: `${longBase.slice(0, 113)} Copy 2` },
  ];
  const cloned = cloneOverlayForPaste(ov0, existing, layers);
  assert.ok(cloned.name.length <= 120);
  assert.ok(!existing.some((o) => o.name.toLowerCase() === cloned.name.toLowerCase()));

  const rgbaLum = hexLuminance('rgba(255, 255, 255, 0.9)');
  assert.ok(rgbaLum !== null && rgbaLum > 0.9);
  assert.deepEqual(parseCssColorRgb('rgb(10, 20, 30)'), { r: 10, g: 20, b: 30, a: 1 });
  assert.equal(scaleColorAlpha('rgba(255, 46, 147, 0.5)', 0.5), 'rgba(255, 46, 147, 0.25)');

  const stdPoker = createBlankCard('tcg', 'poker');
  stdPoker.bleedPreset = 'standard';
  stdPoker.style.foilLayers = [
    { id: 'f1', type: 'gold', enabled: true, opacity: 80, colorPrimary: '#FFE600', colorSecondary: '#FF2E93' },
  ];
  const savedStd = createCustomPresetFromCard('Std Poker', 'STD', stdPoker);
  assert.equal(savedStd.bleedPreset, 'standard');

  const rawWithoutFoilMode = {
    ...savedStd,
    style: { ...savedStd.style, foilMode: undefined },
  };
  const validated = validateCustomPresetJson([rawWithoutFoilMode]);
  assert.equal(validated.length, 1);
  assert.equal(validated[0].bleedPreset, 'standard');
  assert.equal(validated[0].style.foilMode, 'gold');

  const tgcCard = createBlankCard('tcg', 'poker');
  tgcCard.bleedPreset = 'tgc';
  const applied = applyCustomPresetToCard(tgcCard, { ...validated[0], bleedPreset: undefined });
  assert.equal(applied.bleedPreset, 'standard');
});

test('v1.3.2 M11: appendOverlaysAtTopLayer overrides stale anchorLayerId with top layer when layers are supplied', () => {
  const layers = createDefaultLayers();
  const topLayerId = layers[layers.length - 1].id;
  const added = appendOverlaysAtTopLayer(
    [],
    [
      {
        id: 'ov-stale',
        name: 'Crest',
        dataUrl: 'data:image/png;base64,AAAA',
        visible: true,
        clipToArtBox: false,
        anchorLayerId: 'background',
        x: 0,
        y: 0,
        scale: 100,
        rotation: 0,
        opacity: 100,
        flipX: false,
        flipY: false,
        blendMode: 'source-over',
      },
    ],
    layers.length,
    12,
    layers
  );
  assert.equal(added.length, 1);
  assert.equal(added[0].baseLayer, layers.length);
  assert.equal(added[0].anchorLayerId, topLayerId);
});

test('v1.3.4 M10: cloneOverlayForPaste resolves baseLayer from anchorLayerId, clamps step, and inserts directly above source in z-order', () => {
  const reordered = moveLayerVisual(createDefaultLayers(), 'frame', 'backward');
  const frameLayerNum = reordered.findIndex((l) => l.id === 'frame') + 1;
  const ovA = {
    id: 'ov-a',
    name: 'Bottom Crest',
    dataUrl: 'data:image/png;base64,AAAA',
    visible: true,
    clipToArtBox: false,
    baseLayer: 7,
    anchorLayerId: 'frame' as const,
    localZIndex: 0,
    x: 0,
    y: 0,
    scale: 100,
    rotation: 0,
    opacity: 100,
    flipX: false,
    flipY: false,
    blendMode: 'source-over' as const,
  };
  const ovB = {
    ...ovA,
    id: 'ov-b',
    name: 'Top Crest',
    baseLayer: frameLayerNum,
    localZIndex: 1,
  };
  const copy = cloneOverlayForPaste(ovA, [ovA, ovB], reordered, { offsetStep: Number.NaN });
  assert.equal(copy.baseLayer, frameLayerNum);
  assert.equal(copy.x, 8);
  assert.equal(copy.localZIndex, 0.5);
  const synced = syncOverlayBaseLayersToOrder([ovA, ovB, copy], reordered);
  assert.deepEqual(
    synced.map((o) => o.id),
    ['ov-a', copy.id, 'ov-b']
  );
});
