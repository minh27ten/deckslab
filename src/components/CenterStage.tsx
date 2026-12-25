import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  clientToLogicalCoords,
  ELEMENT_LABELS,
  hitTestCanvasAll as runCanvasHitTestAll,
} from '../core/canvasHitTest';
import {
  computeLayout,
  computeOverlayDrawRect,
  computeSafeAreaRect,
  renderCardToCanvas,
} from '../core/cardRenderer';
import {
  buildFoilOverlayCssStyle,
  toggleFoilEffectLayer,
} from '../core/foilStyles';
import {
  StageToolbar2D,
} from './stage/StageToolbar2D';
import {
  StageToolbar3D,
} from './stage/StageToolbar3D';
import {
  PrintGuidesOverlay,
} from './stage/PrintGuidesOverlay';
import {
  CornerCutMaskOverlay,
} from './stage/CornerCutMaskOverlay';
import {
  getExportPixelDimensions,
  getLayerIdForElement,
  groupOverlaysByBaseLayer,
  hasAnyLayoutAdjustment,
  MAX_STAGE_ZOOM,
  MIN_STAGE_ZOOM,
  resolveCardFormatSpec,
} from '../core/presets';
import { getCachedDecodedImage } from '../hooks/useDecodedCardAssets';
import type {
  ArtworkConfig,
  CanvasSelection,
  CardContentConfig,
  CardLayoutOverrides,
  CardState,
  DraggableElementId,
  FoilEffectType,
  FoilLayerConfig,
  FoilTiltState,
  ImageOverlayLayer,
  LayerId,
  Rect,
  RenderCardResult,
  ResizableElementId,
  TextAlign,
  ViewMode,
  ZoomMode,
} from '../core/types';
import { CanvasInteractionOverlay } from './CanvasInteractionOverlay';
import { FoilControlsPanel } from './FoilControlsPanel';
import { QuickStartCard } from './QuickStartCard';

const MAX_PREVIEW_DIM = 3072;
const MAX_PREVIEW_PIXELS = 6_000_000;

interface CenterStageProps {
  panelId?: string;
  panelRole?: 'tabpanel';
  panelLabelledBy?: string;
  shortcutsEnabled?: boolean;
  card: CardState;
  customImage: HTMLImageElement | null;
  customFrameImage: HTMLImageElement | null;
  customIconImages: Record<string, HTMLImageElement>;
  overlayImages: Record<string, HTMLImageElement>;
  failedOverlayIds?: ReadonlySet<string>;
  failedIconKeys?: ReadonlySet<string>;
  artworkDecodeState: 'idle' | 'loading' | 'ready' | 'error';
  fontsReadyTick: number;
  showGuides: boolean;
  includeBleed: boolean;
  isExporting: boolean;
  viewMode: ViewMode;
  zoomMode: ZoomMode;
  zoomPercent: number;
  modalOpen?: boolean;
  effectiveZoomRef?: React.MutableRefObject<number>;
  fitViewPctRef?: React.MutableRefObject<number>;
  onZoomChange: (mode: ZoomMode, percent: number) => void;
  foilLayers: FoilLayerConfig[];
  onFoilLayersChange: (
    next: FoilLayerConfig[] | ((prev: FoilLayerConfig[]) => FoilLayerConfig[]),
    discrete?: boolean,
    coalesceKey?: string
  ) => void;
  autoOrbit: boolean;
  onToggleAutoOrbit: () => void;
  onCopyPng: () => void;
  onExportWebp: () => void;
  onSnapshotFoilPng: (tilt: FoilTiltState) => void;
  onExportFoilWebm?: () => void;
  videoExportProgress?: number | null;
  showCornerMask?: boolean;
  onUpdateContent: (
    patch: Partial<CardContentConfig>,
    options?: { forceSnapshot?: boolean; coalesceKey?: string | null }
  ) => void;
  onCommitInlineEdit?: () => void;
  onCancelInlineEdit?: (coalesceKey: string, snapshot: Partial<CardContentConfig>) => void;
  onCancelTransform?: (
    coalesceKey: string,
    fallbackUpdater?: (card: CardState) => CardState
  ) => void;
  onUpdateArtwork: (
    patch: Partial<ArtworkConfig> | ((prev: ArtworkConfig) => Partial<ArtworkConfig>),
    options?: { discrete?: boolean; coalesceKey?: string | null; noTimeout?: boolean }
  ) => void;
  onUpdateLayout: (
    updater: (prev: CardLayoutOverrides) => CardLayoutOverrides,
    coalesceKey?: string | null,
    label?: string,
    noTimeout?: boolean
  ) => void;
  onUpdateBodyAlign: (align: TextAlign) => void;
  onResetPositionsOnly: () => void;
  onUpdateOverlay: (
    id: string,
    patch:
      | Partial<ImageOverlayLayer>
      | ((prev: ImageOverlayLayer) => Partial<ImageOverlayLayer>),
    options?: { discrete?: boolean; coalesceKey?: string | null; noTimeout?: boolean }
  ) => void;
  onMoveOverlay: (id: string, direction: 'forward' | 'backward') => void;
  onDeleteOverlay: (id: string) => void;
  onDuplicateOverlay?: (id: string) => void;
  onToggleLayer: (id: LayerId) => void;
  onMoveLayer: (id: LayerId, direction: 'forward' | 'backward') => void;
  selection: CanvasSelection;
  onSelect: (sel: CanvasSelection) => void;
  onInlineEditingChange?: (id: DraggableElementId | null) => void;
  savedLabel: string | null;
  textOverflowed: boolean;
  truncatedFields: string[];
  onRenderReport?: (report: RenderCardResult) => void;
  showQuickStart?: boolean;
  quickStartExpanded?: boolean;
  onExpandQuickStart?: () => void;
  onDismissQuickStart?: () => void;
  className?: string;
}

type DragTarget =
  | {
      kind: 'artwork';
      pointerId: number;
      startX: number;
      startY: number;
      startPanX: number;
      startPanY: number;
      moved: boolean;
    }
  | {
      kind: 'element';
      id: DraggableElementId;
      pointerId: number;
      startX: number;
      startY: number;
      startOffX: number;
      startOffY: number;
      moved: boolean;
    }
  | {
      kind: 'overlay';
      id: string;
      pointerId: number;
      startX: number;
      startY: number;
      startOx: number;
      startOy: number;
      moved: boolean;
    };

export const CenterStage = memo(function CenterStage({
  panelId,
  panelRole,
  panelLabelledBy,
  shortcutsEnabled = true,
  card,
  customImage,
  customFrameImage,
  customIconImages,
  overlayImages,
  failedOverlayIds,
  failedIconKeys,
  artworkDecodeState,
  fontsReadyTick,
  showGuides,
  includeBleed,
  isExporting,
  viewMode,
  zoomMode,
  zoomPercent,
  modalOpen = false,
  effectiveZoomRef,
  fitViewPctRef,
  onZoomChange,
  foilLayers,
  onFoilLayersChange,
  autoOrbit,
  onToggleAutoOrbit,
  onCopyPng,
  onExportWebp,
  onSnapshotFoilPng,
  onExportFoilWebm,
  videoExportProgress = null,
  showCornerMask = false,
  onUpdateContent,
  onCommitInlineEdit,
  onCancelInlineEdit,
  onCancelTransform,
  onUpdateArtwork,
  onUpdateLayout,
  onUpdateBodyAlign,
  onResetPositionsOnly,
  onUpdateOverlay,
  onMoveOverlay,
  onDeleteOverlay,
  onDuplicateOverlay,
  onToggleLayer,
  onMoveLayer,
  selection,
  onSelect,
  onInlineEditingChange,
  savedLabel,
  textOverflowed,
  truncatedFields,
  onRenderReport,
  showQuickStart = false,
  quickStartExpanded = false,
  onExpandQuickStart,
  onDismissQuickStart,
  className = '',
}: CenterStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cardWrapperRef = useRef<HTMLDivElement | null>(null);
  const foilPopoverRef = useRef<HTMLDivElement | null>(null);
  const foilColorsButtonRef = useRef<HTMLButtonElement | null>(null);
  const inlineCancelRef = useRef<(() => void) | null>(null);
  const cancelOverlayDragRef = useRef<(() => boolean) | null>(null);
  const popoverDismissedAtRef = useRef(0);
  const tiltRef = useRef({ rx: 0, ry: 0, lx: 50, ly: 50 });
  const lastActiveTiltRef = useRef({ rx: -8, ry: 12, lx: 68, ly: 64 });
  const pointer3DStartRef = useRef<{ x: number; y: number } | null>(null);
  const dragRef = useRef<DragTarget | null>(null);
  const hoverRafRef = useRef<number | null>(null);
  const pendingHoverPtRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const dragRafRef = useRef<number | null>(null);
  const pendingDragMoveRef = useRef<{ clientX: number; clientY: number; shiftKey: boolean } | null>(null);
  const applyCanvasDragCoordsRef = useRef<(clientX: number, clientY: number, shiftKey: boolean) => void>(
    () => {}
  );
  const applyCanvasHoverCoordsRef = useRef<(clientX: number, clientY: number) => void>(() => {});
  const wheelStateRef = useRef({
    viewMode,
    zoomMode,
    zoomPercent,
    currentViewPct: 100,
    fitViewPct: 100,
    onZoomChange,
  });
  const touchTapRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    hit: CanvasSelection;
  } | null>(null);

  const [stageSize, setStageSize] = useState({ width: 760, height: 620 });
  const [hoverTarget, setHoverTarget] = useState<string | null>(null);
  const [isDraggingCanvas, setIsDraggingCanvas] = useState(false);
  const [inlineEditingId, setInlineEditingId] = useState<DraggableElementId | null>(null);
  const [artMoveMode, setArtMoveMode] = useState(false);
  const [foilColorsOpen, setFoilColorsOpen] = useState(false);
  const [foilPopoverPos, setFoilPopoverPos] = useState<{ top: number; left: number }>({
    top: 120,
    left: 16,
  });
  const [tiltLocked, setTiltLocked] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );
  const effectiveAutoOrbit = autoOrbit && !prefersReducedMotion;
  const [dprTick, setDprTick] = useState(0);
  const [snapGuides, setSnapGuides] = useState<{
    xCenter: boolean;
    yCenter: boolean;
    xPct?: number;
    yPct?: number;
  }>({
    xCenter: false,
    yCenter: false,
    xPct: 50,
    yPct: 50,
  });

  const spec = useMemo(
    () => resolveCardFormatSpec(card.format, card.customSize, card.bleedPreset),
    [card.format, card.customSize, card.bleedPreset]
  );
  const maxOffX = Math.max(400, Math.round(spec.trimWidthPx * 0.75));
  const maxOffY = Math.max(400, Math.round(spec.trimHeightPx * 0.75));
  const artworkLayerVisible = card.layers.some((l) => l.id === 'artwork' && l.visible);
  const frameLayerVisible = card.layers.some((l) => l.id === 'frame' && l.visible);
  const titleLayerVisible = card.layers.some((l) => l.id === 'title' && l.visible);
  const costLayerVisible =
    card.style.showCostBadge &&
    card.layers.some((l) => l.id === 'cost' && l.visible) &&
    card.content.cost.trim().length > 0;
  const bodyLayerVisible = card.layers.some((l) => l.id === 'body' && l.visible);
  const statsLayerVisible = card.layers.some((l) => l.id === 'stats' && l.visible);
  const rarityHostLayerVisible =
    getLayerIdForElement('rarity', card.preset) === 'title' ? titleLayerVisible : frameLayerVisible;
  const rarityVisible =
    rarityHostLayerVisible &&
    card.style.showRarityBadge &&
    card.content.rarity.trim().length > 0 &&
    card.content.rarity.trim().toLowerCase() !== 'none';

  const previewHasBleed = viewMode === '2d' ? includeBleed : false;
  const logicalW = previewHasBleed ? spec.bleedWidthPx : spec.trimWidthPx;
  const logicalH = previewHasBleed ? spec.bleedHeightPx : spec.trimHeightPx;
  const exportDims = useMemo(
    () =>
      getExportPixelDimensions(
        card.format,
        includeBleed,
        card.customSize,
        card.bleedPreset
      ),
    [card.format, includeBleed, card.customSize, card.bleedPreset]
  );
  const layout = useMemo(
    () => computeLayout(card, previewHasBleed),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      card.format,
      card.customSize,
      card.bleedPreset,
      card.preset,
      card.style.borderWidth,
      card.style.artHeightPct,
      card.style.showStatsFooter,
      card.style.showCostBadge,
      card.style.showRarityBadge,
      card.style.fontPairing,
      card.style.customFontId,
      card.style.elementStyles,
      card.customFonts,
      card.content.title,
      card.content.subtitle,
      card.content.cost,
      card.content.rarity,
      card.content.statLeftLabel,
      card.content.statLeftValue,
      card.content.statRightLabel,
      card.content.statRightValue,
      card.content.footerText,
      card.customRarities,
      card.layers,
      card.layout.offsets,
      card.layout.sizeDeltas,
      previewHasBleed,
      fontsReadyTick,
    ]
  );

  const overlayRects = useMemo(() => {
    const rects: Record<string, Rect> = {};
    for (const ov of card.overlays ?? []) {
      if (!ov.visible || failedOverlayIds?.has(ov.id)) continue;
      if (ov.clipToArtBox && !artworkLayerVisible) continue;
      const img = overlayImages[ov.id] ?? getCachedDecodedImage(ov.dataUrl);
      const w = img?.naturalWidth || 240;
      const h = img?.naturalHeight || 240;
      rects[ov.id] = computeOverlayDrawRect(ov, layout, w, h);
    }
    return rects;
  }, [card.overlays, failedOverlayIds, artworkLayerVisible, overlayImages, layout]);

  const commitAndCloseInlineEdit = useCallback(
    (restoreCanvasFocus = false) => {
      if (inlineEditingId !== null) {
        onCommitInlineEdit?.();
        setInlineEditingId(null);
        if (restoreCanvasFocus) {
          requestAnimationFrame(() => canvasRef.current?.focus());
        }
      }
    },
    [inlineEditingId, onCommitInlineEdit]
  );

  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const commitAndCloseInlineEditRef = useRef(commitAndCloseInlineEdit);
  commitAndCloseInlineEditRef.current = commitAndCloseInlineEdit;

  const handleStopInlineEditCallback = useCallback(() => {
    const activeInInline = Boolean(
      document.activeElement?.closest('[data-testid="canvas-inline-editor"]')
    );
    setInlineEditingId(null);
    if (activeInInline) {
      requestAnimationFrame(() => canvasRef.current?.focus());
    }
  }, []);

  const handleRestoreCanvasFocus = useCallback(() => {
    requestAnimationFrame(() => canvasRef.current?.focus({ preventScroll: true }));
  }, []);

  const cancelActiveDrag = useCallback(
    (commitIfMoved = true) => {
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      pendingDragMoveRef.current = null;
      const drag = dragRef.current;
      dragRef.current = null;
      touchTapRef.current = null;
      setIsDraggingCanvas(false);
      setSnapGuides({ xCenter: false, yCenter: false, xPct: 50, yPct: 50 });
      if (drag) {
        try {
          if (canvasRef.current?.hasPointerCapture?.(drag.pointerId)) {
            canvasRef.current.releasePointerCapture(drag.pointerId);
          }
        } catch {
          /* noop */
        }
        if (drag.moved) {
          if (commitIfMoved) {
            onCommitInlineEdit?.();
          } else if (drag.kind === 'artwork') {
            if (onCancelTransform) {
              onCancelTransform('artwork:panX,panY', (c) => ({
                ...c,
                artwork: { ...c.artwork, panX: drag.startPanX, panY: drag.startPanY },
              }));
            } else {
              onUpdateArtwork({ panX: drag.startPanX, panY: drag.startPanY }, { discrete: true });
            }
          } else if (drag.kind === 'overlay') {
            if (onCancelTransform) {
              onCancelTransform(`overlay:move:${drag.id}`, (c) => ({
                ...c,
                overlays: c.overlays.map((o) =>
                  o.id === drag.id ? { ...o, x: drag.startOx, y: drag.startOy } : o
                ),
              }));
            } else {
              onUpdateOverlay(drag.id, { x: drag.startOx, y: drag.startOy }, { discrete: true });
            }
          } else if (drag.kind === 'element') {
            if (onCancelTransform) {
              onCancelTransform(`layout:offset:${drag.id}`, (c) => ({
                ...c,
                layout: {
                  ...c.layout,
                  offsets: {
                    ...c.layout.offsets,
                    [drag.id]: { x: drag.startOffX, y: drag.startOffY },
                  },
                },
              }));
            } else {
              onUpdateLayout(
                (prev) => ({
                  ...prev,
                  offsets: {
                    ...prev.offsets,
                    [drag.id]: { x: drag.startOffX, y: drag.startOffY },
                  },
                }),
                null,
                'Cancel Drag'
              );
            }
          }
        }
      }
    },
    [onCancelTransform, onCommitInlineEdit, onUpdateArtwork, onUpdateLayout, onUpdateOverlay]
  );

  const handleToggleArtMoveModeCallback = useCallback(() => {
    setArtMoveMode((v) => !v);
  }, []);

  const handleResetElementTransformCallback = useCallback(
    (id: DraggableElementId) => {
      onUpdateLayout(
        (prev) => {
          const nextOffsets = { ...prev.offsets };
          delete nextOffsets[id];
          const nextSizes = { ...(prev.sizeDeltas ?? {}) };
          delete nextSizes[id as ResizableElementId];
          return { ...prev, offsets: nextOffsets, sizeDeltas: nextSizes };
        },
        null,
        'Reset Position & Size'
      );
    },
    [onUpdateLayout]
  );

  const overlaysByBaseLayer = useMemo(
    () => groupOverlaysByBaseLayer(card.overlays ?? [], card.layers.length),
    [card.overlays, card.layers.length]
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  useEffect(() => {
    onInlineEditingChange?.(inlineEditingId);
  }, [inlineEditingId, onInlineEditingChange]);

  useEffect(() => {
    const clearStalePointerState = () => {
      cancelActiveDrag(true);
    };
    const onGlobalPointerUp = (e: PointerEvent) => {
      if (touchTapRef.current && touchTapRef.current.pointerId === e.pointerId) {
        touchTapRef.current = null;
      }
      if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
        cancelActiveDrag(true);
      }
    };
    window.addEventListener('blur', clearStalePointerState);
    window.addEventListener('pointerup', onGlobalPointerUp);
    window.addEventListener('pointercancel', onGlobalPointerUp);
    return () => {
      window.removeEventListener('blur', clearStalePointerState);
      window.removeEventListener('pointerup', onGlobalPointerUp);
      window.removeEventListener('pointercancel', onGlobalPointerUp);
    };
  }, [cancelActiveDrag]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    let mql: MediaQueryList | null = null;
    const attach = () => {
      mql?.removeEventListener?.('change', onChange);
      mql = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      mql.addEventListener?.('change', onChange);
    };
    const onChange = () => {
      setDprTick((v) => v + 1);
      attach();
    };
    attach();
    return () => {
      mql?.removeEventListener?.('change', onChange);
    };
  }, []);

  useEffect(() => {
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    pendingDragMoveRef.current = null;
    if (hoverRafRef.current !== null) {
      cancelAnimationFrame(hoverRafRef.current);
      hoverRafRef.current = null;
    }
    pendingHoverPtRef.current = null;
    dragRef.current = null;
    touchTapRef.current = null;
    setIsDraggingCanvas(false);
    setSnapGuides({ xCenter: false, yCenter: false, xPct: 50, yPct: 50 });
    if (viewMode === '3d') {
      commitAndCloseInlineEditRef.current(false);
      onSelectRef.current(null);
    } else {
      setFoilColorsOpen(false);
      setTiltLocked(false);
    }
  }, [viewMode]);

  useEffect(() => {
    return () => {
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      if (hoverRafRef.current !== null) {
        cancelAnimationFrame(hoverRafRef.current);
        hoverRafRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (effectiveAutoOrbit) {
      setTiltLocked(false);
    }
  }, [effectiveAutoOrbit]);

  // Clear stale inline edit or active drag if selection moves away
  useEffect(() => {
    const drag = dragRef.current;
    if (drag) {
      const stillMatches =
        selection &&
        ((drag.kind === 'artwork' && selection.kind === 'artwork') ||
          (drag.kind === 'element' &&
            ((drag.id === 'artBox' && selection.kind === 'artwork') ||
              (selection.kind === 'element' && selection.id === drag.id))) ||
          (drag.kind === 'overlay' &&
            selection.kind === 'overlay' &&
            selection.id === drag.id));
      if (!stillMatches) {
        cancelActiveDrag(true);
      }
    }
    if (!selection || selection.kind !== 'element' || selection.id !== inlineEditingId) {
      commitAndCloseInlineEdit(false);
    }
  }, [selection, inlineEditingId, commitAndCloseInlineEdit, cancelActiveDrag]);

  // Clear ghost selection if selected element's layout rect collapsed to 0 (e.g. footer squeezed out by wide stats)
  useEffect(() => {
    if (!selection || selection.kind !== 'element' || selection.id === 'artBox') return;
    const rect = layout.elementRects[selection.id];
    if (rect && (rect.w <= 0 || rect.h <= 0)) {
      onSelect(null);
    }
  }, [selection, layout, onSelect]);

  const applyTiltDom = useCallback(
    (rx: number, ry: number, lx: number, ly: number) => {
      tiltRef.current = { rx, ry, lx, ly };
      if (Math.abs(rx) > 0.2 || Math.abs(ry) > 0.2) {
        lastActiveTiltRef.current = { rx, ry, lx, ly };
      }
      const wrapper = cardWrapperRef.current;
      if (wrapper) {
        wrapper.style.transform =
          viewMode === '3d'
            ? `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`
            : '';
        wrapper.style.setProperty('--foil-x', `${lx.toFixed(1)}%`);
        wrapper.style.setProperty('--foil-y', `${ly.toFixed(1)}%`);
        wrapper.style.setProperty('--foil-bg-x', `${(50 + ry * 2.1).toFixed(1)}%`);
        wrapper.style.setProperty('--foil-bg-y', `${(50 - rx * 2.1).toFixed(1)}%`);
      }
    },
    [viewMode]
  );

  // Track stage viewport dimensions for crisp "Fit" zoom calculation
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize((prev) =>
          prev.width === rect.width && prev.height === rect.height
            ? prev
            : { width: rect.width, height: rect.height }
        );
      }
    };
    update();

    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Compute CSS display dimensions on stage (3D mode always uses Fit so zoom never leaks)
  const paddingX = stageSize.width < 520 ? (viewMode === '3d' ? 28 : 20) : 56;
  const paddingY =
    stageSize.width < 520
      ? viewMode === '3d'
        ? 96
        : showGuides
          ? 132
          : 68
      : viewMode === '3d'
        ? 104
        : showGuides
          ? 136
          : 64;
  const availW = Math.max(180, stageSize.width - paddingX);
  const availH = Math.max(200, stageSize.height - paddingY);
  const fitScale = Math.min(availW / logicalW, availH / logicalH, 0.95);
  const fitViewPct = Math.round(fitScale * 100);
  const minManualZoom = Math.min(MIN_STAGE_ZOOM, fitViewPct);
  const effectiveScale =
    viewMode === '3d' || zoomMode === 'fit'
      ? fitScale
      : Math.max(minManualZoom, Math.min(MAX_STAGE_ZOOM, zoomPercent)) / 100;
  const currentViewPct = Math.round(effectiveScale * 100);
  wheelStateRef.current = {
    viewMode,
    zoomMode,
    zoomPercent,
    currentViewPct,
    fitViewPct,
    onZoomChange,
  };

  useEffect(() => {
    if (effectiveZoomRef) {
      effectiveZoomRef.current = currentViewPct;
    }
    if (fitViewPctRef) {
      fitViewPctRef.current = fitViewPct;
    }
  }, [effectiveZoomRef, fitViewPctRef, currentViewPct, fitViewPct]);

  useEffect(() => {
    if (modalOpen || !shortcutsEnabled) {
      onCommitInlineEdit?.();
      setFoilColorsOpen(false);
    }
  }, [modalOpen, shortcutsEnabled, onCommitInlineEdit]);

  const onCommitInlineEditRef = useRef(onCommitInlineEdit);
  onCommitInlineEditRef.current = onCommitInlineEdit;

  useEffect(() => {
    if (!foilColorsOpen) return;
    const closePopover = (restoreFocus: boolean) => {
      onCommitInlineEditRef.current?.();
      setFoilColorsOpen(false);
      if (restoreFocus) {
        requestAnimationFrame(() => foilColorsButtonRef.current?.focus());
      }
    };
    const updatePopoverPos = () => {
      const btn = foilColorsButtonRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const mainRect = stageRef.current?.closest('main')?.getBoundingClientRect();
      const minLeft = mainRect ? Math.max(8, Math.round(mainRect.left + 8)) : 8;
      const maxRight = mainRect ? Math.min(vw - 8, Math.round(mainRect.right - 8)) : vw - 8;
      const popW = Math.min(340, Math.max(240, maxRight - minLeft));
      const cardRect = cardWrapperRef.current?.getBoundingClientRect();
      const desiredLeft =
        vw >= 1024 && cardRect && cardRect.right + 12 + popW <= maxRight
          ? cardRect.right + 12
          : rect.right - popW;
      const top = Math.max(8, Math.min(vh - 240, Math.round(rect.bottom + 8)));
      const left = Math.max(minLeft, Math.min(maxRight - popW, Math.round(desiredLeft)));
      setFoilPopoverPos({ top, left });
    };
    updatePopoverPos();
    const rafId = requestAnimationFrame(() => {
      const firstControl =
        foilPopoverRef.current?.querySelector<HTMLElement>('[data-popover-initial-focus]') ??
        foilPopoverRef.current?.querySelector<HTMLElement>(
          'button:not([disabled]), input:not([disabled])'
        );
      firstControl?.focus();
    });
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        foilPopoverRef.current &&
        !foilPopoverRef.current.contains(target) &&
        !foilColorsButtonRef.current?.contains(target)
      ) {
        popoverDismissedAtRef.current = performance.now();
        closePopover(false);
      }
    };
    const onScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (target && foilPopoverRef.current?.contains(target)) {
        return;
      }
      updatePopoverPos();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closePopover(true);
        return;
      }
      if (e.key === 'Tab') {
        const popover = foilPopoverRef.current;
        if (!popover) return;
        const focusables = Array.from(
          popover.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter(
          (el) =>
            el.getClientRects().length > 0 &&
            window.getComputedStyle(el).visibility !== 'hidden'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || active === first || !popover.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !popover.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', updatePopoverPos);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', updatePopoverPos);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [foilColorsOpen]);

  const displayW = Math.round(logicalW * effectiveScale);
  const displayH = Math.round(logicalH * effectiveScale);

  // Ctrl + Wheel zoom in 2D EDIT mode across minManualZoom..200%
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      const cur = wheelStateRef.current;
      if (cur.viewMode !== '2d' || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const rawDelta =
        e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 120 : e.deltaY;
      if (rawDelta === 0) return;
      const base = cur.currentViewPct;
      const mag = Math.max(1, Math.min(12, Math.round(Math.abs(rawDelta) * 0.08)));
      const step = rawDelta < 0 ? mag : -mag;
      const floor = Math.min(MIN_STAGE_ZOOM, cur.fitViewPct);
      const next = Math.max(floor, Math.min(MAX_STAGE_ZOOM, base + step));
      cur.onZoomChange('manual', next);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const hasVisibleSelection = Boolean(
    selection &&
      !(selection.kind === 'artwork' && !artworkLayerVisible) &&
      !(
        selection.kind === 'layer' &&
        !(card.layers.find((l) => l.id === selection.id)?.visible ?? true)
      ) &&
      !(
        selection.kind === 'overlay' &&
        (!card.overlays.find((o) => o.id === selection.id)?.visible ||
          failedOverlayIds?.has(selection.id))
      )
  );

  const backdropPointerDownRef = useRef(false);
  const keydownStateRef = useRef({
    selection,
    hasVisibleSelection,
    inlineEditingId,
    artMoveMode,
    artworkLayerVisible,
    titleLayerVisible,
    costLayerVisible,
    rarityVisible,
    bodyLayerVisible,
    statsLayerVisible,
    maxOffX,
    maxOffY,
    layout,
    content: card.content,
    showStatsFooter: card.style.showStatsFooter,
    overlays: card.overlays,
    failedOverlayIds,
    panX: card.artwork.panX,
    panY: card.artwork.panY,
    onSelect,
    onUpdateLayout,
    onUpdateOverlay,
    onUpdateArtwork,
    onCommitInlineEdit,
  });
  keydownStateRef.current = {
    selection,
    hasVisibleSelection,
    inlineEditingId,
    artMoveMode,
    artworkLayerVisible,
    titleLayerVisible,
    costLayerVisible,
    rarityVisible,
    bodyLayerVisible,
    statsLayerVisible,
    maxOffX,
    maxOffY,
    layout,
    content: card.content,
    showStatsFooter: card.style.showStatsFooter,
    overlays: card.overlays,
    failedOverlayIds,
    panX: card.artwork.panX,
    panY: card.artwork.panY,
    onSelect,
    onUpdateLayout,
    onUpdateOverlay,
    onUpdateArtwork,
    onCommitInlineEdit,
  };

  // Escape, [ / ] cycling & Arrow-key nudging for selected element on Canvas
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        !shortcutsEnabled ||
        e.defaultPrevented ||
        e.isComposing ||
        e.keyCode === 229 ||
        modalOpen ||
        viewMode !== '2d'
      ) {
        return;
      }
      const s = keydownStateRef.current;
      const activeEl = document.activeElement;
      const isEditingText =
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        activeEl instanceof HTMLSelectElement ||
        (activeEl instanceof HTMLElement && activeEl.isContentEditable);
      const isInteractiveControl =
        activeEl instanceof HTMLButtonElement ||
        activeEl instanceof HTMLAnchorElement ||
        activeEl?.getAttribute('role') === 'tab' ||
        activeEl?.getAttribute('role') === 'button' ||
        activeEl?.getAttribute('role') === 'menuitem';

      if (e.key === 'Escape') {
        if (cancelOverlayDragRef.current?.()) {
          e.preventDefault();
          return;
        }
        if (dragRef.current) {
          e.preventDefault();
          cancelActiveDrag(false);
          return;
        }
        const insideSelectionOverlay =
          activeEl instanceof Element &&
          Boolean(activeEl.closest('[data-testid="canvas-selection-overlay"]'));
        if ((isEditingText || isInteractiveControl) && !s.inlineEditingId && !insideSelectionOverlay) {
          return;
        }
        if (!s.selection) return;
        e.preventDefault();
        if (s.inlineEditingId) {
          if (inlineCancelRef.current) inlineCancelRef.current();
          else setInlineEditingId(null);
        } else if (s.selection) {
          s.onSelect(null);
          if (insideSelectionOverlay) {
            requestAnimationFrame(() => canvasRef.current?.focus({ preventScroll: true }));
          }
        }
        return;
      }

      if (isEditingText || isInteractiveControl) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if ((e.key === '[' || e.key === ']') && (s.selection || activeEl === canvasRef.current)) {
        const targets: CanvasSelection[] = [];
        if (s.artworkLayerVisible) {
          targets.push({ kind: 'artwork' });
          targets.push({ kind: 'element', id: 'artBox' });
        }
        if (s.titleLayerVisible) {
          targets.push({ kind: 'element', id: 'title' });
          if (s.content.subtitle.trim()) targets.push({ kind: 'element', id: 'subtitle' });
        }
        if (s.costLayerVisible) targets.push({ kind: 'element', id: 'cost' });
        if (s.rarityVisible) targets.push({ kind: 'element', id: 'rarity' });
        if (s.bodyLayerVisible) targets.push({ kind: 'element', id: 'body' });
        if (s.statsLayerVisible) {
          if (s.showStatsFooter && (s.content.statLeftLabel.trim() || s.content.statLeftValue.trim())) {
            targets.push({ kind: 'element', id: 'statLeft' });
          }
          if (s.showStatsFooter && (s.content.statRightLabel.trim() || s.content.statRightValue.trim())) {
            targets.push({ kind: 'element', id: 'statRight' });
          }
          if (
            s.content.footerText.trim() &&
            s.layout.elementRects.footer.w > 0 &&
            s.layout.elementRects.footer.h > 0
          ) {
            targets.push({ kind: 'element', id: 'footer' });
          }
        }
        for (const ov of s.overlays ?? []) {
          if (!ov.visible || s.failedOverlayIds?.has(ov.id)) continue;
          if (ov.clipToArtBox && !s.artworkLayerVisible) continue;
          targets.push({ kind: 'overlay', id: ov.id });
        }
        if (targets.length === 0) return;
        e.preventDefault();
        const curIdx = targets.findIndex((t) => {
          if (!s.selection || !t || t.kind !== s.selection.kind) return false;
          if (t.kind === 'artwork') return true;
          if (t.kind === 'element' && s.selection.kind === 'element') return t.id === s.selection.id;
          if (t.kind === 'overlay' && s.selection.kind === 'overlay') return t.id === s.selection.id;
          if (t.kind === 'layer' && s.selection.kind === 'layer') return t.id === s.selection.id;
          return false;
        });
        const step = e.key === ']' ? 1 : -1;
        const nextIdx = curIdx === -1 ? 0 : (curIdx + step + targets.length) % targets.length;
        s.onSelect(targets[nextIdx]);
        return;
      }

      if (!s.hasVisibleSelection || !s.selection || s.selection.kind === 'layer') return;

      if (
        e.key === 'Enter' &&
        !isInteractiveControl &&
        s.selection.kind === 'element' &&
        s.selection.id !== 'artBox' &&
        s.selection.id !== 'rarity'
      ) {
        e.preventDefault();
        setInlineEditingId(s.selection.id);
        return;
      }

      const delta = e.shiftKey ? 10 : 2;
      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -delta;
      else if (e.key === 'ArrowRight') dx = delta;
      else if (e.key === 'ArrowUp') dy = -delta;
      else if (e.key === 'ArrowDown') dy = delta;
      else return;

      e.preventDefault();
      if (s.selection.kind === 'element') {
        const id = s.selection.id;
        s.onUpdateLayout(
          (prev) => {
            const cur = prev.offsets[id] ?? { x: 0, y: 0 };
            return {
              ...prev,
              offsets: {
                ...prev.offsets,
                [id]: {
                  x: Math.max(-s.maxOffX, Math.min(s.maxOffX, cur.x + dx)),
                  y: Math.max(-s.maxOffY, Math.min(s.maxOffY, cur.y + dy)),
                },
              },
            };
          },
          `layout:offset:${id}`,
          `Move ${ELEMENT_LABELS[id]}`
        );
      } else if (s.selection.kind === 'overlay') {
        const overlayId = s.selection.id;
        const ov = s.overlays.find((o) => o.id === overlayId);
        if (ov && ov.visible) {
          s.onUpdateOverlay(
            overlayId,
            (prev) => {
              const refW = Math.max(
                1,
                prev.clipToArtBox ? s.layout.artRect.w * 0.5 : s.layout.tw * 0.5
              );
              const refH = Math.max(
                1,
                prev.clipToArtBox ? s.layout.artRect.h * 0.5 : s.layout.th * 0.5
              );
              const dxPct =
                dx === 0 ? 0 : Math.sign(dx) * Math.max(1, Math.round((Math.abs(dx) / refW) * 100));
              const dyPct =
                dy === 0 ? 0 : Math.sign(dy) * Math.max(1, Math.round((Math.abs(dy) / refH) * 100));
              return {
                x: Math.max(-200, Math.min(200, prev.x + dxPct)),
                y: Math.max(-200, Math.min(200, prev.y + dyPct)),
              };
            },
            { coalesceKey: `overlay:move:${overlayId}` }
          );
        }
      } else if (s.selection.kind === 'artwork') {
        if (s.artMoveMode) {
          s.onUpdateLayout(
            (prev) => {
              const cur = prev.offsets.artBox ?? { x: 0, y: 0 };
              return {
                ...prev,
                offsets: {
                  ...prev.offsets,
                  artBox: {
                    x: Math.max(-s.maxOffX, Math.min(s.maxOffX, cur.x + dx)),
                    y: Math.max(-s.maxOffY, Math.min(s.maxOffY, cur.y + dy)),
                  },
                },
              };
            },
            'layout:offset:artBox',
            'Move Art Box'
          );
        } else {
          const refW = Math.max(1, s.layout.artRect.w * 0.5);
          const refH = Math.max(1, s.layout.artRect.h * 0.5);
          const dxPct = dx === 0 ? 0 : Math.sign(dx) * Math.max(1, Math.round((Math.abs(dx) / refW) * 100));
          const dyPct = dy === 0 ? 0 : Math.sign(dy) * Math.max(1, Math.round((Math.abs(dy) / refH) * 100));
          s.onUpdateArtwork(
            (prev) => ({
              panX: Math.max(-200, Math.min(200, prev.panX + dxPct)),
              panY: Math.max(-200, Math.min(200, prev.panY + dyPct)),
            }),
            { coalesceKey: 'artwork:panX,panY' }
          );
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (
        e.key !== 'ArrowLeft' &&
        e.key !== 'ArrowRight' &&
        e.key !== 'ArrowUp' &&
        e.key !== 'ArrowDown'
      ) {
        return;
      }
      const s = keydownStateRef.current;
      if (!s.hasVisibleSelection || s.inlineEditingId) return;
      const activeEl = document.activeElement;
      if (
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        activeEl instanceof HTMLSelectElement ||
        (activeEl instanceof HTMLElement && activeEl.isContentEditable)
      ) {
        return;
      }
      s.onCommitInlineEdit?.();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [shortcutsEnabled, modalOpen, viewMode, cancelActiveDrag]);

  // Snapshot card excluding foilMode / foilLayers so 3D foil edits never trigger 2D canvas repaints
  const st = card.style;
  const renderCardSnapshot = useMemo(
    () => card,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      card.format,
      card.bleedPreset,
      card.customSize,
      card.preset,
      card.content,
      card.artwork,
      card.customFrame,
      card.customRarities,
      card.customIcons,
      card.customFonts,
      card.overlays,
      card.layers,
      card.layout,
      st.backgroundColor,
      st.backgroundOpacity,
      st.panelColor,
      st.panelOpacity,
      st.accentColor,
      st.accentOpacity,
      st.frameColor,
      st.frameOpacity,
      st.textColor,
      st.textOpacity,
      st.statLeftColor,
      st.statLeftOpacity,
      st.statRightColor,
      st.statRightOpacity,
      st.elementStyles,
      st.fontPairing,
      st.customFontId,
      st.textEffect,
      st.borderWidth,
      st.artHeightPct,
      st.bodyFontScale,
      st.bodyAlign,
      st.showCostBadge,
      st.showStatsFooter,
      st.showRarityBadge,
    ]
  );

  const prevModeAndBleedRef = useRef({ viewMode, previewHasBleed });
  const prevDisplayWRef = useRef(displayW);
  const prevNonDisplayDepsRef = useRef<unknown[] | null>(null);

  // Live preview render: synchronous in 2D Edit and on view/bleed transitions so canvas & overlay commit together; rAF in 3D view & window resize
  useLayoutEffect(() => {
    if (!shortcutsEnabled) {
      if (!onRenderReport) return;
      const timer = window.setTimeout(() => {
        const offscreen = document.createElement('canvas');
        try {
          const targetWidth = 360;
          const targetHeight = Math.max(1, Math.round((targetWidth / logicalW) * logicalH));
          const report = renderCardToCanvas(offscreen, renderCardSnapshot, {
            includeBleed: previewHasBleed,
            clipToSafeArea: !previewHasBleed,
            layout,
            customImage,
            customFrameImage,
            customIconImages,
            overlayImages,
            targetWidth,
            targetHeight,
            isExport: false,
            artworkError: artworkDecodeState === 'error',
            artworkLoading: artworkDecodeState === 'loading',
            fontsVersion: fontsReadyTick,
          });
          onRenderReport(report);
        } finally {
          offscreen.width = 0;
          offscreen.height = 0;
        }
      }, 150);
      return () => window.clearTimeout(timer);
    }
    const canvas = canvasRef.current;
    if (!canvas) return;

    const switchedModeOrBleed =
      prevModeAndBleedRef.current.viewMode !== viewMode ||
      prevModeAndBleedRef.current.previewHasBleed !== previewHasBleed;
    prevModeAndBleedRef.current = { viewMode, previewHasBleed };

    const curNonDisplayDeps: unknown[] = [
      renderCardSnapshot,
      layout,
      customImage,
      customFrameImage,
      customIconImages,
      overlayImages,
      artworkDecodeState,
      previewHasBleed,
      viewMode,
      fontsReadyTick,
      logicalW,
      logicalH,
      dprTick,
      shortcutsEnabled,
      onRenderReport,
    ];
    const prevNonDisplay = prevNonDisplayDepsRef.current;
    const onlyDisplayWChanged =
      !switchedModeOrBleed &&
      prevDisplayWRef.current !== displayW &&
      prevNonDisplay !== null &&
      prevNonDisplay.length === curNonDisplayDeps.length &&
      prevNonDisplay.every((dep, idx) => dep === curNonDisplayDeps[idx]);
    prevDisplayWRef.current = displayW;
    prevNonDisplayDepsRef.current = curNonDisplayDeps;

    const doRender = () => {
      const baseDpr =
        typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      const dpr = viewMode === '3d' ? Math.max(baseDpr, 2) : baseDpr;
      let targetWidth = Math.min(
        Math.round(logicalW * 2),
        Math.max(360, Math.round(displayW * dpr))
      );
      let targetHeight = Math.max(1, Math.round((targetWidth / logicalW) * logicalH));
      const maxSide = Math.max(targetWidth, targetHeight);
      if (maxSide > MAX_PREVIEW_DIM) {
        const s = MAX_PREVIEW_DIM / maxSide;
        targetWidth = Math.max(1, Math.round(targetWidth * s));
        targetHeight = Math.max(1, Math.round(targetHeight * s));
      }
      const area = targetWidth * targetHeight;
      if (area > MAX_PREVIEW_PIXELS) {
        const s = Math.sqrt(MAX_PREVIEW_PIXELS / area);
        targetWidth = Math.max(1, Math.round(targetWidth * s));
        targetHeight = Math.max(1, Math.round(targetHeight * s));
      }

      const report = renderCardToCanvas(canvas, renderCardSnapshot, {
        includeBleed: previewHasBleed,
        clipToSafeArea: !previewHasBleed,
        layout,
        customImage,
        customFrameImage,
        customIconImages,
        overlayImages,
        targetWidth,
        targetHeight,
        isExport: false,
        artworkError: artworkDecodeState === 'error',
        artworkLoading: artworkDecodeState === 'loading',
        fontsVersion: fontsReadyTick,
      });
      onRenderReport?.(report);
    };

    if ((viewMode === '2d' && !onlyDisplayWChanged) || switchedModeOrBleed) {
      doRender();
      return;
    }

    const rafId = requestAnimationFrame(doRender);
    return () => cancelAnimationFrame(rafId);
  }, [
    renderCardSnapshot,
    layout,
    customImage,
    customFrameImage,
    customIconImages,
    overlayImages,
    artworkDecodeState,
    previewHasBleed,
    viewMode,
    fontsReadyTick,
    logicalW,
    logicalH,
    displayW,
    dprTick,
    shortcutsEnabled,
    onRenderReport,
  ]);

  // Zero-React-re-render 60fps Auto-Orbit loop in 3D Foil Preview mode
  useEffect(() => {
    if (viewMode !== '3d' || !effectiveAutoOrbit || !shortcutsEnabled || modalOpen) return;
    let rafId = 0;
    const start = performance.now();

    const tick = (now: number) => {
      if (typeof document !== 'undefined' && document.hidden) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      const t = (now - start) / 1000;
      const ry = Math.sin(t * 1.15) * 18;
      const rx = Math.cos(t * 0.85) * 11;
      const lx = 50 + (ry / 18) * 35;
      const ly = 50 - (rx / 11) * 35;
      applyTiltDom(rx, ry, lx, ly);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [viewMode, effectiveAutoOrbit, shortcutsEnabled, modalOpen, applyTiltDom]);

  const activeFoilLayers = useMemo(() => foilLayers.filter((l) => l.enabled), [foilLayers]);
  const activeFoilCount = activeFoilLayers.length;

  useEffect(() => {
    if (viewMode === '2d') {
      applyTiltDom(0, 0, 50, 50);
    } else {
      const { rx, ry, lx, ly } = tiltRef.current;
      applyTiltDom(rx, ry, lx, ly);
    }
  }, [viewMode, activeFoilCount, applyTiltDom]);

  // Technical print guide offsets in percentages of the current preview canvas
  const trimOffsetX = previewHasBleed ? (spec.bleedWidthPx - spec.trimWidthPx) / 2 : 0;
  const trimOffsetY = previewHasBleed ? (spec.bleedHeightPx - spec.trimHeightPx) / 2 : 0;
  const bleedInsetX = (trimOffsetX / logicalW) * 100;
  const bleedInsetY = (trimOffsetY / logicalH) * 100;
  const safeInsetX = ((trimOffsetX + spec.safePx) / logicalW) * 100;
  const safeInsetY = ((trimOffsetY + spec.safePx) / logicalH) * 100;
  const safeInsetPct = useMemo(
    () => ({ x: safeInsetX, y: safeInsetY }),
    [safeInsetX, safeInsetY]
  );

  const clientToLogical = (
    clientX: number,
    clientY: number,
    el: HTMLElement
  ): { lx: number; ly: number } | null =>
    clientToLogicalCoords(clientX, clientY, el.getBoundingClientRect(), logicalW, logicalH);

  const hitTestCanvasAll = (lx: number, ly: number): Exclude<CanvasSelection, null>[] =>
    runCanvasHitTestAll({
      lx,
      ly,
      card,
      layout,
      overlaysByBaseLayer,
      overlayRects,
      failedOverlayIds,
      artworkLayerVisible,
      costLayerVisible,
      statsLayerVisible,
      rarityVisible,
      titleLayerVisible,
      bodyLayerVisible,
      artMoveMode,
      safeRect: previewHasBleed ? null : computeSafeAreaRect(layout, spec),
    });

  const isSameSelectionTarget = (a: CanvasSelection, b: CanvasSelection): boolean => {
    if (!a || !b || a.kind !== b.kind) return false;
    if (a.kind === 'artwork') return true;
    if (a.kind === 'element' && b.kind === 'element') return a.id === b.id;
    if (a.kind === 'overlay' && b.kind === 'overlay') return a.id === b.id;
    if (a.kind === 'layer' && b.kind === 'layer') return a.id === b.id;
    return false;
  };

  const hitTestCanvas = (
    lx: number,
    ly: number,
    cycleOverlap = false
  ): CanvasSelection => {
    const hits = hitTestCanvasAll(lx, ly);
    if (hits.length === 0) return null;
    if (cycleOverlap && selection) {
      const idx = hits.findIndex((h) => isSameSelectionTarget(h, selection));
      if (idx !== -1) {
        return hits[(idx + 1) % hits.length];
      }
    }
    return hits[0];
  };

  const handle3DPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (viewMode !== '3d' || effectiveAutoOrbit || tiltLocked) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    const clampedX = Math.max(-1, Math.min(1, nx));
    const clampedY = Math.max(-1, Math.min(1, ny));
    applyTiltDom(
      -clampedY * 18,
      clampedX * 20,
      50 + clampedX * 42,
      50 + clampedY * 42
    );
  };

  const handle3DPointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    if (viewMode !== '3d' || effectiveAutoOrbit || tiltLocked) return;
    if (e.pointerType === 'mouse') {
      applyTiltDom(0, 0, 50, 50);
    }
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (viewMode !== '2d' || e.button !== 0) return;
    if (dragRef.current || touchTapRef.current) return;
    const pt = clientToLogical(e.clientX, e.clientY, e.currentTarget);
    if (!pt) return;

    const hit = hitTestCanvas(pt.lx, pt.ly, e.altKey);
    if (e.pointerType === 'touch' && !hasVisibleSelection) {
      touchTapRef.current = hit
        ? { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, hit }
        : null;
      return;
    }

    if (!hit) {
      commitAndCloseInlineEdit(false);
      onSelect(null);
      return;
    }

    commitAndCloseInlineEdit(false);
    onCommitInlineEdit?.();
    onSelect(hit);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* noop */
    }

    if (hit.kind === 'artwork' && !artMoveMode) {
      dragRef.current = {
        kind: 'artwork',
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startPanX: card.artwork.panX,
        startPanY: card.artwork.panY,
        moved: false,
      };
    } else if (hit.kind === 'artwork' && artMoveMode) {
      const off = card.layout?.offsets?.artBox ?? { x: 0, y: 0 };
      dragRef.current = {
        kind: 'element',
        id: 'artBox',
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startOffX: off.x,
        startOffY: off.y,
        moved: false,
      };
    } else if (hit.kind === 'overlay') {
      const ov = card.overlays.find((o) => o.id === hit.id);
      if (!ov) return;
      dragRef.current = {
        kind: 'overlay',
        id: ov.id,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startOx: ov.x,
        startOy: ov.y,
        moved: false,
      };
    } else if (hit.kind === 'element') {
      const off = card.layout?.offsets?.[hit.id] ?? { x: 0, y: 0 };
      dragRef.current = {
        kind: 'element',
        id: hit.id,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startOffX: off.x,
        startOffY: off.y,
        moved: false,
      };
    }
    setIsDraggingCanvas(true);
  };

  const applyCanvasDragCoords = (clientX: number, clientY: number, shiftKey: boolean) => {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    if (!drag || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dxLogical = ((clientX - drag.startX) / rect.width) * logicalW;
    const dyLogical = ((clientY - drag.startY) / rect.height) * logicalH;

    if (drag.kind === 'artwork') {
      const nextPanX = Math.max(
        -200,
        Math.min(200, Math.round(drag.startPanX + (dxLogical / (layout.artRect.w * 0.5)) * 100))
      );
      const nextPanY = Math.max(
        -200,
        Math.min(200, Math.round(drag.startPanY + (dyLogical / (layout.artRect.h * 0.5)) * 100))
      );
      if (nextPanX !== card.artwork.panX || nextPanY !== card.artwork.panY) {
        onUpdateArtwork({ panX: nextPanX, panY: nextPanY }, { noTimeout: true });
      }
    } else if (drag.kind === 'overlay') {
      const ov = card.overlays.find((o) => o.id === drag.id);
      if (!ov) return;
      const refW = Math.max(1, ov.clipToArtBox ? layout.artRect.w * 0.5 : layout.tw * 0.5);
      const refH = Math.max(1, ov.clipToArtBox ? layout.artRect.h * 0.5 : layout.th * 0.5);
      let nextX = Math.max(-200, Math.min(200, Math.round(drag.startOx + (dxLogical / refW) * 100)));
      let nextY = Math.max(-200, Math.min(200, Math.round(drag.startOy + (dyLogical / refH) * 100)));
      const snapThreshold = Math.min(18, Math.max(4, Math.round(6 / Math.max(0.25, effectiveScale))));
      let snappedX = false;
      let snappedY = false;
      const guideXPct = ov.clipToArtBox
        ? ((layout.artRect.x + layout.artRect.w * 0.5) / logicalW) * 100
        : ((layout.ox + layout.tw * 0.5) / logicalW) * 100;
      const guideYPct = ov.clipToArtBox
        ? ((layout.artRect.y + layout.artRect.h * 0.5) / logicalH) * 100
        : ((layout.oy + layout.th * 0.5) / logicalH) * 100;
      if (!shiftKey) {
        if (Math.abs((nextX / 100) * refW) <= snapThreshold) {
          nextX = 0;
          snappedX = true;
        }
        if (Math.abs((nextY / 100) * refH) <= snapThreshold) {
          nextY = 0;
          snappedY = true;
        }
      }
      setSnapGuides((prev) =>
        prev.xCenter === snappedX &&
        prev.yCenter === snappedY &&
        prev.xPct === guideXPct &&
        prev.yPct === guideYPct
          ? prev
          : { xCenter: snappedX, yCenter: snappedY, xPct: guideXPct, yPct: guideYPct }
      );
      if (nextX !== ov.x || nextY !== ov.y) {
        onUpdateOverlay(drag.id, { x: nextX, y: nextY }, { noTimeout: true });
      }
    } else if (drag.kind === 'element') {
      const id = drag.id;
      let nextX = Math.max(-maxOffX, Math.min(maxOffX, Math.round(drag.startOffX + dxLogical)));
      let nextY = Math.max(-maxOffY, Math.min(maxOffY, Math.round(drag.startOffY + dyLogical)));
      let snappedX = false;
      let snappedY = false;
      const snapThreshold = Math.min(18, Math.max(4, Math.round(6 / Math.max(0.25, effectiveScale))));
      const cardCenterX = layout.ox + layout.tw / 2;
      const cardCenterY = layout.oy + layout.th / 2;
      const guideXPct = (cardCenterX / logicalW) * 100;
      const guideYPct = (cardCenterY / logicalH) * 100;
      const prevOff = card.layout?.offsets?.[id] ?? { x: 0, y: 0 };
      if (!shiftKey) {
        const curRect = id === 'title' ? layout.titleRect : layout.elementRects[id];
        const baseCenterX = curRect.x - prevOff.x + curRect.w / 2;
        const baseCenterY = curRect.y - prevOff.y + curRect.h / 2;
        if (Math.abs(baseCenterX + nextX - cardCenterX) <= snapThreshold) {
          nextX = Math.round(cardCenterX - baseCenterX);
          snappedX = true;
        }
        if (Math.abs(baseCenterY + nextY - cardCenterY) <= snapThreshold) {
          nextY = Math.round(cardCenterY - baseCenterY);
          snappedY = true;
        }
      }
      setSnapGuides((prev) =>
        prev.xCenter === snappedX &&
        prev.yCenter === snappedY &&
        prev.xPct === guideXPct &&
        prev.yPct === guideYPct
          ? prev
          : { xCenter: snappedX, yCenter: snappedY, xPct: guideXPct, yPct: guideYPct }
      );
      if (nextX !== prevOff.x || nextY !== prevOff.y) {
        onUpdateLayout(
          (prev) => ({
            ...prev,
            offsets: {
              ...prev.offsets,
              [id]: { x: nextX, y: nextY },
            },
          }),
          `layout:offset:${id}`,
          `Move ${ELEMENT_LABELS[id]}`,
          true
        );
      }
    }
  };
  applyCanvasDragCoordsRef.current = applyCanvasDragCoords;

  const applyCanvasHoverCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas || viewMode !== '2d' || dragRef.current) return;
    const pt = clientToLogical(clientX, clientY, canvas);
    if (!pt) return;
    const hit = hitTestCanvas(pt.lx, pt.ly, false);
    const nextHover = hit
      ? hit.kind === 'element'
        ? hit.id
        : hit.kind === 'overlay'
          ? `overlay:${hit.id}`
          : hit.kind === 'layer'
            ? `layer:${hit.id}`
            : 'artwork'
      : null;
    if (nextHover !== hoverTarget) {
      setHoverTarget(nextHover);
    }
  };
  applyCanvasHoverCoordsRef.current = applyCanvasHoverCoords;

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (viewMode !== '2d') return;
    const drag = dragRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      const distPx = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
      if (distPx >= 4) {
        drag.moved = true;
      }
      if (!drag.moved) return;
      pendingDragMoveRef.current = {
        clientX: e.clientX,
        clientY: e.clientY,
        shiftKey: e.shiftKey,
      };
      if (dragRafRef.current === null) {
        dragRafRef.current = requestAnimationFrame(() => {
          dragRafRef.current = null;
          const pending = pendingDragMoveRef.current;
          pendingDragMoveRef.current = null;
          if (pending && dragRef.current) {
            applyCanvasDragCoordsRef.current(pending.clientX, pending.clientY, pending.shiftKey);
          }
        });
      }
      return;
    }

    pendingHoverPtRef.current = { clientX: e.clientX, clientY: e.clientY };
    if (hoverRafRef.current === null) {
      hoverRafRef.current = requestAnimationFrame(() => {
        hoverRafRef.current = null;
        const pending = pendingHoverPtRef.current;
        pendingHoverPtRef.current = null;
        if (pending) {
          applyCanvasHoverCoordsRef.current(pending.clientX, pending.clientY);
        }
      });
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const tap = touchTapRef.current;
    if (tap && tap.pointerId === e.pointerId) {
      touchTapRef.current = null;
      if (
        e.type === 'pointerup' &&
        Math.hypot(e.clientX - tap.startX, e.clientY - tap.startY) < 8
      ) {
        commitAndCloseInlineEdit(false);
        onSelect(tap.hit);
      }
      return;
    }
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    const pending = pendingDragMoveRef.current;
    pendingDragMoveRef.current = null;
    if (pending && drag.moved) {
      applyCanvasDragCoordsRef.current(pending.clientX, pending.clientY, pending.shiftKey);
    }
    dragRef.current = null;
    setIsDraggingCanvas(false);
    setSnapGuides({ xCenter: false, yCenter: false, xPct: 50, yPct: 50 });
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      /* noop */
    }
    if (drag.moved) {
      onCommitInlineEdit?.();
    }
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (viewMode !== '2d') return;
    const pt = clientToLogical(e.clientX, e.clientY, e.currentTarget);
    if (!pt) return;
    const hit = hitTestCanvas(pt.lx, pt.ly, false);
    if (!hit) return;
    if (hit.kind === 'artwork') {
      if (artMoveMode) {
        const curArtOffset = card.layout.offsets.artBox;
        if (!curArtOffset || (Math.abs(curArtOffset.x) <= 0.01 && Math.abs(curArtOffset.y) <= 0.01)) {
          return;
        }
        onUpdateLayout(
          (prev) => ({
            ...prev,
            offsets: {
              ...prev.offsets,
              artBox: { x: 0, y: 0 },
            },
          }),
          null,
          'Reset Art Box Position'
        );
      } else if (card.artwork.panX !== 0 || card.artwork.panY !== 0) {
        onUpdateArtwork({ panX: 0, panY: 0 }, { discrete: true });
      }
      return;
    }
    if (hit.kind === 'element' && hit.id === 'artBox') {
      const curArtOffset = card.layout.offsets.artBox;
      if (!curArtOffset || (Math.abs(curArtOffset.x) <= 0.01 && Math.abs(curArtOffset.y) <= 0.01)) {
        onSelect(hit);
        return;
      }
      onUpdateLayout(
        (prev) => ({
          ...prev,
          offsets: {
            ...prev.offsets,
            artBox: { x: 0, y: 0 },
          },
        }),
        null,
        'Reset Art Box Position'
      );
      return;
    }
    if (hit.kind === 'element') {
      onSelect(hit);
      if (hit.id !== 'rarity') {
        setInlineEditingId(hit.id);
      }
    }
  };

  const handleToggleFoilType = (type: FoilEffectType) => {
    onFoilLayersChange((prev) => toggleFoilEffectLayer(prev, type), true);
  };

  const anyLayoutOffset =
    hasAnyLayoutAdjustment(card.layout) ||
    card.overlays.some((ov) => Math.abs(ov.x) > 0.01 || Math.abs(ov.y) > 0.01);

  const selectionAnnouncement = !selection
    ? ''
    : selection.kind === 'artwork'
      ? `Selected ${artMoveMode ? 'Art Box' : 'Artwork'}`
      : selection.kind === 'element'
        ? `Selected ${ELEMENT_LABELS[selection.id]}`
        : selection.kind === 'layer'
          ? `Selected ${selection.id === 'background' ? 'Background' : 'Frame & Border'} Layer`
          : `Selected overlay ${card.overlays.find((o) => o.id === selection.id)?.name ?? ''}`;

  const safeMmDisplay = Number((spec.safePx / (300 / 25.4)).toFixed(1));

  return (
    <main className={`flex-1 min-w-0 bg-drafting-grid flex flex-col overflow-hidden relative ${className}`}>
      <div
        id={panelId}
        role={panelRole}
        aria-labelledby={panelLabelledBy}
        className="flex-1 min-h-0 flex flex-col overflow-hidden relative"
      >
      <div role="status" aria-live="polite" className="sr-only">
        {selectionAnnouncement}
      </div>
      {/* Stage Sub-Toolbar: Solid #FFFFFF Neo-Brutalist strip */}
      <div className="shrink-0 bg-white border-b-[3px] border-black px-2 sm:px-3 py-1 flex flex-wrap items-center justify-between gap-1 xl:gap-1.5 z-10">
        {viewMode === '2d' ? (
          <StageToolbar2D
            cardFormat={card.format}
            spec={spec}
            zoomMode={zoomMode}
            fitViewPct={fitViewPct}
            currentViewPct={currentViewPct}
            minStageZoom={MIN_STAGE_ZOOM}
            maxStageZoom={MAX_STAGE_ZOOM}
            anyLayoutOffset={anyLayoutOffset}
            savedLabel={savedLabel}
            textOverflowed={textOverflowed}
            truncatedFields={truncatedFields}
            exportDims={exportDims}
            isExporting={isExporting}
            onZoomChange={onZoomChange}
            onResetPositionsOnly={onResetPositionsOnly}
            onRestoreCanvasFocus={handleRestoreCanvasFocus}
            onExportWebp={onExportWebp}
            onCopyPng={onCopyPng}
          />
        ) : (
          <StageToolbar3D
            foilLayers={foilLayers}
            activeFoilCount={activeFoilCount}
            foilColorsOpen={foilColorsOpen}
            foilColorsButtonRef={foilColorsButtonRef}
            autoOrbit={autoOrbit}
            prefersReducedMotion={prefersReducedMotion}
            effectiveAutoOrbit={effectiveAutoOrbit}
            tiltLocked={tiltLocked}
            isExporting={isExporting}
            videoExportProgress={videoExportProgress}
            hasFoilWebmExporter={Boolean(onExportFoilWebm)}
            onClearFoilLayers={() =>
              onFoilLayersChange((prev) => prev.map((l) => ({ ...l, enabled: false })), true)
            }
            onToggleFoilType={handleToggleFoilType}
            onToggleFoilColorsOpen={() => setFoilColorsOpen((v) => !v)}
            onToggleAutoOrbit={onToggleAutoOrbit}
            onToggleTiltLock={() => {
              if (effectiveAutoOrbit) onToggleAutoOrbit();
              if (!tiltLocked && tiltRef.current.rx === 0 && tiltRef.current.ry === 0) {
                const t = lastActiveTiltRef.current;
                applyTiltDom(t.rx, t.ry, t.lx, t.ly);
              }
              setTiltLocked((v) => !v);
            }}
            onResetTiltAngle={() => {
              if (effectiveAutoOrbit) onToggleAutoOrbit();
              setTiltLocked(false);
              lastActiveTiltRef.current = { rx: 0, ry: 0, lx: 50, ly: 50 };
              applyTiltDom(0, 0, 50, 50);
            }}
            onTriggerSnapshot={() => {
              const hasLiveTilt =
                Math.abs(tiltRef.current.rx) > 0.2 || Math.abs(tiltRef.current.ry) > 0.2;
              const snapshotTilt =
                prefersReducedMotion && !tiltLocked && !effectiveAutoOrbit
                  ? { rx: 0, ry: 0, lx: 50, ly: 50 }
                  : tiltLocked || effectiveAutoOrbit || hasLiveTilt
                    ? tiltRef.current
                    : { rx: -8, ry: 12, lx: 62, ly: 64 };
              onSnapshotFoilPng(snapshotTilt);
            }}
            onExportFoilWebm={onExportFoilWebm}
          />
        )}
      </div>

      {/* Main Scrollable Drafting Workspace — uses m-auto child so high zoom never clips top/left */}
      <div className="flex-1 min-h-0 relative flex flex-col overflow-hidden">
      <div
        ref={stageRef}
        onPointerDown={(e) => {
          backdropPointerDownRef.current = e.target === e.currentTarget;
        }}
        onClick={(e) => {
          const shouldClear = e.target === e.currentTarget && backdropPointerDownRef.current;
          backdropPointerDownRef.current = false;
          if (shouldClear) {
            commitAndCloseInlineEdit(false);
            onSelect(null);
          }
        }}
        className="flex-1 overflow-auto nb-scroll flex p-3 sm:p-6 pb-12 sm:pb-12 relative"
      >
        <div
          onPointerDown={(e) => {
            backdropPointerDownRef.current = e.target === e.currentTarget;
          }}
          onClick={(e) => {
            const shouldClear = e.target === e.currentTarget && backdropPointerDownRef.current;
            backdropPointerDownRef.current = false;
            if (shouldClear) {
              commitAndCloseInlineEdit(false);
              onSelect(null);
            }
          }}
          className="m-auto flex flex-col items-center shrink-0"
        >
          {/* Print Guide Legend (only shown in 2D EDIT mode when GUIDES is ON) */}
          {viewMode === '2d' && showGuides && (
            <div
              data-testid="guides-legend"
              style={{
                maxWidth:
                  stageSize.width > 0
                    ? `${Math.max(240, Math.min(560, Math.round(stageSize.width - 32)))}px`
                    : 'min(88vw, 560px)',
              }}
              className="mb-3 bg-white border-2 border-black shadow-[3px_3px_0_0_#000] px-2.5 py-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10px] font-bold uppercase z-10"
            >
              {previewHasBleed && (
                <span className="flex items-center gap-1.5">
                  <span className="w-4 h-0 border-t-2 border-dashed border-[#EF4444] inline-block" />
                  BLEED (+{spec.bleedMm}MM · {spec.bleedPresetLabel.toUpperCase()})
                </span>
              )}
              <span className="flex items-center gap-1.5">
                <span className="w-4 h-0 border-t-2 border-solid border-black inline-block" />
                TRIM ({spec.dimensionsMm})
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-4 h-0 border-t-2 border-dashed border-[#06B6D4] inline-block" />
                SAFE (-{safeMmDisplay}MM)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-4 h-0 border-t-2 border-dashed border-[#A855F7] inline-block" />
                DIE-CUT (R={spec.cornerRadiusMm}MM)
              </span>
              {showCornerMask && (
                <span className="bg-[#FF2E93] border-2 border-black px-1.5 py-0.5 text-[10px] text-black">
                  CORNER MASK ON
                </span>
              )}
              {!includeBleed && (
                <span className="bg-[#FFE600] border-2 border-black px-1.5 py-0.5 text-[10px] text-black">
                  0MM BLEED · CLIPPED TO SAFE AREA
                </span>
              )}
            </div>
          )}

          {/* Card Canvas Container (uses outline instead of border so canvas keeps exact displayW x displayH) */}
          <div
            className={
              viewMode === '3d' ? 'foil-stage py-4 px-2 sm:px-8 max-w-full flex justify-center' : 'relative'
            }
            style={{
              touchAction:
                viewMode === '3d' ? (effectiveAutoOrbit || tiltLocked ? 'pan-y' : 'none') : undefined,
            }}
            onPointerDown={(e) => {
              pointer3DStartRef.current = { x: e.clientX, y: e.clientY };
              handle3DPointerMove(e);
            }}
            onPointerMove={handle3DPointerMove}
            onPointerLeave={handle3DPointerLeave}
            onClick={(e) => {
              if (viewMode !== '3d' || effectiveAutoOrbit) return;
              if (performance.now() - popoverDismissedAtRef.current < 400) return;
              const start = pointer3DStartRef.current;
              pointer3DStartRef.current = null;
              if (
                !start ||
                Math.hypot(e.clientX - start.x, e.clientY - start.y) <= 6
              ) {
                setTiltLocked((v) => !v);
              }
            }}
          >
            <div
              ref={cardWrapperRef}
              data-testid="card-stage-wrapper"
              data-view-mode={viewMode}
              data-foil-mode={card.style.foilMode}
              className={
                viewMode === '3d'
                  ? 'foil-card-wrapper relative outline outline-[3px] outline-black bg-black'
                  : showGuides
                    ? 'relative shadow-[8px_8px_0_0_#000] bg-white'
                    : 'relative outline outline-[3px] outline-black shadow-[8px_8px_0_0_#000] bg-black'
              }
              style={{
                width: `${displayW}px`,
                height: `${displayH}px`,
                transition:
                  viewMode === '3d' && !effectiveAutoOrbit ? 'transform 90ms linear' : undefined,
              }}
            >
              {/* Deterministic Live HTML5 Canvas 2D */}
              <canvas
                ref={canvasRef}
                tabIndex={viewMode === '2d' ? 0 : -1}
                aria-label="Card design canvas"
                data-testid="card-canvas"
                data-format={card.format}
                data-preset={card.preset}
                data-bleed={String(previewHasBleed)}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerCancel={handleCanvasPointerUp}
                onLostPointerCapture={handleCanvasPointerUp}
                onPointerLeave={() => {
                  if (hoverRafRef.current !== null) {
                    cancelAnimationFrame(hoverRafRef.current);
                    hoverRafRef.current = null;
                  }
                  pendingHoverPtRef.current = null;
                  setHoverTarget(null);
                }}
                onBlur={() => keydownStateRef.current.onCommitInlineEdit?.()}
                onDoubleClick={handleCanvasDoubleClick}
                title={
                  viewMode === '2d' && hoverTarget
                    ? hoverTarget === 'artwork'
                      ? artMoveMode
                        ? 'Drag to move art frame'
                        : 'Drag to pan artwork · Double-click to center'
                      : hoverTarget === 'artBox'
                        ? 'Drag to move art box · Double-click to reset position'
                        : hoverTarget === 'rarity' || hoverTarget.startsWith('overlay:')
                          ? 'Click & drag to move'
                          : 'Click & drag to move · Double-click to edit'
                    : undefined
                }
                style={{
                  touchAction:
                    viewMode !== '2d'
                      ? 'auto'
                      : hasVisibleSelection || isDraggingCanvas
                        ? 'none'
                        : 'pan-x pan-y',
                }}
                className={`block w-full h-full ${
                  viewMode === '2d'
                    ? isDraggingCanvas
                      ? 'cursor-grabbing'
                      : hoverTarget
                        ? 'cursor-move'
                        : ''
                    : ''
                }`}
              />

              {/* Direct Canvas Selection & Inline Editing Overlay (2D EDIT only) */}
              {viewMode === '2d' && (
                <CanvasInteractionOverlay
                  card={card}
                  layout={layout}
                  logicalW={logicalW}
                  logicalH={logicalH}
                  selection={selection}
                  inlineEditingId={inlineEditingId}
                  artMoveMode={artMoveMode}
                  failedIconKeys={failedIconKeys}
                  clipToSafeArea={!previewHasBleed}
                  safeInsetPct={safeInsetPct}
                  snapGuides={snapGuides}
                  overlayRects={overlayRects}
                  onSelect={onSelect}
                  onStartInlineEdit={setInlineEditingId}
                  onStopInlineEdit={handleStopInlineEditCallback}
                  onCommitInlineEdit={onCommitInlineEdit}
                  onCancelInlineEdit={onCancelInlineEdit}
                  onCancelTransform={onCancelTransform}
                  cancelInlineEditRef={inlineCancelRef}
                  cancelDragRef={cancelOverlayDragRef}
                  onToggleArtMoveMode={handleToggleArtMoveModeCallback}
                  onUpdateContent={onUpdateContent}
                  onUpdateArtwork={onUpdateArtwork}
                  onUpdateLayout={onUpdateLayout}
                  onUpdateBodyAlign={onUpdateBodyAlign}
                  onResetElementTransform={handleResetElementTransformCallback}
                  onUpdateOverlay={onUpdateOverlay}
                  onMoveOverlay={onMoveOverlay}
                  onDeleteOverlay={onDeleteOverlay}
                  onDuplicateOverlay={onDuplicateOverlay}
                  onToggleLayer={onToggleLayer}
                  onMoveLayer={onMoveLayer}
                  onRestoreCanvasFocus={handleRestoreCanvasFocus}
                />
              )}

              {/* 2D Visual Print Guides Overlay (NEVER baked into PNG export) */}
              {viewMode === '2d' && showGuides && (
                <PrintGuidesOverlay
                  previewHasBleed={previewHasBleed}
                  bleedInsetX={bleedInsetX}
                  bleedInsetY={bleedInsetY}
                  safeInsetX={safeInsetX}
                  safeInsetY={safeInsetY}
                  spec={spec}
                />
              )}

              {/* Non-exported Rounded-Corner Cut Mask Preview (2D Stage Only) */}
              {viewMode === '2d' && showCornerMask && (
                <CornerCutMaskOverlay
                  trimOffsetX={trimOffsetX}
                  trimOffsetY={trimOffsetY}
                  spec={spec}
                  logicalW={logicalW}
                  logicalH={logicalH}
                />
              )}

              {/* Stacked 3D Foil & Sparkle Overlays (strictly inside 3D preview mode) */}
              {viewMode === '3d' &&
                foilLayers
                  .filter((l) => l.enabled)
                  .map((layer) => (
                    <div
                      key={layer.id}
                      data-testid="foil-shader-overlay"
                      data-foil-type={layer.type}
                      className="foil-overlay"
                      style={buildFoilOverlayCssStyle(layer)}
                    />
                  ))}
            </div>
          </div>

          {/* Stage Helper Hint */}
          {viewMode === '3d' ? (
            <p
              data-testid="stage-hint"
              className="mt-3 mb-8 max-w-[min(92vw,560px)] whitespace-normal text-center bg-white border-2 border-black px-2.5 py-1 text-[10px] font-bold uppercase shadow-[2px_2px_0_0_#000]"
            >
              {effectiveAutoOrbit
                ? 'AUTO-ORBIT ACTIVE — READY FOR CLEAN GIF / VIDEO CAPTURE'
                : tiltLocked
                  ? 'TILT LOCKED — CLICK CARD TO UNLOCK · SCROLL NORMALLY'
                  : prefersReducedMotion
                    ? 'REDUCED MOTION ACTIVE — MOVE POINTER OVER CARD TO INSPECT FOIL'
                    : 'MOVE CURSOR OVER CARD TO INSPECT FOIL · CLICK CARD TO LOCK ANGLE'}
            </p>
          ) : (
            <p
              data-testid="stage-hint"
              className="mt-2.5 mb-8 max-w-[min(92vw,100%)] whitespace-normal text-center text-[10px] font-bold uppercase text-black leading-relaxed"
            >
              <span className="sm:hidden">TAP ELEMENT TO EDIT · DRAG TO MOVE</span>
              <span className="hidden sm:inline">
                CLICK ELEMENT TO EDIT · DRAG TO MOVE · CTRL+WHEEL ZOOM ·{' '}
                <span className="whitespace-nowrap">[ / ] CYCLE</span>
              </span>
            </p>
          )}
        </div>
      </div>
      {showQuickStart && onExpandQuickStart && onDismissQuickStart && (
        <QuickStartCard
          expanded={quickStartExpanded}
          onExpand={onExpandQuickStart}
          onDismiss={onDismissQuickStart}
        />
      )}
      </div>

      {viewMode === '3d' && foilColorsOpen && (
        <div
          ref={foilPopoverRef}
          id="foil-colors-popover"
          role="dialog"
          aria-label="Foil colors and intensity"
          data-foil-popover
          style={{
            top: `${foilPopoverPos.top}px`,
            left: `${foilPopoverPos.left}px`,
            maxHeight: `min(380px, calc(100vh - ${foilPopoverPos.top + 16}px))`,
          }}
          className="fixed w-[340px] max-w-[calc(100vw-16px)] overflow-y-auto nb-scroll bg-white border-[3px] border-black shadow-[6px_6px_0_0_#000] p-2.5 z-40"
        >
          <FoilControlsPanel
            foilLayers={foilLayers}
            onChange={onFoilLayersChange}
            onCommitInlineEdit={onCommitInlineEdit}
            embeddedInPopover
            onClose={() => {
              onCommitInlineEdit?.();
              setFoilColorsOpen(false);
              requestAnimationFrame(() => foilColorsButtonRef.current?.focus());
            }}
          />
        </div>
      )}
      </div>
    </main>
  );
});
