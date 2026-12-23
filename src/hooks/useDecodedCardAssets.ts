import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  clearDecodedImageCache,
  decodeImageUrl,
  getCachedDecodedImage,
  seedDecodedImageCache,
} from '../core/imageCache';
import type { CardState } from '../core/types';

const EMPTY_STRING_SET: ReadonlySet<string> = new Set();

export {
  clearDecodedImageCache,
  decodeImageUrl,
  getCachedDecodedImage,
  seedDecodedImageCache,
};

function updateSetIfChanged(
  setter: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>,
  keys: readonly string[]
): void {
  setter((prev) => {
    if (keys.length === 0) return prev.size === 0 ? prev : EMPTY_STRING_SET;
    if (prev.size === keys.length && keys.every((k) => prev.has(k))) return prev;
    return new Set(keys);
  });
}

function isDecodeAbortError(err: unknown): boolean {
  if (!(err instanceof Error) && !(typeof DOMException !== 'undefined' && err instanceof DOMException)) {
    return false;
  }
  return err.name === 'AbortError' || err.message === 'Image decode aborted.';
}

export interface DecodedImageEntry {
  url: string;
  img: HTMLImageElement;
}

export function useDecodedCardAssets(
  card: CardState,
  showNotice: (kind: 'ok' | 'err', text: string) => void
) {
  const [customImage, setCustomImage] = useState<HTMLImageElement | null>(null);
  const customImageUrlRef = useRef<string | null>(null);
  const customImageEntryRef = useRef<DecodedImageEntry | null>(null);
  const [customFrameImage, setCustomFrameImage] = useState<HTMLImageElement | null>(null);
  const customFrameUrlRef = useRef<string | null>(null);
  const customFrameEntryRef = useRef<DecodedImageEntry | null>(null);
  const [overlayImages, setOverlayImages] = useState<Record<string, HTMLImageElement>>({});
  const overlayUrlMapRef = useRef<Record<string, string>>(Object.create(null));
  const overlayEntriesRef = useRef<Record<string, DecodedImageEntry>>(Object.create(null));
  const failedOverlayUrlMapRef = useRef<Record<string, string>>(Object.create(null));
  const [failedOverlayIds, setFailedOverlayIds] = useState<ReadonlySet<string>>(() => new Set());
  const [customIconImages, setCustomIconImages] = useState<Record<string, HTMLImageElement>>({});
  const customIconUrlMapRef = useRef<Record<string, string>>(Object.create(null));
  const customIconEntriesRef = useRef<Record<string, DecodedImageEntry>>(Object.create(null));
  const failedIconUrlMapRef = useRef<Record<string, string>>(Object.create(null));
  const [failedIconKeys, setFailedIconKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [retryTick, setRetryTick] = useState(0);
  const [artworkDecodeState, setArtworkDecodeState] = useState<
    'idle' | 'loading' | 'ready' | 'error'
  >('idle');
  const [frameDecodeState, setFrameDecodeState] = useState<
    'idle' | 'loading' | 'ready' | 'error'
  >('idle');

  const retryFailedAssets = useCallback(() => {
    failedOverlayUrlMapRef.current = Object.create(null);
    failedIconUrlMapRef.current = Object.create(null);
    setFailedOverlayIds(EMPTY_STRING_SET);
    setFailedIconKeys(EMPTY_STRING_SET);
    setRetryTick((t) => t + 1);
  }, []);

  const latestOverlaysRef = useRef(card.overlays);
  latestOverlaysRef.current = card.overlays;
  const latestCustomIconsRef = useRef(card.customIcons);
  latestCustomIconsRef.current = card.customIcons;
  const urlTokenMapRef = useRef<Map<string, number>>(new Map());
  const nextUrlTokenRef = useRef(1);
  const getUrlToken = useCallback((url: string): number => {
    const existing = urlTokenMapRef.current.get(url);
    if (existing !== undefined) return existing;
    const tok = nextUrlTokenRef.current++;
    urlTokenMapRef.current.set(url, tok);
    return tok;
  }, []);

  useEffect(() => {
    const activeUrls = new Set<string>();
    if (card.artwork.customDataUrl) activeUrls.add(card.artwork.customDataUrl);
    if (card.customFrame?.dataUrl) activeUrls.add(card.customFrame.dataUrl);
    for (const ov of card.overlays ?? []) activeUrls.add(ov.dataUrl);
    for (const ic of card.customIcons ?? []) activeUrls.add(ic.dataUrl);
    for (const cachedUrl of urlTokenMapRef.current.keys()) {
      if (!activeUrls.has(cachedUrl)) {
        urlTokenMapRef.current.delete(cachedUrl);
      }
    }
  }, [card.artwork.customDataUrl, card.customFrame?.dataUrl, card.overlays, card.customIcons]);

  // Hydrate primary custom artwork
  useEffect(() => {
    const dataUrl = card.artwork.customDataUrl;
    if (card.artwork.mode !== 'custom' || !dataUrl) {
      customImageUrlRef.current = null;
      customImageEntryRef.current = null;
      setCustomImage(null);
      setArtworkDecodeState('idle');
      return;
    }
    if (customImageUrlRef.current === dataUrl && customImageEntryRef.current?.url === dataUrl) {
      setArtworkDecodeState('ready');
      return;
    }
    const cached = getCachedDecodedImage(dataUrl);
    if (cached) {
      customImageUrlRef.current = dataUrl;
      customImageEntryRef.current = { url: dataUrl, img: cached };
      setCustomImage(cached);
      setArtworkDecodeState('ready');
      return;
    }

    let cancelled = false;
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    customImageUrlRef.current = null;
    customImageEntryRef.current = null;
    setCustomImage(null);
    setArtworkDecodeState('loading');

    decodeImageUrl(dataUrl, ac?.signal)
      .then((img) => {
        if (!cancelled) {
          customImageUrlRef.current = dataUrl;
          customImageEntryRef.current = { url: dataUrl, img };
          setCustomImage(img);
          setArtworkDecodeState('ready');
        }
      })
      .catch((err) => {
        if (!cancelled && !isDecodeAbortError(err)) {
          customImageUrlRef.current = null;
          customImageEntryRef.current = null;
          setCustomImage(null);
          setArtworkDecodeState('error');
          const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
          showNotice('err', `Could not decode uploaded artwork image${detail}.`);
        }
      });

    return () => {
      cancelled = true;
      ac?.abort();
    };
  }, [card.artwork.mode, card.artwork.customDataUrl, retryTick, showNotice]);

  // Hydrate custom card frame image
  useEffect(() => {
    const frameUrl = card.customFrame?.dataUrl;
    if (!card.customFrame?.enabled || !frameUrl) {
      customFrameUrlRef.current = null;
      customFrameEntryRef.current = null;
      setCustomFrameImage(null);
      setFrameDecodeState('idle');
      return;
    }
    if (customFrameUrlRef.current === frameUrl && customFrameEntryRef.current?.url === frameUrl) {
      setFrameDecodeState('ready');
      return;
    }
    const cached = getCachedDecodedImage(frameUrl);
    if (cached) {
      customFrameUrlRef.current = frameUrl;
      customFrameEntryRef.current = { url: frameUrl, img: cached };
      setCustomFrameImage(cached);
      setFrameDecodeState('ready');
      return;
    }
    let cancelled = false;
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    customFrameUrlRef.current = null;
    customFrameEntryRef.current = null;
    setCustomFrameImage(null);
    setFrameDecodeState('loading');
    decodeImageUrl(frameUrl, ac?.signal)
      .then((img) => {
        if (!cancelled) {
          customFrameUrlRef.current = frameUrl;
          customFrameEntryRef.current = { url: frameUrl, img };
          setCustomFrameImage(img);
          setFrameDecodeState('ready');
        }
      })
      .catch((err) => {
        if (!cancelled && !isDecodeAbortError(err)) {
          customFrameUrlRef.current = null;
          customFrameEntryRef.current = null;
          setCustomFrameImage(null);
          setFrameDecodeState('error');
          const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
          showNotice('err', `Could not decode custom frame image${detail}.`);
        }
      });
    return () => {
      cancelled = true;
      ac?.abort();
    };
  }, [card.customFrame?.enabled, card.customFrame?.dataUrl, retryTick, showNotice]);

  const overlayUrlSig = useMemo(
    () =>
      (card.overlays ?? [])
        .map((ov) => `${JSON.stringify(ov.id)}:${getUrlToken(ov.dataUrl)}`)
        .sort()
        .join('|'),
    [card.overlays, getUrlToken]
  );

  const overlayDecodeControllersRef = useRef<
    Map<string, { url: string; retryTick: number; ac: AbortController }>
  >(new Map());

  useEffect(() => {
    const controllers = overlayDecodeControllersRef.current;
    return () => {
      for (const entry of controllers.values()) {
        entry.ac.abort();
      }
      controllers.clear();
    };
  }, []);

  // Hydrate composite overlay images with per-item AbortControllers so editing one never restarts others
  useEffect(() => {
    const overlays = latestOverlaysRef.current ?? [];
    const activeMap = new Map(overlays.map((o) => [o.id, o.dataUrl]));
    const controllers = overlayDecodeControllersRef.current;

    for (const [id, ctrlEntry] of controllers.entries()) {
      const expectedUrl = activeMap.get(id);
      if (!expectedUrl || ctrlEntry.url !== expectedUrl || ctrlEntry.retryTick !== retryTick) {
        ctrlEntry.ac.abort();
        controllers.delete(id);
      }
    }

    for (const id of Object.keys(overlayUrlMapRef.current)) {
      const expectedUrl = activeMap.get(id);
      if (!expectedUrl || overlayUrlMapRef.current[id] !== expectedUrl) {
        delete overlayUrlMapRef.current[id];
        delete overlayEntriesRef.current[id];
      }
    }
    for (const id of Object.keys(failedOverlayUrlMapRef.current)) {
      const expectedUrl = activeMap.get(id);
      if (!expectedUrl || failedOverlayUrlMapRef.current[id] !== expectedUrl) {
        delete failedOverlayUrlMapRef.current[id];
      }
    }

    const immediateCached: Record<string, HTMLImageElement> = Object.create(null);
    let hasImmediateCached = false;
    for (const ov of overlays) {
      if (overlayUrlMapRef.current[ov.id] === ov.dataUrl) continue;
      if (failedOverlayUrlMapRef.current[ov.id] === ov.dataUrl) continue;
      const cached = getCachedDecodedImage(ov.dataUrl);
      if (cached) {
        overlayUrlMapRef.current[ov.id] = ov.dataUrl;
        overlayEntriesRef.current[ov.id] = { url: ov.dataUrl, img: cached };
        delete failedOverlayUrlMapRef.current[ov.id];
        immediateCached[ov.id] = cached;
        hasImmediateCached = true;
      }
    }
    updateSetIfChanged(setFailedOverlayIds, Object.keys(failedOverlayUrlMapRef.current));

    setOverlayImages((prev) => {
      let changed = hasImmediateCached;
      const next: Record<string, HTMLImageElement> = {};
      for (const [id, img] of Object.entries(prev)) {
        const expectedUrl = activeMap.get(id);
        if (expectedUrl && overlayUrlMapRef.current[id] === expectedUrl) {
          next[id] = img;
        } else {
          changed = true;
        }
      }
      if (hasImmediateCached) {
        Object.assign(next, immediateCached);
      }
      return changed ? next : prev;
    });

    for (const ov of overlays) {
      if (overlayUrlMapRef.current[ov.id] === ov.dataUrl) continue;
      if (failedOverlayUrlMapRef.current[ov.id] === ov.dataUrl) continue;
      if (controllers.has(ov.id)) continue;
      const targetUrl = ov.dataUrl;
      const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
      if (ac) {
        controllers.set(ov.id, { url: targetUrl, retryTick, ac });
      }
      decodeImageUrl(targetUrl, ac?.signal)
        .then((img) => {
          const cur = controllers.get(ov.id);
          if (ac && (!cur || cur.ac !== ac)) return;
          controllers.delete(ov.id);
          if (latestOverlaysRef.current?.find((o) => o.id === ov.id)?.dataUrl !== targetUrl) return;
          overlayUrlMapRef.current[ov.id] = targetUrl;
          overlayEntriesRef.current[ov.id] = { url: targetUrl, img };
          delete failedOverlayUrlMapRef.current[ov.id];
          updateSetIfChanged(setFailedOverlayIds, Object.keys(failedOverlayUrlMapRef.current));
          setOverlayImages((prev) => {
            const next = Object.assign(Object.create(null) as Record<string, HTMLImageElement>, prev);
            next[ov.id] = img;
            return next;
          });
        })
        .catch((err) => {
          const cur = controllers.get(ov.id);
          if (ac && (!cur || cur.ac !== ac)) return;
          controllers.delete(ov.id);
          if (isDecodeAbortError(err)) return;
          if (latestOverlaysRef.current?.find((o) => o.id === ov.id)?.dataUrl !== targetUrl) return;
          delete overlayUrlMapRef.current[ov.id];
          delete overlayEntriesRef.current[ov.id];
          if (failedOverlayUrlMapRef.current[ov.id] !== targetUrl) {
            failedOverlayUrlMapRef.current[ov.id] = targetUrl;
            updateSetIfChanged(setFailedOverlayIds, Object.keys(failedOverlayUrlMapRef.current));
            const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
            showNotice('err', `Could not decode composite overlay "${ov.name}"${detail}.`);
          }
        });
    }
  }, [overlayUrlSig, retryTick, showNotice]);

  const customIconUrlSig = useMemo(
    () =>
      (card.customIcons ?? [])
        .map((ic) => `${JSON.stringify(ic.key.toUpperCase())}:${getUrlToken(ic.dataUrl)}`)
        .sort()
        .join('|'),
    [card.customIcons, getUrlToken]
  );

  const iconDecodeControllersRef = useRef<
    Map<string, { url: string; retryTick: number; ac: AbortController }>
  >(new Map());

  useEffect(() => {
    const controllers = iconDecodeControllersRef.current;
    return () => {
      for (const entry of controllers.values()) {
        entry.ac.abort();
      }
      controllers.clear();
    };
  }, []);

  // Hydrate custom vector/raster inline icon images with per-key AbortControllers
  useEffect(() => {
    const icons = latestCustomIconsRef.current ?? [];
    const activeMap = new Map(icons.map((ic) => [ic.key.toUpperCase(), ic.dataUrl]));
    const controllers = iconDecodeControllersRef.current;

    for (const [k, ctrlEntry] of controllers.entries()) {
      const expectedUrl = activeMap.get(k);
      if (!expectedUrl || ctrlEntry.url !== expectedUrl || ctrlEntry.retryTick !== retryTick) {
        ctrlEntry.ac.abort();
        controllers.delete(k);
      }
    }

    for (const key of Object.keys(customIconUrlMapRef.current)) {
      const expectedUrl = activeMap.get(key);
      if (!expectedUrl || customIconUrlMapRef.current[key] !== expectedUrl) {
        delete customIconUrlMapRef.current[key];
        delete customIconEntriesRef.current[key];
      }
    }
    for (const key of Object.keys(failedIconUrlMapRef.current)) {
      const expectedUrl = activeMap.get(key);
      if (!expectedUrl || failedIconUrlMapRef.current[key] !== expectedUrl) {
        delete failedIconUrlMapRef.current[key];
      }
    }

    const immediateCached: Record<string, HTMLImageElement> = Object.create(null);
    let hasImmediateCached = false;
    for (const ic of icons) {
      const k = ic.key.toUpperCase();
      if (customIconUrlMapRef.current[k] === ic.dataUrl) continue;
      if (failedIconUrlMapRef.current[k] === ic.dataUrl) continue;
      const cached = getCachedDecodedImage(ic.dataUrl);
      if (cached) {
        customIconUrlMapRef.current[k] = ic.dataUrl;
        customIconEntriesRef.current[k] = { url: ic.dataUrl, img: cached };
        delete failedIconUrlMapRef.current[k];
        immediateCached[k] = cached;
        hasImmediateCached = true;
      }
    }
    updateSetIfChanged(setFailedIconKeys, Object.keys(failedIconUrlMapRef.current));

    setCustomIconImages((prev) => {
      let changed = hasImmediateCached;
      const next: Record<string, HTMLImageElement> = {};
      for (const [key, img] of Object.entries(prev)) {
        const expectedUrl = activeMap.get(key);
        if (expectedUrl && customIconUrlMapRef.current[key] === expectedUrl) {
          next[key] = img;
        } else {
          changed = true;
        }
      }
      if (hasImmediateCached) {
        Object.assign(next, immediateCached);
      }
      return changed ? next : prev;
    });

    for (const ic of icons) {
      const k = ic.key.toUpperCase();
      if (customIconUrlMapRef.current[k] === ic.dataUrl) continue;
      if (failedIconUrlMapRef.current[k] === ic.dataUrl) continue;
      if (controllers.has(k)) continue;
      const targetUrl = ic.dataUrl;
      const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
      if (ac) {
        controllers.set(k, { url: targetUrl, retryTick, ac });
      }
      decodeImageUrl(targetUrl, ac?.signal)
        .then((img) => {
          const cur = controllers.get(k);
          if (ac && (!cur || cur.ac !== ac)) return;
          controllers.delete(k);
          if (
            latestCustomIconsRef.current?.find((item) => item.key.toUpperCase() === k)?.dataUrl !==
            targetUrl
          ) {
            return;
          }
          customIconUrlMapRef.current[k] = targetUrl;
          customIconEntriesRef.current[k] = { url: targetUrl, img };
          delete failedIconUrlMapRef.current[k];
          updateSetIfChanged(setFailedIconKeys, Object.keys(failedIconUrlMapRef.current));
          setCustomIconImages((prev) => ({ ...prev, [k]: img }));
        })
        .catch((err) => {
          const cur = controllers.get(k);
          if (ac && (!cur || cur.ac !== ac)) return;
          controllers.delete(k);
          if (isDecodeAbortError(err)) return;
          if (
            latestCustomIconsRef.current?.find((item) => item.key.toUpperCase() === k)?.dataUrl !==
            targetUrl
          ) {
            return;
          }
          delete customIconUrlMapRef.current[k];
          delete customIconEntriesRef.current[k];
          if (failedIconUrlMapRef.current[k] !== targetUrl) {
            failedIconUrlMapRef.current[k] = targetUrl;
            updateSetIfChanged(setFailedIconKeys, Object.keys(failedIconUrlMapRef.current));
            const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
            showNotice('err', `Could not decode custom icon {${k}}${detail}.`);
          }
        });
    }
  }, [customIconUrlSig, retryTick, showNotice]);

  return {
    customImage,
    customImageUrlRef,
    customImageEntryRef,
    customFrameImage,
    customFrameUrlRef,
    customFrameEntryRef,
    overlayImages,
    overlayUrlMapRef,
    overlayEntriesRef,
    failedOverlayIds,
    customIconImages,
    customIconUrlMapRef,
    customIconEntriesRef,
    failedIconKeys,
    retryFailedAssets,
    artworkDecodeState,
    frameDecodeState,
    customIconUrlSig,
  };
}
