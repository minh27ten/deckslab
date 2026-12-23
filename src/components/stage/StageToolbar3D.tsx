import type { RefObject } from 'react';
import { Camera, Film, Lock, Pause, Play, RotateCcw, Sliders, Unlock } from 'lucide-react';
import {
  FOIL_EFFECT_META,
  FOIL_EFFECT_ORDER,
  isFoilEffectActive,
} from '../../core/foilStyles';
import type { FoilEffectType, FoilLayerConfig, FoilTiltState } from '../../core/types';

interface StageToolbar3DProps {
  foilLayers: FoilLayerConfig[];
  activeFoilCount: number;
  foilColorsOpen: boolean;
  foilColorsButtonRef: RefObject<HTMLButtonElement | null>;
  autoOrbit: boolean;
  prefersReducedMotion: boolean;
  effectiveAutoOrbit: boolean;
  tiltLocked: boolean;
  isExporting: boolean;
  videoExportProgress?: number | null;
  hasFoilWebmExporter: boolean;
  onClearFoilLayers: () => void;
  onToggleFoilType: (type: FoilEffectType) => void;
  onToggleFoilColorsOpen: () => void;
  onToggleAutoOrbit: () => void;
  onToggleTiltLock: () => void;
  onResetTiltAngle: () => void;
  onTriggerSnapshot: () => void;
  onExportFoilWebm?: () => void;
}

export type { FoilTiltState };

export function StageToolbar3D({
  foilLayers,
  activeFoilCount,
  foilColorsOpen,
  foilColorsButtonRef,
  autoOrbit,
  prefersReducedMotion,
  effectiveAutoOrbit,
  tiltLocked,
  isExporting,
  videoExportProgress,
  hasFoilWebmExporter,
  onClearFoilLayers,
  onToggleFoilType,
  onToggleFoilColorsOpen,
  onToggleAutoOrbit,
  onToggleTiltLock,
  onResetTiltAngle,
  onTriggerSnapshot,
  onExportFoilWebm,
}: StageToolbar3DProps) {
  return (
    <>
      <div className="flex items-center gap-1 flex-wrap relative">
        <span className="text-[10px] font-bold uppercase bg-[#FF2E93] text-black border-2 border-black px-1 py-0.5">
          FOIL ({activeFoilCount})
        </span>
        <button
          type="button"
          onClick={onClearFoilLayers}
          aria-pressed={activeFoilCount === 0}
          className={`min-h-[24px] px-1.5 py-0.5 text-[10px] font-bold uppercase border-2 border-black cursor-pointer whitespace-nowrap ${
            activeFoilCount === 0
              ? 'bg-black text-[#FFE600]'
              : 'bg-white text-black hover:bg-[#FFF6B3]'
          }`}
        >
          None
        </button>
        {FOIL_EFFECT_ORDER.map((type) => {
          const meta = FOIL_EFFECT_META[type];
          const active = isFoilEffectActive(foilLayers, type);
          return (
            <button
              key={type}
              type="button"
              title={`Toggle ${meta.fullLabel} (stack multiple effects)`}
              aria-label={meta.fullLabel}
              onClick={() => onToggleFoilType(type)}
              aria-pressed={active}
              className={`min-h-[24px] px-1.5 py-0.5 text-[10px] font-bold uppercase border-2 border-black cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#FFE600] text-black shadow-[2px_2px_0_0_#000]'
                  : 'bg-white text-black hover:bg-[#FFF6B3]'
              }`}
            >
              {meta.label}
            </button>
          );
        })}

        <button
          ref={foilColorsButtonRef}
          type="button"
          onClick={onToggleFoilColorsOpen}
          aria-expanded={foilColorsOpen}
          aria-controls={foilColorsOpen ? 'foil-colors-popover' : undefined}
          title="Customize colors & intensity of stacked foil layers"
          className={`nb-btn-sm min-h-[24px] px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-1 whitespace-nowrap ${
            foilColorsOpen ? 'bg-black text-[#FFE600]' : 'bg-white hover:bg-[#FFF6B3] text-black'
          }`}
        >
          <Sliders className="w-3 h-3" />
          <span>COLORS</span>
        </button>
      </div>

      <div className="flex items-center gap-1 flex-wrap max-w-full">
        <button
          type="button"
          onClick={onToggleAutoOrbit}
          disabled={prefersReducedMotion}
          aria-pressed={autoOrbit && !prefersReducedMotion}
          title={
            prefersReducedMotion
              ? 'Auto-Orbit disabled because system Reduce Motion is active'
              : 'Toggle 3D card Auto-Orbit turntable'
          }
          className={`nb-btn-sm min-h-[24px] px-1.5 py-0.5 text-[10px] font-bold uppercase flex items-center gap-1 whitespace-nowrap disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:shadow-none disabled:cursor-not-allowed ${
            autoOrbit && !prefersReducedMotion
              ? 'bg-black text-[#FFE600] cursor-pointer'
              : 'bg-white text-black enabled:hover:bg-[#FFF6B3] cursor-pointer'
          }`}
        >
          {autoOrbit && !prefersReducedMotion ? (
            <Pause className="w-3 h-3" />
          ) : (
            <Play className="w-3 h-3" />
          )}
          <span>
            {prefersReducedMotion
              ? 'REDUCED'
              : `ORBIT:${autoOrbit ? 'ON' : 'OFF'}`}
          </span>
        </button>
        <button
          type="button"
          data-testid="foil-tilt-lock-btn"
          onClick={onToggleTiltLock}
          aria-pressed={tiltLocked && !effectiveAutoOrbit}
          title={
            tiltLocked
              ? 'Unlock 3D tilt angle (or click card)'
              : 'Lock current 3D tilt angle for snapshot or inspection (or click card)'
          }
          className={`nb-btn-sm min-h-[24px] px-1.5 py-0.5 text-[10px] font-bold uppercase flex items-center gap-1 whitespace-nowrap cursor-pointer ${
            tiltLocked && !effectiveAutoOrbit
              ? 'bg-[#FF2E93] text-black'
              : 'bg-white text-black hover:bg-[#FFF6B3]'
          }`}
        >
          {tiltLocked && !effectiveAutoOrbit ? (
            <Lock className="w-3 h-3" />
          ) : (
            <Unlock className="w-3 h-3" />
          )}
          <span>{tiltLocked && !effectiveAutoOrbit ? 'LOCKED' : 'LOCK'}</span>
        </button>
        <button
          type="button"
          onClick={onResetTiltAngle}
          title="Reset 3D card angle (pauses Auto-Orbit)"
          aria-label="Reset 3D card angle"
          className="nb-btn-sm min-w-[24px] min-h-[24px] bg-white hover:bg-[#FFF6B3] px-1.5 py-0.5 text-[11px] font-bold cursor-pointer flex items-center justify-center"
        >
          <RotateCcw className="w-3 h-3" />
        </button>
        <button
          type="button"
          data-testid="foil-snapshot-btn"
          onClick={onTriggerSnapshot}
          disabled={isExporting}
          title="Download 2x Foil Showcase PNG Snapshot (trim size · tilt-reactive foil lighting)"
          className="nb-btn-sm min-h-[24px] bg-[#FFF6B3] enabled:hover:bg-[#FFE600] text-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-1 disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:shadow-none disabled:cursor-not-allowed whitespace-nowrap"
        >
          <Camera className="w-3 h-3 shrink-0" />
          <span>SNAPSHOT</span>
        </button>
        <button
          type="button"
          data-testid="foil-webm-btn"
          onClick={() => onExportFoilWebm?.()}
          disabled={isExporting || !hasFoilWebmExporter}
          title="Record 3.6s looping 3D foil turntable showcase WebM clip"
          className="nb-btn-sm min-h-[24px] bg-[#FF2E93] enabled:hover:bg-black enabled:hover:text-[#FFE600] text-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-1 disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:shadow-none disabled:cursor-not-allowed whitespace-nowrap"
        >
          <Film className="w-3 h-3 shrink-0" />
          <span>
            {videoExportProgress !== null && videoExportProgress !== undefined
              ? `REC ${videoExportProgress}%`
              : 'WEBM CLIP'}
          </span>
        </button>
      </div>
    </>
  );
}
