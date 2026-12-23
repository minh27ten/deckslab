import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMediaTransformToCanvas,
  clampMediaScale,
  computeMediaTransformMatrix,
  computeRotatedAABB,
  normalizeRotationDeg,
  snapRotationDeg,
  stepRotation45,
  stepSnappedRotationDeg,
  transformLocalPoint,
} from './transformUtils';

test('scale, rotation normalization, Shift-snap, and +45° quick cycle helpers', () => {
  assert.equal(clampMediaScale(5), 10);
  assert.equal(clampMediaScale(450), 300);
  assert.equal(clampMediaScale(142.6), 143);
  assert.equal(clampMediaScale(Number.NaN, 100), 100);

  assert.equal(normalizeRotationDeg(-45), 315);
  assert.equal(normalizeRotationDeg(360, { preserve360: true }), 360);
  assert.equal(normalizeRotationDeg(360, { preserve360: false }), 0);
  assert.equal(normalizeRotationDeg(405), 45);
  assert.equal(normalizeRotationDeg(Number.POSITIVE_INFINITY, { fallback: 90 }), 90);

  assert.equal(snapRotationDeg(37), 30);
  assert.equal(snapRotationDeg(38), 45);
  assert.equal(snapRotationDeg(355), 360);
  assert.equal(snapRotationDeg(38, Number.NaN), 45);

  // Full +45° cycle: 0 -> 45 -> 90 -> 135 -> 180 -> 225 -> 270 -> 315 -> 0
  const cycle: number[] = [];
  let deg = 0;
  for (let i = 0; i < 8; i++) {
    deg = stepRotation45(deg);
    cycle.push(deg);
  }
  assert.deepEqual(cycle, [45, 90, 135, 180, 225, 270, 315, 0]);

  // Arbitrary angle jumps forward cleanly and reverse Shift-click steps back cleanly
  assert.equal(stepRotation45(17), 45);
  assert.equal(stepRotation45(315, true), 270);
  assert.equal(stepRotation45(0, true), 315);
  assert.equal(stepRotation45(17, true), 0);
});

test('computeMediaTransformMatrix combines Scale, Rotate, and Flip without overwriting or canceling', () => {
  const scales = [50, 100, 225];
  const rotations = [0, 37, 90, 135, 225, 315];
  const flips: [boolean, boolean][] = [
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ];

  for (const scale of scales) {
    for (const rotation of rotations) {
      for (const [flipX, flipY] of flips) {
        const t = { scale, rotation, flipX, flipY };
        const [a, b, c, d] = computeMediaTransformMatrix(t);
        const s = scale / 100;
        const fx = flipX ? -1 : 1;
        const fy = flipY ? -1 : 1;

        // Column norms strictly preserve uniform scale
        const col1Norm = Math.hypot(a, b);
        const col2Norm = Math.hypot(c, d);
        assert.ok(Math.abs(col1Norm - s) < 1e-9, `col1 norm preserved for s=${scale}`);
        assert.ok(Math.abs(col2Norm - s) < 1e-9, `col2 norm preserved for s=${scale}`);

        // Signed determinant equals fx * fy * s^2 (orientation preserved under any rotation)
        const det = a * d - b * c;
        const expectedDet = fx * fy * s * s;
        assert.ok(
          Math.abs(det - expectedDet) < 1e-9,
          `det=${det} expected=${expectedDet} for rot=${rotation} flip=${flipX},${flipY}`
        );
      }
    }
  }

  // FlipX + 90° rotation maps local (+10, +4) to (-4, -10) cleanly (flip before rotate around center)
  const pt = transformLocalPoint(10, 4, { scale: 100, rotation: 90, flipX: true, flipY: false });
  assert.ok(Math.abs(pt.x - -4) < 1e-9);
  assert.ok(Math.abs(pt.y - -10) < 1e-9);

  // applyMediaTransformToCanvas issues translate -> rotate -> scale in strict composition order
  const calls: string[] = [];
  const mockCtx = {
    translate: (x: number, y: number) => calls.push(`T(${x},${y})`),
    rotate: (r: number) => calls.push(`R(${r.toFixed(4)})`),
    scale: (sx: number, sy: number) => calls.push(`S(${sx},${sy})`),
  } as unknown as CanvasRenderingContext2D;
  applyMediaTransformToCanvas(mockCtx, 120, 240, {
    scale: 150,
    rotation: 45,
    flipX: true,
    flipY: false,
  });
  assert.deepEqual(calls, [
    'T(120,240)',
    `R(${((45 * Math.PI) / 180).toFixed(4)})`,
    'S(-1.5,1.5)',
  ]);
});

test('computeRotatedAABB expands bounds tightly at rotated angles', () => {
  const base = { x: 100, y: 200, w: 200, h: 100 };
  assert.deepEqual(computeRotatedAABB(base, 0), base);

  const rot90 = computeRotatedAABB(base, 90);
  assert.ok(Math.abs(rot90.w - 100) < 1e-9);
  assert.ok(Math.abs(rot90.h - 200) < 1e-9);
  assert.ok(Math.abs(rot90.x + rot90.w * 0.5 - 200) < 1e-9);
  assert.ok(Math.abs(rot90.y + rot90.h * 0.5 - 250) < 1e-9);

  const rot45 = computeRotatedAABB({ x: 0, y: 0, w: 100, h: 100 }, 45);
  const expectedSide = 100 * Math.SQRT2;
  assert.ok(Math.abs(rot45.w - expectedSide) < 1e-6);
  assert.ok(Math.abs(rot45.h - expectedSide) < 1e-6);
});

test('v0.15 stepSnappedRotationDeg wraps 0 -> 345 cleanly and avoids 360 dead-zone', () => {
  assert.equal(stepSnappedRotationDeg(0, -15), 345);
  assert.equal(stepSnappedRotationDeg(360, -15), 345);
  assert.equal(stepSnappedRotationDeg(345, 15), 0);
  assert.equal(stepSnappedRotationDeg(0, 15), 15);
  assert.equal(stepSnappedRotationDeg(17, 15), 30);
});

test('v1.0 stepSnappedRotationDeg steps strictly toward delta direction and wraps 360 cleanly', () => {
  assert.equal(stepSnappedRotationDeg(17, -15), 15);
  assert.equal(stepSnappedRotationDeg(30, -15), 15);
  assert.equal(stepSnappedRotationDeg(17, 15), 30);
  assert.equal(stepSnappedRotationDeg(360, 15), 15);
  assert.equal(stepSnappedRotationDeg(14, -15), 0);
});
