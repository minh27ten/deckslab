import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Upload, X } from 'lucide-react';
import { CenterStage } from './components/CenterStage';
import { FeedbackModal } from './components/FeedbackModal';
import { LeftSidebar } from './components/LeftSidebar';
import { ProRoadmapModal } from './components/ProRoadmapModal';
import { QuickStartCard } from './components/QuickStartCard';
import { RightInspector } from './components/RightInspector';
import { TopBar } from './components/TopBar';
import {
  clearRendererCaches,
} from './core/cardRenderer';
import {
  DISCRETE_STYLE_KEYS,
  estimateCardEmbeddedChars,
  isAllowedImageFile,
  isCompactViewport,
  isInteractiveDeleteBlocker,
  isJsonFile,
  isPresetLikeJson,
  isTextEditingElement,
  initWorkbenchState,
  MAX_EMBEDDED_ASSET_CHARS,
  mergeSavedRaritiesIntoCard,
  MOBILE_PANELS,
  readFileAsDataUrl,
  type MobilePanel,
} from './core/workbenchHelpers';
import { APP_VERSION, IS_FULL_EDITION } from './core/edition';
import { derivePrimaryFoilMode } from './core/foilStyles';
import {
  registerCustomFontFace,
  syncCustomFontFaces,
  unregisterCustomFontFace,
  validateFontFileAndBuildDef,
} from './core/fontUtils';
import { sanitizeCustomIconKey } from './core/iconLibrary';
import {
  appendOverlaysAtTopLayer,
  applyPresetToCard,
  CARD_PRESETS,
  cloneOverlayForPaste,
  createDefaultLayoutOverrides,
  getLayerIdForElement,
  getOverlayStackPosition,
  hasAnyLayoutAdjustment,
  MAX_CUSTOM_ICONS,
  MAX_CUSTOM_RARITIES,
  MAX_CUSTOM_MM,
  MAX_IMAGE_OVERLAYS,
  MAX_JSON_FILE_BYTES,
  MAX_STAGE_ZOOM,
  MAX_UPLOAD_BYTES,
  MIN_CUSTOM_MM,
  MIN_STAGE_ZOOM,
  moveLayerVisual,
  moveOverlayZOrder,
  normalizeOverlayZOrder,
  prepareCardForExportJson,
  resetElementPositionsOnly,
  resetLayersToDefault,
  resetLayoutOverrides,
  resetStyleToPreset,
  resolveRarityVisual,
  sanitizeCustomSize,
  setCostBadgeVisible,
  slugifyFilename,
  syncOverlayBaseLayersToOrder,
  toggleLayerVisibility,
  validateCardJson,
} from './core/presets';
import { cloneCardState, createBlankCard, SAMPLE_CARDS } from './core/sampleCards';
import {
  diagnoseUnsafeSvgDataUrl,
  normalizeSvgDataUrlIfNeeded,
} from './core/svgUtils';
import type {
  ArtworkConfig,
  BleedPresetId,
  CanvasSelection,
  CardContentConfig,
  CardFormatId,
  CardLayoutOverrides,
  CardState,
  CardStyleConfig,
  CustomCardSize,
  CustomFontDef,
  CustomFrameConfig,
  CustomIconDef,
  CustomRarityDef,
  DraggableElementId,
  FoilLayerConfig,
  ImageOverlayLayer,
  InspectorTab,
  LayerId,
  PresetId,
  RenderCardResult,
  TextAlign,
  ViewMode,
  ZoomMode,
} from './core/types';
import { areCardStylesEqual, areLayoutsEqual, workbenchReducer } from './core/workbenchReducer';
import {
  clearAllWorkspaceDraftStorage,
  clearDataUrlSigMemo,
  loadWorkspacePrefsSync,
  mergeCustomIcons,
  type WorkspacePrefs,
  type WorkspaceSlotRecord,
} from './core/workspaceStorage';
import { preloadFontPairing, triggerDownloadBlob, useCardExporters } from './hooks/useCardExporters';
import { useCustomPresets } from './hooks/useCustomPresets';
import { useFullscreen } from './hooks/useFullscreen';
import {
  clearDecodedImageCache,
  decodeImageUrl,
  seedDecodedImageCache,
  useDecodedCardAssets,
} from './hooks/useDecodedCardAssets';
import { useDraftPersistence } from './hooks/useDraftPersistence';
import { useNoticeToast } from './hooks/useNoticeToast';
import { useWorkspaceSlots } from './hooks/useWorkspaceSlots';
import {
  getProEditionBanner,
  ProDeckStudioModal,
  type ProStudioTabId,
} from './pro/index';

export default function App() {
  const initialPrefsRef = useRef<WorkspacePrefs | null>(null);
  if (initialPrefsRef.current === null) {
    initialPrefsRef.current = loadWorkspacePrefsSync();
  }
  const initPrefs = initialPrefsRef.current;

  const [wb, dispatch] = useReducer(
    workbenchReducer,
    {
      initialSlotId: initPrefs.activeSlotId,
      initialSavedRarities: initPrefs.savedCustomRarities,
    },
    initWorkbenchState
  );
  const {
    card,
    activeSampleId,
    past,
    future,
    hasModified,
    restoredWithoutLargeArt,
    restoredPrunedArt,
    lastUndoRedoLabel,
    lastUndoRedoTick,
  } = wb;
  const activeSlotId = wb.activeSlotId ?? null;

  // Persisted Workspace UI controls
  const [showGuides, setShowGuides] = useState(initPrefs.showGuides);
  const [includeBleed, setIncludeBleed] = useState(initPrefs.includeBleed);
  const [showCornerMask, setShowCornerMask] = useState(initPrefs.showCornerMask ?? false);
  const [viewMode, setViewMode] = useState<ViewMode>(initPrefs.viewMode);
  const [zoomMode, setZoomMode] = useState<ZoomMode>(initPrefs.zoomMode);
  const [zoomPercent, setZoomPercent] = useState<number>(initPrefs.zoomPercent);
  const [autoOrbit, setAutoOrbit] = useState(initPrefs.autoOrbit);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>(initPrefs.inspectorTab);
  const [savedCustomRarities, setSavedCustomRarities] = useState<CustomRarityDef[]>(
    initPrefs.savedCustomRarities
  );
  const [onboardingDismissed, setOnboardingDismissed] = useState<boolean>(
    Boolean(initPrefs.onboardingDismissed)
  );
  const [onboardingForced, setOnboardingForced] = useState<boolean>(false);

  // Ephemeral UI state
  const [roadmapOpen, setRoadmapOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [proStudioOpen, setProStudioOpen] = useState(false);
  const [proStudioTab, setProStudioTab] = useState<ProStudioTabId>('batch');
  const [mobilePanel, setMobilePanel] = useState<MobilePanel>('stage');
  const [isMobileTabs, setIsMobileTabs] = useState<boolean>(isCompactViewport);

  useEffect(() => {
    if (onboardingDismissed || roadmapOpen || feedbackOpen || proStudioOpen) return;
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (
        inlineEditingIdRef.current !== null ||
        Boolean((document.activeElement as HTMLElement | null)?.closest?.('[data-testid="canvas-inline-editor"]'))
      ) {
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      setOnboardingDismissed(true);
      setOnboardingForced(false);
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [onboardingDismissed, roadmapOpen, feedbackOpen, proStudioOpen]);
  const [selection, setSelection] = useState<CanvasSelection>(null);
  const [inlineEditingIdState, setInlineEditingIdState] = useState<DraggableElementId | null>(null);
  const [textOverflowed, setTextOverflowed] = useState(false);
  const [truncatedFields, setTruncatedFields] = useState<string[]>([]);
  const [globalFileDrag, setGlobalFileDrag] = useState(false);
  const [fontsReadyTick, setFontsReadyTick] = useState(0);

  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const modalReturnFocusRef = useRef<HTMLElement | null>(null);
  const mobileTabRefs = useRef<Partial<Record<MobilePanel, HTMLButtonElement | null>>>({});
  const latestCardRef = useRef(card);
  const latestPrefsRef = useRef<WorkspacePrefs>(initPrefs);
  const activeSlotIdRef = useRef(activeSlotId);
  const hadRestoredDraftRef = useRef<boolean>(wb.hasModified);
  const inlineEditingIdRef = useRef<DraggableElementId | null>(null);
  const effectiveZoomRef = useRef<number>(initPrefs.zoomPercent);
  const fitViewPctRef = useRef<number>(initPrefs.zoomPercent);
  const roadmapOpenRef = useRef(roadmapOpen);
  roadmapOpenRef.current = roadmapOpen;
  const sessionAddedRarityIdsRef = useRef<Set<string>>(new Set());
  const sessionDeletedRarityIdsRef = useRef<Set<string>>(new Set());
  const prevOverlayIdsRef = useRef<Set<string>>(new Set(card.overlays.map((o) => o.id)));
  const prevIconKeysRef = useRef<Set<string>>(new Set((card.customIcons ?? []).map((ic) => ic.key)));
  const prevFontIdsRef = useRef<Set<string>>(new Set((card.customFonts ?? []).map((cf) => cf.id)));
  const selectionRef = useRef<CanvasSelection>(selection);
  selectionRef.current = selection;
  const copiedOverlayRef = useRef<ImageOverlayLayer | null>(null);
  const overlayPasteStepRef = useRef(0);
  const overlayCopyPasteActionsRef = useRef<{
    copySelectedOverlay: () => boolean;
    pasteCopiedOverlay: () => boolean;
    duplicateSelectedOverlay: () => boolean;
  }>({
    copySelectedOverlay: () => false,
    pasteCopiedOverlay: () => false,
    duplicateSelectedOverlay: () => false,
  });

  const artworkUploadSeqRef = useRef(0);
  const frameUploadSeqRef = useRef(0);
  const overlayUploadSeqRef = useRef(0);
  const iconUploadSeqRef = useRef(0);
  const fontUploadSeqRef = useRef(0);
  const jsonUploadSeqRef = useRef(0);
  const jsonFileReaderRef = useRef<FileReader | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const markAssetMutatedRef = useRef<
    (kind: 'art' | 'frame' | 'overlays' | 'icons' | 'fonts' | 'all' | 'cardReplaced') => void
  >(() => {});
  const applyLoadedSlotRef = useRef<(record: WorkspaceSlotRecord) => void>(() => {});
  const lockedAspectRatioRef = useRef<{ ratio: number; widthMm: number; heightMm: number } | null>(
    wb.card.customSize.lockAspect && wb.card.customSize.widthMm > 0
      ? {
          ratio: wb.card.customSize.heightMm / wb.card.customSize.widthMm,
          widthMm: wb.card.customSize.widthMm,
          heightMm: wb.card.customSize.heightMm,
        }
      : null
  );

  latestCardRef.current = card;
  activeSlotIdRef.current = activeSlotId;

  const currentPrefs: WorkspacePrefs = useMemo(
    () => ({
      showGuides,
      includeBleed,
      showCornerMask,
      viewMode,
      zoomMode,
      zoomPercent,
      autoOrbit,
      inspectorTab,
      activeSlotId,
      savedCustomRarities,
      onboardingDismissed,
    }),
    [
      showGuides,
      includeBleed,
      showCornerMask,
      viewMode,
      zoomMode,
      zoomPercent,
      autoOrbit,
      inspectorTab,
      activeSlotId,
      savedCustomRarities,
      onboardingDismissed,
    ]
  );
  latestPrefsRef.current = currentPrefs;

  const proBanner = IS_FULL_EDITION ? getProEditionBanner() : null;
  const canUndo = past.length > 0;
  const canRedo = future.length > 0;

  const { notice, setToastPaused, showNotice, clearNotice } = useNoticeToast();
  const handleFullscreenFeedback = useCallback(
    (msg: string) => showNotice('warn', msg),
    [showNotice]
  );
  const { isFullscreen, toggleFullscreen } = useFullscreen(handleFullscreenFeedback);

  const commitCardUpdate = useCallback(
    (
      updater: (prev: CardState) => CardState,
      coalesceKey: string | null = null,
      label?: string,
      noTimeout?: boolean
    ) => {
      dispatch({ type: 'UPDATE_CARD', updater, coalesceKey, label, now: Date.now(), noTimeout });
    },
    []
  );

  const forwardApplyLoadedSlot = useCallback((record: WorkspaceSlotRecord) => {
    applyLoadedSlotRef.current(record);
  }, []);

  const forwardMarkAssetMutated = useCallback(
    (kind: 'art' | 'frame' | 'overlays' | 'icons' | 'all' | 'cardReplaced') => {
      markAssetMutatedRef.current(kind);
    },
    []
  );

  const {
    workspaceSlots,
    setWorkspaceSlots,
    isSavingSlot,
    cancelSlotOps,
    handleSaveWorkspaceSlot,
    handleLoadWorkspaceSlot,
    handleDeleteWorkspaceSlot,
    handleRenameWorkspaceSlot,
  } = useWorkspaceSlots({
    latestCardRef,
    latestPrefsRef,
    activeSlotIdRef,
    dispatch,
    onApplyLoadedSlot: forwardApplyLoadedSlot,
    showNotice,
  });

  const {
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
  } = useCustomPresets({
    latestCardRef,
    frameUploadSeqRef,
    commitCardUpdate,
    markAssetMutated: forwardMarkAssetMutated,
    showNotice,
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 64rem)');
    const onChange = () => setIsMobileTabs(!mq.matches);
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const getUploadSignal = useCallback((): AbortSignal | undefined => {
    if (typeof AbortController === 'undefined') return undefined;
    if (!uploadAbortRef.current || uploadAbortRef.current.signal.aborted) {
      uploadAbortRef.current = new AbortController();
    }
    return uploadAbortRef.current.signal;
  }, []);

  const cancelPendingCardOps = useCallback(() => {
    artworkUploadSeqRef.current++;
    frameUploadSeqRef.current++;
    overlayUploadSeqRef.current++;
    iconUploadSeqRef.current++;
    fontUploadSeqRef.current++;
    jsonUploadSeqRef.current++;
    const reader = jsonFileReaderRef.current;
    jsonFileReaderRef.current = null;
    if (reader && reader.readyState === FileReader.LOADING) {
      try {
        reader.abort();
      } catch {
        /* noop */
      }
    }
    cancelSlotOps();
    cancelPresetImportOps();
    if (uploadAbortRef.current) {
      uploadAbortRef.current.abort();
      uploadAbortRef.current = null;
    }
  }, [cancelPresetImportOps, cancelSlotOps]);

  useEffect(() => () => cancelPendingCardOps(), [cancelPendingCardOps]);

  const {
    customImage,
    customImageEntryRef,
    customFrameImage,
    customFrameEntryRef,
    overlayImages,
    failedOverlayIds,
    overlayEntriesRef,
    customIconImages,
    customIconEntriesRef,
    failedIconKeys,
    retryFailedAssets,
    artworkDecodeState,
    frameDecodeState,
    customIconUrlSig,
  } = useDecodedCardAssets(card, showNotice);

  const handleSyncCustomIcons = useCallback((icons: CustomIconDef[]) => {
    dispatch({
      type: 'HYDRATE_ASSETS',
      updater: (prev) => ({
        ...prev,
        customIcons: icons.slice(0, MAX_CUSTOM_ICONS),
      }),
    });
  }, []);

  const {
    savedLabel,
    markAssetMutated,
    markIconDeleted,
    unmarkIconDeleted,
    markOverlayDeleted,
    unmarkOverlayDeleted,
    markFontDeleted,
    unmarkFontDeleted,
    resetPersistenceTrackers,
  } = useDraftPersistence({
    card,
    hasModified,
    restoredWithoutLargeArt,
    hadRestoredDraft: hadRestoredDraftRef.current,
    latestCardRef,
    latestPrefsRef,
    currentPrefs,
    customIconUrlSig,
    dispatch,
    setWorkspaceSlots,
    onHydrateCustomPresets: handleHydrateCustomPresets,
    onSyncCustomIcons: handleSyncCustomIcons,
    showNotice,
  });

  markAssetMutatedRef.current = markAssetMutated;

  const loadReplacedCard = useCallback(
    (
      rawCard: CardState,
      options: {
        slotId: string | null;
        label: string;
        cloneSource?: boolean;
      }
    ) => {
      cancelPendingCardOps();
      clearRendererCaches();
      clearDecodedImageCache();
      clearDataUrlSigMemo();
      copiedOverlayRef.current = null;
      overlayPasteStepRef.current = 0;
      sessionAddedRarityIdsRef.current.clear();
      sessionDeletedRarityIdsRef.current.clear();
      markAssetMutated('all');
      const nextCard = options.cloneSource ? cloneCardState(rawCard) : rawCard;
      const incomingIcons = nextCard.customIcons ?? [];
      for (const ic of incomingIcons) {
        unmarkIconDeleted(ic.key);
      }
      const existingIcons = latestCardRef.current.customIcons ?? [];
      const mergedIcons = mergeCustomIcons(incomingIcons, existingIcons);
      const iconsChanged =
        mergedIcons.length !== existingIcons.length ||
        mergedIcons.some(
          (ic, idx) =>
            ic.key !== existingIcons[idx]?.key || ic.dataUrl !== existingIcons[idx]?.dataUrl
        );
      if (iconsChanged) {
        markAssetMutated('icons');
      }
      const loadedCard: CardState = {
        ...nextCard,
        customRarities: mergeSavedRaritiesIntoCard(
          nextCard,
          latestPrefsRef.current.savedCustomRarities ?? []
        ).customRarities,
        customIcons: mergedIcons,
      };
      dispatch({
        type: 'LOAD_SAMPLE',
        card: loadedCard,
        sampleId: null,
        slotId: options.slotId,
        label: options.label,
      });
      setActiveCustomPresetId(null);
      setSelection(null);
      return loadedCard;
    },
    [cancelPendingCardOps, markAssetMutated, setActiveCustomPresetId, unmarkIconDeleted]
  );

  applyLoadedSlotRef.current = (record: WorkspaceSlotRecord) => {
    loadReplacedCard(record.card, {
      slotId: record.meta.id,
      label: `Session: ${record.meta.name}`,
    });
    setShowGuides(record.prefs.showGuides);
    setShowCornerMask(Boolean(record.prefs.showCornerMask));
    setIncludeBleed(record.prefs.includeBleed);
    setViewMode(record.prefs.viewMode);
    setZoomMode(record.prefs.zoomMode);
    setZoomPercent(record.prefs.zoomPercent);
    setAutoOrbit(record.prefs.autoOrbit);
  };

  const {
    isExporting,
    videoExportProgress,
    handleExportPng,
    handleCopyPng,
    handleExportWebp,
    handleSnapshotFoilPng,
    handleExportFoilWebm,
  } = useCardExporters({
    latestCardRef,
    includeBleed,
    fontsReadyTick,
    customImageEntryRef,
    customFrameEntryRef,
    overlayEntriesRef,
    customIconEntriesRef,
    showNotice,
  });

  useEffect(() => {
    if (lastUndoRedoTick > 0) {
      const nextIconKeys = new Set((latestCardRef.current.customIcons ?? []).map((ic) => ic.key));
      for (const prevKey of prevIconKeysRef.current) {
        if (!nextIconKeys.has(prevKey)) {
          markIconDeleted(prevKey);
        }
      }
      for (const nextKey of nextIconKeys) {
        if (!prevIconKeysRef.current.has(nextKey)) {
          unmarkIconDeleted(nextKey);
        }
      }
      const nextOverlayIds = new Set(latestCardRef.current.overlays.map((o) => o.id));
      for (const prevId of prevOverlayIdsRef.current) {
        if (!nextOverlayIds.has(prevId)) {
          markOverlayDeleted(prevId);
        }
      }
      for (const nextId of nextOverlayIds) {
        if (!prevOverlayIdsRef.current.has(nextId)) {
          unmarkOverlayDeleted(nextId);
        }
      }
      const nextFontIds = new Set((latestCardRef.current.customFonts ?? []).map((cf) => cf.id));
      for (const prevFontId of prevFontIdsRef.current) {
        if (!nextFontIds.has(prevFontId)) {
          markFontDeleted(prevFontId);
        }
      }
      for (const nextFontId of nextFontIds) {
        if (!prevFontIdsRef.current.has(nextFontId)) {
          unmarkFontDeleted(nextFontId);
        }
      }
      if (lastUndoRedoLabel) {
        showNotice('ok', lastUndoRedoLabel, { lowPriority: true });
      } else if (restoredPrunedArt) {
        showNotice('ok', 'Older custom image was trimmed from undo cache to save memory.', {
          lowPriority: true,
        });
      }
      const cardRarities = latestCardRef.current.customRarities;
      const cardByLower = new Map(cardRarities.map((r) => [r.id.toLowerCase(), r]));
      setSavedCustomRarities((prev) => {
        let changed = false;
        const seen = new Set<string>();
        const updated: CustomRarityDef[] = [];
        for (const r of prev) {
          const lower = r.id.toLowerCase();
          seen.add(lower);
          const matched = cardByLower.get(lower);
          if (
            !matched &&
            (sessionAddedRarityIdsRef.current.has(lower) ||
              sessionDeletedRarityIdsRef.current.has(lower))
          ) {
            changed = true;
            continue;
          }
          if (
            matched &&
            (matched.label !== r.label ||
              matched.badge !== r.badge ||
              matched.border !== r.border ||
              matched.text !== r.text ||
              matched.glow !== r.glow)
          ) {
            changed = true;
            updated.push(matched);
          } else {
            updated.push(r);
          }
        }
        const missing = cardRarities.filter((r) => !seen.has(r.id.toLowerCase()));
        if (!changed && missing.length === 0) return prev;
        return [...updated, ...missing].slice(0, MAX_CUSTOM_RARITIES);
      });
    }
  }, [
    lastUndoRedoTick,
    lastUndoRedoLabel,
    markFontDeleted,
    markIconDeleted,
    markOverlayDeleted,
    restoredPrunedArt,
    showNotice,
    unmarkFontDeleted,
    unmarkIconDeleted,
    unmarkOverlayDeleted,
  ]);

  useEffect(() => {
    prevOverlayIdsRef.current = new Set(card.overlays.map((o) => o.id));
  }, [card.overlays]);

  useEffect(() => {
    prevIconKeysRef.current = new Set((card.customIcons ?? []).map((ic) => ic.key));
  }, [card.customIcons]);

  useEffect(() => {
    prevFontIdsRef.current = new Set((card.customFonts ?? []).map((cf) => cf.id));
  }, [card.customFonts]);

  // Keep global savedCustomRarities aligned when load/preset adds custom rarities
  useEffect(() => {
    if (card.customRarities.length === 0) return;
    setSavedCustomRarities((prev) => {
      const existingIds = new Set(prev.map((r) => r.id.toLowerCase()));
      const missing = card.customRarities.filter((r) => !existingIds.has(r.id.toLowerCase()));
      if (missing.length === 0) return prev;
      return [...prev, ...missing].slice(0, MAX_CUSTOM_RARITIES);
    });
  }, [card.customRarities]);

  // Clear global drag overlay safely on dragend, window blur, or stray drop (including while modals are open)
  useEffect(() => {
    const clearDrag = () => setGlobalFileDrag(false);
    const guardModalDrop = (e: globalThis.DragEvent) => {
      if ((roadmapOpen || feedbackOpen || proStudioOpen) && e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    };
    window.addEventListener('dragend', clearDrag);
    window.addEventListener('drop', clearDrag);
    window.addEventListener('dragover', guardModalDrop);
    window.addEventListener('drop', guardModalDrop);
    window.addEventListener('blur', clearDrag);
    return () => {
      window.removeEventListener('dragend', clearDrag);
      window.removeEventListener('drop', clearDrag);
      window.removeEventListener('dragover', guardModalDrop);
      window.removeEventListener('drop', guardModalDrop);
      window.removeEventListener('blur', clearDrag);
    };
  }, [roadmapOpen, feedbackOpen, proStudioOpen]);

  // Trigger deterministic Canvas redraw whenever any self-hosted font finishes loading
  useEffect(() => {
    if (typeof document === 'undefined' || !('fonts' in document)) return;
    let active = true;
    const bump = () => {
      if (active) setFontsReadyTick((n) => n + 1);
    };

    document.fonts.ready?.then(bump).catch(() => {});
    document.fonts.addEventListener?.('loadingdone', bump);
    return () => {
      active = false;
      document.fonts.removeEventListener?.('loadingdone', bump);
    };
  }, []);

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      preloadFontPairing(card.style.fontPairing),
      syncCustomFontFaces(card.customFonts ?? []),
    ])
      .then(() => {
        if (active) setFontsReadyTick((n) => n + 1);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [card.style.fontPairing, card.style.customFontId, card.customFonts]);

  const handleCommitInlineEdit = useCallback(() => {
    dispatch({ type: 'COMMIT_INLINE_EDIT' });
  }, []);

  const handleCancelInlineEdit = useCallback(
    (coalesceKey: string, snapshot: Partial<CardContentConfig>) => {
      dispatch({ type: 'CANCEL_INLINE_EDIT', coalesceKey, snapshot });
    },
    []
  );

  const handleCommitCustomSize = useCallback(() => {
    dispatch({ type: 'COMMIT_INLINE_EDIT' });
  }, []);

  const handleCancelCustomSize = useCallback(
    (snapshot: { format: CardFormatId; customSize: CustomCardSize }) => {
      lockedAspectRatioRef.current =
        snapshot.customSize.lockAspect && snapshot.customSize.widthMm > 0
          ? {
              ratio: snapshot.customSize.heightMm / snapshot.customSize.widthMm,
              widthMm: snapshot.customSize.widthMm,
              heightMm: snapshot.customSize.heightMm,
            }
          : null;
      dispatch({ type: 'CANCEL_CUSTOM_SIZE', snapshot });
    },
    []
  );

  const handleCancelTransform = useCallback(
    (coalesceKey: string, fallbackUpdater?: (card: CardState) => CardState) => {
      dispatch({ type: 'CANCEL_COALESCED_EDIT', coalesceKey, fallbackUpdater });
    },
    []
  );

  const handleInlineEditingChange = useCallback((id: DraggableElementId | null) => {
    inlineEditingIdRef.current = id;
    setInlineEditingIdState(id);
  }, []);

  const handleUndo = useCallback(() => {
    setActiveCustomPresetId(null);
    dispatch({ type: 'UNDO' });
  }, []);

  const handleRedo = useCallback(() => {
    setActiveCustomPresetId(null);
    dispatch({ type: 'REDO' });
  }, []);

  const handleSaveJson = useCallback(() => {
    try {
      const activeCard = latestCardRef.current;
      const cleanCard = prepareCardForExportJson(activeCard);
      const json = JSON.stringify(cleanCard, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      if (blob.size > MAX_JSON_FILE_BYTES) {
        showNotice(
          'err',
          `Export blocked: project JSON (${Math.round(blob.size / (1024 * 1024))} MB) exceeds 128 MB import limit.`
        );
        return;
      }
      const filename = `${slugifyFilename(activeCard.content.title)}.deckslab.json`;
      triggerDownloadBlob(blob, filename);
      showNotice('ok', `Saved ${filename}`);
    } catch {
      showNotice('err', 'Failed to serialize card JSON (embedded assets may exceed browser string limits).');
    }
  }, [showNotice]);

  // Global keyboard shortcuts (Ctrl+Z, Ctrl+Y, Ctrl+S, Ctrl+0/+/- Zoom)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.keyCode === 229 ||
        roadmapOpen ||
        feedbackOpen ||
        proStudioOpen
      ) {
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();

      if (IS_FULL_EDITION && key === 'd' && e.shiftKey) {
        if (
          e.repeat ||
          isTextEditingElement(document.activeElement) ||
          inlineEditingIdRef.current !== null ||
          Boolean((document.activeElement as HTMLElement | null)?.closest?.('[data-testid="canvas-inline-editor"]'))
        ) {
          return;
        }
        e.preventDefault();
        if (typeof document !== 'undefined') {
          modalReturnFocusRef.current = document.activeElement as HTMLElement | null;
        }
        setProStudioTab('batch');
        setProStudioOpen(true);
        return;
      }

      if (key === 's' && !e.shiftKey) {
        if (e.repeat) return;
        e.preventDefault();
        handleSaveJson();
        return;
      }

      if (
        viewMode === '2d' &&
        (!isMobileTabs || mobilePanel === 'stage') &&
        (key === '=' || key === '+' || key === '-' || key === '0')
      ) {
        if (!isTextEditingElement(document.activeElement)) {
          e.preventDefault();
          if (key === '0') {
            setZoomMode('fit');
          } else {
            const delta = key === '-' ? -10 : 10;
            const fitFloor = Math.min(
              MIN_STAGE_ZOOM,
              fitViewPctRef.current || effectiveZoomRef.current || MIN_STAGE_ZOOM
            );
            const basePct = effectiveZoomRef.current;
            const nextPct =
              key === '-' && basePct <= fitFloor
                ? fitFloor
                : Math.max(fitFloor, Math.min(MAX_STAGE_ZOOM, Math.round(basePct + delta)));
            setZoomMode('manual');
            setZoomPercent(nextPct);
          }
          return;
        }
      }

      if (
        isTextEditingElement(document.activeElement) ||
        inlineEditingIdRef.current !== null ||
        Boolean((document.activeElement as HTMLElement | null)?.closest?.('[data-testid="canvas-inline-editor"]'))
      ) {
        return;
      }

      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      } else if (key === 'd' && !e.shiftKey) {
        if (e.repeat) return;
        if (isMobileTabs && mobilePanel !== 'stage') return;
        if (overlayCopyPasteActionsRef.current.duplicateSelectedOverlay()) {
          e.preventDefault();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    roadmapOpen,
    feedbackOpen,
    proStudioOpen,
    viewMode,
    isMobileTabs,
    mobilePanel,
    handleUndo,
    handleRedo,
    handleSaveJson,
  ]);

  useEffect(() => {
    const onCopy = (e: ClipboardEvent) => {
      if (roadmapOpen || feedbackOpen || proStudioOpen) return;
      if (viewMode !== '2d' || (isMobileTabs && mobilePanel !== 'stage')) return;
      if (
        isTextEditingElement(document.activeElement) ||
        inlineEditingIdRef.current !== null ||
        Boolean((document.activeElement as HTMLElement | null)?.closest?.('[data-testid="canvas-inline-editor"]'))
      ) {
        return;
      }
      if (window.getSelection?.()?.toString()) return;
      if (selectionRef.current?.kind !== 'overlay') return;
      const copiedId = selectionRef.current.id;
      if (overlayCopyPasteActionsRef.current.copySelectedOverlay()) {
        e.preventDefault();
        e.clipboardData?.setData('application/x-deckslab-overlay', copiedId);
        e.clipboardData?.setData('text/plain', '');
      }
    };
    window.addEventListener('copy', onCopy);
    return () => window.removeEventListener('copy', onCopy);
  }, [roadmapOpen, feedbackOpen, proStudioOpen, viewMode, isMobileTabs, mobilePanel]);

  // Card state updaters
  const handleFormatChange = useCallback(
    (format: CardFormatId) => {
      if (latestCardRef.current.format !== format) {
        clearRendererCaches();
      }
      commitCardUpdate(
        (prev) => (prev.format === format ? prev : { ...prev, format }),
        null,
        'Card Format'
      );
      if (format === 'custom') {
        setInspectorTab('style');
        if (isCompactViewport()) {
          setMobilePanel('inspector');
        }
      }
    },
    [commitCardUpdate]
  );

  const handleUpdateBleedPreset = useCallback(
    (bleedPreset: BleedPresetId) => {
      if ((latestCardRef.current.bleedPreset ?? 'standard') !== bleedPreset) {
        clearRendererCaches();
      }
      commitCardUpdate(
        (prev) =>
          (prev.bleedPreset ?? 'standard') === bleedPreset ? prev : { ...prev, bleedPreset },
        null,
        'Bleed Spec'
      );
    },
    [commitCardUpdate]
  );

  const handleViewModeChange = useCallback((mode: ViewMode) => {
    setViewMode(mode);
    if (isCompactViewport()) {
      setMobilePanel('stage');
    }
  }, []);

  const handleUpdateCustomSize = useCallback(
    (
      patch: Partial<CustomCardSize>,
      options?: { discrete?: boolean; coalesceKey?: string | null }
    ) => {
      const prevCard = latestCardRef.current;
      const cur = prevCard.customSize;
      let nextWidthMm = patch.widthMm ?? cur.widthMm;
      let nextHeightMm = patch.heightMm ?? cur.heightMm;
      const nextLock = patch.lockAspect ?? cur.lockAspect;
      const swappingBoth =
        patch.widthMm !== undefined && patch.heightMm !== undefined;
      const tracked = lockedAspectRatioRef.current;
      const externallyChanged =
        tracked !== null &&
        (Math.abs(tracked.widthMm - cur.widthMm) > 0.001 ||
          Math.abs(tracked.heightMm - cur.heightMm) > 0.001);

      let ratio =
        tracked && !externallyChanged
          ? tracked.ratio
          : cur.widthMm > 0
            ? cur.heightMm / cur.widthMm
            : 1;

      if (!nextLock) {
        lockedAspectRatioRef.current = null;
      } else if (swappingBoth) {
        ratio = nextWidthMm > 0 ? nextHeightMm / nextWidthMm : 1;
      } else if (patch.lockAspect === true || !tracked || externallyChanged) {
        ratio = cur.widthMm > 0 ? cur.heightMm / cur.widthMm : 1;
      }

      if (nextLock && !swappingBoth && cur.widthMm > 0 && cur.heightMm > 0) {
        if (patch.widthMm !== undefined) {
          const clampedW = Math.min(MAX_CUSTOM_MM, Math.max(MIN_CUSTOM_MM, nextWidthMm));
          const rawH = clampedW * ratio;
          const clampedH = Math.min(MAX_CUSTOM_MM, Math.max(MIN_CUSTOM_MM, rawH));
          nextHeightMm = clampedH;
          nextWidthMm = rawH !== clampedH ? clampedH / ratio : clampedW;
        } else if (patch.heightMm !== undefined) {
          const clampedH = Math.min(MAX_CUSTOM_MM, Math.max(MIN_CUSTOM_MM, nextHeightMm));
          const rawW = clampedH / ratio;
          const clampedW = Math.min(MAX_CUSTOM_MM, Math.max(MIN_CUSTOM_MM, rawW));
          nextWidthMm = clampedW;
          nextHeightMm = rawW !== clampedW ? clampedW * ratio : clampedH;
        }
      }

      const sanitized = sanitizeCustomSize({ widthMm: nextWidthMm, heightMm: nextHeightMm });
      if (nextLock && sanitized.widthMm > 0) {
        lockedAspectRatioRef.current = {
          ratio,
          widthMm: sanitized.widthMm,
          heightMm: sanitized.heightMm,
        };
      }

      const nextCustomSize: CustomCardSize = {
        ...sanitized,
        lockAspect: nextLock,
      };
      if (
        prevCard.format === 'custom' &&
        prevCard.customSize.widthMm === nextCustomSize.widthMm &&
        prevCard.customSize.heightMm === nextCustomSize.heightMm &&
        prevCard.customSize.lockAspect === nextCustomSize.lockAspect
      ) {
        return;
      }

      commitCardUpdate(
        (prev) => ({
          ...prev,
          format: 'custom',
          customSize: nextCustomSize,
        }),
        options?.discrete
          ? null
          : options?.coalesceKey !== undefined
            ? options.coalesceKey
            : 'inline:customSize',
        'Custom Card Size'
      );
    },
    [commitCardUpdate]
  );

  const handleSelectPreset = useCallback(
    (presetId: PresetId) => {
      const wasCustomActive = activeCustomPresetIdRef.current !== null;
      setActiveCustomPresetId(null);
      commitCardUpdate(
        (prev) =>
          wasCustomActive && prev.preset === presetId
            ? resetStyleToPreset(prev)
            : applyPresetToCard(prev, presetId),
        null,
        'Card Preset'
      );
    },
    [commitCardUpdate]
  );

  const handleSelectSample = useCallback(
    (sampleId: string) => {
      const found = SAMPLE_CARDS.find((s) => s.id === sampleId);
      if (!found) return;
      cancelPendingCardOps();
      clearRendererCaches();
      clearDecodedImageCache();
      clearDataUrlSigMemo();
      copiedOverlayRef.current = null;
      overlayPasteStepRef.current = 0;
      sessionAddedRarityIdsRef.current.clear();
      sessionDeletedRarityIdsRef.current.clear();
      markAssetMutated('all');
      const activeCard = latestCardRef.current;
      const sampleCard = cloneCardState(found.card);
      if (activeCard.customRarities.length > 0) {
        sampleCard.customRarities = activeCard.customRarities.map((r) => ({ ...r }));
      }
      if ((activeCard.customIcons ?? []).length > 0) {
        sampleCard.customIcons = activeCard.customIcons.map((ic) => ({ ...ic }));
      }
      dispatch({
        type: 'LOAD_SAMPLE',
        card: sampleCard,
        sampleId: found.id,
        slotId: null,
        label: `Sample: ${found.label}`,
      });
      setActiveCustomPresetId(null);
      setSelection(null);
      showNotice('ok', `Loaded sample: ${found.label} (Ctrl+Z to undo)`);
    },
    [cancelPendingCardOps, markAssetMutated, showNotice]
  );

  const handleNewBlankCard = useCallback(() => {
    cancelPendingCardOps();
    clearRendererCaches();
    clearDecodedImageCache();
    clearDataUrlSigMemo();
    copiedOverlayRef.current = null;
    overlayPasteStepRef.current = 0;
    markAssetMutated('all');
    const activeCard = latestCardRef.current;
    const blank = createBlankCard(activeCard.preset, activeCard.format);
    if (activeCard.format === 'custom') {
      blank.customSize = { ...activeCard.customSize };
    }
    if (activeCard.customRarities.length > 0) {
      blank.customRarities = activeCard.customRarities.map((r) => ({ ...r }));
    }
    if ((activeCard.customIcons ?? []).length > 0) {
      blank.customIcons = activeCard.customIcons.map((ic) => ({ ...ic }));
    }
    dispatch({
      type: 'LOAD_SAMPLE',
      card: blank,
      sampleId: null,
      slotId: null,
      label: 'New Blank Card',
    });
    setActiveCustomPresetId(null);
    setSelection(null);
    showNotice('ok', 'Started blank card (Ctrl+Z to undo)');
  }, [cancelPendingCardOps, markAssetMutated, showNotice]);

  const handleResetWorkspace = useCallback(() => {
    cancelPendingCardOps();
    void clearAllWorkspaceDraftStorage();
    clearRendererCaches();
    clearDecodedImageCache();
    clearDataUrlSigMemo();
    copiedOverlayRef.current = null;
    overlayPasteStepRef.current = 0;
    resetPersistenceTrackers();
    markAssetMutated('cardReplaced');
    sessionAddedRarityIdsRef.current.clear();
    sessionDeletedRarityIdsRef.current.clear();
    setSavedCustomRarities([]);
    setActiveCustomPresetId(null);
    setSelection(null);
    dispatch({ type: 'RESET_WORKSPACE' });
    showNotice('ok', 'Workspace reset to default sample card (Ctrl+Z to undo)');
  }, [cancelPendingCardOps, markAssetMutated, resetPersistenceTrackers, showNotice]);

  const handleResetLayers = useCallback(() => {
    const layersDiffer = (a: CardState['layers'], b: CardState['layers']) =>
      a.length !== b.length ||
      a.some((l, i) => l.id !== b[i].id || l.label !== b[i].label || l.visible !== b[i].visible);
    const cur = latestCardRef.current;
    if (!layersDiffer(resetLayersToDefault(cur).layers, cur.layers)) {
      showNotice('ok', 'Layers are already at defaults', { lowPriority: true });
      return;
    }
    commitCardUpdate(
      (prev) => {
        const next = resetLayersToDefault(prev);
        return layersDiffer(next.layers, prev.layers) ? next : prev;
      },
      null,
      'Reset Layers'
    );
    showNotice('ok', 'Restored default layer order & visibility');
  }, [commitCardUpdate, showNotice]);

  const handleResetStyle = useCallback(() => {
    setActiveCustomPresetId(null);
    const cur = latestCardRef.current;
    const curReset = resetStyleToPreset(cur);
    if (
      areCardStylesEqual(curReset.style, cur.style) &&
      curReset.layout.bodyVerticalAlign === cur.layout.bodyVerticalAlign
    ) {
      showNotice('ok', 'Preset styling is already at defaults', { lowPriority: true });
      return;
    }
    commitCardUpdate(
      (prev) => {
        const next = resetStyleToPreset(prev);
        return areCardStylesEqual(next.style, prev.style) &&
          next.layout.bodyVerticalAlign === prev.layout.bodyVerticalAlign
          ? prev
          : next;
      },
      null,
      'Reset Style'
    );
    showNotice('ok', 'Restored preset default styling');
  }, [commitCardUpdate, showNotice]);

  const handleResetPositionsOnly = useCallback(() => {
    const hasPosDelta = (c: CardState) =>
      hasAnyLayoutAdjustment(c.layout) ||
      (c.overlays ?? []).some((ov) => ov.x !== 0 || ov.y !== 0);
    if (!hasPosDelta(latestCardRef.current)) {
      showNotice('ok', 'Positions & sizes are already at defaults', { lowPriority: true });
      return;
    }
    if ((latestCardRef.current.overlays ?? []).some((ov) => ov.x !== 0 || ov.y !== 0)) {
      markAssetMutated('overlays');
    }
    commitCardUpdate(
      (prev) => (hasPosDelta(prev) ? resetElementPositionsOnly(prev) : prev),
      null,
      'Reset Positions & Sizes'
    );
    showNotice('ok', 'Restored default element positions & sizes');
  }, [commitCardUpdate, markAssetMutated, showNotice]);

  const handleResetLayout = useCallback(() => {
    const defLayout = createDefaultLayoutOverrides();
    const hasLayoutOrAlignDelta = (c: CardState) =>
      hasAnyLayoutAdjustment(c.layout) ||
      c.style.bodyAlign !== CARD_PRESETS[c.preset].defaultStyle.bodyAlign ||
      c.layout.titleAlign !== defLayout.titleAlign ||
      c.layout.subtitleAlign !== defLayout.subtitleAlign ||
      c.layout.footerAlign !== defLayout.footerAlign ||
      c.layout.statLeftAlign !== defLayout.statLeftAlign ||
      c.layout.statRightAlign !== defLayout.statRightAlign ||
      c.layout.bodyVerticalAlign !== defLayout.bodyVerticalAlign ||
      (c.overlays ?? []).some((ov) => ov.x !== 0 || ov.y !== 0);
    if (!hasLayoutOrAlignDelta(latestCardRef.current)) {
      showNotice('ok', 'Layout is already at defaults', { lowPriority: true });
      return;
    }
    if ((latestCardRef.current.overlays ?? []).some((ov) => ov.x !== 0 || ov.y !== 0)) {
      markAssetMutated('overlays');
    }
    commitCardUpdate(
      (prev) => (hasLayoutOrAlignDelta(prev) ? resetLayoutOverrides(prev) : prev),
      null,
      'Reset All Layout'
    );
    showNotice('ok', 'Reset element positions, sizes & text alignments');
  }, [commitCardUpdate, markAssetMutated, showNotice]);

  const handleToggleLayer = useCallback(
    (id: LayerId) => {
      const current = latestCardRef.current;
      const wasVisible =
        id === 'cost'
          ? current.style.showCostBadge
          : current.layers.find((l) => l.id === id)?.visible ?? true;
      commitCardUpdate((prev) => {
        if (id === 'cost') {
          return setCostBadgeVisible(prev, !prev.style.showCostBadge);
        }
        return {
          ...prev,
          layers: toggleLayerVisibility(prev.layers, id),
        };
      }, null, 'Toggle Layer');
      if (wasVisible) {
        setSelection((sel) => {
          if (!sel) return sel;
          if (sel.kind === 'artwork' && id === 'artwork') return null;
          if (sel.kind === 'layer' && sel.id === id) return null;
          if (sel.kind === 'element' && getLayerIdForElement(sel.id, current.preset) === id) {
            return null;
          }
          return sel;
        });
      }
    },
    [commitCardUpdate]
  );

  const handleShowStatsLayer = useCallback(() => {
    commitCardUpdate(
      (prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === 'stats' ? { ...l, visible: true } : l)),
      }),
      null,
      'Show Stats Layer'
    );
  }, [commitCardUpdate]);

  const handleShowLayer = useCallback(
    (layerId: LayerId) => {
      commitCardUpdate(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((l) => (l.id === layerId ? { ...l, visible: true } : l)),
        }),
        null,
        'Show Layer'
      );
    },
    [commitCardUpdate]
  );

  const handleMoveLayer = useCallback(
    (id: LayerId, direction: 'forward' | 'backward') => {
      commitCardUpdate(
        (prev) => {
          const nextLayers = moveLayerVisual(prev.layers, id, direction);
          return {
            ...prev,
            layers: nextLayers,
            overlays: syncOverlayBaseLayersToOrder(prev.overlays, nextLayers),
          };
        },
        null,
        'Reorder Layer'
      );
    },
    [commitCardUpdate]
  );

  const handleUpdateContent = useCallback(
    (
      patch: Partial<CardContentConfig>,
      options?: { forceSnapshot?: boolean; coalesceKey?: string | null }
    ) => {
      const coalesceKey = options?.forceSnapshot
        ? null
        : options?.coalesceKey !== undefined
          ? options.coalesceKey
          : `content:${Object.keys(patch).join(',')}`;
      commitCardUpdate(
        (prev) => {
          const changed = (Object.keys(patch) as (keyof CardContentConfig)[]).some(
            (k) => !Object.is(prev.content[k], patch[k])
          );
          return changed ? { ...prev, content: { ...prev.content, ...patch } } : prev;
        },
        coalesceKey
      );
    },
    [commitCardUpdate]
  );

  const handleUpdateArtwork = useCallback(
    (
      patchOrUpdater: Partial<ArtworkConfig> | ((prev: ArtworkConfig) => Partial<ArtworkConfig>),
      options?: { discrete?: boolean; coalesceKey?: string | null; noTimeout?: boolean }
    ) => {
      const resolvedPatch =
        typeof patchOrUpdater === 'function'
          ? patchOrUpdater(latestCardRef.current.artwork)
          : patchOrUpdater;
      if (
        'customDataUrl' in resolvedPatch ||
        'customFileName' in resolvedPatch ||
        'mode' in resolvedPatch
      ) {
        markAssetMutated('art');
      }
      const keys = Object.keys(resolvedPatch);
      const isDiscrete =
        options?.discrete ??
        (keys.length === 1 &&
          (keys[0] === 'mode' ||
            keys[0] === 'proceduralId' ||
            keys[0] === 'fit' ||
            keys[0] === 'backdrop' ||
            keys[0] === 'flipX' ||
            keys[0] === 'flipY'));
      commitCardUpdate(
        (prev) => {
          const patch =
            typeof patchOrUpdater === 'function' ? patchOrUpdater(prev.artwork) : patchOrUpdater;
          const patchKeys = Object.keys(patch) as (keyof ArtworkConfig)[];
          const changed = patchKeys.some((k) => !Object.is(prev.artwork[k], patch[k]));
          return changed ? { ...prev, artwork: { ...prev.artwork, ...patch } } : prev;
        },
        isDiscrete
          ? null
          : options?.coalesceKey !== undefined
            ? options.coalesceKey
            : `artwork:${keys.join(',')}`,
        undefined,
        options?.noTimeout
      );
    },
    [commitCardUpdate, markAssetMutated]
  );

  const handleUpdateStyle = useCallback(
    (patch: Partial<CardStyleConfig>, coalesceKeyOverride?: string | null) => {
      const keys = Object.keys(patch) as (keyof CardStyleConfig)[];
      const allDiscrete = keys.every((k) => DISCRETE_STYLE_KEYS.has(k));
      const coalesceKey =
        coalesceKeyOverride !== undefined
          ? coalesceKeyOverride
          : allDiscrete
            ? null
            : `style:${keys.join(',')}`;
      commitCardUpdate(
        (prev) => {
          const normalizedPatch =
            'customFontId' in patch
              ? { ...patch, customFontId: patch.customFontId ?? undefined }
              : patch;
          const styleChanged = keys.some(
            (k) => !Object.is(prev.style[k], normalizedPatch[k])
          );
          let next = prev;
          if (typeof normalizedPatch.showCostBadge === 'boolean') {
            next = setCostBadgeVisible(next, normalizedPatch.showCostBadge);
          }
          if (!styleChanged && next === prev) return prev;
          return {
            ...next,
            style: { ...next.style, ...normalizedPatch },
          };
        },
        coalesceKey
      );
    },
    [commitCardUpdate]
  );

  const handleUpdateLayout = useCallback(
    (
      updater: (prev: CardLayoutOverrides) => CardLayoutOverrides,
      coalesceKey: string | null = 'layout:offset',
      label?: string,
      noTimeout?: boolean
    ) => {
      commitCardUpdate(
        (prev) => {
          const nextLayout = updater(prev.layout);
          if (areLayoutsEqual(nextLayout, prev.layout)) {
            return prev;
          }
          return {
            ...prev,
            layout: nextLayout,
          };
        },
        coalesceKey,
        label,
        noTimeout
      );
    },
    [commitCardUpdate]
  );

  const handleUpdateCustomFrame = useCallback(
    (patch: Partial<CustomFrameConfig>, coalesceKey: string | null = null) => {
      if ('dataUrl' in patch || 'fileName' in patch || 'enabled' in patch) {
        markAssetMutated('frame');
      }
      commitCardUpdate(
        (prev) => {
          const changed = (Object.keys(patch) as (keyof CustomFrameConfig)[]).some(
            (k) => !Object.is(prev.customFrame[k], patch[k])
          );
          return changed ? { ...prev, customFrame: { ...prev.customFrame, ...patch } } : prev;
        },
        coalesceKey
      );
    },
    [commitCardUpdate, markAssetMutated]
  );

  const handleFoilLayersChange = useCallback(
    (
      nextOrUpdater: FoilLayerConfig[] | ((prev: FoilLayerConfig[]) => FoilLayerConfig[]),
      discrete = false,
      coalesceKey?: string | null
    ) => {
      commitCardUpdate(
        (prev) => {
          const foilLayers =
            typeof nextOrUpdater === 'function'
              ? nextOrUpdater(prev.style.foilLayers)
              : nextOrUpdater;
          const prevLayers = prev.style.foilLayers;
          if (
            foilLayers === prevLayers ||
            (foilLayers.length === prevLayers.length &&
              foilLayers.every(
                (l, idx) =>
                  l.id === prevLayers[idx].id &&
                  l.type === prevLayers[idx].type &&
                  l.enabled === prevLayers[idx].enabled &&
                  l.colorPrimary === prevLayers[idx].colorPrimary &&
                  l.colorSecondary === prevLayers[idx].colorSecondary &&
                  l.opacity === prevLayers[idx].opacity
              ))
          ) {
            return prev;
          }
          return {
            ...prev,
            style: {
              ...prev.style,
              foilLayers,
              foilMode: derivePrimaryFoilMode(foilLayers),
            },
          };
        },
        discrete ? null : coalesceKey ?? 'style:foilLayers',
        'Foil Stack & Colors'
      );
    },
    [commitCardUpdate]
  );

  const handleAddCustomRarity = useCallback(
    (def: CustomRarityDef) => {
      const defLower = def.id.toLowerCase();
      const existingCardRarities = latestCardRef.current.customRarities;
      const alreadyOnCard = existingCardRarities.some((r) => r.id.toLowerCase() === defLower);
      if (!alreadyOnCard && existingCardRarities.length >= MAX_CUSTOM_RARITIES) {
        showNotice(
          'err',
          `Custom rarity limit (${MAX_CUSTOM_RARITIES}) reached. Delete an unused rarity first.`
        );
        return;
      }
      sessionDeletedRarityIdsRef.current.delete(defLower);
      sessionAddedRarityIdsRef.current.add(defLower);
      setSavedCustomRarities((prev) =>
        [def, ...prev.filter((r) => r.id.toLowerCase() !== defLower)].slice(0, MAX_CUSTOM_RARITIES)
      );
      commitCardUpdate(
        (prev) => ({
          ...prev,
          customRarities: [
            def,
            ...prev.customRarities.filter((r) => r.id.toLowerCase() !== defLower),
          ].slice(0, MAX_CUSTOM_RARITIES),
          content: {
            ...prev.content,
            rarity: def.id,
          },
        }),
        null,
        'Add Custom Rarity'
      );
      showNotice('ok', `Added rarity: ${def.label}`);
    },
    [commitCardUpdate, showNotice]
  );

  const handleUpdateCustomRarity = useCallback(
    (def: CustomRarityDef) => {
      const defLower = def.id.toLowerCase();
      setSavedCustomRarities((prev) =>
        prev.map((r) => (r.id.toLowerCase() === defLower ? def : r))
      );
      commitCardUpdate(
        (prev) => ({
          ...prev,
          customRarities: prev.customRarities.map((r) =>
            r.id.toLowerCase() === defLower ? def : r
          ),
        }),
        null,
        'Update Custom Rarity'
      );
      showNotice('ok', `Updated rarity: ${def.label}`);
    },
    [commitCardUpdate, showNotice]
  );

  const handleDeleteCustomRarity = useCallback(
    (id: string) => {
      const idLower = id.toLowerCase();
      sessionAddedRarityIdsRef.current.delete(idLower);
      sessionDeletedRarityIdsRef.current.add(idLower);
      setSavedCustomRarities((prev) => prev.filter((r) => r.id.toLowerCase() !== idLower));
      commitCardUpdate(
        (prev) => ({
          ...prev,
          customRarities: prev.customRarities.filter((r) => r.id.toLowerCase() !== idLower),
          content: {
            ...prev.content,
            rarity: prev.content.rarity.toLowerCase() === idLower ? 'Common' : prev.content.rarity,
          },
        }),
        null,
        'Delete Custom Rarity'
      );
    },
    [commitCardUpdate]
  );

  const handleAddCustomIcon = useCallback(
    async (
      keyRaw: string,
      file: File
    ): Promise<{ ok: boolean; key?: string; renamedFrom?: string; error?: string }> => {
      if (file.size === 0 || !isAllowedImageFile(file)) {
        const msg = 'Use a valid PNG, SVG, WEBP, or JPG icon image.';
        showNotice('err', msg);
        return { ok: false, error: msg };
      }
      if (file.size > 2 * 1024 * 1024) {
        const msg = 'Custom icon image must be 2 MB or smaller.';
        showNotice('err', msg);
        return { ok: false, error: msg };
      }
      if ((latestCardRef.current.customIcons ?? []).length >= MAX_CUSTOM_ICONS) {
        const msg = `Custom icon limit (${MAX_CUSTOM_ICONS}) reached. Delete an unused icon first.`;
        showNotice('err', msg);
        return { ok: false, error: msg };
      }
      const seq = ++iconUploadSeqRef.current;
      const uploadSignal = getUploadSignal();
      try {
        const rawUrl = await readFileAsDataUrl(file);
        if (seq !== iconUploadSeqRef.current) return { ok: false };
        const svgDiag = diagnoseUnsafeSvgDataUrl(rawUrl);
        if (svgDiag) {
          showNotice('err', svgDiag);
          return { ok: false, error: svgDiag };
        }
        const normalizedUrl = normalizeSvgDataUrlIfNeeded(rawUrl, 128);
        if (
          estimateCardEmbeddedChars(latestCardRef.current) + normalizedUrl.length >
          MAX_EMBEDDED_ASSET_CHARS
        ) {
          const msg =
            'Adding this icon would exceed the 96 MB card asset budget. Remove unused media first.';
          showNotice('err', msg);
          return { ok: false, error: msg };
        }
        try {
          const decodedImg = await decodeImageUrl(normalizedUrl, uploadSignal);
          seedDecodedImageCache(normalizedUrl, decodedImg);
        } catch {
          const msg = `Could not decode icon image "${file.name}".`;
          if (seq === iconUploadSeqRef.current) {
            showNotice('err', msg);
          }
          return { ok: false, error: msg };
        }
        if (seq !== iconUploadSeqRef.current) return { ok: false };
        const currentIcons = latestCardRef.current.customIcons ?? [];
        if (currentIcons.length >= MAX_CUSTOM_ICONS) {
          const msg = `Custom icon limit (${MAX_CUSTOM_ICONS}) reached.`;
          showNotice('err', msg);
          return { ok: false, error: msg };
        }
        const existingKeys = new Set(currentIcons.map((ic) => ic.key));
        const requestedInput = (keyRaw || file.name.replace(/\.[^.]+$/, '')).trim();
        const normalizedRequest = requestedInput
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '');
        const key = sanitizeCustomIconKey(requestedInput, existingKeys);
        const renamedFrom =
          normalizedRequest && normalizedRequest !== key ? normalizedRequest : undefined;
        const def: CustomIconDef = {
          key,
          label: key,
          dataUrl: normalizedUrl,
        };
        markAssetMutated('icons');
        unmarkIconDeleted(key);
        commitCardUpdate(
          (prev) => {
            const prevList = prev.customIcons ?? [];
            if (prevList.length >= MAX_CUSTOM_ICONS) return prev;
            const prevKeys = new Set(prevList.map((ic) => ic.key));
            const safeKey = prevKeys.has(key) ? sanitizeCustomIconKey(key, prevKeys) : key;
            return {
              ...prev,
              customIcons: [...prevList, { ...def, key: safeKey, label: safeKey }].slice(
                0,
                MAX_CUSTOM_ICONS
              ),
            };
          },
          null,
          `Add Icon {${key}}`
        );
        showNotice(
          renamedFrom ? 'warn' : 'ok',
          renamedFrom
            ? `Added custom icon {${key}} (renamed from "${renamedFrom}" to avoid key conflict/length limit)`
            : `Added custom icon {${key}}`
        );
        return { ok: true, key, renamedFrom };
      } catch {
        if (seq === iconUploadSeqRef.current) {
          showNotice('err', 'Failed to load custom icon image.');
        }
        return { ok: false, error: 'Failed to load custom icon image.' };
      }
    },
    [commitCardUpdate, getUploadSignal, markAssetMutated, showNotice, unmarkIconDeleted]
  );

  const handleDeleteCustomIcon = useCallback(
    (key: string) => {
      markIconDeleted(key);
      commitCardUpdate(
        (prev) => ({
          ...prev,
          customIcons: (prev.customIcons ?? []).filter((ic) => ic.key !== key),
        }),
        null,
        'Delete Custom Icon'
      );
    },
    [commitCardUpdate, markIconDeleted]
  );

  const handleUpdateOverlay = useCallback(
    (
      id: string,
      patchOrUpdater:
        | Partial<ImageOverlayLayer>
        | ((prev: ImageOverlayLayer) => Partial<ImageOverlayLayer>),
      options?: { discrete?: boolean; coalesceKey?: string | null; noTimeout?: boolean }
    ) => {
      markAssetMutated('overlays');
      const existingTarget = latestCardRef.current.overlays.find((o) => o.id === id);
      const resolvedPatch =
        typeof patchOrUpdater === 'function'
          ? existingTarget
            ? patchOrUpdater(existingTarget)
            : {}
          : patchOrUpdater;
      const keys = Object.keys(resolvedPatch);
      const isDiscrete =
        options?.discrete ??
        (keys.length === 1 &&
          (keys[0] === 'visible' ||
            keys[0] === 'clipToArtBox' ||
            keys[0] === 'blendMode' ||
            keys[0] === 'flipX' ||
            keys[0] === 'flipY'));
      const inferredKey =
        keys.length === 1 && keys[0] === 'scale'
          ? `overlay:scale:${id}`
          : keys.length === 1 && keys[0] === 'rotation'
            ? `overlay:rotate:${id}`
            : keys.length === 1 && keys[0] === 'opacity'
              ? `overlay:opacity:${id}`
              : keys.every((k) => k === 'x' || k === 'y')
                ? `overlay:move:${id}`
                : `overlay:transform:${id}`;
      commitCardUpdate(
        (prev) => {
          const target = prev.overlays.find((o) => o.id === id);
          if (!target) return prev;
          const patch =
            typeof patchOrUpdater === 'function' ? patchOrUpdater(target) : patchOrUpdater;
          const patchKeys = Object.keys(patch) as (keyof ImageOverlayLayer)[];
          const changed = patchKeys.some((k) => !Object.is(target[k], patch[k]));
          return changed
            ? {
                ...prev,
                overlays: prev.overlays.map((o) => (o.id === id ? { ...o, ...patch } : o)),
              }
            : prev;
        },
        isDiscrete
          ? null
          : options?.coalesceKey !== undefined
            ? options.coalesceKey
            : inferredKey,
        undefined,
        options?.noTimeout
      );
      if (
        resolvedPatch.visible === false &&
        selectionRef.current?.kind === 'overlay' &&
        selectionRef.current.id === id
      ) {
        setSelection(null);
      }
    },
    [commitCardUpdate, markAssetMutated]
  );

  const insertClonedOverlay = useCallback(
    (source: ImageOverlayLayer, staggerStep: number, label: string): ImageOverlayLayer | null => {
      const current = latestCardRef.current;
      if (current.overlays.length >= MAX_IMAGE_OVERLAYS) {
        showNotice(
          'err',
          `Composite overlay limit (${MAX_IMAGE_OVERLAYS}) reached. Remove a layer first.`
        );
        return null;
      }
      const projected = estimateCardEmbeddedChars(current) + source.dataUrl.length;
      if (projected > MAX_EMBEDDED_ASSET_CHARS) {
        showNotice('err', 'Total embedded card assets would exceed 96 MB safety limit.');
        return null;
      }
      const cloned = cloneOverlayForPaste(source, current.overlays, current.layers, {
        offsetStep: staggerStep * 8,
      });
      markAssetMutated('overlays');
      commitCardUpdate(
        (prev) => {
          if (prev.overlays.length >= MAX_IMAGE_OVERLAYS) return prev;
          return {
            ...prev,
            overlays: normalizeOverlayZOrder([...prev.overlays, cloned], prev.layers.length),
          };
        },
        null,
        label
      );
      setSelection({ kind: 'overlay', id: cloned.id });
      return cloned;
    },
    [commitCardUpdate, markAssetMutated, showNotice]
  );

  const handleDuplicateOverlay = useCallback(
    (id: string) => {
      const target = latestCardRef.current.overlays.find((o) => o.id === id);
      if (!target) return;
      const cloned = insertClonedOverlay(target, 1, 'Duplicate Overlay');
      if (cloned) {
        showNotice('ok', `Duplicated overlay "${target.name}"`);
      }
    },
    [insertClonedOverlay, showNotice]
  );

  overlayCopyPasteActionsRef.current = {
    copySelectedOverlay: () => {
      if (viewMode !== '2d') return false;
      const sel = selectionRef.current;
      if (sel?.kind !== 'overlay') return false;
      const ov = latestCardRef.current.overlays.find((o) => o.id === sel.id);
      if (!ov) return false;
      copiedOverlayRef.current =
        typeof structuredClone === 'function' ? structuredClone(ov) : { ...ov };
      overlayPasteStepRef.current = 0;
      showNotice('ok', `Copied overlay "${ov.name}" (Ctrl+V to paste)`);
      return true;
    },
    pasteCopiedOverlay: () => {
      if (viewMode !== '2d') return false;
      const source = copiedOverlayRef.current;
      if (!source) return false;
      const nextStep = overlayPasteStepRef.current + 1;
      const cloned = insertClonedOverlay(source, nextStep, 'Paste Overlay');
      if (!cloned) return false;
      overlayPasteStepRef.current = nextStep;
      showNotice('ok', `Pasted overlay "${cloned.name}"`);
      return true;
    },
    duplicateSelectedOverlay: () => {
      if (viewMode !== '2d') return false;
      const sel = selectionRef.current;
      if (sel?.kind !== 'overlay') return false;
      const ov = latestCardRef.current.overlays.find((o) => o.id === sel.id);
      if (!ov || !ov.visible) return false;
      handleDuplicateOverlay(sel.id);
      return true;
    },
  };

  const handleUploadCustomFont = useCallback(
    async (
      file: File
    ): Promise<{ ok: boolean; font?: CustomFontDef; error?: string }> => {
      const seq = ++fontUploadSeqRef.current;
      const validated = await validateFontFileAndBuildDef(
        file,
        latestCardRef.current.customFonts ?? []
      );
      if (seq !== fontUploadSeqRef.current) {
        return { ok: false, error: 'Font upload cancelled.' };
      }
      if (!validated.ok) {
        showNotice('err', validated.error);
        return { ok: false, error: validated.error };
      }
      if (
        estimateCardEmbeddedChars(latestCardRef.current) + validated.font.dataUrl.length >
        MAX_EMBEDDED_ASSET_CHARS
      ) {
        const msg = 'Total embedded card assets would exceed 96 MB safety limit.';
        showNotice('err', msg);
        return { ok: false, error: msg };
      }
      const registered = await registerCustomFontFace(validated.font, validated.buffer);
      if (seq !== fontUploadSeqRef.current) {
        unregisterCustomFontFace(validated.font.id);
        return { ok: false, error: 'Font upload cancelled.' };
      }
      if (!registered.ok) {
        unregisterCustomFontFace(validated.font.id);
        const msg =
          registered.error || 'Font file is corrupted or could not be parsed by the browser font engine.';
        showNotice('err', msg);
        return { ok: false, error: msg };
      }
      markAssetMutated('fonts');
      unmarkFontDeleted(validated.font.id);
      commitCardUpdate(
        (prev) => {
          const existing = prev.customFonts ?? [];
          if (existing.some((f) => f.id === validated.font.id)) return prev;
          return {
            ...prev,
            customFonts: [...existing, validated.font],
            style: { ...prev.style, customFontId: validated.font.id },
          };
        },
        null,
        `Upload Font: ${validated.font.name}`
      );
      setFontsReadyTick((n) => n + 1);
      showNotice('ok', `Loaded custom font "${validated.font.name}"`);
      return { ok: true, font: validated.font };
    },
    [commitCardUpdate, markAssetMutated, showNotice, unmarkFontDeleted]
  );

  const handleSelectCustomFont = useCallback(
    (fontId: string | null) => {
      commitCardUpdate(
        (prev) => {
          const nextId = fontId ?? undefined;
          if ((prev.style.customFontId ?? undefined) === nextId) return prev;
          return {
            ...prev,
            style: { ...prev.style, customFontId: nextId },
          };
        },
        null,
        fontId ? 'Select Custom Font' : 'Use Default Font Pairing'
      );
      setFontsReadyTick((n) => n + 1);
    },
    [commitCardUpdate]
  );

  const handleDeleteCustomFont = useCallback(
    (fontId: string) => {
      unregisterCustomFontFace(fontId);
      markAssetMutated('fonts');
      markFontDeleted(fontId);
      commitCardUpdate(
        (prev) => {
          let nextElements = prev.style.elementStyles;
          if (nextElements) {
            const cleaned: typeof nextElements = {};
            let changed = false;
            for (const [k, ov] of Object.entries(nextElements)) {
              if (!ov) continue;
              if (ov.fontId === fontId) {
                changed = true;
                const { fontId: _removed, ...rest } = ov;
                void _removed;
                if (Object.keys(rest).length > 0) {
                  cleaned[k as keyof typeof nextElements] = rest;
                }
              } else {
                cleaned[k as keyof typeof nextElements] = ov;
              }
            }
            nextElements = changed ? (Object.keys(cleaned).length > 0 ? cleaned : undefined) : nextElements;
          }
          return {
            ...prev,
            customFonts: (prev.customFonts ?? []).filter((f) => f.id !== fontId),
            style: {
              ...prev.style,
              customFontId: prev.style.customFontId === fontId ? undefined : prev.style.customFontId,
              elementStyles: nextElements,
            },
          };
        },
        null,
        'Delete Custom Font'
      );
      setFontsReadyTick((n) => n + 1);
      showNotice('ok', 'Removed custom font');
    },
    [commitCardUpdate, markAssetMutated, markFontDeleted, showNotice]
  );

  const handleMoveOverlay = useCallback(
    (id: string, direction: 'forward' | 'backward') => {
      markAssetMutated('overlays');
      commitCardUpdate(
        (prev) => ({
          ...prev,
          overlays: moveOverlayZOrder(prev.overlays, prev.layers, id, direction),
        }),
        null,
        'Reorder Composite Image'
      );
    },
    [commitCardUpdate, markAssetMutated]
  );

  const handleDeleteOverlay = useCallback(
    (id: string) => {
      markOverlayDeleted(id);
      markAssetMutated('overlays');
      commitCardUpdate(
        (prev) => ({
          ...prev,
          overlays: normalizeOverlayZOrder(
            prev.overlays.filter((o) => o.id !== id),
            prev.layers.length
          ),
        }),
        null,
        'Delete Composite Image'
      );
      setSelection((prev) => (prev?.kind === 'overlay' && prev.id === id ? null : prev));
    },
    [commitCardUpdate, markAssetMutated, markOverlayDeleted]
  );

  // Ghost-selection cleanup & Delete/Backspace overlay deletion shortcut
  useEffect(() => {
    if (!selection) return;
    if (selection.kind === 'artwork') {
      const artVisible = card.layers.find((l) => l.id === 'artwork')?.visible ?? true;
      if (!artVisible) {
        setSelection(null);
      }
      return;
    }
    if (selection.kind === 'layer') {
      const layerVis = card.layers.find((l) => l.id === selection.id)?.visible ?? true;
      if (!layerVis) {
        setSelection(null);
      }
      return;
    }
    if (selection.kind === 'overlay') {
      const ov = card.overlays.find((o) => o.id === selection.id);
      if (!ov) {
        setSelection(null);
      }
      return;
    }
    const id = selection.id;
    const layerId = getLayerIdForElement(id, card.preset);
    const layerVisible = card.layers.find((l) => l.id === layerId)?.visible ?? true;
    if (!layerVisible) {
      setSelection(null);
      return;
    }
    if (inlineEditingIdRef.current === id) {
      return;
    }
    if (id === 'cost' && (!card.style.showCostBadge || !card.content.cost.trim())) {
      setSelection(null);
    } else if (id === 'subtitle' && !card.content.subtitle.trim()) {
      setSelection(null);
    } else if (
      id === 'rarity' &&
      (!card.style.showRarityBadge || !resolveRarityVisual(card.content.rarity, card.customRarities))
    ) {
      setSelection(null);
    } else if (
      id === 'statLeft' &&
      (!card.style.showStatsFooter ||
        (!card.content.statLeftLabel.trim() && !card.content.statLeftValue.trim()))
    ) {
      setSelection(null);
    } else if (
      id === 'statRight' &&
      (!card.style.showStatsFooter ||
        (!card.content.statRightLabel.trim() && !card.content.statRightValue.trim()))
    ) {
      setSelection(null);
    } else if (id === 'footer' && !card.content.footerText.trim()) {
      setSelection(null);
    }
  }, [selection, card, inlineEditingIdState]);

  useEffect(() => {
    const onDeleteKey = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.keyCode === 229 ||
        roadmapOpen ||
        feedbackOpen ||
        proStudioOpen ||
        viewMode !== '2d' ||
        (isMobileTabs && mobilePanel !== 'stage')
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      if (isInteractiveDeleteBlocker(document.activeElement)) return;
      if (selection?.kind === 'overlay') {
        const ov = latestCardRef.current.overlays.find((o) => o.id === selection.id);
        if (ov?.visible) {
          e.preventDefault();
          handleDeleteOverlay(selection.id);
          showNotice('ok', 'Deleted overlay (Ctrl+Z to undo)');
        }
      }
    };
    window.addEventListener('keydown', onDeleteKey);
    return () => window.removeEventListener('keydown', onDeleteKey);
  }, [selection, roadmapOpen, feedbackOpen, proStudioOpen, viewMode, isMobileTabs, mobilePanel, handleDeleteOverlay, showNotice]);

  const handleUploadArtworkFile = useCallback(
    (file: File, options?: { lowPrioritySuccess?: boolean; skippedUnsupportedCount?: number }) => {
      if (file.size === 0) {
        showNotice('err', 'Image file is empty (0 bytes).');
        return;
      }
      if (!isAllowedImageFile(file)) {
        showNotice('err', 'Unsupported file type. Use PNG, JPG, WEBP, SVG, AVIF, GIF, or BMP.');
        return;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        showNotice('err', 'Image exceeds 12 MB limit. Please use a smaller file.');
        return;
      }

      const seq = ++artworkUploadSeqRef.current;
      const uploadSignal = getUploadSignal();
      readFileAsDataUrl(file)
        .then(async (rawUrl) => {
          if (seq !== artworkUploadSeqRef.current) return;
          const svgDiag = diagnoseUnsafeSvgDataUrl(rawUrl);
          if (svgDiag) {
            showNotice('err', svgDiag);
            return;
          }
          const normalizedUrl = normalizeSvgDataUrlIfNeeded(rawUrl);
          if (
            estimateCardEmbeddedChars(latestCardRef.current, { art: true }) + normalizedUrl.length >
            MAX_EMBEDDED_ASSET_CHARS
          ) {
            showNotice('err', 'Total embedded card assets would exceed 96 MB safety limit.');
            return;
          }
          try {
            const img = await decodeImageUrl(normalizedUrl, uploadSignal);
            seedDecodedImageCache(normalizedUrl, img);
          } catch {
            if (seq === artworkUploadSeqRef.current) {
              showNotice('err', `Could not decode artwork image "${file.name || 'file'}".`);
            }
            return;
          }
          if (seq !== artworkUploadSeqRef.current) return;
          markAssetMutated('art');
          commitCardUpdate(
            (prev) => ({
              ...prev,
              artwork: {
                ...prev.artwork,
                mode: 'custom',
                customDataUrl: normalizedUrl,
                customFileName: file.name || 'pasted-image.png',
                zoom: 100,
                scaleX: undefined,
                scaleY: undefined,
                opacity: 100,
                panX: 0,
                panY: 0,
                flipX: false,
                flipY: false,
                rotation: 0,
              },
            }),
            null,
            'Upload Artwork'
          );
          const skippedUnsupportedCount = options?.skippedUnsupportedCount ?? 0;
          if (skippedUnsupportedCount > 0) {
            showNotice(
              'warn',
              `Loaded artwork: ${file.name || 'pasted image'} (${skippedUnsupportedCount} unsupported file(s) skipped)`
            );
          } else {
            showNotice(
              'ok',
              `Loaded artwork: ${file.name || 'pasted image'}`,
              options?.lowPrioritySuccess ? { lowPriority: true } : undefined
            );
          }
        })
        .catch(() => {
          if (seq === artworkUploadSeqRef.current) {
            showNotice('err', 'Failed to read image file.');
          }
        });
    },
    [commitCardUpdate, getUploadSignal, markAssetMutated, showNotice]
  );

  const handleUploadOverlayFiles = useCallback(
    (files: File[], options?: { lowPrioritySuccess?: boolean; skippedUnsupportedCount?: number }) => {
      const currentCount = latestCardRef.current.overlays.length;
      const room = Math.max(0, MAX_IMAGE_OVERLAYS - currentCount);
      if (room === 0) {
        showNotice(
          'err',
          `Composite overlay limit (${MAX_IMAGE_OVERLAYS}) reached. Remove a layer first.`
        );
        return;
      }
      const validFiles = files.filter(
        (f) => f.size > 0 && f.size <= MAX_UPLOAD_BYTES && isAllowedImageFile(f)
      );
      const skippedInvalidCount =
        (files.length - validFiles.length) + (options?.skippedUnsupportedCount ?? 0);
      if (validFiles.length === 0) {
        showNotice('err', 'No valid image files under 12 MB selected.');
        return;
      }

      const seq = ++overlayUploadSeqRef.current;
      const uploadSignal = getUploadSignal();
      (async () => {
        const loaded: Omit<ImageOverlayLayer, 'baseLayer' | 'localZIndex'>[] = [];
        let firstSvgDiag: string | null = null;
        let blockedSvgCount = 0;
        let failedCount = 0;
        let cursor = 0;
        while (loaded.length < room && cursor < validFiles.length) {
          if (seq !== overlayUploadSeqRef.current) return;
          const batchSize = Math.min(room - loaded.length, validFiles.length - cursor);
          const chunk = validFiles.slice(cursor, cursor + batchSize);
          cursor += batchSize;
          const settled = await Promise.allSettled(
            chunk.map(async (file, offset) => {
              const rawUrl = await readFileAsDataUrl(file);
              const svgDiag = diagnoseUnsafeSvgDataUrl(rawUrl);
              if (svgDiag) {
                return { blockedSvg: svgDiag };
              }
              const normalizedUrl = normalizeSvgDataUrlIfNeeded(rawUrl);
              const img = await decodeImageUrl(normalizedUrl, uploadSignal);
              seedDecodedImageCache(normalizedUrl, img);
              const layer: Omit<ImageOverlayLayer, 'baseLayer' | 'localZIndex'> = {
                id: `ov-${Date.now().toString(36)}-${cursor + offset}-${Math.random().toString(36).slice(2, 5)}`,
                name: file.name || `Overlay ${loaded.length + offset + 1}`,
                dataUrl: normalizedUrl,
                visible: true,
                clipToArtBox: false,
                x: 0,
                y: 0,
                scale: 100,
                rotation: 0,
                opacity: 100,
                flipX: false,
                flipY: false,
                blendMode: 'source-over',
              };
              return { blockedSvg: null as string | null, layer };
            })
          );
          if (seq !== overlayUploadSeqRef.current) return;
          for (const item of settled) {
            if (item.status === 'fulfilled') {
              if (item.value.blockedSvg) {
                blockedSvgCount++;
                if (!firstSvgDiag) firstSvgDiag = item.value.blockedSvg;
              } else if (item.value.layer) {
                loaded.push(item.value.layer);
              }
            } else {
              failedCount++;
            }
          }
        }
        if (seq !== overlayUploadSeqRef.current) return;
        const skippedByCapBeforeRead = validFiles.length - cursor;
        if (loaded.length === 0) {
          showNotice(
            'err',
            firstSvgDiag || 'Failed to decode selected composite image files.'
          );
          return;
        }
        const liveRoom = Math.max(0, MAX_IMAGE_OVERLAYS - latestCardRef.current.overlays.length);
        if (liveRoom === 0) {
          showNotice(
            'err',
            `Composite overlay limit (${MAX_IMAGE_OVERLAYS}) reached. Remove a layer first.`
          );
          return;
        }
        const accepted: Omit<ImageOverlayLayer, 'baseLayer' | 'localZIndex'>[] = [];
        let projectedChars = estimateCardEmbeddedChars(latestCardRef.current);
        let rejectedByBudget = 0;
        for (const ov of loaded.slice(0, liveRoom)) {
          if (projectedChars + ov.dataUrl.length > MAX_EMBEDDED_ASSET_CHARS) {
            rejectedByBudget++;
            continue;
          }
          projectedChars += ov.dataUrl.length;
          accepted.push(ov);
        }
        if (accepted.length === 0) {
          showNotice('err', 'Total embedded card assets would exceed 96 MB safety limit.');
          return;
        }
        const staggeredAccepted = accepted.map((ov, i, arr) => {
          const stagger = arr.length === 1 ? 0 : Math.round((i - (arr.length - 1) / 2) * 10);
          return { ...ov, x: stagger, y: stagger };
        });
        const skippedByCap = skippedByCapBeforeRead + (loaded.length - loaded.slice(0, liveRoom).length);
        const totalSkipped = skippedInvalidCount + skippedByCap + failedCount + rejectedByBudget;
        markAssetMutated('overlays');
        commitCardUpdate(
          (prev) => ({
            ...prev,
            overlays: appendOverlaysAtTopLayer(
              prev.overlays,
              staggeredAccepted,
              prev.layers.length,
              MAX_IMAGE_OVERLAYS,
              prev.layers
            ),
          }),
          null,
          'Composite Images'
        );
        const last = staggeredAccepted[staggeredAccepted.length - 1];
        if (last) setSelection({ kind: 'overlay', id: last.id });
        if (blockedSvgCount > 0) {
          showNotice(
            'err',
            `Added ${staggeredAccepted.length} overlay(s); ${blockedSvgCount} unsafe SVG(s) blocked (${firstSvgDiag}).`
          );
        } else if (totalSkipped > 0) {
          showNotice(
            'warn',
            `Added ${staggeredAccepted.length} overlay(s); ${totalSkipped} skipped (unsupported/corrupt/size/96 MB budget or max ${MAX_IMAGE_OVERLAYS} layers).`
          );
        } else {
          showNotice(
            'ok',
            `Added ${staggeredAccepted.length} composite image layer(s)`,
            options?.lowPrioritySuccess ? { lowPriority: true } : undefined
          );
        }
      })();
    },
    [commitCardUpdate, getUploadSignal, markAssetMutated, showNotice]
  );

  const handleUploadCustomFrameFile = useCallback(
    (file: File) => {
      if (file.size === 0) {
        showNotice('err', 'Frame image file is empty.');
        return;
      }
      if (!isAllowedImageFile(file)) {
        showNotice('err', 'Unsupported frame file type. Use PNG, SVG, WEBP, or JPG.');
        return;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        showNotice('err', 'Frame image exceeds 12 MB limit.');
        return;
      }
      const seq = ++frameUploadSeqRef.current;
      const uploadSignal = getUploadSignal();
      readFileAsDataUrl(file)
        .then(async (rawUrl) => {
          if (seq !== frameUploadSeqRef.current) return;
          const svgDiag = diagnoseUnsafeSvgDataUrl(rawUrl);
          if (svgDiag) {
            showNotice('err', svgDiag);
            return;
          }
          const normalizedUrl = normalizeSvgDataUrlIfNeeded(rawUrl);
          if (
            estimateCardEmbeddedChars(latestCardRef.current, { frame: true }) + normalizedUrl.length >
            MAX_EMBEDDED_ASSET_CHARS
          ) {
            showNotice('err', 'Total embedded card assets would exceed 96 MB safety limit.');
            return;
          }
          try {
            const img = await decodeImageUrl(normalizedUrl, uploadSignal);
            seedDecodedImageCache(normalizedUrl, img);
          } catch {
            if (seq === frameUploadSeqRef.current) {
              showNotice('err', `Could not decode custom frame image "${file.name}".`);
            }
            return;
          }
          if (seq !== frameUploadSeqRef.current) return;
          markAssetMutated('frame');
          commitCardUpdate(
            (prev) => ({
              ...prev,
              customFrame: {
                ...prev.customFrame,
                enabled: true,
                dataUrl: normalizedUrl,
                fileName: file.name || 'custom-frame.png',
              },
            }),
            null,
            'Upload Custom Frame'
          );
          showNotice('ok', `Loaded custom frame: ${file.name}`);
        })
        .catch(() => {
          if (seq === frameUploadSeqRef.current) {
            showNotice('err', 'Failed to read custom frame file.');
          }
        });
    },
    [commitCardUpdate, getUploadSignal, markAssetMutated, showNotice]
  );

  // Global Ctrl+V clipboard overlay / image paste support (respects modal & text pasting in inputs)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (roadmapOpen || feedbackOpen || proStudioOpen) return;
      if (
        isTextEditingElement(document.activeElement) ||
        inlineEditingIdRef.current !== null ||
        Boolean((document.activeElement as HTMLElement | null)?.closest?.('[data-testid="canvas-inline-editor"]'))
      ) {
        return;
      }
      const canPasteOverlay =
        viewMode === '2d' && (!isMobileTabs || mobilePanel === 'stage');
      if (
        canPasteOverlay &&
        e.clipboardData?.types?.includes('application/x-deckslab-overlay') &&
        copiedOverlayRef.current
      ) {
        if (overlayCopyPasteActionsRef.current.pasteCopiedOverlay()) {
          e.preventDefault();
          return;
        }
      }
      const items = e.clipboardData?.items;
      if (items) {
        for (const item of Array.from(items)) {
          if (item.kind === 'file') {
            const file = item.getAsFile();
            if (file && isAllowedImageFile(file)) {
              copiedOverlayRef.current = null;
              overlayPasteStepRef.current = 0;
              e.preventDefault();
              handleUploadArtworkFile(file);
              return;
            }
          }
        }
      }
      const plainText = e.clipboardData?.getData('text/plain') ?? '';
      if (canPasteOverlay && copiedOverlayRef.current && !plainText.trim()) {
        if (overlayCopyPasteActionsRef.current.pasteCopiedOverlay()) {
          e.preventDefault();
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [roadmapOpen, feedbackOpen, proStudioOpen, viewMode, isMobileTabs, mobilePanel, handleUploadArtworkFile]);

  const handleLoadJsonFile = useCallback(
    (file: File, options?: { lowPrioritySuccess?: boolean }) => {
      if (file.size === 0) {
        showNotice('err', 'JSON file is empty (0 bytes).');
        return;
      }
      if (file.size > MAX_JSON_FILE_BYTES) {
        showNotice('err', 'JSON file exceeds 128 MB limit.');
        return;
      }
      const seq = ++jsonUploadSeqRef.current;
      const prevReader = jsonFileReaderRef.current;
      if (prevReader && prevReader.readyState === FileReader.LOADING) {
        try {
          prevReader.abort();
        } catch {
          /* noop */
        }
      }
      const reader = new FileReader();
      jsonFileReaderRef.current = reader;
      reader.onload = () => {
        if (jsonFileReaderRef.current === reader) {
          jsonFileReaderRef.current = null;
        }
        if (seq !== jsonUploadSeqRef.current) return;
        try {
          const parsed = JSON.parse(String(reader.result));
          if (isPresetLikeJson(parsed)) {
            applyParsedCustomPresets(parsed, options);
            return;
          }
          const validated = validateCardJson(parsed);
          if (!validated.ok) {
            showNotice('err', validated.error);
            return;
          }
          const loadedCard = loadReplacedCard(validated.card, {
            slotId: null,
            label: 'Load JSON',
          });
          if (validated.strippedUnsafeSvgCount && validated.strippedUnsafeSvgCount > 0) {
            showNotice(
              'warn',
              `Loaded card "${loadedCard.content.title || 'Untitled'}", but stripped ${validated.strippedUnsafeSvgCount} unsafe SVG asset(s) to keep Canvas exports safe.`
            );
          } else if (validated.newerSchemaVersion) {
            showNotice(
              'warn',
              `Loaded card from newer schema v${validated.newerSchemaVersion}. Some fields may not appear in v${APP_VERSION}.`
            );
          } else {
            showNotice(
              'ok',
              `Loaded card: ${loadedCard.content.title || 'Untitled'}`,
              options?.lowPrioritySuccess ? { lowPriority: true } : undefined
            );
          }
        } catch {
          showNotice('err', 'Invalid JSON file.');
        }
      };
      reader.onerror = () => {
        if (jsonFileReaderRef.current === reader) {
          jsonFileReaderRef.current = null;
        }
        if (seq !== jsonUploadSeqRef.current) return;
        showNotice('err', 'Could not read JSON file.');
      };
      reader.onabort = () => {
        if (jsonFileReaderRef.current === reader) {
          jsonFileReaderRef.current = null;
        }
      };
      reader.readAsText(file);
    },
    [applyParsedCustomPresets, loadReplacedCard, showNotice]
  );

  // Global drag-and-drop for single/multi images, presets, and .deckslab.json
  const handleGlobalDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
      if (!roadmapOpen && !feedbackOpen && !proStudioOpen && !globalFileDrag) {
        setGlobalFileDrag(true);
      }
    }
  };

  const handleGlobalDragLeave = (e: DragEvent<HTMLDivElement>) => {
    const rel = e.relatedTarget as Node | null;
    if (!rel || !e.currentTarget.contains(rel)) {
      setGlobalFileDrag(false);
    }
  };

  const handleUploadMultipleArtworkOrOverlays = useCallback(
    (
      files: File[],
      options?: { lowPrioritySuccess?: boolean; skippedUnsupportedCount?: number }
    ) => {
      if (files.length === 0) return;
      if (files.length === 1) {
        handleUploadArtworkFile(files[0], options);
        return;
      }
      if (latestCardRef.current.artwork.mode !== 'procedural') {
        handleUploadOverlayFiles(files, options);
        return;
      }
      const validFiles = files.filter(
        (f) => f.size > 0 && f.size <= MAX_UPLOAD_BYTES && isAllowedImageFile(f)
      );
      if (validFiles.length === 0) {
        showNotice('err', 'No valid image files under 12 MB selected.');
        return;
      }
      const roomAtStart = Math.max(0, MAX_IMAGE_OVERLAYS - latestCardRef.current.overlays.length);
      const maxTake = 1 + roomAtStart;
      const artSeq = ++artworkUploadSeqRef.current;
      const ovSeq = ++overlayUploadSeqRef.current;
      const uploadSignal = getUploadSignal();
      (async () => {
        const okItems: { file: File; normalizedUrl: string }[] = [];
        let firstSvgDiag: string | null = null;
        let blockedCount = 0;
        let failedCount = 0;
        let cursor = 0;
        while (okItems.length < maxTake && cursor < validFiles.length) {
          if (artSeq !== artworkUploadSeqRef.current || ovSeq !== overlayUploadSeqRef.current) {
            return;
          }
          const batchSize = Math.min(maxTake - okItems.length, validFiles.length - cursor);
          const chunk = validFiles.slice(cursor, cursor + batchSize);
          cursor += batchSize;
          const settled = await Promise.allSettled(
            chunk.map(async (file) => {
              const rawUrl = await readFileAsDataUrl(file);
              const svgDiag = diagnoseUnsafeSvgDataUrl(rawUrl);
              if (svgDiag) {
                return { blockedSvg: svgDiag, file };
              }
              const normalizedUrl = normalizeSvgDataUrlIfNeeded(rawUrl);
              const img = await decodeImageUrl(normalizedUrl, uploadSignal);
              seedDecodedImageCache(normalizedUrl, img);
              return { blockedSvg: null as string | null, file, normalizedUrl };
            })
          );
          if (artSeq !== artworkUploadSeqRef.current || ovSeq !== overlayUploadSeqRef.current) {
            return;
          }
          for (const item of settled) {
            if (item.status === 'fulfilled') {
              if (item.value.blockedSvg) {
                blockedCount++;
                if (!firstSvgDiag) firstSvgDiag = item.value.blockedSvg;
              } else if (item.value.normalizedUrl !== undefined) {
                okItems.push({ file: item.value.file, normalizedUrl: item.value.normalizedUrl });
              }
            } else {
              failedCount++;
            }
          }
        }
        if (artSeq !== artworkUploadSeqRef.current || ovSeq !== overlayUploadSeqRef.current) {
          return;
        }
        if (okItems.length === 0) {
          showNotice(
            'err',
            firstSvgDiag || 'Failed to decode selected image files.'
          );
          return;
        }
        const [first, ...rest] = okItems;
        const skippedBeforeDecode = validFiles.length - cursor;
        const droppedInvalidCount =
          (files.length - validFiles.length) + (options?.skippedUnsupportedCount ?? 0);
        const baseChars = estimateCardEmbeddedChars(latestCardRef.current, { art: true });
        if (baseChars + first.normalizedUrl.length > MAX_EMBEDDED_ASSET_CHARS) {
          showNotice('err', 'Total embedded card assets would exceed 96 MB safety limit.');
          return;
        }
        const room = Math.max(0, MAX_IMAGE_OVERLAYS - latestCardRef.current.overlays.length);
        let projectedChars = baseChars + first.normalizedUrl.length;
        const overlaySlice: typeof rest = [];
        let rejectedByBudget = 0;
        for (const item of rest.slice(0, room)) {
          if (projectedChars + item.normalizedUrl.length > MAX_EMBEDDED_ASSET_CHARS) {
            rejectedByBudget++;
            continue;
          }
          projectedChars += item.normalizedUrl.length;
          overlaySlice.push(item);
        }
        const droppedCappedCount = skippedBeforeDecode + (rest.length - rest.slice(0, room).length);
        const overlayCandidates = overlaySlice.map((item, i) => {
          const stagger =
            overlaySlice.length === 1
              ? 0
              : Math.round((i - (overlaySlice.length - 1) / 2) * 10);
          return {
            id: `ov-${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 5)}`,
            name: item.file.name || `Overlay ${i + 1}`,
            dataUrl: item.normalizedUrl,
            visible: true,
            clipToArtBox: false,
            x: stagger,
            y: stagger,
            scale: 100,
            rotation: 0,
            opacity: 100,
            flipX: false,
            flipY: false,
            blendMode: 'source-over' as const,
          };
        });
        markAssetMutated('art');
        if (overlayCandidates.length > 0) markAssetMutated('overlays');
        commitCardUpdate(
          (prev) => ({
            ...prev,
            artwork: {
              ...prev.artwork,
              mode: 'custom',
              customDataUrl: first.normalizedUrl,
              customFileName: first.file.name || 'dropped-artwork.png',
              zoom: 100,
              scaleX: undefined,
              scaleY: undefined,
              opacity: 100,
              panX: 0,
              panY: 0,
              flipX: false,
              flipY: false,
              rotation: 0,
            },
            overlays:
              overlayCandidates.length > 0
                ? appendOverlaysAtTopLayer(
                    prev.overlays,
                    overlayCandidates,
                    prev.layers.length,
                    MAX_IMAGE_OVERLAYS,
                    prev.layers
                  )
                : prev.overlays,
          }),
          null,
          overlayCandidates.length > 0 ? 'Upload Artwork & Overlays' : 'Upload Artwork'
        );
        const lastOverlay = overlayCandidates[overlayCandidates.length - 1];
        if (lastOverlay) setSelection({ kind: 'overlay', id: lastOverlay.id });
        const totalSkipped = droppedInvalidCount + droppedCappedCount + failedCount + rejectedByBudget;
        const loadedSummary =
          overlayCandidates.length > 0
            ? `artwork + ${overlayCandidates.length} overlay(s)`
            : `artwork "${first.file.name || 'image'}"`;
        showNotice(
          blockedCount > 0 ? 'err' : totalSkipped > 0 ? 'warn' : 'ok',
          blockedCount > 0
            ? `Loaded ${loadedSummary}; ${blockedCount} unsafe SVG(s) blocked${
                totalSkipped > 0 ? `, ${totalSkipped} skipped` : ''
              }.`
            : totalSkipped > 0
              ? `Loaded ${loadedSummary}; ${totalSkipped} skipped (unsupported/corrupt/size or max ${MAX_IMAGE_OVERLAYS} overlays).`
              : overlayCandidates.length > 0
                ? `Loaded artwork + ${overlayCandidates.length} overlay layer(s)`
                : `Loaded artwork: ${first.file.name || 'image'}`,
          blockedCount === 0 && totalSkipped === 0 && options?.lowPrioritySuccess
            ? { lowPriority: true }
            : undefined
        );
      })();
    },
    [commitCardUpdate, getUploadSignal, handleUploadArtworkFile, handleUploadOverlayFiles, markAssetMutated, showNotice]
  );

  const handleGlobalDrop = (e: DragEvent<HTMLDivElement>) => {
    setGlobalFileDrag(false);
    const hasFiles =
      (e.dataTransfer?.files?.length ?? 0) > 0 ||
      Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files'));
    if (!hasFiles) return;
    e.preventDefault();
    if (roadmapOpen || feedbackOpen || proStudioOpen) return;
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length === 0) return;

    const jsonFile = files.find(isJsonFile);
    if (jsonFile) {
      const hasExtraFiles = files.length > 1;
      if (hasExtraFiles) {
        showNotice('warn', `Ignored ${files.length - 1} extra dropped file(s); loading JSON only.`);
      }
      if (/\.deckslab-preset\.json$/i.test(jsonFile.name)) {
        handleImportCustomPresetJson(jsonFile, hasExtraFiles ? { lowPrioritySuccess: true } : undefined);
      } else {
        handleLoadJsonFile(jsonFile, hasExtraFiles ? { lowPrioritySuccess: true } : undefined);
      }
      return;
    }

    const imageFiles = files.filter(isAllowedImageFile);
    if (imageFiles.length > 0) {
      const skippedUnsupportedCount = files.length - imageFiles.length;
      handleUploadMultipleArtworkOrOverlays(imageFiles, {
        ...(skippedUnsupportedCount > 0 ? { skippedUnsupportedCount } : {}),
      });
    } else {
      showNotice('err', 'Unsupported file type dropped.');
    }
  };

  const handleToggleGuides = useCallback(() => setShowGuides((v) => !v), []);
  const handleToggleBleed = useCallback(() => setIncludeBleed((v) => !v), []);
  const handleToggleAutoOrbit = useCallback(() => setAutoOrbit((v) => !v), []);
  const handleOpenRoadmap = useCallback(() => {
    if (typeof document !== 'undefined') {
      modalReturnFocusRef.current = document.activeElement as HTMLElement | null;
    }
    setRoadmapOpen(true);
  }, []);
  const handleCloseRoadmap = useCallback(() => setRoadmapOpen(false), []);
  const handleOpenFeedback = useCallback(() => {
    if (typeof document !== 'undefined' && !roadmapOpenRef.current) {
      modalReturnFocusRef.current = document.activeElement as HTMLElement | null;
    }
    setFeedbackOpen(true);
  }, []);
  const handleCloseFeedback = useCallback(() => setFeedbackOpen(false), []);
  const handleOpenProStudio = useCallback((tab: ProStudioTabId = 'batch') => {
    if (typeof document !== 'undefined' && !roadmapOpenRef.current) {
      modalReturnFocusRef.current = document.activeElement as HTMLElement | null;
    }
    setProStudioTab(tab);
    setProStudioOpen(true);
  }, []);
  const handleOpenProStudioDefault = useCallback(() => handleOpenProStudio('batch'), [handleOpenProStudio]);
  const handleCloseProStudio = useCallback(() => setProStudioOpen(false), []);
  const handleLoadCardFromProStudio = useCallback(
    (loadedCard: CardState, label: string) => {
      const nextCard = loadReplacedCard(loadedCard, {
        slotId: null,
        label,
        cloneSource: true,
      });
      if (isCompactViewport()) {
        setMobilePanel('stage');
      }
      const displayTitle = nextCard.content.title.trim() || 'Untitled Card';
      showNotice('ok', `Loaded "${displayTitle}" into 2D/3D workbench (Ctrl+Z to undo)`);
    },
    [loadReplacedCard, showNotice]
  );
  const handleSwitchTo3D = useCallback(() => handleViewModeChange('3d'), [handleViewModeChange]);
  const handleSelectOverlay = useCallback(
    (id: string | null) => setSelection(id ? { kind: 'overlay', id } : null),
    []
  );
  const handleSelectLayer = useCallback((id: LayerId) => {
    const cur = latestCardRef.current;
    const targetLayer = cur.layers.find((l) => l.id === id);
    if (targetLayer && !targetLayer.visible) {
      setSelection(null);
      return;
    }
    if (id === 'background' || id === 'frame') {
      setSelection({ kind: 'layer', id });
    } else if (id === 'artwork') {
      setSelection({ kind: 'artwork' });
    } else if (id === 'title') {
      setSelection({ kind: 'element', id: 'title' });
    } else if (id === 'cost') {
      if (cur.style.showCostBadge && cur.content.cost.trim()) {
        setSelection({ kind: 'element', id: 'cost' });
      } else {
        setSelection(null);
      }
    } else if (id === 'body') {
      setSelection({ kind: 'element', id: 'body' });
    } else if (id === 'stats') {
      if (
        cur.style.showStatsFooter &&
        (cur.content.statLeftLabel.trim() || cur.content.statLeftValue.trim())
      ) {
        setSelection({ kind: 'element', id: 'statLeft' });
      } else if (
        cur.style.showStatsFooter &&
        (cur.content.statRightLabel.trim() || cur.content.statRightValue.trim())
      ) {
        setSelection({ kind: 'element', id: 'statRight' });
      } else if (cur.content.footerText.trim()) {
        setSelection({ kind: 'element', id: 'footer' });
      } else {
        setSelection(null);
      }
    }
  }, []);
  const handleToggleOverlayVisibility = useCallback(
    (id: string) => {
      const target = latestCardRef.current.overlays.find((o) => o.id === id);
      if (!target) return;
      handleUpdateOverlay(id, { visible: !target.visible }, { discrete: true });
    },
    [handleUpdateOverlay]
  );
  const handleLoadJsonClick = useCallback(() => jsonInputRef.current?.click(), []);
  const handleZoomChange = useCallback((mode: ZoomMode, percent: number) => {
    setZoomMode(mode);
    const minFloor = Math.min(
      MIN_STAGE_ZOOM,
      fitViewPctRef.current || effectiveZoomRef.current || MIN_STAGE_ZOOM
    );
    setZoomPercent(Math.max(minFloor, Math.min(MAX_STAGE_ZOOM, Math.round(percent))));
  }, []);
  const handleUpdateBodyAlign = useCallback(
    (align: TextAlign) => handleUpdateStyle({ bodyAlign: align }),
    [handleUpdateStyle]
  );

  const handleRenderReport = useCallback((report: RenderCardResult) => {
    setTextOverflowed(report.textOverflowed);
    setTruncatedFields((prev) => {
      if (
        prev.length === report.truncatedFields.length &&
        prev.every((v, idx) => v === report.truncatedFields[idx])
      ) {
        return prev;
      }
      return report.truncatedFields;
    });
  }, []);

  const selectedOverlayId = selection?.kind === 'overlay' ? selection.id : null;
  const highlightedLayerId: LayerId | null = useMemo(() => {
    if (!selection) return null;
    if (selection.kind === 'layer') return selection.id;
    if (selection.kind === 'artwork') return 'artwork';
    if (selection.kind === 'element') return getLayerIdForElement(selection.id, card.preset);
    const pos = getOverlayStackPosition(card.overlays, card.layers, selection.id);
    return pos ? pos.layerId : null;
  }, [selection, card.preset, card.overlays, card.layers]);

  const handleToggleCornerMask = useCallback(() => {
    setShowCornerMask((v) => !v);
  }, []);

  // Key on structural baseLayer + overlay display fields + layer IDs so 60fps overlay drags never invalidate LeftSidebar
  const overlayLayerStructSig = useMemo(
    () =>
      `${card.overlays.map((o) => o.baseLayer).join(',')}|${card.layers.map((l) => l.id).join(',')}`,
    [card.overlays, card.layers]
  );

  const sidebarOverlaysSig = useMemo(
    () =>
      card.overlays
        .map(
          (o) =>
            `${o.id}:${o.name}:${o.visible ? 1 : 0}:${o.baseLayer}:${o.anchorLayerId ?? ''}`
        )
        .join('|'),
    [card.overlays]
  );
  const sidebarOverlays = useMemo(
    () => card.overlays,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sidebarOverlaysSig]
  );

  const overlayCountsByLayerId = useMemo(() => {
    const counts: Partial<Record<LayerId, number>> = {};
    const maxLayer = Math.max(1, card.layers.length);
    for (const ov of card.overlays) {
      const base =
        typeof ov.baseLayer === 'number' && Number.isFinite(ov.baseLayer)
          ? Math.min(maxLayer, Math.max(1, Math.round(ov.baseLayer)))
          : maxLayer;
      const layer = card.layers[base - 1];
      if (layer) {
        counts[layer.id] = (counts[layer.id] ?? 0) + 1;
      }
    }
    return counts;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayLayerStructSig]);

  const handleMobileTabKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % MOBILE_PANELS.length;
    else if (e.key === 'ArrowLeft')
      nextIdx = (idx - 1 + MOBILE_PANELS.length) % MOBILE_PANELS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = MOBILE_PANELS.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      const target = MOBILE_PANELS[nextIdx].id;
      setMobilePanel(target);
      mobileTabRefs.current[target]?.focus();
    }
  };

  return (
    <>
    <div
      data-edition={IS_FULL_EDITION ? 'pro' : 'mini'}
      data-edition-marker={proBanner || undefined}
      inert={roadmapOpen || feedbackOpen || proStudioOpen ? true : undefined}
      onDragOver={handleGlobalDragOver}
      onDragLeave={handleGlobalDragLeave}
      onDrop={handleGlobalDrop}
      className="h-full supports-[height:100dvh]:h-dvh w-full overflow-hidden flex flex-col bg-[#FFF6B3] text-black relative"
    >
      {/* Hidden JSON File Input */}
      <input
        ref={jsonInputRef}
        type="file"
        accept="application/json,.json"
        aria-label="Load DeckSlab JSON File"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleLoadJsonFile(file);
          e.target.value = '';
        }}
      />

      {/* Top Workbench Header */}
      <TopBar
        format={card.format}
        customSize={card.customSize}
        bleedPreset={card.bleedPreset}
        onFormatChange={handleFormatChange}
        showGuides={showGuides}
        onToggleGuides={handleToggleGuides}
        viewMode={viewMode}
        onViewModeChange={handleViewModeChange}
        includeBleed={includeBleed}
        onToggleBleed={handleToggleBleed}
        isExporting={isExporting}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onExportPng={handleExportPng}
        onSaveJson={handleSaveJson}
        onLoadJsonClick={handleLoadJsonClick}
        onOpenFeedback={handleOpenFeedback}
        onOpenGuide={() => {
          if (onboardingDismissed) {
            setOnboardingDismissed(false);
            setOnboardingForced(true);
          } else {
            setOnboardingDismissed(true);
            setOnboardingForced(false);
          }
        }}
        isFullscreen={isFullscreen}
        onToggleFullscreen={toggleFullscreen}
        onOpenRoadmap={handleOpenRoadmap}
        onOpenProStudio={IS_FULL_EDITION ? handleOpenProStudioDefault : undefined}
      />

      {!onboardingDismissed && (
        <QuickStartCard
          forceVisible={onboardingForced}
          onDismiss={() => {
            setOnboardingDismissed(true);
            setOnboardingForced(false);
          }}
        />
      )}

      {/* Narrow Screen (<1024px) Panel Switcher */}
      <div
        role="tablist"
        aria-label="Mobile Panel Switcher"
        className="lg:hidden shrink-0 grid grid-cols-3 border-b-[3px] border-black bg-white z-10"
      >
        {MOBILE_PANELS.map((tab, idx) => {
          const isSelected = mobilePanel === tab.id;
          return (
          <button
              key={tab.id}
              ref={(el) => {
                mobileTabRefs.current[tab.id] = el;
              }}
              id={`mobile-tab-${tab.id}`}
              role="tab"
              type="button"
              aria-selected={isSelected}
              aria-controls={`mobile-panel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setMobilePanel(tab.id)}
              onKeyDown={(e) => handleMobileTabKeyDown(e, idx)}
              className={`min-h-[32px] py-1.5 text-[10.5px] font-bold uppercase cursor-pointer border-r-2 last:border-r-0 border-black ${
                isSelected
                  ? 'bg-[#FFE600] text-black'
                  : 'bg-white text-black hover:bg-[#FFF6B3]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 3-Column Studio Workbench */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        <LeftSidebar
          panelId="mobile-panel-presets"
          panelRole={isMobileTabs ? 'tabpanel' : undefined}
          panelLabelledBy={isMobileTabs ? 'mobile-tab-presets' : undefined}
          activePreset={card.preset}
          activeSampleId={activeSampleId}
          layers={card.layers}
          workspaceSlots={workspaceSlots}
          activeSlotId={activeSlotId}
          isSavingSlot={isSavingSlot}
          onSaveWorkspaceSlot={handleSaveWorkspaceSlot}
          onLoadWorkspaceSlot={handleLoadWorkspaceSlot}
          onRenameWorkspaceSlot={handleRenameWorkspaceSlot}
          onDeleteWorkspaceSlot={handleDeleteWorkspaceSlot}
          onSelectPreset={handleSelectPreset}
          customPresets={customPresets}
          activeCustomPresetId={activeCustomPresetId}
          onSaveCustomPreset={handleSaveCustomPreset}
          onApplyCustomPreset={handleApplyCustomPreset}
          onRenameCustomPreset={handleRenameCustomPreset}
          onDeleteCustomPreset={handleDeleteCustomPreset}
          onExportCustomPreset={handleExportCustomPreset}
          onImportCustomPresetJson={handleImportCustomPresetJson}
          onSelectSample={handleSelectSample}
          onNewBlankCard={handleNewBlankCard}
          onResetWorkspace={handleResetWorkspace}
          onResetLayers={handleResetLayers}
          onToggleLayer={handleToggleLayer}
          onMoveLayer={handleMoveLayer}
          highlightedLayerId={highlightedLayerId}
          overlayCountsByLayerId={overlayCountsByLayerId}
          overlays={sidebarOverlays}
          selection={selection}
          onSelectLayer={handleSelectLayer}
          onSelectOverlay={handleSelectOverlay}
          onToggleOverlay={handleToggleOverlayVisibility}
          onMoveOverlay={handleMoveOverlay}
          onDeleteOverlay={handleDeleteOverlay}
          onDuplicateOverlay={handleDuplicateOverlay}
          className={mobilePanel === 'presets' ? 'flex' : 'hidden lg:flex'}
        />

        <CenterStage
          panelId="mobile-panel-stage"
          panelRole={isMobileTabs ? 'tabpanel' : undefined}
          panelLabelledBy={isMobileTabs ? 'mobile-tab-stage' : undefined}
          shortcutsEnabled={!isMobileTabs || mobilePanel === 'stage'}
          card={card}
          customImage={customImage}
          customFrameImage={customFrameImage}
          customIconImages={customIconImages}
          overlayImages={overlayImages}
          failedOverlayIds={failedOverlayIds}
          failedIconKeys={failedIconKeys}
          artworkDecodeState={artworkDecodeState}
          fontsReadyTick={fontsReadyTick}
          showGuides={showGuides}
          includeBleed={includeBleed}
          isExporting={isExporting}
          viewMode={viewMode}
          zoomMode={zoomMode}
          zoomPercent={zoomPercent}
          onZoomChange={handleZoomChange}
          foilLayers={card.style.foilLayers}
          onFoilLayersChange={handleFoilLayersChange}
          autoOrbit={autoOrbit}
          onToggleAutoOrbit={handleToggleAutoOrbit}
          onCopyPng={handleCopyPng}
          onExportWebp={handleExportWebp}
          onSnapshotFoilPng={handleSnapshotFoilPng}
          onExportFoilWebm={handleExportFoilWebm}
          videoExportProgress={videoExportProgress}
          showCornerMask={showCornerMask}
          onUpdateContent={handleUpdateContent}
          onCommitInlineEdit={handleCommitInlineEdit}
          onCancelInlineEdit={handleCancelInlineEdit}
          onCancelTransform={handleCancelTransform}
          onUpdateArtwork={handleUpdateArtwork}
          onUpdateLayout={handleUpdateLayout}
          onUpdateBodyAlign={handleUpdateBodyAlign}
          onResetPositionsOnly={handleResetPositionsOnly}
          onUpdateOverlay={handleUpdateOverlay}
          onMoveOverlay={handleMoveOverlay}
          onDeleteOverlay={handleDeleteOverlay}
          onDuplicateOverlay={handleDuplicateOverlay}
          onToggleLayer={handleToggleLayer}
          onMoveLayer={handleMoveLayer}
          selection={selection}
          onSelect={setSelection}
          onInlineEditingChange={handleInlineEditingChange}
          modalOpen={roadmapOpen || feedbackOpen || proStudioOpen}
          effectiveZoomRef={effectiveZoomRef}
          fitViewPctRef={fitViewPctRef}
          savedLabel={savedLabel}
          textOverflowed={textOverflowed}
          truncatedFields={truncatedFields}
          onRenderReport={handleRenderReport}
          className={mobilePanel === 'stage' ? 'flex' : 'hidden lg:flex'}
        />

        <RightInspector
          panelId="mobile-panel-inspector"
          panelRole={isMobileTabs ? 'tabpanel' : undefined}
          panelLabelledBy={isMobileTabs ? 'mobile-tab-inspector' : undefined}
          card={card}
          activeTab={inspectorTab}
          onTabChange={setInspectorTab}
          viewMode={viewMode}
          onSwitchTo3D={handleSwitchTo3D}
          selection={selection}
          selectedOverlayId={selectedOverlayId}
          failedOverlayIds={failedOverlayIds}
          failedIconKeys={failedIconKeys}
          onRetryFailedAssets={retryFailedAssets}
          onSelectOverlay={handleSelectOverlay}
          onDuplicateOverlay={handleDuplicateOverlay}
          onUploadCustomFont={handleUploadCustomFont}
          onSelectCustomFont={handleSelectCustomFont}
          onDeleteCustomFont={handleDeleteCustomFont}
          textOverflowed={textOverflowed}
          truncatedFields={truncatedFields}
          globalFileDrag={globalFileDrag}
          artworkDecodeState={artworkDecodeState}
          frameDecodeState={frameDecodeState}
          onCommitInlineEdit={handleCommitInlineEdit}
          onUpdateContent={handleUpdateContent}
          onCancelTransform={handleCancelTransform}
          onUpdateArtwork={handleUpdateArtwork}
          onUpdateStyle={handleUpdateStyle}
          onUpdateLayout={handleUpdateLayout}
          onUpdateCustomFrame={handleUpdateCustomFrame}
          onFoilLayersChange={handleFoilLayersChange}
          onAddCustomRarity={handleAddCustomRarity}
          onUpdateCustomRarity={handleUpdateCustomRarity}
          onDeleteCustomRarity={handleDeleteCustomRarity}
          showCornerMask={showCornerMask}
          onToggleCornerMask={handleToggleCornerMask}
          onUpdateFormat={handleFormatChange}
          onUpdateBleedPreset={handleUpdateBleedPreset}
          onUpdateCustomSize={handleUpdateCustomSize}
          onCommitCustomSize={handleCommitCustomSize}
          onCancelCustomSize={handleCancelCustomSize}
          onAddCustomIcon={handleAddCustomIcon}
          onDeleteCustomIcon={handleDeleteCustomIcon}
          onUploadArtworkFile={handleUploadArtworkFile}
          onUploadOverlayFiles={handleUploadOverlayFiles}
          onUploadMultipleArtworkOrOverlays={handleUploadMultipleArtworkOrOverlays}
          onUploadCustomFrameFile={handleUploadCustomFrameFile}
          onUpdateOverlay={handleUpdateOverlay}
          onMoveOverlay={handleMoveOverlay}
          onDeleteOverlay={handleDeleteOverlay}
          onResetStyle={handleResetStyle}
          onResetPositionsOnly={handleResetPositionsOnly}
          onResetLayout={handleResetLayout}
          onShowStatsLayer={handleShowStatsLayer}
          onShowLayer={handleShowLayer}
          onUndo={handleUndo}
          onRedo={handleRedo}
          className={mobilePanel === 'inspector' ? 'flex' : 'hidden lg:flex'}
        />

        {/* Global Drag & Drop File Overlay */}
        {globalFileDrag && (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-6"
          >
            <div className="bg-[#FFE600] border-4 border-black shadow-[8px_8px_0_0_#000] px-6 py-5 text-center space-y-1.5">
              <Upload className="w-8 h-8 mx-auto text-black" />
              <div className="text-sm font-bold uppercase text-black">
                DROP IMAGE(S) OR .DECKSLAB.JSON FILE
              </div>
              <div className="text-[11px] font-bold text-black uppercase">
                MULTI-IMAGE COMPOSITING · PNG / JPG / WEBP / SVG · SAVED JSON
              </div>
            </div>
          </div>
        )}
      </div>
    </div>

      {/* Persistent ARIA-live Toast Region rendered outside inert wrapper so dismissal remains accessible */}
      <div className="pointer-events-none fixed bottom-2 left-1/2 -translate-x-1/2 z-[60] max-w-[min(92vw,480px)]">
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {notice && notice.kind !== 'err'
            ? `${notice.kind === 'warn' ? `NOTE: ${notice.text}` : notice.text}${notice.id % 2 === 1 ? '\u200B' : ''}`
            : ''}
        </div>
        <div role="alert" aria-live="assertive" aria-atomic="true" className="sr-only">
          {notice && notice.kind === 'err'
            ? `${notice.text}${notice.id % 2 === 1 ? '\u200B' : ''}`
            : ''}
        </div>
        {notice && (
          <div
            data-testid="toast-banner"
            onMouseEnter={() => setToastPaused(true)}
            onMouseLeave={() => setToastPaused(false)}
            onFocusCapture={() => setToastPaused(true)}
            onBlurCapture={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setToastPaused(false);
              }
            }}
            className={`pointer-events-auto border-[3px] border-black pl-3 pr-2 py-1.5 text-[11px] font-bold uppercase shadow-[4px_4px_0_0_#000] flex items-center gap-2 ${
              notice.kind === 'err'
                ? 'bg-[#FF2E93] text-black'
                : 'bg-[#FFE600] text-black'
            }`}
          >
            <span className="leading-snug">
              {notice.kind === 'warn' ? `NOTE: ${notice.text}` : notice.text}
            </span>
            <button
              type="button"
              onClick={clearNotice}
              aria-label="Dismiss notification"
              className="min-w-[24px] min-h-[24px] w-6 h-6 border-2 border-black bg-white text-black hover:bg-black hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Feedback Modal */}
      <FeedbackModal
        open={feedbackOpen}
        onClose={handleCloseFeedback}
        cardFormat={card.format}
        customSize={card.customSize}
        cardPreset={card.preset}
        returnFocusRef={modalReturnFocusRef}
      />

      {/* Pro Roadmap Modal */}
      <ProRoadmapModal
        open={roadmapOpen}
        onClose={handleCloseRoadmap}
        onOpenFeedback={handleOpenFeedback}
        onOpenProStudio={IS_FULL_EDITION ? handleOpenProStudio : undefined}
        returnFocusRef={modalReturnFocusRef}
      />

      {/* Pro Deck Studio Modal (tree-shaken out of Mini build) */}
      {IS_FULL_EDITION && (
        <ProDeckStudioModal
          open={proStudioOpen}
          initialTab={proStudioTab}
          onClose={handleCloseProStudio}
          currentCard={card}
          includeBleed={includeBleed}
          fontsReadyTick={fontsReadyTick}
          onLoadCardToWorkbench={handleLoadCardFromProStudio}
          onShowNotice={showNotice}
          returnFocusRef={modalReturnFocusRef}
        />
      )}
    </>
  );
}
