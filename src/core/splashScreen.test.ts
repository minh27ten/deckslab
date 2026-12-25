import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeSplashSchedule,
  formatSplashBadge,
  initBootSplash,
  SPLASH_TIMING,
} from './splashScreen.ts';

test('computeSplashSchedule completes quickly (<= 250ms) with faster reduced-motion exit', () => {
  const normal = computeSplashSchedule(false);
  assert.equal(normal.readyAtMs, SPLASH_TIMING.readyAtMs);
  assert.equal(normal.minVisibleMs, SPLASH_TIMING.minVisibleMs);
  assert.equal(normal.fadeOutMs, SPLASH_TIMING.fadeOutMs);
  assert.ok(normal.totalMs <= 250);
  assert.ok(normal.readyAtMs < normal.minVisibleMs);

  const reduced = computeSplashSchedule(true);
  assert.ok(reduced.totalMs <= 120);
  assert.ok(reduced.readyAtMs < reduced.minVisibleMs);
});

test('formatSplashBadge formats clean neutral edition badges', () => {
  assert.equal(formatSplashBadge('1.3.7', false), 'v1.3.7 MINI');
  assert.equal(formatSplashBadge('v1.3.7', true), 'v1.3.7 PRO');
  assert.equal(formatSplashBadge('  ', false), 'v0.0.0 MINI');
});

test('initBootSplash is safe without DOM globals', () => {
  const handle = initBootSplash({ badgeText: 'v1.3.7 MINI' });
  assert.equal(handle.isDismissed(), true);
  handle.dismiss();
  assert.equal(handle.isDismissed(), true);
});
