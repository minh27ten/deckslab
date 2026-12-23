import { paintFoilLayersOntoCanvas, renderCardToCanvas } from './cardRenderer';
import { resolveCardFormatSpec } from './presets';
import type { CardState, FoilTiltState } from './types';

const WEBM_MIME_CANDIDATES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
] as const;

export function pickSupportedWebmMimeType(): string | null {
  if (typeof MediaRecorder === 'undefined') {
    return null;
  }
  if (typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'video/webm';
  }
  for (const mime of WEBM_MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Continue trying fallback codecs
    }
  }
  return null;
}

export function computeFoilOrbitTilt(progress01: number): FoilTiltState {
  const clamped = Number.isFinite(progress01) ? progress01 : 0;
  const t = clamped * Math.PI * 2;
  const ry = Math.sin(t) * 16;
  const rx = Math.cos(t) * 9;
  const lx = 50 + (ry / 16) * 34;
  const ly = 50 - (rx / 9) * 30;
  return { rx, ry, lx, ly };
}

function makeEven(n: number, minEven = 2): number {
  const rounded = Math.max(minEven, Math.round(n));
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

function makeEvenFloor(n: number, minEven = 2): number {
  const rounded = Math.max(minEven, Math.floor(n));
  return rounded % 2 === 0 ? rounded : Math.max(minEven, rounded - 1);
}

export function computeShowcaseVideoDims(
  trimW: number,
  trimH: number,
  maxStageDim = 960
): { stageW: number; stageH: number; cardW: number; cardH: number } {
  const safeTrimW = Math.max(64, Number.isFinite(trimW) ? trimW : 750);
  const safeTrimH = Math.max(64, Number.isFinite(trimH) ? trimH : 1050);
  const finiteMax = Number.isFinite(maxStageDim) ? maxStageDim : 960;
  const maxEven = makeEvenFloor(Math.max(240, Math.min(1280, finiteMax)), 240);
  const cardMax = Math.max(48, maxEven - 16);
  const padFactor = 1.28;
  const rawW = safeTrimW * padFactor;
  const rawH = safeTrimH * padFactor;
  const scale = Math.min(1, maxEven / Math.max(rawW, rawH));
  const cardW = Math.min(cardMax, makeEven(safeTrimW * scale, 48));
  const cardH = Math.min(cardMax, makeEven(safeTrimH * scale, 48));
  const padX = Math.max(44, Math.round(cardW * 0.16));
  const padY = Math.max(44, Math.round(cardH * 0.14));
  const stageW = Math.min(maxEven, makeEven(cardW + padX * 2, cardW + 16));
  const stageH = Math.min(maxEven, makeEven(cardH + padY * 2, cardH + 16));
  return { stageW, stageH, cardW, cardH };
}

export interface RecordFoilWebmClipArgs {
  card: CardState;
  customImage: HTMLImageElement | null;
  customFrameImage: HTMLImageElement | null;
  overlayImages: Record<string, HTMLImageElement>;
  customIconImages: Record<string, HTMLImageElement>;
  fontsVersion: number;
  durationSec?: number;
  fps?: number;
  signal?: AbortSignal;
  onProgress?: (pct: number) => void;
}

export interface RecordFoilWebmClipResult {
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
  durationSec: number;
}

function drawDraftingBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  ctx.fillStyle = '#FFF6B3';
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
  ctx.lineWidth = 1;
  const step = 28;
  ctx.beginPath();
  for (let x = step; x < width; x += step) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, height);
  }
  for (let y = step; y < height; y += step) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(width, y + 0.5);
  }
  ctx.stroke();

  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, width - 6, height - 6);
}

function drawProjectedTiltedCard(
  ctx: CanvasRenderingContext2D,
  cardCanvas: HTMLCanvasElement,
  stageW: number,
  stageH: number,
  cardW: number,
  cardH: number,
  tilt: FoilTiltState
): void {
  const cx = stageW * 0.5;
  const cy = stageH * 0.5;
  const yawRad = (tilt.ry * Math.PI) / 180;
  const pitchRad = (tilt.rx * Math.PI) / 180;
  const cosYaw = Math.max(0.65, Math.cos(yawRad));
  const cosPitch = Math.max(0.75, Math.cos(pitchRad));
  const projW = cardW * cosYaw;
  const projH = cardH * cosPitch;
  const skewY = Math.sin(yawRad) * Math.sin(pitchRad) * 0.14;

  // Compute keystone edge heights upfront so drop shadow & edge bevel match the projected trapezoid
  const strips = 24;
  const srcStripW = cardCanvas.width / strips;
  const dstStripW = projW / strips;
  const perspYaw = Math.sin(yawRad) * 0.08;
  const leftScale = Math.max(0.84, 1 + (0.5 / strips - 0.5) * perspYaw * 2);
  const rightScale = Math.max(0.84, 1 + ((strips - 0.5) / strips - 0.5) * perspYaw * 2);
  const leftHalfH = projH * leftScale * 0.5;
  const rightHalfH = projH * rightScale * 0.5;

  const fillKeystone = (pad = 0) => {
    const hw = projW * 0.5 + pad;
    const lh = leftHalfH + pad;
    const rh = rightHalfH + pad;
    ctx.beginPath();
    ctx.moveTo(-hw, -lh);
    ctx.lineTo(hw, -rh);
    ctx.lineTo(hw, rh);
    ctx.lineTo(-hw, lh);
    ctx.closePath();
    ctx.fill();
  };

  // Dynamic hard Neo-Brutalist shadow shifting opposite to tilt
  const shadowX = Math.round(14 - (tilt.ry / 16) * 10);
  const shadowY = Math.round(14 + (tilt.rx / 9) * 8);
  ctx.save();
  ctx.translate(cx + shadowX, cy + shadowY);
  ctx.transform(1, skewY, 0, 1, 0, 0);
  ctx.fillStyle = '#000000';
  fillKeystone(0);
  ctx.restore();

  // Thin dark edge bevel for depth
  const bevelOffsetX = -(tilt.ry / 16) * 5;
  const bevelOffsetY = (tilt.rx / 9) * 4;
  ctx.save();
  ctx.translate(cx + bevelOffsetX, cy + bevelOffsetY);
  ctx.transform(1, skewY, 0, 1, 0, 0);
  ctx.fillStyle = '#141414';
  fillKeystone(2);
  ctx.restore();

  // 24-strip vertical keystone projection for smooth pseudo-3D tilt
  ctx.save();
  ctx.translate(cx, cy);
  ctx.transform(1, skewY, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;

  for (let i = 0; i < strips; i++) {
    const t = (i + 0.5) / strips - 0.5; // -0.5 to +0.5
    const stripScaleH = Math.max(0.84, 1 + t * perspYaw * 2);
    const dx = -projW * 0.5 + i * dstStripW;
    const dh = projH * stripScaleH;
    const dy = -dh * 0.5;
    ctx.drawImage(
      cardCanvas,
      i * srcStripW,
      0,
      srcStripW,
      cardCanvas.height,
      dx,
      dy,
      i < strips - 1 ? dstStripW + 0.65 : dstStripW,
      dh
    );
  }

  // Crisp 3px card outline matching projected keystone edges
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-projW * 0.5, -leftHalfH);
  ctx.lineTo(projW * 0.5, -rightHalfH);
  ctx.lineTo(projW * 0.5, rightHalfH);
  ctx.lineTo(-projW * 0.5, leftHalfH);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function waitFrameDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    let done = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      if (done) return;
      done = true;
      if (timer !== null) clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', finish);
      resolve();
    };
    if (signal) {
      signal.addEventListener('abort', finish, { once: true });
    }
    timer = setTimeout(finish, ms);
  });
}

export async function recordFoilWebmClip({
  card,
  customImage,
  customFrameImage,
  overlayImages,
  customIconImages,
  fontsVersion,
  durationSec = 3.6,
  fps = 30,
  signal,
  onProgress,
}: RecordFoilWebmClipArgs): Promise<RecordFoilWebmClipResult> {
  if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined') {
    throw new Error('WEBM_UNSUPPORTED');
  }
  if (signal?.aborted) {
    throw new Error('WEBM_CANCELLED');
  }
  const safeDurationSec = Number.isFinite(durationSec)
    ? Math.max(0.5, Math.min(30, durationSec))
    : 3.6;
  const safeFps = Number.isFinite(fps) ? Math.max(10, Math.min(60, Math.round(fps))) : 30;
  const mimeType = pickSupportedWebmMimeType();
  if (!mimeType) {
    throw new Error('WEBM_UNSUPPORTED');
  }

  const spec = resolveCardFormatSpec(card.format, card.customSize, card.bleedPreset);
  const { stageW, stageH, cardW, cardH } = computeShowcaseVideoDims(
    spec.trimWidthPx,
    spec.trimHeightPx,
    960
  );

  const stageCanvas = document.createElement('canvas');
  stageCanvas.width = stageW;
  stageCanvas.height = stageH;
  if (typeof stageCanvas.captureStream !== 'function') {
    stageCanvas.width = 0;
    stageCanvas.height = 0;
    throw new Error('WEBM_UNSUPPORTED');
  }

  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = cardW;
  baseCanvas.height = cardH;
  const cardFrameCanvas = document.createElement('canvas');
  cardFrameCanvas.width = cardW;
  cardFrameCanvas.height = cardH;
  const foilScratchCanvas = document.createElement('canvas');
  foilScratchCanvas.width = cardW;
  foilScratchCanvas.height = cardH;

  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;

  try {
    renderCardToCanvas(baseCanvas, card, {
      includeBleed: false,
      clipToSafeArea: true,
      targetWidth: cardW,
      targetHeight: cardH,
      customImage,
      customFrameImage,
      overlayImages,
      customIconImages,
      isExport: true,
      fontsVersion,
    });

    const stageCtx = stageCanvas.getContext('2d');
    const cardFrameCtx = cardFrameCanvas.getContext('2d');
    if (!stageCtx || !cardFrameCtx) {
      throw new Error('CANVAS_CONTEXT_UNAVAILABLE');
    }

    const activeFoilLayers = (card.style.foilLayers ?? []).filter((l) => l.enabled);
    const totalFrames = Math.max(12, Math.round(safeDurationSec * safeFps));
    const frameMs = Math.max(16, Math.round(1000 / safeFps));

    const paintOrbitFrame = (progress01: number) => {
      const tilt = computeFoilOrbitTilt(progress01);
      cardFrameCtx.clearRect(0, 0, cardW, cardH);
      cardFrameCtx.drawImage(baseCanvas, 0, 0);
      if (activeFoilLayers.length > 0) {
        paintFoilLayersOntoCanvas(
          cardFrameCtx,
          activeFoilLayers,
          cardW,
          cardH,
          tilt,
          foilScratchCanvas
        );
      }
      drawDraftingBackdrop(stageCtx, stageW, stageH);
      drawProjectedTiltedCard(stageCtx, cardFrameCanvas, stageW, stageH, cardW, cardH, tilt);
    };

    // Paint initial frame before starting captureStream so frame 0 is never blank
    paintOrbitFrame(0);

    stream = stageCanvas.captureStream(safeFps);
    const chunks: BlobPart[] = [];
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 3_500_000,
    });
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    let recordError: Error | null = null;
    const stoppedPromise = new Promise<void>((resolve, reject) => {
      if (!recorder) {
        resolve();
        return;
      }
      recorder.onstop = () => resolve();
      recorder.onerror = () => {
        recordError = new Error('WEBM_RECORD_FAILED');
        reject(recordError);
      };
    });
    stoppedPromise.catch(() => {});

    recorder.start(100);
    const nowNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const loopStartMs = nowNow();

    for (let f = 0; f < totalFrames; f++) {
      if (signal?.aborted) {
        throw new Error('WEBM_CANCELLED');
      }
      if (recordError) {
        throw recordError;
      }
      paintOrbitFrame(f / totalFrames);

      onProgress?.(Math.min(99, Math.round(((f + 1) / totalFrames) * 100)));
      if (signal?.aborted) {
        throw new Error('WEBM_CANCELLED');
      }
      const remainingMs = Math.max(0, Math.round(loopStartMs + (f + 1) * frameMs - nowNow()));
      // Always yield at least one macrotask so captureStream samples frames and abort/UI progress stay responsive
      await waitFrameDelay(remainingMs, signal);
      if (recordError) {
        throw recordError;
      }
    }

    const shouldAwaitStop = recorder.state === 'recording' || recorder.state === 'paused';
    if (shouldAwaitStop) {
      recorder.stop();
    }
    if (shouldAwaitStop) {
      await new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
          reject(new Error('WEBM_CANCELLED'));
          return;
        }
        let settled = false;
        const onAbort = () => {
          if (settled) return;
          settled = true;
          clearTimeout(stopTimer);
          reject(new Error('WEBM_CANCELLED'));
        };
        const stopTimer = setTimeout(() => {
          if (settled) return;
          settled = true;
          if (signal) signal.removeEventListener('abort', onAbort);
          reject(new Error('WEBM_STOP_TIMEOUT'));
        }, 5000);
        if (signal) {
          signal.addEventListener('abort', onAbort, { once: true });
        }
        stoppedPromise.then(
          () => {
            if (settled) return;
            settled = true;
            clearTimeout(stopTimer);
            if (signal) signal.removeEventListener('abort', onAbort);
            resolve();
          },
          (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(stopTimer);
            if (signal) signal.removeEventListener('abort', onAbort);
            reject(err);
          }
        );
      });
    }

    if (signal?.aborted) {
      throw new Error('WEBM_CANCELLED');
    }

    const blob = new Blob(chunks, { type: mimeType });
    if (blob.size <= 0) {
      throw new Error('WEBM_EMPTY');
    }
    onProgress?.(100);
    return {
      blob,
      mimeType,
      width: stageW,
      height: stageH,
      durationSec: safeDurationSec,
    };
  } finally {
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state === 'recording' || recorder.state === 'paused') {
        try {
          recorder.stop();
        } catch {
          // Ignore stop cleanup errors
        }
      }
    }
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
    }
    baseCanvas.width = 0;
    baseCanvas.height = 0;
    cardFrameCanvas.width = 0;
    cardFrameCanvas.height = 0;
    foilScratchCanvas.width = 0;
    foilScratchCanvas.height = 0;
    stageCanvas.width = 0;
    stageCanvas.height = 0;
  }
}
