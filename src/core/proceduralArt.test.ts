import test from 'node:test';
import assert from 'node:assert/strict';
import { drawProceduralArt } from './proceduralArt';
import type { ProceduralArtId } from './types';

function createMockCtx(): { ctx: CanvasRenderingContext2D; drawCalls: number } {
  let drawCalls = 0;
  const noop = () => {
    drawCalls++;
  };
  const grad = { addColorStop: () => {} };
  const ctx = {
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    closePath: () => {},
    rect: () => {},
    clip: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {},
    ellipse: () => {},
    quadraticCurveTo: () => {},
    bezierCurveTo: () => {},
    fill: noop,
    stroke: noop,
    fillRect: noop,
    strokeRect: noop,
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    setLineDash: () => {},
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    globalAlpha: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
  } as unknown as CanvasRenderingContext2D;
  return {
    ctx,
    get drawCalls() {
      return drawCalls;
    },
  };
}

test('drawProceduralArt renders all ProceduralArtId variants without error and skips invalid bounds', () => {
  const artIds: ProceduralArtId[] = [
    'solar-flare',
    'ironclad-golem',
    'void-breach',
    'zine-obelisk',
  ];
  for (const artId of artIds) {
    const mock = createMockCtx();
    drawProceduralArt(mock.ctx, artId, 10, 20, 400, 300);
    assert.ok(mock.drawCalls > 0, `${artId} should emit canvas draw calls`);
  }

  const invalidMock = createMockCtx();
  drawProceduralArt(invalidMock.ctx, 'solar-flare', 0, 0, 0, 100);
  drawProceduralArt(invalidMock.ctx, 'ironclad-golem', Number.NaN, 0, 100, 100);
  assert.equal(invalidMock.drawCalls, 0);
});
