import { useEffect, useId, useRef } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  DEFAULT_FOIL_LAYER_PRESETS,
  FOIL_EFFECT_META,
  FOIL_EFFECT_ORDER,
  toggleFoilEffectLayer,
} from '../core/foilStyles';
import type { FoilEffectType, FoilLayerConfig } from '../core/types';

interface FoilControlsPanelProps {
  foilLayers: FoilLayerConfig[];
  onChange: (
    next: FoilLayerConfig[] | ((prev: FoilLayerConfig[]) => FoilLayerConfig[]),
    discrete?: boolean,
    coalesceKey?: string
  ) => void;
  onCommitInlineEdit?: () => void;
  onClose?: () => void;
  embeddedInPopover?: boolean;
}

interface FoilColorInputProps {
  ariaLabel: string;
  value: string;
  onChange: (nextHex: string) => void;
  onCommit?: () => void;
}

function FoilColorInput({ ariaLabel, value, onChange, onCommit }: FoilColorInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const handleNativeCommit = () => {
      onCommitRef.current?.();
    };
    el.addEventListener('change', handleNativeCommit);
    return () => {
      el.removeEventListener('change', handleNativeCommit);
    };
  }, []);

  return (
    <input
      ref={inputRef}
      type="color"
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value.toUpperCase())}
      onBlur={() => onCommit?.()}
      onKeyUp={() => onCommit?.()}
      className="w-7 h-6 min-h-[24px] p-0 border border-black cursor-pointer bg-white"
    />
  );
}

export function FoilControlsPanel({
  foilLayers,
  onChange,
  onCommitInlineEdit,
  onClose,
  embeddedInPopover = false,
}: FoilControlsPanelProps) {
  const uid = useId();
  const firstToggleBtnRef = useRef<HTMLButtonElement | null>(null);
  const onCommitRef = useRef(onCommitInlineEdit);
  onCommitRef.current = onCommitInlineEdit;
  useEffect(() => {
    return () => {
      onCommitRef.current?.();
    };
  }, []);
  const toggleEffect = (type: FoilEffectType) => {
    onChange((prev) => toggleFoilEffectLayer(prev, type), true);
  };

  const resetSingleLayer = (id: string, type: FoilEffectType) => {
    const def = DEFAULT_FOIL_LAYER_PRESETS[type];
    onChange(
      (prev) =>
        prev.map((l) =>
          l.id === id
            ? {
                ...l,
                colorPrimary: def.colorPrimary,
                colorSecondary: def.colorSecondary,
                opacity: def.opacity,
              }
            : l
        ),
      true
    );
  };

  const updateLayer = (
    id: string,
    type: FoilEffectType,
    prop: string,
    patch: Partial<FoilLayerConfig>
  ) => {
    onChange(
      (prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)),
      false,
      `inline:style:foil:${type}:${prop}`
    );
  };

  const activeLayers = foilLayers.filter((l) => l.enabled);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold uppercase min-w-0">
          FOIL &amp; SPARKLE STACK ({activeLayers.length} ACTIVE)
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {activeLayers.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onChange((prev) => prev.map((l) => ({ ...l, enabled: false })), true);
                requestAnimationFrame(() => firstToggleBtnRef.current?.focus());
              }}
              className="min-h-[24px] bg-white hover:bg-[#FF2E93] text-black border border-black px-2 py-0.5 text-[10px] font-bold uppercase cursor-pointer whitespace-nowrap shrink-0"
            >
              CLEAR ALL
            </button>
          )}
          {onClose && (
            <button
              type="button"
              data-popover-initial-focus=""
              onClick={onClose}
              aria-label="Close foil colors panel"
              className="min-w-[24px] min-h-[24px] bg-black hover:bg-[#FF2E93] text-[#FFE600] hover:text-black border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center justify-center"
            >
              ×
            </button>
          )}
        </div>
      </div>

      {/* Multi-select effect toggle buttons */}
      <div role="group" aria-label="Foil effects" className="grid grid-cols-3 gap-1">
        {FOIL_EFFECT_ORDER.map((type, idx) => {
          const active = foilLayers.some((l) => l.enabled && l.type === type);
          const meta = FOIL_EFFECT_META[type];
          return (
            <button
              key={type}
              ref={idx === 0 ? firstToggleBtnRef : undefined}
              type="button"
              {...(!onClose && idx === 0 ? { 'data-popover-initial-focus': '' } : {})}
              onClick={() => toggleEffect(type)}
              aria-pressed={active}
              title={`Toggle ${meta.fullLabel} layer (stack multiple effects)`}
              className={`min-h-[26px] px-1.5 py-1 text-[10px] font-bold uppercase border-2 border-black cursor-pointer ${
                active
                  ? 'bg-[#FFE600] text-black shadow-[2px_2px_0_0_#000]'
                  : 'bg-white text-black hover:bg-[#FFF6B3]'
              }`}
            >
              {meta.label}
            </button>
          );
        })}
      </div>

      {/* Per-layer color & opacity customization */}
      {activeLayers.length === 0 ? (
        <p className="text-[10px] font-bold text-black bg-[#FFF6B3] border border-black px-2 py-1">
          Select one or more effects above to stack Holo, Gold, Prism, Scanline &amp; Sparkle.
        </p>
      ) : (
        <div
          className={
            embeddedInPopover
              ? 'space-y-1.5'
              : 'space-y-1.5 max-h-56 overflow-y-auto nb-scroll p-1'
          }
        >
          {activeLayers.map((layer) => {
            const meta = FOIL_EFFECT_META[layer.type];
            return (
              <div
                key={layer.id}
                className="bg-[#FFF6B3] border-2 border-black p-1.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="text-[10px] font-bold uppercase bg-black text-[#FFE600] px-1.5 py-0.5 truncate min-w-0">
                    {meta.fullLabel}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <label
                      className="flex items-center gap-1 text-[10px] font-bold uppercase cursor-pointer"
                      title="Primary foil tint"
                    >
                      <span>C1</span>
                      <FoilColorInput
                        ariaLabel={`${meta.fullLabel} primary color`}
                        value={layer.colorPrimary}
                        onChange={(colorPrimary) =>
                          updateLayer(layer.id, layer.type, 'colorPrimary', { colorPrimary })
                        }
                        onCommit={onCommitInlineEdit}
                      />
                    </label>
                    <label
                      className="flex items-center gap-1 text-[10px] font-bold uppercase cursor-pointer"
                      title="Secondary foil tint"
                    >
                      <span>C2</span>
                      <FoilColorInput
                        ariaLabel={`${meta.fullLabel} secondary color`}
                        value={layer.colorSecondary}
                        onChange={(colorSecondary) =>
                          updateLayer(layer.id, layer.type, 'colorSecondary', { colorSecondary })
                        }
                        onCommit={onCommitInlineEdit}
                      />
                    </label>
                    <button
                      type="button"
                      aria-label={`Reset ${meta.fullLabel} layer defaults`}
                      title={`Reset ${meta.fullLabel} colors & opacity`}
                      onClick={() => resetSingleLayer(layer.id, layer.type)}
                      className="min-w-[24px] min-h-[24px] bg-white hover:bg-[#FFE600] text-black border border-black p-0.5 flex items-center justify-center cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <label
                    htmlFor={`foil-opacity-${uid}-${layer.id}`}
                    className="text-[10px] font-bold uppercase shrink-0 tabular-nums w-20"
                  >
                    OPACITY {layer.opacity}%
                  </label>
                  <input
                    id={`foil-opacity-${uid}-${layer.id}`}
                    type="range"
                    aria-label={`${meta.fullLabel} opacity`}
                    min={10}
                    max={100}
                    step={1}
                    value={layer.opacity}
                    onChange={(e) =>
                      updateLayer(layer.id, layer.type, 'opacity', {
                        opacity: Number(e.target.value),
                      })
                    }
                    onBlur={() => onCommitInlineEdit?.()}
                    onPointerUp={() => onCommitInlineEdit?.()}
                    onKeyUp={() => onCommitInlineEdit?.()}
                    className="nb-range flex-1"
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
