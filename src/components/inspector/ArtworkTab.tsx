import { memo, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Frame,
  Image as ImageIcon,
  Layers,
  Plus,
  RotateCcw,
  Scissors,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  canMoveOverlay,
  getOverlayStackPosition,
  MAX_IMAGE_OVERLAYS,
  resolveCardFormatSpec,
  VALID_BLEND_MODES,
} from '../../core/presets';
import type {
  ArtworkBackdrop,
  ArtworkConfig,
  CardState,
  CardStyleConfig,
  CustomFrameConfig,
  ImageBlendMode,
  ImageOverlayLayer,
  ProceduralArtId,
} from '../../core/types';
import { useConfirmTimer } from '../../hooks/useConfirmTimer';
import {
  handleRangeKeyUpCommit,
  HiddenLayerBanner,
  InspectorSection,
} from './InspectorSection';
import { MediaTransformControls } from './MediaTransformControls';

interface ArtworkTabProps {
  card: CardState;
  selectedOverlayId: string | null;
  failedOverlayIds?: ReadonlySet<string>;
  onRetryFailedAssets?: () => void;
  onSelectOverlay: (id: string | null) => void;
  globalFileDrag: boolean;
  artworkDecodeState: 'idle' | 'loading' | 'ready' | 'error';
  frameDecodeState: 'idle' | 'loading' | 'ready' | 'error';
  frameLayerHidden?: boolean;
  artworkLayerHidden?: boolean;
  onShowArtworkLayer?: () => void;
  onShowFrameLayer?: () => void;
  onUpdateArtwork: (
    patch: Partial<ArtworkConfig> | ((prev: ArtworkConfig) => Partial<ArtworkConfig>),
    options?: { discrete?: boolean; coalesceKey?: string | null }
  ) => void;
  onCommitInlineEdit?: () => void;
  onCancelTransform?: (coalesceKey: string) => void;
  onUpdateStyle: (patch: Partial<CardStyleConfig>) => void;
  onUpdateCustomFrame: (patch: Partial<CustomFrameConfig>, coalesceKey?: string | null) => void;
  onUploadArtworkFile: (file: File) => void;
  onUploadOverlayFiles: (files: File[]) => void;
  onUploadMultipleArtworkOrOverlays: (files: File[]) => void;
  onUploadCustomFrameFile: (file: File) => void;
  onUpdateOverlay: (
    id: string,
    patch:
      | Partial<ImageOverlayLayer>
      | ((prev: ImageOverlayLayer) => Partial<ImageOverlayLayer>),
    options?: { discrete?: boolean; coalesceKey?: string | null }
  ) => void;
  onMoveOverlay: (id: string, direction: 'forward' | 'backward') => void;
  onDeleteOverlay: (id: string) => void;
  onDuplicateOverlay?: (id: string) => void;
}

const PROCEDURAL_ARTS: { id: ProceduralArtId; label: string }[] = [
  { id: 'solar-flare', label: 'Solar Flare' },
  { id: 'ironclad-golem', label: 'Ironclad Golem' },
  { id: 'void-breach', label: 'Void Breach' },
  { id: 'zine-obelisk', label: 'Zine Obelisk' },
];

const BACKDROP_OPTIONS: { id: ArtworkBackdrop; label: string }[] = [
  { id: 'dark', label: 'DARK' },
  { id: 'light', label: 'LIGHT' },
  { id: 'transparent', label: 'NONE' },
];

export const ArtworkTab = memo(function ArtworkTab({
  card,
  selectedOverlayId,
  failedOverlayIds,
  onRetryFailedAssets,
  onSelectOverlay,
  globalFileDrag,
  artworkDecodeState,
  frameDecodeState,
  frameLayerHidden = false,
  artworkLayerHidden = false,
  onShowArtworkLayer,
  onShowFrameLayer,
  onUpdateArtwork,
  onCommitInlineEdit,
  onCancelTransform,
  onUpdateStyle,
  onUpdateCustomFrame,
  onUploadArtworkFile,
  onUploadOverlayFiles,
  onUploadMultipleArtworkOrOverlays,
  onUploadCustomFrameFile,
  onUpdateOverlay,
  onMoveOverlay,
  onDeleteOverlay,
  onDuplicateOverlay,
}: ArtworkTabProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [overlayExpandTick, setOverlayExpandTick] = useState(0);
  const {
    value: confirmDeleteTarget,
    arm: armConfirmTarget,
    clear: clearConfirmTarget,
  } = useConfirmTimer<string | null>(null, 3000);
  const confirmDeleteArt = confirmDeleteTarget === 'art';
  const confirmDeleteFrame = confirmDeleteTarget === 'frame';
  const confirmDeleteOverlayId =
    confirmDeleteTarget?.startsWith('overlay:') ? confirmDeleteTarget.slice(8) : null;
  const prevSelOverlayRef = useRef<string | null>(selectedOverlayId);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const overlayInputRef = useRef<HTMLInputElement | null>(null);
  const frameInputRef = useRef<HTMLInputElement | null>(null);
  const mainArtUploadBtnRef = useRef<HTMLButtonElement | null>(null);
  const frameUploadBtnRef = useRef<HTMLButtonElement | null>(null);
  const overlayAddBtnRef = useRef<HTMLButtonElement | null>(null);
  const overlaySelectBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const overlayFwdBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const overlayBwdBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    if (selectedOverlayId && selectedOverlayId !== prevSelOverlayRef.current) {
      setOverlayExpandTick((n) => n + 1);
    }
    prevSelOverlayRef.current = selectedOverlayId;
  }, [selectedOverlayId]);

  useEffect(() => {
    if (!globalFileDrag) {
      setIsDragging(false);
    }
  }, [globalFileDrag]);

  const isCustomArtwork = card.artwork.mode === 'custom';
  const hasCachedCustomArtwork = Boolean(card.artwork.customDataUrl);
  const atOverlayLimit = card.overlays.length >= MAX_IMAGE_OVERLAYS;
  const currentBackdrop: ArtworkBackdrop =
    card.artwork.backdrop ??
    (card.preset === 'zine' || card.preset === 'minimal' ? 'light' : 'dark');
  const frameActive = Boolean(card.customFrame.enabled && card.customFrame.dataUrl);
  const hasCustomFrameSettingChange =
    card.customFrame.opacity !== 100 ||
    (card.customFrame.widthPct ?? 100) !== 100 ||
    (card.customFrame.heightPct ?? 100) !== 100 ||
    card.customFrame.fit !== 'stretch' ||
    card.customFrame.hidePresetFrame ||
    card.customFrame.scaleToBleed;

  const activeOverlay =
    selectedOverlayId !== null
      ? card.overlays.find((o) => o.id === selectedOverlayId) ?? null
      : null;

  const latestStackSourceRef = useRef({ overlays: card.overlays, layers: card.layers });
  latestStackSourceRef.current = { overlays: card.overlays, layers: card.layers };
  const overlayOrderSig =
    card.overlays.map((ov) => `${ov.id}:${ov.baseLayer}:${ov.localZIndex}`).join('|') +
    '||' +
    card.layers.map((l) => l.id).join(',');

  const overlayStackMeta = useMemo(() => {
    const { overlays, layers } = latestStackSourceRef.current;
    const map = new Map<
      string,
      {
        baseLayer: number;
        maxLayer: number;
        layerLabel: string;
        groupSize: number;
        localZ: number;
        canFwd: boolean;
        canBwd: boolean;
      }
    >();
    for (const ov of overlays) {
      const stackPos = getOverlayStackPosition(overlays, layers, ov.id);
      map.set(ov.id, {
        baseLayer: stackPos?.baseLayer ?? layers.length,
        maxLayer: stackPos?.maxLayer ?? layers.length,
        layerLabel: stackPos?.layerLabel ?? 'Stats Footer',
        groupSize: stackPos?.groupSize ?? 1,
        localZ: (stackPos?.localZIndex ?? 0) + 1,
        canFwd: canMoveOverlay(overlays, layers, ov.id, 'forward'),
        canBwd: canMoveOverlay(overlays, layers, ov.id, 'backward'),
      });
    }
    return map;
  }, [overlayOrderSig]);

  const isFileDrag = (e: DragEvent<HTMLDivElement>) =>
    Array.from(e.dataTransfer?.types ?? []).includes('Files');

  const handleDrop = (_e: DragEvent<HTMLDivElement>) => {
    setIsDragging(false);
  };

  return (
    <>
      {artworkLayerHidden && (
        <HiddenLayerBanner
          message="Artwork layer is hidden in [02] Layers."
          actionLabel={onShowArtworkLayer ? 'SHOW ARTWORK LAYER' : undefined}
          onAction={
            onShowArtworkLayer
              ? () => {
                  onShowArtworkLayer();
                  requestAnimationFrame(() => mainArtUploadBtnRef.current?.focus());
                }
              : undefined
          }
        />
      )}

      {/* 1. Primary Artwork Upload Dropzone */}
      <div
        onDragEnter={(e) => {
          if (!isFileDrag(e)) return;
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragOver={(e) => {
          if (!isFileDrag(e)) return;
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setIsDragging(false);
          }
        }}
        onDrop={handleDrop}
        className={`border-[3px] border-dashed border-black p-2.5 text-center transition-colors ${
          isDragging ? 'bg-[#FFE600]' : 'bg-[#FFF6B3]'
        }`}
      >
        <Upload className="w-5 h-5 mx-auto mb-1 text-black" />
        <p className="text-[10.5px] font-bold uppercase">
          DROP IMAGES HERE OR BROWSE
        </p>
        <p className="text-[10px] text-black mt-0.5 mb-2">
          SELECT 1 FOR MAIN ART · OR MULTI-SELECT TO COMPOSITE
        </p>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".png,.jpg,.jpeg,.webp,.svg,.avif,.gif,.bmp,image/png,image/jpeg,image/webp,image/svg+xml,image/avif,image/gif,image/bmp"
          aria-label="Upload Custom Artwork Image"
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length === 1) {
              onUploadArtworkFile(files[0]);
            } else if (files.length > 1) {
              onUploadMultipleArtworkOrOverlays(files);
            }
            e.target.value = '';
          }}
        />
        <input
          ref={overlayInputRef}
          type="file"
          multiple
          accept=".png,.jpg,.jpeg,.webp,.svg,.avif,.gif,.bmp,image/png,image/jpeg,image/webp,image/svg+xml,image/avif,image/gif,image/bmp"
          aria-label="Add Composite Overlay Images"
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length > 0) onUploadOverlayFiles(files);
            e.target.value = '';
          }}
        />
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          <button
            ref={mainArtUploadBtnRef}
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[24px] nb-btn-sm bg-white hover:bg-[#FFE600] text-black px-2.5 py-1 text-[10px] font-bold uppercase cursor-pointer"
          >
            MAIN ARTWORK
          </button>
          <button
            type="button"
            disabled={atOverlayLimit}
            onClick={() => overlayInputRef.current?.click()}
            title={
              atOverlayLimit
                ? `Composite overlay limit (${MAX_IMAGE_OVERLAYS}/${MAX_IMAGE_OVERLAYS}) reached`
                : 'Add independent overlay images'
            }
            className="min-h-[24px] nb-btn-sm bg-[#FF2E93] hover:bg-black hover:text-[#FFE600] text-black disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:shadow-none disabled:cursor-not-allowed px-2.5 py-1 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-1"
          >
            <Plus className="w-3 h-3" />
            <span>
              {atOverlayLimit ? `MAX (${MAX_IMAGE_OVERLAYS}/${MAX_IMAGE_OVERLAYS})` : 'ADD OVERLAYS'}
            </span>
          </button>
        </div>

        {isCustomArtwork && (card.artwork.customFileName || artworkDecodeState === 'error') && (
          <div className="mt-2 bg-black text-[#FFE600] px-2 py-1 text-[10px] font-bold flex items-center justify-between gap-1.5">
            <span className="truncate min-w-0">
              {artworkDecodeState === 'loading'
                ? `DECODING: ${card.artwork.customFileName || 'custom image'}`
                : artworkDecodeState === 'error'
                  ? `ERROR: ${card.artwork.customFileName || 'custom image'}`
                  : `LOADED: ${card.artwork.customFileName}`}
            </span>
            {artworkDecodeState === 'error' && onRetryFailedAssets && (
              <button
                type="button"
                onClick={onRetryFailedAssets}
                className="min-h-[24px] bg-[#FFE600] hover:bg-[#FF2E93] text-black border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer shrink-0"
              >
                RETRY
              </button>
            )}
          </div>
        )}

        {!isCustomArtwork && hasCachedCustomArtwork && (
          <div className="mt-2 flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                onUpdateArtwork({ mode: 'custom' });
                requestAnimationFrame(() => mainArtUploadBtnRef.current?.focus());
              }}
              className="flex-1 min-h-[24px] bg-[#FFE600] hover:bg-black hover:text-[#FFE600] text-black border-2 border-black px-2 py-1 text-[10px] font-bold uppercase truncate cursor-pointer"
              title={`Switch back to uploaded image: ${card.artwork.customFileName ?? 'custom image'}`}
            >
              USE UPLOADED: {card.artwork.customFileName || 'CUSTOM IMG'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (confirmDeleteArt) {
                  clearConfirmTarget();
                  onUpdateArtwork({
                    mode: 'procedural',
                    customDataUrl: null,
                    customFileName: null,
                  });
                  requestAnimationFrame(() => mainArtUploadBtnRef.current?.focus());
                } else {
                  armConfirmTarget('art');
                }
              }}
              title={
                confirmDeleteArt
                  ? 'Click again to remove cached custom artwork'
                  : 'Remove cached custom artwork'
              }
              aria-label={
                confirmDeleteArt
                  ? 'Confirm remove cached custom artwork'
                  : 'Remove cached custom artwork'
              }
              className={`min-w-[24px] min-h-[24px] text-black border-2 border-black p-1 cursor-pointer shrink-0 flex items-center justify-center text-[10px] font-bold uppercase ${
                confirmDeleteArt
                  ? 'bg-[#FF2E93] px-1.5'
                  : 'bg-white hover:bg-[#FF2E93]'
              }`}
            >
              {confirmDeleteArt ? 'SURE?' : <Trash2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        )}
      </div>

      {/* 2. Built-in Procedural Sample Art */}
      <div className="border-2 border-black p-2 bg-white space-y-1.5">
        <div className="flex items-center justify-between gap-1">
          <span className="text-[10px] font-bold uppercase flex items-center gap-1">
            <ImageIcon className="w-3.5 h-3.5" />
            PROCEDURAL SAMPLE ART
          </span>
          {isCustomArtwork && (
            <button
              type="button"
              onClick={() => {
                onUpdateArtwork({ mode: 'procedural' });
                requestAnimationFrame(() => mainArtUploadBtnRef.current?.focus());
              }}
              className="min-h-[24px] bg-[#FF2E93] hover:bg-black hover:text-[#FFE600] text-black border-2 border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer"
            >
              REVERT
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {PROCEDURAL_ARTS.map((art) => {
            const isActive = !isCustomArtwork && card.artwork.proceduralId === art.id;
            return (
              <button
                key={art.id}
                type="button"
                aria-pressed={isActive}
                onClick={() =>
                  onUpdateArtwork({
                    mode: 'procedural',
                    proceduralId: art.id,
                  })
                }
                className={`min-h-[24px] px-2 py-1 border-2 border-black text-[10px] font-bold uppercase cursor-pointer ${
                  isActive
                    ? 'bg-[#FFE600] shadow-[2px_2px_0_0_#000]'
                    : 'bg-white hover:bg-[#FFF6B3]'
                }`}
              >
                {art.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Main Artwork Scale / Pan / Frame Height / Fit / Orientation */}
      <div className="border-2 border-black p-2 bg-white space-y-2">
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-bold uppercase">IMAGE FIT</span>
            {!isCustomArtwork && (
              <span className="bg-[#FFF6B3] border border-black px-1 py-0.5 text-[10px] font-bold uppercase">
                CUSTOM IMG ONLY
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 border-2 border-black">
            {(['cover', 'contain'] as const).map((fit) => (
              <button
                key={fit}
                type="button"
                disabled={!isCustomArtwork}
                onClick={() => onUpdateArtwork({ fit })}
                aria-pressed={card.artwork.fit === fit}
                className={`min-h-[24px] py-1 text-[11px] font-bold uppercase border-r-2 last:border-r-0 border-black disabled:cursor-not-allowed ${
                  card.artwork.fit === fit
                    ? 'bg-black text-[#FFE600] disabled:bg-black disabled:text-[#FFE600] disabled:border-dashed cursor-pointer'
                    : 'bg-white text-black hover:bg-[#FFF6B3] disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed cursor-pointer'
                }`}
              >
                {fit}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="block text-[10px] font-bold uppercase mb-1">
            ARTWORK BACKDROP
          </span>
          <div
            role="group"
            aria-label="Artwork Backdrop"
            className="grid grid-cols-3 border-2 border-black"
          >
            {BACKDROP_OPTIONS.map((opt) => {
              const selected = currentBackdrop === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateArtwork({ backdrop: opt.id })}
                  aria-pressed={selected}
                  className={`min-h-[24px] py-1 text-[10.5px] font-bold uppercase cursor-pointer border-r-2 last:border-r-0 border-black ${
                    selected
                      ? 'bg-black text-[#FFE600]'
                      : 'bg-white text-black hover:bg-[#FFF6B3]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2 border-t-2 border-black pt-2">
          <p className="text-[10px] font-bold uppercase text-black">
            ART PAN (OR DRAG CANVAS)
          </p>
          <div>
            <div className="flex justify-between text-[10px] font-bold uppercase mb-1 tabular-nums">
              <label htmlFor="art-pan-x">PAN X</label>
              <span>{card.artwork.panX}%</span>
            </div>
            <input
              id="art-pan-x"
              type="range"
              min={-200}
              max={200}
              step={1}
              value={card.artwork.panX}
              onChange={(e) =>
                onUpdateArtwork({ panX: Number(e.target.value) }, { coalesceKey: 'artwork:panX' })
              }
              onPointerUp={() => onCommitInlineEdit?.()}
              onBlur={() => onCommitInlineEdit?.()}
              onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
              className="nb-range"
            />
          </div>

          <div>
            <div className="flex justify-between text-[10px] font-bold uppercase mb-1 tabular-nums">
              <label htmlFor="art-pan-y">PAN Y</label>
              <span>{card.artwork.panY}%</span>
            </div>
            <input
              id="art-pan-y"
              type="range"
              min={-200}
              max={200}
              step={1}
              value={card.artwork.panY}
              onChange={(e) =>
                onUpdateArtwork({ panY: Number(e.target.value) }, { coalesceKey: 'artwork:panY' })
              }
              onPointerUp={() => onCommitInlineEdit?.()}
              onBlur={() => onCommitInlineEdit?.()}
              onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
              className="nb-range"
            />
          </div>

          <div>
            <div className="flex justify-between text-[10px] font-bold uppercase mb-1 tabular-nums">
              <label htmlFor="art-frame-height">ART BOX HEIGHT</label>
              <span>{card.style.artHeightPct}%</span>
            </div>
            <input
              id="art-frame-height"
              type="range"
              min={20}
              max={60}
              step={1}
              value={card.style.artHeightPct}
              onChange={(e) => onUpdateStyle({ artHeightPct: Number(e.target.value) })}
              onPointerUp={() => onCommitInlineEdit?.()}
              onBlur={() => onCommitInlineEdit?.()}
              onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
              className="nb-range"
            />
          </div>

          <MediaTransformControls
            prefixId="art"
            scaleLabel="ART SCALE"
            scale={card.artwork.zoom}
            hasNonUniformScale={
              card.artwork.scaleX !== undefined || card.artwork.scaleY !== undefined
            }
            rotation={card.artwork.rotation ?? 0}
            flipX={Boolean(card.artwork.flipX)}
            flipY={Boolean(card.artwork.flipY)}
            onScaleChange={(zoom, discrete, coalesceKey) =>
              onUpdateArtwork(
                { zoom, scaleX: undefined, scaleY: undefined },
                { discrete, coalesceKey }
              )
            }
            onRotationChange={(rotation, discrete, coalesceKey) =>
              onUpdateArtwork({ rotation }, { discrete, coalesceKey })
            }
            onCommitInlineEdit={onCommitInlineEdit}
            onCancelTransform={onCancelTransform}
            onToggleFlipX={() =>
              onUpdateArtwork({ flipX: !card.artwork.flipX }, { discrete: true })
            }
            onToggleFlipY={() =>
              onUpdateArtwork({ flipY: !card.artwork.flipY }, { discrete: true })
            }
            onResetTransform={() =>
              onUpdateArtwork(
                {
                  fit: 'cover',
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
                { discrete: true }
              )
            }
          />

          <div className="space-y-1.5 border-t border-black pt-2">
            <div>
              <label htmlFor="art-opacity-range" className="flex justify-between text-[10px] font-bold uppercase tabular-nums">
                <span>ARTWORK OPACITY</span>
                <span>{Math.round(card.artwork.opacity ?? 100)}%</span>
              </label>
              <input
                id="art-opacity-range"
                type="range"
                aria-label="Artwork opacity"
                min={0}
                max={100}
                step={1}
                value={Math.round(card.artwork.opacity ?? 100)}
                onChange={(e) =>
                  onUpdateArtwork(
                    { opacity: Number(e.target.value) },
                    { coalesceKey: 'artwork:opacity' }
                  )
                }
                onPointerUp={() => onCommitInlineEdit?.()}
                onBlur={() => onCommitInlineEdit?.()}
                onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
                className="nb-range"
              />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label htmlFor="art-scale-x-range" className="flex justify-between text-[10px] font-bold uppercase tabular-nums">
                  <span>SCALE X</span>
                  <span>{Math.round(card.artwork.scaleX ?? card.artwork.zoom)}%</span>
                </label>
                <input
                  id="art-scale-x-range"
                  type="range"
                  aria-label="Artwork horizontal scale"
                  min={10}
                  max={300}
                  step={1}
                  value={Math.round(card.artwork.scaleX ?? card.artwork.zoom)}
                  onChange={(e) => {
                    const nextX = Number(e.target.value);
                    const curY = Math.round(card.artwork.scaleY ?? card.artwork.zoom);
                    onUpdateArtwork(
                      { zoom: Math.round((nextX + curY) / 2), scaleX: nextX, scaleY: curY },
                      { coalesceKey: 'artwork:scaleX' }
                    );
                  }}
                  onPointerUp={() => onCommitInlineEdit?.()}
                  onBlur={() => onCommitInlineEdit?.()}
                  onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
                  className="nb-range"
                />
              </div>
              <div>
                <label htmlFor="art-scale-y-range" className="flex justify-between text-[10px] font-bold uppercase tabular-nums">
                  <span>SCALE Y</span>
                  <span>{Math.round(card.artwork.scaleY ?? card.artwork.zoom)}%</span>
                </label>
                <input
                  id="art-scale-y-range"
                  type="range"
                  aria-label="Artwork vertical scale"
                  min={10}
                  max={300}
                  step={1}
                  value={Math.round(card.artwork.scaleY ?? card.artwork.zoom)}
                  onChange={(e) => {
                    const nextY = Number(e.target.value);
                    const curX = Math.round(card.artwork.scaleX ?? card.artwork.zoom);
                    onUpdateArtwork(
                      { zoom: Math.round((curX + nextY) / 2), scaleX: curX, scaleY: nextY },
                      { coalesceKey: 'artwork:scaleY' }
                    );
                  }}
                  onPointerUp={() => onCommitInlineEdit?.()}
                  onBlur={() => onCommitInlineEdit?.()}
                  onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
                  className="nb-range"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Collapsible Custom Frame Overlay */}
      <InspectorSection
        testId="section-custom-frame"
        title="CUSTOM FRAME OVERLAY"
        icon={<Frame className="w-3.5 h-3.5 shrink-0" />}
        badge={card.customFrame.enabled && card.customFrame.dataUrl ? 'ON' : undefined}
        defaultOpen={Boolean(card.customFrame.dataUrl)}
        autoOpenWhen={Boolean(card.customFrame.dataUrl)}
        action={
          <>
            <input
              ref={frameInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.webp,.svg,.avif,.gif,.bmp,image/png,image/jpeg,image/webp,image/svg+xml,image/avif,image/gif,image/bmp"
              aria-label="Upload Custom Card Frame"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadCustomFrameFile(file);
                e.target.value = '';
              }}
            />
            <button
              ref={frameUploadBtnRef}
              type="button"
              onClick={() => frameInputRef.current?.click()}
              className="min-h-[24px] bg-[#FFE600] hover:bg-black hover:text-[#FFE600] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer"
            >
              {card.customFrame.dataUrl ? 'CHANGE' : 'UPLOAD'}
            </button>
          </>
        }
      >
        {!card.customFrame.dataUrl ? (
          <p className="text-[10px] font-bold text-black">
            Upload a transparent PNG or SVG border frame overlay over your card layout.
          </p>
        ) : (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-1.5 bg-[#FFF6B3] border border-black px-1.5 py-1">
              <span className="text-[10px] font-bold truncate flex-1 min-w-0">
                {card.customFrame.fileName || 'custom-frame.png'}
              </span>
              {frameDecodeState === 'error' && (
                <>
                  <span
                    title="Custom frame image failed to decode"
                    className="bg-[#FF2E93] text-black border border-black px-1 py-0 text-[10px] font-bold uppercase shrink-0"
                  >
                    ERR
                  </span>
                  {onRetryFailedAssets && (
                    <button
                      type="button"
                      onClick={onRetryFailedAssets}
                      className="min-h-[24px] bg-black hover:bg-[#FF2E93] text-[#FFE600] hover:text-black border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer shrink-0"
                    >
                      RETRY
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  if (confirmDeleteFrame) {
                    clearConfirmTarget();
                    onUpdateCustomFrame({
                      enabled: false,
                      dataUrl: null,
                      fileName: null,
                      opacity: 100,
                      widthPct: 100,
                      heightPct: 100,
                      fit: 'stretch',
                      hidePresetFrame: false,
                      scaleToBleed: false,
                    });
                    requestAnimationFrame(() => frameUploadBtnRef.current?.focus());
                  } else {
                    armConfirmTarget('frame');
                  }
                }}
                title={confirmDeleteFrame ? 'Click again to remove custom frame' : 'Remove custom frame'}
                aria-label={
                  confirmDeleteFrame ? 'Confirm remove custom frame' : 'Remove custom frame'
                }
                className={`border border-black p-1 min-w-[24px] min-h-[24px] flex items-center justify-center cursor-pointer shrink-0 text-[10px] font-bold uppercase ${
                  confirmDeleteFrame ? 'bg-[#FF2E93] text-black px-1.5' : 'bg-white hover:bg-[#FF2E93]'
                }`}
              >
                {confirmDeleteFrame ? 'SURE?' : <Trash2 className="w-3 h-3" />}
              </button>
            </div>

            {frameLayerHidden && frameActive && (
              <HiddenLayerBanner
                message="Frame layer is hidden in [02] Layers."
                actionLabel={onShowFrameLayer ? 'SHOW FRAME LAYER' : undefined}
                onAction={
                  onShowFrameLayer
                    ? () => {
                        onShowFrameLayer();
                        requestAnimationFrame(() => frameUploadBtnRef.current?.focus());
                      }
                    : undefined
                }
              />
            )}

            <div className="grid grid-cols-2 gap-1">
              <label className="flex items-center justify-between border border-black bg-[#FFF6B3] px-1.5 py-1 text-[10px] font-bold uppercase cursor-pointer">
                <span>ENABLE</span>
                <input
                  type="checkbox"
                  checked={card.customFrame.enabled}
                  onChange={(e) => onUpdateCustomFrame({ enabled: e.target.checked })}
                  className="nb-checkbox"
                />
              </label>
              <label
                className={`flex items-center justify-between border border-black bg-[#FFF6B3] px-1.5 py-1 text-[10px] font-bold uppercase ${
                  frameActive ? 'cursor-pointer' : 'border-dashed cursor-not-allowed'
                }`}
              >
                <span>HIDE VECTOR</span>
                <input
                  type="checkbox"
                  disabled={!frameActive}
                  checked={card.customFrame.hidePresetFrame}
                  onChange={(e) =>
                    onUpdateCustomFrame({ hidePresetFrame: e.target.checked })
                  }
                  className="nb-checkbox disabled:cursor-not-allowed"
                />
              </label>
            </div>

            <label
              className={`flex items-center justify-between border border-black px-1.5 py-1 text-[10px] font-bold uppercase ${
                frameActive ? 'bg-white cursor-pointer' : 'bg-[#FFF6B3] border-dashed cursor-not-allowed'
              }`}
            >
              <span>
                SCALE TO BLEED (+
                {Number(
                  resolveCardFormatSpec(card.format, card.customSize, card.bleedPreset).bleedMm.toFixed(2)
                )}
                MM)
              </span>
              <input
                type="checkbox"
                disabled={!frameActive}
                data-testid="custom-frame-scale-bleed"
                checked={card.customFrame.scaleToBleed}
                onChange={(e) => onUpdateCustomFrame({ scaleToBleed: e.target.checked })}
                className="nb-checkbox disabled:cursor-not-allowed"
              />
            </label>

            <div className="grid grid-cols-3 border border-black bg-white">
              {(['stretch', 'cover', 'contain'] as const).map((fitMode) => (
                <button
                  key={fitMode}
                  type="button"
                  disabled={!frameActive}
                  aria-pressed={card.customFrame.fit === fitMode}
                  onClick={() => onUpdateCustomFrame({ fit: fitMode })}
                  className={`min-h-[24px] py-0.5 text-[10px] font-bold uppercase border-r last:border-r-0 border-black disabled:bg-[#FFF6B3] disabled:text-black disabled:line-through disabled:cursor-not-allowed ${
                    card.customFrame.fit === fitMode
                      ? 'bg-black text-[#FFE600] cursor-pointer'
                      : 'bg-white text-black hover:bg-[#FFF6B3] cursor-pointer'
                  }`}
                >
                  {fitMode}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="custom-frame-opacity"
                className="text-[10px] font-bold uppercase shrink-0 tabular-nums w-24"
              >
                OPACITY {card.customFrame.opacity}%
              </label>
              <input
                id="custom-frame-opacity"
                type="range"
                aria-label="Custom frame opacity"
                disabled={!frameActive}
                min={0}
                max={100}
                step={2}
                value={card.customFrame.opacity}
                onChange={(e) =>
                  onUpdateCustomFrame(
                    { opacity: Number(e.target.value) },
                    'frame:opacity'
                  )
                }
                onPointerUp={() => onCommitInlineEdit?.()}
                onBlur={() => onCommitInlineEdit?.()}
                onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
                className="nb-range flex-1 disabled:cursor-not-allowed"
              />
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label htmlFor="custom-frame-scale-w" className="flex justify-between text-[10px] font-bold tabular-nums">
                  <span>SCALE W</span>
                  <span>{card.customFrame.widthPct ?? 100}%</span>
                </label>
                <input
                  id="custom-frame-scale-w"
                  type="range"
                  aria-label="Custom frame width scale"
                  disabled={!frameActive}
                  min={50}
                  max={150}
                  step={1}
                  value={card.customFrame.widthPct ?? 100}
                  onChange={(e) =>
                    onUpdateCustomFrame(
                      { widthPct: Number(e.target.value) },
                      'frame:scaleX'
                    )
                  }
                  onPointerUp={() => onCommitInlineEdit?.()}
                  onBlur={() => onCommitInlineEdit?.()}
                  onKeyUp={(e) => {
                    if (
                      e.key === 'ArrowLeft' ||
                      e.key === 'ArrowRight' ||
                      e.key === 'ArrowUp' ||
                      e.key === 'ArrowDown' ||
                      e.key === 'Home' ||
                      e.key === 'End' ||
                      e.key === 'PageUp' ||
                      e.key === 'PageDown'
                    ) {
                      onCommitInlineEdit?.();
                    }
                  }}
                  className="nb-range disabled:cursor-not-allowed"
                />
              </div>
              <div>
                <label htmlFor="custom-frame-scale-h" className="flex justify-between text-[10px] font-bold tabular-nums">
                  <span>SCALE H</span>
                  <span>{card.customFrame.heightPct ?? 100}%</span>
                </label>
                <input
                  id="custom-frame-scale-h"
                  type="range"
                  aria-label="Custom frame height scale"
                  disabled={!frameActive}
                  min={50}
                  max={150}
                  step={1}
                  value={card.customFrame.heightPct ?? 100}
                  onChange={(e) =>
                    onUpdateCustomFrame(
                      { heightPct: Number(e.target.value) },
                      'frame:scaleY'
                    )
                  }
                  onPointerUp={() => onCommitInlineEdit?.()}
                  onBlur={() => onCommitInlineEdit?.()}
                  onKeyUp={(e) => {
                    if (
                      e.key === 'ArrowLeft' ||
                      e.key === 'ArrowRight' ||
                      e.key === 'ArrowUp' ||
                      e.key === 'ArrowDown' ||
                      e.key === 'Home' ||
                      e.key === 'End' ||
                      e.key === 'PageUp' ||
                      e.key === 'PageDown'
                    ) {
                      onCommitInlineEdit?.();
                    }
                  }}
                  className="nb-range disabled:cursor-not-allowed"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={!frameActive || !hasCustomFrameSettingChange}
              onClick={() =>
                onUpdateCustomFrame({
                  opacity: 100,
                  widthPct: 100,
                  heightPct: 100,
                  fit: 'stretch',
                  hidePresetFrame: false,
                  scaleToBleed: false,
                })
              }
              className="min-h-[24px] nb-btn-sm w-full bg-white hover:bg-[#FFE600] disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:shadow-none disabled:cursor-not-allowed py-1 text-[10px] font-bold uppercase cursor-pointer flex items-center justify-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              <span>RESET FRAME SETTINGS</span>
            </button>
          </div>
        )}
      </InspectorSection>

      {/* 5. Collapsible Independent Composite Overlay Stack (Defaults to 7/7) */}
      <InspectorSection
        testId="section-composite-overlays"
        title="COMPOSITE IMAGES"
        badge={`${card.overlays.length}/${MAX_IMAGE_OVERLAYS}`}
        icon={<Layers className="w-3.5 h-3.5 shrink-0" />}
        defaultOpen={card.overlays.length > 0}
        autoOpenWhen={card.overlays.length > 0}
        expandTrigger={overlayExpandTick}
        action={
          <button
            ref={overlayAddBtnRef}
            type="button"
            disabled={atOverlayLimit}
            onClick={() => overlayInputRef.current?.click()}
            title={
              atOverlayLimit
                ? `Composite overlay limit (${MAX_IMAGE_OVERLAYS}/${MAX_IMAGE_OVERLAYS}) reached`
                : 'Upload composite overlay images'
            }
            className="min-h-[24px] bg-[#FFF6B3] hover:bg-[#FFE600] disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:cursor-not-allowed border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer"
          >
            {atOverlayLimit ? `MAX ${MAX_IMAGE_OVERLAYS}` : '+ MULTI-UPLOAD'}
          </button>
        }
      >
        {card.overlays.length === 0 ? (
          <p className="text-[10px] font-bold text-black">
            Upload 1 or multiple PNG/SVG stickers, characters, or effects to composite independently on top of the card (Layer 7/7).
          </p>
        ) : (
          <>
            <ul className="space-y-1 max-h-32 overflow-y-auto nb-scroll p-1">
              {[...card.overlays].reverse().map((ov) => {
                const isSel = activeOverlay?.id === ov.id;
                const stackMeta = overlayStackMeta.get(ov.id) ?? {
                  baseLayer: card.layers.length,
                  maxLayer: card.layers.length,
                  layerLabel: 'Stats Footer',
                  groupSize: 1,
                  localZ: 1,
                  canFwd: false,
                  canBwd: false,
                };
                const { baseLayer, maxLayer, layerLabel, groupSize, localZ, canFwd, canBwd } =
                  stackMeta;
                const depthBadge =
                  groupSize > 1 ? `L${baseLayer}·#${localZ}` : `L${baseLayer}/${maxLayer}`;
                const confirmingDel = confirmDeleteOverlayId === ov.id;
                return (
                  <li
                    key={ov.id}
                    className={`border-2 border-black px-1.5 py-1 flex flex-col gap-1 ${
                      isSel ? 'bg-[#FFE600]' : 'bg-[#FFF6B3]'
                    } ${ov.visible ? '' : 'border-dashed'}`}
                  >
                    <div className="flex items-center gap-1 min-w-0">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateOverlay(ov.id, { visible: !ov.visible }, { discrete: true })
                        }
                        aria-label={`${ov.visible ? 'Hide' : 'Show'} ${ov.name}`}
                        aria-pressed={ov.visible}
                        className="p-1 min-w-[24px] min-h-[24px] flex items-center justify-center bg-white border border-black cursor-pointer shrink-0"
                      >
                        {ov.visible ? (
                          <Eye className="w-3 h-3" />
                        ) : (
                          <EyeOff className="w-3 h-3" />
                        )}
                      </button>
                      <button
                        ref={(el) => {
                          overlaySelectBtnRefs.current[ov.id] = el;
                        }}
                        type="button"
                        title={ov.name}
                        aria-pressed={isSel}
                        onClick={() => onSelectOverlay(ov.id)}
                        className={`flex-1 min-w-0 min-h-[24px] text-left text-[10px] font-bold truncate cursor-pointer ${
                          ov.visible ? '' : 'line-through'
                        }`}
                      >
                        {ov.name}
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1 min-w-0">
                        <span
                          title={`Layer ${baseLayer}/${maxLayer} (${layerLabel}) · Stack #${localZ}/${groupSize}`}
                          className="bg-black text-[#FFE600] px-1 py-0 text-[10px] font-bold tabular-nums shrink-0"
                        >
                          {depthBadge}
                        </span>
                        {failedOverlayIds?.has(ov.id) && (
                          <>
                            <span
                              title="Image failed to decode"
                              className="bg-[#FF2E93] text-black border border-black px-1 py-0 text-[10px] font-bold uppercase shrink-0"
                            >
                              ERR
                            </span>
                            {onRetryFailedAssets && (
                              <button
                                type="button"
                                aria-label={`Retry decoding ${ov.name}`}
                                onClick={onRetryFailedAssets}
                                className="min-h-[24px] bg-black hover:bg-[#FF2E93] text-[#FFE600] hover:text-black border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer shrink-0"
                              >
                                RETRY
                              </button>
                            )}
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          ref={(el) => {
                            overlayFwdBtnRefs.current[ov.id] = el;
                          }}
                          type="button"
                          disabled={!canFwd}
                          aria-label={`Bring ${ov.name} forward`}
                          onClick={() => {
                            onMoveOverlay(ov.id, 'forward');
                            requestAnimationFrame(() => {
                              const fwdBtn = overlayFwdBtnRefs.current[ov.id];
                              if (fwdBtn?.disabled) {
                                overlayBwdBtnRefs.current[ov.id]?.focus();
                              } else {
                                fwdBtn?.focus();
                              }
                            });
                          }}
                          className="p-1 min-w-[24px] min-h-[24px] flex items-center justify-center bg-white border border-black disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:cursor-not-allowed cursor-pointer"
                          title={`Bring forward (Layer ${baseLayer}/${maxLayer}: ${layerLabel})`}
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          ref={(el) => {
                            overlayBwdBtnRefs.current[ov.id] = el;
                          }}
                          type="button"
                          disabled={!canBwd}
                          aria-label={`Send ${ov.name} backward`}
                          onClick={() => {
                            onMoveOverlay(ov.id, 'backward');
                            requestAnimationFrame(() => {
                              const bwdBtn = overlayBwdBtnRefs.current[ov.id];
                              if (bwdBtn?.disabled) {
                                overlayFwdBtnRefs.current[ov.id]?.focus();
                              } else {
                                bwdBtn?.focus();
                              }
                            });
                          }}
                          className="p-1 min-w-[24px] min-h-[24px] flex items-center justify-center bg-white border border-black disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:cursor-not-allowed cursor-pointer"
                          title={`Send backward (Layer ${baseLayer}/${maxLayer}: ${layerLabel})`}
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        {onDuplicateOverlay && (
                          <button
                            type="button"
                            aria-label={`Duplicate ${ov.name}`}
                            title={`Duplicate ${ov.name}`}
                            onClick={() => onDuplicateOverlay(ov.id)}
                            className="p-1 min-w-[24px] min-h-[24px] flex items-center justify-center bg-white hover:bg-[#FFE600] border border-black cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={
                            confirmingDel ? `Confirm delete ${ov.name}` : `Delete ${ov.name}`
                          }
                          onClick={() => {
                            if (confirmingDel) {
                              const reversed = [...card.overlays].reverse();
                              const idx = reversed.findIndex((o) => o.id === ov.id);
                              const fallbackOverlay = reversed[idx + 1] ?? reversed[idx - 1] ?? null;
                              clearConfirmTarget();
                              onDeleteOverlay(ov.id);
                              requestAnimationFrame(() => {
                                if (fallbackOverlay) {
                                  overlaySelectBtnRefs.current[fallbackOverlay.id]?.focus();
                                } else {
                                  overlayAddBtnRef.current?.focus();
                                }
                              });
                            } else {
                              armConfirmTarget(`overlay:${ov.id}`);
                            }
                          }}
                          className={`p-1 min-w-[24px] min-h-[24px] flex items-center justify-center border border-black cursor-pointer text-[10px] font-bold uppercase ${
                            confirmingDel
                              ? 'bg-[#FF2E93] text-black px-1.5'
                              : 'bg-white hover:bg-[#FF2E93]'
                          }`}
                          title={confirmingDel ? `Click again to delete ${ov.name}` : 'Delete overlay'}
                        >
                          {confirmingDel ? 'SURE?' : <Trash2 className="w-3 h-3" />}
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            {!activeOverlay ? (
              <p className="text-[10px] font-bold uppercase text-black bg-[#FFF6B3] border border-black px-2 py-1.5">
                Select an overlay image above or click it on the canvas to transform &amp; blend.
              </p>
            ) : (
              <div className="border-t-2 border-black pt-2 space-y-2">
                <div className="flex items-center justify-between gap-1">
                  <div className="min-w-0 flex items-center gap-1">
                    <span
                      title={activeOverlay.name}
                      className="text-[10px] font-bold uppercase truncate"
                    >
                      ACTIVE: {activeOverlay.name}
                    </span>
                    {!activeOverlay.visible && (
                      <span className="bg-black text-[#FFE600] px-1 text-[10px] font-bold uppercase shrink-0">
                        HIDDEN ON CANVAS
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-pressed={activeOverlay.clipToArtBox}
                    onClick={() =>
                      onUpdateOverlay(
                        activeOverlay.id,
                        { clipToArtBox: !activeOverlay.clipToArtBox },
                        { discrete: true }
                      )
                    }
                    className={`min-h-[24px] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-1 shrink-0 ${
                      activeOverlay.clipToArtBox ? 'bg-black text-[#FFE600]' : 'bg-[#FFF6B3]'
                    }`}
                  >
                    <Scissors className="w-2.5 h-2.5" />
                    <span>{activeOverlay.clipToArtBox ? 'CLIP TO ART' : 'FULL CARD'}</span>
                  </button>
                </div>

                <MediaTransformControls
                  key={activeOverlay.id}
                  prefixId="overlay"
                  coalescePrefix={`overlay-${activeOverlay.id}`}
                  scaleLabel="SCALE"
                  scale={activeOverlay.scale}
                  hasNonUniformScale={
                    activeOverlay.scaleX !== undefined || activeOverlay.scaleY !== undefined
                  }
                  rotation={activeOverlay.rotation}
                  flipX={activeOverlay.flipX}
                  flipY={activeOverlay.flipY}
                  onScaleChange={(scale, discrete, coalesceKey) =>
                    onUpdateOverlay(
                      activeOverlay.id,
                      { scale, scaleX: undefined, scaleY: undefined },
                      { discrete, coalesceKey }
                    )
                  }
                  onRotationChange={(rotation, discrete, coalesceKey) =>
                    onUpdateOverlay(activeOverlay.id, { rotation }, { discrete, coalesceKey })
                  }
                  onCommitInlineEdit={onCommitInlineEdit}
                  onCancelTransform={onCancelTransform}
                  onToggleFlipX={() =>
                    onUpdateOverlay(
                      activeOverlay.id,
                      { flipX: !activeOverlay.flipX },
                      { discrete: true }
                    )
                  }
                  onToggleFlipY={() =>
                    onUpdateOverlay(
                      activeOverlay.id,
                      { flipY: !activeOverlay.flipY },
                      { discrete: true }
                    )
                  }
                />

                <div className="space-y-1">
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label htmlFor="overlay-scale-x-range" className="flex justify-between text-[10px] font-bold tabular-nums">
                        <span>SCALE X</span>
                        <span>{Math.round(activeOverlay.scaleX ?? activeOverlay.scale)}%</span>
                      </label>
                      <input
                        id="overlay-scale-x-range"
                        type="range"
                        aria-label="Overlay horizontal scale"
                        min={10}
                        max={300}
                        step={1}
                        value={Math.round(activeOverlay.scaleX ?? activeOverlay.scale)}
                        onChange={(e) => {
                          const nextX = Number(e.target.value);
                          const curY = Math.round(activeOverlay.scaleY ?? activeOverlay.scale);
                          onUpdateOverlay(
                            activeOverlay.id,
                            { scale: Math.round((nextX + curY) / 2), scaleX: nextX, scaleY: curY },
                            { coalesceKey: `overlay:scaleX:${activeOverlay.id}` }
                          );
                        }}
                        onPointerUp={() => onCommitInlineEdit?.()}
                        onBlur={() => onCommitInlineEdit?.()}
                        onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
                        className="nb-range"
                      />
                    </div>
                    <div>
                      <label htmlFor="overlay-scale-y-range" className="flex justify-between text-[10px] font-bold tabular-nums">
                        <span>SCALE Y</span>
                        <span>{Math.round(activeOverlay.scaleY ?? activeOverlay.scale)}%</span>
                      </label>
                      <input
                        id="overlay-scale-y-range"
                        type="range"
                        aria-label="Overlay vertical scale"
                        min={10}
                        max={300}
                        step={1}
                        value={Math.round(activeOverlay.scaleY ?? activeOverlay.scale)}
                        onChange={(e) => {
                          const nextY = Number(e.target.value);
                          const curX = Math.round(activeOverlay.scaleX ?? activeOverlay.scale);
                          onUpdateOverlay(
                            activeOverlay.id,
                            { scale: Math.round((curX + nextY) / 2), scaleX: curX, scaleY: nextY },
                            { coalesceKey: `overlay:scaleY:${activeOverlay.id}` }
                          );
                        }}
                        onPointerUp={() => onCommitInlineEdit?.()}
                        onBlur={() => onCommitInlineEdit?.()}
                        onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
                        className="nb-range"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="overlay-opacity-range" className="flex justify-between text-[10px] font-bold tabular-nums">
                      <span>OPACITY</span>
                      <span>{activeOverlay.opacity}%</span>
                    </label>
                    <input
                      id="overlay-opacity-range"
                      type="range"
                      aria-label="Overlay opacity"
                      min={0}
                      max={100}
                      step={1}
                      value={activeOverlay.opacity}
                      onChange={(e) =>
                        onUpdateOverlay(
                          activeOverlay.id,
                          { opacity: Number(e.target.value) },
                          { coalesceKey: `overlay:opacity:${activeOverlay.id}` }
                        )
                      }
                      onPointerUp={() => onCommitInlineEdit?.()}
                      onBlur={() => onCommitInlineEdit?.()}
                      onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
                      className="nb-range"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label htmlFor="overlay-pos-x-range" className="flex justify-between text-[10px] font-bold tabular-nums">
                        <span>POS X</span>
                        <span>{activeOverlay.x}%</span>
                      </label>
                      <input
                        id="overlay-pos-x-range"
                        type="range"
                        aria-label="Overlay X position"
                        min={-200}
                        max={200}
                        step={1}
                        value={activeOverlay.x}
                        onChange={(e) =>
                          onUpdateOverlay(
                            activeOverlay.id,
                            { x: Number(e.target.value) },
                            { coalesceKey: `overlay:move:${activeOverlay.id}` }
                          )
                        }
                        onPointerUp={() => onCommitInlineEdit?.()}
                        onBlur={() => onCommitInlineEdit?.()}
                        onKeyUp={(e) => {
                          if (
                            e.key === 'ArrowLeft' ||
                            e.key === 'ArrowRight' ||
                            e.key === 'ArrowUp' ||
                            e.key === 'ArrowDown' ||
                            e.key === 'Home' ||
                            e.key === 'End' ||
                            e.key === 'PageUp' ||
                            e.key === 'PageDown'
                          ) {
                            onCommitInlineEdit?.();
                          }
                        }}
                        className="nb-range"
                      />
                    </div>
                    <div>
                      <label htmlFor="overlay-pos-y-range" className="flex justify-between text-[10px] font-bold tabular-nums">
                        <span>POS Y</span>
                        <span>{activeOverlay.y}%</span>
                      </label>
                      <input
                        id="overlay-pos-y-range"
                        type="range"
                        aria-label="Overlay Y position"
                        min={-200}
                        max={200}
                        step={1}
                        value={activeOverlay.y}
                        onChange={(e) =>
                          onUpdateOverlay(
                            activeOverlay.id,
                            { y: Number(e.target.value) },
                            { coalesceKey: `overlay:move:${activeOverlay.id}` }
                          )
                        }
                        onPointerUp={() => onCommitInlineEdit?.()}
                        onBlur={() => onCommitInlineEdit?.()}
                        onKeyUp={(e) => {
                          if (
                            e.key === 'ArrowLeft' ||
                            e.key === 'ArrowRight' ||
                            e.key === 'ArrowUp' ||
                            e.key === 'ArrowDown' ||
                            e.key === 'Home' ||
                            e.key === 'End' ||
                            e.key === 'PageUp' ||
                            e.key === 'PageDown'
                          ) {
                            onCommitInlineEdit?.();
                          }
                        }}
                        className="nb-range"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <select
                    aria-label="Overlay Blend Mode"
                    value={activeOverlay.blendMode}
                    onChange={(e) =>
                      onUpdateOverlay(
                        activeOverlay.id,
                        { blendMode: e.target.value as ImageBlendMode },
                        { discrete: true }
                      )
                    }
                    className="w-full min-h-[24px] bg-white border-2 border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer"
                  >
                    {VALID_BLEND_MODES.map((bm) => (
                      <option key={bm} value={bm}>
                        BLEND: {bm === 'source-over' ? 'NORMAL' : bm.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onUpdateOverlay(
                      activeOverlay.id,
                      {
                        x: 0,
                        y: 0,
                        scale: 100,
                        scaleX: undefined,
                        scaleY: undefined,
                        rotation: 0,
                        flipX: false,
                        flipY: false,
                        opacity: 100,
                        blendMode: 'source-over',
                      },
                      { discrete: true }
                    )
                  }
                  className="nb-btn-sm w-full bg-white hover:bg-[#FFE600] py-1 text-[10px] font-bold uppercase cursor-pointer flex items-center justify-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>RESET OVERLAY</span>
                </button>
              </div>
            )}
          </>
        )}
      </InspectorSection>
    </>
  );
});
