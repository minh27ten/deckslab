const MAX_DECODE_MS = 10_000;
const MAX_DECODED_CACHE_ENTRIES = 24;
const MAX_DECODED_CACHE_BYTES = 96 * 1024 * 1024;
const MAX_SINGLE_DECODED_CACHE_BYTES = 48 * 1024 * 1024;

interface CachedDecodedImage {
  img: HTMLImageElement;
  bytes: number;
}

const seededDecodedImageCache = new Map<string, CachedDecodedImage>();
let seededCacheTotalBytes = 0;
let cacheGen = 0;
const inFlightDecodes = new Map<string, Promise<HTMLImageElement>>();

function estimateDecodedImageBytes(url: string, img: HTMLImageElement): number {
  const urlBytes = url.length * 2;
  const bitmapBytes = Math.max(0, img.naturalWidth * img.naturalHeight * 4);
  return urlBytes + bitmapBytes;
}

export function clearDecodedImageCache(): void {
  cacheGen++;
  seededDecodedImageCache.clear();
  seededCacheTotalBytes = 0;
}

export function getCachedDecodedImage(url: string): HTMLImageElement | null {
  if (!url) return null;
  const entry = seededDecodedImageCache.get(url);
  if (
    entry &&
    entry.img.complete &&
    entry.img.naturalWidth > 0 &&
    entry.img.naturalHeight > 0
  ) {
    // Refresh LRU position
    seededDecodedImageCache.delete(url);
    seededDecodedImageCache.set(url, entry);
    return entry.img;
  }
  if (entry) {
    seededDecodedImageCache.delete(url);
    seededCacheTotalBytes = Math.max(0, seededCacheTotalBytes - entry.bytes);
  }
  return null;
}

export function seedDecodedImageCache(url: string, img: HTMLImageElement): void {
  if (!url || !img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) return;
  const bytes = estimateDecodedImageBytes(url, img);
  const existing = seededDecodedImageCache.get(url);
  if (existing) {
    seededDecodedImageCache.delete(url);
    seededCacheTotalBytes = Math.max(0, seededCacheTotalBytes - existing.bytes);
  }
  if (bytes > MAX_SINGLE_DECODED_CACHE_BYTES) return;
  while (
    seededDecodedImageCache.size >= MAX_DECODED_CACHE_ENTRIES ||
    (seededDecodedImageCache.size > 0 && seededCacheTotalBytes + bytes > MAX_DECODED_CACHE_BYTES)
  ) {
    const oldestKey = seededDecodedImageCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldestEntry = seededDecodedImageCache.get(oldestKey);
    seededDecodedImageCache.delete(oldestKey);
    if (oldestEntry) {
      seededCacheTotalBytes = Math.max(0, seededCacheTotalBytes - oldestEntry.bytes);
    }
  }
  seededDecodedImageCache.set(url, { img, bytes });
  seededCacheTotalBytes += bytes;
}

export function decodeImageUrl(url: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  if (signal?.aborted) {
    return Promise.reject(new Error('Image decode aborted.'));
  }
  if (!url || !url.trim()) {
    return Promise.reject(new Error('Empty image URL.'));
  }
  const preDecoded = getCachedDecodedImage(url);
  if (preDecoded) {
    return Promise.resolve(preDecoded);
  }

  let shared = inFlightDecodes.get(url);
  if (!shared) {
    const startCacheGen = cacheGen;
    shared = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const cleanup = () => {
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        img.onload = null;
        img.onerror = null;
      };
      timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        img.removeAttribute('src');
        reject(new Error('Image decode timed out.'));
      }, MAX_DECODE_MS);
      img.onload = () => {
        if (settled) return;
        const finishDecode = () => {
          if (settled) return;
          settled = true;
          cleanup();
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            if (startCacheGen === cacheGen) {
              seedDecodedImageCache(url, img);
            }
            resolve(img);
          } else {
            reject(new Error('Image has zero dimensions.'));
          }
        };
        if (img.naturalWidth > 0 && img.naturalHeight > 0 && typeof img.decode === 'function') {
          img.decode().then(finishDecode, finishDecode);
        } else {
          finishDecode();
        }
      };
      img.onerror = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('Invalid or corrupted image data'));
      };
      img.src = url;
    }).finally(() => {
      inFlightDecodes.delete(url);
    });
    inFlightDecodes.set(url, shared);
  }

  if (!signal) {
    return shared;
  }

  return new Promise<HTMLImageElement>((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Image decode aborted.'));
      return;
    }
    let finished = false;
    const onAbort = () => {
      if (finished) return;
      finished = true;
      reject(new Error('Image decode aborted.'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    shared.then(
      (img) => {
        if (finished) return;
        finished = true;
        signal.removeEventListener('abort', onAbort);
        resolve(img);
      },
      (err) => {
        if (finished) return;
        finished = true;
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}
