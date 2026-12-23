import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFoilOrbitTilt,
  computeShowcaseVideoDims,
  pickSupportedWebmMimeType,
  recordFoilWebmClip,
} from './foilVideoExporter';
import { createBlankCard } from './sampleCards';

test('v1.2 foilVideoExporter computes smooth periodic turntable tilt angles', () => {
  const t0 = computeFoilOrbitTilt(0);
  const tHalf = computeFoilOrbitTilt(0.5);
  const tQuarter = computeFoilOrbitTilt(0.25);
  const tEnd = computeFoilOrbitTilt(1);
  const tNaN = computeFoilOrbitTilt(Number.NaN);

  assert.ok(Math.abs(t0.ry) < 1e-6);
  assert.ok(t0.rx > 8.9);
  assert.ok(Math.abs(tHalf.ry) < 1e-6);
  assert.ok(tHalf.rx < -8.9);
  assert.ok(tQuarter.ry > 15.9);
  assert.ok(Math.abs(tEnd.rx - t0.rx) < 1e-6);
  assert.ok(Math.abs(tEnd.ry - t0.ry) < 1e-6);
  assert.deepEqual(tNaN, t0);
});

test('v1.2 foilVideoExporter computes even showcase video dims bounded by maxStageDim', () => {
  const poker = computeShowcaseVideoDims(750, 1050, 960);
  assert.equal(poker.stageW % 2, 0);
  assert.equal(poker.stageH % 2, 0);
  assert.equal(poker.cardW % 2, 0);
  assert.equal(poker.cardH % 2, 0);
  assert.ok(poker.stageW <= 960);
  assert.ok(poker.stageH <= 960);
  assert.ok(poker.cardW < poker.stageW);
  assert.ok(poker.cardH < poker.stageH);

  const landscape = computeShowcaseVideoDims(1800, 900, 720);
  assert.equal(landscape.stageW % 2, 0);
  assert.equal(landscape.stageH % 2, 0);
  assert.ok(landscape.stageW <= 720);
  assert.ok(landscape.stageH <= 720);
});

test('v1.2 foilVideoExporter pickSupportedWebmMimeType fails safely in Node runtime', () => {
  assert.equal(pickSupportedWebmMimeType(), null);
});

test('v1.3.4 M14: computeShowcaseVideoDims enforces odd-limit floor & recordFoilWebmClip aborts before canvas alloc', async () => {
  const oddMax = computeShowcaseVideoDims(750, 1050, 241);
  assert.equal(oddMax.stageW % 2, 0);
  assert.equal(oddMax.stageH % 2, 0);
  assert.ok(oddMax.stageW <= 240);
  assert.ok(oddMax.stageH <= 240);

  // Even without DOM MediaRecorder, aborted signal before call must not leak or throw unhandled
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    () =>
      recordFoilWebmClip({
        card: createBlankCard('tcg', 'poker'),
        customImage: null,
        customFrameImage: null,
        overlayImages: {},
        customIconImages: {},
        fontsVersion: 0,
        signal: ac.signal,
      }),
    /WEBM_(UNSUPPORTED|CANCELLED)/
  );
});
