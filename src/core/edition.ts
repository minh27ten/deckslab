export type AppEdition = 'mini' | 'full';

declare const __APP_EDITION__: AppEdition | undefined;
declare const __APP_VERSION__: string | undefined;

export const APP_EDITION: AppEdition =
  typeof __APP_EDITION__ !== 'undefined' && __APP_EDITION__ === 'full' ? 'full' : 'mini';

export const APP_VERSION: string =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.3.5';

const MINI_BASE_DRAFT_VERSIONS = [
  'v0.14',
  'v0.13',
  'v0.12',
  'v0.11',
  'v0.10',
  'v0.9',
  'v0.8',
  'v0.7',
  'v0.6',
  'v0.5',
  'v0.4',
  'v0.3',
  'v0.2',
] as const;

const MINI_BASE_ART_VERSIONS = [
  'v0.14',
  'v0.13',
  'v0.12',
  'v0.11',
  'v0.10',
  'v0.9',
  'v0.8',
  'v0.7',
  'v0.6',
  'v0.5',
] as const;

const MINI_BASE_COMMON_VERSIONS = [
  'v0.14',
  'v0.13',
  'v0.12',
  'v0.11',
  'v0.10',
  'v0.9',
  'v0.8',
] as const;

export interface EditionStorageConfig {
  idbDbName: string;
  draftStorageKey: string;
  draftArtStorageKey: string;
  draftIdbFlagsKey: string;
  workspacePrefsStorageKey: string;
  workspaceSlotsStorageKey: string;
  workspaceSlotsSyncKey: string;
  customPresetsStorageKey: string;
  customIconsStorageKey: string;
  draftStrippedArtKey: string;
  legacyDraftStorageKeys: readonly string[];
  legacyDraftArtStorageKeys: readonly string[];
  legacyDraftIdbFlagsKeys: readonly string[];
  legacyDraftStrippedArtKeys: readonly string[];
  legacyPrefsStorageKeys: readonly string[];
  legacySlotsStorageKeys: readonly string[];
  legacyPresetsStorageKeys: readonly string[];
  legacyIconsStorageKeys: readonly string[];
}

function buildLegacyKeys(
  versions: readonly string[],
  storageEditionSeg: string,
  suffix: string
): readonly string[] {
  return Object.freeze(versions.map((ver) => `deckslab:${ver}:${storageEditionSeg}${suffix}`));
}

function toStorageSeriesVersion(normalizedVer: string): string {
  const match = /^(\d+)\.(\d+)(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.exec(normalizedVer);
  return match ? `${match[1]}.${match[2]}` : normalizedVer;
}

function parseSeriesVersion(seriesVer: string): { major: number; minor: number } | null {
  const match = /^(\d+)\.(\d+)$/.exec(seriesVer);
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]) };
}

function collectPriorVersionsSinceV15(seriesVer: string): readonly string[] {
  const parsed = parseSeriesVersion(seriesVer);
  if (!parsed) {
    return ['v0.20', 'v0.19', 'v0.18', 'v0.17', 'v0.16', 'v0.15'];
  }
  const { major, minor } = parsed;
  const versions: string[] = [];
  if (major === 0) {
    for (let m = minor - 1; m >= 15; m--) {
      versions.push(`v0.${m}`);
    }
    return versions;
  }
  for (let m = minor - 1; m >= 0; m--) {
    versions.push(`v${major}.${m}`);
  }
  const minPrevMaj = Math.max(1, major - 4);
  for (let prevMaj = major - 1; prevMaj >= minPrevMaj; prevMaj--) {
    for (let m = 25; m >= 0; m--) {
      versions.push(`v${prevMaj}.${m}`);
    }
  }
  for (let m = 50; m >= 15; m--) {
    versions.push(`v0.${m}`);
  }
  return versions;
}

function filterVersionsStrictlyOlderThan(
  versions: readonly string[],
  parsedSeries: { major: number; minor: number } | null
): readonly string[] {
  if (!parsedSeries || parsedSeries.major !== 0 || parsedSeries.minor > 14) {
    return versions;
  }
  return versions.filter((v) => {
    const m = /^v0\.(\d+)$/.exec(v);
    return !m || Number(m[1]) < parsedSeries.minor;
  });
}

/**
 * Resolves edition-isolated storage keys and IndexedDB database names.
 * - `mini` and `full` keep distinct IDB names (`deckslab_v08_db` vs `deckslab_pro_v015_db`)
 *   and distinct `localStorage` namespaces (`pro:` segment for `full`).
 * - `localStorage` keys use the `major.minor` series (`v1.0` for `1.0.0`/`1.0.1`/`1.0.2`)
 *   so patch updates share storage seamlessly without losing drafts.
 * - `full` never reads or deletes `mini` legacy keys (`v0.2`–`v0.14`).
 * - When the minor series advances beyond `0.15`, all intermediate minor series since `v0.15`
 *   are automatically included in the edition's own legacy migration list.
 */
export function createEditionStorageConfig(
  edition: AppEdition,
  version: string
): EditionStorageConfig {
  const normalizedVer = version.trim().replace(/^v/i, '') || '1.0';
  const seriesVer = toStorageSeriesVersion(normalizedVer);
  const parsedSeries = parseSeriesVersion(seriesVer);
  const verSeg = `v${seriesVer}`;
  const storageEditionSeg = edition === 'full' ? 'pro:' : '';

  const extraPriorVersions = collectPriorVersionsSinceV15(seriesVer);
  const draftVersions = filterVersionsStrictlyOlderThan(
    edition === 'full' ? extraPriorVersions : [...extraPriorVersions, ...MINI_BASE_DRAFT_VERSIONS],
    parsedSeries
  ).filter((v) => v !== verSeg);
  const artVersions = filterVersionsStrictlyOlderThan(
    edition === 'full' ? extraPriorVersions : [...extraPriorVersions, ...MINI_BASE_ART_VERSIONS],
    parsedSeries
  ).filter((v) => v !== verSeg);
  const commonVersions = filterVersionsStrictlyOlderThan(
    edition === 'full' ? extraPriorVersions : [...extraPriorVersions, ...MINI_BASE_COMMON_VERSIONS],
    parsedSeries
  ).filter((v) => v !== verSeg);

  return {
    idbDbName: edition === 'full' ? 'deckslab_pro_v015_db' : 'deckslab_v08_db',
    draftStorageKey: `deckslab:${verSeg}:${storageEditionSeg}draft`,
    draftArtStorageKey: `deckslab:${verSeg}:${storageEditionSeg}draft-art`,
    draftIdbFlagsKey: `deckslab:${verSeg}:${storageEditionSeg}draft-idb-flags`,
    workspacePrefsStorageKey: `deckslab:${verSeg}:${storageEditionSeg}workspace-prefs`,
    workspaceSlotsStorageKey: `deckslab:${verSeg}:${storageEditionSeg}saved-slots`,
    workspaceSlotsSyncKey: `deckslab:${verSeg}:${storageEditionSeg}slots-sync`,
    customPresetsStorageKey: `deckslab:${verSeg}:${storageEditionSeg}custom-presets`,
    customIconsStorageKey: `deckslab:${verSeg}:${storageEditionSeg}custom-icons`,
    draftStrippedArtKey: `deckslab:${verSeg}:${storageEditionSeg}stripped-art`,
    legacyDraftStorageKeys: buildLegacyKeys(draftVersions, storageEditionSeg, 'draft'),
    legacyDraftArtStorageKeys: buildLegacyKeys(artVersions, storageEditionSeg, 'draft-art'),
    legacyDraftIdbFlagsKeys: buildLegacyKeys(commonVersions, storageEditionSeg, 'draft-idb-flags'),
    legacyDraftStrippedArtKeys: buildLegacyKeys(commonVersions, storageEditionSeg, 'stripped-art'),
    legacyPrefsStorageKeys: buildLegacyKeys(commonVersions, storageEditionSeg, 'workspace-prefs'),
    legacySlotsStorageKeys: buildLegacyKeys(commonVersions, storageEditionSeg, 'saved-slots'),
    legacyPresetsStorageKeys: buildLegacyKeys(commonVersions, storageEditionSeg, 'custom-presets'),
    legacyIconsStorageKeys: buildLegacyKeys(commonVersions, storageEditionSeg, 'custom-icons'),
  };
}

const ACTIVE_STORAGE = createEditionStorageConfig(APP_EDITION, APP_VERSION);

export const IDB_DB_NAME = ACTIVE_STORAGE.idbDbName;

export const DRAFT_STORAGE_KEY = ACTIVE_STORAGE.draftStorageKey;
export const DRAFT_ART_STORAGE_KEY = ACTIVE_STORAGE.draftArtStorageKey;
export const DRAFT_ART_REF_TOKEN = '__DECKSLAB_STORED_ART__';
export const DRAFT_IDB_FLAGS_KEY = ACTIVE_STORAGE.draftIdbFlagsKey;
export const WORKSPACE_PREFS_STORAGE_KEY = ACTIVE_STORAGE.workspacePrefsStorageKey;
export const WORKSPACE_SLOTS_STORAGE_KEY = ACTIVE_STORAGE.workspaceSlotsStorageKey;
export const WORKSPACE_SLOTS_SYNC_KEY = ACTIVE_STORAGE.workspaceSlotsSyncKey;
export const CUSTOM_PRESETS_STORAGE_KEY = ACTIVE_STORAGE.customPresetsStorageKey;
export const CUSTOM_ICONS_STORAGE_KEY = ACTIVE_STORAGE.customIconsStorageKey;
export const DRAFT_STRIPPED_ART_KEY = ACTIVE_STORAGE.draftStrippedArtKey;

export const LEGACY_DRAFT_STORAGE_KEYS = ACTIVE_STORAGE.legacyDraftStorageKeys;
export const LEGACY_DRAFT_ART_STORAGE_KEYS = ACTIVE_STORAGE.legacyDraftArtStorageKeys;
export const LEGACY_DRAFT_IDB_FLAGS_KEYS = ACTIVE_STORAGE.legacyDraftIdbFlagsKeys;
export const LEGACY_DRAFT_STRIPPED_ART_KEYS = ACTIVE_STORAGE.legacyDraftStrippedArtKeys;
export const LEGACY_PREFS_STORAGE_KEYS = ACTIVE_STORAGE.legacyPrefsStorageKeys;
export const LEGACY_SLOTS_STORAGE_KEYS = ACTIVE_STORAGE.legacySlotsStorageKeys;
export const LEGACY_PRESETS_STORAGE_KEYS = ACTIVE_STORAGE.legacyPresetsStorageKeys;
export const LEGACY_ICONS_STORAGE_KEYS = ACTIVE_STORAGE.legacyIconsStorageKeys;

export const IS_FULL_EDITION = APP_EDITION === 'full';

export function isFullEdition(): boolean {
  return APP_EDITION === 'full';
}
