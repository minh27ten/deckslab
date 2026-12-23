import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import {
  canvasToBlob,
  extractInlineIconKeys,
  preloadFontPairing,
  triggerDownloadBlob,
} from '../core/browserUtils';
import { renderCardToCanvas, renderFoilSnapshotToCanvas } from '../core/cardRenderer';
import { recordFoilWebmClip } from '../core/foilVideoExporter';
import { decodeImageUrl } from '../core/imageCache';
import { injectPngDpi } from '../core/pngDpi';
import { getExportPixelDimensions, slugifyFilename } from '../core/presets';
import type {
  CardState,
  FoilTiltState,
  LayerId,
} from '../core/types';
import { type DecodedImageEntry } from './useDecodedCardAssets';

export { preloadFontPairing, triggerDownloadBlob };

interface UseCardExportersArgs {
  latestCardRef: MutableRefObject<CardState>;
  includeBleed: boolean;
  fontsReadyTick: number;
  customImageEntryRef: MutableRefObject<DecodedImageEntry | null>;
  customFrameEntryRef: MutableRefObject<DecodedImageEntry | null>;
  overlayEntriesRef: MutableRefObject<Record<string, DecodedImageEntry>>;
  customIconEntriesRef: MutableRefObject<Record<string, DecodedImageEntry>>;
  showNotice: (kind: 'ok' | 'err', text: string) => void;
}

function isSecurityDomError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'SecurityError';
}

export function useCardExporters({
  latestCardRef,
  includeBleed,
  fontsReadyTick,
  customImageEntryRef,
  customFrameEntryRef,
  overlayEntriesRef,
  customIconEntriesRef,
  showNotice,
}: UseCardExportersArgs) {
  const [isExporting, setIsExporting] = useState(false);
  const [videoExportProgress, setVideoExportProgress] = useState<number | null>(null);
  const exportingRef = useRef(false);
  const activeExportAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      activeExportAbortRef.current?.abort();
      activeExportAbortRef.current = null;
    };
  }, []);

  const resolveExportAssets = useCallback(
    async (
      activeCard: CardState,
      isCancelled?: () => boolean,
      signal?: AbortSignal
    ): Promise<{
      resolvedImage: HTMLImageElement | null;
      resolvedFrame: HTMLImageElement | null;
      resolvedOverlays: Record<string, HTMLImageElement>;
      resolvedCustomIcons: Record<string, HTMLImageElement>;
      missingCount: number;
      ok: boolean;
    }> => {
      const emptyResult = (missingCount = 0) => ({
        resolvedImage: null,
        resolvedFrame: null,
        resolvedOverlays: {},
        resolvedCustomIcons: {},
        missingCount,
        ok: false,
      });

      const isLayerVisible = (id: LayerId): boolean =>
        activeCard.layers.find((l) => l.id === id)?.visible ?? true;

      const fontPromise = (async () => {
        let fontTimer: ReturnType<typeof setTimeout> | null = null;
        let onFontAbort: (() => void) | null = null;
        const races: Promise<unknown>[] = [
          Promise.allSettled([
            preloadFontPairing(activeCard.style.fontPairing, activeCard.customFonts),
            typeof document !== 'undefined' && 'fonts' in document
              ? document.fonts.ready
              : Promise.resolve(),
          ]),
          new Promise<void>((resolve) => {
            fontTimer = setTimeout(resolve, 1500);
          }),
        ];
        if (signal) {
          races.push(
            new Promise<void>((resolve) => {
              if (signal.aborted) {
                resolve();
                return;
              }
              onFontAbort = () => resolve();
              signal.addEventListener('abort', onFontAbort, { once: true });
            })
          );
        }
        try {
          await Promise.race(races).catch(() => {});
        } finally {
          if (fontTimer !== null) clearTimeout(fontTimer);
          if (onFontAbort && signal) signal.removeEventListener('abort', onFontAbort);
        }
      })();

      let missingCount = 0;
      let artworkFailed = false;

      const artPromise = (async (): Promise<HTMLImageElement | null> => {
        const artEntry = customImageEntryRef.current;
        let resolvedImage =
          artEntry && artEntry.url === activeCard.artwork.customDataUrl ? artEntry.img : null;
        if (
          isLayerVisible('artwork') &&
          activeCard.artwork.mode === 'custom' &&
          activeCard.artwork.customDataUrl
        ) {
          if (
            !resolvedImage ||
            !resolvedImage.complete ||
            resolvedImage.naturalWidth <= 0 ||
            resolvedImage.naturalHeight <= 0
          ) {
            try {
              resolvedImage = await decodeImageUrl(activeCard.artwork.customDataUrl, signal);
            } catch {
              if (!isCancelled?.() && !signal?.aborted) {
                artworkFailed = true;
              }
              return null;
            }
          }
          return resolvedImage;
        }
        return null;
      })();

      const framePromise = (async (): Promise<HTMLImageElement | null> => {
        const frameEntry = customFrameEntryRef.current;
        let resolvedFrame =
          frameEntry && frameEntry.url === activeCard.customFrame.dataUrl ? frameEntry.img : null;
        if (
          isLayerVisible('frame') &&
          activeCard.customFrame.enabled &&
          activeCard.customFrame.dataUrl
        ) {
          if (
            !resolvedFrame ||
            !resolvedFrame.complete ||
            resolvedFrame.naturalWidth <= 0 ||
            resolvedFrame.naturalHeight <= 0
          ) {
            try {
              resolvedFrame = await decodeImageUrl(activeCard.customFrame.dataUrl, signal);
            } catch {
              if (!isCancelled?.() && !signal?.aborted) {
                missingCount++;
              }
              return null;
            }
          }
          return resolvedFrame;
        }
        return null;
      })();

      const resolvedOverlays: Record<string, HTMLImageElement> = {};
      const overlaysPromise = Promise.all(
        (activeCard.overlays ?? []).map(async (ov) => {
          if (
            isCancelled?.() ||
            signal?.aborted ||
            !ov.visible ||
            (ov.clipToArtBox && !isLayerVisible('artwork'))
          ) {
            return;
          }
          const entry = overlayEntriesRef.current[ov.id];
          const existing = entry && entry.url === ov.dataUrl ? entry.img : undefined;
          if (
            existing &&
            existing.complete &&
            existing.naturalWidth > 0 &&
            existing.naturalHeight > 0
          ) {
            resolvedOverlays[ov.id] = existing;
            return;
          }
          try {
            resolvedOverlays[ov.id] = await decodeImageUrl(ov.dataUrl, signal);
          } catch {
            if (!isCancelled?.() && !signal?.aborted) {
              missingCount++;
            }
          }
        })
      );

      const usedIconKeys = isLayerVisible('body')
        ? extractInlineIconKeys(activeCard.content.description)
        : new Set<string>();

      const resolvedCustomIcons: Record<string, HTMLImageElement> = {};
      const iconsPromise = Promise.all(
        (activeCard.customIcons ?? []).map(async (ic) => {
          if (isCancelled?.() || signal?.aborted) return;
          const k = ic.key.trim().toUpperCase();
          if (!usedIconKeys.has(k)) return;
          const entry = customIconEntriesRef.current[k];
          const existing = entry && entry.url === ic.dataUrl ? entry.img : undefined;
          if (
            existing &&
            existing.complete &&
            existing.naturalWidth > 0 &&
            existing.naturalHeight > 0
          ) {
            resolvedCustomIcons[k] = existing;
            return;
          }
          try {
            resolvedCustomIcons[k] = await decodeImageUrl(ic.dataUrl, signal);
          } catch {
            if (!isCancelled?.() && !signal?.aborted) {
              missingCount++;
            }
          }
        })
      );

      const [, resolvedImage, resolvedFrame] = await Promise.all([
        fontPromise,
        artPromise,
        framePromise,
        overlaysPromise,
        iconsPromise,
      ]);

      if (isCancelled?.() || signal?.aborted) {
        return emptyResult(0);
      }
      if (artworkFailed) {
        showNotice('err', 'Custom artwork could not be decoded for export.');
        return emptyResult(1);
      }

      return {
        resolvedImage,
        resolvedFrame,
        resolvedOverlays,
        resolvedCustomIcons,
        missingCount,
        ok: true,
      };
    },
    [
      customImageEntryRef,
      customFrameEntryRef,
      overlayEntriesRef,
      customIconEntriesRef,
      showNotice,
    ]
  );

  const renderExportPngBlob = useCallback(
    async (
      activeCard: CardState,
      isCancelled?: () => boolean,
      signal?: AbortSignal
    ): Promise<{
      blob: Blob;
      width: number;
      height: number;
      missingCount: number;
      cardTitle: string;
    } | null> => {
      const {
        resolvedImage,
        resolvedFrame,
        resolvedOverlays,
        resolvedCustomIcons,
        missingCount,
        ok,
      } = await resolveExportAssets(activeCard, isCancelled, signal);
      if (!ok || isCancelled?.() || signal?.aborted) return null;

      const dims = getExportPixelDimensions(
        activeCard.format,
        includeBleed,
        activeCard.customSize,
        activeCard.bleedPreset
      );
      const offscreen = document.createElement('canvas');
      try {
        renderCardToCanvas(offscreen, activeCard, {
          includeBleed,
          clipToSafeArea: !includeBleed,
          customImage: resolvedImage,
          customFrameImage: resolvedFrame,
          customIconImages: resolvedCustomIcons,
          overlayImages: resolvedOverlays,
          targetWidth: dims.width,
          targetHeight: dims.height,
          isExport: true,
          fontsVersion: fontsReadyTick,
        });

        const rawBlob = await canvasToBlob(offscreen, 'image/png');
        offscreen.width = 0;
        offscreen.height = 0;

        if (isCancelled?.() || signal?.aborted) return null;
        if (!rawBlob) {
          showNotice('err', 'PNG export failed.');
          return null;
        }

        const buf = await rawBlob.arrayBuffer();
        if (isCancelled?.() || signal?.aborted) return null;
        const dpiBytes = injectPngDpi(buf, 300);
        return {
          blob: new Blob([dpiBytes as Uint8Array<ArrayBuffer>], { type: 'image/png' }),
          width: dims.width,
          height: dims.height,
          missingCount,
          cardTitle: activeCard.content.title,
        };
      } finally {
        offscreen.width = 0;
        offscreen.height = 0;
      }
    },
    [fontsReadyTick, includeBleed, resolveExportAssets, showNotice]
  );

  const handleExportPng = useCallback(async () => {
    if (exportingRef.current) return;
    exportingRef.current = true;
    setIsExporting(true);
    const abortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    activeExportAbortRef.current = abortCtrl;
    const activeCard = latestCardRef.current;
    try {
      const rendered = await renderExportPngBlob(activeCard, undefined, abortCtrl?.signal);
      if (!rendered || abortCtrl?.signal.aborted) return;
      const filename = `${slugifyFilename(rendered.cardTitle)}-300dpi${includeBleed ? '-bleed' : ''}.png`;
      triggerDownloadBlob(rendered.blob, filename);
      if (rendered.missingCount > 0) {
        showNotice(
          'err',
          `Exported ${filename}, but ${rendered.missingCount} asset(s) failed to decode.`
        );
      } else {
        showNotice(
          'ok',
          `Exported ${filename} (${rendered.width}×${rendered.height} px @ 300 DPI)`
        );
      }
    } catch (err) {
      if (abortCtrl?.signal.aborted) return;
      showNotice(
        'err',
        isSecurityDomError(err)
          ? 'PNG export blocked by browser security (e.g. tainted SVG with external content).'
          : 'PNG export failed (canvas memory or browser limit exceeded).'
      );
    } finally {
      if (activeExportAbortRef.current === abortCtrl) {
        activeExportAbortRef.current = null;
      }
      exportingRef.current = false;
      setIsExporting(false);
    }
  }, [includeBleed, latestCardRef, renderExportPngBlob, showNotice]);

  const handleCopyPng = useCallback(async () => {
    if (exportingRef.current) return;
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      showNotice(
        'err',
        'Clipboard image copy is unavailable in this browser/offline context — use EXPORT 300 DPI PNG instead.'
      );
      return;
    }
    exportingRef.current = true;
    setIsExporting(true);
    const activeCard = latestCardRef.current;
    let renderError: unknown = null;
    let clipboardAborted = false;
    const abortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    activeExportAbortRef.current = abortCtrl;
    let renderedInfo: { width: number; height: number; missingCount: number } | null = null;
    const blobPromise = (async () => {
      if (clipboardAborted || abortCtrl?.signal.aborted) {
        throw new Error('RENDER_CANCELLED');
      }
      const rendered = await renderExportPngBlob(
        activeCard,
        () => clipboardAborted,
        abortCtrl?.signal
      );
      if (clipboardAborted || abortCtrl?.signal.aborted || !rendered) {
        throw new Error('RENDER_CANCELLED');
      }
      renderedInfo = {
        width: rendered.width,
        height: rendered.height,
        missingCount: rendered.missingCount,
      };
      return rendered.blob;
    })().catch((err) => {
      renderError = err;
      throw err;
    });
    // Prevent unhandled promise rejection if clipboard.write rejects immediately in sandboxed iframes
    blobPromise.catch(() => {});

    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobPromise })]);
      const info = renderedInfo as { width: number; height: number; missingCount: number } | null;
      if (info && info.missingCount > 0) {
        showNotice(
          'err',
          `Copied PNG (${info.width}×${info.height} px), but ${info.missingCount} asset(s) failed to decode.`
        );
      } else if (info) {
        showNotice('ok', `Copied 300 DPI PNG (${info.width}×${info.height} px) to clipboard`);
      } else {
        showNotice('ok', 'Copied 300 DPI PNG to clipboard');
      }
    } catch (err) {
      clipboardAborted = true;
      abortCtrl?.abort();
      if (err instanceof Error && err.message === 'RENDER_CANCELLED') return;
      if (renderError instanceof Error && renderError.message === 'RENDER_CANCELLED') return;
      showNotice(
        'err',
        renderError && isSecurityDomError(renderError)
          ? 'Export blocked by tainted SVG/image security — replace external SVG and retry.'
          : renderError
            ? 'PNG render failed (canvas memory or browser limit exceeded).'
            : 'Clipboard write blocked in this browser/sandbox — use EXPORT 300 DPI PNG instead.'
      );
    } finally {
      await blobPromise.catch(() => {});
      if (activeExportAbortRef.current === abortCtrl) {
        activeExportAbortRef.current = null;
      }
      exportingRef.current = false;
      setIsExporting(false);
    }
  }, [latestCardRef, renderExportPngBlob, showNotice]);

  const handleExportWebp = useCallback(async () => {
    if (exportingRef.current) return;
    exportingRef.current = true;
    setIsExporting(true);
    const abortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    activeExportAbortRef.current = abortCtrl;
    const activeCard = latestCardRef.current;
    const offscreen = document.createElement('canvas');
    try {
      const {
        resolvedImage,
        resolvedFrame,
        resolvedOverlays,
        resolvedCustomIcons,
        missingCount,
        ok,
      } = await resolveExportAssets(activeCard, undefined, abortCtrl?.signal);
      if (!ok || abortCtrl?.signal.aborted) return;

      const dims = getExportPixelDimensions(
        activeCard.format,
        includeBleed,
        activeCard.customSize,
        activeCard.bleedPreset
      );
      renderCardToCanvas(offscreen, activeCard, {
        includeBleed,
        clipToSafeArea: !includeBleed,
        customImage: resolvedImage,
        customFrameImage: resolvedFrame,
        customIconImages: resolvedCustomIcons,
        overlayImages: resolvedOverlays,
        targetWidth: dims.width,
        targetHeight: dims.height,
        isExport: true,
        fontsVersion: fontsReadyTick,
      });

      const blob = await canvasToBlob(offscreen, 'image/webp', 0.92);
      offscreen.width = 0;
      offscreen.height = 0;
      if (abortCtrl?.signal.aborted) return;

      if (!blob) {
        showNotice(
          'err',
          'WebP export failed (canvas memory or encoder limit exceeded) — try EXPORT 300 DPI PNG.'
        );
        return;
      }
      if (blob.type !== 'image/webp') {
        showNotice(
          'err',
          'WebP encoding is not supported in this browser — use EXPORT 300 DPI PNG.'
        );
        return;
      }

      const filename = `${slugifyFilename(activeCard.content.title)}${includeBleed ? '-bleed' : ''}.webp`;
      triggerDownloadBlob(blob, filename);
      if (missingCount > 0) {
        showNotice(
          'err',
          `Exported ${filename}, but ${missingCount} asset(s) failed to decode.`
        );
      } else {
        showNotice('ok', `Exported ${filename} (${dims.width}×${dims.height} px WebP)`);
      }
    } catch (err) {
      if (abortCtrl?.signal.aborted) return;
      showNotice(
        'err',
        isSecurityDomError(err)
          ? 'WebP export blocked by browser security.'
          : 'WebP export failed (canvas memory or browser limit exceeded).'
      );
    } finally {
      offscreen.width = 0;
      offscreen.height = 0;
      if (activeExportAbortRef.current === abortCtrl) {
        activeExportAbortRef.current = null;
      }
      exportingRef.current = false;
      setIsExporting(false);
    }
  }, [fontsReadyTick, includeBleed, latestCardRef, resolveExportAssets, showNotice]);

  const handleSnapshotFoilPng = useCallback(
    async (tilt: FoilTiltState) => {
      if (exportingRef.current) return;
      exportingRef.current = true;
      setIsExporting(true);
      const abortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      activeExportAbortRef.current = abortCtrl;
      const activeCard = latestCardRef.current;
      const offscreen = document.createElement('canvas');
      try {
        const {
          resolvedImage,
          resolvedFrame,
          resolvedOverlays,
          resolvedCustomIcons,
          missingCount,
          ok,
        } = await resolveExportAssets(activeCard, undefined, abortCtrl?.signal);
        if (!ok || abortCtrl?.signal.aborted) return;
        if (typeof requestAnimationFrame === 'function') {
          await Promise.race([
            new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
            new Promise<void>((resolve) => setTimeout(resolve, 64)),
          ]);
        }
        if (abortCtrl?.signal.aborted) return;
        const snapshotRes = renderFoilSnapshotToCanvas(
          offscreen,
          activeCard,
          activeCard.style.foilLayers,
          {
            customImage: resolvedImage,
            customFrameImage: resolvedFrame,
            customIconImages: resolvedCustomIcons,
            overlayImages: resolvedOverlays,
            fontsVersion: fontsReadyTick,
            tilt,
            includeBleed: false,
            clipToSafeArea: true,
          }
        );
        const rawBlob = await canvasToBlob(offscreen, 'image/png');
        offscreen.width = 0;
        offscreen.height = 0;
        if (abortCtrl?.signal.aborted) return;
        if (!rawBlob) {
          showNotice('err', 'Foil snapshot export failed.');
          return;
        }
        const buf = await rawBlob.arrayBuffer();
        if (abortCtrl?.signal.aborted) return;
        const dpiBytes = injectPngDpi(buf, snapshotRes.effectiveDpi);
        const blob = new Blob([dpiBytes as Uint8Array<ArrayBuffer>], { type: 'image/png' });
        const enabledFoils = (activeCard.style.foilLayers ?? []).filter((l) => l.enabled);
        const foilTag =
          enabledFoils.length === 0
            ? 'none'
            : enabledFoils.length === 1
              ? enabledFoils[0].type
              : 'stacked';
        const filename = `${slugifyFilename(activeCard.content.title)}-foil-${foilTag}.png`;
        triggerDownloadBlob(blob, filename);
        const bleedNote = includeBleed ? ' · 3D trim capture' : '';
        if (missingCount > 0) {
          showNotice(
            'err',
            `Saved ${filename} (${snapshotRes.effectiveDpi} DPI${bleedNote}), but ${missingCount} asset(s) failed to decode.`
          );
        } else {
          showNotice(
            'ok',
            `Saved foil snapshot: ${filename} (${snapshotRes.width}×${snapshotRes.height} px @ ${snapshotRes.effectiveDpi} DPI${bleedNote})`
          );
        }
      } catch (err) {
        if (abortCtrl?.signal.aborted) return;
        showNotice(
          'err',
          isSecurityDomError(err)
            ? 'Foil snapshot blocked by browser security.'
            : 'Foil snapshot failed (canvas memory or browser limit exceeded).'
        );
      } finally {
        offscreen.width = 0;
        offscreen.height = 0;
        if (activeExportAbortRef.current === abortCtrl) {
          activeExportAbortRef.current = null;
        }
        exportingRef.current = false;
        setIsExporting(false);
      }
    },
    [fontsReadyTick, includeBleed, latestCardRef, resolveExportAssets, showNotice]
  );

  const handleExportFoilWebm = useCallback(async () => {
    if (exportingRef.current) return;
    exportingRef.current = true;
    setIsExporting(true);
    setVideoExportProgress(0);
    const abortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    activeExportAbortRef.current = abortCtrl;
    const activeCard = latestCardRef.current;
    try {
      const {
        resolvedImage,
        resolvedFrame,
        resolvedOverlays,
        resolvedCustomIcons,
        missingCount,
        ok,
      } = await resolveExportAssets(activeCard, undefined, abortCtrl?.signal);
      if (!ok || abortCtrl?.signal.aborted) return;

      const recorded = await recordFoilWebmClip({
        card: activeCard,
        customImage: resolvedImage,
        customFrameImage: resolvedFrame,
        overlayImages: resolvedOverlays,
        customIconImages: resolvedCustomIcons,
        fontsVersion: fontsReadyTick,
        signal: abortCtrl?.signal,
        onProgress: (pct) => setVideoExportProgress(pct),
      });
      if (abortCtrl?.signal.aborted) return;

      const filename = `${slugifyFilename(activeCard.content.title)}-3d-foil.webm`;
      triggerDownloadBlob(recorded.blob, filename);
      if (missingCount > 0) {
        showNotice(
          'err',
          `Exported ${filename} (${recorded.width}×${recorded.height}px), but ${missingCount} asset(s) failed to decode.`
        );
      } else {
        showNotice(
          'ok',
          `Exported 3D Foil clip: ${filename} (${recorded.width}×${recorded.height}px · ${recorded.durationSec.toFixed(1)}s WebM)`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'WEBM_CANCELLED' || abortCtrl?.signal.aborted) return;
      if (msg === 'WEBM_UNSUPPORTED') {
        showNotice(
          'err',
          'WebM video recording (MediaRecorder / captureStream) is not supported in this browser.'
        );
      } else if (isSecurityDomError(err)) {
        showNotice('err', '3D Foil clip export blocked by browser security.');
      } else {
        showNotice('err', '3D Foil WebM clip export failed.');
      }
    } finally {
      if (activeExportAbortRef.current === abortCtrl) {
        activeExportAbortRef.current = null;
      }
      exportingRef.current = false;
      setIsExporting(false);
      setVideoExportProgress(null);
    }
  }, [fontsReadyTick, latestCardRef, resolveExportAssets, showNotice]);

  return {
    isExporting,
    videoExportProgress,
    handleExportPng,
    handleCopyPng,
    handleExportWebp,
    handleSnapshotFoilPng,
    handleExportFoilWebm,
  };
}
