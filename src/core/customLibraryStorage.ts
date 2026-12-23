import {
  CUSTOM_ICONS_STORAGE_KEY,
  CUSTOM_PRESETS_STORAGE_KEY,
  LEGACY_ICONS_STORAGE_KEYS,
  LEGACY_PRESETS_STORAGE_KEYS,
} from './edition';
import { MAX_CUSTOM_ICONS } from './iconLibrary';
import { MAX_CUSTOM_PRESETS, sanitizeCustomIcons, validateCustomPresetJson } from './presets';
import {
  CUSTOM_ICONS_SYNC_KEY,
  CUSTOM_PRESETS_SYNC_KEY,
  enqueueListWrite,
  getSafeLocalStorage,
  getStorageItemWithLegacy,
  IDB_ICONS_STORE,
  IDB_PRESETS_STORE,
  idbGet,
  idbPut,
  isIdbUnavailable,
  isLegacyListCleaned,
  markLegacyListCleaned,
  MAX_LS_MIRROR_CHARS,
  notifyOtherTabsKeyChanged,
} from './workspaceIdb';
import type { CustomIconDef, CustomPresetDef } from './types';

interface VersionedStoredList<T> {
  items: T[];
  updatedAt: number;
}

interface MirroredListConfig<T> {
  queue: 'presets' | 'icons';
  idbStore: string;
  storageKey: string;
  legacyKeys: readonly string[];
  syncKey: string;
  maxItems: number;
  sanitize: (raw: unknown) => T[];
  estimateChars: (items: readonly T[]) => number;
}

function unwrapStoredList<T>(raw: unknown): VersionedStoredList<T> | null {
  if (Array.isArray(raw)) {
    return { items: raw as T[], updatedAt: 0 };
  }
  if (raw && typeof raw === 'object' && Array.isArray((raw as VersionedStoredList<T>).items)) {
    const obj = raw as VersionedStoredList<T>;
    return {
      items: obj.items,
      updatedAt: typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0,
    };
  }
  return null;
}

function estimateCustomPresetsChars(presets: readonly CustomPresetDef[]): number {
  let total = 64;
  for (const p of presets) {
    total += 320 + (p.customFrame?.dataUrl?.length ?? 0) + (p.customFrame?.fileName?.length ?? 0);
  }
  return total;
}

function estimateCustomIconsChars(icons: readonly CustomIconDef[]): number {
  let total = 64;
  for (const ic of icons) {
    total += 64 + ic.key.length + ic.label.length + ic.dataUrl.length;
  }
  return total;
}

async function loadMirroredStoredList<T>(
  cfg: MirroredListConfig<T>
): Promise<{ items: T[]; ok: boolean }> {
  const fromIdb = await idbGet<unknown>(cfg.idbStore, 'list');
  const idbList = fromIdb.ok ? unwrapStoredList<T>(fromIdb.value) : null;

  const storage = getSafeLocalStorage();
  let lsList: VersionedStoredList<T> | null = null;
  let lsReadOk = Boolean(storage);
  try {
    if (storage) {
      const raw = getStorageItemWithLegacy(cfg.storageKey, cfg.legacyKeys);
      if (raw) lsList = unwrapStoredList<T>(JSON.parse(raw));
    }
  } catch {
    lsList = null;
    lsReadOk = false;
  }

  const chosen =
    idbList && lsList
      ? lsList.updatedAt > idbList.updatedAt
        ? lsList
        : idbList
      : idbList ?? lsList;

  let items: T[] = [];
  if (chosen) {
    try {
      items = cfg.sanitize(chosen.items).slice(0, cfg.maxItems);
    } catch {
      items = [];
    }
  }

  let hasSyncSpillover = false;
  try {
    hasSyncSpillover = Boolean(storage?.getItem(cfg.syncKey));
  } catch {
    hasSyncSpillover = false;
  }

  return {
    items,
    ok:
      fromIdb.ok ||
      (lsReadOk &&
        (lsList !== null ||
          typeof indexedDB === 'undefined' ||
          (isIdbUnavailable() && !hasSyncSpillover))),
  };
}

function removeMirrorAndLegacyKeys<T>(storage: Storage, cfg: MirroredListConfig<T>): void {
  storage.removeItem(cfg.storageKey);
  if (!isLegacyListCleaned(cfg.queue)) {
    for (const k of cfg.legacyKeys) storage.removeItem(k);
    markLegacyListCleaned(cfg.queue);
  }
}

function saveMirroredStoredList<T>(
  items: readonly T[],
  cfg: MirroredListConfig<T>
): Promise<boolean> {
  return enqueueListWrite(cfg.queue, async () => {
    const clean = items.slice(0, cfg.maxItems);
    const envelope: VersionedStoredList<T> = { items: clean, updatedAt: Date.now() };
    const idbOk = await idbPut(cfg.idbStore, envelope, 'list');
    let lsOk = false;
    try {
      const storage = getSafeLocalStorage();
      if (storage) {
        const estimated = cfg.estimateChars(clean);
        if (idbOk && clean.length > 0 && estimated > MAX_LS_MIRROR_CHARS) {
          removeMirrorAndLegacyKeys(storage, cfg);
          notifyOtherTabsKeyChanged(cfg.syncKey);
        } else {
          const serialized = JSON.stringify(envelope);
          if (clean.length === 0 || serialized.length <= MAX_LS_MIRROR_CHARS || !idbOk) {
            storage.setItem(cfg.storageKey, serialized);
            if (!isLegacyListCleaned(cfg.queue)) {
              for (const k of cfg.legacyKeys) storage.removeItem(k);
              markLegacyListCleaned(cfg.queue);
            }
            lsOk = true;
          } else if (idbOk) {
            removeMirrorAndLegacyKeys(storage, cfg);
            notifyOtherTabsKeyChanged(cfg.syncKey);
          }
        }
      }
    } catch {
      if (idbOk) {
        try {
          const storage = getSafeLocalStorage();
          if (storage) removeMirrorAndLegacyKeys(storage, cfg);
        } catch {
          // Ignore cleanup failure
        }
        notifyOtherTabsKeyChanged(cfg.syncKey);
      }
    }
    return idbOk || lsOk;
  });
}

const CUSTOM_PRESETS_CONFIG: MirroredListConfig<CustomPresetDef> = {
  queue: 'presets',
  idbStore: IDB_PRESETS_STORE,
  storageKey: CUSTOM_PRESETS_STORAGE_KEY,
  legacyKeys: LEGACY_PRESETS_STORAGE_KEYS,
  syncKey: CUSTOM_PRESETS_SYNC_KEY,
  maxItems: MAX_CUSTOM_PRESETS,
  sanitize: (raw) => validateCustomPresetJson(raw),
  estimateChars: estimateCustomPresetsChars,
};

const CUSTOM_ICONS_CONFIG: MirroredListConfig<CustomIconDef> = {
  queue: 'icons',
  idbStore: IDB_ICONS_STORE,
  storageKey: CUSTOM_ICONS_STORAGE_KEY,
  legacyKeys: LEGACY_ICONS_STORAGE_KEYS,
  syncKey: CUSTOM_ICONS_SYNC_KEY,
  maxItems: MAX_CUSTOM_ICONS,
  sanitize: (raw) => (Array.isArray(raw) ? sanitizeCustomIcons(raw) : []),
  estimateChars: estimateCustomIconsChars,
};

export function loadCustomPresetsWithStatus(): Promise<{ items: CustomPresetDef[]; ok: boolean }> {
  return loadMirroredStoredList(CUSTOM_PRESETS_CONFIG);
}

export async function loadCustomPresets(): Promise<CustomPresetDef[]> {
  const res = await loadCustomPresetsWithStatus();
  return res.items;
}

export function saveCustomPresets(presets: CustomPresetDef[]): Promise<boolean> {
  return saveMirroredStoredList(presets, CUSTOM_PRESETS_CONFIG);
}

export function loadCustomIcons(): Promise<{ items: CustomIconDef[]; ok: boolean }> {
  return loadMirroredStoredList(CUSTOM_ICONS_CONFIG);
}

export function saveCustomIcons(icons: CustomIconDef[]): Promise<boolean> {
  return saveMirroredStoredList(icons, CUSTOM_ICONS_CONFIG);
}
