import {
  DRAFT_ART_REF_TOKEN,
  DRAFT_ART_STORAGE_KEY,
  DRAFT_IDB_FLAGS_KEY,
  DRAFT_STORAGE_KEY,
  DRAFT_STRIPPED_ART_KEY,
  LEGACY_DRAFT_ART_STORAGE_KEYS,
  LEGACY_DRAFT_IDB_FLAGS_KEYS,
  LEGACY_DRAFT_STORAGE_KEYS,
  LEGACY_DRAFT_STRIPPED_ART_KEYS,
} from './edition';
import { MAX_CUSTOM_FONTS, sanitizeCustomFonts } from './fontUtils';
import {
  isSafeImageDataUrl,
  MAX_IMAGE_OVERLAYS,
  normalizeOverlayZOrder,
  prepareCardForExportJson,
  sanitizeCustomIcons,
  sanitizeOverlays,
  validateCardJson,
} from './presets';
import {
  bumpIdbAssetGen,
  clearSharedDbPromise,
  enqueueDraftIdbOp,
  getIdbAssetGen,
  getLastMigratedLegacyDraftPrefix,
  getSafeLocalStorage,
  getStorageItemWithLegacy,
  IDB_ASSETS_STORE,
  IDB_TX_TIMEOUT_MS,
  idbAssetCache,
  idbDelete,
  idbGet,
  openWorkspaceDb,
  resetIdbAssetCache,
  sampleDataUrlSignature,
  setLastMigratedLegacyDraftPrefix,
  withIdbTimeout,
} from './workspaceIdb';
import type { CardState, CustomFontDef, CustomIconDef } from './types';

export type DraftAssetDomain = 'art' | 'frame' | 'overlays' | 'icons' | 'fonts';

export interface DraftIdbFlags {
  hasArt: boolean;
  artMode?: 'procedural' | 'custom';
  artFileName: string | null;
  hasFrame: boolean;
  frameEnabled: boolean;
  frameFileName: string | null;
  hasOverlays: boolean;
  overlaysTruncated?: boolean;
  overlayCount?: number;
  hasIcons: boolean;
  hasFonts?: boolean;
  fontsTruncated?: boolean;
  fontCount?: number;
  savedAt: number;
}

export function saveDraftIdbFlagsSync(flags: DraftIdbFlags): boolean {
  try {
    const storage = getSafeLocalStorage();
    if (!storage) return false;
    storage.setItem(DRAFT_IDB_FLAGS_KEY, JSON.stringify(flags));
    return true;
  } catch {
    return false;
  }
}

export function loadDraftIdbFlagsSync(): DraftIdbFlags | null {
  try {
    const storage = getSafeLocalStorage();
    if (!storage) return null;
    const hasCurrentDraft = storage.getItem(DRAFT_STORAGE_KEY) !== null;
    let raw: string | null = null;
    const migratedPrefix = getLastMigratedLegacyDraftPrefix();
    if (hasCurrentDraft) {
      raw = storage.getItem(DRAFT_IDB_FLAGS_KEY);
    } else if (migratedPrefix) {
      raw = storage.getItem(`${migratedPrefix}:draft-idb-flags`);
    } else {
      raw = getStorageItemWithLegacy(DRAFT_IDB_FLAGS_KEY, LEGACY_DRAFT_IDB_FLAGS_KEYS);
    }
    if (!raw) return null;
    const obj = JSON.parse(raw) as Record<string, unknown>;
    if (!obj || typeof obj !== 'object') return null;
    return {
      hasArt: Boolean(obj.hasArt),
      artMode:
        obj.artMode === 'custom' || obj.artMode === 'procedural' ? obj.artMode : undefined,
      artFileName: typeof obj.artFileName === 'string' ? obj.artFileName : null,
      hasFrame: Boolean(obj.hasFrame),
      frameEnabled: Boolean(obj.frameEnabled),
      frameFileName: typeof obj.frameFileName === 'string' ? obj.frameFileName : null,
      hasOverlays: Boolean(obj.hasOverlays),
      overlaysTruncated:
        typeof obj.overlaysTruncated === 'boolean' ? obj.overlaysTruncated : undefined,
      overlayCount:
        typeof obj.overlayCount === 'number' && Number.isFinite(obj.overlayCount)
          ? Math.max(0, Math.round(obj.overlayCount))
          : undefined,
      hasIcons: Boolean(obj.hasIcons),
      hasFonts: typeof obj.hasFonts === 'boolean' ? obj.hasFonts : undefined,
      fontsTruncated:
        typeof obj.fontsTruncated === 'boolean' ? obj.fontsTruncated : undefined,
      fontCount:
        typeof obj.fontCount === 'number' && Number.isFinite(obj.fontCount)
          ? Math.max(0, Math.round(obj.fontCount))
          : undefined,
      savedAt: typeof obj.savedAt === 'number' && Number.isFinite(obj.savedAt) ? obj.savedAt : 0,
    };
  } catch {
    return null;
  }
}

export function buildOverlaysDirtySig(overlays: CardState['overlays']): string {
  if (overlays.length === 0) return '0';
  return overlays
    .map(
      (ov) =>
        `${JSON.stringify(ov.id)}:${JSON.stringify(ov.name)}:${sampleDataUrlSignature(ov.dataUrl)}:${ov.visible ? 1 : 0}:${ov.clipToArtBox ? 1 : 0}:${ov.baseLayer}:${ov.localZIndex}:${JSON.stringify(ov.anchorLayerId ?? '')}:${ov.x},${ov.y},${ov.scale},${ov.scaleX ?? ''},${ov.scaleY ?? ''},${ov.rotation},${ov.opacity}:${ov.flipX ? 1 : 0}:${ov.flipY ? 1 : 0}:${ov.blendMode}`
    )
    .join('|');
}

function buildIconsDirtySig(icons: readonly CustomIconDef[]): string {
  if (icons.length === 0) return '0';
  return icons
    .map(
      (ic) =>
        `${JSON.stringify(ic.key)}:${JSON.stringify(ic.label)}:${sampleDataUrlSignature(ic.dataUrl)}`
    )
    .join('|');
}

export function buildFontsDirtySig(fonts: readonly CustomFontDef[]): string {
  if (fonts.length === 0) return '0';
  return fonts
    .map(
      (cf) =>
        `${JSON.stringify(cf.id)}:${JSON.stringify(cf.name)}:${JSON.stringify(cf.familyName)}:${cf.format}:${sampleDataUrlSignature(cf.dataUrl)}`
    )
    .join('|');
}

export function shouldHydrateOverlaysFromIdb(
  cardOverlayCount: number,
  flags: DraftIdbFlags | null
): boolean {
  if (!flags || !flags.hasOverlays) return false;
  if (cardOverlayCount === 0) return true;
  if (flags.overlaysTruncated === true) return true;
  if (typeof flags.overlayCount === 'number' && cardOverlayCount < flags.overlayCount) return true;
  return flags.overlaysTruncated === undefined;
}

export function shouldHydrateFontsFromIdb(
  cardFontCount: number,
  flags: DraftIdbFlags | null
): boolean {
  if (!flags || !flags.hasFonts) return false;
  if (cardFontCount === 0) return true;
  if (flags.fontsTruncated === true) return true;
  if (typeof flags.fontCount === 'number' && cardFontCount < flags.fontCount) return true;
  return flags.fontsTruncated === undefined;
}

/**
 * Persists binary data URLs (`customDataUrl`, `customFrame.dataUrl`, `imageOverlays`, `customIcons`)
 * incrementally in IndexedDB using lightweight dirty-checking and confirms IDB writes before
 * updating cache state.
 */
export function persistDraftAssetsToIdb(
  card: CardState,
  options?: { preserveDomains?: ReadonlySet<DraftAssetDomain> }
): Promise<boolean> {
  return enqueueDraftIdbOp(async () => {
    const clean = prepareCardForExportJson(card, {
      stripDisabledFrame: false,
      stripRevertedArt: false,
    });
    const preserve = options?.preserveDomains;

    const nextArt = clean.artwork.customDataUrl ? clean.artwork.customDataUrl : null;
    const artDirty = idbAssetCache.art !== nextArt && !(preserve?.has('art') && !nextArt);
    const nextFrame = clean.customFrame.dataUrl ? clean.customFrame.dataUrl : null;
    const frameDirty = idbAssetCache.frame !== nextFrame && !(preserve?.has('frame') && !nextFrame);
    const overlayList = clean.overlays ?? [];
    const overlaysSig = buildOverlaysDirtySig(overlayList);
    const overlaysDirty =
      idbAssetCache.overlaysSig !== overlaysSig &&
      !(preserve?.has('overlays') && overlayList.length === 0);
    const iconList = clean.customIcons ?? [];
    const iconsSig = buildIconsDirtySig(iconList);
    const iconsDirty =
      idbAssetCache.iconsSig !== iconsSig &&
      !(preserve?.has('icons') && iconList.length === 0);
    const fontList = clean.customFonts ?? [];
    const fontsSig = buildFontsDirtySig(fontList);
    const fontsDirty =
      idbAssetCache.fontsSig !== fontsSig &&
      !(preserve?.has('fonts') && fontList.length === 0);

    if (!artDirty && !frameDirty && !overlaysDirty && !iconsDirty && !fontsDirty) {
      return true;
    }

    const gen = bumpIdbAssetGen();
    const dbPromise = openWorkspaceDb();
    const db = await dbPromise;
    if (!db) return false;

    const overlaySnapshot = overlaysDirty ? overlayList.map((ov) => ({ ...ov })) : null;
    const iconSnapshot = iconsDirty ? iconList.map((ic) => ({ ...ic })) : null;
    const fontSnapshot = fontsDirty ? fontList.map((cf) => ({ ...cf })) : null;

    const ok = await withIdbTimeout(
      new Promise<boolean>((resolve) => {
        try {
          const tx = db.transaction(IDB_ASSETS_STORE, 'readwrite');
          const store = tx.objectStore(IDB_ASSETS_STORE);
          if (artDirty) {
            if (nextArt) store.put(nextArt, 'draft:artwork');
            else store.delete('draft:artwork');
          }
          if (frameDirty) {
            if (nextFrame) store.put(nextFrame, 'draft:frame');
            else store.delete('draft:frame');
          }
          if (overlaysDirty && overlaySnapshot) {
            if (overlaySnapshot.length > 0) store.put(overlaySnapshot, 'draft:overlays');
            else store.delete('draft:overlays');
          }
          if (iconsDirty && iconSnapshot) {
            if (iconSnapshot.length > 0) store.put(iconSnapshot, 'draft:icons');
            else store.delete('draft:icons');
          }
          if (fontsDirty && fontSnapshot) {
            if (fontSnapshot.length > 0) store.put(fontSnapshot, 'draft:fonts');
            else store.delete('draft:fonts');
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

    if (ok && gen === getIdbAssetGen()) {
      if (artDirty) idbAssetCache.art = nextArt;
      if (frameDirty) idbAssetCache.frame = nextFrame;
      if (overlaysDirty) idbAssetCache.overlaysSig = overlaysSig;
      if (iconsDirty) idbAssetCache.iconsSig = iconsSig;
      if (fontsDirty) idbAssetCache.fontsSig = fontsSig;
    }
    return ok;
  });
}

/**
 * Hydrates oversized assets stored in IndexedDB back onto the card after initial boot
 * strictly according to `DraftIdbFlags` written alongside the sync metadata draft.
 */
export async function hydrateDraftAssetsFromIdb(
  card: CardState,
  flags: DraftIdbFlags | null
): Promise<{
  artworkUrl?: string;
  artworkMode?: 'procedural' | 'custom';
  artworkFileName?: string | null;
  frameUrl?: string;
  frameEnabled?: boolean;
  frameFileName?: string | null;
  overlays?: CardState['overlays'];
  overlaysDivergedFromIdb?: boolean;
  customIcons?: CustomIconDef[];
  customFonts?: CustomFontDef[];
  fontsDivergedFromIdb?: boolean;
  artReadFailed?: boolean;
  frameReadFailed?: boolean;
  overlaysReadFailed?: boolean;
  iconsReadFailed?: boolean;
  fontsReadFailed?: boolean;
}> {
  if (!flags) {
    return {};
  }

  const gen = getIdbAssetGen();
  const needArt = flags.hasArt && !card.artwork.customDataUrl;
  const needFrame = flags.hasFrame && !card.customFrame.dataUrl;
  const needOverlays = shouldHydrateOverlaysFromIdb(card.overlays.length, flags);
  const needIcons = flags.hasIcons;
  const cardFonts = card.customFonts ?? [];
  const needFonts = shouldHydrateFontsFromIdb(cardFonts.length, flags);

  const [artRes, frameRes, overlaysRes, iconsRes, fontsRes] = await Promise.all([
    needArt ? idbGet<string>(IDB_ASSETS_STORE, 'draft:artwork') : Promise.resolve({ ok: true, value: null }),
    needFrame ? idbGet<string>(IDB_ASSETS_STORE, 'draft:frame') : Promise.resolve({ ok: true, value: null }),
    needOverlays
      ? idbGet<unknown>(IDB_ASSETS_STORE, 'draft:overlays')
      : Promise.resolve({ ok: true, value: null }),
    needIcons
      ? idbGet<unknown>(IDB_ASSETS_STORE, 'draft:icons')
      : Promise.resolve({ ok: true, value: null }),
    needFonts
      ? idbGet<unknown>(IDB_ASSETS_STORE, 'draft:fonts')
      : Promise.resolve({ ok: true, value: null }),
  ]);

  const safeArt = isSafeImageDataUrl(artRes.value) ? artRes.value : undefined;
  const safeFrame = isSafeImageDataUrl(frameRes.value) ? frameRes.value : undefined;
  const hydratedOverlays = sanitizeOverlays(overlaysRes.value, card.layers);
  let safeOverlays: CardState['overlays'] | undefined;
  if (hydratedOverlays.length > 0) {
    if (hydratedOverlays.length >= card.overlays.length) {
      if (card.overlays.length === 0) {
        safeOverlays = hydratedOverlays;
      } else {
        // Preserve fresher localStorage overlays first before appending IDB-only overlays up to cap
        const cardIds = new Set(card.overlays.map((o) => o.id));
        const merged = [...card.overlays];
        for (const ho of hydratedOverlays) {
          if (!cardIds.has(ho.id)) merged.push(ho);
        }
        safeOverlays = normalizeOverlayZOrder(
          merged.slice(0, MAX_IMAGE_OVERLAYS),
          Math.max(1, card.layers.length)
        );
      }
    } else if (card.overlays.length < MAX_IMAGE_OVERLAYS) {
      const cardIds = new Set(card.overlays.map((o) => o.id));
      const missingFromCard = hydratedOverlays.filter((o) => !cardIds.has(o.id));
      if (missingFromCard.length > 0) {
        safeOverlays = normalizeOverlayZOrder(
          [...card.overlays, ...missingFromCard].slice(0, MAX_IMAGE_OVERLAYS),
          Math.max(1, card.layers.length)
        );
      }
    }
  }
  const safeIcons = Array.isArray(iconsRes.value) ? sanitizeCustomIcons(iconsRes.value) : undefined;
  const hydratedFonts = Array.isArray(fontsRes.value) ? sanitizeCustomFonts(fontsRes.value) : [];
  let safeFonts: CustomFontDef[] | undefined;
  if (hydratedFonts.length > 0) {
    if (cardFonts.length === 0) {
      safeFonts = hydratedFonts;
    } else {
      const cardFontIds = new Set(cardFonts.map((f) => f.id));
      const mergedFonts = [...cardFonts];
      for (const hf of hydratedFonts) {
        if (!cardFontIds.has(hf.id)) mergedFonts.push(hf);
      }
      safeFonts = mergedFonts.slice(0, MAX_CUSTOM_FONTS);
    }
  }

  const idbOverlaysSig =
    hydratedOverlays.length > 0 ? buildOverlaysDirtySig(hydratedOverlays) : '0';
  const idbFontsSig =
    hydratedFonts.length > 0 ? buildFontsDirtySig(hydratedFonts) : '0';
  const overlaysDivergedFromIdb = Boolean(
    needOverlays &&
      hydratedOverlays.length > 0 &&
      buildOverlaysDirtySig(safeOverlays ?? card.overlays) !== idbOverlaysSig
  );
  const fontsDivergedFromIdb = Boolean(
    needFonts &&
      hydratedFonts.length > 0 &&
      buildFontsDirtySig(safeFonts ?? cardFonts) !== idbFontsSig
  );

  if (gen === getIdbAssetGen()) {
    // Seed undefined idbAssetCache slots strictly from IDB-stored values so fresher LS metadata is still flushed
    if (idbAssetCache.art === undefined) {
      if (safeArt) idbAssetCache.art = safeArt;
      else if (!flags.hasArt && !card.artwork.customDataUrl) idbAssetCache.art = null;
    }

    if (idbAssetCache.frame === undefined) {
      if (safeFrame) idbAssetCache.frame = safeFrame;
      else if (!flags.hasFrame && !card.customFrame.dataUrl) idbAssetCache.frame = null;
    }

    if (idbAssetCache.overlaysSig === undefined) {
      if (hydratedOverlays.length > 0) idbAssetCache.overlaysSig = idbOverlaysSig;
      else if (!flags.hasOverlays && card.overlays.length === 0) idbAssetCache.overlaysSig = '0';
    }

    if (idbAssetCache.iconsSig === undefined) {
      if (safeIcons && safeIcons.length > 0) idbAssetCache.iconsSig = buildIconsDirtySig(safeIcons);
      else if (!flags.hasIcons && (card.customIcons ?? []).length === 0) idbAssetCache.iconsSig = '0';
    }

    if (idbAssetCache.fontsSig === undefined) {
      if (hydratedFonts.length > 0) idbAssetCache.fontsSig = idbFontsSig;
      else if (!flags.hasFonts && cardFonts.length === 0) idbAssetCache.fontsSig = '0';
    }
  }

  return {
    ...(safeArt
      ? {
          artworkUrl: safeArt,
          artworkMode: flags.artMode ?? (card.artwork.mode === 'procedural' ? 'custom' : card.artwork.mode),
          artworkFileName: flags.artFileName,
        }
      : {}),
    ...(safeFrame
      ? {
          frameUrl: safeFrame,
          frameEnabled: flags.frameEnabled,
          frameFileName: flags.frameFileName,
        }
      : {}),
    ...(safeOverlays ? { overlays: safeOverlays } : {}),
    ...(overlaysDivergedFromIdb ? { overlaysDivergedFromIdb: true } : {}),
    ...(safeIcons && safeIcons.length > 0 ? { customIcons: safeIcons } : {}),
    ...(safeFonts && safeFonts.length > 0 ? { customFonts: safeFonts } : {}),
    ...(fontsDivergedFromIdb ? { fontsDivergedFromIdb: true } : {}),
    ...(needArt && !artRes.ok ? { artReadFailed: true } : {}),
    ...(needFrame && !frameRes.ok ? { frameReadFailed: true } : {}),
    ...(needOverlays && !overlaysRes.ok ? { overlaysReadFailed: true } : {}),
    ...(needIcons && !iconsRes.ok ? { iconsReadFailed: true } : {}),
    ...(needFonts && !fontsRes.ok ? { fontsReadFailed: true } : {}),
  };
}

/**
 * Synchronous localStorage fallback check for legacy/small drafts at startup.
 */
export function loadInitialDraftSync(): {
  card: CardState | null;
  restoredWithoutLargeArt: boolean;
} {
  let restoredWithoutLargeArt = false;
  setLastMigratedLegacyDraftPrefix(null);
  try {
    const storage = getSafeLocalStorage();
    if (!storage) {
      return { card: null, restoredWithoutLargeArt: false };
    }

    let raw = storage.getItem(DRAFT_STORAGE_KEY);
    let fromLegacyKey: string | null = null;
    if (!raw) {
      for (const legacyKey of LEGACY_DRAFT_STORAGE_KEYS) {
        const legacy = storage.getItem(legacyKey);
        if (legacy) {
          raw = legacy;
          fromLegacyKey = legacyKey;
          break;
        }
      }
    }
    const strippedFlag = fromLegacyKey
      ? storage.getItem(`${fromLegacyKey.replace(/:draft$/, '')}:stripped-art`)
      : storage.getItem(DRAFT_STRIPPED_ART_KEY);
    if (strippedFlag) {
      restoredWithoutLargeArt = true;
    }

    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && parsed.artwork && typeof parsed.artwork === 'object') {
        const art = parsed.artwork as Record<string, unknown>;
        if (art.customDataUrl === DRAFT_ART_REF_TOKEN) {
          let savedArt = fromLegacyKey ? null : storage.getItem(DRAFT_ART_STORAGE_KEY);
          if (!savedArt && fromLegacyKey) {
            const matchedArtKey = fromLegacyKey.replace(/:draft$/, ':draft-art');
            savedArt = storage.getItem(matchedArtKey);
          }
          if (savedArt) {
            art.customDataUrl = savedArt;
          } else {
            art.mode = 'procedural';
            art.customDataUrl = null;
          }
        }
      }
      const validated = validateCardJson(parsed, {
        preserveRevertedArt: true,
        preserveDanglingCustomFontIds: true,
      });
      if (validated.ok) {
        if (fromLegacyKey) {
          setLastMigratedLegacyDraftPrefix(fromLegacyKey.replace(/:draft$/, ''));
        }
        return { card: validated.card, restoredWithoutLargeArt };
      }
    }
  } catch {
    // Ignore restricted file:/// or private-mode localStorage errors
  }
  return { card: null, restoredWithoutLargeArt: false };
}

export function cleanupLegacyDraftStorageKeys(): void {
  try {
    const storage = getSafeLocalStorage();
    if (!storage) return;
    for (const legacyKey of LEGACY_DRAFT_STORAGE_KEYS) {
      storage.removeItem(legacyKey);
    }
    for (const legacyArtKey of LEGACY_DRAFT_ART_STORAGE_KEYS) {
      storage.removeItem(legacyArtKey);
    }
    for (const legacyFlagsKey of LEGACY_DRAFT_IDB_FLAGS_KEYS) {
      storage.removeItem(legacyFlagsKey);
    }
    for (const legacyStrippedKey of LEGACY_DRAFT_STRIPPED_ART_KEYS) {
      storage.removeItem(legacyStrippedKey);
    }
  } catch {
    // Ignore storage restrictions
  }
}

export async function clearAllWorkspaceDraftStorage(): Promise<void> {
  resetIdbAssetCache();
  try {
    const storage = getSafeLocalStorage();
    if (storage) {
      storage.removeItem(DRAFT_STORAGE_KEY);
      storage.removeItem(DRAFT_ART_STORAGE_KEY);
      storage.removeItem(DRAFT_IDB_FLAGS_KEY);
      for (const legacyKey of LEGACY_DRAFT_STORAGE_KEYS) {
        storage.removeItem(legacyKey);
      }
      for (const legacyArtKey of LEGACY_DRAFT_ART_STORAGE_KEYS) {
        storage.removeItem(legacyArtKey);
      }
      for (const legacyFlagsKey of LEGACY_DRAFT_IDB_FLAGS_KEYS) {
        storage.removeItem(legacyFlagsKey);
      }
      storage.removeItem(DRAFT_STRIPPED_ART_KEY);
      for (const legacyStrippedKey of LEGACY_DRAFT_STRIPPED_ART_KEYS) {
        storage.removeItem(legacyStrippedKey);
      }
    }
  } catch {
    // Ignore storage restrictions
  }
  await enqueueDraftIdbOp(() =>
    Promise.all([
      idbDelete(IDB_ASSETS_STORE, 'draft:artwork'),
      idbDelete(IDB_ASSETS_STORE, 'draft:frame'),
      idbDelete(IDB_ASSETS_STORE, 'draft:overlays'),
      idbDelete(IDB_ASSETS_STORE, 'draft:icons'),
      idbDelete(IDB_ASSETS_STORE, 'draft:fonts'),
    ])
  );
}
