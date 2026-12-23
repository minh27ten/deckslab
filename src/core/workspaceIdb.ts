import {
  CUSTOM_ICONS_STORAGE_KEY,
  CUSTOM_PRESETS_STORAGE_KEY,
  IDB_DB_NAME,
  WORKSPACE_SLOTS_SYNC_KEY,
} from './edition';

export const CUSTOM_PRESETS_SYNC_KEY = `${CUSTOM_PRESETS_STORAGE_KEY}:sync`;
export const CUSTOM_ICONS_SYNC_KEY = `${CUSTOM_ICONS_STORAGE_KEY}:sync`;

export const MAX_WORKSPACE_SLOTS = 24;
export const IDB_DB_VERSION = 2;
export const IDB_ASSETS_STORE = 'assets';
export const IDB_SLOTS_STORE = 'slots';
export const IDB_PRESETS_STORE = 'presets';
export const IDB_ICONS_STORE = 'icons';
export const SLOTS_META_INDEX_KEY = 'slots:meta-index';

export const MAX_LS_MIRROR_CHARS = 180_000;
export const IDB_TX_TIMEOUT_MS = 5000;
export const IDB_RECOVERY_TIMEOUT_MS = 1200;
const IDB_OPEN_TIMEOUT_MS = 2500;

let syncTokenSeq = 0;
let sharedDbPromise: Promise<IDBDatabase | null> | null = null;
let dbOpenGen = 0;
let idbUnavailable = false;
let idbDraftQueue: Promise<unknown> = Promise.resolve();
let idbSlotsQueue: Promise<unknown> = Promise.resolve();
let presetsWriteQueue: Promise<unknown> = Promise.resolve();
let iconsWriteQueue: Promise<unknown> = Promise.resolve();
let idbAssetGen = 0;
let lastMigratedLegacyDraftPrefix: string | null = null;
let legacySlotsCleaned = false;
let legacyPresetsCleaned = false;
let legacyIconsCleaned = false;

export const idbAssetCache = {
  art: undefined as string | null | undefined,
  frame: undefined as string | null | undefined,
  overlaysSig: undefined as string | undefined,
  iconsSig: undefined as string | undefined,
  fontsSig: undefined as string | undefined,
};

const MAX_SIG_MEMO_ENTRIES = 64;
const MAX_SIG_MEMO_TOTAL_CHARS = 64_000_000;
const dataUrlSigMemo = new Map<string, string>();
let dataUrlSigMemoChars = 0;

export function clearDataUrlSigMemo(): void {
  dataUrlSigMemo.clear();
  dataUrlSigMemoChars = 0;
}

export function sampleDataUrlSignature(url: string): string {
  const len = url.length;
  if (len === 0) return '0';
  const memoized = dataUrlSigMemo.get(url);
  if (memoized !== undefined) {
    // Refresh LRU recency
    dataUrlSigMemo.delete(url);
    dataUrlSigMemo.set(url, memoized);
    return memoized;
  }
  let h1 = 2166136261;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < len; i++) {
    const c = url.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ (c + i), 2246822519);
  }
  const sig = `${len}:${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`;
  if (len <= MAX_SIG_MEMO_TOTAL_CHARS / 2) {
    while (
      dataUrlSigMemo.size >= MAX_SIG_MEMO_ENTRIES ||
      (dataUrlSigMemo.size > 0 && dataUrlSigMemoChars + len > MAX_SIG_MEMO_TOTAL_CHARS)
    ) {
      const oldestKey = dataUrlSigMemo.keys().next().value;
      if (oldestKey === undefined) break;
      dataUrlSigMemo.delete(oldestKey);
      dataUrlSigMemoChars = Math.max(0, dataUrlSigMemoChars - oldestKey.length);
    }
    dataUrlSigMemo.set(url, sig);
    dataUrlSigMemoChars += len;
  }
  return sig;
}

export function getSharedDbPromise(): Promise<IDBDatabase | null> | null {
  return sharedDbPromise;
}

export function clearSharedDbPromise(expected?: Promise<IDBDatabase | null> | null): void {
  if (!expected || sharedDbPromise === expected) {
    sharedDbPromise = null;
  }
}

export function isIdbUnavailable(): boolean {
  return idbUnavailable;
}

export function getIdbAssetGen(): number {
  return idbAssetGen;
}

export function bumpIdbAssetGen(): number {
  return ++idbAssetGen;
}

export function getLastMigratedLegacyDraftPrefix(): string | null {
  return lastMigratedLegacyDraftPrefix;
}

export function setLastMigratedLegacyDraftPrefix(prefix: string | null): void {
  lastMigratedLegacyDraftPrefix = prefix;
}

export function isLegacySlotsCleaned(): boolean {
  return legacySlotsCleaned;
}

export function markLegacySlotsCleaned(): void {
  legacySlotsCleaned = true;
}

export function isLegacyListCleaned(queue: 'presets' | 'icons'): boolean {
  return queue === 'presets' ? legacyPresetsCleaned : legacyIconsCleaned;
}

export function markLegacyListCleaned(queue: 'presets' | 'icons'): void {
  if (queue === 'presets') legacyPresetsCleaned = true;
  else legacyIconsCleaned = true;
}

export function resetIdbAssetCache(): void {
  idbAssetGen++;
  idbUnavailable = false;
  lastMigratedLegacyDraftPrefix = null;
  legacySlotsCleaned = false;
  legacyPresetsCleaned = false;
  legacyIconsCleaned = false;
  idbAssetCache.art = undefined;
  idbAssetCache.frame = undefined;
  idbAssetCache.overlaysSig = undefined;
  idbAssetCache.iconsSig = undefined;
  idbAssetCache.fontsSig = undefined;
  clearDataUrlSigMemo();
}

export function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
      return window.localStorage;
    }
    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }
  } catch {
    // Restricted storage access
  }
  return null;
}

export function getStorageItemWithLegacy(
  primaryKey: string,
  legacyKeys: readonly string[]
): string | null {
  const storage = getSafeLocalStorage();
  if (!storage) return null;
  const primary = storage.getItem(primaryKey);
  if (primary !== null) return primary;
  for (const key of legacyKeys) {
    const val = storage.getItem(key);
    if (val !== null) return val;
  }
  return null;
}

export function notifyOtherTabsKeyChanged(syncKey: string): void {
  try {
    const storage = getSafeLocalStorage();
    if (!storage) return;
    storage.setItem(syncKey, `${Date.now()}-${++syncTokenSeq}`);
  } catch {
    // Ignore storage quota or restricted context
  }
}

export function notifyOtherTabsSlotsChanged(): void {
  notifyOtherTabsKeyChanged(WORKSPACE_SLOTS_SYNC_KEY);
}

export function withIdbTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, timeoutMs);
    promise.then(
      (val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      }
    );
  });
}

export function enqueueDraftIdbOp<T>(op: () => Promise<T>): Promise<T> {
  const next = idbDraftQueue.then(op, op);
  idbDraftQueue = next.catch(() => {});
  return next;
}

export function enqueueSlotsOp<T>(op: () => Promise<T>): Promise<T> {
  const next = idbSlotsQueue.then(op, op);
  idbSlotsQueue = next.catch(() => {});
  return next;
}

export function enqueueListWrite<T>(queue: 'presets' | 'icons', op: () => Promise<T>): Promise<T> {
  if (queue === 'presets') {
    const next = presetsWriteQueue.then(op, op);
    presetsWriteQueue = next.catch(() => {});
    return next;
  }
  const next = iconsWriteQueue.then(op, op);
  iconsWriteQueue = next.catch(() => {});
  return next;
}

function isPermanentIdbDisableError(err: unknown): boolean {
  const name =
    typeof err === 'object' && err !== null && 'name' in err
      ? (err as { name?: unknown }).name
      : undefined;
  return name === 'SecurityError' || name === 'InvalidStateError';
}

export function openWorkspaceDb(): Promise<IDBDatabase | null> {
  let thisPromise: Promise<IDBDatabase | null> | null = null;
  try {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (sharedDbPromise) return sharedDbPromise;
    const myGen = dbOpenGen;
    thisPromise = new Promise((resolve) => {
      let settled = false;
      let blocked = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (db: IDBDatabase | null) => {
        if (settled) return;
        settled = true;
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        if (!db && sharedDbPromise === thisPromise) {
          sharedDbPromise = null;
        }
        resolve(db);
      };
      try {
        timer = setTimeout(() => {
          blocked = true;
          finish(null);
        }, IDB_OPEN_TIMEOUT_MS);
        const req = indexedDB.open(IDB_DB_NAME, IDB_DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_ASSETS_STORE)) {
            db.createObjectStore(IDB_ASSETS_STORE);
          }
          if (!db.objectStoreNames.contains(IDB_SLOTS_STORE)) {
            db.createObjectStore(IDB_SLOTS_STORE, { keyPath: 'meta.id' });
          }
          if (!db.objectStoreNames.contains(IDB_PRESETS_STORE)) {
            db.createObjectStore(IDB_PRESETS_STORE);
          }
          if (!db.objectStoreNames.contains(IDB_ICONS_STORE)) {
            db.createObjectStore(IDB_ICONS_STORE);
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          if (blocked || settled || myGen !== dbOpenGen) {
            db.close();
            if (!settled) finish(null);
            return;
          }
          idbUnavailable = false;
          db.onversionchange = () => {
            db.close();
            if (sharedDbPromise === thisPromise) {
              sharedDbPromise = null;
            }
          };
          db.onclose = () => {
            if (sharedDbPromise === thisPromise) {
              sharedDbPromise = null;
            }
          };
          finish(db);
        };
        req.onerror = () => {
          if (isPermanentIdbDisableError(req.error)) {
            idbUnavailable = true;
          }
          finish(null);
        };
        req.onblocked = () => {
          blocked = true;
          finish(null);
        };
      } catch (err) {
        if (isPermanentIdbDisableError(err)) {
          idbUnavailable = true;
        }
        finish(null);
      }
    });
    sharedDbPromise = thisPromise;
    return thisPromise;
  } catch (err) {
    if (isPermanentIdbDisableError(err)) {
      idbUnavailable = true;
    }
    if (!thisPromise || sharedDbPromise === thisPromise) {
      sharedDbPromise = null;
    }
    return Promise.resolve(null);
  }
}

export async function idbPut(storeName: string, value: unknown, key?: string): Promise<boolean> {
  const dbPromise = openWorkspaceDb();
  const db = await dbPromise;
  if (!db) return false;
  return withIdbTimeout(
    new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        if (key !== undefined) {
          store.put(value, key);
        } else {
          store.put(value);
        }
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

export async function idbGet<T>(
  storeName: string,
  key: string
): Promise<{ ok: boolean; value: T | null }> {
  const dbPromise = openWorkspaceDb();
  const db = await dbPromise;
  if (!db) return { ok: false, value: null };
  return withIdbTimeout(
    new Promise<{ ok: boolean; value: T | null }>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const req = store.get(key);
        let settled = false;
        req.onsuccess = () => {
          settled = true;
          resolve({ ok: true, value: (req.result as T | undefined) ?? null });
        };
        req.onerror = () => {
          if (!settled) {
            settled = true;
            resolve({ ok: false, value: null });
          }
        };
        tx.onabort = () => {
          if (!settled) {
            settled = true;
            resolve({ ok: false, value: null });
          }
        };
      } catch {
        clearSharedDbPromise(dbPromise);
        resolve({ ok: false, value: null });
      }
    }),
    IDB_TX_TIMEOUT_MS,
    { ok: false, value: null }
  );
}

export async function idbDelete(storeName: string, key: string): Promise<boolean> {
  const dbPromise = openWorkspaceDb();
  const db = await dbPromise;
  if (!db) return false;
  return withIdbTimeout(
    new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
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

export async function idbClearStore(storeName: string): Promise<boolean> {
  const dbPromise = openWorkspaceDb();
  const db = await dbPromise;
  if (!db) return false;
  return withIdbTimeout(
    new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        clearSharedDbPromise(dbPromise);
        resolve(false);
      }
    }),
    IDB_RECOVERY_TIMEOUT_MS,
    false
  );
}

export async function deleteWorkspaceDbHard(): Promise<void> {
  dbOpenGen++;
  const prevPromise = sharedDbPromise;
  sharedDbPromise = null;
  try {
    if (prevPromise) {
      const db = await withIdbTimeout(prevPromise, 400, null);
      db?.close();
    }
    if (typeof indexedDB !== 'undefined') {
      await withIdbTimeout(
        new Promise<void>((resolve) => {
          try {
            const req = indexedDB.deleteDatabase(IDB_DB_NAME);
            req.onsuccess = () => resolve();
            req.onerror = () => resolve();
            req.onblocked = () => resolve();
          } catch {
            resolve();
          }
        }),
        IDB_RECOVERY_TIMEOUT_MS,
        undefined
      );
    }
  } catch {
    // Ignore DB deletion failures
  }
}
