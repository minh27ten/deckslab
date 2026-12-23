import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { computeStatPillBaseY, getElementResizeBounds } from '../core/cardLayout';
import {
  canMoveOverlay,
  getLayerIdForElement,
  getOverlayStackPosition,
  RESIZABLE_ELEMENT_IDS,
} from '../core/presets';
import {
  clampMediaScale,
  computeRotatedAABB,
  normalizeRotationDeg,
} from '../core/transformUtils';
import type {
  ArtworkConfig,
  CanvasSelection,
  CardContentConfig,
  CardLayoutOverrides,
  CardState,
  DraggableElementId,
  ImageOverlayLayer,
  LayerId,
  LayoutMetrics,
  Rect,
  ResizableElementId,
  TextAlign,
} from '../core/types';
import { CanvasFloatingToolbar } from './stage/CanvasFloatingToolbar';
import { CanvasInlineEditor } from './stage/CanvasInlineEditor';
import {
  type HandleDir,
  HANDLE_DIRS,
  getHandleAxisSigns,
  getHandleCursorClass,
  getHandlePosClass,
} from './stage/handleGeometry';

interface CanvasInteractionOverlayProps {
  card: CardState;
  layout: LayoutMetrics;
  logicalW: number;
  logicalH: number;
  selection: CanvasSelection;
  inlineEditingId: DraggableElementId | null;
  artMoveMode: boolean;
  failedIconKeys?: ReadonlySet<string>;
  clipToSafeArea?: boolean;
  safeInsetPct?: { x: number; y: number };
  snapGuides?: { xCenter: boolean; yCenter: boolean; xPct?: number; yPct?: number };
  overlayRects: Record<string, Rect>;
  onSelect: (sel: CanvasSelection) => void;
  onStartInlineEdit: (id: DraggableElementId) => void;
  onStopInlineEdit: () => void;
  onCommitInlineEdit?: () => void;
  onCancelInlineEdit?: (coalesceKey: string, snapshot: Partial<CardContentConfig>) => void;
  onCancelTransform?: (
    coalesceKey: string,
    fallbackUpdater?: (card: CardState) => CardState
  ) => void;
  cancelInlineEditRef?: React.MutableRefObject<(() => void) | null>;
  cancelDragRef?: React.MutableRefObject<(() => boolean) | null>;
  onToggleArtMoveMode: () => void;
  onUpdateContent: (
    patch: Partial<CardContentConfig>,
    options?: { forceSnapshot?: boolean; coalesceKey?: string | null }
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
  onResetElementTransform: (id: DraggableElementId) => void;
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
  onRestoreCanvasFocus?: () => void;
}

const ELEMENT_LABELS: Record<DraggableElementId, string> = {
  artBox: 'ART BOX',
  title: 'TITLE',
  subtitle: 'SUBTITLE',
  cost: 'COST',
  rarity: 'RARITY',
  body: 'BODY TEXT',
  statLeft: 'STAT LEFT',
  statRight: 'STAT RIGHT',
  footer: 'FOOTER',
};

export const CanvasInteractionOverlay = memo(function CanvasInteractionOverlay({
  card,
  layout,
  logicalW,
  logicalH,
  selection,
  inlineEditingId,
  artMoveMode,
  failedIconKeys,
  clipToSafeArea = false,
  safeInsetPct,
  snapGuides,
  overlayRects,
  onSelect,
  onStartInlineEdit,
  onStopInlineEdit,
  onCommitInlineEdit,
  onCancelInlineEdit,
  onCancelTransform,
  cancelInlineEditRef,
  cancelDragRef,
  onToggleArtMoveMode,
  onUpdateContent,
  onUpdateArtwork,
  onUpdateLayout,
  onUpdateBodyAlign,
  onResetElementTransform,
  onUpdateOverlay,
  onMoveOverlay,
  onDeleteOverlay,
  onDuplicateOverlay,
  onToggleLayer,
  onMoveLayer,
  onRestoreCanvasFocus,
}: CanvasInteractionOverlayProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [toolbarShiftPx, setToolbarShiftPx] = useState(0);
  const [toolbarMaxWidthPx, setToolbarMaxWidthPx] = useState(520);
  const toolbarShiftRef = useRef(0);
  toolbarShiftRef.current = toolbarShiftPx;
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const dragMoveRafRef = useRef<number | null>(null);
  const pendingDragMoveRef = useRef<{
    apply: (clientX: number, clientY: number, shiftKey: boolean) => void;
    x: number;
    y: number;
    s: boolean;
  } | null>(null);
  const lastHandledMoveEvRef = useRef<Event | null>(null);
  const clearPendingDragMove = () => {
    if (dragMoveRafRef.current !== null) {
      cancelAnimationFrame(dragMoveRafRef.current);
      dragMoveRafRef.current = null;
    }
    pendingDragMoveRef.current = null;
  };
  const flushPendingDragMove = () => {
    const pending = pendingDragMoveRef.current;
    clearPendingDragMove();
    if (pending) {
      pending.apply(pending.x, pending.y, pending.s);
    }
  };
  const scheduleDragMove = (
    apply: (clientX: number, clientY: number, shiftKey: boolean) => void,
    clientX: number,
    clientY: number,
    shiftKey: boolean
  ) => {
    pendingDragMoveRef.current = { apply, x: clientX, y: clientY, s: shiftKey };
    if (dragMoveRafRef.current !== null) return;
    dragMoveRafRef.current = requestAnimationFrame(() => {
      dragMoveRafRef.current = null;
      const pending = pendingDragMoveRef.current;
      pendingDragMoveRef.current = null;
      if (pending) {
        pending.apply(pending.x, pending.y, pending.s);
      }
    });
  };
  const latestCardRef = useRef(card);
  latestCardRef.current = card;
  const latestLayoutRef = useRef(layout);
  latestLayoutRef.current = layout;
  const latestLogicalSizeRef = useRef({ logicalW, logicalH });
  latestLogicalSizeRef.current = { logicalW, logicalH };
  const onCommitInlineEditRef = useRef(onCommitInlineEdit);
  onCommitInlineEditRef.current = onCommitInlineEdit;
  const onCancelTransformRef = useRef(onCancelTransform);
  onCancelTransformRef.current = onCancelTransform;
  const onUpdateOverlayRef = useRef(onUpdateOverlay);
  onUpdateOverlayRef.current = onUpdateOverlay;
  const onUpdateArtworkRef = useRef(onUpdateArtwork);
  onUpdateArtworkRef.current = onUpdateArtwork;
  const onUpdateLayoutRef = useRef(onUpdateLayout);
  onUpdateLayoutRef.current = onUpdateLayout;
  const resizeDragRef = useRef<{
    id: ResizableElementId;
    dir: HandleDir;
    pointerId: number;
    captureTarget?: HTMLButtonElement | null;
    startX: number;
    startY: number;
    startDw: number;
    startDh: number;
    startOffX: number;
    startOffY: number;
    bounds: { minDw: number; maxDw: number; minDh: number; maxDh: number };
    moved: boolean;
  } | null>(null);
  const overlayScaleDragRef = useRef<{
    id: string;
    dir: HandleDir;
    pointerId: number;
    captureTarget?: HTMLButtonElement | null;
    startX: number;
    startY: number;
    startRectW: number;
    startRectH: number;
    baseW: number;
    baseH: number;
    startScale: number;
    startScaleX: number;
    startScaleY: number;
    rotationDeg: number;
    moved: boolean;
  } | null>(null);
  const artworkScaleDragRef = useRef<{
    dir: HandleDir;
    pointerId: number;
    captureTarget?: HTMLButtonElement | null;
    startX: number;
    startY: number;
    startRectW: number;
    startRectH: number;
    startScaleX: number;
    startScaleY: number;
    startZoom: number;
    moved: boolean;
  } | null>(null);
  const cancelActiveHandleDragRef = useRef<() => boolean>(() => false);
  cancelActiveHandleDragRef.current = () => {
    clearPendingDragMove();
    const artDrag = artworkScaleDragRef.current;
    if (artDrag) {
      artworkScaleDragRef.current = null;
      dragCleanupRef.current?.();
      try {
        if (artDrag.captureTarget?.hasPointerCapture?.(artDrag.pointerId)) {
          artDrag.captureTarget.releasePointerCapture(artDrag.pointerId);
        }
      } catch {
        /* noop */
      }
      if (!artDrag.moved) return true;
      if (onCancelTransformRef.current) {
        onCancelTransformRef.current('artwork:scale', (c) => ({
          ...c,
          artwork: {
            ...c.artwork,
            scaleX: artDrag.startScaleX,
            scaleY: artDrag.startScaleY,
            zoom: artDrag.startZoom,
          },
        }));
      } else {
        onUpdateArtworkRef.current(
          {
            scaleX: artDrag.startScaleX,
            scaleY: artDrag.startScaleY,
            zoom: artDrag.startZoom,
          },
          { discrete: true }
        );
      }
      return true;
    }
    const ovDrag = overlayScaleDragRef.current;
    if (ovDrag) {
      overlayScaleDragRef.current = null;
      dragCleanupRef.current?.();
      try {
        if (ovDrag.captureTarget?.hasPointerCapture?.(ovDrag.pointerId)) {
          ovDrag.captureTarget.releasePointerCapture(ovDrag.pointerId);
        }
      } catch {
        /* noop */
      }
      if (!ovDrag.moved) {
        return true;
      }
      if (onCancelTransformRef.current) {
        onCancelTransformRef.current(`overlay:scale:${ovDrag.id}`, (c) => ({
          ...c,
          overlays: c.overlays.map((o) =>
            o.id === ovDrag.id
              ? {
                  ...o,
                  scale: ovDrag.startScale,
                  scaleX: ovDrag.startScaleX,
                  scaleY: ovDrag.startScaleY,
                }
              : o
          ),
        }));
      } else {
        onUpdateOverlayRef.current(
          ovDrag.id,
          {
            scale: ovDrag.startScale,
            scaleX: ovDrag.startScaleX,
            scaleY: ovDrag.startScaleY,
          },
          { discrete: true }
        );
      }
      return true;
    }
    const rDrag = resizeDragRef.current;
    if (rDrag) {
      resizeDragRef.current = null;
      dragCleanupRef.current?.();
      try {
        if (rDrag.captureTarget?.hasPointerCapture?.(rDrag.pointerId)) {
          rDrag.captureTarget.releasePointerCapture(rDrag.pointerId);
        }
      } catch {
        /* noop */
      }
      if (!rDrag.moved) {
        return true;
      }
      if (onCancelTransformRef.current) {
        onCancelTransformRef.current(`layout:size:${rDrag.id}`, (c) => ({
          ...c,
          layout: {
            ...c.layout,
            offsets: {
              ...(c.layout.offsets ?? {}),
              [rDrag.id]: { x: rDrag.startOffX, y: rDrag.startOffY },
            },
            sizeDeltas: {
              ...(c.layout.sizeDeltas ?? {}),
              [rDrag.id]: { dw: rDrag.startDw, dh: rDrag.startDh },
            },
          },
        }));
      } else {
        onUpdateLayoutRef.current(
          (prev) => ({
            ...prev,
            offsets: {
              ...(prev.offsets ?? {}),
              [rDrag.id]: { x: rDrag.startOffX, y: rDrag.startOffY },
            },
            sizeDeltas: {
              ...(prev.sizeDeltas ?? {}),
              [rDrag.id]: { dw: rDrag.startDw, dh: rDrag.startDh },
            },
          }),
          null,
          'Cancel Resize'
        );
      }
      return true;
    }
    return false;
  };
  useEffect(() => {
    if (!cancelDragRef) return;
    cancelDragRef.current = () => cancelActiveHandleDragRef.current();
    return () => {
      cancelDragRef.current = null;
    };
  }, [cancelDragRef]);
  useEffect(() => {
    return () => {
      clearPendingDragMove();
      dragCleanupRef.current?.();
    };
  }, []);

  let activeRect: Rect | null = null;
  let badgeText = '';

  if (selection?.kind === 'artwork') {
    activeRect = layout.artRect;
    badgeText = artMoveMode ? 'ART BOX' : 'ARTWORK';
  } else if (selection?.kind === 'overlay') {
    activeRect = overlayRects[selection.id] ?? null;
    const ov = card.overlays.find((o) => o.id === selection.id);
    badgeText = ov ? `IMG: ${ov.name.slice(0, 14).toUpperCase()}` : 'OVERLAY';
  } else if (selection?.kind === 'element') {
    activeRect = layout.elementRects[selection.id];
    badgeText = ELEMENT_LABELS[selection.id];
  } else if (selection?.kind === 'layer') {
    activeRect = { x: layout.ox, y: layout.oy, w: layout.tw, h: layout.th };
    badgeText = selection.id === 'background' ? 'BACKGROUND' : 'FRAME & BORDER';
  }

  const selectedOverlay =
    selection?.kind === 'overlay'
      ? card.overlays.find((o) => o.id === selection.id) ?? null
      : null;
  const selectedElementId = selection?.kind === 'element' ? selection.id : null;
  const targetSelectionLayerId: LayerId | null =
    selection?.kind === 'artwork'
      ? 'artwork'
      : selection?.kind === 'layer'
        ? selection.id
        : selection?.kind === 'element'
          ? getLayerIdForElement(selection.id, card.preset)
          : null;
  const targetSelectionLayerVisible = targetSelectionLayerId
    ? card.layers.find((l) => l.id === targetSelectionLayerId)?.visible ?? true
    : true;
  const hasActiveSelection = Boolean(
    selection &&
      activeRect &&
      !(selection.kind === 'overlay' && !selectedOverlay?.visible) &&
      targetSelectionLayerVisible
  );

  const pctLeft = activeRect ? (activeRect.x / logicalW) * 100 : 0;
  const pctTop = activeRect ? (activeRect.y / logicalH) * 100 : 0;
  const pctW = activeRect ? (activeRect.w / logicalW) * 100 : 0;
  const pctH = activeRect ? (activeRect.h / logicalH) * 100 : 0;

  const toolbarRefRect = activeRect
    ? selectedOverlay
      ? computeRotatedAABB(activeRect, selectedOverlay.rotation)
      : activeRect
    : null;
  const toolbarPctTop = toolbarRefRect ? (toolbarRefRect.y / logicalH) * 100 : 0;
  const toolbarPctH = toolbarRefRect ? (toolbarRefRect.h / logicalH) * 100 : 0;
  const toolbarPctCenter = toolbarRefRect
    ? ((toolbarRefRect.x + toolbarRefRect.w * 0.5) / logicalW) * 100
    : 50;
  const showToolbarBelow = toolbarPctTop < 22;
  const horizontalAnchor: 'left' | 'center' | 'right' =
    toolbarPctCenter < 35 ? 'left' : toolbarPctCenter > 65 ? 'right' : 'center';
  const toolbarDesktopAnchorClass =
    horizontalAnchor === 'left'
      ? 'sm:left-0 sm:right-auto sm:translate-x-0'
      : horizontalAnchor === 'right'
        ? 'sm:left-auto sm:right-0 sm:translate-x-0'
        : 'sm:left-1/2 sm:right-auto sm:-translate-x-1/2';

  const scheduleToolbarRecomputeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const tb = toolbarRef.current;
    if (!hasActiveSelection || !tb || (inlineEditingId && inlineEditingId === selectedElementId)) {
      scheduleToolbarRecomputeRef.current = null;
      setToolbarShiftPx((prev) => (prev === 0 ? prev : 0));
      return;
    }
    const stageEl = overlayRef.current?.closest('main') ?? null;
    let raf = 0;
    const recomputeShift = () => {
      const node = toolbarRef.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      const baseLeft = rect.left - toolbarShiftRef.current;
      const baseRight = rect.right - toolbarShiftRef.current;
      const stageRect = stageEl?.getBoundingClientRect();
      const mainWidth = stageRect ? stageRect.width : window.innerWidth;
      const nextMaxW = Math.max(220, Math.min(520, Math.floor(mainWidth - 16)));
      setToolbarMaxWidthPx((prev) => (prev === nextMaxW ? prev : nextMaxW));
      const minX = stageRect ? Math.max(8, stageRect.left + 8) : 8;
      const maxX = stageRect
        ? Math.min(window.innerWidth - 8, stageRect.right - 8)
        : window.innerWidth - 8;
      let nextShift = 0;
      if (baseLeft < minX) {
        nextShift = Math.round(minX - baseLeft);
      } else if (baseRight > maxX) {
        nextShift = Math.round(maxX - baseRight);
      }
      setToolbarShiftPx((prev) => (Math.abs(prev - nextShift) > 1 ? nextShift : prev));
    };
    const scheduleRecompute = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(recomputeShift);
    };
    scheduleToolbarRecomputeRef.current = scheduleRecompute;
    recomputeShift();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleRecompute) : null;
    ro?.observe(tb);
    if (overlayRef.current) ro?.observe(overlayRef.current);
    if (stageEl) ro?.observe(stageEl);
    window.addEventListener('resize', scheduleRecompute);
    stageEl?.addEventListener('scroll', scheduleRecompute, true);
    return () => {
      scheduleToolbarRecomputeRef.current = null;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', scheduleRecompute);
      stageEl?.removeEventListener('scroll', scheduleRecompute, true);
    };
  }, [hasActiveSelection, inlineEditingId, selectedElementId]);

  useLayoutEffect(() => {
    if (!hasActiveSelection || (inlineEditingId && inlineEditingId === selectedElementId)) return;
    scheduleToolbarRecomputeRef.current?.();
  }, [
    hasActiveSelection,
    inlineEditingId,
    selectedElementId,
    pctLeft,
    pctTop,
    pctW,
    toolbarPctTop,
    horizontalAnchor,
    logicalW,
    logicalH,
    artMoveMode,
    badgeText,
    card.layout,
  ]);

  useEffect(() => {
    return () => {
      const hadActiveDrag = Boolean(
        resizeDragRef.current || overlayScaleDragRef.current || artworkScaleDragRef.current
      );
      resizeDragRef.current = null;
      overlayScaleDragRef.current = null;
      artworkScaleDragRef.current = null;
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
      if (hadActiveDrag) {
        onCommitInlineEditRef.current?.();
      }
    };
  }, [selection, inlineEditingId]);

  if (!selection || !hasActiveSelection || !activeRect) {
    return snapGuides && (snapGuides.xCenter || snapGuides.yCenter) ? (
      <div className="pointer-events-none absolute inset-0 z-20">
        {snapGuides.xCenter && (
          <div
            style={{ left: `${snapGuides.xPct ?? 50}%` }}
            className="absolute top-0 bottom-0 -translate-x-1/2 border-l-2 border-dashed border-[#06B6D4]"
          />
        )}
        {snapGuides.yCenter && (
          <div
            style={{ top: `${snapGuides.yPct ?? 50}%` }}
            className="absolute left-0 right-0 -translate-y-1/2 border-t-2 border-dashed border-[#06B6D4]"
          />
        )}
      </div>
    ) : null;
  }

  const transformTargetId: DraggableElementId | null =
    selection.kind === 'artwork' && artMoveMode ? 'artBox' : selectedElementId;
  const elementOffset = transformTargetId
    ? card.layout?.offsets?.[transformTargetId]
    : undefined;
  const resizableId: ResizableElementId | null =
    selection.kind === 'artwork' && artMoveMode
      ? 'artBox'
      : selectedElementId &&
          (RESIZABLE_ELEMENT_IDS as readonly string[]).includes(selectedElementId)
        ? (selectedElementId as ResizableElementId)
        : null;
  const isArtworkFreeScale = selection.kind === 'artwork' && !artMoveMode;
  const sizeDelta = resizableId ? card.layout?.sizeDeltas?.[resizableId] : undefined;
  const hasOffset = Boolean(
    elementOffset && (Math.abs(elementOffset.x) > 0 || Math.abs(elementOffset.y) > 0)
  );
  const hasSizeDelta = Boolean(
    sizeDelta && (Math.abs(sizeDelta.dw) > 0 || Math.abs(sizeDelta.dh) > 0)
  );
  const centerOffsetX = (() => {
    if (!transformTargetId || selection.kind === 'overlay') return 0;
    const curRect =
      transformTargetId === 'title' ? layout.titleRect : layout.elementRects[transformTargetId];
    if (!curRect) return 0;
    const curOffX = elementOffset?.x ?? 0;
    const baseCenterX = curRect.x - curOffX + curRect.w * 0.5;
    return Math.round(layout.ox + layout.tw * 0.5 - baseCenterX);
  })();
  const hasHorizontalOffset = Boolean(
    transformTargetId && Math.abs((elementOffset?.x ?? 0) - centerOffsetX) > 1
  );

  const targetElementLayerId: LayerId | null =
    selection.kind === 'artwork'
      ? 'artwork'
      : selection.kind === 'layer'
        ? selection.id
        : selectedElementId
          ? getLayerIdForElement(selectedElementId, card.preset)
          : null;
  const targetElementLayerIdx = targetElementLayerId
    ? card.layers.findIndex((l) => l.id === targetElementLayerId)
    : -1;
  const targetElementLayer =
    targetElementLayerIdx !== -1 ? card.layers[targetElementLayerIdx] : null;
  const canMoveElementLayerFwd =
    targetElementLayerIdx !== -1 && targetElementLayerIdx < card.layers.length - 1;
  const canMoveElementLayerBwd = targetElementLayerIdx > 0;

  const overlayStackPos = selectedOverlay
    ? getOverlayStackPosition(card.overlays, card.layers, selectedOverlay.id)
    : null;
  const overlayBaseLayer = overlayStackPos?.baseLayer ?? card.layers.length;
  const overlayMaxLayer = overlayStackPos?.maxLayer ?? card.layers.length;
  const overlayLayerLabel = overlayStackPos?.layerLabel ?? 'Stats Footer';
  const overlayGroupSize = overlayStackPos?.groupSize ?? 1;
  const overlayLocalZ = (overlayStackPos?.localZIndex ?? 0) + 1;
  const canMoveOvFwd = selectedOverlay
    ? canMoveOverlay(card.overlays, card.layers, selectedOverlay.id, 'forward')
    : false;
  const canMoveOvBwd = selectedOverlay
    ? canMoveOverlay(card.overlays, card.layers, selectedOverlay.id, 'backward')
    : false;

  const attachWindowDragFallback = (
    pointerId: number,
    onMove: (clientX: number, clientY: number, shiftKey: boolean) => void,
    onEnd: () => void
  ) => {
    dragCleanupRef.current?.();
    const handleMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (lastHandledMoveEvRef.current === ev) return;
      lastHandledMoveEvRef.current = ev;
      scheduleDragMove(onMove, ev.clientX, ev.clientY, ev.shiftKey);
    };
    const handleUpOrCancel = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) onEnd();
    };
    const handleBlur = () => onEnd();
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        cancelActiveHandleDragRef.current();
      }
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUpOrCancel);
    window.addEventListener('pointercancel', handleUpOrCancel);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('keydown', handleKeyDown, true);
    dragCleanupRef.current = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUpOrCancel);
      window.removeEventListener('pointercancel', handleUpOrCancel);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('keydown', handleKeyDown, true);
      clearPendingDragMove();
      lastHandledMoveEvRef.current = null;
      dragCleanupRef.current = null;
    };
  };

  const applyOverlayScaleMove = (clientX: number, clientY: number, shiftKey: boolean) => {
    const drag = overlayScaleDragRef.current;
    if (!drag) return;
    const hostRect = overlayRef.current?.getBoundingClientRect();
    if (!hostRect || hostRect.width <= 0 || hostRect.height <= 0) return;
    const { logicalW: lw, logicalH: lh } = latestLogicalSizeRef.current;
    const dxL = ((clientX - drag.startX) / hostRect.width) * lw;
    const dyL = ((clientY - drag.startY) / hostRect.height) * lh;
    const rad = (drag.rotationDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const localDx = dxL * cos + dyL * sin;
    const localDy = -dxL * sin + dyL * cos;
    const { sx, sy } = getHandleAxisSigns(drag.dir);

    const targetW = Math.max(4, drag.startRectW + sx * 2 * localDx);
    const targetH = Math.max(4, drag.startRectH + sy * 2 * localDy);
    const computedX =
      sx !== 0
        ? clampMediaScale(Math.round((targetW / Math.max(1, drag.baseW)) * 100), drag.startScaleX)
        : drag.startScaleX;
    const computedY =
      sy !== 0
        ? clampMediaScale(Math.round((targetH / Math.max(1, drag.baseH)) * 100), drag.startScaleY)
        : drag.startScaleY;

    if (shiftKey) {
      const ratios: number[] = [];
      if (sx !== 0) ratios.push(targetW / Math.max(1, drag.startRectW));
      if (sy !== 0) ratios.push(targetH / Math.max(1, drag.startRectH));
      const avgRatio = ratios.length > 0 ? ratios.reduce((a, b) => a + b, 0) / ratios.length : 1;
      const startVisualScale = Math.round((drag.startScaleX + drag.startScaleY) / 2);
      const nextUni = clampMediaScale(Math.round(startVisualScale * avgRatio), startVisualScale);
      if (nextUni === drag.startScale && drag.startScaleX === drag.startScaleY && !drag.moved) {
        return;
      }
      drag.moved = true;
      onUpdateOverlayRef.current(
        drag.id,
        { scale: nextUni, scaleX: undefined, scaleY: undefined },
        { coalesceKey: `overlay:scale:${drag.id}`, noTimeout: true }
      );
      return;
    }

    if (computedX === drag.startScaleX && computedY === drag.startScaleY && !drag.moved) return;
    drag.moved = true;
    onUpdateOverlayRef.current(
      drag.id,
      { scale: Math.round((computedX + computedY) / 2), scaleX: computedX, scaleY: computedY },
      { coalesceKey: `overlay:scale:${drag.id}`, noTimeout: true }
    );
  };

  const finishOverlayScaleDrag = (target?: HTMLButtonElement | null, pointerId?: number) => {
    flushPendingDragMove();
    const drag = overlayScaleDragRef.current;
    if (!drag) return;
    overlayScaleDragRef.current = null;
    dragCleanupRef.current?.();
    if (target && pointerId !== undefined) {
      try {
        if (target.hasPointerCapture(pointerId)) {
          target.releasePointerCapture(pointerId);
        }
      } catch {
        /* noop */
      }
    }
    onCommitInlineEditRef.current?.();
  };

  const applyArtworkScaleMove = (clientX: number, clientY: number, shiftKey: boolean) => {
    const drag = artworkScaleDragRef.current;
    if (!drag) return;
    const hostRect = overlayRef.current?.getBoundingClientRect();
    if (!hostRect || hostRect.width <= 0 || hostRect.height <= 0) return;
    const { logicalW: lw, logicalH: lh } = latestLogicalSizeRef.current;
    const dxL = ((clientX - drag.startX) / hostRect.width) * lw;
    const dyL = ((clientY - drag.startY) / hostRect.height) * lh;
    const { sx, sy } = getHandleAxisSigns(drag.dir);
    const deltaX = sx * 2 * (dxL / Math.max(16, drag.startRectW)) * 100;
    const deltaY = sy * 2 * (dyL / Math.max(16, drag.startRectH)) * 100;
    let nextScaleX =
      sx !== 0 ? clampMediaScale(Math.round(drag.startScaleX + deltaX), drag.startScaleX) : drag.startScaleX;
    let nextScaleY =
      sy !== 0 ? clampMediaScale(Math.round(drag.startScaleY + deltaY), drag.startScaleY) : drag.startScaleY;
    if (shiftKey) {
      const uniform = sx !== 0 && sy !== 0 ? Math.round((nextScaleX + nextScaleY) / 2) : sx !== 0 ? nextScaleX : nextScaleY;
      if (
        uniform === drag.startZoom &&
        drag.startScaleX === drag.startScaleY &&
        !drag.moved
      ) {
        return;
      }
      drag.moved = true;
      onUpdateArtworkRef.current(
        { zoom: uniform, scaleX: undefined, scaleY: undefined },
        { coalesceKey: 'artwork:scale', noTimeout: true }
      );
      return;
    }
    if (nextScaleX === drag.startScaleX && nextScaleY === drag.startScaleY && !drag.moved) return;
    drag.moved = true;
    onUpdateArtworkRef.current(
      { zoom: Math.round((nextScaleX + nextScaleY) / 2), scaleX: nextScaleX, scaleY: nextScaleY },
      { coalesceKey: 'artwork:scale', noTimeout: true }
    );
  };

  const finishArtworkScaleDrag = (target?: HTMLButtonElement | null, pointerId?: number) => {
    flushPendingDragMove();
    const drag = artworkScaleDragRef.current;
    if (!drag) return;
    artworkScaleDragRef.current = null;
    dragCleanupRef.current?.();
    if (target && pointerId !== undefined) {
      try {
        if (target.hasPointerCapture(pointerId)) {
          target.releasePointerCapture(pointerId);
        }
      } catch {
        /* noop */
      }
    }
    onCommitInlineEditRef.current?.();
  };

  const applyResizeMove = (clientX: number, clientY: number, _shiftKey: boolean) => {
    const drag = resizeDragRef.current;
    if (!drag) return;
    const hostRect = overlayRef.current?.getBoundingClientRect();
    if (!hostRect || hostRect.width <= 0 || hostRect.height <= 0) return;
    const { logicalW: lw, logicalH: lh } = latestLogicalSizeRef.current;
    const curLayout = latestLayoutRef.current;
    const curCard = latestCardRef.current;
    const dxLogical = ((clientX - drag.startX) / hostRect.width) * lw;
    const dyLogical = ((clientY - drag.startY) / hostRect.height) * lh;
    const { sx, sy } = getHandleAxisSigns(drag.dir);
    const bounds = drag.bounds;
    const titleVertRatio =
      drag.id === 'title' && curCard.content.subtitle.trim().length > 0
        ? curCard.content.title.trim().length > 0
          ? 0.56
          : 0.42
        : 1;

    const rawDw = sx === 0 ? drag.startDw : drag.startDw + sx * dxLogical;
    const rawDh = sy === 0 ? drag.startDh : drag.startDh + (sy * dyLogical) / titleVertRatio;

    const nextDw = Math.max(bounds.minDw, Math.min(bounds.maxDw, Math.round(rawDw)));
    const nextDh = Math.max(bounds.minDh, Math.min(bounds.maxDh, Math.round(rawDh)));
    const actualDw = nextDw - drag.startDw;
    const actualDh = nextDh - drag.startDh;

    let nextOffX = drag.startOffX;
    let nextOffY = drag.startOffY;
    if (drag.id === 'statRight') {
      if (sx === 1) {
        nextOffX = drag.startOffX + actualDw;
      }
    } else if (drag.id === 'cost') {
      nextOffX = drag.startOffX + sx * actualDw * 0.5;
    } else if (sx === -1) {
      nextOffX = drag.startOffX - actualDw;
    }
    if (drag.id === 'cost') {
      nextOffY = drag.startOffY + sy * actualDh * 0.5;
    } else if (sy === -1) {
      if (drag.id === 'statLeft' || drag.id === 'statRight') {
        const statMinH = Math.max(28, Math.round(32 * curLayout.u));
        const pillH =
          curLayout.footerRect.h > 0
            ? Math.min(curLayout.footerRect.h * 0.84, 62 * curLayout.u)
            : 44 * curLayout.u;
        const basePillH = Math.max(statMinH, pillH);
        const startH = Math.max(statMinH, basePillH + drag.startDh);
        const nextH = Math.max(statMinH, basePillH + nextDh);
        const startBaseY = computeStatPillBaseY(
          curLayout.footerRect,
          curLayout.oy,
          curLayout.th,
          curLayout.u,
          startH
        );
        const nextBaseY = computeStatPillBaseY(
          curLayout.footerRect,
          curLayout.oy,
          curLayout.th,
          curLayout.u,
          nextH
        );
        nextOffY = drag.startOffY - actualDh - (nextBaseY - startBaseY);
      } else {
        nextOffY = drag.startOffY - actualDh * titleVertRatio;
      }
    }

    const maxOffX = Math.max(400, Math.round(curLayout.tw * 0.75));
    const maxOffY = Math.max(400, Math.round(curLayout.th * 0.75));
    nextOffX = Math.max(-maxOffX, Math.min(maxOffX, Math.round(nextOffX)));
    nextOffY = Math.max(-maxOffY, Math.min(maxOffY, Math.round(nextOffY)));

    if (
      nextDw === drag.startDw &&
      nextDh === drag.startDh &&
      nextOffX === drag.startOffX &&
      nextOffY === drag.startOffY &&
      !drag.moved
    ) {
      return;
    }
    drag.moved = true;
    const id = drag.id;
    onUpdateLayoutRef.current(
      (prev) => ({
        ...prev,
        offsets: {
          ...prev.offsets,
          [id]: { x: nextOffX, y: nextOffY },
        },
        sizeDeltas: {
          ...prev.sizeDeltas,
          [id]: { dw: nextDw, dh: nextDh },
        },
      }),
      `layout:size:${id}`,
      undefined,
      true
    );
  };

  const finishResizeDrag = (target?: HTMLButtonElement | null, pointerId?: number) => {
    flushPendingDragMove();
    const drag = resizeDragRef.current;
    if (!drag) return;
    resizeDragRef.current = null;
    dragCleanupRef.current?.();
    if (target && pointerId !== undefined) {
      try {
        if (target.hasPointerCapture(pointerId)) {
          target.releasePointerCapture(pointerId);
        }
      } catch {
        /* noop */
      }
    }
    onCommitInlineEditRef.current?.();
  };

  const startOverlayScaleDrag = (dir: HandleDir, e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || overlayScaleDragRef.current || !selectedOverlay || !activeRect) return;
    e.stopPropagation();
    e.preventDefault();
    onCommitInlineEditRef.current?.();
    const curScale = clampMediaScale(selectedOverlay.scale, 100);
    const curScaleX = clampMediaScale(selectedOverlay.scaleX ?? curScale, curScale);
    const curScaleY = clampMediaScale(selectedOverlay.scaleY ?? curScale, curScale);
    const captureTarget = e.currentTarget;
    overlayScaleDragRef.current = {
      id: selectedOverlay.id,
      dir,
      pointerId: e.pointerId,
      captureTarget,
      startX: e.clientX,
      startY: e.clientY,
      startRectW: activeRect.w,
      startRectH: activeRect.h,
      baseW: activeRect.w / Math.max(0.1, curScaleX / 100),
      baseH: activeRect.h / Math.max(0.1, curScaleY / 100),
      startScale: curScale,
      startScaleX: curScaleX,
      startScaleY: curScaleY,
      rotationDeg: selectedOverlay.rotation ?? 0,
      moved: false,
    };
    try {
      captureTarget.setPointerCapture(e.pointerId);
    } catch {
      /* noop */
    }
    attachWindowDragFallback(e.pointerId, applyOverlayScaleMove, () =>
      finishOverlayScaleDrag(captureTarget, e.pointerId)
    );
  };

  const moveOverlayScaleDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = overlayScaleDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (lastHandledMoveEvRef.current === e.nativeEvent) return;
    lastHandledMoveEvRef.current = e.nativeEvent;
    scheduleDragMove(applyOverlayScaleMove, e.clientX, e.clientY, e.shiftKey);
  };

  const endOverlayScaleDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = overlayScaleDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    finishOverlayScaleDrag(e.currentTarget, e.pointerId);
  };

  const startArtworkScaleDrag = (dir: HandleDir, e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || artworkScaleDragRef.current || !isArtworkFreeScale || !activeRect) return;
    e.stopPropagation();
    e.preventDefault();
    onCommitInlineEditRef.current?.();
    const curScaleX = clampMediaScale(card.artwork.scaleX ?? card.artwork.zoom, 100);
    const curScaleY = clampMediaScale(card.artwork.scaleY ?? card.artwork.zoom, 100);
    const captureTarget = e.currentTarget;
    artworkScaleDragRef.current = {
      dir,
      pointerId: e.pointerId,
      captureTarget,
      startX: e.clientX,
      startY: e.clientY,
      startRectW: activeRect.w,
      startRectH: activeRect.h,
      startScaleX: curScaleX,
      startScaleY: curScaleY,
      startZoom: card.artwork.zoom,
      moved: false,
    };
    try {
      captureTarget.setPointerCapture(e.pointerId);
    } catch {
      /* noop */
    }
    attachWindowDragFallback(e.pointerId, applyArtworkScaleMove, () =>
      finishArtworkScaleDrag(captureTarget, e.pointerId)
    );
  };

  const moveArtworkScaleDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = artworkScaleDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (lastHandledMoveEvRef.current === e.nativeEvent) return;
    lastHandledMoveEvRef.current = e.nativeEvent;
    scheduleDragMove(applyArtworkScaleMove, e.clientX, e.clientY, e.shiftKey);
  };

  const endArtworkScaleDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = artworkScaleDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    finishArtworkScaleDrag(e.currentTarget, e.pointerId);
  };

  const startResizeDrag = (dir: HandleDir, e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || resizeDragRef.current || !resizableId) return;
    e.stopPropagation();
    e.preventDefault();
    onCommitInlineEditRef.current?.();
    const cur = card.layout?.sizeDeltas?.[resizableId] ?? { dw: 0, dh: 0 };
    const curOff = card.layout?.offsets?.[resizableId] ?? { x: 0, y: 0 };
    const captureTarget = e.currentTarget;
    resizeDragRef.current = {
      id: resizableId,
      dir,
      pointerId: e.pointerId,
      captureTarget,
      startX: e.clientX,
      startY: e.clientY,
      startDw: cur.dw,
      startDh: cur.dh,
      startOffX: curOff.x,
      startOffY: curOff.y,
      bounds: getElementResizeBounds(card, logicalW > layout.tw, resizableId),
      moved: false,
    };
    try {
      captureTarget.setPointerCapture(e.pointerId);
    } catch {
      /* noop */
    }
    attachWindowDragFallback(e.pointerId, applyResizeMove, () =>
      finishResizeDrag(captureTarget, e.pointerId)
    );
  };

  const moveResizeDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (lastHandledMoveEvRef.current === e.nativeEvent) return;
    lastHandledMoveEvRef.current = e.nativeEvent;
    scheduleDragMove(applyResizeMove, e.clientX, e.clientY, e.shiftKey);
  };

  const endResizeDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    finishResizeDrag(e.currentTarget, e.pointerId);
  };

  const getElementAlign = (id: DraggableElementId): TextAlign | null => {
    switch (id) {
      case 'title':
        return card.layout.titleAlign;
      case 'subtitle':
        return card.layout.subtitleAlign;
      case 'body':
        return card.style.bodyAlign;
      case 'statLeft':
        return card.layout.statLeftAlign;
      case 'statRight':
        return card.layout.statRightAlign;
      case 'footer':
        return card.layout.footerAlign;
      default:
        return null;
    }
  };

  const setElementAlign = (id: DraggableElementId, align: TextAlign) => {
    if (id === 'body') {
      onUpdateBodyAlign(align);
      return;
    }
    onUpdateLayout(
      (prev) => {
        if (id === 'title') return { ...prev, titleAlign: align };
        if (id === 'subtitle') return { ...prev, subtitleAlign: align };
        if (id === 'statLeft') return { ...prev, statLeftAlign: align };
        if (id === 'statRight') return { ...prev, statRightAlign: align };
        if (id === 'footer') return { ...prev, footerAlign: align };
        return prev;
      },
      null,
      `Align ${ELEMENT_LABELS[id]}`
    );
  };

  const currentAlign = selectedElementId ? getElementAlign(selectedElementId) : null;

  const selectionBoxStyle: React.CSSProperties = {
    left: `${pctLeft}%`,
    top: `${pctTop}%`,
    width: `${pctW}%`,
    height: `${pctH}%`,
    ...(selectedOverlay && selectedOverlay.rotation % 360 !== 0
      ? {
          transform: `rotate(${normalizeRotationDeg(selectedOverlay.rotation)}deg)`,
          transformOrigin: 'center center',
        }
      : {}),
  };

  return (
    <div
      ref={overlayRef}
      data-testid="canvas-selection-overlay"
      className="pointer-events-none absolute inset-0 z-20"
    >
      {snapGuides?.xCenter && (
        <div
          style={{ left: `${snapGuides.xPct ?? 50}%` }}
          className="absolute top-0 bottom-0 -translate-x-1/2 border-l-2 border-dashed border-[#06B6D4]"
        />
      )}
      {snapGuides?.yCenter && (
        <div
          style={{ top: `${snapGuides.yPct ?? 50}%` }}
          className="absolute left-0 right-0 -translate-y-1/2 border-t-2 border-dashed border-[#06B6D4]"
        />
      )}

      {/* Visual Selection Border (clipped to Safe Area when 0mm Bleed is active on content layers) */}
      <div
        className="pointer-events-none absolute inset-0"
        style={
          clipToSafeArea && safeInsetPct && selection.kind !== 'layer'
            ? {
                clipPath: `inset(${safeInsetPct.y}% ${safeInsetPct.x}% ${safeInsetPct.y}% ${safeInsetPct.x}%)`,
              }
            : undefined
        }
      >
        <div
          style={selectionBoxStyle}
          className="absolute border-2 border-[#FF2E93] shadow-[0_0_0_1px_#000]"
        >
          <span className="absolute -top-0.5 -left-0.5 w-1.5 h-1.5 bg-black" />
          <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 bg-black" />
          <span className="absolute -bottom-0.5 -left-0.5 w-1.5 h-1.5 bg-black" />
          <span className="absolute -bottom-0.5 -right-0.5 w-1.5 h-1.5 bg-black" />
        </div>
      </div>

      {/* Unclipped Handles, Inline Editor & Floating Toolbar */}
      <div style={selectionBoxStyle} className="absolute">
        {selectedOverlay &&
          HANDLE_DIRS.map((dir) => {
            const { sx, sy } = getHandleAxisSigns(dir);
            return (
              <button
                key={dir}
                type="button"
                data-testid={
                  dir === 'se' ? 'canvas-overlay-scale-handle' : `canvas-overlay-scale-handle-${dir}`
                }
                aria-label={`Scale ${badgeText} (${dir.toUpperCase()})`}
                aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
                title="Drag edge or corner to scale freely (hold Shift for uniform scale)"
                onPointerDown={(e) => startOverlayScaleDrag(dir, e)}
                onPointerMove={moveOverlayScaleDrag}
                onPointerUp={endOverlayScaleDrag}
                onPointerCancel={endOverlayScaleDrag}
                onLostPointerCapture={endOverlayScaleDrag}
                onKeyDown={(e) => {
                  if (e.ctrlKey || e.metaKey || e.altKey) return;
                  const step = e.shiftKey ? 15 : 5;
                  const baseScale = selectedOverlay.scale;
                  const curX = selectedOverlay.scaleX ?? baseScale;
                  const curY = selectedOverlay.scaleY ?? baseScale;
                  let nextX = curX;
                  let nextY = curY;
                  if (e.key === 'ArrowRight' && sx !== 0) {
                    nextX = clampMediaScale(curX + (sx < 0 ? -step : step), curX);
                  } else if (e.key === 'ArrowLeft' && sx !== 0) {
                    nextX = clampMediaScale(curX + (sx < 0 ? step : -step), curX);
                  } else if (e.key === 'ArrowDown' && sy !== 0) {
                    nextY = clampMediaScale(curY + (sy < 0 ? -step : step), curY);
                  } else if (e.key === 'ArrowUp' && sy !== 0) {
                    nextY = clampMediaScale(curY + (sy < 0 ? step : -step), curY);
                  } else return;
                  e.preventDefault();
                  onUpdateOverlay(
                    selectedOverlay.id,
                    { scale: Math.round((nextX + nextY) / 2), scaleX: nextX, scaleY: nextY },
                    { coalesceKey: `overlay:scale:${selectedOverlay.id}` }
                  );
                }}
                onKeyUp={(e) => {
                  if (
                    e.key === 'ArrowUp' ||
                    e.key === 'ArrowRight' ||
                    e.key === 'ArrowDown' ||
                    e.key === 'ArrowLeft'
                  ) {
                    onCommitInlineEditRef.current?.();
                  }
                }}
                onBlur={() => onCommitInlineEditRef.current?.()}
                style={{ touchAction: 'none' }}
                className={`group pointer-events-auto absolute w-6 h-6 flex items-center justify-center ${getHandlePosClass(dir)} ${getHandleCursorClass(dir, selectedOverlay.rotation)}`}
              >
                <span className="w-2.5 h-2.5 bg-[#FF2E93] group-hover:bg-[#FFE600] border border-black pointer-events-none" />
              </button>
            );
          })}
        {isArtworkFreeScale &&
          HANDLE_DIRS.map((dir) => {
            const { sx, sy } = getHandleAxisSigns(dir);
            return (
              <button
                key={dir}
                type="button"
                data-testid={
                  dir === 'se' ? 'canvas-artwork-scale-handle' : `canvas-artwork-scale-handle-${dir}`
                }
                aria-label={`Scale Artwork (${dir.toUpperCase()})`}
                aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
                title="Drag edge or corner to scale artwork freely (hold Shift for uniform)"
                onPointerDown={(e) => startArtworkScaleDrag(dir, e)}
                onPointerMove={moveArtworkScaleDrag}
                onPointerUp={endArtworkScaleDrag}
                onPointerCancel={endArtworkScaleDrag}
                onLostPointerCapture={endArtworkScaleDrag}
                onKeyDown={(e) => {
                  if (e.ctrlKey || e.metaKey || e.altKey) return;
                  const step = e.shiftKey ? 15 : 5;
                  const curX = card.artwork.scaleX ?? card.artwork.zoom;
                  const curY = card.artwork.scaleY ?? card.artwork.zoom;
                  let nextX = curX;
                  let nextY = curY;
                  if (e.key === 'ArrowRight' && sx !== 0) {
                    nextX = clampMediaScale(curX + (sx < 0 ? -step : step), curX);
                  } else if (e.key === 'ArrowLeft' && sx !== 0) {
                    nextX = clampMediaScale(curX + (sx < 0 ? step : -step), curX);
                  } else if (e.key === 'ArrowDown' && sy !== 0) {
                    nextY = clampMediaScale(curY + (sy < 0 ? -step : step), curY);
                  } else if (e.key === 'ArrowUp' && sy !== 0) {
                    nextY = clampMediaScale(curY + (sy < 0 ? step : -step), curY);
                  } else return;
                  e.preventDefault();
                  onUpdateArtwork(
                    { zoom: Math.round((nextX + nextY) / 2), scaleX: nextX, scaleY: nextY },
                    { coalesceKey: 'artwork:scale' }
                  );
                }}
                onKeyUp={(e) => {
                  if (
                    e.key === 'ArrowUp' ||
                    e.key === 'ArrowRight' ||
                    e.key === 'ArrowDown' ||
                    e.key === 'ArrowLeft'
                  ) {
                    onCommitInlineEditRef.current?.();
                  }
                }}
                onBlur={() => onCommitInlineEditRef.current?.()}
                style={{ touchAction: 'none' }}
                className={`group pointer-events-auto absolute w-6 h-6 flex items-center justify-center ${getHandlePosClass(dir)} ${getHandleCursorClass(dir)}`}
              >
                <span className="w-2.5 h-2.5 bg-[#FFE600] group-hover:bg-[#FF2E93] border border-black pointer-events-none" />
              </button>
            );
          })}
        {resizableId &&
          HANDLE_DIRS.map((dir) => {
            const { sx, sy } = getHandleAxisSigns(dir);
            const isPrimaryTestId = resizableId === 'statRight' ? dir === 'sw' : dir === 'se';
            return (
              <button
                key={dir}
                type="button"
                data-testid={isPrimaryTestId ? 'canvas-resize-handle' : `canvas-resize-handle-${dir}`}
                aria-label={`Resize ${badgeText} (${dir.toUpperCase()})`}
                aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
                title="Drag edge or corner or use Arrow keys to resize frame freely"
                onPointerDown={(e) => startResizeDrag(dir, e)}
                onPointerMove={moveResizeDrag}
                onPointerUp={endResizeDrag}
                onPointerCancel={endResizeDrag}
                onLostPointerCapture={endResizeDrag}
                onKeyDown={(e) => {
                  if (e.ctrlKey || e.metaKey || e.altKey) return;
                  const step = e.shiftKey ? 16 : 4;
                  let dx = 0;
                  let dy = 0;
                  if (e.key === 'ArrowRight' && sx !== 0) {
                    dx = step;
                  } else if (e.key === 'ArrowLeft' && sx !== 0) {
                    dx = -step;
                  } else if (e.key === 'ArrowDown' && sy !== 0) {
                    dy = step;
                  } else if (e.key === 'ArrowUp' && sy !== 0) {
                    dy = -step;
                  } else return;
                  e.preventDefault();
                  const bounds = getElementResizeBounds(card, logicalW > layout.tw, resizableId);
                  const maxOffX = Math.max(400, Math.round(layout.tw * 0.75));
                  const maxOffY = Math.max(400, Math.round(layout.th * 0.75));
                  const titleVertRatio =
                    resizableId === 'title' && card.content.subtitle.trim().length > 0
                      ? card.content.title.trim().length > 0
                        ? 0.56
                        : 0.42
                      : 1;
                  onUpdateLayout(
                    (prev) => {
                      const cur = prev.sizeDeltas?.[resizableId] ?? { dw: 0, dh: 0 };
                      const curOff = prev.offsets?.[resizableId] ?? { x: 0, y: 0 };
                      const adjX = sx < 0 ? -dx : dx;
                      const adjY = Math.round((sy < 0 ? -dy : dy) / titleVertRatio);
                      const nextDw = Math.max(bounds.minDw, Math.min(bounds.maxDw, cur.dw + adjX));
                      const nextDh = Math.max(bounds.minDh, Math.min(bounds.maxDh, cur.dh + adjY));
                      const actualDw = nextDw - cur.dw;
                      const actualDh = nextDh - cur.dh;
                      let nextOffX = curOff.x;
                      let nextOffY = curOff.y;
                      if (resizableId === 'statRight') {
                        if (sx === 1) nextOffX = curOff.x + actualDw;
                      } else if (resizableId === 'cost') {
                        nextOffX = curOff.x + sx * actualDw * 0.5;
                      } else if (sx === -1) {
                        nextOffX = curOff.x - actualDw;
                      }
                      if (resizableId === 'cost') {
                        nextOffY = curOff.y + sy * actualDh * 0.5;
                      } else if (sy === -1) {
                        if (resizableId === 'statLeft' || resizableId === 'statRight') {
                          const statMinH = Math.max(28, Math.round(32 * layout.u));
                          const pillH =
                            layout.footerRect.h > 0
                              ? Math.min(layout.footerRect.h * 0.84, 62 * layout.u)
                              : 44 * layout.u;
                          const basePillH = Math.max(statMinH, pillH);
                          const startBaseY = computeStatPillBaseY(
                            layout.footerRect,
                            layout.oy,
                            layout.th,
                            layout.u,
                            Math.max(statMinH, basePillH + cur.dh)
                          );
                          const nextBaseY = computeStatPillBaseY(
                            layout.footerRect,
                            layout.oy,
                            layout.th,
                            layout.u,
                            Math.max(statMinH, basePillH + nextDh)
                          );
                          nextOffY = curOff.y - actualDh - (nextBaseY - startBaseY);
                        } else {
                          nextOffY = curOff.y - actualDh * titleVertRatio;
                        }
                      }
                      nextOffX = Math.max(-maxOffX, Math.min(maxOffX, Math.round(nextOffX)));
                      nextOffY = Math.max(-maxOffY, Math.min(maxOffY, Math.round(nextOffY)));
                      return {
                        ...prev,
                        offsets: {
                          ...prev.offsets,
                          [resizableId]: { x: nextOffX, y: nextOffY },
                        },
                        sizeDeltas: {
                          ...prev.sizeDeltas,
                          [resizableId]: { dw: nextDw, dh: nextDh },
                        },
                      };
                    },
                    `layout:size:${resizableId}`
                  );
                }}
                onKeyUp={(e) => {
                  if (
                    e.key === 'ArrowRight' ||
                    e.key === 'ArrowLeft' ||
                    e.key === 'ArrowDown' ||
                    e.key === 'ArrowUp'
                  ) {
                    onCommitInlineEditRef.current?.();
                  }
                }}
                onBlur={() => onCommitInlineEditRef.current?.()}
                style={{ touchAction: 'none' }}
                className={`group pointer-events-auto absolute w-6 h-6 flex items-center justify-center ${getHandlePosClass(dir)} ${getHandleCursorClass(dir)}`}
              >
                <span className="w-2.5 h-2.5 bg-[#FF2E93] group-hover:bg-[#FFE600] border border-black pointer-events-none" />
              </button>
            );
          })}

        {/* Inline Direct Editor directly on the Canvas */}
        <CanvasInlineEditor
          card={card}
          selection={selection}
          inlineEditingId={inlineEditingId}
          failedIconKeys={failedIconKeys}
          pctLeft={pctLeft}
          pctTop={pctTop}
          pctW={pctW}
          pctH={pctH}
          cancelInlineEditRef={cancelInlineEditRef}
          onSelect={onSelect}
          onStopInlineEdit={onStopInlineEdit}
          onUpdateContent={onUpdateContent}
          onCommitInlineEdit={onCommitInlineEdit}
          onCancelInlineEdit={onCancelInlineEdit}
        />
      </div>

      {/* Quick Floating Toolbar centered cleanly on mobile (<640px) and context-anchored on sm+ */}
      {!(inlineEditingId && inlineEditingId === selectedElementId) && (
        <CanvasFloatingToolbar
          toolbarRef={toolbarRef}
          card={card}
          selection={selection}
          selectedElementId={selectedElementId}
          selectedOverlay={selectedOverlay}
          transformTargetId={transformTargetId}
          targetElementLayer={targetElementLayer}
          targetElementLayerIdx={targetElementLayerIdx}
          canMoveElementLayerFwd={canMoveElementLayerFwd}
          canMoveElementLayerBwd={canMoveElementLayerBwd}
          overlayBaseLayer={overlayBaseLayer}
          overlayMaxLayer={overlayMaxLayer}
          overlayLayerLabel={overlayLayerLabel}
          overlayLocalZ={overlayLocalZ}
          overlayGroupSize={overlayGroupSize}
          canMoveOvFwd={canMoveOvFwd}
          canMoveOvBwd={canMoveOvBwd}
          showToolbarBelow={showToolbarBelow}
          toolbarPctTop={toolbarPctTop}
          toolbarPctH={toolbarPctH}
          toolbarShiftPx={toolbarShiftPx}
          toolbarMaxWidthPx={toolbarMaxWidthPx}
          toolbarDesktopAnchorClass={toolbarDesktopAnchorClass}
          badgeText={badgeText}
          currentAlign={currentAlign}
          hasHorizontalOffset={hasHorizontalOffset}
          centerOffsetX={centerOffsetX}
          hasOffset={hasOffset}
          hasSizeDelta={hasSizeDelta}
          artMoveMode={artMoveMode}
          onStartInlineEdit={onStartInlineEdit}
          onStopInlineEdit={onStopInlineEdit}
          onSelect={onSelect}
          onSetElementAlign={setElementAlign}
          onUpdateContent={onUpdateContent}
          onUpdateLayout={onUpdateLayout}
          onResetElementTransform={onResetElementTransform}
          onToggleArtMoveMode={onToggleArtMoveMode}
          onUpdateArtwork={onUpdateArtwork}
          onUpdateOverlay={onUpdateOverlay}
          onMoveOverlay={onMoveOverlay}
          onDuplicateOverlay={onDuplicateOverlay}
          onDeleteOverlay={onDeleteOverlay}
          onToggleLayer={onToggleLayer}
          onMoveLayer={onMoveLayer}
          onRestoreCanvasFocus={onRestoreCanvasFocus}
        />
      )}
    </div>
  );
});
