import {
  CUSTOM_ICONS_STORAGE_KEY,
  CUSTOM_PRESETS_STORAGE_KEY,
  DRAFT_ART_STORAGE_KEY,
  DRAFT_IDB_FLAGS_KEY,
  DRAFT_STORAGE_KEY,
  DRAFT_STRIPPED_ART_KEY,
  LEGACY_DRAFT_ART_STORAGE_KEYS,
  LEGACY_DRAFT_IDB_FLAGS_KEYS,
  LEGACY_DRAFT_STORAGE_KEYS,
  LEGACY_DRAFT_STRIPPED_ART_KEYS,
  LEGACY_ICONS_STORAGE_KEYS,
  LEGACY_PREFS_STORAGE_KEYS,
  LEGACY_PRESETS_STORAGE_KEYS,
  LEGACY_SLOTS_STORAGE_KEYS,
  WORKSPACE_PREFS_STORAGE_KEY,
  WORKSPACE_SLOTS_STORAGE_KEY,
  WORKSPACE_SLOTS_SYNC_KEY,
} from './edition';
import { mergeCustomIcons } from './iconLibrary';
import {
  clearDataUrlSigMemo,
  CUSTOM_ICONS_SYNC_KEY,
  CUSTOM_PRESETS_SYNC_KEY,
  deleteWorkspaceDbHard,
  enqueueDraftIdbOp,
  enqueueListWrite,
  enqueueSlotsOp,
  getSafeLocalStorage,
  IDB_ASSETS_STORE,
  IDB_ICONS_STORE,
  IDB_PRESETS_STORE,
  IDB_RECOVERY_TIMEOUT_MS,
  IDB_SLOTS_STORE,
  idbClearStore,
  idbDelete,
  MAX_WORKSPACE_SLOTS,
  notifyOtherTabsKeyChanged,
  notifyOtherTabsSlotsChanged,
  resetIdbAssetCache,
  sampleDataUrlSignature,
  SLOTS_META_INDEX_KEY,
  withIdbTimeout,
} from './workspaceIdb';
import {
  createDefaultWorkspacePrefs,
  loadWorkspacePrefsSync,
  sanitizeWorkspacePrefs,
  saveWorkspacePrefsSync,
  type WorkspacePrefs,
} from './workspacePrefs';
import {
  buildFontsDirtySig,
  buildOverlaysDirtySig,
  cleanupLegacyDraftStorageKeys,
  clearAllWorkspaceDraftStorage,
  hydrateDraftAssetsFromIdb,
  loadDraftIdbFlagsSync,
  loadInitialDraftSync,
  persistDraftAssetsToIdb,
  saveDraftIdbFlagsSync,
  shouldHydrateFontsFromIdb,
  shouldHydrateOverlaysFromIdb,
  type DraftAssetDomain,
  type DraftIdbFlags,
} from './draftStorage';
import {
  deleteWorkspaceSlot,
  listWorkspaceSlots,
  loadWorkspaceSlot,
  renameWorkspaceSlot,
  saveWorkspaceSlot,
  type WorkspaceSlotMeta,
  type WorkspaceSlotRecord,
} from './slotStorage';
import {
  loadCustomIcons,
  loadCustomPresets,
  loadCustomPresetsWithStatus,
  saveCustomIcons,
  saveCustomPresets,
} from './customLibraryStorage';

export {
  buildFontsDirtySig,
  buildOverlaysDirtySig,
  cleanupLegacyDraftStorageKeys,
  clearAllWorkspaceDraftStorage,
  clearDataUrlSigMemo,
  createDefaultWorkspacePrefs,
  CUSTOM_ICONS_SYNC_KEY,
  CUSTOM_PRESETS_SYNC_KEY,
  deleteWorkspaceSlot,
  hydrateDraftAssetsFromIdb,
  listWorkspaceSlots,
  loadCustomIcons,
  loadCustomPresets,
  loadCustomPresetsWithStatus,
  loadDraftIdbFlagsSync,
  loadInitialDraftSync,
  loadWorkspacePrefsSync,
  loadWorkspaceSlot,
  MAX_WORKSPACE_SLOTS,
  mergeCustomIcons,
  persistDraftAssetsToIdb,
  renameWorkspaceSlot,
  resetIdbAssetCache,
  sampleDataUrlSignature,
  sanitizeWorkspacePrefs,
  saveCustomIcons,
  saveCustomPresets,
  saveDraftIdbFlagsSync,
  saveWorkspacePrefsSync,
  saveWorkspaceSlot,
  shouldHydrateFontsFromIdb,
  shouldHydrateOverlaysFromIdb,
  type DraftAssetDomain,
  type DraftIdbFlags,
  type WorkspacePrefs,
  type WorkspaceSlotMeta,
  type WorkspaceSlotRecord,
};

export function clearDraftAndSessionsLocalStorageSync(): void {
  resetIdbAssetCache();
  try {
    const storage = getSafeLocalStorage();
    if (!storage) return;
    storage.removeItem(DRAFT_STORAGE_KEY);
    storage.removeItem(DRAFT_ART_STORAGE_KEY);
    storage.removeItem(DRAFT_IDB_FLAGS_KEY);
    storage.removeItem(DRAFT_STRIPPED_ART_KEY);
    for (const legacyKey of LEGACY_DRAFT_STORAGE_KEYS) storage.removeItem(legacyKey);
    for (const legacyArtKey of LEGACY_DRAFT_ART_STORAGE_KEYS) storage.removeItem(legacyArtKey);
    for (const legacyFlagsKey of LEGACY_DRAFT_IDB_FLAGS_KEYS) storage.removeItem(legacyFlagsKey);
    for (const legacyStrippedKey of LEGACY_DRAFT_STRIPPED_ART_KEYS) storage.removeItem(legacyStrippedKey);
    storage.removeItem(WORKSPACE_PREFS_STORAGE_KEY);
    for (const k of LEGACY_PREFS_STORAGE_KEYS) storage.removeItem(k);
    storage.removeItem(WORKSPACE_SLOTS_STORAGE_KEY);
    storage.removeItem(WORKSPACE_SLOTS_SYNC_KEY);
    for (const k of LEGACY_SLOTS_STORAGE_KEYS) storage.removeItem(k);
  } catch {
    // Ignore storage restrictions
  }
}

export function clearAllRecoveryLocalStorageSync(): void {
  clearDraftAndSessionsLocalStorageSync();
  try {
    const storage = getSafeLocalStorage();
    if (!storage) return;
    storage.removeItem(CUSTOM_PRESETS_STORAGE_KEY);
    storage.removeItem(CUSTOM_PRESETS_SYNC_KEY);
    for (const k of LEGACY_PRESETS_STORAGE_KEYS) storage.removeItem(k);
    storage.removeItem(CUSTOM_ICONS_STORAGE_KEY);
    storage.removeItem(CUSTOM_ICONS_SYNC_KEY);
    for (const k of LEGACY_ICONS_STORAGE_KEYS) storage.removeItem(k);
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * Clears draft, workspace preferences, and saved session slots for ErrorBoundary recovery
 * while preserving Personal Custom Presets and Custom Icons.
 */
export async function clearDraftAndSessionsForRecovery(): Promise<void> {
  resetIdbAssetCache();
  try {
    await withIdbTimeout<void>(
      Promise.all([
        enqueueDraftIdbOp(() =>
          Promise.all([
            idbDelete(IDB_ASSETS_STORE, 'draft:artwork'),
            idbDelete(IDB_ASSETS_STORE, 'draft:frame'),
            idbDelete(IDB_ASSETS_STORE, 'draft:overlays'),
            idbDelete(IDB_ASSETS_STORE, 'draft:icons'),
            idbDelete(IDB_ASSETS_STORE, 'draft:fonts'),
          ])
        ),
        enqueueSlotsOp(() =>
          Promise.all([
            idbDelete(IDB_ASSETS_STORE, SLOTS_META_INDEX_KEY),
            idbClearStore(IDB_SLOTS_STORE),
          ])
        ),
      ]).then(() => undefined),
      IDB_RECOVERY_TIMEOUT_MS,
      undefined
    );
  } finally {
    clearDraftAndSessionsLocalStorageSync();
    notifyOtherTabsSlotsChanged();
  }
}

/**
 * Factory-resets all DeckSlab storage (drafts, sessions, preferences, custom presets, custom icons,
 * and deletes the IndexedDB database as a corruption fallback).
 */
export async function clearAllRecoveryStorage(): Promise<void> {
  resetIdbAssetCache();
  try {
    await withIdbTimeout<void>(
      Promise.all([
        enqueueDraftIdbOp(() =>
          Promise.all([
            idbDelete(IDB_ASSETS_STORE, 'draft:artwork'),
            idbDelete(IDB_ASSETS_STORE, 'draft:frame'),
            idbDelete(IDB_ASSETS_STORE, 'draft:overlays'),
            idbDelete(IDB_ASSETS_STORE, 'draft:icons'),
            idbDelete(IDB_ASSETS_STORE, 'draft:fonts'),
          ])
        ),
        enqueueSlotsOp(() =>
          Promise.all([
            idbDelete(IDB_ASSETS_STORE, SLOTS_META_INDEX_KEY),
            idbClearStore(IDB_SLOTS_STORE),
          ])
        ),
        enqueueListWrite('presets', () => idbDelete(IDB_PRESETS_STORE, 'list')),
        enqueueListWrite('icons', () => idbDelete(IDB_ICONS_STORE, 'list')),
      ]).then(() => undefined),
      IDB_RECOVERY_TIMEOUT_MS,
      undefined
    );
    await deleteWorkspaceDbHard();
  } finally {
    clearAllRecoveryLocalStorageSync();
    notifyOtherTabsSlotsChanged();
    notifyOtherTabsKeyChanged(CUSTOM_PRESETS_SYNC_KEY);
    notifyOtherTabsKeyChanged(CUSTOM_ICONS_SYNC_KEY);
  }
}
