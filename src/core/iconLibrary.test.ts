import test from 'node:test';
import assert from 'node:assert/strict';
import {
  drawCanvasIcon,
  INLINE_ICON_KEYS,
  isInlineIconKey,
  normalizeIconKey,
  sanitizeCustomIconKey,
} from './iconLibrary';

function createCountingCanvasCtx() {
  let saves = 0;
  let restores = 0;
  let fills = 0;
  let strokes = 0;
  const noop = () => {};
  const ctx = new Proxy(
    {
      fillStyle: '#000',
      strokeStyle: '#000',
      save: () => {
        saves++;
      },
      restore: () => {
        restores++;
      },
      fill: () => {
        fills++;
      },
      stroke: () => {
        strokes++;
      },
    },
    {
      get(obj, prop) {
        if (prop in obj) return obj[prop as keyof typeof obj];
        return noop;
      },
    }
  ) as unknown as CanvasRenderingContext2D;

  return {
    ctx,
    counts: () => ({ saves, restores, fills, strokes }),
  };
}

test('normalizeIconKey and isInlineIconKey resolve built-in tokens case-insensitively', () => {
  for (const key of INLINE_ICON_KEYS) {
    assert.equal(isInlineIconKey(key), true);
    assert.equal(normalizeIconKey(`  ${key.toLowerCase()}  `), key);
  }
  assert.equal(isInlineIconKey('UNKNOWN'), false);
  assert.equal(normalizeIconKey('unknown'), null);
});

test('sanitizeCustomIconKey strips extensions, avoids collisions, and respects length cap', () => {
  assert.equal(sanitizeCustomIconKey('wind-orb.svg'), 'WIND_ORB');
  assert.equal(sanitizeCustomIconKey('atk.svg'), 'C_ATK');

  const existing = new Set(['WIND_ORB', 'WIND_ORB_2']);
  assert.equal(sanitizeCustomIconKey('wind-orb.png', existing), 'WIND_ORB_3');
  assert.ok(sanitizeCustomIconKey('super_long_custom_icon_name_for_cards.svg').length <= 16);
});

test('drawCanvasIcon renders all built-in inline icons cleanly on light and dark backgrounds', () => {
  for (const onDarkBg of [false, true]) {
    for (const key of INLINE_ICON_KEYS) {
      const mock = createCountingCanvasCtx();
      drawCanvasIcon(mock.ctx, key, 24, 24, 18, onDarkBg);
      const { saves, restores, fills, strokes } = mock.counts();
      assert.equal(saves, 1, `${key} (dark=${onDarkBg}) save count`);
      assert.equal(restores, 1, `${key} (dark=${onDarkBg}) restore count`);
      assert.ok(fills + strokes > 0, `${key} (dark=${onDarkBg}) drew geometry`);
    }
  }

  // Invalid inputs are silent no-ops
  const noopMock = createCountingCanvasCtx();
  drawCanvasIcon(noopMock.ctx, 'ATK', 0, 0, 0, false);
  drawCanvasIcon(noopMock.ctx, 'ATK', Number.NaN, 10, 16, false);
  assert.equal(noopMock.counts().saves, 0);
});
