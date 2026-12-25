import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_EDITION,
  APP_VERSION,
  createEditionStorageConfig,
  CUSTOM_ICONS_STORAGE_KEY,
  CUSTOM_PRESETS_STORAGE_KEY,
  DRAFT_ART_STORAGE_KEY,
  DRAFT_IDB_FLAGS_KEY,
  DRAFT_STORAGE_KEY,
  DRAFT_STRIPPED_ART_KEY,
  IDB_DB_NAME,
  IS_FULL_EDITION,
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

test('edition defaults cleanly to mini and v1.3.7 in non-bundled test runtime', () => {
  assert.equal(APP_EDITION, 'mini');
  assert.equal(IS_FULL_EDITION, false);
  assert.equal(APP_VERSION, '1.3.7');
  const patchMini = createEditionStorageConfig('mini', '1.3.7');
  const patchFull = createEditionStorageConfig('full', '1.3.7');
  assert.equal(patchMini.draftStorageKey, 'deckslab:v1.3:draft');
  assert.equal(patchFull.draftStorageKey, 'deckslab:v1.3:pro:draft');
  assert.ok(patchMini.legacyDraftStorageKeys.includes('deckslab:v1.2:draft'));
  assert.ok(patchFull.legacyDraftStorageKeys.includes('deckslab:v1.2:pro:draft'));
  assert.ok(patchMini.legacyDraftStorageKeys.includes('deckslab:v1.1:draft'));
  assert.ok(patchFull.legacyDraftStorageKeys.includes('deckslab:v1.1:pro:draft'));
  assert.ok(patchMini.legacyDraftStorageKeys.includes('deckslab:v1.0:draft'));
  assert.ok(patchFull.legacyDraftStorageKeys.includes('deckslab:v1.0:pro:draft'));
  assert.equal(IDB_DB_NAME, 'deckslab_v08_db');
  assert.equal(DRAFT_STORAGE_KEY, 'deckslab:v1.3:draft');
  assert.equal(DRAFT_ART_STORAGE_KEY, 'deckslab:v1.3:draft-art');
  assert.equal(DRAFT_IDB_FLAGS_KEY, 'deckslab:v1.3:draft-idb-flags');
  assert.equal(DRAFT_STRIPPED_ART_KEY, 'deckslab:v1.3:stripped-art');
  assert.equal(WORKSPACE_PREFS_STORAGE_KEY, 'deckslab:v1.3:workspace-prefs');
  assert.equal(WORKSPACE_SLOTS_STORAGE_KEY, 'deckslab:v1.3:saved-slots');
  assert.equal(WORKSPACE_SLOTS_SYNC_KEY, 'deckslab:v1.3:slots-sync');
  assert.equal(CUSTOM_PRESETS_STORAGE_KEY, 'deckslab:v1.3:custom-presets');
  assert.equal(CUSTOM_ICONS_STORAGE_KEY, 'deckslab:v1.3:custom-icons');

  assert.equal(LEGACY_DRAFT_STORAGE_KEYS[0], 'deckslab:v1.2:draft');
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v1.1:draft'));
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v1.0:draft'));
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.50:draft'));
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.20:draft'));
  assert.ok(LEGACY_DRAFT_ART_STORAGE_KEYS.includes('deckslab:v0.20:draft-art'));
  assert.ok(LEGACY_DRAFT_IDB_FLAGS_KEYS.includes('deckslab:v0.20:draft-idb-flags'));
  assert.ok(LEGACY_DRAFT_STRIPPED_ART_KEYS.includes('deckslab:v0.20:stripped-art'));
  assert.ok(LEGACY_PREFS_STORAGE_KEYS.includes('deckslab:v0.20:workspace-prefs'));
  assert.ok(LEGACY_SLOTS_STORAGE_KEYS.includes('deckslab:v0.20:saved-slots'));
  assert.ok(LEGACY_PRESETS_STORAGE_KEYS.includes('deckslab:v0.20:custom-presets'));
  assert.ok(LEGACY_ICONS_STORAGE_KEYS.includes('deckslab:v0.20:custom-icons'));
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.19:draft'));
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.18:draft'));
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.17:draft'));
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.16:draft'));
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.15:draft'));
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.14:draft'));
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.13:draft'));
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.12:draft'));
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.11:draft'));
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.10:draft'));
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.9:draft'));
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.8:draft'));
  assert.ok(LEGACY_DRAFT_STORAGE_KEYS.includes('deckslab:v0.5:draft'));
  assert.ok(LEGACY_DRAFT_ART_STORAGE_KEYS.includes('deckslab:v0.11:draft-art'));
  assert.ok(LEGACY_DRAFT_ART_STORAGE_KEYS.includes('deckslab:v0.10:draft-art'));
  assert.ok(LEGACY_DRAFT_ART_STORAGE_KEYS.includes('deckslab:v0.9:draft-art'));
  assert.ok(LEGACY_DRAFT_ART_STORAGE_KEYS.includes('deckslab:v0.8:draft-art'));
  assert.ok(LEGACY_DRAFT_IDB_FLAGS_KEYS.includes('deckslab:v0.11:draft-idb-flags'));
  assert.ok(LEGACY_DRAFT_IDB_FLAGS_KEYS.includes('deckslab:v0.10:draft-idb-flags'));
  assert.ok(LEGACY_DRAFT_IDB_FLAGS_KEYS.includes('deckslab:v0.9:draft-idb-flags'));
  assert.ok(LEGACY_DRAFT_IDB_FLAGS_KEYS.includes('deckslab:v0.8:draft-idb-flags'));
  assert.ok(LEGACY_DRAFT_STRIPPED_ART_KEYS.includes('deckslab:v0.11:stripped-art'));
  assert.ok(LEGACY_DRAFT_STRIPPED_ART_KEYS.includes('deckslab:v0.10:stripped-art'));
  assert.ok(LEGACY_DRAFT_STRIPPED_ART_KEYS.includes('deckslab:v0.9:stripped-art'));
  assert.ok(LEGACY_DRAFT_STRIPPED_ART_KEYS.includes('deckslab:v0.8:stripped-art'));
  assert.ok(LEGACY_PREFS_STORAGE_KEYS.includes('deckslab:v0.11:workspace-prefs'));
  assert.ok(LEGACY_PREFS_STORAGE_KEYS.includes('deckslab:v0.10:workspace-prefs'));
  assert.ok(LEGACY_PREFS_STORAGE_KEYS.includes('deckslab:v0.9:workspace-prefs'));
  assert.ok(LEGACY_SLOTS_STORAGE_KEYS.includes('deckslab:v0.11:saved-slots'));
  assert.ok(LEGACY_SLOTS_STORAGE_KEYS.includes('deckslab:v0.10:saved-slots'));
  assert.ok(LEGACY_SLOTS_STORAGE_KEYS.includes('deckslab:v0.9:saved-slots'));
  assert.ok(LEGACY_PRESETS_STORAGE_KEYS.includes('deckslab:v0.11:custom-presets'));
  assert.ok(LEGACY_PRESETS_STORAGE_KEYS.includes('deckslab:v0.10:custom-presets'));
  assert.ok(LEGACY_PRESETS_STORAGE_KEYS.includes('deckslab:v0.9:custom-presets'));
  assert.ok(LEGACY_ICONS_STORAGE_KEYS.includes('deckslab:v0.11:custom-icons'));
  assert.ok(LEGACY_ICONS_STORAGE_KEYS.includes('deckslab:v0.10:custom-icons'));
  assert.ok(LEGACY_ICONS_STORAGE_KEYS.includes('deckslab:v0.9:custom-icons'));
});

test('createEditionStorageConfig strictly isolates full (pro:) storage and legacy keys from mini', () => {
  const fullV15 = createEditionStorageConfig('full', '0.15');
  assert.equal(fullV15.idbDbName, 'deckslab_pro_v015_db');
  assert.equal(fullV15.draftStorageKey, 'deckslab:v0.15:pro:draft');
  assert.equal(fullV15.workspaceSlotsStorageKey, 'deckslab:v0.15:pro:saved-slots');
  assert.deepEqual(fullV15.legacyDraftStorageKeys, []);
  assert.deepEqual(fullV15.legacyPrefsStorageKeys, []);
  assert.deepEqual(fullV15.legacySlotsStorageKeys, []);
  assert.deepEqual(fullV15.legacyPresetsStorageKeys, []);
  assert.deepEqual(fullV15.legacyIconsStorageKeys, []);

  const fullV16 = createEditionStorageConfig('full', '0.16');
  assert.equal(fullV16.idbDbName, 'deckslab_pro_v015_db');
  assert.equal(fullV16.draftStorageKey, 'deckslab:v0.16:pro:draft');
  assert.deepEqual(fullV16.legacyDraftStorageKeys, ['deckslab:v0.15:pro:draft']);
  assert.deepEqual(fullV16.legacySlotsStorageKeys, ['deckslab:v0.15:pro:saved-slots']);
  assert.ok(!fullV16.legacyDraftStorageKeys.includes('deckslab:v0.15:draft'));
  assert.ok(!fullV16.legacyDraftStorageKeys.includes('deckslab:v0.14:draft'));

  const miniV16 = createEditionStorageConfig('mini', '0.16');
  assert.equal(miniV16.idbDbName, 'deckslab_v08_db');
  assert.equal(miniV16.draftStorageKey, 'deckslab:v0.16:draft');
  assert.equal(miniV16.legacyDraftStorageKeys[0], 'deckslab:v0.15:draft');
  assert.ok(miniV16.legacyDraftStorageKeys.includes('deckslab:v0.14:draft'));

  const miniV152 = createEditionStorageConfig('mini', '0.15.2');
  assert.equal(miniV152.draftStorageKey, 'deckslab:v0.15:draft');
  assert.equal(miniV152.legacyDraftStorageKeys[0], 'deckslab:v0.14:draft');

  const fullV17 = createEditionStorageConfig('full', '0.17');
  assert.equal(fullV17.draftStorageKey, 'deckslab:v0.17:pro:draft');
  assert.deepEqual(fullV17.legacyDraftStorageKeys, [
    'deckslab:v0.16:pro:draft',
    'deckslab:v0.15:pro:draft',
  ]);
  const fullV16Patch = createEditionStorageConfig('full', '0.16.1');
  assert.equal(fullV16Patch.draftStorageKey, 'deckslab:v0.16:pro:draft');
  assert.deepEqual(fullV16Patch.legacyDraftStorageKeys, ['deckslab:v0.15:pro:draft']);
});

test('v0.16 edition handles major 1.x versions, prerelease metadata, and <0.15 series cleanly', () => {
  const beta = createEditionStorageConfig('mini', '0.16.0-beta.1+build.4');
  assert.equal(beta.draftStorageKey, 'deckslab:v0.16:draft');
  assert.ok(!beta.legacyDraftStorageKeys.includes('deckslab:v0.16:draft'));
  assert.equal(beta.legacyDraftStorageKeys[0], 'deckslab:v0.15:draft');

  const v10 = createEditionStorageConfig('full', '1.0.0');
  assert.equal(v10.draftStorageKey, 'deckslab:v1.0:pro:draft');
  assert.ok(v10.legacyDraftStorageKeys.includes('deckslab:v0.16:pro:draft'));
  assert.ok(v10.legacyDraftStorageKeys.includes('deckslab:v0.15:pro:draft'));

  const v11 = createEditionStorageConfig('mini', '1.1.2-rc1');
  assert.equal(v11.draftStorageKey, 'deckslab:v1.1:draft');
  assert.equal(v11.legacyDraftStorageKeys[0], 'deckslab:v1.0:draft');
  assert.ok(v11.legacyDraftStorageKeys.includes('deckslab:v0.16:draft'));

  const legacy14 = createEditionStorageConfig('mini', '0.14.0');
  assert.equal(legacy14.draftStorageKey, 'deckslab:v0.14:draft');
  assert.ok(!legacy14.legacyDraftStorageKeys.includes('deckslab:v0.14:draft'));
  assert.ok(legacy14.legacyDraftStorageKeys.includes('deckslab:v0.13:draft'));
});

test('v0.17 edition migrates v1.1+ keys into v2.0 and v0.26+ keys into v1.0 cleanly', () => {
  const fullV2 = createEditionStorageConfig('full', '2.0.0');
  assert.equal(fullV2.draftStorageKey, 'deckslab:v2.0:pro:draft');
  assert.ok(fullV2.legacyDraftStorageKeys.includes('deckslab:v1.1:pro:draft'));
  assert.ok(fullV2.legacyDraftStorageKeys.includes('deckslab:v1.15:pro:draft'));
  assert.ok(fullV2.legacyDraftStorageKeys.includes('deckslab:v1.0:pro:draft'));
  assert.ok(fullV2.legacyDraftStorageKeys.includes('deckslab:v0.30:pro:draft'));
  assert.ok(!fullV2.legacyDraftStorageKeys.includes('deckslab:v1.1:draft'));
  assert.ok(!fullV2.legacyDraftStorageKeys.includes('deckslab:v0.14:draft'));

  const miniV1 = createEditionStorageConfig('mini', '1.0.0');
  assert.ok(miniV1.legacyDraftStorageKeys.includes('deckslab:v0.30:draft'));
});

test('v0.18 edition trims whitespace before v, filters <0.15 strictly older minors, and provides non-semver fallback', () => {
  const padded = createEditionStorageConfig('mini', '  v0.19.0  ');
  assert.equal(padded.draftStorageKey, 'deckslab:v0.19:draft');
  assert.equal(padded.legacyDraftStorageKeys[0], 'deckslab:v0.18:draft');

  const fullV19 = createEditionStorageConfig('full', '0.19');
  assert.equal(fullV19.idbDbName, 'deckslab_pro_v015_db');
  assert.equal(fullV19.draftStorageKey, 'deckslab:v0.19:pro:draft');
  assert.equal(fullV19.legacyDraftStorageKeys[0], 'deckslab:v0.18:pro:draft');
  assert.ok(!fullV19.legacyDraftStorageKeys.includes('deckslab:v0.18:draft'));

  const customDev = createEditionStorageConfig('mini', 'custom-dev');
  assert.equal(customDev.legacyDraftStorageKeys[0], 'deckslab:v0.20:draft');
  assert.ok(customDev.legacyDraftStorageKeys.includes('deckslab:v0.19:draft'));
  assert.ok(customDev.legacyDraftStorageKeys.includes('deckslab:v0.18:draft'));
  assert.ok(customDev.legacyDraftStorageKeys.includes('deckslab:v0.17:draft'));
  assert.ok(customDev.legacyDraftStorageKeys.includes('deckslab:v0.16:draft'));
  assert.ok(customDev.legacyDraftStorageKeys.includes('deckslab:v0.15:draft'));
  assert.ok(!customDev.legacyDraftStorageKeys.includes('deckslab:v1.0:draft'));

  const fullV10 = createEditionStorageConfig('full', '1.0.0');
  assert.equal(fullV10.idbDbName, 'deckslab_pro_v015_db');
  assert.equal(fullV10.draftStorageKey, 'deckslab:v1.0:pro:draft');
  assert.ok(fullV10.legacyDraftStorageKeys.includes('deckslab:v0.20:pro:draft'));
  assert.ok(!fullV10.legacyDraftStorageKeys.includes('deckslab:v0.20:draft'));
  assert.ok(!fullV10.legacyDraftStorageKeys.includes('deckslab:v0.14:draft'));

  const fullV20 = createEditionStorageConfig('full', '0.20.0');
  assert.equal(fullV20.idbDbName, 'deckslab_pro_v015_db');
  assert.equal(fullV20.draftStorageKey, 'deckslab:v0.20:pro:draft');
  assert.equal(fullV20.legacyDraftStorageKeys[0], 'deckslab:v0.19:pro:draft');
  assert.ok(!fullV20.legacyDraftStorageKeys.includes('deckslab:v0.19:draft'));

  const older12 = createEditionStorageConfig('mini', '0.12.0');
  assert.equal(older12.draftStorageKey, 'deckslab:v0.12:draft');
  assert.ok(older12.legacyDraftStorageKeys.includes('deckslab:v0.11:draft'));
  assert.ok(older12.legacyDraftStorageKeys.includes('deckslab:v0.5:draft'));
  assert.ok(!older12.legacyDraftStorageKeys.includes('deckslab:v0.12:draft'));
  assert.ok(!older12.legacyDraftStorageKeys.includes('deckslab:v0.14:draft'));
});
