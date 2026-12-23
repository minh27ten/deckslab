import { Check, Copy, Minus, Plus, RotateCcw } from 'lucide-react';
import type { CardFormatSpec, CardState, ZoomMode } from '../../core/types';

export const ZOOM_PRESETS = [20, 35, 50, 75, 100, 125, 150, 200] as const;

interface StageToolbar2DProps {
  cardFormat: CardState['format'];
  spec: CardFormatSpec;
  zoomMode: ZoomMode;
  fitViewPct: number;
  currentViewPct: number;
  minStageZoom: number;
  maxStageZoom: number;
  anyLayoutOffset: boolean;
  savedLabel: string | null;
  textOverflowed: boolean;
  truncatedFields: string[];
  exportDims: { width: number; height: number };
  isExporting: boolean;
  onZoomChange: (mode: ZoomMode, percent: number) => void;
  onResetPositionsOnly: () => void;
  onRestoreCanvasFocus: () => void;
  onExportWebp: () => void;
  onCopyPng: () => void;
}

export function StageToolbar2D({
  cardFormat,
  spec,
  zoomMode,
  fitViewPct,
  currentViewPct,
  minStageZoom,
  maxStageZoom,
  anyLayoutOffset,
  savedLabel,
  textOverflowed,
  truncatedFields,
  exportDims,
  isExporting,
  onZoomChange,
  onResetPositionsOnly,
  onRestoreCanvasFocus,
  onExportWebp,
  onCopyPng,
}: StageToolbar2DProps) {
  return (
    <>
      <div className="flex items-center gap-1 xl:gap-1.5 flex-wrap">
        <span className="hidden xl:inline text-[10px] font-bold uppercase bg-black text-[#FFE600] px-1.5 py-1">
          ZOOM
        </span>
        <div role="group" aria-label="Canvas Zoom" className="flex border-2 border-black bg-white">
          <button
            type="button"
            onClick={() => onZoomChange('fit', fitViewPct)}
            aria-pressed={zoomMode === 'fit'}
            className={`min-h-[24px] px-2 py-0.5 text-[10px] font-bold uppercase cursor-pointer border-r-2 border-black ${
              zoomMode === 'fit'
                ? 'bg-[#FFE600] text-black'
                : 'bg-white text-black hover:bg-[#FFF6B3]'
            }`}
          >
            FIT
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out (-10%)"
            onClick={() => {
              const base = currentViewPct;
              const floor = Math.min(minStageZoom, fitViewPct);
              const next = base <= floor ? floor : Math.max(floor, base - 10);
              onZoomChange('manual', next);
            }}
            className="min-w-[24px] min-h-[24px] px-1 py-0.5 bg-white hover:bg-[#FFF6B3] text-black border-r-2 border-black cursor-pointer flex items-center justify-center"
          >
            <Minus className="w-3 h-3" />
          </button>
          <select
            aria-label="Zoom Percentage"
            value={zoomMode === 'fit' ? 'fit' : String(currentViewPct)}
            onChange={(e) => {
              const val = e.target.value;
              if (val === 'fit') onZoomChange('fit', fitViewPct);
              else onZoomChange('manual', Number(val));
            }}
            className="min-h-[24px] bg-white text-black px-1 py-0.5 text-[10px] font-bold tabular-nums cursor-pointer border-r-2 border-black"
          >
            <option value="fit">FIT ({fitViewPct}%)</option>
            {ZOOM_PRESETS.map((pct) => (
              <option key={pct} value={String(pct)}>
                {pct}%
              </option>
            ))}
            {zoomMode === 'manual' &&
              !(ZOOM_PRESETS as readonly number[]).includes(currentViewPct) && (
                <option value={String(currentViewPct)}>{currentViewPct}%</option>
              )}
          </select>
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in (+10%)"
            onClick={() => {
              const base = currentViewPct;
              onZoomChange('manual', Math.min(maxStageZoom, base + 10));
            }}
            className="min-w-[24px] min-h-[24px] px-1 py-0.5 bg-white hover:bg-[#FFF6B3] text-black cursor-pointer flex items-center justify-center"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>

        {cardFormat === 'custom' && (
          <span
            data-testid="stage-custom-size-badge"
            className="bg-black text-[#FFE600] px-1.5 py-0.5 text-[10px] font-bold uppercase tabular-nums whitespace-nowrap"
          >
            {spec.dimensionsMm}
          </span>
        )}

        {anyLayoutOffset && (
          <button
            type="button"
            data-testid="stage-reset-pos-btn"
            onClick={() => {
              onResetPositionsOnly();
              onRestoreCanvasFocus();
            }}
            title="Reset dragged element positions & sizes (keeps text alignments)"
            className="nb-btn-sm min-h-[24px] bg-[#FFF6B3] hover:bg-[#FFE600] text-black px-1.5 py-0.5 text-[10px] font-bold uppercase whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1"
          >
            <RotateCcw className="w-2.5 h-2.5 shrink-0" />
            <span>RESET POS</span>
          </button>
        )}

        {savedLabel && (
          <span className="hidden 2xl:inline-flex items-center gap-0.5 bg-[#FFF6B3] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase text-black whitespace-nowrap shrink-0">
            <Check className="w-2.5 h-2.5" />
            {savedLabel}
          </span>
        )}

        {textOverflowed && (
          <span
            data-testid="stage-overflow-badge"
            className="bg-[#FF2E93] text-black border-2 border-black px-1.5 py-0.5 text-[10px] font-bold uppercase"
          >
            ! TEXT CLIPPED
          </span>
        )}
        {truncatedFields.length > 0 && (
          <span
            data-testid="stage-truncated-badge"
            title={`Single-line field truncated with ellipsis: ${truncatedFields.join(', ')}`}
            className="bg-[#FFE600] text-black border-2 border-black px-1.5 py-0.5 text-[10px] font-bold uppercase"
          >
            ! TRUNCATED: {truncatedFields.join(', ')}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1 text-[10px] font-bold tabular-nums">
        <span className="hidden min-[1440px]:inline">
          EXPORT: {exportDims.width}×{exportDims.height} PX @ 300 DPI
        </span>
        <span className="inline min-[1440px]:hidden text-[10px] text-black whitespace-nowrap">
          {exportDims.width}×{exportDims.height}
        </span>
        <button
          type="button"
          onClick={onExportWebp}
          disabled={isExporting}
          title="Download lightweight 300 DPI WebP image (ideal for web & Discord)"
          className="nb-btn-sm min-h-[24px] bg-white hover:bg-[#FFE600] text-black px-1.5 sm:px-2 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-1 disabled:bg-[#FFF6B3] disabled:border-dashed disabled:shadow-none disabled:cursor-not-allowed"
        >
          <span>WEBP</span>
        </button>
        <button
          type="button"
          onClick={onCopyPng}
          disabled={isExporting}
          title="Copy 300 DPI PNG image directly to clipboard"
          className="nb-btn-sm min-h-[24px] bg-[#FFF6B3] hover:bg-[#FFE600] text-black px-1.5 sm:px-2 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-1 disabled:bg-[#FFF6B3] disabled:border-dashed disabled:shadow-none disabled:cursor-not-allowed"
        >
          <Copy className="w-3 h-3 shrink-0" />
          <span className="hidden sm:inline">COPY PNG</span>
          <span className="sm:hidden">COPY</span>
        </button>
      </div>
    </>
  );
}
