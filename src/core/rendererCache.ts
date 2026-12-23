import type { RichTextLayout } from './markupParser';

export const MAX_CACHE_ENTRIES = 8;
export const MAX_BG_CACHE_BYTES = 48 * 1024 * 1024;
export const MAX_TEXT_LAYOUT_CACHE = 16;

export const backgroundCache = new Map<string, HTMLCanvasElement>();
export const proceduralCache = new Map<string, HTMLCanvasElement>();
export const textLayoutCache = new Map<string, RichTextLayout>();
let sharedMeasureCtx: CanvasRenderingContext2D | null = null;

export function safeDrawImage(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  dx: number,
  dy: number,
  dw: number,
  dh: number
): void {
  try {
    ctx.drawImage(image, dx, dy, dw, dh);
  } catch {
    // Skip corrupt/unrasterizable image sources rather than aborting remaining card layers
  }
}

export function getMeasureContext(): CanvasRenderingContext2D | null {
  if (sharedMeasureCtx) return sharedMeasureCtx;
  if (typeof document === 'undefined') return null;
  const scratch = document.createElement('canvas');
  scratch.width = 16;
  scratch.height = 16;
  sharedMeasureCtx = scratch.getContext('2d');
  return sharedMeasureCtx;
}

export function evictCanvasEntry(cache: Map<string, HTMLCanvasElement>, key: string): void {
  const val = cache.get(key);
  if (val && typeof HTMLCanvasElement !== 'undefined' && val instanceof HTMLCanvasElement) {
    val.width = 0;
    val.height = 0;
  }
  cache.delete(key);
}

export function setBoundedCache<T>(
  cache: Map<string, T>,
  key: string,
  value: T,
  limit = MAX_CACHE_ENTRIES,
  maxBytes?: number
): void {
  if (cache.has(key)) {
    const existingVal = cache.get(key);
    if (
      existingVal &&
      existingVal !== value &&
      typeof HTMLCanvasElement !== 'undefined' &&
      existingVal instanceof HTMLCanvasElement
    ) {
      existingVal.width = 0;
      existingVal.height = 0;
    }
    cache.delete(key);
  } else if (cache.size >= limit) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldestVal = cache.get(oldestKey);
      if (
        oldestVal &&
        typeof HTMLCanvasElement !== 'undefined' &&
        oldestVal instanceof HTMLCanvasElement
      ) {
        oldestVal.width = 0;
        oldestVal.height = 0;
      }
      cache.delete(oldestKey);
    }
  }
  cache.set(key, value);

  if (maxBytes && typeof HTMLCanvasElement !== 'undefined') {
    const canvasCache = cache as unknown as Map<string, HTMLCanvasElement>;
    let totalBytes = 0;
    for (const c of canvasCache.values()) {
      if (c instanceof HTMLCanvasElement) {
        totalBytes += c.width * c.height * 4;
      }
    }
    while (totalBytes > maxBytes && canvasCache.size > 1) {
      const oldestKey = canvasCache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = canvasCache.get(oldestKey);
      const bytes = oldest instanceof HTMLCanvasElement ? oldest.width * oldest.height * 4 : 0;
      evictCanvasEntry(canvasCache, oldestKey);
      totalBytes -= bytes;
    }
  }
}

export function clearRendererCaches(): void {
  for (const c of backgroundCache.values()) {
    c.width = 0;
    c.height = 0;
  }
  for (const c of proceduralCache.values()) {
    c.width = 0;
    c.height = 0;
  }
  backgroundCache.clear();
  proceduralCache.clear();
  textLayoutCache.clear();
}

export function getProceduralCacheStats(): { entries: number; bytes: number } {
  let bytes = 0;
  for (const c of proceduralCache.values()) {
    bytes += c.width * c.height * 4;
  }
  return { entries: proceduralCache.size, bytes };
}
