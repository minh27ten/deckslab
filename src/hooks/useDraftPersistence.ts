import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject } from 'react';
import {
  CUSTOM_ICONS_STORAGE_KEY,
  CUSTOM_PRESETS_STORAGE_KEY,
  DRAFT_ART_REF_TOKEN,
  DRAFT_ART_STORAGE_KEY,
  DRAFT_IDB_FLAGS_KEY,
  DRAFT_STORAGE_KEY,
  DRAFT_STRIPPED_ART_KEY,
  LEGACY_DRAFT_STRIPPED_ART_KEYS,
  WORKSPACE_PREFS_STORAGE_KEY,
  WORKSPACE_SLOTS_STORAGE_KEY,
  WORKSPACE_SLOTS_SYNC_KEY,
} from '../core/edition';
import { isBuiltinElementFontId, MAX_CUSTOM_FONTS } from '../core/fontUtils';
import {
  MAX_CUSTOM_ICONS,
  MAX_CUSTOM_RARITIES,
  MAX_DRAFT_IMAGE_CHARS,
  MAX_IMAGE_OVERLAYS,
  normalizeOverlayZOrder,
  prepareCardForExportJson,
} from '../core/presets';
import type { CardState, CustomIconDef, CustomPresetDef } from '../core/types';
import { areCardStatesEqual, type WorkbenchAction } from '../core/workbenchReducer';
import {
  buildFontsDirtySig,
  buildOverlaysDirtySig,
  cleanupLegacyDraftStorageKeys,
  CUSTOM_ICONS_SYNC_KEY,
  CUSTOM_PRESETS_SYNC_KEY,
  hydrateDraftAssetsFromIdb,
  listWorkspaceSlots,
  loadCustomIcons,
  loadCustomPresetsWithStatus,
  loadDraftIdbFlagsSync,
  mergeCustomIcons,
  persistDraftAssetsToIdb,
  resetIdbAssetCache,
  sampleDataUrlSignature,
  saveCustomIcons,
  saveDraftIdbFlagsSync,
  saveWorkspacePrefsSync,
  shouldHydrateFontsFromIdb,
  shouldHydrateOverlaysFromIdb,
  type DraftAssetDomain,
  type DraftIdbFlags,
  type WorkspacePrefs,
  type WorkspaceSlotMeta,
} from '../core/workspaceStorage';

export interface AssetMutationFlags {
  art: boolean;
  frame: boolean;
  overlays: boolean;
  icons: boolean;
  fonts: boolean;
  cardReplaced: boolean;
}

interface UseDraftPersistenceArgs {
  card: CardState;
  hasModified: boolean;
  hadRestoredDraft: boolean;
  restoredWithoutLargeArt: boolean;
  latestCardRef: MutableRefObject<CardState>;
  latestPrefsRef: MutableRefObject<WorkspacePrefs>;
  currentPrefs: WorkspacePrefs;
  customIconUrlSig: string;
  dispatch: Dispatch<WorkbenchAction>;
  setWorkspaceSlots: (slots: WorkspaceSlotMeta[]) => void;
  onHydrateCustomPresets: (res: { items: CustomPresetDef[]; ok: boolean }) => void;
  onSyncCustomIcons: (icons: CustomIconDef[]) => void;
  showNotice: (kind: 'ok' | 'warn' | 'err', text: string) => void;
}

export function useDraftPersistence({
  card,
  hasModified,
  hadRestoredDraft,
  restoredWithoutLargeArt,
  latestCardRef,
  latestPrefsRef,
  currentPrefs,
  customIconUrlSig,
  dispatch,
  setWorkspaceSlots,
  onHydrateCustomPresets,
  onSyncCustomIcons,
  showNotice,
}: UseDraftPersistenceArgs) {
  const [savedLabel, setSavedLabel] = useState<string | null>(null);
  const [hydrationSettled, setHydrationSettled] = useState(false);

  const assetMutatedRef = useRef<AssetMutationFlags>({
    art: false,
    frame: false,
    overlays: false,
    icons: false,
    fonts: false,
    cardReplaced: false,
  });
  const deletedIconKeysRef = useRef<Set<string>>(new Set());
  const deletedOverlayIdsRef = useRef<Set<string>>(new Set());
  const deletedFontIdsRef = useRef<Set<string>>(new Set());
  const failedHydrationDomainsRef = useRef<Set<DraftAssetDomain>>(new Set());
  const bootIdbFlagsRef = useRef<DraftIdbFlags | null>(null);
  const suppressBootExpectedCardRef = useRef<CardState | null>(null);
  const suppressIconsBaselineCardRef = useRef<CardState | null>(null);
  const iconsReadWarnedRef = useRef(false);
  const remoteIconsSyncedRef = useRef(false);
  const legacyCleanedRef = useRef(false);
  const hydrationSettledRef = useRef(false);
  const missingHydratedDomainsRef = useRef<string[]>([]);
  const hasModifiedRef = useRef(hasModified);
  hasModifiedRef.current = hasModified;
  const localQuotaWarnedRef = useRef(false);
  const idbQuotaWarnedRef = useRef(false);
  const iconsLoadOkRef = useRef(false);
  const lastImmediateBinarySigRef = useRef<string>('');
  const lastPersistedIdbSigRef = useRef<string>('');
  const idbConfirmedForCurrentSigRef = useRef(false);
  const artQuotaBlockedUrlRef = useRef<string | null>(null);
  const lastCheckedHeavyAssetRefsRef = useRef<{
    artwork: CardState['artwork'];
    customFrame: CardState['customFrame'];
    overlays: CardState['overlays'];
    customIcons: CardState['customIcons'];
    customFonts: CardState['customFonts'];
  } | null>(null);
  const lastPersistedFlagsSigRef = useRef<string | null>(null);
  const idbPersistSeqRef = useRef(0);
  const lastPersistedArtRef = useRef<string | null | undefined>(undefined);
  const lastPersistedDraftRef = useRef<string | null | undefined>(undefined);
  const lastPersistedIconsSigRef = useRef<string | null>(null);
  const lastFlushedCardRef = useRef<CardState | null>(null);
  const suppressNextIconsSaveRef = useRef(false);
  const remoteDraftInvalidatedRef = useRef(false);
  const suppressNextDraftAutosaveRef = useRef(false);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastObservedCardRef = useRef<CardState>(card);
  const lastSavedPrefsJsonRef = useRef<string | null>(null);

  const buildBinaryAssetsSig = useCallback((c: CardState): string => {
    const artSig = c.artwork.customDataUrl
      ? `${c.artwork.mode}:${sampleDataUrlSignature(c.artwork.customDataUrl)}`
      : `${c.artwork.mode}:0`;
    const frameSig = c.customFrame.dataUrl
      ? `${c.customFrame.enabled ? 1 : 0}:${sampleDataUrlSignature(c.customFrame.dataUrl)}`
      : '0';
    const ovSig = (c.overlays ?? [])
      .map((ov) => `${JSON.stringify(ov.id)}:${sampleDataUrlSignature(ov.dataUrl)}`)
      .join(',');
    const icSig = (c.customIcons ?? [])
      .map((ic) => `${JSON.stringify(ic.key)}:${sampleDataUrlSignature(ic.dataUrl)}`)
      .join(',');
    const fontSig = (c.customFonts ?? [])
      .map((cf) => `${JSON.stringify(cf.id)}:${sampleDataUrlSignature(cf.dataUrl)}`)
      .join(',');
    return `${artSig}|${frameSig}|${ovSig}|${icSig}|${fontSig}`;
  }, []);

  const buildFullIdbAssetsSig = useCallback((c: CardState): string => {
    const artSig = c.artwork.customDataUrl
      ? `${c.artwork.mode}:${sampleDataUrlSignature(c.artwork.customDataUrl)}`
      : `${c.artwork.mode}:0`;
    const frameSig = c.customFrame.dataUrl
      ? `${c.customFrame.enabled ? 1 : 0}:${sampleDataUrlSignature(c.customFrame.dataUrl)}`
      : '0';
    const ovSig = buildOverlaysDirtySig(c.overlays ?? []);
    const icSig = (c.customIcons ?? [])
      .map((ic) => `${JSON.stringify(ic.key)}:${JSON.stringify(ic.label)}:${sampleDataUrlSignature(ic.dataUrl)}`)
      .join(',');
    const fontSig = buildFontsDirtySig(c.customFonts ?? []);
    return `${artSig}|${frameSig}|${ovSig}|${icSig}|${fontSig}`;
  }, []);

  const buildIconsSyncSig = useCallback((icons: readonly CustomIconDef[]): string => {
    return icons
      .map((ic) => `${JSON.stringify(ic.key.toUpperCase())}:${sampleDataUrlSignature(ic.dataUrl)}`)
      .sort()
      .join('|');
  }, []);

  const markAssetMutated = useCallback((domain: keyof AssetMutationFlags | 'all') => {
    if (domain === 'all') {
      failedHydrationDomainsRef.current.clear();
      assetMutatedRef.current = {
        art: true,
        frame: true,
        overlays: true,
        icons: assetMutatedRef.current.icons,
        fonts: true,
        cardReplaced: true,
      };
      return;
    }
    if (domain !== 'cardReplaced') {
      failedHydrationDomainsRef.current.delete(domain);
    }
    if (domain === 'icons') {
      suppressNextIconsSaveRef.current = false;
    }
    assetMutatedRef.current[domain] = true;
  }, []);

  const markIconDeleted = useCallback((key: string) => {
    deletedIconKeysRef.current.add(key.toUpperCase());
    failedHydrationDomainsRef.current.delete('icons');
    suppressNextIconsSaveRef.current = false;
    assetMutatedRef.current.icons = true;
  }, []);

  const unmarkIconDeleted = useCallback((key: string) => {
    deletedIconKeysRef.current.delete(key.toUpperCase());
  }, []);

  const markOverlayDeleted = useCallback((id: string) => {
    deletedOverlayIdsRef.current.add(id);
    failedHydrationDomainsRef.current.delete('overlays');
    assetMutatedRef.current.overlays = true;
  }, []);

  const unmarkOverlayDeleted = useCallback((id: string) => {
    deletedOverlayIdsRef.current.delete(id);
  }, []);

  const markFontDeleted = useCallback((id: string) => {
    deletedFontIdsRef.current.add(id);
    failedHydrationDomainsRef.current.delete('fonts');
    assetMutatedRef.current.fonts = true;
  }, []);

  const unmarkFontDeleted = useCallback((id: string) => {
    deletedFontIdsRef.current.delete(id);
  }, []);

  const buildDraftFlagsSnapshot = useCallback(
    (
      cleanCard: CardState,
      overlaysTruncated: boolean,
      strippedByLimit: boolean,
      fontsTruncated: boolean
    ): { flags: DraftIdbFlags; sig: string } => {
      const hasCustomArt = Boolean(cleanCard.artwork.customDataUrl);
      const hasFrameBinary = Boolean(cleanCard.customFrame.dataUrl);
      const hasOverlayBinary = cleanCard.overlays.length > 0;
      const hasIcons = (cleanCard.customIcons ?? []).length > 0;
      const fontCount = (cleanCard.customFonts ?? []).length;
      const hasFonts = fontCount > 0;
      const flags: DraftIdbFlags = {
        hasArt: hasCustomArt,
        artMode: cleanCard.artwork.mode,
        artFileName: cleanCard.artwork.customFileName ?? null,
        hasFrame: hasFrameBinary,
        frameEnabled: cleanCard.customFrame.enabled,
        frameFileName: cleanCard.customFrame.fileName ?? null,
        hasOverlays: hasOverlayBinary,
        overlaysTruncated,
        overlayCount: cleanCard.overlays.length,
        hasIcons,
        hasFonts,
        fontsTruncated,
        fontCount,
        savedAt: Date.now(),
      };
      const sig = JSON.stringify([
        flags.hasArt,
        flags.artMode,
        flags.artFileName,
        flags.hasFrame,
        flags.frameEnabled,
        flags.frameFileName,
        flags.hasOverlays,
        flags.overlaysTruncated,
        flags.overlayCount,
        flags.hasIcons,
        flags.hasFonts,
        flags.fontsTruncated,
        flags.fontCount,
        strippedByLimit,
      ]);
      return { flags, sig };
    },
    []
  );

  const resetPersistenceTrackers = useCallback(() => {
    idbPersistSeqRef.current++;
    if (autosaveTimerRef.current !== null) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    lastPersistedArtRef.current = null;
    lastPersistedDraftRef.current = null;
    lastImmediateBinarySigRef.current = '';
    lastPersistedIdbSigRef.current = '';
    idbConfirmedForCurrentSigRef.current = false;
    artQuotaBlockedUrlRef.current = null;
    lastCheckedHeavyAssetRefsRef.current = null;
    lastPersistedFlagsSigRef.current = null;
    suppressNextDraftAutosaveRef.current = false;
    suppressBootExpectedCardRef.current = null;
    suppressIconsBaselineCardRef.current = null;
    failedHydrationDomainsRef.current.clear();
    bootIdbFlagsRef.current = null;
    lastFlushedCardRef.current = null;
    remoteDraftInvalidatedRef.current = false;
    localQuotaWarnedRef.current = false;
    idbQuotaWarnedRef.current = false;
    deletedOverlayIdsRef.current.clear();
    deletedFontIdsRef.current.clear();
    setSavedLabel(null);
    assetMutatedRef.current = {
      art: false,
      frame: false,
      overlays: false,
      icons: assetMutatedRef.current.icons,
      fonts: false,
      cardReplaced: false,
    };
  }, []);

  // Load workspace slots, presets, icons and hydrate oversized IndexedDB assets on mount
  useEffect(() => {
    let active = true;
    const idbFlags = hadRestoredDraft ? loadDraftIdbFlagsSync() : null;
    bootIdbFlagsRef.current = idbFlags;

    listWorkspaceSlots()
      .then((slots) => {
        if (active) setWorkspaceSlots(slots);
      })
      .catch(() => {});

    loadCustomPresetsWithStatus()
      .then((res) => {
        if (active) onHydrateCustomPresets(res);
      })
      .catch(() => {
        if (active) onHydrateCustomPresets({ items: [], ok: false });
      });

    Promise.all([
      loadCustomIcons().catch(() => ({ items: [] as CustomIconDef[], ok: false })),
      hadRestoredDraft
        ? hydrateDraftAssetsFromIdb(latestCardRef.current, idbFlags).catch(() => ({}))
        : Promise.resolve({}),
    ])
      .then(([loadedIconsRes, assets]) => {
        if (!active) return;
        iconsLoadOkRef.current = loadedIconsRes.ok;
        const savedIcons = loadedIconsRes.items;
        const typedAssets = assets as Awaited<ReturnType<typeof hydrateDraftAssetsFromIdb>>;
        const hydratedIcons = typedAssets.customIcons ?? [];
        const shouldSkipMountedIcons = remoteIconsSyncedRef.current;
        const combinedIcons = shouldSkipMountedIcons
          ? []
          : mergeCustomIcons(savedIcons, hydratedIcons).filter(
              (ic) => !deletedIconKeysRef.current.has(ic.key.toUpperCase())
            );
        const mutated = assetMutatedRef.current;

        const missingDomains: string[] = [];
        const failedDomains = new Set<DraftAssetDomain>();
        if (hadRestoredDraft && idbFlags && !mutated.cardReplaced) {
          const curCard = latestCardRef.current;
          if (
            idbFlags.hasArt &&
            idbFlags.artMode !== 'procedural' &&
            !mutated.art &&
            !curCard.artwork.customDataUrl &&
            !typedAssets.artworkUrl
          ) {
            missingDomains.push('artwork');
            failedDomains.add('art');
          } else if (typedAssets.artReadFailed && !mutated.art) {
            failedDomains.add('art');
          }
          if (
            idbFlags.hasFrame &&
            !mutated.frame &&
            !curCard.customFrame.dataUrl &&
            !typedAssets.frameUrl
          ) {
            missingDomains.push('custom frame');
            failedDomains.add('frame');
          } else if (typedAssets.frameReadFailed && !mutated.frame) {
            failedDomains.add('frame');
          }
          const expectedOverlayCount =
            typeof idbFlags.overlayCount === 'number' ? idbFlags.overlayCount : 0;
          const hydratedOverlayCount = Math.max(
            curCard.overlays.length,
            typedAssets.overlays?.length ?? 0
          );
          if (
            idbFlags.hasOverlays &&
            !mutated.overlays &&
            shouldHydrateOverlaysFromIdb(curCard.overlays.length, idbFlags) &&
            (!typedAssets.overlays ||
              typedAssets.overlays.length === 0 ||
              (expectedOverlayCount > 0 && hydratedOverlayCount < expectedOverlayCount))
          ) {
            missingDomains.push('composite overlays');
            failedDomains.add('overlays');
          } else if (typedAssets.overlaysReadFailed && !mutated.overlays) {
            failedDomains.add('overlays');
          }
          if (
            idbFlags.hasIcons &&
            !mutated.icons &&
            (curCard.customIcons ?? []).length === 0 &&
            combinedIcons.length === 0
          ) {
            missingDomains.push('custom icons');
            failedDomains.add('icons');
          } else if (typedAssets.iconsReadFailed && !mutated.icons) {
            failedDomains.add('icons');
          }
          const expectedFontCount =
            typeof idbFlags.fontCount === 'number' ? idbFlags.fontCount : 0;
          const hydratedFontCount = Math.max(
            (curCard.customFonts ?? []).length,
            typedAssets.customFonts?.length ?? 0
          );
          if (
            idbFlags.hasFonts &&
            !mutated.fonts &&
            shouldHydrateFontsFromIdb((curCard.customFonts ?? []).length, idbFlags) &&
            (!typedAssets.customFonts ||
              typedAssets.customFonts.length === 0 ||
              (expectedFontCount > 0 && hydratedFontCount < expectedFontCount))
          ) {
            missingDomains.push('custom fonts');
            failedDomains.add('fonts');
          } else if (typedAssets.fontsReadFailed && !mutated.fonts) {
            failedDomains.add('fonts');
          }
        }
        missingHydratedDomainsRef.current = missingDomains;
        failedHydrationDomainsRef.current = failedDomains;

        const curRarityIds = new Set(
          latestCardRef.current.customRarities.map((r) => r.id.toLowerCase())
        );
        const liveSavedRarities = latestPrefsRef.current.savedCustomRarities;
        const hasMissingSavedRarities = liveSavedRarities.some(
          (r) => !curRarityIds.has(r.id.toLowerCase())
        );
        const curCustomFontIds = new Set([
          ...(latestCardRef.current.customFonts ?? []).map((f) => f.id),
          ...(typedAssets.customFonts ?? []).map((f) => f.id),
        ]);
        const skipDanglingFontPrune =
          Boolean(typedAssets.fontsReadFailed) || failedDomains.has('fonts');
        const hasDanglingFontIds =
          hadRestoredDraft &&
          !skipDanglingFontPrune &&
          (Boolean(
            latestCardRef.current.style.customFontId &&
              !curCustomFontIds.has(latestCardRef.current.style.customFontId)
          ) ||
            Object.values(latestCardRef.current.style.elementStyles ?? {}).some(
              (es) =>
                Boolean(es?.fontId) &&
                !isBuiltinElementFontId(es!.fontId!) &&
                !curCustomFontIds.has(es!.fontId!)
            ));
        const hasAssetUpdates = Boolean(
          (hadRestoredDraft &&
            (Boolean(typedAssets.artworkUrl) ||
              Boolean(typedAssets.frameUrl) ||
              Boolean(typedAssets.overlays?.length) ||
              Boolean(typedAssets.customFonts?.length))) ||
            hasDanglingFontIds ||
            hasMissingSavedRarities ||
            combinedIcons.length > 0
        );

        const applyHydratedAssets = (
          prev: CardState,
          ctx?: { isActive: boolean; isBootDraft: boolean }
        ): CardState => {
          const isActiveSnapshot = !ctx || ctx.isActive;
          const isBootSnapshot = Boolean(ctx?.isBootDraft);
          const curMutated = assetMutatedRef.current;
          const mergedIcons = remoteIconsSyncedRef.current
            ? prev.customIcons ?? []
            : mergeCustomIcons(prev.customIcons ?? [], combinedIcons).filter(
                (ic) => !deletedIconKeysRef.current.has(ic.key.toUpperCase())
              );
          const curLiveSavedRarities = latestPrefsRef.current.savedCustomRarities;

          // Non-active history snapshot: only hydrate the boot draft snapshot (e.g. pushed before hydration settled)
          if (!isActiveSnapshot && (!isBootSnapshot || !hadRestoredDraft)) {
            return prev;
          }

          if (!hadRestoredDraft || (isActiveSnapshot && curMutated.cardReplaced)) {
            const prevIcons = prev.customIcons ?? [];
            const nextIcons = mergedIcons.slice(0, MAX_CUSTOM_ICONS);
            const iconsUnchanged =
              nextIcons.length === prevIcons.length &&
              nextIcons.every(
                (ic, idx) => ic.key === prevIcons[idx]?.key && ic.dataUrl === prevIcons[idx]?.dataUrl
              );
            const prevRarIds = new Set(prev.customRarities.map((r) => r.id.toLowerCase()));
            const extraRarities =
              isActiveSnapshot && !curMutated.cardReplaced
                ? curLiveSavedRarities.filter((r) => !prevRarIds.has(r.id.toLowerCase()))
                : [];
            if (iconsUnchanged && extraRarities.length === 0) return prev;
            return {
              ...prev,
              ...(iconsUnchanged ? {} : { customIcons: nextIcons }),
              ...(extraRarities.length > 0
                ? {
                    customRarities: [...prev.customRarities, ...extraRarities].slice(
                      0,
                      MAX_CUSTOM_RARITIES
                    ),
                  }
                : {}),
            };
          }

          const skipArtForMutation = isActiveSnapshot && curMutated.art;
          const skipFrameForMutation = isActiveSnapshot && curMutated.frame;
          const applyArt = Boolean(
            typedAssets.artworkUrl && !skipArtForMutation && !prev.artwork.customDataUrl
          );
          const applyFrame = Boolean(
            typedAssets.frameUrl && !skipFrameForMutation && !prev.customFrame.dataUrl
          );
          let nextOverlays = prev.overlays;
          let applyOverlays = false;
          if (typedAssets.overlays && typedAssets.overlays.length > 0) {
            if (isActiveSnapshot && curMutated.overlays) {
              // Preserve user edits to LS-loaded overlays while restoring any unhydrated IDB-only overlays
              const prevIds = new Set(prev.overlays.map((o) => o.id));
              const missingIdbOverlays = typedAssets.overlays.filter(
                (o) => !prevIds.has(o.id) && !deletedOverlayIdsRef.current.has(o.id)
              );
              if (missingIdbOverlays.length > 0) {
                nextOverlays = normalizeOverlayZOrder(
                  [...prev.overlays, ...missingIdbOverlays].slice(0, MAX_IMAGE_OVERLAYS),
                  Math.max(1, prev.layers.length)
                );
                applyOverlays = true;
              }
            } else if (
              typedAssets.overlays.length >= prev.overlays.length &&
              (typedAssets.overlays.length > prev.overlays.length ||
                buildOverlaysDirtySig(typedAssets.overlays) !== buildOverlaysDirtySig(prev.overlays))
            ) {
              nextOverlays = normalizeOverlayZOrder(typedAssets.overlays, prev.layers.length);
              applyOverlays = true;
            }
          }
          const prevIcons = prev.customIcons ?? [];
          const nextIcons = mergedIcons.slice(0, MAX_CUSTOM_ICONS);
          const iconsChanged =
            nextIcons.length !== prevIcons.length ||
            nextIcons.some(
              (ic, idx) => ic.key !== prevIcons[idx]?.key || ic.dataUrl !== prevIcons[idx]?.dataUrl
            );
          const skipFontsForMutation = isActiveSnapshot && curMutated.fonts;
          let nextFonts = prev.customFonts ?? [];
          let applyFonts = false;
          if (typedAssets.customFonts && typedAssets.customFonts.length > 0) {
            if (skipFontsForMutation) {
              // Preserve user font uploads while merging unhydrated IDB-only fonts not deleted this session
              const prevFontIds = new Set(nextFonts.map((f) => f.id));
              const missingIdbFonts = typedAssets.customFonts.filter(
                (f) => !prevFontIds.has(f.id) && !deletedFontIdsRef.current.has(f.id)
              );
              if (missingIdbFonts.length > 0) {
                nextFonts = [...nextFonts, ...missingIdbFonts].slice(0, MAX_CUSTOM_FONTS);
                applyFonts = true;
              }
            } else {
              const prevFontIds = new Set(nextFonts.map((f) => f.id));
              const mergedFonts = [...nextFonts];
              for (const hf of typedAssets.customFonts) {
                if (!prevFontIds.has(hf.id)) mergedFonts.push(hf);
              }
              const cappedFonts = mergedFonts.slice(0, MAX_CUSTOM_FONTS);
              if (
                cappedFonts.length !== nextFonts.length ||
                cappedFonts.some(
                  (cf, idx) => cf.id !== nextFonts[idx]?.id || cf.dataUrl !== nextFonts[idx]?.dataUrl
                )
              ) {
                nextFonts = cappedFonts;
                applyFonts = true;
              }
            }
          }
          const seenIds = new Set(prev.customRarities.map((r) => r.id.toLowerCase()));
          const extraRarities = isActiveSnapshot
            ? curLiveSavedRarities.filter((r) => !seenIds.has(r.id.toLowerCase()))
            : [];

          let nextStyle = prev.style;
          let prunedFontRefs = false;
          if (!skipFontsForMutation && !skipDanglingFontPrune) {
            const validFontIds = new Set(nextFonts.map((f) => f.id));
            if (prev.style.customFontId && !validFontIds.has(prev.style.customFontId)) {
              nextStyle = { ...nextStyle, customFontId: undefined };
              prunedFontRefs = true;
            }
            if (prev.style.elementStyles) {
              let elemChanged = false;
              const nextElemStyles: NonNullable<CardState['style']['elementStyles']> = {};
              for (const [targetId, es] of Object.entries(prev.style.elementStyles)) {
                if (!es) continue;
                if (es.fontId && !isBuiltinElementFontId(es.fontId) && !validFontIds.has(es.fontId)) {
                  elemChanged = true;
                  const { fontId: _dropped, ...rest } = es;
                  if (Object.keys(rest).length > 0) {
                    nextElemStyles[targetId as keyof typeof nextElemStyles] = rest;
                  }
                } else {
                  nextElemStyles[targetId as keyof typeof nextElemStyles] = es;
                }
              }
              if (elemChanged) {
                nextStyle = {
                  ...nextStyle,
                  elementStyles: Object.keys(nextElemStyles).length > 0 ? nextElemStyles : undefined,
                };
                prunedFontRefs = true;
              }
            }
          }

          if (
            !applyArt &&
            !applyFrame &&
            !applyOverlays &&
            !iconsChanged &&
            !applyFonts &&
            !prunedFontRefs &&
            extraRarities.length === 0
          ) {
            return prev;
          }

          return {
            ...prev,
            ...(prunedFontRefs ? { style: nextStyle } : {}),
            artwork: applyArt
              ? {
                  ...prev.artwork,
                  mode: typedAssets.artworkMode ?? 'custom',
                  customDataUrl: typedAssets.artworkUrl!,
                  customFileName: typedAssets.artworkFileName ?? prev.artwork.customFileName,
                }
              : prev.artwork,
            customFrame: applyFrame
              ? {
                  ...prev.customFrame,
                  enabled: typedAssets.frameEnabled ?? prev.customFrame.enabled,
                  dataUrl: typedAssets.frameUrl!,
                  fileName: typedAssets.frameFileName ?? prev.customFrame.fileName,
                }
              : prev.customFrame,
            overlays: applyOverlays ? nextOverlays : prev.overlays,
            customIcons: iconsChanged ? nextIcons : prev.customIcons,
            ...(applyFonts ? { customFonts: nextFonts } : {}),
            customRarities:
              extraRarities.length > 0
                ? [...prev.customRarities, ...extraRarities].slice(0, MAX_CUSTOM_RARITIES)
                : prev.customRarities,
          };
        };

        if (hasAssetUpdates) {
          dispatch({
            type: 'HYDRATE_ASSETS',
            updater: applyHydratedAssets,
          });
        }
        // Seed initial persistence signatures only for assets verified to exist in IDB (or empty binary sets)
        const noUserAssetMutations =
          !mutated.art &&
          !mutated.frame &&
          !mutated.overlays &&
          !mutated.icons &&
          !mutated.fonts &&
          !mutated.cardReplaced;
        if (noUserAssetMutations) {
          const seededCard = hasAssetUpdates
            ? applyHydratedAssets(latestCardRef.current)
            : latestCardRef.current;
          if (missingDomains.length > 0 || failedDomains.size > 0) {
            if (hadRestoredDraft) {
              suppressBootExpectedCardRef.current = seededCard;
              lastFlushedCardRef.current = seededCard;
            }
          } else {
            const hasAnyBinary = Boolean(
              seededCard.artwork.customDataUrl ||
                seededCard.customFrame.dataUrl ||
                seededCard.overlays.length > 0 ||
                (seededCard.customIcons?.length ?? 0) > 0 ||
                (seededCard.customFonts?.length ?? 0) > 0
            );
            const artStoredInLsOnly =
              Boolean(seededCard.artwork.customDataUrl) &&
              seededCard.artwork.customDataUrl!.length <= MAX_DRAFT_IMAGE_CHARS;
            const frameStoredInLsOnly =
              Boolean(seededCard.customFrame.dataUrl) &&
              seededCard.customFrame.dataUrl!.length <= 200_000;
            const overlaysStoredInLsOnly =
              seededCard.overlays.length > 0 &&
              idbFlags !== null &&
              !idbFlags.overlaysTruncated &&
              typeof idbFlags.overlayCount === 'number' &&
              seededCard.overlays.length >= idbFlags.overlayCount;
            const fontsStoredInLsOnly =
              (seededCard.customFonts?.length ?? 0) > 0 &&
              idbFlags !== null &&
              !idbFlags.fontsTruncated &&
              typeof idbFlags.fontCount === 'number' &&
              (seededCard.customFonts?.length ?? 0) >= idbFlags.fontCount;
            const allPresentAssetsVerifiedInIdb =
              hadRestoredDraft &&
              idbFlags !== null &&
              !typedAssets.overlaysDivergedFromIdb &&
              !typedAssets.fontsDivergedFromIdb &&
              (!seededCard.artwork.customDataUrl ||
                Boolean(typedAssets.artworkUrl) ||
                artStoredInLsOnly) &&
              (!seededCard.customFrame.dataUrl ||
                Boolean(typedAssets.frameUrl) ||
                frameStoredInLsOnly) &&
              (seededCard.overlays.length === 0 ||
                Boolean(typedAssets.overlays?.length) ||
                overlaysStoredInLsOnly) &&
              ((seededCard.customIcons?.length ?? 0) === 0 || Boolean(typedAssets.customIcons?.length)) &&
              ((seededCard.customFonts?.length ?? 0) === 0 ||
                Boolean(typedAssets.customFonts?.length) ||
                fontsStoredInLsOnly);
            if (!hasAnyBinary || allPresentAssetsVerifiedInIdb) {
              lastImmediateBinarySigRef.current = buildBinaryAssetsSig(seededCard);
              lastPersistedIdbSigRef.current = buildFullIdbAssetsSig(seededCard);
              idbConfirmedForCurrentSigRef.current = true;
              if (hadRestoredDraft) {
                suppressBootExpectedCardRef.current = seededCard;
                lastFlushedCardRef.current = seededCard;
              }
            } else {
              lastImmediateBinarySigRef.current = '';
              lastPersistedIdbSigRef.current = '';
              idbConfirmedForCurrentSigRef.current = false;
            }
            if (hadRestoredDraft && !restoredWithoutLargeArt && idbFlags !== null) {
              const cleanBoot = prepareCardForExportJson(seededCard, {
                stripDisabledFrame: false,
                stripRevertedArt: false,
              });
              const bootOverlaysTruncated =
                Boolean(idbFlags.overlaysTruncated) ||
                latestCardRef.current.overlays.length < cleanBoot.overlays.length;
              const bootFontsTruncated =
                Boolean(idbFlags.fontsTruncated) ||
                (latestCardRef.current.customFonts ?? []).length < (cleanBoot.customFonts ?? []).length;
              lastPersistedFlagsSigRef.current = buildDraftFlagsSnapshot(
                cleanBoot,
                bootOverlaysTruncated,
                false,
                bootFontsTruncated
              ).sig;
            }
          }
        }
      })
      .finally(() => {
        if (active) {
          hydrationSettledRef.current = true;
          setHydrationSettled(true);
        }
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Warn once if large artwork or other IDB-backed assets could not be restored
  useEffect(() => {
    if (!hydrationSettled) return;
    const missing = missingHydratedDomainsRef.current;
    const needsArtNotice = restoredWithoutLargeArt && !latestCardRef.current.artwork.customDataUrl;
    if (needsArtNotice || missing.length > 0) {
      const labelList =
        missing.length > 0
          ? missing.join(', ')
          : 'large artwork (>1.5 MB)';
      showNotice(
        'err',
        `Saved ${labelList} could not be restored in this storage context — re-upload or use SAVE .JSON.`
      );
      missingHydratedDomainsRef.current = [];
    }
    if (restoredWithoutLargeArt) {
      try {
        localStorage.removeItem(DRAFT_STRIPPED_ART_KEY);
        for (const k of LEGACY_DRAFT_STRIPPED_ART_KEYS) {
          localStorage.removeItem(k);
        }
      } catch {
        // Ignore storage restrictions
      }
    }
  }, [hydrationSettled, restoredWithoutLargeArt, latestCardRef, showNotice]);

  // Persist Workspace UI Preferences whenever they change
  useEffect(() => {
    saveWorkspacePrefsSync(currentPrefs);
    try {
      lastSavedPrefsJsonRef.current = JSON.stringify(currentPrefs);
    } catch {
      lastSavedPrefsJsonRef.current = null;
    }
  }, [currentPrefs]);

  // Dual-tier atomic draft persistence (localStorage metadata + IndexedDB full assets)
  const persistDraftNow = useCallback(
    (cardToSave: CardState) => {
      const cleanCard = prepareCardForExportJson(cardToSave, {
        stripDisabledFrame: false,
        stripRevertedArt: false,
      });
      const dataUrl = cleanCard.artwork.customDataUrl;
      const hasCustom = Boolean(dataUrl);
      const isCustomArtMode = cleanCard.artwork.mode === 'custom' && hasCustom;
      const iconsSerializedLen = (cleanCard.customIcons ?? []).reduce(
        (sum, ic) => sum + ic.dataUrl.length,
        0
      );
      let stripIcons = iconsSerializedLen > 120_000;
      const fontsSerializedLen = (cleanCard.customFonts ?? []).reduce(
        (sum, cf) => sum + cf.dataUrl.length,
        0
      );
      let stripFonts = fontsSerializedLen > 120_000;

      let localSavedOk = false;
      let strippedByLimit = Boolean(
        isCustomArtMode && dataUrl && dataUrl.length > MAX_DRAFT_IMAGE_CHARS
      );
      let artStored = false;
      let syncFrame =
        cleanCard.customFrame.dataUrl && cleanCard.customFrame.dataUrl.length > 200_000
          ? { ...cleanCard.customFrame, dataUrl: null }
          : cleanCard.customFrame;
      const MAX_SYNC_OVERLAYS_TOTAL_CHARS = 500_000;
      let syncOverlays: CardState['overlays'] = [];
      let syncOverlayBytes = 0;
      for (const ov of cleanCard.overlays) {
        if (
          ov.dataUrl.length <= 180_000 &&
          syncOverlayBytes + ov.dataUrl.length <= MAX_SYNC_OVERLAYS_TOTAL_CHARS
        ) {
          syncOverlays.push(ov);
          syncOverlayBytes += ov.dataUrl.length;
        }
      }
      let syncIcons = stripIcons ? [] : cleanCard.customIcons;
      let syncFonts = stripFonts ? [] : (cleanCard.customFonts ?? []);

      const curIdbSig = buildFullIdbAssetsSig(cardToSave);
      let draftChanged = true;
      let flagsChanged = false;
      let flagsSnapshotForSync: DraftIdbFlags | null = null;
      if (artQuotaBlockedUrlRef.current !== null && artQuotaBlockedUrlRef.current !== dataUrl) {
        artQuotaBlockedUrlRef.current = null;
      }

      try {
        if (lastPersistedArtRef.current === undefined) {
          lastPersistedArtRef.current = localStorage.getItem(DRAFT_ART_STORAGE_KEY);
        }
        if (lastPersistedDraftRef.current === undefined) {
          lastPersistedDraftRef.current = localStorage.getItem(DRAFT_STORAGE_KEY);
        }

        if (isCustomArtMode && dataUrl && !strippedByLimit) {
          if (artQuotaBlockedUrlRef.current === dataUrl) {
            strippedByLimit = true;
          } else {
            try {
              if (lastPersistedArtRef.current !== dataUrl) {
                localStorage.setItem(DRAFT_ART_STORAGE_KEY, dataUrl);
                lastPersistedArtRef.current = dataUrl;
              }
              artStored = true;
            } catch {
              strippedByLimit = true;
              artQuotaBlockedUrlRef.current = dataUrl;
              try {
                localStorage.removeItem(DRAFT_ART_STORAGE_KEY);
                lastPersistedArtRef.current = null;
              } catch {
                // Ignore cleanup error
              }
            }
          }
        } else if (lastPersistedArtRef.current !== null) {
          localStorage.removeItem(DRAFT_ART_STORAGE_KEY);
          lastPersistedArtRef.current = null;
        }

        const buildDraftPayload = () => ({
          ...(strippedByLimit || !isCustomArtMode
            ? {
                ...cleanCard,
                artwork: {
                  ...cleanCard.artwork,
                  mode: 'procedural' as const,
                  customDataUrl: null,
                  customFileName: null,
                },
              }
            : artStored
              ? {
                  ...cleanCard,
                  artwork: {
                    ...cleanCard.artwork,
                    customDataUrl: DRAFT_ART_REF_TOKEN,
                  },
                }
              : cleanCard),
          customFrame: syncFrame,
          overlays: syncOverlays,
          customIcons: syncIcons,
          customFonts: syncFonts,
        });

        let serializedDraft = JSON.stringify(buildDraftPayload());
        draftChanged = lastPersistedDraftRef.current !== serializedDraft;
        const preserveFailedDomainFlags = (
          snapshot: DraftIdbFlags,
          sig: string,
          stripped: boolean
        ): { flags: DraftIdbFlags; sig: string } => {
          const failedDomains = failedHydrationDomainsRef.current;
          const bootFlags = bootIdbFlagsRef.current;
          if (failedDomains.size === 0 || !bootFlags) {
            return { flags: snapshot, sig };
          }
          const nextFlags: DraftIdbFlags = { ...snapshot };
          if (failedDomains.has('art') && !nextFlags.hasArt && bootFlags.hasArt) {
            nextFlags.hasArt = true;
            nextFlags.artMode = bootFlags.artMode;
            nextFlags.artFileName = bootFlags.artFileName;
          }
          if (failedDomains.has('frame') && !nextFlags.hasFrame && bootFlags.hasFrame) {
            nextFlags.hasFrame = true;
            nextFlags.frameEnabled = bootFlags.frameEnabled;
            nextFlags.frameFileName = bootFlags.frameFileName;
          }
          if (failedDomains.has('overlays') && !nextFlags.hasOverlays && bootFlags.hasOverlays) {
            nextFlags.hasOverlays = true;
            nextFlags.overlaysTruncated = bootFlags.overlaysTruncated;
            nextFlags.overlayCount = bootFlags.overlayCount;
          }
          if (failedDomains.has('icons') && !nextFlags.hasIcons && bootFlags.hasIcons) {
            nextFlags.hasIcons = true;
          }
          if (failedDomains.has('fonts') && !nextFlags.hasFonts && bootFlags.hasFonts) {
            nextFlags.hasFonts = true;
            nextFlags.fontsTruncated = bootFlags.fontsTruncated;
            nextFlags.fontCount = bootFlags.fontCount;
          }
          const nextSig = JSON.stringify([
            nextFlags.hasArt,
            nextFlags.artMode,
            nextFlags.artFileName,
            nextFlags.hasFrame,
            nextFlags.frameEnabled,
            nextFlags.frameFileName,
            nextFlags.hasOverlays,
            nextFlags.overlaysTruncated,
            nextFlags.overlayCount,
            nextFlags.hasIcons,
            nextFlags.hasFonts,
            nextFlags.fontsTruncated,
            nextFlags.fontCount,
            stripped,
          ]);
          return { flags: nextFlags, sig: nextSig };
        };

        let { flags: flagsSnapshot, sig: flagsSig } = buildDraftFlagsSnapshot(
          cleanCard,
          syncOverlays.length < cleanCard.overlays.length,
          strippedByLimit,
          syncFonts.length < (cleanCard.customFonts ?? []).length
        );
        ({ flags: flagsSnapshot, sig: flagsSig } = preserveFailedDomainFlags(
          flagsSnapshot,
          flagsSig,
          strippedByLimit
        ));
        flagsChanged = flagsSig !== lastPersistedFlagsSigRef.current;
        flagsSnapshotForSync = flagsSnapshot;
        if (
          !draftChanged &&
          !flagsChanged &&
          curIdbSig === lastPersistedIdbSigRef.current &&
          idbConfirmedForCurrentSigRef.current
        ) {
          if (lastFlushedCardRef.current !== null && lastFlushedCardRef.current !== cardToSave) {
            saveDraftIdbFlagsSync({ ...flagsSnapshot, savedAt: Date.now() });
          }
          if (lastFlushedCardRef.current !== cardToSave) {
            lastFlushedCardRef.current = cardToSave;
            const now = new Date();
            const hh = String(now.getHours()).padStart(2, '0');
            const mm = String(now.getMinutes()).padStart(2, '0');
            setSavedLabel(`SAVED ${hh}:${mm}`);
          }
          return;
        }
        try {
          if (draftChanged) {
            localStorage.setItem(DRAFT_STORAGE_KEY, serializedDraft);
            lastPersistedDraftRef.current = serializedDraft;
          }
          localSavedOk = true;
        } catch {
          // QuotaExceeded on DRAFT_STORAGE_KEY: strip heavy optional inline blobs & retry once atomically
          if (artStored) {
            artStored = false;
            strippedByLimit = true;
            if (dataUrl) {
              artQuotaBlockedUrlRef.current = dataUrl;
            }
            try {
              localStorage.removeItem(DRAFT_ART_STORAGE_KEY);
              lastPersistedArtRef.current = null;
            } catch {
              // Ignore cleanup error
            }
          }
          syncFrame = { ...cleanCard.customFrame, dataUrl: null };
          syncOverlays = [];
          syncIcons = [];
          stripIcons = true;
          syncFonts = [];
          stripFonts = true;
          lastPersistedIdbSigRef.current = '';
          idbConfirmedForCurrentSigRef.current = false;
          serializedDraft = JSON.stringify(buildDraftPayload());
          ({ flags: flagsSnapshot, sig: flagsSig } = buildDraftFlagsSnapshot(
            cleanCard,
            syncOverlays.length < cleanCard.overlays.length,
            strippedByLimit,
            syncFonts.length < (cleanCard.customFonts ?? []).length
          ));
          ({ flags: flagsSnapshot, sig: flagsSig } = preserveFailedDomainFlags(
            flagsSnapshot,
            flagsSig,
            strippedByLimit
          ));
          flagsChanged = flagsSig !== lastPersistedFlagsSigRef.current;
          flagsSnapshotForSync = flagsSnapshot;
          localStorage.setItem(DRAFT_STORAGE_KEY, serializedDraft);
          lastPersistedDraftRef.current = serializedDraft;
          localSavedOk = true;
        }

        if (localSavedOk) {
          lastFlushedCardRef.current = cardToSave;
          if (!legacyCleanedRef.current) {
            cleanupLegacyDraftStorageKeys();
            legacyCleanedRef.current = true;
          }
          let flagsSavedOk = true;
          if (flagsChanged || draftChanged) {
            flagsSavedOk = saveDraftIdbFlagsSync(flagsSnapshot);
            lastPersistedFlagsSigRef.current = flagsSavedOk ? flagsSig : null;
          }

          try {
            if (strippedByLimit) {
              localStorage.setItem(DRAFT_STRIPPED_ART_KEY, '1');
            } else {
              localStorage.removeItem(DRAFT_STRIPPED_ART_KEY);
            }
          } catch {
            // Ignore stripped-art flag write failure so savedLabel still updates
          }

          if (
            !flagsSavedOk &&
            (strippedByLimit ||
              syncFrame.dataUrl !== cleanCard.customFrame.dataUrl ||
              syncOverlays.length < cleanCard.overlays.length ||
              stripIcons ||
              stripFonts)
          ) {
            setSavedLabel('TEXT ONLY');
            if (!localQuotaWarnedRef.current) {
              localQuotaWarnedRef.current = true;
              showNotice(
                'err',
                'Browser local storage is full — some asset metadata could not persist across reload. Use SAVE .JSON.'
              );
            }
          } else {
            const now = new Date();
            const hh = String(now.getHours()).padStart(2, '0');
            const mm = String(now.getMinutes()).padStart(2, '0');
            setSavedLabel(`SAVED ${hh}:${mm}`);
          }
        }
      } catch {
        setSavedLabel('LOCAL SAVE ERR');
        if (!localQuotaWarnedRef.current) {
          localQuotaWarnedRef.current = true;
          showNotice(
            'err',
            'Browser local storage is full or restricted — use SAVE .JSON to avoid losing edits.'
          );
        }
      }

      const anyStrippedForIdb =
        strippedByLimit ||
        syncFrame.dataUrl !== cleanCard.customFrame.dataUrl ||
        syncOverlays.length < cleanCard.overlays.length ||
        stripIcons ||
        stripFonts;

      if (hydrationSettledRef.current) {
        if (
          curIdbSig === lastPersistedIdbSigRef.current &&
          localSavedOk &&
          (!anyStrippedForIdb || idbConfirmedForCurrentSigRef.current)
        ) {
          return;
        }
        const seq = ++idbPersistSeqRef.current;
        const preserveDomains =
          failedHydrationDomainsRef.current.size > 0
            ? new Set(failedHydrationDomainsRef.current)
            : undefined;
        void persistDraftAssetsToIdb(
          cardToSave,
          preserveDomains ? { preserveDomains } : undefined
        ).then((idbOk) => {
          if (idbOk) {
            if (seq === idbPersistSeqRef.current) {
              lastPersistedIdbSigRef.current = curIdbSig;
              idbConfirmedForCurrentSigRef.current = true;
              if (!draftChanged && !flagsChanged && flagsSnapshotForSync) {
                // Ping DRAFT_IDB_FLAGS_KEY on IDB-only edits so other open tabs invalidate stale IDB caches
                saveDraftIdbFlagsSync({ ...flagsSnapshotForSync, savedAt: Date.now() });
              }
            }
          } else if (seq === idbPersistSeqRef.current && (anyStrippedForIdb || !localSavedOk)) {
            setSavedLabel(localSavedOk ? 'TEXT ONLY' : 'SAVE FAILED');
            if (!idbQuotaWarnedRef.current) {
              idbQuotaWarnedRef.current = true;
              showNotice(
                'err',
                'IndexedDB storage unavailable — large images may not persist across reload. Use SAVE .JSON.'
              );
            }
          }
        });
      }
    },
    [buildDraftFlagsSnapshot, buildFullIdbAssetsSig, showNotice]
  );

  // Debounced autosave + immediate IDB flush ONLY when large binary payloads themselves change
  useEffect(() => {
    const cardChangedSinceLastEffect = card !== lastObservedCardRef.current;
    lastObservedCardRef.current = card;
    if (!hasModified) return;
    if (!hydrationSettled) return;
    if (suppressBootExpectedCardRef.current !== null) {
      const expectedBoot = suppressBootExpectedCardRef.current;
      suppressBootExpectedCardRef.current = null;
      if (areCardStatesEqual(card, expectedBoot)) {
        lastFlushedCardRef.current = card;
        return;
      }
    }
    if (suppressIconsBaselineCardRef.current !== null) {
      const iconsBaseline = suppressIconsBaselineCardRef.current;
      suppressIconsBaselineCardRef.current = null;
      if (areCardStatesEqual(card, iconsBaseline, { ignoreCustomIcons: true })) {
        lastFlushedCardRef.current = card;
        return;
      }
    }
    if (suppressNextDraftAutosaveRef.current) {
      suppressNextDraftAutosaveRef.current = false;
      if (!cardChangedSinceLastEffect) {
        lastFlushedCardRef.current = card;
        return;
      }
    }
    if (remoteDraftInvalidatedRef.current && !cardChangedSinceLastEffect) {
      return;
    }
    remoteDraftInvalidatedRef.current = false;
    const totalOverlayChars = (card.overlays ?? []).reduce((s, ov) => s + ov.dataUrl.length, 0);
    const totalIconChars = (card.customIcons ?? []).reduce((s, ic) => s + ic.dataUrl.length, 0);
    const totalFontChars = (card.customFonts ?? []).reduce((s, cf) => s + cf.dataUrl.length, 0);
    const hasHeavyAsset =
      (card.artwork.mode === 'custom' &&
        (card.artwork.customDataUrl?.length ?? 0) > MAX_DRAFT_IMAGE_CHARS) ||
      (card.customFrame.dataUrl?.length ?? 0) > 200_000 ||
      card.overlays.some((ov) => ov.dataUrl.length > 180_000) ||
      totalOverlayChars > 500_000 ||
      totalIconChars > 120_000 ||
      totalFontChars > 120_000;
    if (!hasHeavyAsset) {
      lastImmediateBinarySigRef.current = '';
      lastCheckedHeavyAssetRefsRef.current = null;
    } else {
      const prevRefs = lastCheckedHeavyAssetRefsRef.current;
      const assetRefsChanged =
        !prevRefs ||
        prevRefs.artwork !== card.artwork ||
        prevRefs.customFrame !== card.customFrame ||
        prevRefs.overlays !== card.overlays ||
        prevRefs.customIcons !== card.customIcons ||
        prevRefs.customFonts !== card.customFonts;
      if (assetRefsChanged) {
        lastCheckedHeavyAssetRefsRef.current = {
          artwork: card.artwork,
          customFrame: card.customFrame,
          overlays: card.overlays,
          customIcons: card.customIcons,
          customFonts: card.customFonts,
        };
        const binarySig = buildBinaryAssetsSig(card);
        if (binarySig !== lastImmediateBinarySigRef.current) {
          lastImmediateBinarySigRef.current = binarySig;
          const fullIdbSig = buildFullIdbAssetsSig(card);
          const seq = ++idbPersistSeqRef.current;
          const preserveDomains =
            failedHydrationDomainsRef.current.size > 0
              ? new Set(failedHydrationDomainsRef.current)
              : undefined;
          void persistDraftAssetsToIdb(
            card,
            preserveDomains ? { preserveDomains } : undefined
          ).then((ok) => {
            if (ok && seq === idbPersistSeqRef.current) {
              lastPersistedIdbSigRef.current = fullIdbSig;
              idbConfirmedForCurrentSigRef.current = true;
              if (
                autosaveTimerRef.current === null &&
                lastFlushedCardRef.current === latestCardRef.current
              ) {
                const now = new Date();
                const hh = String(now.getHours()).padStart(2, '0');
                const mm = String(now.getMinutes()).padStart(2, '0');
                setSavedLabel(`SAVED ${hh}:${mm}`);
              }
            }
          });
        }
      }
    }
    if (autosaveTimerRef.current !== null) {
      clearTimeout(autosaveTimerRef.current);
    }
    const timer = setTimeout(() => {
      autosaveTimerRef.current = null;
      if (!hasModifiedRef.current) return;
      persistDraftNow(card);
    }, 400);
    autosaveTimerRef.current = timer;
    return () => {
      clearTimeout(timer);
      if (autosaveTimerRef.current === timer) {
        autosaveTimerRef.current = null;
      }
    };
  }, [buildBinaryAssetsSig, buildFullIdbAssetsSig, card, hasModified, hydrationSettled, persistDraftNow]);

  // Multi-tab storage invalidation & sync for drafts, slots, presets, and custom icons
  useEffect(() => {
    let active = true;
    let slotsSyncSeq = 0;
    let presetsSyncSeq = 0;
    let iconsSyncSeq = 0;

    const syncIncomingIcons = (items: CustomIconDef[]) => {
      remoteIconsSyncedRef.current = true;
      const incomingSig = buildIconsSyncSig(items);
      const currentSig = buildIconsSyncSig(latestCardRef.current.customIcons ?? []);
      if (incomingSig === currentSig) return;
      if (!assetMutatedRef.current.icons) {
        suppressNextIconsSaveRef.current = true;
      }
      if (
        hasModifiedRef.current &&
        hydrationSettledRef.current &&
        (remoteDraftInvalidatedRef.current ||
          lastFlushedCardRef.current === latestCardRef.current ||
          lastFlushedCardRef.current === null)
      ) {
        if (suppressIconsBaselineCardRef.current === null) {
          suppressIconsBaselineCardRef.current = latestCardRef.current;
        }
      }
      onSyncCustomIcons(items);
    };

    const refreshSlots = () => {
      const seq = ++slotsSyncSeq;
      listWorkspaceSlots()
        .then((slots) => {
          if (active && seq === slotsSyncSeq) setWorkspaceSlots(slots);
        })
        .catch(() => {});
    };

    const refreshPresets = () => {
      const seq = ++presetsSyncSeq;
      loadCustomPresetsWithStatus()
        .then((res) => {
          if (active && seq === presetsSyncSeq) onHydrateCustomPresets(res);
        })
        .catch(() => {});
    };

    const refreshIcons = () => {
      const seq = ++iconsSyncSeq;
      loadCustomIcons()
        .then((res) => {
          if (active && seq === iconsSyncSeq && res.ok) {
            iconsLoadOkRef.current = true;
            syncIncomingIcons(res.items);
          }
        })
        .catch(() => {});
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === null) {
        if (autosaveTimerRef.current !== null) {
          clearTimeout(autosaveTimerRef.current);
          autosaveTimerRef.current = null;
        }
        remoteDraftInvalidatedRef.current = true;
        idbPersistSeqRef.current++;
        lastPersistedArtRef.current = undefined;
        lastPersistedDraftRef.current = undefined;
        lastPersistedFlagsSigRef.current = null;
        lastImmediateBinarySigRef.current = '';
        lastPersistedIdbSigRef.current = '';
        idbConfirmedForCurrentSigRef.current = false;
        artQuotaBlockedUrlRef.current = null;
        lastCheckedHeavyAssetRefsRef.current = null;
        try {
          lastSavedPrefsJsonRef.current = JSON.stringify(latestPrefsRef.current);
        } catch {
          lastSavedPrefsJsonRef.current = null;
        }
        resetIdbAssetCache();
        refreshSlots();
        refreshPresets();
        refreshIcons();
        return;
      }
      if (e.key === DRAFT_STORAGE_KEY || e.key === DRAFT_ART_STORAGE_KEY || e.key === DRAFT_IDB_FLAGS_KEY) {
        if (autosaveTimerRef.current !== null) {
          clearTimeout(autosaveTimerRef.current);
          autosaveTimerRef.current = null;
        }
        remoteDraftInvalidatedRef.current = true;
        idbPersistSeqRef.current++;
        lastPersistedArtRef.current = undefined;
        lastPersistedDraftRef.current = undefined;
        lastPersistedFlagsSigRef.current = null;
        lastImmediateBinarySigRef.current = '';
        lastPersistedIdbSigRef.current = '';
        idbConfirmedForCurrentSigRef.current = false;
        artQuotaBlockedUrlRef.current = null;
        lastCheckedHeavyAssetRefsRef.current = null;
        resetIdbAssetCache();
      } else if (e.key === WORKSPACE_PREFS_STORAGE_KEY) {
        try {
          lastSavedPrefsJsonRef.current = JSON.stringify(latestPrefsRef.current);
        } catch {
          lastSavedPrefsJsonRef.current = null;
        }
      } else if (e.key === WORKSPACE_SLOTS_STORAGE_KEY || e.key === WORKSPACE_SLOTS_SYNC_KEY) {
        refreshSlots();
      } else if (e.key === CUSTOM_PRESETS_STORAGE_KEY || e.key === CUSTOM_PRESETS_SYNC_KEY) {
        refreshPresets();
      } else if (e.key === CUSTOM_ICONS_STORAGE_KEY || e.key === CUSTOM_ICONS_SYNC_KEY) {
        refreshIcons();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      active = false;
      window.removeEventListener('storage', onStorage);
    };
  }, [buildIconsSyncSig, latestCardRef, onHydrateCustomPresets, onSyncCustomIcons, setWorkspaceSlots]);

  // Flush on pagehide & mobile backgrounding (visibilitychange -> hidden)
  useEffect(() => {
    const flush = () => {
      if (
        suppressBootExpectedCardRef.current !== null &&
        areCardStatesEqual(latestCardRef.current, suppressBootExpectedCardRef.current)
      ) {
        suppressBootExpectedCardRef.current = null;
        lastFlushedCardRef.current = latestCardRef.current;
        return;
      }
      if (
        suppressIconsBaselineCardRef.current !== null &&
        areCardStatesEqual(latestCardRef.current, suppressIconsBaselineCardRef.current, {
          ignoreCustomIcons: true,
        })
      ) {
        suppressIconsBaselineCardRef.current = null;
        lastFlushedCardRef.current = latestCardRef.current;
        return;
      }
      if (
        hasModifiedRef.current &&
        !suppressNextDraftAutosaveRef.current &&
        !remoteDraftInvalidatedRef.current &&
        lastFlushedCardRef.current !== latestCardRef.current &&
        hydrationSettledRef.current
      ) {
        if (autosaveTimerRef.current !== null) {
          window.clearTimeout(autosaveTimerRef.current);
          autosaveTimerRef.current = null;
        }
        persistDraftNow(latestCardRef.current);
      }
      let prefsDirty = false;
      try {
        prefsDirty = JSON.stringify(latestPrefsRef.current) !== lastSavedPrefsJsonRef.current;
      } catch {
        prefsDirty = true;
      }
      if (prefsDirty) {
        saveWorkspacePrefsSync(latestPrefsRef.current);
        try {
          lastSavedPrefsJsonRef.current = JSON.stringify(latestPrefsRef.current);
        } catch {
          // Ignore serialize error
        }
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flush();
      }
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [latestCardRef, latestPrefsRef, persistDraftNow]);

  // Persist global customIcons across explicit edits, undo/redo, loads, and resets
  useEffect(() => {
    if (!hydrationSettled) return;
    const currentSyncSig = buildIconsSyncSig(latestCardRef.current.customIcons ?? []);
    if (suppressNextIconsSaveRef.current) {
      suppressNextIconsSaveRef.current = false;
      lastPersistedIconsSigRef.current = currentSyncSig;
      return;
    }
    if (lastPersistedIconsSigRef.current === null) {
      lastPersistedIconsSigRef.current = currentSyncSig;
      if (!assetMutatedRef.current.icons) return;
    }
    if (!assetMutatedRef.current.icons && currentSyncSig === lastPersistedIconsSigRef.current) {
      return;
    }
    if (!iconsLoadOkRef.current) {
      if (!iconsReadWarnedRef.current) {
        iconsReadWarnedRef.current = true;
        showNotice(
          'warn',
          'Custom icon library did not load from storage — icon changes are session-only until storage is available.'
        );
      }
      return;
    }
    assetMutatedRef.current.icons = false;
    lastPersistedIconsSigRef.current = currentSyncSig;
    void saveCustomIcons(latestCardRef.current.customIcons ?? []).then((ok) => {
      if (!ok) {
        showNotice('err', 'Could not save custom icon library to browser storage.');
      }
    });
  }, [buildIconsSyncSig, customIconUrlSig, hydrationSettled, latestCardRef, showNotice]);

  return {
    savedLabel,
    hydrationSettledRef,
    markAssetMutated,
    markIconDeleted,
    unmarkIconDeleted,
    markOverlayDeleted,
    unmarkOverlayDeleted,
    markFontDeleted,
    unmarkFontDeleted,
    resetPersistenceTrackers,
  };
}
