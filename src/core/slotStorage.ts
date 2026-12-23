import { LEGACY_SLOTS_STORAGE_KEYS, WORKSPACE_SLOTS_STORAGE_KEY } from './edition';
import { prepareCardForExportJson, sanitizeSingleLine, validateCardJson } from './presets';
import {
  clearSharedDbPromise,
  enqueueSlotsOp,
  getSafeLocalStorage,
  IDB_ASSETS_STORE,
  IDB_SLOTS_STORE,
  IDB_TX_TIMEOUT_MS,
  idbGet,
  isLegacySlotsCleaned,
  markLegacySlotsCleaned,
  MAX_WORKSPACE_SLOTS,
  notifyOtherTabsSlotsChanged,
  openWorkspaceDb,
  SLOTS_META_INDEX_KEY,
  withIdbTimeout,
} from './workspaceIdb';
import { sanitizeWorkspacePrefs, type WorkspacePrefs } from './workspacePrefs';
import type { CardFormatId, CardState, PresetId } from './types';

export interface WorkspaceSlotMeta {
  id: string;
  name: string;
  updatedAt: number;
  format: CardFormatId;
  preset: PresetId;
  titlePreview: string;
}

export interface WorkspaceSlotRecord {
  meta: WorkspaceSlotMeta;
  card: CardState;
  prefs: WorkspacePrefs;
}

function loadLocalStorageSlotRecords(): WorkspaceSlotRecord[] {
  try {
    const storage = getSafeLocalStorage();
    if (!storage) return [];
    const keys = isLegacySlotsCleaned()
      ? [WORKSPACE_SLOTS_STORAGE_KEY]
      : [WORKSPACE_SLOTS_STORAGE_KEY, ...LEGACY_SLOTS_STORAGE_KEYS];
    const mergedById = new Map<string, WorkspaceSlotRecord>();
    for (const key of keys) {
      const raw = storage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as WorkspaceSlotRecord[];
        if (!Array.isArray(parsed)) continue;
        for (const r of parsed) {
          if (
            !r?.meta ||
            typeof r.meta.id !== 'string' ||
            !r.meta.id.trim() ||
            typeof r.meta.updatedAt !== 'number' ||
            !Number.isFinite(r.meta.updatedAt) ||
            !r.card
          ) {
            continue;
          }
          const prev = mergedById.get(r.meta.id);
          if (!prev || r.meta.updatedAt > prev.meta.updatedAt) {
            mergedById.set(r.meta.id, r);
          }
        }
      } catch {
        // Ignore malformed legacy slot key
      }
    }
    return Array.from(mergedById.values());
  } catch {
    return [];
  }
}

function cleanupLegacySlotKeys(): void {
  try {
    const storage = getSafeLocalStorage();
    if (!storage) return;
    storage.removeItem(WORKSPACE_SLOTS_STORAGE_KEY);
    if (!isLegacySlotsCleaned()) {
      for (const k of LEGACY_SLOTS_STORAGE_KEYS) storage.removeItem(k);
      markLegacySlotsCleaned();
    }
  } catch {
    // Ignore storage cleanup error
  }
}

/**
 * Lists saved workspace sessions using a lightweight metadata index in IDB so we never
 * load multi-MB base64 blobs into RAM just to display the session list.
 */
export function listWorkspaceSlots(): Promise<WorkspaceSlotMeta[]> {
  return enqueueSlotsOp(async () => {
    const indexed = await idbGet<WorkspaceSlotMeta[]>(IDB_ASSETS_STORE, SLOTS_META_INDEX_KEY);
    const legacyLsRecords = loadLocalStorageSlotRecords();
    if (indexed.ok && Array.isArray(indexed.value)) {
      const existingById = new Map<string, WorkspaceSlotMeta>();
      for (const m of indexed.value) {
        if (m && typeof m.id === 'string' && typeof m.updatedAt === 'number') {
          existingById.set(m.id, m);
        }
      }
      const unmigratedOrNewerLs = legacyLsRecords.filter((r) => {
        if (!r?.meta?.id || typeof r.meta.updatedAt !== 'number') return false;
        const idbMeta = existingById.get(r.meta.id);
        return !idbMeta || r.meta.updatedAt > idbMeta.updatedAt;
      });
      if (unmigratedOrNewerLs.length === 0) {
        if (legacyLsRecords.length > 0) cleanupLegacySlotKeys();
        return indexed.value
          .filter((m) => m && typeof m.id === 'string' && typeof m.updatedAt === 'number')
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .slice(0, MAX_WORKSPACE_SLOTS);
      }
    }

    // Backfill & write index inside ONE atomic readwrite transaction
    const dbPromise = openWorkspaceDb();
    const db = await dbPromise;
    if (db) {
      const atomicBackfill = await withIdbTimeout(
        new Promise<{ ok: boolean; metas: WorkspaceSlotMeta[] }>((resolve) => {
          try {
            const tx = db.transaction([IDB_SLOTS_STORE, IDB_ASSETS_STORE], 'readwrite');
            const slotsStore = tx.objectStore(IDB_SLOTS_STORE);
            const assetsStore = tx.objectStore(IDB_ASSETS_STORE);
            const allReq = slotsStore.getAll();
            let metas: WorkspaceSlotMeta[] = [];
            allReq.onsuccess = () => {
              const items = Array.isArray(allReq.result)
                ? (allReq.result as WorkspaceSlotRecord[])
                : [];
              const mergedById = new Map<string, WorkspaceSlotMeta>();
              for (const r of items) {
                if (r?.meta?.id && typeof r.meta.updatedAt === 'number') {
                  mergedById.set(r.meta.id, r.meta);
                }
              }
              const toCopyToIdb: WorkspaceSlotRecord[] = [];
              for (const lsRec of legacyLsRecords) {
                if (!lsRec?.meta?.id || typeof lsRec.meta.updatedAt !== 'number') continue;
                const existing = mergedById.get(lsRec.meta.id);
                if (!existing || lsRec.meta.updatedAt > existing.updatedAt) {
                  mergedById.set(lsRec.meta.id, lsRec.meta);
                  toCopyToIdb.push(lsRec);
                }
              }
              metas = Array.from(mergedById.values())
                .sort((a, b) => b.updatedAt - a.updatedAt)
                .slice(0, MAX_WORKSPACE_SLOTS);
              const keptIds = new Set(metas.map((m) => m.id));
              for (const r of items) {
                if (r?.meta?.id && !keptIds.has(r.meta.id)) {
                  slotsStore.delete(r.meta.id);
                }
              }
              for (const rec of toCopyToIdb) {
                if (keptIds.has(rec.meta.id)) {
                  try {
                    slotsStore.put(rec);
                  } catch {
                    // Skip corrupt legacy slot records rather than aborting transaction
                  }
                }
              }
              assetsStore.put(metas, SLOTS_META_INDEX_KEY);
            };
            tx.oncomplete = () => resolve({ ok: true, metas });
            tx.onerror = () => resolve({ ok: false, metas: [] });
            tx.onabort = () => resolve({ ok: false, metas: [] });
          } catch {
            clearSharedDbPromise(dbPromise);
            resolve({ ok: false, metas: [] });
          }
        }),
        IDB_TX_TIMEOUT_MS,
        { ok: false, metas: [] }
      );
      if (atomicBackfill.ok) {
        if (legacyLsRecords.length > 0) cleanupLegacySlotKeys();
        return atomicBackfill.metas;
      }
    }

    return legacyLsRecords
      .map((r) => r.meta)
      .filter((m) => Boolean(m && typeof m.id === 'string' && typeof m.updatedAt === 'number'))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_WORKSPACE_SLOTS);
  });
}

function pinSavedMetaAtCap(
  savedMeta: WorkspaceSlotMeta,
  otherMetas: WorkspaceSlotMeta[]
): { kept: WorkspaceSlotMeta[]; evicted: WorkspaceSlotMeta[] } {
  const sortedOthers = otherMetas
    .filter((m) => m && typeof m.id === 'string' && m.id !== savedMeta.id && typeof m.updatedAt === 'number')
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const keptOthers = sortedOthers.slice(0, Math.max(0, MAX_WORKSPACE_SLOTS - 1));
  const evicted = sortedOthers.slice(Math.max(0, MAX_WORKSPACE_SLOTS - 1));
  const kept = [savedMeta, ...keptOthers].sort((a, b) => b.updatedAt - a.updatedAt);
  return { kept, evicted };
}

async function idbSaveWorkspaceSlotAtomic(
  record: WorkspaceSlotRecord,
  legacyRecords: WorkspaceSlotRecord[] = []
): Promise<{ ok: boolean; evictedCount: number }> {
  const dbPromise = openWorkspaceDb();
  const db = await dbPromise;
  if (!db) return { ok: false, evictedCount: 0 };
  return withIdbTimeout(
    new Promise<{ ok: boolean; evictedCount: number }>((resolve) => {
      let evictedCount = 0;
      try {
        const tx = db.transaction([IDB_SLOTS_STORE, IDB_ASSETS_STORE], 'readwrite');
        const slotsStore = tx.objectStore(IDB_SLOTS_STORE);
        const assetsStore = tx.objectStore(IDB_ASSETS_STORE);
        slotsStore.put(record);
        const indexReq = assetsStore.get(SLOTS_META_INDEX_KEY);

        indexReq.onsuccess = () => {
          const existingRaw = indexReq.result;
          if (Array.isArray(existingRaw)) {
            const existingMetas = existingRaw.filter(
              (m): m is WorkspaceSlotMeta => Boolean(m && typeof m.id === 'string')
            );
            const seenIds = new Set<string>([record.meta.id, ...existingMetas.map((m) => m.id)]);
            const migratedRecords: WorkspaceSlotRecord[] = [];
            for (const leg of legacyRecords) {
              if (
                leg?.meta &&
                typeof leg.meta.id === 'string' &&
                leg.meta.id.trim() &&
                !seenIds.has(leg.meta.id)
              ) {
                seenIds.add(leg.meta.id);
                migratedRecords.push(leg);
              }
            }
            const { kept, evicted } = pinSavedMetaAtCap(record.meta, [
              ...existingMetas,
              ...migratedRecords.map((r) => r.meta),
            ]);
            const keptIds = new Set(kept.map((m) => m.id));
            for (const leg of migratedRecords) {
              if (!keptIds.has(leg.meta.id)) continue;
              try {
                slotsStore.put(leg);
              } catch {
                // Skip corrupt legacy slot record
              }
            }
            evictedCount = evicted.length;
            assetsStore.put(kept, SLOTS_META_INDEX_KEY);
            for (const e of evicted) {
              if (existingMetas.some((m) => m.id === e.id)) {
                slotsStore.delete(e.id);
              }
            }
            return;
          }

          const allReq = slotsStore.getAll();
          allReq.onsuccess = () => {
            const items = Array.isArray(allReq.result)
              ? (allReq.result as WorkspaceSlotRecord[])
              : [];
            const seenIds = new Set(items.map((r) => r?.meta?.id).filter(Boolean));
            const mergedOthers: WorkspaceSlotMeta[] = [];
            for (const r of items) {
              if (r?.meta?.id && r.meta.id !== record.meta.id) {
                mergedOthers.push(r.meta);
              }
            }
            const migratedRecords: WorkspaceSlotRecord[] = [];
            for (const leg of legacyRecords) {
              if (
                leg?.meta &&
                typeof leg.meta.id === 'string' &&
                leg.meta.id.trim() &&
                leg.meta.id !== record.meta.id &&
                !seenIds.has(leg.meta.id)
              ) {
                seenIds.add(leg.meta.id);
                migratedRecords.push(leg);
                mergedOthers.push(leg.meta);
              }
            }
            const { kept, evicted } = pinSavedMetaAtCap(record.meta, mergedOthers);
            const keptIds = new Set(kept.map((m) => m.id));
            for (const leg of migratedRecords) {
              if (!keptIds.has(leg.meta.id)) continue;
              try {
                slotsStore.put(leg);
              } catch {
                // Skip corrupt legacy slot record
              }
            }
            evictedCount = evicted.length;
            assetsStore.put(kept, SLOTS_META_INDEX_KEY);
            for (const e of evicted) {
              if (seenIds.has(e.id) && !migratedRecords.some((m) => m.meta.id === e.id)) {
                slotsStore.delete(e.id);
              }
            }
          };
        };

        tx.oncomplete = () => resolve({ ok: true, evictedCount });
        tx.onerror = () => resolve({ ok: false, evictedCount: 0 });
        tx.onabort = () => resolve({ ok: false, evictedCount: 0 });
      } catch {
        clearSharedDbPromise(dbPromise);
        resolve({ ok: false, evictedCount: 0 });
      }
    }),
    IDB_TX_TIMEOUT_MS,
    { ok: false, evictedCount: 0 }
  );
}

export function saveWorkspaceSlot(
  name: string,
  card: CardState,
  prefs: WorkspacePrefs,
  existingId?: string | null
): Promise<{ meta: WorkspaceSlotMeta; ok: boolean; evictedCount?: number }> {
  return enqueueSlotsOp(async () => {
    const sanitizedName = sanitizeSingleLine(name, 48, '').trim();
    const sanitizedTitle = sanitizeSingleLine(card.content.title, 48, '').trim();
    const cleanName = sanitizedName || sanitizedTitle || 'Untitled Session';
    const id = existingId || `slot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const meta: WorkspaceSlotMeta = {
      id,
      name: cleanName,
      updatedAt: Date.now(),
      format: card.format,
      preset: card.preset,
      titlePreview: card.content.title.trim() || 'UNTITLED CARD',
    };
    const cleanCard = prepareCardForExportJson(card, {
      stripDisabledFrame: false,
      stripRevertedArt: false,
    });
    const record: WorkspaceSlotRecord = {
      meta,
      card: cleanCard,
      prefs: { ...prefs, activeSlotId: id },
    };

    const legacyRecords = loadLocalStorageSlotRecords();
    const idbRes = await idbSaveWorkspaceSlotAtomic(record, legacyRecords);
    if (idbRes.ok) {
      cleanupLegacySlotKeys();
      notifyOtherTabsSlotsChanged();
      return { meta, ok: true, evictedCount: idbRes.evictedCount };
    }

    // Only fall back to localStorage when IndexedDB is unavailable (not when IDB already owns the index)
    const existingIndex = await idbGet<WorkspaceSlotMeta[]>(IDB_ASSETS_STORE, SLOTS_META_INDEX_KEY);
    if (existingIndex.ok && Array.isArray(existingIndex.value)) {
      return { meta, ok: false };
    }

    try {
      const storage = getSafeLocalStorage();
      if (!storage) return { meta, ok: false };
      const sortedOthers = legacyRecords
        .filter((r) => r?.meta?.id && r.meta.id !== id)
        .sort((a, b) => b.meta.updatedAt - a.meta.updatedAt);
      const evictedCount = Math.max(0, sortedOthers.length + 1 - MAX_WORKSPACE_SLOTS);
      const next = [record, ...sortedOthers.slice(0, Math.max(0, MAX_WORKSPACE_SLOTS - 1))].sort(
        (a, b) => b.meta.updatedAt - a.meta.updatedAt
      );
      storage.setItem(WORKSPACE_SLOTS_STORAGE_KEY, JSON.stringify(next));
      if (!isLegacySlotsCleaned()) {
        for (const k of LEGACY_SLOTS_STORAGE_KEYS) storage.removeItem(k);
        markLegacySlotsCleaned();
      }
      notifyOtherTabsSlotsChanged();
      return { meta, ok: true, evictedCount };
    } catch {
      return { meta, ok: false };
    }
  });
}

export function loadWorkspaceSlot(slotId: string): Promise<WorkspaceSlotRecord | null> {
  return enqueueSlotsOp(async () => {
    const fromIdb = await idbGet<WorkspaceSlotRecord>(IDB_SLOTS_STORE, slotId);
    if (fromIdb.ok && fromIdb.value) {
      const validated = validateCardJson(fromIdb.value.card, { preserveRevertedArt: true });
      if (!validated.ok) return null;
      return {
        meta: fromIdb.value.meta,
        card: validated.card,
        prefs: sanitizeWorkspacePrefs(fromIdb.value.prefs),
      };
    }

    try {
      const found = loadLocalStorageSlotRecords().find((r) => r?.meta?.id === slotId);
      if (!found) return null;
      const validated = validateCardJson(found.card, { preserveRevertedArt: true });
      if (!validated.ok) return null;
      return {
        meta: found.meta,
        card: validated.card,
        prefs: sanitizeWorkspacePrefs(found.prefs),
      };
    } catch {
      return null;
    }
  });
}

export function renameWorkspaceSlot(
  slotId: string,
  newName: string
): Promise<{ ok: boolean; meta?: WorkspaceSlotMeta }> {
  return enqueueSlotsOp(async () => {
    const cleanName = sanitizeSingleLine(newName.trim(), 48, '').trim();
    if (!cleanName) return { ok: false };
    const dbPromise = openWorkspaceDb();
    const db = await dbPromise;
    if (db) {
      const res = await withIdbTimeout(
        new Promise<{ ok: boolean; meta?: WorkspaceSlotMeta }>((resolve) => {
          try {
            const tx = db.transaction([IDB_SLOTS_STORE, IDB_ASSETS_STORE], 'readwrite');
            const slotsStore = tx.objectStore(IDB_SLOTS_STORE);
            const assetsStore = tx.objectStore(IDB_ASSETS_STORE);
            const getReq = slotsStore.get(slotId);
            let updatedMeta: WorkspaceSlotMeta | undefined;
            getReq.onsuccess = () => {
              const rec = getReq.result as WorkspaceSlotRecord | undefined;
              if (!rec?.meta) return;
              updatedMeta = { ...rec.meta, name: cleanName, updatedAt: Date.now() };
              slotsStore.put({ ...rec, meta: updatedMeta });
              const indexReq = assetsStore.get(SLOTS_META_INDEX_KEY);
              indexReq.onsuccess = () => {
                if (Array.isArray(indexReq.result)) {
                  const nextMetas = (indexReq.result as WorkspaceSlotMeta[])
                    .filter((m): m is WorkspaceSlotMeta => Boolean(m && typeof m.id === 'string' && typeof m.updatedAt === 'number'))
                    .map((m) => (m.id === slotId ? updatedMeta! : m))
                    .sort((a, b) => b.updatedAt - a.updatedAt);
                  assetsStore.put(nextMetas, SLOTS_META_INDEX_KEY);
                }
              };
            };
            tx.oncomplete = () => resolve(updatedMeta ? { ok: true, meta: updatedMeta } : { ok: false });
            tx.onerror = () => resolve({ ok: false });
            tx.onabort = () => resolve({ ok: false });
          } catch {
            clearSharedDbPromise(dbPromise);
            resolve({ ok: false });
          }
        }),
        IDB_TX_TIMEOUT_MS,
        { ok: false }
      );
      if (res.ok) {
        notifyOtherTabsSlotsChanged();
        return res;
      }
    }
    // Only fall back to localStorage when IndexedDB is unavailable (not when IDB owns the index)
    const existingIndex = await idbGet<WorkspaceSlotMeta[]>(IDB_ASSETS_STORE, SLOTS_META_INDEX_KEY);
    if (existingIndex.ok && Array.isArray(existingIndex.value)) {
      return { ok: false };
    }
    try {
      const storage = getSafeLocalStorage();
      if (!storage) return { ok: false };
      for (const key of [WORKSPACE_SLOTS_STORAGE_KEY, ...LEGACY_SLOTS_STORAGE_KEYS]) {
        const raw = storage.getItem(key);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw) as WorkspaceSlotRecord[];
          if (!Array.isArray(parsed)) continue;
          const validList = parsed.filter((r) => Boolean(r?.meta?.id && typeof r.meta.updatedAt === 'number' && r.card));
          let updatedMeta: WorkspaceSlotMeta | undefined;
          const next = validList.map((r) => {
            if (r.meta.id !== slotId) return r;
            updatedMeta = { ...r.meta, name: cleanName, updatedAt: Date.now() };
            return { ...r, meta: updatedMeta };
          });
          if (updatedMeta) {
            const sorted = next.slice().sort((a, b) => b.meta.updatedAt - a.meta.updatedAt);
            storage.setItem(key, JSON.stringify(sorted));
            notifyOtherTabsSlotsChanged();
            return { ok: true, meta: updatedMeta };
          }
        } catch {
          // Ignore malformed key
        }
      }
    } catch {
      return { ok: false };
    }
    return { ok: false };
  });
}

export function deleteWorkspaceSlot(slotId: string): Promise<boolean> {
  return enqueueSlotsOp(async () => {
    const hasIdbGlobal = typeof indexedDB !== 'undefined';
    let idbOk = !hasIdbGlobal;
    const dbPromise = openWorkspaceDb();
    const db = await dbPromise;
    if (db) {
      idbOk = await withIdbTimeout(
        new Promise<boolean>((resolve) => {
          try {
            const tx = db.transaction([IDB_SLOTS_STORE, IDB_ASSETS_STORE], 'readwrite');
            const slotsStore = tx.objectStore(IDB_SLOTS_STORE);
            const assetsStore = tx.objectStore(IDB_ASSETS_STORE);
            slotsStore.delete(slotId);
            const indexReq = assetsStore.get(SLOTS_META_INDEX_KEY);
            indexReq.onsuccess = () => {
              if (Array.isArray(indexReq.result)) {
                const nextMetas = (indexReq.result as WorkspaceSlotMeta[]).filter(
                  (m) => m && m.id !== slotId
                );
                assetsStore.put(nextMetas, SLOTS_META_INDEX_KEY);
              }
            };
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
            tx.onabort = () => resolve(false);
          } catch {
            clearSharedDbPromise(dbPromise);
            resolve(false);
          }
        }),
        IDB_TX_TIMEOUT_MS,
        false
      );
    }
    let lsOk = true;
    let removedFromLs = false;
    try {
      const storage = getSafeLocalStorage();
      if (storage) {
        for (const key of [WORKSPACE_SLOTS_STORAGE_KEY, ...LEGACY_SLOTS_STORAGE_KEYS]) {
          const raw = storage.getItem(key);
          if (!raw) continue;
          let list: WorkspaceSlotRecord[];
          try {
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) continue;
            list = parsed as WorkspaceSlotRecord[];
          } catch {
            // Ignore malformed slot key
            continue;
          }
          const next = list.filter((r) => r?.meta?.id !== slotId);
          if (next.length !== list.length) {
            if (next.length === 0) storage.removeItem(key);
            else storage.setItem(key, JSON.stringify(next));
            removedFromLs = true;
          }
        }
      }
    } catch {
      lsOk = false;
    }
    const deletedOk = (db ? idbOk : idbOk || removedFromLs) && lsOk;
    if (deletedOk) {
      notifyOtherTabsSlotsChanged();
    }
    return deletedOk;
  });
}
