import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { clearRendererCaches } from '../core/cardRenderer';
import {
  applyCustomPresetToCard,
  createCustomPresetFromCard,
  MAX_CUSTOM_PRESETS,
  slugifyFilename,
  validateCustomPresetJson,
} from '../core/presets';
import { sanitizeSingleLine } from '../core/sanitizePrimitives';
import type { CardState, CustomPresetDef } from '../core/types';
import { saveCustomPresets } from '../core/workspaceStorage';
import { triggerDownloadBlob } from './useCardExporters';
import type { ShowNoticeFn } from './useNoticeToast';

interface UseCustomPresetsOptions {
  latestCardRef: MutableRefObject<CardState>;
  frameUploadSeqRef: MutableRefObject<number>;
  commitCardUpdate: (
    updater: (prev: CardState) => CardState,
    coalesceKey?: string | null,
    label?: string
  ) => void;
  markAssetMutated: (kind: 'art' | 'frame' | 'overlays' | 'icons' | 'all' | 'cardReplaced') => void;
  showNotice: ShowNoticeFn;
}

/**
 * Manages personal custom style presets (hydration merge, CRUD, JSON import/export)
 * and keeps `activeCustomPresetId` synchronized.
 */
export function useCustomPresets({
  latestCardRef,
  frameUploadSeqRef,
  commitCardUpdate,
  markAssetMutated,
  showNotice,
}: UseCustomPresetsOptions) {
  const [customPresets, setCustomPresets] = useState<CustomPresetDef[]>([]);
  const [activeCustomPresetId, setActiveCustomPresetId] = useState<string | null>(null);

  const customPresetsRef = useRef(customPresets);
  customPresetsRef.current = customPresets;
  const activeCustomPresetIdRef = useRef<string | null>(activeCustomPresetId);
  activeCustomPresetIdRef.current = activeCustomPresetId;

  const presetsLoadedRef = useRef(false);
  const presetsLoadOkRef = useRef(true);
  const preHydrationPresetIdsRef = useRef<Set<string>>(new Set());
  const presetImportSeqRef = useRef(0);
  const presetImportReaderRef = useRef<FileReader | null>(null);

  useEffect(() => {
    if (activeCustomPresetId && !customPresets.some((p) => p.id === activeCustomPresetId)) {
      setActiveCustomPresetId(null);
    }
  }, [customPresets, activeCustomPresetId]);

  const cancelPresetImportOps = useCallback(() => {
    presetImportSeqRef.current++;
    const reader = presetImportReaderRef.current;
    presetImportReaderRef.current = null;
    if (reader && reader.readyState === FileReader.LOADING) {
      try {
        reader.abort();
      } catch {
        /* noop */
      }
    }
  }, []);

  useEffect(() => () => cancelPresetImportOps(), [cancelPresetImportOps]);

  const handleHydrateCustomPresets = useCallback(
    (res: { items: CustomPresetDef[]; ok: boolean }) => {
      const wasLoadedBefore = presetsLoadedRef.current;
      presetsLoadedRef.current = true;
      presetsLoadOkRef.current = res.ok;
      if (!res.ok) {
        if (!wasLoadedBefore) {
          showNotice('warn', 'Could not load saved personal presets from storage.');
        }
        return;
      }
      if (!wasLoadedBefore && preHydrationPresetIdsRef.current.size > 0) {
        const preLocal = customPresetsRef.current.filter((p) =>
          preHydrationPresetIdsRef.current.has(p.id.toLowerCase())
        );
        const preIds = new Set(preLocal.map((p) => p.id.toLowerCase()));
        const merged = [
          ...preLocal,
          ...res.items.filter((p) => !preIds.has(p.id.toLowerCase())),
        ].slice(0, MAX_CUSTOM_PRESETS);
        preHydrationPresetIdsRef.current.clear();
        setCustomPresets(merged);
        void saveCustomPresets(merged);
        return;
      }
      setCustomPresets(res.items);
    },
    [showNotice]
  );

  const handleSaveCustomPreset = useCallback(
    (name?: string, overwriteId?: string) => {
      const canPersistToStorage = presetsLoadedRef.current && presetsLoadOkRef.current;
      const activeCard = latestCardRef.current;
      const existing = customPresetsRef.current;
      const existingTarget = overwriteId
        ? existing.find((p) => p.id === overwriteId)
        : undefined;
      if (existingTarget) {
        const updatedRaw = createCustomPresetFromCard(
          existingTarget.name,
          activeCard.preset.toUpperCase(),
          activeCard
        );
        const updatedDef: CustomPresetDef = {
          ...updatedRaw,
          id: existingTarget.id,
          name: existingTarget.name,
        };
        const nextList = existing.map((p) => (p.id === existingTarget.id ? updatedDef : p));
        if (!presetsLoadedRef.current) {
          preHydrationPresetIdsRef.current.add(updatedDef.id.toLowerCase());
        }
        setCustomPresets(nextList);
        setActiveCustomPresetId(updatedDef.id);
        if (!presetsLoadOkRef.current) {
          showNotice('warn', `Updated "${updatedDef.name}" in session only (preset storage failed to load).`);
          return;
        }
        if (canPersistToStorage) {
          saveCustomPresets(nextList)
            .then((ok) => {
              if (!ok) {
                showNotice('err', 'Browser storage full — custom preset kept in session memory only.');
              }
            })
            .catch(() => {
              showNotice('err', 'Could not update preset storage.');
            });
        }
        showNotice('ok', `Updated personal preset: ${updatedDef.name}`);
        return;
      }

      const nextDef = createCustomPresetFromCard(
        name || `${activeCard.content.title || 'Custom'} Style`,
        activeCard.preset.toUpperCase(),
        activeCard,
        existing.map((p) => p.id)
      );
      const willEvict = existing.length >= MAX_CUSTOM_PRESETS;
      const nextList = [nextDef, ...existing].slice(0, MAX_CUSTOM_PRESETS);
      if (!presetsLoadedRef.current) {
        preHydrationPresetIdsRef.current.add(nextDef.id.toLowerCase());
      }
      setCustomPresets(nextList);
      setActiveCustomPresetId(nextDef.id);
      if (!presetsLoadOkRef.current) {
        showNotice('warn', `Saved "${nextDef.name}" in session only (preset storage failed to load).`);
        return;
      }
      if (canPersistToStorage) {
        saveCustomPresets(nextList)
          .then((ok) => {
            if (!ok) {
              showNotice('err', 'Browser storage full — custom preset kept in session memory only.');
            }
          })
          .catch(() => {
            showNotice('err', 'Could not update preset storage.');
          });
      }
      showNotice(
        'ok',
        willEvict
          ? `Saved preset "${nextDef.name}" (oldest preset removed at ${MAX_CUSTOM_PRESETS}-preset limit)`
          : `Saved personal preset: ${nextDef.name}`
      );
    },
    [latestCardRef, showNotice]
  );

  const handleApplyCustomPreset = useCallback(
    (presetId: string) => {
      const found = customPresetsRef.current.find((p) => p.id === presetId);
      if (!found) return;
      const prevCard = latestCardRef.current;
      if (
        (found.format && found.format !== prevCard.format) ||
        (found.customSize &&
          (found.customSize.widthMm !== prevCard.customSize.widthMm ||
            found.customSize.heightMm !== prevCard.customSize.heightMm))
      ) {
        clearRendererCaches();
      }
      if ('customFrame' in found || prevCard.customFrame.dataUrl) {
        frameUploadSeqRef.current += 1;
        markAssetMutated('frame');
      }
      setActiveCustomPresetId(found.id);
      commitCardUpdate(
        (prev) => applyCustomPresetToCard(prev, found),
        null,
        `Preset: ${found.name}`
      );
      showNotice('ok', `Applied preset: ${found.name}`);
    },
    [commitCardUpdate, frameUploadSeqRef, latestCardRef, markAssetMutated, showNotice]
  );

  const handleRenameCustomPreset = useCallback(
    (presetId: string, newName: string) => {
      const trimmed = sanitizeSingleLine(newName, 28, '').trim() || 'Untitled Preset';
      const current = customPresetsRef.current;
      const found = current.find((p) => p.id === presetId);
      if (!found || found.name === trimmed) return;
      const nextList = current.map((p) => (p.id === presetId ? { ...p, name: trimmed } : p));
      setCustomPresets(nextList);
      if (!presetsLoadOkRef.current) {
        showNotice('warn', 'Renamed in session only (preset storage failed to load).');
        return;
      }
      if (presetsLoadedRef.current) {
        saveCustomPresets(nextList)
          .then((ok) => {
            if (!ok) showNotice('err', 'Could not update preset storage.');
          })
          .catch(() => {
            showNotice('err', 'Could not update preset storage.');
          });
      }
      showNotice('ok', `Renamed preset: ${trimmed}`);
    },
    [showNotice]
  );

  const handleDeleteCustomPreset = useCallback(
    (presetId: string) => {
      const nextList = customPresetsRef.current.filter((p) => p.id !== presetId);
      if (activeCustomPresetIdRef.current === presetId) {
        setActiveCustomPresetId(null);
      }
      setCustomPresets(nextList);
      if (!presetsLoadOkRef.current) {
        showNotice('warn', 'Removed from session only (preset storage failed to load).');
        return;
      }
      if (presetsLoadedRef.current) {
        saveCustomPresets(nextList)
          .then((ok) => {
            if (!ok) showNotice('err', 'Could not update preset storage.');
          })
          .catch(() => {
            showNotice('err', 'Could not update preset storage.');
          });
      }
      showNotice('ok', 'Deleted personal preset.');
    },
    [showNotice]
  );

  const handleExportCustomPreset = useCallback(
    (presetId: string) => {
      const found = customPresetsRef.current.find((p) => p.id === presetId);
      if (!found) return;
      try {
        const jsonStr = JSON.stringify(found, null, 2);
        const blob = new Blob([jsonStr], { type: 'application/json' });
        if (blob.size > 32 * 1024 * 1024) {
          showNotice('err', 'Preset JSON exceeds 32 MB export limit.');
          return;
        }
        const filename = `${slugifyFilename(found.name)}.deckslab-preset.json`;
        triggerDownloadBlob(blob, filename);
        showNotice('ok', `Exported preset: ${filename}`);
      } catch {
        showNotice('err', 'Failed to export custom preset.');
      }
    },
    [showNotice]
  );

  const applyParsedCustomPresets = useCallback(
    (parsed: unknown, options?: { lowPrioritySuccess?: boolean }) => {
      const unsafeReport = { strippedUnsafeSvgCount: 0 };
      const imported = validateCustomPresetJson(parsed, unsafeReport);
      if (imported.length === 0) {
        showNotice('err', 'No valid presets found in JSON file.');
        return;
      }
      const current = customPresetsRef.current;
      const importedIds = new Set(imported.map((p) => p.id.toLowerCase()));
      const retainedExisting = current.filter((p) => !importedIds.has(p.id.toLowerCase()));
      const overwrittenCount = current.length - retainedExisting.length;
      const combined = [...imported, ...retainedExisting];
      const evictedCount = Math.max(0, combined.length - MAX_CUSTOM_PRESETS);
      const nextList = combined.slice(0, MAX_CUSTOM_PRESETS);
      if (!presetsLoadedRef.current) {
        for (const p of imported) {
          preHydrationPresetIdsRef.current.add(p.id.toLowerCase());
        }
      }
      setCustomPresets(nextList);
      if (presetsLoadedRef.current && presetsLoadOkRef.current) {
        saveCustomPresets(nextList)
          .then((ok) => {
            if (!ok) showNotice('err', 'Browser storage full — imported preset kept in memory only.');
          })
          .catch(() => {
            showNotice('err', 'Browser storage full — imported preset kept in memory only.');
          });
      }
      const firstPreset = imported[0];
      const prevCard = latestCardRef.current;
      if (
        (firstPreset.format && firstPreset.format !== prevCard.format) ||
        (firstPreset.customSize &&
          (firstPreset.customSize.widthMm !== prevCard.customSize.widthMm ||
            firstPreset.customSize.heightMm !== prevCard.customSize.heightMm))
      ) {
        clearRendererCaches();
      }
      if ('customFrame' in firstPreset || prevCard.customFrame.dataUrl) {
        frameUploadSeqRef.current += 1;
        markAssetMutated('frame');
      }
      setActiveCustomPresetId(firstPreset.id);
      commitCardUpdate(
        (prev) => applyCustomPresetToCard(prev, firstPreset),
        null,
        `Import Preset: ${firstPreset.name}`
      );
      const baseMsg =
        imported.length > 1
          ? `Imported ${imported.length} presets (applied ${firstPreset.name})`
          : `Imported & applied preset: ${firstPreset.name}`;
      const details: string[] = [];
      if (overwrittenCount > 0) details.push(`${overwrittenCount} updated`);
      if (evictedCount > 0) details.push(`${evictedCount} oldest removed at ${MAX_CUSTOM_PRESETS} limit`);
      if (unsafeReport.strippedUnsafeSvgCount > 0) {
        details.push(`${unsafeReport.strippedUnsafeSvgCount} unsafe SVG stripped`);
      }
      if (!presetsLoadOkRef.current) {
        details.push('session only — preset storage failed to load');
      }
      const isWarn =
        evictedCount > 0 || unsafeReport.strippedUnsafeSvgCount > 0 || !presetsLoadOkRef.current;
      showNotice(
        isWarn ? 'warn' : 'ok',
        details.length > 0 ? `${baseMsg} (${details.join('; ')})` : baseMsg,
        !isWarn && options?.lowPrioritySuccess ? { lowPriority: true } : undefined
      );
    },
    [commitCardUpdate, frameUploadSeqRef, latestCardRef, markAssetMutated, showNotice]
  );

  const handleImportCustomPresetJson = useCallback(
    (file: File, options?: { lowPrioritySuccess?: boolean }) => {
      if (file.size === 0 || file.size > 32 * 1024 * 1024) {
        showNotice('err', 'Invalid preset file size (must be >0 bytes and <=32 MB).');
        return;
      }
      const seq = ++presetImportSeqRef.current;
      const prevReader = presetImportReaderRef.current;
      if (prevReader && prevReader.readyState === FileReader.LOADING) {
        try {
          prevReader.abort();
        } catch {
          /* noop */
        }
      }
      const reader = new FileReader();
      presetImportReaderRef.current = reader;
      reader.onload = () => {
        if (presetImportReaderRef.current === reader) {
          presetImportReaderRef.current = null;
        }
        if (seq !== presetImportSeqRef.current) return;
        try {
          const parsed = JSON.parse(String(reader.result));
          applyParsedCustomPresets(parsed, options);
        } catch {
          showNotice('err', 'Invalid preset JSON file.');
        }
      };
      reader.onerror = () => {
        if (presetImportReaderRef.current === reader) {
          presetImportReaderRef.current = null;
        }
        if (seq === presetImportSeqRef.current) {
          showNotice('err', 'Failed to read preset JSON file.');
        }
      };
      reader.onabort = () => {
        if (presetImportReaderRef.current === reader) {
          presetImportReaderRef.current = null;
        }
      };
      reader.readAsText(file);
    },
    [applyParsedCustomPresets, showNotice]
  );

  return {
    customPresets,
    activeCustomPresetId,
    activeCustomPresetIdRef,
    setActiveCustomPresetId,
    cancelPresetImportOps,
    handleHydrateCustomPresets,
    handleSaveCustomPreset,
    handleApplyCustomPreset,
    handleRenameCustomPreset,
    handleDeleteCustomPreset,
    handleExportCustomPreset,
    applyParsedCustomPresets,
    handleImportCustomPresetJson,
  } as const;
}
