import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CUSTOM_ICONS_STORAGE_KEY,
  CUSTOM_PRESETS_STORAGE_KEY,
  DRAFT_IDB_FLAGS_KEY,
  DRAFT_STORAGE_KEY,
  LEGACY_DRAFT_STORAGE_KEYS,
  LEGACY_ICONS_STORAGE_KEYS,
  LEGACY_PREFS_STORAGE_KEYS,
  LEGACY_PRESETS_STORAGE_KEYS,
  LEGACY_SLOTS_STORAGE_KEYS,
  WORKSPACE_SLOTS_STORAGE_KEY,
} from './edition';
import { MAX_IMAGE_OVERLAYS, MAX_STAGE_ZOOM, MIN_STAGE_ZOOM, validateCardJson } from './presets';
import { createBlankCard } from './sampleCards';
import { buildOverlaysDirtySig } from './draftStorage';
import {
  buildFontsDirtySig,
  clearAllRecoveryLocalStorageSync,
  clearAllRecoveryStorage,
  clearDataUrlSigMemo,
  clearDraftAndSessionsForRecovery,
  clearDraftAndSessionsLocalStorageSync,
  createDefaultWorkspacePrefs,
  deleteWorkspaceSlot,
  hydrateDraftAssetsFromIdb,
  listWorkspaceSlots,
  loadCustomIcons,
  loadCustomPresets,
  loadDraftIdbFlagsSync,
  loadInitialDraftSync,
  loadWorkspacePrefsSync,
  loadWorkspaceSlot,
  MAX_WORKSPACE_SLOTS,
  mergeCustomIcons,
  renameWorkspaceSlot,
  shouldHydrateFontsFromIdb,
  sampleDataUrlSignature,
  sanitizeWorkspacePrefs,
  saveCustomIcons,
  saveCustomPresets,
  saveDraftIdbFlagsSync,
  saveWorkspaceSlot,
  shouldHydrateOverlaysFromIdb,
} from './workspaceStorage';

test('sanitizeWorkspacePrefs clamps zoom 20..200 and safely validates hostile input', () => {
  const defaults = createDefaultWorkspacePrefs();
  assert.equal(defaults.zoomMode, 'fit');
  assert.equal(defaults.zoomPercent, 100);

  const sanitizedLow = sanitizeWorkspacePrefs({
    showGuides: true,
    includeBleed: true,
    viewMode: '3d',
    zoomMode: 'manual',
    zoomPercent: 5,
    autoOrbit: true,
    inspectorTab: 'style',
    activeSlotId: 'slot-123',
    savedCustomRarities: [
      { id: 'custom-mythic', label: 'Mythic', badge: '#ff2e93' },
      { id: 'bad', label: 'None', badge: '#000000' },
    ],
  });

  assert.equal(sanitizedLow.showGuides, true);
  assert.equal(sanitizedLow.includeBleed, true);
  assert.equal(sanitizedLow.viewMode, '3d');
  assert.equal(sanitizedLow.zoomMode, 'manual');
  assert.equal(sanitizedLow.zoomPercent, MIN_STAGE_ZOOM);
  assert.equal(sanitizedLow.inspectorTab, 'style');
  assert.equal(sanitizedLow.savedCustomRarities.length, 1);
  assert.equal(sanitizedLow.savedCustomRarities[0].badge, '#FF2E93');

  const sanitizedHigh = sanitizeWorkspacePrefs({
    zoomMode: 'manual',
    zoomPercent: 999,
    inspectorTab: 'invalid-tab',
  });
  assert.equal(sanitizedHigh.zoomPercent, MAX_STAGE_ZOOM);
  assert.equal(sanitizedHigh.inspectorTab, 'content');

  // Safe in Node runtime without localStorage
  assert.deepEqual(loadWorkspacePrefsSync(), defaults);
  assert.deepEqual(loadInitialDraftSync(), {
    card: null,
    restoredWithoutLargeArt: false,
  });
  saveDraftIdbFlagsSync({
    hasArt: true,
    artFileName: 'art.png',
    hasFrame: true,
    frameEnabled: false,
    frameFileName: null,
    hasOverlays: false,
    hasIcons: true,
    savedAt: 1,
  });
  assert.equal(loadDraftIdbFlagsSync(), null);
});

test('shouldHydrateOverlaysFromIdb and mergeCustomIcons prevent oversized overlay & icon library loss', () => {
  // Small <=180KB overlay present alongside stripped >180KB overlay MUST trigger IDB hydration
  assert.equal(
    shouldHydrateOverlaysFromIdb(1, {
      hasArt: false,
      artFileName: null,
      hasFrame: false,
      frameEnabled: false,
      frameFileName: null,
      hasOverlays: true,
      overlaysTruncated: true,
      overlayCount: 2,
      hasIcons: false,
      savedAt: 1,
    }),
    true
  );
  // Legacy flags without overlaysTruncated still check IDB when overlays exist
  assert.equal(
    shouldHydrateOverlaysFromIdb(1, {
      hasArt: false,
      artFileName: null,
      hasFrame: false,
      frameEnabled: false,
      frameFileName: null,
      hasOverlays: true,
      hasIcons: false,
      savedAt: 1,
    }),
    true
  );
  // Fully synced overlays do not need redundant IDB read
  assert.equal(
    shouldHydrateOverlaysFromIdb(2, {
      hasArt: false,
      artFileName: null,
      hasFrame: false,
      frameEnabled: false,
      frameFileName: null,
      hasOverlays: true,
      overlaysTruncated: false,
      overlayCount: 2,
      hasIcons: false,
      savedAt: 1,
    }),
    false
  );

  // mergeCustomIcons preserves global user icons while deduping incoming keys case-insensitively
  const merged = mergeCustomIcons(
    [{ key: 'wind', label: 'wind', dataUrl: 'data:image/png;base64,NEW' }],
    [
      { key: 'WIND', label: 'WIND', dataUrl: 'data:image/png;base64,OLD' },
      { key: 'BOSS', label: 'BOSS', dataUrl: 'data:image/png;base64,BOSS' },
    ]
  );
  assert.deepEqual(
    merged.map((i) => i.key),
    ['WIND', 'BOSS']
  );
  assert.equal(merged[0].dataUrl, 'data:image/png;base64,NEW');
});

test('v0.12 workspaceStorage migrates v0.11 drafts, enforces 48-char slot name cap, and clears full recovery state', async () => {
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.11:draft'));
  assert.ok(LEGACY_PREFS_STORAGE_KEYS.includes('deckslab:v0.11:workspace-prefs'));
  assert.ok(LEGACY_SLOTS_STORAGE_KEYS.includes('deckslab:v0.11:saved-slots'));
  assert.ok(LEGACY_PRESETS_STORAGE_KEYS.includes('deckslab:v0.11:custom-presets'));
  assert.ok(LEGACY_ICONS_STORAGE_KEYS.includes('deckslab:v0.11:custom-icons'));

  const store = new Map<string, string>();
  const mockLocalStorage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
  };

  const prevLsDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: mockLocalStorage,
  });

  try {
    const legacyCard = createBlankCard('tcg', 'poker');
    legacyCard.content.title = 'V011 MIGRATED CARD';
    store.set('deckslab:v0.11:draft', JSON.stringify(legacyCard));
    store.set('deckslab:v0.11:workspace-prefs', JSON.stringify({ showGuides: true, includeBleed: true }));

    const migratedDraft = loadInitialDraftSync();
    assert.equal(migratedDraft.card?.content.title, 'V011 MIGRATED CARD');
    const migratedPrefs = loadWorkspacePrefsSync();
    assert.equal(migratedPrefs.showGuides, true);
    assert.equal(migratedPrefs.includeBleed, true);

    // 48-char cap on saved session slot name
    const saveRes = await saveWorkspaceSlot('X'.repeat(80), legacyCard, migratedPrefs, null);
    assert.equal(saveRes.ok, true);
    assert.equal(saveRes.meta.name.length, 48);

    // clearAllRecoveryStorage removes current and legacy localStorage keys
    store.set(DRAFT_STORAGE_KEY, '{}');
    store.set(CUSTOM_PRESETS_STORAGE_KEY, '[]');
    store.set(CUSTOM_ICONS_STORAGE_KEY, '[]');
    await clearAllRecoveryStorage();
    assert.equal(store.get('deckslab:v0.11:draft'), undefined);
    assert.equal(store.get(DRAFT_STORAGE_KEY), undefined);
    assert.equal(store.get(CUSTOM_PRESETS_STORAGE_KEY), undefined);
    assert.equal(store.get(CUSTOM_ICONS_STORAGE_KEY), undefined);
  } finally {
    if (prevLsDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevLsDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
});

test('v0.13 workspaceStorage migrates v0.12 drafts cleanly', async () => {
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.12:draft'));
  assert.ok(LEGACY_PREFS_STORAGE_KEYS.includes('deckslab:v0.12:workspace-prefs'));
  assert.ok(LEGACY_SLOTS_STORAGE_KEYS.includes('deckslab:v0.12:saved-slots'));
  assert.ok(LEGACY_PRESETS_STORAGE_KEYS.includes('deckslab:v0.12:custom-presets'));
  assert.ok(LEGACY_ICONS_STORAGE_KEYS.includes('deckslab:v0.12:custom-icons'));

  const store = new Map<string, string>();
  const mockLocalStorage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
  };

  const prevLsDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: mockLocalStorage,
  });

  try {
    const v12Card = createBlankCard('noir', 'poker');
    v12Card.content.title = 'V012 MIGRATED CARD';
    store.set('deckslab:v0.12:draft', JSON.stringify(v12Card));
    store.set('deckslab:v0.12:workspace-prefs', JSON.stringify({ showGuides: true, includeBleed: false }));

    const migratedDraft = loadInitialDraftSync();
    assert.equal(migratedDraft.card?.content.title, 'V012 MIGRATED CARD');
    const migratedPrefs = loadWorkspacePrefsSync();
    assert.equal(migratedPrefs.showGuides, true);

    await clearAllRecoveryStorage();
    assert.equal(store.get('deckslab:v0.12:draft'), undefined);
    assert.equal(store.get(DRAFT_STORAGE_KEY), undefined);
  } finally {
    if (prevLsDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevLsDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
});

test('v0.14 workspaceStorage migrates v0.13 drafts, keeps empty tombstones, and returns boolean on slot delete', async () => {
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.13:draft'));
  assert.ok(LEGACY_PREFS_STORAGE_KEYS.includes('deckslab:v0.13:workspace-prefs'));
  assert.ok(LEGACY_SLOTS_STORAGE_KEYS.includes('deckslab:v0.13:saved-slots'));
  assert.ok(LEGACY_PRESETS_STORAGE_KEYS.includes('deckslab:v0.13:custom-presets'));
  assert.ok(LEGACY_ICONS_STORAGE_KEYS.includes('deckslab:v0.13:custom-icons'));

  const store = new Map<string, string>();
  const mockLocalStorage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
  };

  const prevLsDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: mockLocalStorage,
  });

  try {
    const v13Card = createBlankCard('minimal', 'poker');
    v13Card.content.title = 'V013 MIGRATED CARD';
    store.set('deckslab:v0.13:draft', JSON.stringify(v13Card));
    store.set('deckslab:v0.13:workspace-prefs', JSON.stringify({ showGuides: true, zoomPercent: 125 }));

    const migratedDraft = loadInitialDraftSync();
    assert.equal(migratedDraft.card?.content.title, 'V013 MIGRATED CARD');
    const migratedPrefs = loadWorkspacePrefsSync();
    assert.equal(migratedPrefs.showGuides, true);
    assert.equal(migratedPrefs.zoomPercent, 125);

    // Tombstones persist empty state over legacy keys instead of deleting
    assert.equal(await saveCustomPresets([]), true);
    assert.ok(store.get(CUSTOM_PRESETS_STORAGE_KEY) !== undefined);
    assert.deepEqual(await loadCustomPresets(), []);

    assert.equal(await saveCustomIcons([]), true);
    assert.ok(store.get(CUSTOM_ICONS_STORAGE_KEY) !== undefined);
    const loadedIcons = await loadCustomIcons();
    assert.equal(loadedIcons.ok, true);
    assert.deepEqual(loadedIcons.items, []);

    // Slot save & delete return clean status booleans in fallback localStorage mode
    const saved = await saveWorkspaceSlot('V14 Slot', v13Card, createDefaultWorkspacePrefs());
    assert.equal(saved.ok, true);
    const deleted = await deleteWorkspaceSlot(saved.meta.id);
    assert.equal(deleted, true);

    await clearAllRecoveryStorage();
    assert.equal(store.get('deckslab:v0.13:draft'), undefined);
    assert.equal(store.get(DRAFT_STORAGE_KEY), undefined);
  } finally {
    if (prevLsDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevLsDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
});

test('v0.15 workspaceStorage separates clearDraftAndSessionsForRecovery (preserves presets/icons) from clearAllRecoveryStorage', async () => {
  const store = new Map<string, string>();
  const mockLocalStorage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
  };

  const prevLsDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: mockLocalStorage,
  });

  try {
    const v14Card = createBlankCard('tcg', 'poker');
    v14Card.content.title = 'V014 MIGRATED CARD';
    store.set('deckslab:v0.14:draft', JSON.stringify(v14Card));
    assert.equal(loadInitialDraftSync().card?.content.title, 'V014 MIGRATED CARD');

    await saveCustomPresets([]);
    await saveCustomIcons([]);
    assert.ok(store.get(CUSTOM_PRESETS_STORAGE_KEY) !== undefined);
    assert.ok(store.get(CUSTOM_ICONS_STORAGE_KEY) !== undefined);

    await clearDraftAndSessionsForRecovery();
    assert.equal(store.get('deckslab:v0.14:draft'), undefined);
    assert.ok(store.get(CUSTOM_PRESETS_STORAGE_KEY) !== undefined);
    assert.ok(store.get(CUSTOM_ICONS_STORAGE_KEY) !== undefined);

    await clearAllRecoveryStorage();
    assert.equal(store.get(CUSTOM_PRESETS_STORAGE_KEY), undefined);
    assert.equal(store.get(CUSTOM_ICONS_STORAGE_KEY), undefined);
  } finally {
    if (prevLsDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevLsDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
});

test('v0.16 workspaceStorage supports slot rename, middle-byte asset signature, and reserved rarity blocking', async () => {
  const a = 'data:image/png;base64,' + 'A'.repeat(200) + 'X' + 'B'.repeat(200);
  const b = 'data:image/png;base64,' + 'A'.repeat(200) + 'Y' + 'B'.repeat(200);
  assert.notEqual(sampleDataUrlSignature(a), sampleDataUrlSignature(b));

  const sanitized = sanitizeWorkspacePrefs({
    savedCustomRarities: [
      { id: 'Rare', label: 'Fake Rare', badge: '#FF0000' },
      { id: 'custom-boss', label: 'Boss', badge: '#FF2E93' },
    ],
  });
  assert.equal(sanitized.savedCustomRarities.length, 1);
  assert.equal(sanitized.savedCustomRarities[0].id, 'custom-boss');

  const store = new Map<string, string>();
  const mockLocalStorage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
  };
  const prevLsDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: mockLocalStorage,
  });

  try {
    const saved = await saveWorkspaceSlot('Old Name', createBlankCard('tcg', 'poker'), createDefaultWorkspacePrefs());
    assert.equal(saved.ok, true);
    const renamed = await renameWorkspaceSlot(saved.meta.id, '   New Renamed Slot   ');
    assert.equal(renamed.ok, true);
    assert.equal(renamed.meta?.name, 'New Renamed Slot');
    const loaded = await loadWorkspaceSlot(saved.meta.id);
    assert.equal(loaded?.meta.name, 'New Renamed Slot');
    await clearAllRecoveryStorage();
  } finally {
    if (prevLsDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevLsDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
});

test('v0.17 workspaceStorage evicts actual oldest slot after rename, fails delete safely, preserves reverted art, and flags missing IDB icons', async () => {
  const store = new Map<string, string>();
  let throwOnSet = false;
  const mockLocalStorage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      if (throwOnSet) throw new Error('QuotaExceededError');
      store.set(k, String(v));
    },
  };
  const prevLsDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const prevIdbDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: mockLocalStorage,
  });

  try {
    const origNow = Date.now;
    let tick = 10_000;
    Date.now = () => ++tick;
    let firstId = '';
    let secondId = '';
    try {
      for (let i = 0; i < MAX_WORKSPACE_SLOTS; i++) {
        const res = await saveWorkspaceSlot(`Slot ${i}`, createBlankCard('tcg', 'poker'), createDefaultWorkspacePrefs());
        assert.equal(res.ok, true);
        if (i === 0) firstId = res.meta.id;
        if (i === 1) secondId = res.meta.id;
      }
      // Renaming the oldest slot bumps its updatedAt, so Slot 1 becomes the actual oldest
      await renameWorkspaceSlot(firstId, 'Oldest Renamed Recent');
      await saveWorkspaceSlot('Brand New 25th', createBlankCard('tcg', 'poker'), createDefaultWorkspacePrefs());
    } finally {
      Date.now = origNow;
    }

    const slotsAfterEvict = await listWorkspaceSlots();
    assert.equal(slotsAfterEvict.length, MAX_WORKSPACE_SLOTS);
    assert.equal(slotsAfterEvict.some((s) => s.id === firstId), true);
    assert.equal(slotsAfterEvict.some((s) => s.id === secondId), false);

    // Preserves reverted cached artwork inside loadWorkspaceSlot
    const revertedCard = createBlankCard('tcg', 'poker');
    revertedCard.artwork.mode = 'procedural';
    revertedCard.artwork.customDataUrl = 'data:image/png;base64,REV_SLOT';
    revertedCard.artwork.customFileName = 'rev.png';
    const revSaved = await saveWorkspaceSlot('Reverted Art Slot', revertedCard, createDefaultWorkspacePrefs());
    const revLoaded = await loadWorkspaceSlot(revSaved.meta.id);
    assert.equal(revLoaded?.card.artwork.customDataUrl, 'data:image/png;base64,REV_SLOT');

    // deleteWorkspaceSlot returns false when LS write throws
    throwOnSet = true;
    const delFailed = await deleteWorkspaceSlot(firstId);
    assert.equal(delFailed, false);
    throwOnSet = false;

    // loadCustomIcons returns ok: false when IDB exists and fails while LS mirror is absent
    await clearAllRecoveryStorage();
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: {
        open: () => {
          throw new Error('IDB blocked');
        },
      },
    });
    const failedIcons = await loadCustomIcons();
    assert.equal(failedIcons.ok, false);
    assert.deepEqual(failedIcons.items, []);
  } finally {
    if (prevIdbDescriptor) {
      Object.defineProperty(globalThis, 'indexedDB', prevIdbDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).indexedDB;
    }
    if (prevLsDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevLsDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
});

test('v0.18 workspaceStorage hashes full data URLs distinctly and clears recovery LS synchronously', () => {
  const baseA = 'data:image/png;base64,' + 'A'.repeat(2000) + 'X' + 'B'.repeat(2000);
  const baseB = 'data:image/png;base64,' + 'A'.repeat(2000) + 'Y' + 'B'.repeat(2000);
  assert.notEqual(sampleDataUrlSignature(baseA), sampleDataUrlSignature(baseB));

  const store = new Map<string, string>();
  const mockLocalStorage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
  };
  const prevLsDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: mockLocalStorage,
  });
  try {
    store.set(DRAFT_STORAGE_KEY, '{"draft":true}');
    store.set(CUSTOM_PRESETS_STORAGE_KEY, '[]');
    store.set(CUSTOM_ICONS_STORAGE_KEY, '[]');
    clearDraftAndSessionsLocalStorageSync();
    assert.equal(store.has(DRAFT_STORAGE_KEY), false);
    assert.equal(store.has(CUSTOM_PRESETS_STORAGE_KEY), true);

    store.set(DRAFT_STORAGE_KEY, '{"draft":true}');
    clearAllRecoveryLocalStorageSync();
    assert.equal(store.has(DRAFT_STORAGE_KEY), false);
    assert.equal(store.has(CUSTOM_PRESETS_STORAGE_KEY), false);
    assert.equal(store.has(CUSTOM_ICONS_STORAGE_KEY), false);
  } finally {
    if (prevLsDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevLsDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
});

test('v0.19 workspaceStorage clears stale legacy prefix on invalid draft and queues loadWorkspaceSlot behind save/rename', async () => {
  const store = new Map<string, string>();
  const mockLocalStorage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
  };
  const prevLsDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const prevIdbDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: mockLocalStorage,
  });
  delete (globalThis as Record<string, unknown>).indexedDB;

  try {
    // Seed a valid legacy draft first so lastMigratedLegacyDraftPrefix gets populated
    const legacyDraftKey = LEGACY_DRAFT_STORAGE_KEYS[0];
    const legacyPrefix = legacyDraftKey.replace(/:draft$/, '');
    store.set(legacyDraftKey, JSON.stringify(createBlankCard('tcg', 'poker')));
    store.set(`${legacyPrefix}:draft-idb-flags`, JSON.stringify({ hasArt: true, hasFrame: false, hasOverlays: false, hasIcons: false, savedAt: 1 }));
    assert.ok(loadInitialDraftSync().card);
    assert.equal(loadDraftIdbFlagsSync()?.hasArt, true);

    // Next attempt with corrupt legacy draft must reset prefix so current-series flags are not shadowed
    store.set(DRAFT_IDB_FLAGS_KEY, JSON.stringify({ hasArt: false, hasFrame: false, hasOverlays: false, hasIcons: false, savedAt: 2 }));
    store.set(legacyDraftKey, '{not valid json');
    assert.equal(loadInitialDraftSync().card, null);
    assert.equal(loadDraftIdbFlagsSync()?.hasArt, false);

    // Concurrent saveWorkspaceSlot -> renameWorkspaceSlot -> loadWorkspaceSlot serialize in order
    const card = createBlankCard('tcg', 'poker');
    const saved = await saveWorkspaceSlot('Initial Slot', card, createDefaultWorkspacePrefs());
    const renamePromise = renameWorkspaceSlot(saved.meta.id, 'Renamed Slot');
    const loaded = await loadWorkspaceSlot(saved.meta.id);
    const renamed = await renamePromise;
    assert.equal(renamed.ok, true);
    assert.equal(loaded?.meta.name, 'Renamed Slot');
  } finally {
    if (prevIdbDescriptor) {
      Object.defineProperty(globalThis, 'indexedDB', prevIdbDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).indexedDB;
    }
    if (prevLsDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevLsDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
});

test('v1.0 workspaceStorage reports boolean quota failure on saveDraftIdbFlagsSync and distinguishes >64 LRU signatures', () => {
  // LRU cache > 64 entries remains collision-free
  clearDataUrlSigMemo();
  const sigs = new Set<string>();
  for (let i = 0; i < 80; i++) {
    const tag = String(i).padStart(4, '0');
    const url = `data:image/png;base64,${'A'.repeat(200)}${tag}${'B'.repeat(200)}`;
    sigs.add(sampleDataUrlSignature(url));
  }
  assert.equal(sigs.size, 80);

  let throwQuota = false;
  const mockStore = new Map<string, string>();
  const mockLocalStorage = {
    get length() {
      return mockStore.size;
    },
    clear: () => mockStore.clear(),
    getItem: (k: string) => mockStore.get(k) ?? null,
    key: (i: number) => Array.from(mockStore.keys())[i] ?? null,
    removeItem: (k: string) => {
      mockStore.delete(k);
    },
    setItem: (k: string, v: string) => {
      if (throwQuota) throw new Error('QuotaExceededError');
      mockStore.set(k, String(v));
    },
  };
  const prevLsDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: mockLocalStorage,
  });

  try {
    const okWrite = saveDraftIdbFlagsSync({
      hasArt: true,
      artFileName: null,
      hasFrame: false,
      frameEnabled: false,
      frameFileName: null,
      hasOverlays: false,
      hasIcons: false,
      savedAt: 100,
    });
    assert.equal(okWrite, true);

    throwQuota = true;
    const failedWrite = saveDraftIdbFlagsSync({
      hasArt: true,
      artFileName: null,
      hasFrame: true,
      frameEnabled: false,
      frameFileName: null,
      hasOverlays: false,
      hasIcons: false,
      savedAt: 200,
    });
    assert.equal(failedWrite, false);
  } finally {
    clearDataUrlSigMemo();
    if (prevLsDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevLsDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
});

test('v1.0.1 workspaceStorage distinguishes permanent IDB SecurityError fallback from transient IDB errors', async () => {
  await clearAllRecoveryStorage();
  const prevIdbDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const prevLsDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const mockStore = new Map<string, string>();
  const mockLocalStorage = {
    get length() {
      return mockStore.size;
    },
    clear: () => mockStore.clear(),
    getItem: (k: string) => mockStore.get(k) ?? null,
    key: (i: number) => Array.from(mockStore.keys())[i] ?? null,
    removeItem: (k: string) => {
      mockStore.delete(k);
    },
    setItem: (k: string, v: string) => {
      mockStore.set(k, String(v));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: mockLocalStorage });

  try {
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: {
        open: () => {
          const err = new Error('Private mode SecurityError');
          err.name = 'SecurityError';
          throw err;
        },
      },
    });
    const secIcons = await loadCustomIcons();
    assert.equal(secIcons.ok, true);
    assert.deepEqual(secIcons.items, []);

    // If sync spillover key exists without LS mirror, missing IDB must still report ok: false
    mockStore.set(CUSTOM_ICONS_STORAGE_KEY + ':sync', '123-1');
    const missingSpillover = await loadCustomIcons();
    assert.equal(missingSpillover.ok, false);
  } finally {
    await clearAllRecoveryStorage();
    if (prevIdbDescriptor) {
      Object.defineProperty(globalThis, 'indexedDB', prevIdbDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).indexedDB;
    }
    if (prevLsDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevLsDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
});

test('v1.0.2 workspaceStorage caps hydrated overlays at MAX_IMAGE_OVERLAYS and skips malformed LS slot records', async () => {
  await clearAllRecoveryStorage();
  const prevIdbDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const prevLsDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const mockStore = new Map<string, string>();
  const mockLocalStorage = {
    get length() {
      return mockStore.size;
    },
    clear: () => mockStore.clear(),
    getItem: (k: string) => mockStore.get(k) ?? null,
    key: (i: number) => Array.from(mockStore.keys())[i] ?? null,
    removeItem: (k: string) => {
      mockStore.delete(k);
    },
    setItem: (k: string, v: string) => {
      mockStore.set(k, String(v));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: mockLocalStorage });

  try {
    // Malformed localStorage slot records (non-string id, NaN/Infinity updatedAt) must be skipped safely
    mockStore.set(
      WORKSPACE_SLOTS_STORAGE_KEY,
      JSON.stringify([
        { meta: { id: 123, name: 'BadId', updatedAt: 100 }, card: createBlankCard('tcg', 'poker') },
        { meta: { id: 'bad-time', name: 'BadTime', updatedAt: 'oops' }, card: createBlankCard('tcg', 'poker') },
        {
          meta: { id: 'valid-slot', name: 'Valid Slot', preset: 'tcg', cardTitle: 'Hero', updatedAt: 500 },
          card: createBlankCard('tcg', 'poker'),
        },
      ])
    );

    const manyOverlays = Array.from({ length: MAX_IMAGE_OVERLAYS + 4 }, (_, i) => ({
      id: `ov-${i}`,
      name: `Overlay ${i}`,
      dataUrl: 'data:image/png;base64,AAAA',
      layerId: 'art',
      xOffset: 0,
      yOffset: 0,
      scale: 1,
      opacity: 1,
    }));

    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: {
        open: () => {
          const req: Record<string, unknown> = {
            result: {
              objectStoreNames: { contains: () => true },
              createObjectStore: () => ({}),
              close: () => undefined,
              transaction: () => {
                const tx: Record<string, unknown> = {
                  objectStore: () => ({
                    get: (key: string) => {
                      const gReq: Record<string, unknown> = {
                        result: key === 'draft:overlays' ? manyOverlays : null,
                      };
                      queueMicrotask(() => {
                        if (typeof gReq.onsuccess === 'function') (gReq.onsuccess as () => void)();
                        if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
                      });
                      return gReq;
                    },
                    getAll: () => {
                      const aReq: Record<string, unknown> = { result: [] };
                      queueMicrotask(() => {
                        if (typeof aReq.onsuccess === 'function') (aReq.onsuccess as () => void)();
                        if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
                      });
                      return aReq;
                    },
                    put: () => {
                      const pReq: Record<string, unknown> = { result: undefined };
                      queueMicrotask(() => {
                        if (typeof pReq.onsuccess === 'function') (pReq.onsuccess as () => void)();
                        if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
                      });
                      return pReq;
                    },
                    delete: () => {
                      const dReq: Record<string, unknown> = { result: undefined };
                      queueMicrotask(() => {
                        if (typeof dReq.onsuccess === 'function') (dReq.onsuccess as () => void)();
                        if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
                      });
                      return dReq;
                    },
                    clear: () => {
                      const cReq: Record<string, unknown> = { result: undefined };
                      queueMicrotask(() => {
                        if (typeof cReq.onsuccess === 'function') (cReq.onsuccess as () => void)();
                        if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
                      });
                      return cReq;
                    },
                  }),
                };
                return tx;
              },
            },
          };
          queueMicrotask(() => {
            if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
          });
          return req;
        },
      },
    });

    const slots = await listWorkspaceSlots();
    assert.deepEqual(
      slots.map((s) => s.id),
      ['valid-slot']
    );

    const baseCard = createBlankCard('tcg', 'poker');
    const hydrated = await hydrateDraftAssetsFromIdb(baseCard, {
      hasArt: false,
      artFileName: null,
      hasFrame: false,
      frameEnabled: false,
      frameFileName: null,
      hasOverlays: true,
      hasIcons: false,
      savedAt: 1000,
    });
    assert.equal(hydrated.overlays?.length, MAX_IMAGE_OVERLAYS);
  } finally {
    await clearAllRecoveryStorage();
    if (prevIdbDescriptor) {
      Object.defineProperty(globalThis, 'indexedDB', prevIdbDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).indexedDB;
    }
    if (prevLsDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevLsDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
});

test('Batch 1: sanitizeWorkspacePrefs blocks prototype activeSlotId and caps oversized savedCustomRarities scan', () => {
  for (const dangerous of ['__proto__', 'constructor', 'prototype']) {
    const prefs = sanitizeWorkspacePrefs({ activeSlotId: dangerous });
    assert.equal(prefs.activeSlotId, null);
  }
  const oversized = [
    ...Array.from({ length: 140 }, () => ({ label: '' })),
    { id: 'beyond-cap', label: 'Beyond Cap', badge: '#FF2E93' },
  ];
  const prefs = sanitizeWorkspacePrefs({ savedCustomRarities: oversized });
  assert.equal(prefs.savedCustomRarities.length, 0);
});

test('v1.3.1 H2/H3: buildOverlaysDirtySig tracks scaleX/scaleY/anchorLayerId and draft:fonts hydrates & clears from IDB', async () => {
  const baseOv = {
    id: 'ov-1',
    name: 'Sigil',
    dataUrl: 'data:image/png;base64,AAAA',
    visible: true,
    clipToArtBox: false,
    baseLayer: 2,
    anchorLayerId: 'artwork' as const,
    localZIndex: 1,
    x: 0,
    y: 0,
    scale: 100,
    rotation: 0,
    opacity: 100,
    flipX: false,
    flipY: false,
    blendMode: 'source-over' as const,
  };
  const sigBase = buildOverlaysDirtySig([baseOv]);
  assert.notEqual(buildOverlaysDirtySig([{ ...baseOv, scaleX: 150 }]), sigBase);
  assert.notEqual(buildOverlaysDirtySig([{ ...baseOv, scaleY: 75 }]), sigBase);
  assert.notEqual(
    buildOverlaysDirtySig([{ ...baseOv, anchorLayerId: 'frame' as const }]),
    sigBase
  );

  const fontBytes = new Uint8Array(64);
  fontBytes[1] = 1;
  const fontEntry = {
    id: 'cf-1',
    name: 'Arcane',
    familyName: 'DeckSlabCustom_cf1',
    format: 'truetype' as const,
    dataUrl: `data:font/ttf;base64,${btoa(String.fromCharCode(...fontBytes))}`,
  };
  assert.notEqual(buildFontsDirtySig([fontEntry]), buildFontsDirtySig([]));

  const emptyCard = createBlankCard('tcg', 'poker');
  assert.equal(
    shouldHydrateFontsFromIdb(emptyCard.customFonts?.length ?? 0, {
      hasArt: false,
      artFileName: null,
      hasFrame: false,
      frameEnabled: false,
      frameFileName: null,
      hasOverlays: false,
      hasIcons: false,
      hasFonts: true,
      savedAt: 1000,
    }),
    true
  );
  assert.equal(
    shouldHydrateFontsFromIdb(1, {
      hasArt: false,
      artFileName: null,
      hasFrame: false,
      frameEnabled: false,
      frameFileName: null,
      hasOverlays: false,
      hasIcons: false,
      hasFonts: true,
      fontsTruncated: false,
      fontCount: 1,
      savedAt: 1000,
    }),
    false
  );

  await clearAllRecoveryStorage();
  const prevIdbDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const prevLsDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const mockStore = new Map<string, string>();
  const deletedKeys: string[] = [];
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() {
        return mockStore.size;
      },
      clear: () => mockStore.clear(),
      getItem: (k: string) => mockStore.get(k) ?? null,
      key: (i: number) => Array.from(mockStore.keys())[i] ?? null,
      removeItem: (k: string) => {
        mockStore.delete(k);
      },
      setItem: (k: string, v: string) => {
        mockStore.set(k, String(v));
      },
    },
  });
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: {
      open: () => {
        const req: Record<string, unknown> = {
          result: {
            objectStoreNames: { contains: () => true },
            createObjectStore: () => ({}),
            close: () => undefined,
            transaction: () => {
              const tx: Record<string, unknown> = {
                objectStore: () => ({
                  get: (key: string) => {
                    const gReq: Record<string, unknown> = {
                      result: key === 'draft:fonts' ? [fontEntry] : null,
                    };
                    queueMicrotask(() => {
                      if (typeof gReq.onsuccess === 'function') (gReq.onsuccess as () => void)();
                      if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
                    });
                    return gReq;
                  },
                  getAll: () => {
                    const aReq: Record<string, unknown> = { result: [] };
                    queueMicrotask(() => {
                      if (typeof aReq.onsuccess === 'function') (aReq.onsuccess as () => void)();
                      if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
                    });
                    return aReq;
                  },
                  put: () => {
                    const pReq: Record<string, unknown> = { result: undefined };
                    queueMicrotask(() => {
                      if (typeof pReq.onsuccess === 'function') (pReq.onsuccess as () => void)();
                      if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
                    });
                    return pReq;
                  },
                  delete: (key: string) => {
                    deletedKeys.push(key);
                    const dReq: Record<string, unknown> = { result: undefined };
                    queueMicrotask(() => {
                      if (typeof dReq.onsuccess === 'function') (dReq.onsuccess as () => void)();
                      if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
                    });
                    return dReq;
                  },
                  clear: () => {
                    const cReq: Record<string, unknown> = { result: undefined };
                    queueMicrotask(() => {
                      if (typeof cReq.onsuccess === 'function') (cReq.onsuccess as () => void)();
                      if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
                    });
                    return cReq;
                  },
                }),
              };
              return tx;
            },
          },
        };
        queueMicrotask(() => {
          if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
        });
        return req;
      },
    },
  });

  try {
    const hydrated = await hydrateDraftAssetsFromIdb(emptyCard, {
      hasArt: false,
      artFileName: null,
      hasFrame: false,
      frameEnabled: false,
      frameFileName: null,
      hasOverlays: false,
      hasIcons: false,
      hasFonts: true,
      savedAt: 1000,
    });
    assert.equal(hydrated.customFonts?.length, 1);
    assert.equal(hydrated.customFonts?.[0].id, 'cf-1');

    await clearAllRecoveryStorage();
    assert.ok(deletedKeys.includes('draft:fonts'));
  } finally {
    if (prevIdbDescriptor) {
      Object.defineProperty(globalThis, 'indexedDB', prevIdbDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).indexedDB;
    }
    if (prevLsDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevLsDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
});

test('v1.3.2 H2/M1/L1: preserves boot dangling customFontIds, flags IDB metadata divergence, and blocks __proto__ rarity prefs', async () => {
  const card = createBlankCard('tcg', 'poker');
  card.style.customFontId = 'cf-idb-only';
  card.style.elementStyles = {
    title: { fontId: 'cf-idb-only' },
  };
  card.customFonts = [];

  const strictRes = validateCardJson(JSON.parse(JSON.stringify(card)));
  assert.equal(strictRes.ok, true);
  if (strictRes.ok) {
    assert.equal(strictRes.card.style.customFontId, undefined);
    assert.equal(strictRes.card.style.elementStyles?.title?.fontId, undefined);
  }

  const bootRes = validateCardJson(JSON.parse(JSON.stringify(card)), {
    preserveRevertedArt: true,
    preserveDanglingCustomFontIds: true,
  });
  assert.equal(bootRes.ok, true);
  if (bootRes.ok) {
    assert.equal(bootRes.card.style.customFontId, 'cf-idb-only');
    assert.equal(bootRes.card.style.elementStyles?.title?.fontId, 'cf-idb-only');
  }

  // L1: __proto__ / constructor rarity IDs must be rejected in sanitizeWorkspacePrefs
  const prefs = sanitizeWorkspacePrefs({
    savedCustomRarities: [
      { id: '__proto__', label: 'Proto', badge: '#FF2E93' },
      { id: 'constructor', label: 'Ctor', badge: '#FFE600' },
      { id: 'valid-rar', label: 'MythicX', badge: '#123456' },
    ],
  });
  assert.equal(prefs.savedCustomRarities.length, 1);
  assert.equal(prefs.savedCustomRarities[0].id, 'valid-rar');

  // M1: hydrateDraftAssetsFromIdb flags overlaysDivergedFromIdb when LS metadata differs from IDB
  const lsCard = createBlankCard('tcg', 'poker');
  const idbOv = {
    id: 'ov-1',
    name: 'Crest',
    dataUrl: 'data:image/png;base64,AAAA',
    visible: true,
    clipToArtBox: false,
    baseLayer: 7,
    localZIndex: 1,
    x: 0,
    y: 0,
    scale: 100,
    scaleX: 100,
    scaleY: 100,
    rotation: 0,
    opacity: 100,
    flipX: false,
    flipY: false,
    blendMode: 'source-over' as const,
  };
  lsCard.overlays = [{ ...idbOv, x: 42 }];

  const prevIdbDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: {
      open: () => {
        const req: Record<string, unknown> = {
          result: {
            objectStoreNames: { contains: () => true },
            createObjectStore: () => ({}),
            close: () => undefined,
            transaction: () => {
              const tx: Record<string, unknown> = {
                objectStore: () => ({
                  get: (key: string) => {
                    const gReq: Record<string, unknown> = {
                      result: key === 'draft:overlays' ? [idbOv] : null,
                    };
                    queueMicrotask(() => {
                      if (typeof gReq.onsuccess === 'function') (gReq.onsuccess as () => void)();
                      if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
                    });
                    return gReq;
                  },
                }),
              };
              return tx;
            },
          },
        };
        queueMicrotask(() => {
          if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
        });
        return req;
      },
    },
  });
  try {
    const hydrated = await hydrateDraftAssetsFromIdb(lsCard, {
      hasArt: false,
      artFileName: null,
      hasFrame: false,
      frameEnabled: false,
      frameFileName: null,
      hasOverlays: true,
      overlaysTruncated: true,
      overlayCount: 1,
      hasIcons: false,
      hasFonts: false,
      savedAt: 1000,
    });
    assert.equal(hydrated.overlays?.[0]?.x, 42);
    assert.equal(hydrated.overlaysDivergedFromIdb, true);
  } finally {
    if (prevIdbDescriptor) {
      Object.defineProperty(globalThis, 'indexedDB', prevIdbDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).indexedDB;
    }
  }
});

test('v1.3.4 M6/L2: hydrateDraftAssetsFromIdb prioritizes fresher LS overlays/fonts at cap & deleteWorkspaceSlot fails closed on IDB failure', async () => {
  await clearAllRecoveryStorage();
  const prevIdbDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const prevLsDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const mockStore = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() {
        return mockStore.size;
      },
      clear: () => mockStore.clear(),
      getItem: (k: string) => mockStore.get(k) ?? null,
      key: (i: number) => Array.from(mockStore.keys())[i] ?? null,
      removeItem: (k: string) => {
        mockStore.delete(k);
      },
      setItem: (k: string, v: string) => {
        mockStore.set(k, String(v));
      },
    },
  });

  const makeOv = (id: string) => ({
    id,
    name: id,
    dataUrl: 'data:image/png;base64,AAAA',
    visible: true,
    clipToArtBox: false,
    baseLayer: 2,
    localZIndex: 1,
    x: 0,
    y: 0,
    scale: 100,
    rotation: 0,
    opacity: 100,
    flipX: false,
    flipY: false,
    blendMode: 'source-over' as const,
  });

  const fontBytes = new Uint8Array(64);
  fontBytes[1] = 1;
  const fontUrl = `data:font/ttf;base64,${btoa(String.fromCharCode(...fontBytes))}`;
  const idbOverlays = Array.from({ length: MAX_IMAGE_OVERLAYS }, (_, i) => makeOv(`ov-${i}`));
  const idbFonts = Array.from({ length: 8 }, (_, i) => ({
    id: `f-${i}`,
    name: `Font ${i}`,
    familyName: `DeckSlabCustom_f_${i}`,
    format: 'truetype' as const,
    dataUrl: fontUrl,
  }));

  const lsCard = createBlankCard('tcg', 'poker');
  lsCard.overlays = [...idbOverlays.slice(1), makeOv('ov-new')];
  lsCard.customFonts = [
    ...idbFonts.slice(1),
    {
      id: 'f-new',
      name: 'New Font',
      familyName: 'DeckSlabCustom_f_new',
      format: 'truetype',
      dataUrl: fontUrl,
    },
  ];

  // Seed a legacy LS slot alongside IDB where delete tx aborts
  mockStore.set(
    WORKSPACE_SLOTS_STORAGE_KEY,
    JSON.stringify([
      {
        meta: { id: 'slot-abort', name: 'Slot', updatedAt: 100, format: 'poker', preset: 'tcg', titlePreview: 'T' },
        card: createBlankCard('tcg', 'poker'),
        prefs: createDefaultWorkspacePrefs(),
      },
    ])
  );

  let abortDeleteTx = true;
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: {
      open: () => {
        const req: Record<string, unknown> = {
          result: {
            objectStoreNames: { contains: () => true },
            createObjectStore: () => ({}),
            close: () => undefined,
            transaction: (_stores: unknown, mode?: string) => {
              const tx: Record<string, unknown> = {
                objectStore: () => ({
                  get: (key: string) => {
                    const gReq: Record<string, unknown> = {
                      result:
                        key === 'draft:overlays'
                          ? idbOverlays
                          : key === 'draft:fonts'
                            ? idbFonts
                            : null,
                    };
                    queueMicrotask(() => {
                      if (typeof gReq.onsuccess === 'function') (gReq.onsuccess as () => void)();
                      if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
                    });
                    return gReq;
                  },
                  delete: () => {
                    const dReq: Record<string, unknown> = {};
                    queueMicrotask(() => {
                      if (abortDeleteTx && mode === 'readwrite' && typeof tx.onabort === 'function') {
                        (tx.onabort as () => void)();
                      } else if (typeof tx.oncomplete === 'function') {
                        (tx.oncomplete as () => void)();
                      }
                    });
                    return dReq;
                  },
                  clear: () => {
                    const cReq: Record<string, unknown> = {};
                    queueMicrotask(() => {
                      if (typeof cReq.onsuccess === 'function') (cReq.onsuccess as () => void)();
                      if (typeof tx.oncomplete === 'function') (tx.oncomplete as () => void)();
                    });
                    return cReq;
                  },
                }),
              };
              return tx;
            },
          },
        };
        queueMicrotask(() => {
          if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
        });
        return req;
      },
      deleteDatabase: () => {
        const dReq: Record<string, unknown> = {};
        queueMicrotask(() => {
          if (typeof dReq.onsuccess === 'function') (dReq.onsuccess as () => void)();
        });
        return dReq;
      },
    },
  });

  try {
    const hydrated = await hydrateDraftAssetsFromIdb(lsCard, {
      hasArt: false,
      artFileName: null,
      hasFrame: false,
      frameEnabled: false,
      frameFileName: null,
      hasOverlays: true,
      overlaysTruncated: true,
      overlayCount: MAX_IMAGE_OVERLAYS,
      hasIcons: false,
      hasFonts: true,
      fontsTruncated: true,
      fontCount: 8,
      savedAt: 1000,
    });
    assert.equal(hydrated.overlays?.some((o) => o.id === 'ov-new'), true);
    assert.equal(hydrated.overlays?.some((o) => o.id === 'ov-0'), false);
    assert.equal(hydrated.customFonts?.some((f) => f.id === 'f-new'), true);
    assert.equal(hydrated.customFonts?.some((f) => f.id === 'f-0'), false);

    // L2: deleteWorkspaceSlot must return false when IDB delete fails even if LS entry was removed
    const delOk = await deleteWorkspaceSlot('slot-abort');
    assert.equal(delOk, false);
  } finally {
    abortDeleteTx = false;
    await clearAllRecoveryStorage();
    if (prevIdbDescriptor) {
      Object.defineProperty(globalThis, 'indexedDB', prevIdbDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).indexedDB;
    }
    if (prevLsDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevLsDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
});