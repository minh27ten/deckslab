import { useRef, type RefObject } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  Layers,
  Move,
  RotateCcw,
  RotateCw,
  Scissors,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { BUILT_IN_RARITY_LIST } from '../../core/presets';
import { clampMediaScale, stepRotation45 } from '../../core/transformUtils';
import type {
  ArtworkConfig,
  CanvasSelection,
  CardContentConfig,
  CardLayoutOverrides,
  CardState,
  DraggableElementId,
  ImageOverlayLayer,
  LayerConfig,
  LayerId,
  TextAlign,
} from '../../core/types';
import { TEXT_EDITABLE_ELEMENTS } from './handleGeometry';

interface CanvasFloatingToolbarProps {
  toolbarRef: RefObject<HTMLDivElement | null>;
  card: CardState;
  selection: Exclude<CanvasSelection, null>;
  selectedElementId: DraggableElementId | null;
  selectedOverlay: ImageOverlayLayer | null;
  transformTargetId: DraggableElementId | null;
  targetElementLayer: LayerConfig | null;
  targetElementLayerIdx: number;
  canMoveElementLayerFwd: boolean;
  canMoveElementLayerBwd: boolean;
  overlayBaseLayer: number;
  overlayMaxLayer: number;
  overlayLayerLabel: string;
  overlayLocalZ: number;
  overlayGroupSize: number;
  canMoveOvFwd: boolean;
  canMoveOvBwd: boolean;
  showToolbarBelow: boolean;
  toolbarPctTop: number;
  toolbarPctH: number;
  toolbarShiftPx: number;
  toolbarMaxWidthPx: number;
  toolbarDesktopAnchorClass: string;
  badgeText: string;
  currentAlign: TextAlign | null;
  hasHorizontalOffset: boolean;
  centerOffsetX: number;
  hasOffset: boolean;
  hasSizeDelta: boolean;
  artMoveMode: boolean;
  onStartInlineEdit: (id: DraggableElementId) => void;
  onStopInlineEdit: () => void;
  onSelect: (sel: CanvasSelection) => void;
  onSetElementAlign: (id: DraggableElementId, align: TextAlign) => void;
  onUpdateContent: (
    patch: Partial<CardContentConfig>,
    options?: { coalesceKey?: string | null; forceSnapshot?: boolean }
  ) => void;
  onUpdateLayout: (
    updater: (prev: CardLayoutOverrides) => CardLayoutOverrides,
    coalesceKey?: string | null,
    label?: string
  ) => void;
  onResetElementTransform: (id: DraggableElementId) => void;
  onToggleArtMoveMode: () => void;
  onUpdateArtwork: (
    patch: Partial<ArtworkConfig>,
    options?: { coalesceKey?: string | null; discrete?: boolean }
  ) => void;
  onUpdateOverlay: (
    id: string,
    patch: Partial<ImageOverlayLayer>,
    options?: { coalesceKey?: string | null; discrete?: boolean }
  ) => void;
  onMoveOverlay: (id: string, dir: 'forward' | 'backward') => void;
  onDuplicateOverlay?: (id: string) => void;
  onDeleteOverlay: (id: string) => void;
  onToggleLayer: (id: LayerId) => void;
  onMoveLayer: (id: LayerId, dir: 'forward' | 'backward') => void;
  onRestoreCanvasFocus?: () => void;
}

export function CanvasFloatingToolbar({
  toolbarRef,
  card,
  selection,
  selectedElementId,
  selectedOverlay,
  transformTargetId,
  targetElementLayer,
  targetElementLayerIdx,
  canMoveElementLayerFwd,
  canMoveElementLayerBwd,
  overlayBaseLayer,
  overlayMaxLayer,
  overlayLayerLabel,
  overlayLocalZ,
  overlayGroupSize,
  canMoveOvFwd,
  canMoveOvBwd,
  showToolbarBelow,
  toolbarPctTop,
  toolbarPctH,
  toolbarShiftPx,
  toolbarMaxWidthPx,
  toolbarDesktopAnchorClass,
  badgeText,
  currentAlign,
  hasHorizontalOffset,
  centerOffsetX,
  hasOffset,
  hasSizeDelta,
  artMoveMode,
  onStartInlineEdit,
  onStopInlineEdit,
  onSelect,
  onSetElementAlign,
  onUpdateContent,
  onUpdateLayout,
  onResetElementTransform,
  onToggleArtMoveMode,
  onUpdateArtwork,
  onUpdateOverlay,
  onMoveOverlay,
  onDuplicateOverlay,
  onDeleteOverlay,
  onToggleLayer,
  onMoveLayer,
  onRestoreCanvasFocus,
}: CanvasFloatingToolbarProps) {
  const toolbarFwdBtnRef = useRef<HTMLButtonElement | null>(null);
  const toolbarBwdBtnRef = useRef<HTMLButtonElement | null>(null);
  const elemLayerFwdBtnRef = useRef<HTMLButtonElement | null>(null);
  const elemLayerBwdBtnRef = useRef<HTMLButtonElement | null>(null);

  return (
    <div
      ref={toolbarRef}
      data-testid="canvas-floating-toolbar"
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        ...(showToolbarBelow
          ? { top: `calc(${Math.max(2, Math.min(92, toolbarPctTop + toolbarPctH))}% + 18px)` }
          : { bottom: `calc(${Math.max(4, Math.min(92, 100 - toolbarPctTop))}% + 8px)` }),
        ...(toolbarShiftPx !== 0 ? { transform: `translateX(${toolbarShiftPx}px)` } : {}),
        maxWidth: `${toolbarMaxWidthPx}px`,
      }}
      className={`pointer-events-auto absolute left-1/2 -translate-x-1/2 ${toolbarDesktopAnchorClass} bg-white border-2 border-black shadow-[3px_3px_0_0_#000] px-1.5 py-1 flex flex-wrap items-center gap-1 w-max max-w-[calc(100vw-24px)] z-30`}
    >
      <span className="bg-black text-[#FFE600] px-1 py-0.5 text-[10px] font-bold uppercase truncate max-w-[140px]">
        {badgeText}
      </span>

      {selectedElementId && TEXT_EDITABLE_ELEMENTS.has(selectedElementId) && (
        <button
          type="button"
          aria-label={`Edit ${badgeText} inline`}
          onClick={() => onStartInlineEdit(selectedElementId)}
          title="Edit text directly on canvas"
          className="min-h-[24px] px-1.5 py-0.5 border border-black text-[10px] font-bold uppercase cursor-pointer flex items-center gap-0.5 bg-[#FFE600] hover:bg-black hover:text-[#FFE600] text-black"
        >
          <Edit3 className="w-2.5 h-2.5" />
          <span>EDIT</span>
        </button>
      )}

      {selectedElementId && currentAlign && (
        <div role="group" aria-label={`${badgeText} alignment`} className="flex border-2 border-black">
          {(
            [
              { id: 'left', Icon: AlignLeft, title: 'Align Left' },
              { id: 'center', Icon: AlignCenter, title: 'Align Center' },
              { id: 'right', Icon: AlignRight, title: 'Align Right' },
            ] as const
          ).map(({ id, Icon, title }) => (
            <button
              key={id}
              type="button"
              title={title}
              aria-label={title}
              aria-pressed={currentAlign === id}
              onClick={() => onSetElementAlign(selectedElementId, id)}
              className={`p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center border-r last:border-r-0 border-black cursor-pointer ${
                currentAlign === id
                  ? 'bg-black text-[#FFE600]'
                  : 'bg-white hover:bg-[#FFF6B3] text-black'
              }`}
            >
              <Icon className="w-3 h-3" />
            </button>
          ))}
        </div>
      )}

      {selectedElementId === 'rarity' && (() => {
        const rawRarity = card.content.rarity.trim();
        const rawLower = rawRarity.toLowerCase();
        const matchedCustom = card.customRarities.find(
          (r) => r.id.toLowerCase() === rawLower || r.label.toLowerCase() === rawLower
        );
        const matchedBuiltIn = BUILT_IN_RARITY_LIST.find((r) => r.toLowerCase() === rawLower);
        const normalizedRarityValue = matchedCustom?.id ?? matchedBuiltIn ?? 'Common';
        return (
          <select
            aria-label="Quick Rarity Select"
            value={normalizedRarityValue}
            onChange={(e) => {
              const nextRarity = e.target.value;
              onUpdateContent({ rarity: nextRarity }, { forceSnapshot: true });
              if (nextRarity === 'None') {
                onRestoreCanvasFocus?.();
              }
            }}
            className="min-h-[24px] border-2 border-black bg-[#FFF6B3] text-[10px] font-bold uppercase px-1 py-0.5 cursor-pointer"
          >
            {BUILT_IN_RARITY_LIST.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
            {card.customRarities.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        );
      })()}

      {transformTargetId && hasHorizontalOffset && (
        <button
          type="button"
          aria-label="Center X horizontally"
          onClick={() => {
            onUpdateLayout(
              (prev) => {
                const cur = prev.offsets[transformTargetId] ?? { x: 0, y: 0 };
                return {
                  ...prev,
                  offsets: {
                    ...prev.offsets,
                    [transformTargetId]: { x: centerOffsetX, y: cur.y },
                  },
                };
              },
              null,
              'Center horizontally'
            );
            onRestoreCanvasFocus?.();
          }}
          title="Center horizontally on card"
          className="min-h-[24px] bg-white hover:bg-[#FFE600] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer"
        >
          CENTER X
        </button>
      )}

      {transformTargetId && (hasOffset || hasSizeDelta) && (
        <button
          type="button"
          data-testid="overlay-reset-pos-btn"
          aria-label="Reset element position and size"
          onClick={() => {
            onResetElementTransform(transformTargetId);
            onRestoreCanvasFocus?.();
          }}
          title="Reset element position & size to default"
          className="min-h-[24px] bg-white hover:bg-[#FFE600] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-0.5"
        >
          <RotateCcw className="w-2.5 h-2.5" />
          <span>RESET</span>
        </button>
      )}

      {selection.kind === 'element' && selection.id === 'artBox' && (
        <button
          type="button"
          data-testid="toolbar-select-artwork-btn"
          onClick={() => onSelect({ kind: 'artwork' })}
          title="Switch selection to artwork image inside this frame"
          className="min-h-[24px] bg-white hover:bg-[#FFE600] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer"
        >
          SELECT ARTWORK
        </button>
      )}

      {selection.kind === 'artwork' && (
        <>
          <button
            type="button"
            data-testid="toolbar-select-artbox-btn"
            onClick={() => onSelect({ kind: 'element', id: 'artBox' })}
            title="Select the Art Box container independently to move or resize it"
            className="min-h-[24px] bg-white hover:bg-[#FFE600] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer"
          >
            SELECT ART BOX
          </button>
          <button
            type="button"
            aria-pressed={artMoveMode}
            aria-label={artMoveMode ? 'Move box mode active' : 'Pan art mode active'}
            onClick={onToggleArtMoveMode}
            title="Switch between panning image inside frame vs moving the Art Box itself"
            className={`min-h-[24px] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-0.5 ${
              artMoveMode
                ? 'bg-[#FF2E93] text-black'
                : 'bg-white hover:bg-[#FFE600] text-black'
            }`}
          >
            <Move className="w-2.5 h-2.5" />
            <span>{artMoveMode ? 'MOVE BOX' : 'PAN ART'}</span>
          </button>
          <button
            type="button"
            aria-label="Center artwork pan"
            onClick={() => onUpdateArtwork({ panX: 0, panY: 0 }, { discrete: true })}
            title="Center artwork pan"
            className="min-h-[24px] bg-white hover:bg-[#FFE600] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer"
          >
            CENTER
          </button>
          <button
            type="button"
            aria-label="Flip artwork horizontally"
            aria-pressed={Boolean(card.artwork.flipX)}
            title="Flip artwork horizontally"
            onClick={() => onUpdateArtwork({ flipX: !card.artwork.flipX }, { discrete: true })}
            className={`border border-black p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer ${
              card.artwork.flipX ? 'bg-black text-[#FFE600]' : 'bg-white hover:bg-[#FFE600]'
            }`}
          >
            <FlipHorizontal2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            aria-label="Flip artwork vertically"
            aria-pressed={Boolean(card.artwork.flipY)}
            title="Flip artwork vertically"
            onClick={() => onUpdateArtwork({ flipY: !card.artwork.flipY }, { discrete: true })}
            className={`border border-black p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer ${
              card.artwork.flipY ? 'bg-black text-[#FFE600]' : 'bg-white hover:bg-[#FFE600]'
            }`}
          >
            <FlipVertical2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            aria-label="Rotate artwork +45 degrees"
            title="Quick rotate +45° (Shift+Click -45°)"
            onClick={(e) =>
              onUpdateArtwork(
                { rotation: stepRotation45(card.artwork.rotation ?? 0, e.shiftKey) },
                { discrete: true }
              )
            }
            className="min-h-[24px] bg-white hover:bg-[#FFE600] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-0.5 tabular-nums"
          >
            <RotateCw className="w-2.5 h-2.5" />
            <span>+45°</span>
          </button>
        </>
      )}

      {selectedOverlay && (
        <>
          <button
            type="button"
            aria-label="Scale down overlay"
            title="Scale down overlay (-10%)"
            onClick={() => {
              const curX = selectedOverlay.scaleX ?? selectedOverlay.scale;
              const curY = selectedOverlay.scaleY ?? selectedOverlay.scale;
              const patch =
                curX === curY
                  ? {
                      scale: clampMediaScale(curX - 10, curX),
                      scaleX: undefined,
                      scaleY: undefined,
                    }
                  : (() => {
                      const nextX = clampMediaScale(curX - 10, curX);
                      const nextY = clampMediaScale(curY - 10, curY);
                      return {
                        scaleX: nextX,
                        scaleY: nextY,
                        scale: clampMediaScale(Math.round((nextX + nextY) / 2), selectedOverlay.scale),
                      };
                    })();
              onUpdateOverlay(selectedOverlay.id, patch, { discrete: true });
            }}
            className="bg-white hover:bg-[#FFE600] border border-black p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer"
          >
            <ZoomOut className="w-3 h-3" />
          </button>
          <button
            type="button"
            aria-label="Scale up overlay"
            title="Scale up overlay (+10%)"
            onClick={() => {
              const curX = selectedOverlay.scaleX ?? selectedOverlay.scale;
              const curY = selectedOverlay.scaleY ?? selectedOverlay.scale;
              const patch =
                curX === curY
                  ? {
                      scale: clampMediaScale(curX + 10, curX),
                      scaleX: undefined,
                      scaleY: undefined,
                    }
                  : (() => {
                      const nextX = clampMediaScale(curX + 10, curX);
                      const nextY = clampMediaScale(curY + 10, curY);
                      return {
                        scaleX: nextX,
                        scaleY: nextY,
                        scale: clampMediaScale(Math.round((nextX + nextY) / 2), selectedOverlay.scale),
                      };
                    })();
              onUpdateOverlay(selectedOverlay.id, patch, { discrete: true });
            }}
            className="bg-white hover:bg-[#FFE600] border border-black p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer"
          >
            <ZoomIn className="w-3 h-3" />
          </button>
          <button
            type="button"
            aria-label="Flip overlay horizontally"
            aria-pressed={selectedOverlay.flipX}
            title="Flip overlay horizontally"
            onClick={() =>
              onUpdateOverlay(
                selectedOverlay.id,
                { flipX: !selectedOverlay.flipX },
                { discrete: true }
              )
            }
            className={`border border-black p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer ${
              selectedOverlay.flipX ? 'bg-black text-[#FFE600]' : 'bg-white hover:bg-[#FFE600]'
            }`}
          >
            <FlipHorizontal2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            aria-label="Flip overlay vertically"
            aria-pressed={selectedOverlay.flipY}
            title="Flip overlay vertically"
            onClick={() =>
              onUpdateOverlay(
                selectedOverlay.id,
                { flipY: !selectedOverlay.flipY },
                { discrete: true }
              )
            }
            className={`border border-black p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer ${
              selectedOverlay.flipY ? 'bg-black text-[#FFE600]' : 'bg-white hover:bg-[#FFE600]'
            }`}
          >
            <FlipVertical2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            aria-label="Rotate overlay +45 degrees"
            title="Quick rotate +45° (Shift+Click -45°)"
            onClick={(e) =>
              onUpdateOverlay(
                selectedOverlay.id,
                { rotation: stepRotation45(selectedOverlay.rotation, e.shiftKey) },
                { discrete: true }
              )
            }
            className="min-h-[24px] bg-white hover:bg-[#FFE600] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-0.5 tabular-nums"
          >
            <RotateCw className="w-2.5 h-2.5" />
            <span>+45°</span>
          </button>
          <button
            type="button"
            aria-label={
              selectedOverlay.clipToArtBox
                ? 'Clip overlay to artwork box'
                : 'Free overlay positioning (unclipped)'
            }
            aria-pressed={selectedOverlay.clipToArtBox}
            title="Toggle clip to artwork box"
            onClick={() =>
              onUpdateOverlay(
                selectedOverlay.id,
                { clipToArtBox: !selectedOverlay.clipToArtBox },
                { discrete: true }
              )
            }
            className={`min-h-[24px] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-0.5 ${
              selectedOverlay.clipToArtBox
                ? 'bg-[#FFE600] hover:bg-[#FFF6B3]'
                : 'bg-white hover:bg-[#FFE600]'
            }`}
          >
            <Scissors className="w-2.5 h-2.5" />
            <span>{selectedOverlay.clipToArtBox ? 'CLIP' : 'FREE'}</span>
          </button>
          <div
            role="group"
            aria-label={`Overlay ${selectedOverlay.name} layer controls`}
            data-testid="toolbar-layer-controls"
            className="flex items-center border-2 border-black bg-[#FFF6B3]"
          >
            <span
              title={`Layer ${overlayBaseLayer}/${overlayMaxLayer} (${overlayLayerLabel}) · Stack #${overlayLocalZ}/${overlayGroupSize}`}
              className="px-1 py-0.5 text-[10px] font-bold uppercase border-r border-black flex items-center gap-0.5 tabular-nums"
            >
              <Layers className="w-2.5 h-2.5" />
              <span>
                {overlayBaseLayer}/{overlayMaxLayer}
                {overlayGroupSize > 1 ? `·#${overlayLocalZ}` : ''}
              </span>
            </span>
            <button
              type="button"
              data-testid="toolbar-layer-visibility-btn"
              aria-label={`Hide overlay ${selectedOverlay.name}`}
              title={`Hide overlay ${selectedOverlay.name} (restore in Artwork tab)`}
              onClick={() => {
                onUpdateOverlay(selectedOverlay.id, { visible: false }, { discrete: true });
                onSelect(null);
                onRestoreCanvasFocus?.();
              }}
              className="bg-[#FFE600] hover:bg-[#FF2E93] text-black border-r border-black p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer"
            >
              <Eye className="w-3 h-3" />
            </button>
            <button
              ref={toolbarFwdBtnRef}
              type="button"
              data-testid="toolbar-layer-forward-btn"
              disabled={!canMoveOvFwd}
              aria-label="Bring overlay forward"
              title={`Bring overlay forward (Layer ${overlayBaseLayer}/${overlayMaxLayer}: ${overlayLayerLabel})`}
              onClick={() => {
                onMoveOverlay(selectedOverlay.id, 'forward');
                requestAnimationFrame(() => {
                  if (toolbarFwdBtnRef.current?.disabled) {
                    toolbarBwdBtnRef.current?.focus();
                  }
                });
              }}
              className="bg-white hover:bg-[#FFE600] disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:cursor-not-allowed border-r border-black p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer"
            >
              <ArrowUp className="w-3 h-3" />
            </button>
            <button
              ref={toolbarBwdBtnRef}
              type="button"
              data-testid="toolbar-layer-backward-btn"
              disabled={!canMoveOvBwd}
              aria-label="Send overlay backward"
              title={`Send overlay backward (Layer ${overlayBaseLayer}/${overlayMaxLayer}: ${overlayLayerLabel})`}
              onClick={() => {
                onMoveOverlay(selectedOverlay.id, 'backward');
                requestAnimationFrame(() => {
                  if (toolbarBwdBtnRef.current?.disabled) {
                    toolbarFwdBtnRef.current?.focus();
                  }
                });
              }}
              className="bg-white hover:bg-[#FFE600] disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:cursor-not-allowed p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer"
            >
              <ArrowDown className="w-3 h-3" />
            </button>
          </div>
          {onDuplicateOverlay && (
            <button
              type="button"
              data-testid="toolbar-duplicate-overlay-btn"
              aria-label="Duplicate overlay image"
              title="Duplicate overlay (Ctrl/Cmd+D or Ctrl/Cmd+C/V)"
              onClick={() => onDuplicateOverlay(selectedOverlay.id)}
              className="bg-white hover:bg-[#FFE600] border border-black p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer"
            >
              <Copy className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            aria-label="Remove overlay image"
            title="Remove overlay image"
            onClick={() => {
              onDeleteOverlay(selectedOverlay.id);
              onRestoreCanvasFocus?.();
            }}
            className="bg-white hover:bg-[#FF2E93] border border-black p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </>
      )}

      {targetElementLayer && (
        <div
          role="group"
          aria-label={`${targetElementLayer.label} layer controls`}
          data-testid="toolbar-layer-controls"
          className="flex items-center border-2 border-black bg-[#FFF6B3]"
        >
          <span
            title={`Layer: ${targetElementLayer.label} (Z-order ${targetElementLayerIdx + 1}/${card.layers.length})`}
            className="px-1 py-0.5 text-[10px] font-bold uppercase border-r border-black flex items-center gap-0.5 tabular-nums"
          >
            <Layers className="w-2.5 h-2.5" />
            <span>{targetElementLayerIdx + 1}/{card.layers.length}</span>
          </span>
          <button
            type="button"
            data-testid="toolbar-layer-visibility-btn"
            aria-pressed={targetElementLayer.visible}
            aria-label={`${targetElementLayer.visible ? 'Hide' : 'Show'} ${targetElementLayer.label} layer`}
            title={`${targetElementLayer.visible ? 'Hide' : 'Show'} ${targetElementLayer.label} layer (toggle back in [02] LAYERS)`}
            onClick={() => {
              onStopInlineEdit();
              onToggleLayer(targetElementLayer.id);
              if (targetElementLayer.visible) {
                onSelect(null);
                onRestoreCanvasFocus?.();
              }
            }}
            className={`${
              targetElementLayer.visible ? 'bg-[#FFE600]' : 'bg-[#FFF6B3]'
            } hover:bg-[#FF2E93] text-black border-r border-black p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer`}
          >
            {targetElementLayer.visible ? (
              <Eye className="w-3 h-3" />
            ) : (
              <EyeOff className="w-3 h-3" />
            )}
          </button>
          <button
            ref={elemLayerFwdBtnRef}
            type="button"
            data-testid="toolbar-layer-forward-btn"
            disabled={!canMoveElementLayerFwd}
            aria-label={`Bring ${targetElementLayer.label} layer forward`}
            title={`Bring ${targetElementLayer.label} layer forward`}
            onClick={() => {
              onMoveLayer(targetElementLayer.id, 'forward');
              requestAnimationFrame(() => {
                if (elemLayerFwdBtnRef.current?.disabled) {
                  elemLayerBwdBtnRef.current?.focus();
                }
              });
            }}
            className="bg-white hover:bg-[#FFE600] disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:cursor-not-allowed border-r border-black p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer"
          >
            <ArrowUp className="w-3 h-3" />
          </button>
          <button
            ref={elemLayerBwdBtnRef}
            type="button"
            data-testid="toolbar-layer-backward-btn"
            disabled={!canMoveElementLayerBwd}
            aria-label={`Send ${targetElementLayer.label} layer backward`}
            title={`Send ${targetElementLayer.label} layer backward`}
            onClick={() => {
              onMoveLayer(targetElementLayer.id, 'backward');
              requestAnimationFrame(() => {
                if (elemLayerBwdBtnRef.current?.disabled) {
                  elemLayerFwdBtnRef.current?.focus();
                }
              });
            }}
            className="bg-white hover:bg-[#FFE600] disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:cursor-not-allowed p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer"
          >
            <ArrowDown className="w-3 h-3" />
          </button>
        </div>
      )}

      <button
        type="button"
        aria-label="Clear selection"
        title="Clear selection (Esc)"
        onClick={() => {
          onStopInlineEdit();
          onSelect(null);
          onRestoreCanvasFocus?.();
        }}
        className="bg-white hover:bg-[#FF2E93] border border-black p-1 min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer"
      >
        <X className="w-3 h-3" />
      </button>
    </div>
  );
}
