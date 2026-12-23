import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFoilOverlayCssStyle,
  createDefaultFoilLayers,
  createFoilLayer,
  DEFAULT_FOIL_LAYER_PRESETS,
  derivePrimaryFoilMode,
  FOIL_EFFECT_ORDER,
  hexToRgba,
  isFoilEffectActive,
  toggleFoilEffectLayer,
} from './foilStyles';

test('foilStyles supports multi-effect stacking, non-destructive toggling, and 3/6-digit hex colors', () => {
  assert.equal(FOIL_EFFECT_ORDER.length, 5);
  assert.deepEqual(createDefaultFoilLayers('none'), []);

  let stack = createDefaultFoilLayers('holo');
  stack = stack.map((l) =>
    l.type === 'holo' ? { ...l, colorPrimary: '#112233', opacity: 88 } : l
  );
  assert.equal(stack.length, 1);
  assert.equal(derivePrimaryFoilMode(stack), 'holo');
  assert.equal(isFoilEffectActive(stack, 'holo'), true);

  // Stack Sparkle + Gold on top of Holo
  stack = toggleFoilEffectLayer(stack, 'sparkle');
  stack = toggleFoilEffectLayer(stack, 'gold');
  assert.equal(stack.length, 3);
  assert.equal(isFoilEffectActive(stack, 'sparkle'), true);
  assert.equal(isFoilEffectActive(stack, 'gold'), true);

  // Toggling Holo off sets enabled=false while preserving customized color & opacity
  stack = toggleFoilEffectLayer(stack, 'holo');
  assert.equal(stack.length, 3);
  assert.equal(stack.filter((l) => l.enabled).length, 2);
  assert.equal(isFoilEffectActive(stack, 'holo'), false);
  assert.equal(derivePrimaryFoilMode(stack), 'sparkle');

  // Re-enabling Holo restores its saved settings
  stack = toggleFoilEffectLayer(stack, 'holo');
  const holo = stack.find((l) => l.type === 'holo');
  assert.equal(holo?.enabled, true);
  assert.equal(holo?.colorPrimary, '#112233');
  assert.equal(holo?.opacity, 88);

  const customLayer = {
    ...createFoilLayer('sparkle'),
    colorPrimary: '#F0A',
    colorSecondary: '#00F0FF',
    opacity: 64,
  };
  const css = buildFoilOverlayCssStyle(customLayer);
  assert.equal(css.opacity, 0.64);
  assert.match(String(css.backgroundImage), /rgba\(255, 0, 170/);
  assert.match(String(css.backgroundImage), /rgba\(0, 240, 255/);
});

test('v0.16 foilStyles sets sparkle opacity 86 and hardens invalid colors and NaN opacity', () => {
  assert.equal(DEFAULT_FOIL_LAYER_PRESETS.sparkle.opacity, 86);
  assert.equal(hexToRgba('invalid', 0.5), 'rgba(0, 0, 0, 0.5)');

  const broken = {
    ...createFoilLayer('holo'),
    colorPrimary: 'not-hex',
    colorSecondary: '#zzz',
    opacity: Number.NaN,
  };
  const css = buildFoilOverlayCssStyle(broken);
  assert.equal(css.opacity, 0.7);
  assert.match(String(css.backgroundImage), /rgba\(0, 0, 0/);
});

test('v0.17 foilStyles guards unknown runtime foil types/modes and toggles duplicate layer types off cleanly', () => {
  assert.equal(createFoilLayer('__proto__' as never).type, 'holo');
  assert.deepEqual(createDefaultFoilLayers('__proto__' as never), []);
  const unknownCss = buildFoilOverlayCssStyle({
    ...createFoilLayer('holo'),
    type: 'unknown-mode' as never,
  });
  assert.equal(unknownCss.opacity, 0);

  const dupes = [
    createFoilLayer('holo', '1'),
    createFoilLayer('holo', '2'),
    createFoilLayer('gold', '3'),
  ];
  const toggledOff = toggleFoilEffectLayer(dupes, 'holo');
  assert.equal(
    toggledOff.filter((l) => l.type === 'holo' && l.enabled).length,
    0
  );
  assert.equal(isFoilEffectActive(toggledOff, 'gold'), true);
});

test('v0.18 foilStyles renders scanline with normal blend mode so CRT dark bands stay visible', () => {
  const css = buildFoilOverlayCssStyle(createFoilLayer('scanline'));
  assert.equal(css.mixBlendMode, 'normal');
});

test('v1.0 foilStyles ignores unknown runtime effect types in toggleFoilEffectLayer', () => {
  const base = createDefaultFoilLayers('holo');
  const next = toggleFoilEffectLayer(base, 'not-a-foil' as never);
  assert.deepEqual(next, base);
});
