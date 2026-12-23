import { useEffect, useRef, useState } from 'react';
import { FlipHorizontal2, FlipVertical2, RotateCcw, RotateCw } from 'lucide-react';
import {
  clampMediaScale,
  MAX_MEDIA_SCALE,
  MIN_MEDIA_SCALE,
  normalizeRotationDeg,
  ROTATION_SHIFT_SNAP_DEG,
  snapRotationDeg,
  stepRotation45,
  stepSnappedRotationDeg,
} from '../../core/transformUtils';
import { handleRangeKeyUpCommit } from './InspectorSection';

interface MediaTransformControlsProps {
  prefixId: string;
  coalescePrefix?: string;
  scaleLabel?: string;
  scale: number;
  hasNonUniformScale?: boolean;
  rotation: number;
  flipX: boolean;
  flipY: boolean;
  onScaleChange: (scale: number, discrete?: boolean, coalesceKey?: string | null) => void;
  onRotationChange: (rotation: number, discrete?: boolean, coalesceKey?: string | null) => void;
  onCommitInlineEdit?: () => void;
  onCancelTransform?: (coalesceKey: string) => void;
  onToggleFlipX: () => void;
  onToggleFlipY: () => void;
  onResetTransform?: () => void;
}

export function MediaTransformControls({
  prefixId,
  coalescePrefix,
  scaleLabel = 'SCALE',
  scale,
  hasNonUniformScale = false,
  rotation,
  flipX,
  flipY,
  onScaleChange,
  onRotationChange,
  onCommitInlineEdit,
  onCancelTransform,
  onToggleFlipX,
  onToggleFlipY,
  onResetTransform,
}: MediaTransformControlsProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const shiftHeldRef = useRef(false);
  const [shiftHeld, setShiftHeld] = useState(false);
  const [trackingShift, setTrackingShift] = useState(false);

  const syncShift = (held: boolean) => {
    if (shiftHeldRef.current !== held) {
      shiftHeldRef.current = held;
      setShiftHeld(held);
    }
  };
  const coalesceScope = coalescePrefix ?? prefixId;
  const scaleCoalesceKey = `inline:${coalesceScope}:scale`;
  const rotateCoalesceKey = `inline:${coalesceScope}:rotation`;

  const safeScale = clampMediaScale(scale, 100);
  const safeRotation = normalizeRotationDeg(rotation, { preserve360: true });

  const [scaleDraft, setScaleDraft] = useState(() => String(safeScale));
  const [rotDraft, setRotDraft] = useState(() => String(safeRotation));
  const scaleFocusedRef = useRef(false);
  const rotFocusedRef = useRef(false);
  const scaleSnapshotRef = useRef(safeScale);
  const rotSnapshotRef = useRef(safeRotation);
  const skipScaleBlurRef = useRef(false);
  const skipRotBlurRef = useRef(false);
  const sliderDraggingRef = useRef(false);
  const onCommitInlineEditRef = useRef(onCommitInlineEdit);
  onCommitInlineEditRef.current = onCommitInlineEdit;

  useEffect(() => {
    if (!scaleFocusedRef.current) {
      setScaleDraft(String(safeScale));
    }
  }, [safeScale]);

  useEffect(() => {
    if (!rotFocusedRef.current) {
      setRotDraft(String(safeRotation));
    }
  }, [safeRotation]);

  useEffect(() => {
    return () => {
      if (scaleFocusedRef.current || rotFocusedRef.current) {
        onCommitInlineEditRef.current?.();
      }
    };
  }, [coalesceScope]);

  const commitScaleDraft = (rawStr: string) => {
    const trimmed = rawStr.trim();
    const raw = Number(trimmed);
    if (!trimmed || !Number.isFinite(raw)) {
      const restored = scaleSnapshotRef.current;
      setScaleDraft(String(restored));
      if (onCancelTransform) {
        onCancelTransform(scaleCoalesceKey);
      } else {
        if (restored !== safeScale) {
          onScaleChange(restored, false, scaleCoalesceKey);
        }
        onCommitInlineEdit?.();
      }
      return;
    }
    const clamped = clampMediaScale(raw, safeScale);
    setScaleDraft(String(clamped));
    if (clamped !== safeScale || hasNonUniformScale) {
      onScaleChange(clamped, false, scaleCoalesceKey);
    }
    onCommitInlineEdit?.();
  };

  const commitRotationDraft = (rawStr: string) => {
    const trimmed = rawStr.trim();
    const raw = Number(trimmed);
    if (!trimmed || !Number.isFinite(raw)) {
      const restored = rotSnapshotRef.current;
      setRotDraft(String(restored));
      if (onCancelTransform) {
        onCancelTransform(rotateCoalesceKey);
      } else {
        if (restored !== safeRotation) {
          onRotationChange(restored, false, rotateCoalesceKey);
        }
        onCommitInlineEdit?.();
      }
      return;
    }
    if (raw === safeRotation) {
      setRotDraft(String(safeRotation));
      onCommitInlineEdit?.();
      return;
    }
    const next = normalizeRotationDeg(raw, { preserve360: false });
    setRotDraft(String(next));
    if (next !== safeRotation) {
      onRotationChange(next, false, rotateCoalesceKey);
    }
    onCommitInlineEdit?.();
  };

  useEffect(() => {
    if (!trackingShift) return;
    const onKey = (e: KeyboardEvent) => syncShift(e.shiftKey);
    const onPointerDown = (e: PointerEvent) => syncShift(e.shiftKey);
    const onPointerUp = () => {
      sliderDraggingRef.current = false;
      const root = rootRef.current;
      const stillActive = Boolean(
        root && (root.matches(':hover') || root.contains(document.activeElement))
      );
      if (!stillActive) {
        syncShift(false);
        setTrackingShift(false);
      }
    };
    const onBlur = () => {
      sliderDraggingRef.current = false;
      syncShift(false);
      setTrackingShift(false);
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [trackingShift]);

  return (
    <div
      ref={rootRef}
      className="space-y-2"
      data-testid={`${prefixId}-transform-controls`}
      onPointerEnter={(e) => {
        setTrackingShift(true);
        syncShift(e.shiftKey);
      }}
      onPointerLeave={() => {
        const root = rootRef.current;
        const stillFocused = Boolean(root && root.contains(document.activeElement));
        if (!stillFocused && !scaleFocusedRef.current && !rotFocusedRef.current && !sliderDraggingRef.current) {
          syncShift(false);
          setTrackingShift(false);
        }
      }}
      onFocusCapture={() => setTrackingShift(true)}
      onBlurCapture={(e) => {
        const root = rootRef.current;
        const rel = e.relatedTarget as Node | null;
        if (!e.currentTarget.contains(rel) && !(root && root.matches(':hover'))) {
          syncShift(false);
          setTrackingShift(false);
        }
      }}
    >
      {/* Unified Scale (10-300%) */}
      <div>
        <div className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase mb-1 tabular-nums">
          <label htmlFor={`${prefixId}-scale-range`}>{scaleLabel}</label>
          <div className="flex items-center border border-black bg-white">
            <input
              id={`${prefixId}-scale-num`}
              type="number"
              aria-label={`${scaleLabel} percentage`}
              min={MIN_MEDIA_SCALE}
              max={MAX_MEDIA_SCALE}
              step={1}
              value={scaleDraft}
              onFocus={() => {
                scaleFocusedRef.current = true;
                scaleSnapshotRef.current = safeScale;
                skipScaleBlurRef.current = false;
              }}
              onChange={(e) => {
                const nextStr = e.target.value;
                setScaleDraft(nextStr);
                const raw = Number(nextStr);
                if (
                  nextStr.trim() !== '' &&
                  Number.isFinite(raw) &&
                  raw >= MIN_MEDIA_SCALE &&
                  raw <= MAX_MEDIA_SCALE
                ) {
                  onScaleChange(Math.round(raw), false, scaleCoalesceKey);
                }
              }}
              onBlur={() => {
                scaleFocusedRef.current = false;
                if (skipScaleBlurRef.current) {
                  skipScaleBlurRef.current = false;
                  return;
                }
                commitScaleDraft(scaleDraft);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  skipScaleBlurRef.current = true;
                  commitScaleDraft(scaleDraft);
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  skipScaleBlurRef.current = true;
                  const restored = scaleSnapshotRef.current;
                  setScaleDraft(String(restored));
                  if (onCancelTransform) {
                    onCancelTransform(scaleCoalesceKey);
                  } else {
                    if (restored !== safeScale) {
                      onScaleChange(restored, false, scaleCoalesceKey);
                    }
                    onCommitInlineEdit?.();
                  }
                  e.currentTarget.blur();
                }
              }}
              className="w-12 min-h-[24px] px-1 py-0 text-[10px] font-bold text-right bg-white focus:bg-[#FFF6B3] tabular-nums"
            />
            <span className="min-h-[24px] flex items-center px-1 bg-[#FFF6B3] border-l border-black text-[10px] font-bold">%</span>
          </div>
        </div>
        <input
          id={`${prefixId}-scale-range`}
          type="range"
          aria-label={`${scaleLabel} slider`}
          min={MIN_MEDIA_SCALE}
          max={MAX_MEDIA_SCALE}
          step={1}
          value={safeScale}
          onChange={(e) => onScaleChange(clampMediaScale(Number(e.target.value), safeScale), false)}
          onPointerUp={() => onCommitInlineEdit?.()}
          onBlur={() => onCommitInlineEdit?.()}
          onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
          className="nb-range"
        />
      </div>

      {/* Unified Free Rotate (0-360° + Shift-Snap 15°) */}
      <div>
        <div className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase mb-1 tabular-nums">
          <div className="flex items-center gap-1 min-w-0">
            <label htmlFor={`${prefixId}-rotate-range`}>ROTATE</label>
            <span
              title={`Hold Shift while dragging slider or using arrows to snap to ${ROTATION_SHIFT_SNAP_DEG}° increments`}
              className={`border border-black px-1 py-0 text-[10px] font-bold uppercase ${
                shiftHeld ? 'bg-[#FFE600] text-black' : 'bg-[#FFF6B3] text-black'
              }`}
            >
              SHIFT: {ROTATION_SHIFT_SNAP_DEG}°
            </span>
          </div>
          <div className="flex items-center border border-black bg-white">
            <input
              id={`${prefixId}-rotate-num`}
              type="number"
              aria-label={`${prefixId} rotation degrees`}
              min={-360}
              max={360}
              step={1}
              value={rotDraft}
              onFocus={() => {
                rotFocusedRef.current = true;
                rotSnapshotRef.current = safeRotation;
                skipRotBlurRef.current = false;
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                  e.preventDefault();
                  const delta =
                    e.key === 'ArrowUp' ? ROTATION_SHIFT_SNAP_DEG : -ROTATION_SHIFT_SNAP_DEG;
                  const next = stepSnappedRotationDeg(
                    safeRotation,
                    delta,
                    ROTATION_SHIFT_SNAP_DEG
                  );
                  setRotDraft(String(next));
                  onRotationChange(next, false, rotateCoalesceKey);
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  skipRotBlurRef.current = true;
                  commitRotationDraft(rotDraft);
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  skipRotBlurRef.current = true;
                  const restored = rotSnapshotRef.current;
                  setRotDraft(String(restored));
                  if (onCancelTransform) {
                    onCancelTransform(rotateCoalesceKey);
                  } else {
                    if (restored !== safeRotation) {
                      onRotationChange(restored, false, rotateCoalesceKey);
                    }
                    onCommitInlineEdit?.();
                  }
                  e.currentTarget.blur();
                }
              }}
              onChange={(e) => {
                const nextStr = e.target.value;
                const raw = Number(nextStr);
                if (nextStr.trim() !== '' && Number.isFinite(raw)) {
                  const rounded = Math.round(raw);
                  const wrapped = normalizeRotationDeg(rounded, { preserve360: false });
                  const wasZero = rotDraft.trim() === '0';
                  if ((wasZero && raw === -1) || rounded >= 360) {
                    setRotDraft(String(wrapped));
                  } else {
                    setRotDraft(nextStr);
                  }
                  onRotationChange(wrapped, false, rotateCoalesceKey);
                } else {
                  setRotDraft(nextStr);
                }
              }}
              onBlur={() => {
                rotFocusedRef.current = false;
                if (skipRotBlurRef.current) {
                  skipRotBlurRef.current = false;
                  return;
                }
                commitRotationDraft(rotDraft);
              }}
              className="w-12 min-h-[24px] px-1 py-0 text-[10px] font-bold text-right bg-white focus:bg-[#FFF6B3] tabular-nums"
            />
            <span className="min-h-[24px] flex items-center px-1 bg-[#FFF6B3] border-l border-black text-[10px] font-bold">°</span>
          </div>
        </div>
        <input
          id={`${prefixId}-rotate-range`}
          type="range"
          aria-label={`${prefixId} rotation slider`}
          min={0}
          max={360}
          step={1}
          value={safeRotation}
          onPointerDown={(e) => {
            sliderDraggingRef.current = true;
            setTrackingShift(true);
            syncShift(e.shiftKey);
          }}
          onKeyDown={(e) => {
            setTrackingShift(true);
            syncShift(e.shiftKey);
            if (
              e.shiftKey &&
              (e.key === 'ArrowLeft' ||
                e.key === 'ArrowDown' ||
                e.key === 'ArrowRight' ||
                e.key === 'ArrowUp')
            ) {
              e.preventDefault();
              const isDec = e.key === 'ArrowLeft' || e.key === 'ArrowDown';
              const next = stepSnappedRotationDeg(
                safeRotation,
                isDec ? -ROTATION_SHIFT_SNAP_DEG : ROTATION_SHIFT_SNAP_DEG,
                ROTATION_SHIFT_SNAP_DEG
              );
              onRotationChange(next, false);
            }
          }}
          onPointerUp={() => {
            sliderDraggingRef.current = false;
            onCommitInlineEdit?.();
          }}
          onPointerCancel={() => {
            sliderDraggingRef.current = false;
          }}
          onLostPointerCapture={() => {
            sliderDraggingRef.current = false;
          }}
          onBlur={() => {
            sliderDraggingRef.current = false;
            onCommitInlineEdit?.();
          }}
          onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
          onChange={(e) => {
            const raw = Number(e.target.value);
            const next = shiftHeldRef.current
              ? snapRotationDeg(raw, ROTATION_SHIFT_SNAP_DEG)
              : normalizeRotationDeg(raw, { preserve360: true });
            onRotationChange(next, false);
          }}
          className="nb-range"
        />
      </div>

      {/* Orientation (Flip H / Flip V / Quick +45° Cycle) */}
      <div>
        <span className="block text-[10px] font-bold uppercase mb-1">ORIENTATION</span>
        <div className="grid grid-cols-3 border-2 border-black">
          <button
            type="button"
            aria-label={`Flip ${prefixId} horizontally`}
            aria-pressed={flipX}
            onClick={onToggleFlipX}
            className={`min-h-[24px] py-1 text-[10px] font-bold uppercase cursor-pointer border-r-2 border-black flex items-center justify-center gap-1 ${
              flipX ? 'bg-black text-[#FFE600]' : 'bg-white text-black hover:bg-[#FFF6B3]'
            }`}
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
            <span>FLIP H</span>
          </button>
          <button
            type="button"
            aria-label={`Flip ${prefixId} vertically`}
            aria-pressed={flipY}
            onClick={onToggleFlipY}
            className={`min-h-[24px] py-1 text-[10px] font-bold uppercase cursor-pointer border-r-2 border-black flex items-center justify-center gap-1 ${
              flipY ? 'bg-black text-[#FFE600]' : 'bg-white text-black hover:bg-[#FFF6B3]'
            }`}
          >
            <FlipVertical2 className="w-3.5 h-3.5" />
            <span>FLIP V</span>
          </button>
          <button
            type="button"
            aria-label={`Rotate ${prefixId} +45 degrees`}
            title="Quick rotate +45° (45/90/135/180/225/270/315 · Shift+Click -45°)"
            onClick={(e) => onRotationChange(stepRotation45(safeRotation, e.shiftKey), true)}
            className={`min-h-[24px] py-1 text-[10px] font-bold uppercase cursor-pointer flex items-center justify-center gap-1 tabular-nums ${
              safeRotation % 360 !== 0
                ? 'bg-[#FFE600] text-black hover:bg-[#FF2E93]'
                : 'bg-white text-black hover:bg-[#FFF6B3]'
            }`}
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>+45°</span>
          </button>
        </div>
      </div>

      {onResetTransform && (
        <button
          type="button"
          onClick={onResetTransform}
          className="min-h-[26px] nb-btn-sm w-full bg-white hover:bg-[#FFE600] py-1.5 text-[11px] font-bold uppercase cursor-pointer flex items-center justify-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>RESET TRANSFORM</span>
        </button>
      )}
    </div>
  );
}
