import { memo, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { AlertTriangle, RotateCcw, Sparkles, Trash2, Upload } from 'lucide-react';
import { MAX_CUSTOM_FONTS, BUILTIN_ELEMENT_FONTS } from '../../core/fontUtils';
import {
  ALL_FORMAT_ORDER,
  BLEED_PRESET_ORDER,
  CARD_PRESETS,
  COLOR_STYLE_TARGET_IDS,
  createDefaultLayoutOverrides,
  FONT_PAIRINGS,
  hasAnyLayoutAdjustment,
  MAX_CUSTOM_MM,
  MIN_CUSTOM_MM,
  MM_TO_PX_300DPI,
  POD_BLEED_PRESETS,
  QUICK_CUSTOM_SIZES,
  resolveCardFormatSpec,
  TEXT_STYLE_TARGET_IDS,
} from '../../core/presets';
import type {
  BleedPresetId,
  CanvasSelection,
  CardFormatId,
  CardLayoutOverrides,
  CardState,
  CardStyleConfig,
  ColorStyleTargetId,
  CustomCardSize,
  CustomFontDef,
  FoilLayerConfig,
  FontPairingId,
  RgbaColorOverride,
  TextEffectConfig,
  VerticalAlign,
  ViewMode,
} from '../../core/types';
import { FoilControlsPanel } from '../FoilControlsPanel';
import {
  ColorField,
  handleRangeKeyUpCommit,
  HiddenLayerBanner,
  InspectorSection,
} from './InspectorSection';

function EffectColorInput({
  ariaLabel,
  value,
  onChange,
  onCommit,
}: {
  ariaLabel: string;
  value: string;
  onChange: (nextHex: string) => void;
  onCommit: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const handleNativeCommit = () => onCommitRef.current();
    el.addEventListener('change', handleNativeCommit);
    return () => el.removeEventListener('change', handleNativeCommit);
  }, []);

  return (
    <input
      ref={inputRef}
      type="color"
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value.toUpperCase())}
      onBlur={onCommit}
      onKeyUp={onCommit}
      className="w-6 h-6 min-w-[24px] min-h-[24px] border border-black bg-white cursor-pointer"
    />
  );
}

interface StyleTabProps {
  card: CardState;
  viewMode: ViewMode;
  selection?: CanvasSelection;
  sizeUnit: 'mm' | 'px';
  onSizeUnitChange: (unit: 'mm' | 'px') => void;
  onSwitchTo3D: () => void;
  hasLowTextContrast: boolean;
  statsLayerHidden: boolean;
  rarityHostLayerHidden?: boolean;
  rarityHostLayerLabel?: string;
  onShowRarityHostLayer?: () => void;
  showCornerMask?: boolean;
  onToggleCornerMask?: () => void;
  onUpdateFormat: (format: CardFormatId) => void;
  onUpdateBleedPreset?: (preset: BleedPresetId) => void;
  onUpdateCustomSize: (
    patch: Partial<CustomCardSize>,
    options?: { discrete?: boolean; coalesceKey?: string | null }
  ) => void;
  onCommitCustomSize: () => void;
  onCancelCustomSize: (snapshot: { format: CardFormatId; customSize: CustomCardSize }) => void;
  onCommitInlineEdit: () => void;
  onCancelTransform: (
    coalesceKey: string,
    fallbackUpdater?: (card: CardState) => CardState
  ) => void;
  onUpdateStyle: (patch: Partial<CardStyleConfig>, coalesceKeyOverride?: string | null) => void;
  onUpdateLayout: (
    updater: (prev: CardLayoutOverrides) => CardLayoutOverrides,
    coalesceKey?: string | null,
    label?: string
  ) => void;
  onFoilLayersChange: (
    next: FoilLayerConfig[] | ((prev: FoilLayerConfig[]) => FoilLayerConfig[]),
    discrete?: boolean,
    coalesceKey?: string | null
  ) => void;
  onUploadCustomFont?: (
    file: File
  ) => Promise<{ ok: boolean; font?: CustomFontDef; error?: string }>;
  onSelectCustomFont?: (fontId: string | null) => void;
  onDeleteCustomFont?: (fontId: string) => void;
  onShowStatsLayer: () => void;
  onResetPositionsOnly: () => void;
  onResetLayout: () => void;
  onResetStyle: () => void;
}

const COLOR_TARGET_LABELS: Record<ColorStyleTargetId, string> = {
  background: 'Card Background',
  artwork: 'Artwork & Box',
  frame: 'Frame & Border',
  title: 'Title Bar / Text',
  subtitle: 'Subtitle',
  cost: 'Cost Badge',
  rarity: 'Rarity Badge',
  body: 'Body Panel / Text',
  statLeft: 'Stat Left Badge',
  statRight: 'Stat Right Badge',
  footer: 'Footer / Serial',
};

interface CustomDimensionInputProps {
  axis: 'w' | 'h';
  id: string;
  label: string;
  sizeUnit: 'mm' | 'px';
  minRawBound: number;
  maxRawBound: number;
  value: string;
  focused: boolean;
  draft: string;
  snapshotRef: MutableRefObject<{ format: CardFormatId; customSize: CustomCardSize }>;
  skipBlurRef: MutableRefObject<boolean>;
  latestCustomSizeRef: MutableRefObject<CustomCardSize>;
  format: CardFormatId;
  formatUnitValue: (mm: number, unit?: 'mm' | 'px') => string;
  rawToClampedMm: (raw: number, unit?: 'mm' | 'px') => number;
  commitDimension: (axis: 'w' | 'h', draftStr: string) => boolean;
  onUpdateCustomSize: StyleTabProps['onUpdateCustomSize'];
  onCommitCustomSize: StyleTabProps['onCommitCustomSize'];
  onCancelCustomSize: StyleTabProps['onCancelCustomSize'];
  setFocused: (v: boolean) => void;
  setDraft: (v: string) => void;
  setSizeClampHint: (v: string | null) => void;
}

function CustomDimensionInput({
  axis,
  id,
  label,
  sizeUnit,
  minRawBound,
  maxRawBound,
  value,
  draft,
  snapshotRef,
  skipBlurRef,
  latestCustomSizeRef,
  format,
  formatUnitValue,
  rawToClampedMm,
  commitDimension,
  onUpdateCustomSize,
  onCommitCustomSize,
  onCancelCustomSize,
  setFocused,
  setDraft,
  setSizeClampHint,
}: CustomDimensionInputProps) {
  const dimKey = axis === 'w' ? 'widthMm' : 'heightMm';
  const restoreSnapshot = () => {
    const snap = snapshotRef.current;
    latestCustomSizeRef.current = { ...snap.customSize };
    setSizeClampHint(null);
    setDraft(formatUnitValue(snap.customSize[dimKey]));
    onCancelCustomSize(snap);
  };

  return (
    <div>
      <label htmlFor={id} className="block text-[10px] font-bold uppercase">
        {label} ({sizeUnit.toUpperCase()})
      </label>
      <input
        id={id}
        type="number"
        step={sizeUnit === 'mm' ? '0.5' : '1'}
        min={minRawBound}
        max={maxRawBound}
        value={value}
        onFocus={() => {
          const liveSize = { ...latestCustomSizeRef.current };
          snapshotRef.current = { format, customSize: liveSize };
          skipBlurRef.current = false;
          setSizeClampHint(null);
          setDraft(formatUnitValue(liveSize[dimKey]));
          setFocused(true);
        }}
        onChange={(e) => {
          const nextStr = e.target.value;
          setDraft(nextStr);
          const raw = Number(nextStr);
          if (
            nextStr.trim() !== '' &&
            Number.isFinite(raw) &&
            raw >= minRawBound &&
            raw <= maxRawBound
          ) {
            setSizeClampHint(null);
            const nextMm = rawToClampedMm(raw, sizeUnit);
            onUpdateCustomSize(
              axis === 'w' ? { widthMm: nextMm } : { heightMm: nextMm },
              { coalesceKey: `inline:customSize:${axis}` }
            );
          }
        }}
        onBlur={() => {
          setFocused(false);
          if (skipBlurRef.current) {
            skipBlurRef.current = false;
            return;
          }
          if (!commitDimension(axis, draft)) {
            restoreSnapshot();
            return;
          }
          onCommitCustomSize();
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            skipBlurRef.current = true;
            if (!commitDimension(axis, draft)) {
              setFocused(false);
              restoreSnapshot();
              e.currentTarget.blur();
              return;
            }
            onCommitCustomSize();
            setFocused(false);
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            skipBlurRef.current = true;
            setFocused(false);
            restoreSnapshot();
            e.currentTarget.blur();
          }
        }}
        className="w-full min-h-[24px] bg-white border border-black px-1.5 py-0.5 text-[11px] font-bold tabular-nums"
      />
    </div>
  );
}

function selectionToColorTarget(sel: CanvasSelection): ColorStyleTargetId | null {
  if (!sel) return null;
  if (sel.kind === 'layer') return sel.id;
  if (sel.kind === 'artwork') return 'artwork';
  if (sel.kind === 'element') return sel.id === 'artBox' ? 'artwork' : sel.id;
  return null;
}

export const StyleTab = memo(function StyleTab({
  card,
  viewMode,
  selection = null,
  sizeUnit,
  onSizeUnitChange,
  onSwitchTo3D,
  hasLowTextContrast,
  statsLayerHidden,
  rarityHostLayerHidden = false,
  rarityHostLayerLabel = 'FRAME',
  onShowRarityHostLayer,
  showCornerMask = false,
  onToggleCornerMask,
  onUpdateFormat,
  onUpdateBleedPreset,
  onUpdateCustomSize,
  onCommitCustomSize,
  onCancelCustomSize,
  onCommitInlineEdit,
  onCancelTransform,
  onUpdateStyle,
  onUpdateLayout,
  onFoilLayersChange,
  onUploadCustomFont,
  onSelectCustomFont,
  onDeleteCustomFont,
  onShowStatsLayer,
  onResetPositionsOnly,
  onResetLayout,
  onResetStyle,
}: StyleTabProps) {
  const [sizeClampHint, setSizeClampHint] = useState<string | null>(null);
  const [selectedColorTarget, setSelectedColorTarget] = useState<ColorStyleTargetId>(
    () => selectionToColorTarget(selection) ?? 'title'
  );
  const [fontFeedback, setFontFeedback] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [fontBusy, setFontBusy] = useState(false);
  const fontUploadInputRef = useRef<HTMLInputElement | null>(null);
  const uploadFontBtnRef = useRef<HTMLButtonElement | null>(null);
  const objectRgbaTargetRef = useRef<HTMLSelectElement | null>(null);
  const objStrokeInputRef = useRef<HTMLInputElement | null>(null);
  const cardStrokeInputRef = useRef<HTMLInputElement | null>(null);
  const showRarityCheckboxRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const mapped = selectionToColorTarget(selection);
    if (mapped) {
      setSelectedColorTarget(mapped);
    }
  }, [selection]);

  const activeObjOverride: RgbaColorOverride = card.style.elementStyles?.[selectedColorTarget] ?? {};
  const patchObjectOverride = (
    patch: Partial<RgbaColorOverride>,
    coalesceKey?: string | null
  ) => {
    const currentAll = card.style.elementStyles ?? {};
    const merged: Record<string, unknown> = {
      ...currentAll[selectedColorTarget],
      ...patch,
    };
    const nextEntry: RgbaColorOverride = {};
    for (const [k, v] of Object.entries(merged)) {
      if (v !== undefined) {
        (nextEntry as Record<string, unknown>)[k] = v;
      }
    }
    const nextAll: Partial<Record<ColorStyleTargetId, RgbaColorOverride>> = {
      ...currentAll,
    };
    if (Object.keys(nextEntry).length > 0) {
      nextAll[selectedColorTarget] = nextEntry;
    } else {
      delete nextAll[selectedColorTarget];
    }
    onUpdateStyle(
      { elementStyles: Object.keys(nextAll).length > 0 ? nextAll : undefined },
      coalesceKey
    );
  };
  const resetObjectOverride = () => {
    const currentAll = { ...(card.style.elementStyles ?? {}) };
    delete currentAll[selectedColorTarget];
    onUpdateStyle(
      { elementStyles: Object.keys(currentAll).length > 0 ? currentAll : undefined },
      null
    );
  };
  const showStatsCheckboxRef = useRef<HTMLInputElement | null>(null);
  const resetStyleBtnRef = useRef<HTMLButtonElement | null>(null);
  const foilContainerRef = useRef<HTMLDivElement | null>(null);
  const formatUnitValue = (mm: number, unit: 'mm' | 'px' = sizeUnit) => {
    if (unit === 'px') return String(Math.round(mm * MM_TO_PX_300DPI));
    const r2 = Math.round(mm * 100) / 100;
    const r1 = Math.round(r2 * 10) / 10;
    return String(Math.abs(r2 - r1) < 0.005 ? r1 : r2);
  };

  const [wFocused, setWFocused] = useState(false);
  const [hFocused, setHFocused] = useState(false);
  const [wDraft, setWDraft] = useState(() => formatUnitValue(card.customSize.widthMm));
  const [hDraft, setHDraft] = useState(() => formatUnitValue(card.customSize.heightMm));
  const latestCustomSizeRef = useRef<CustomCardSize>({ ...card.customSize });
  latestCustomSizeRef.current = { ...card.customSize };

  const wSnapshotRef = useRef<{ format: CardFormatId; customSize: CustomCardSize }>({
    format: card.format,
    customSize: { ...card.customSize },
  });
  const hSnapshotRef = useRef<{ format: CardFormatId; customSize: CustomCardSize }>({
    format: card.format,
    customSize: { ...card.customSize },
  });
  const skipWBlurRef = useRef(false);
  const skipHBlurRef = useRef(false);
  const preserveHintOnceRef = useRef(false);

  useEffect(() => {
    if (preserveHintOnceRef.current) {
      preserveHintOnceRef.current = false;
      return;
    }
    setSizeClampHint(null);
  }, [card.format, card.customSize.widthMm, card.customSize.heightMm, sizeUnit]);

  const wInputValue = wFocused ? wDraft : formatUnitValue(card.customSize.widthMm);
  const hInputValue = hFocused ? hDraft : formatUnitValue(card.customSize.heightMm);

  const minPxBound = Math.round(MIN_CUSTOM_MM * MM_TO_PX_300DPI);
  const maxPxBound = Math.round(MAX_CUSTOM_MM * MM_TO_PX_300DPI);
  const minRawBound = sizeUnit === 'mm' ? MIN_CUSTOM_MM : minPxBound;
  const maxRawBound = sizeUnit === 'mm' ? MAX_CUSTOM_MM : maxPxBound;

  const defaultStyle = CARD_PRESETS[card.preset].defaultStyle;
  const defaultLayout = createDefaultLayoutOverrides();
  const hasAlignmentOverride =
    card.style.bodyAlign !== defaultStyle.bodyAlign ||
    card.layout.bodyVerticalAlign !== defaultLayout.bodyVerticalAlign ||
    card.layout.titleAlign !== defaultLayout.titleAlign ||
    card.layout.subtitleAlign !== defaultLayout.subtitleAlign ||
    card.layout.statLeftAlign !== defaultLayout.statLeftAlign ||
    card.layout.statRightAlign !== defaultLayout.statRightAlign ||
    card.layout.footerAlign !== defaultLayout.footerAlign;
  const hasPosOrSizeOverride =
    hasAnyLayoutAdjustment(card.layout) ||
    card.overlays.some((ov) => Math.abs(ov.x) > 0.01 || Math.abs(ov.y) > 0.01);

  const rawToClampedMm = (raw: number, unit: 'mm' | 'px' = sizeUnit): number => {
    if (unit === 'px') {
      const roundedPx = Math.round(raw);
      if (roundedPx >= maxPxBound) return MAX_CUSTOM_MM;
      if (roundedPx <= minPxBound) return MIN_CUSTOM_MM;
      const mm = Math.max(MIN_CUSTOM_MM, Math.min(MAX_CUSTOM_MM, raw / MM_TO_PX_300DPI));
      return Math.round(mm * 100) / 100;
    }
    const mm = Math.max(MIN_CUSTOM_MM, Math.min(MAX_CUSTOM_MM, raw));
    return Math.round(mm * 100) / 100;
  };

  const parseDraftMm = (draftStr: string, fallbackMm: number): number => {
    const trimmed = draftStr.trim();
    const raw = Number(trimmed);
    if (!trimmed || !Number.isFinite(raw)) return fallbackMm;
    return rawToClampedMm(raw, sizeUnit);
  };

  const commitDimension = (axis: 'w' | 'h', draftStr: string): boolean => {
    const curSize = latestCustomSizeRef.current;
    const trimmed = draftStr.trim();
    const raw = Number(trimmed);
    const currentMm = axis === 'w' ? curSize.widthMm : curSize.heightMm;
    if (!trimmed || !Number.isFinite(raw)) {
      preserveHintOnceRef.current = false;
      setSizeClampHint(null);
      return false;
    }
    const roundedMm = parseDraftMm(trimmed, currentMm);
    let nextWidthMm = curSize.widthMm;
    let nextHeightMm = curSize.heightMm;
    let finalDimMm = roundedMm;
    let lockClamped = false;

    if (curSize.lockAspect && curSize.widthMm > 0 && curSize.heightMm > 0) {
      const ratio = curSize.heightMm / curSize.widthMm;
      if (axis === 'w') {
        const rawPairedH = roundedMm * ratio;
        const clampedPairedH = Math.min(MAX_CUSTOM_MM, Math.max(MIN_CUSTOM_MM, rawPairedH));
        if (Math.abs(rawPairedH - clampedPairedH) > 0.005) {
          lockClamped = true;
          finalDimMm =
            Math.round(
              Math.min(MAX_CUSTOM_MM, Math.max(MIN_CUSTOM_MM, clampedPairedH / ratio)) * 100
            ) / 100;
        }
        nextWidthMm = finalDimMm;
        nextHeightMm = Math.round(clampedPairedH * 100) / 100;
      } else {
        const rawPairedW = roundedMm / ratio;
        const clampedPairedW = Math.min(MAX_CUSTOM_MM, Math.max(MIN_CUSTOM_MM, rawPairedW));
        if (Math.abs(rawPairedW - clampedPairedW) > 0.005) {
          lockClamped = true;
          finalDimMm =
            Math.round(
              Math.min(MAX_CUSTOM_MM, Math.max(MIN_CUSTOM_MM, clampedPairedW * ratio)) * 100
            ) / 100;
        }
        nextWidthMm = Math.round(clampedPairedW * 100) / 100;
        nextHeightMm = finalDimMm;
      }
    } else if (axis === 'w') {
      nextWidthMm = roundedMm;
    } else {
      nextHeightMm = roundedMm;
    }

    const isSame = Math.abs(finalDimMm - currentMm) < 0.005;
    const willChange = !isSame;
    let clampedHint: string | null = null;
    if (lockClamped) {
      clampedHint = `Aspect lock capped to ${formatUnitValue(finalDimMm)} ${sizeUnit} (bounds ${minRawBound}–${maxRawBound} ${sizeUnit}).`;
    } else if (raw < minRawBound || raw > maxRawBound) {
      clampedHint = `Clamped to ${minRawBound}–${maxRawBound} ${sizeUnit}.`;
    }
    if (clampedHint) {
      preserveHintOnceRef.current = willChange;
      setSizeClampHint(clampedHint);
    } else {
      preserveHintOnceRef.current = false;
      setSizeClampHint(null);
    }
    if (!isSame) {
      latestCustomSizeRef.current = {
        ...curSize,
        widthMm: nextWidthMm,
        heightMm: nextHeightMm,
      };
      const coalesceKey = axis === 'w' ? 'inline:customSize:w' : 'inline:customSize:h';
      if (axis === 'w') {
        onUpdateCustomSize({ widthMm: roundedMm }, { discrete: false, coalesceKey });
      } else {
        onUpdateCustomSize({ heightMm: roundedMm }, { discrete: false, coalesceKey });
      }
    }
    return true;
  };

  const latestSizeStateRef = useRef({
    wFocused,
    hFocused,
    wDraft,
    hDraft,
    commitDimension,
    onCommitCustomSize,
    onCancelCustomSize,
  });
  latestSizeStateRef.current = {
    wFocused,
    hFocused,
    wDraft,
    hDraft,
    commitDimension,
    onCommitCustomSize,
    onCancelCustomSize,
  };

  useEffect(() => {
    return () => {
      const cur = latestSizeStateRef.current;
      if (cur.wFocused) {
        if (cur.commitDimension('w', cur.wDraft)) {
          cur.onCommitCustomSize();
        } else {
          cur.onCancelCustomSize(wSnapshotRef.current);
        }
      } else if (cur.hFocused) {
        if (cur.commitDimension('h', cur.hDraft)) {
          cur.onCommitCustomSize();
        } else {
          cur.onCancelCustomSize(hSnapshotRef.current);
        }
      }
    };
  }, []);

  return (
    <>
      {/* 1. Card Dimensions & Flexible Custom Size */}
      {(() => {
        const formatSpec = resolveCardFormatSpec(card.format, card.customSize, card.bleedPreset);
        const activeBleedId = card.bleedPreset ?? 'standard';
        return (
          <div className="border-2 border-black bg-[#FFF6B3] p-2 space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-bold uppercase">CARD DIMENSIONS</span>
              <span className="text-[10px] font-bold tabular-nums bg-white border border-black px-1">
                {formatSpec.dimensionsMm}
              </span>
            </div>
            <div role="group" aria-label="Card format" className="grid grid-cols-5 border-2 border-black bg-white">
              {ALL_FORMAT_ORDER.map((fmtId) => {
                const active = card.format === fmtId;
                const shortName =
                  fmtId === 'poker'
                    ? 'POKER'
                    : fmtId === 'tarot'
                      ? 'TAROT'
                      : fmtId === 'mini'
                        ? 'MINI'
                        : fmtId === 'square'
                          ? 'SQUARE'
                          : 'CUSTOM';
                return (
                  <button
                    key={fmtId}
                    type="button"
                    data-testid={`format-chip-${fmtId}`}
                    onClick={() => {
                      setSizeClampHint(null);
                      onUpdateFormat(fmtId);
                    }}
                    aria-pressed={active}
                    className={`min-h-[24px] py-1 text-[10px] font-bold uppercase border-r last:border-r-0 border-black cursor-pointer ${
                      active
                        ? 'bg-black text-[#FFE600]'
                        : 'bg-white hover:bg-[#FFF6B3] text-black'
                    }`}
                  >
                    {shortName}
                  </button>
                );
              })}
            </div>

            {onUpdateBleedPreset && (
              <div className="pt-1 border-t border-black space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-bold uppercase" title="Print-on-Demand bleed preset">PRINT BLEED (POD)</span>
                  <span className="text-[10px] font-bold tabular-nums bg-white border border-black px-1">
                    +{formatSpec.bleedMm}mm · {formatSpec.bleedWidthPx}×{formatSpec.bleedHeightPx}px
                  </span>
                </div>
                <div role="group" aria-label="Print bleed preset" className="grid grid-cols-4 border-2 border-black bg-white">
                  {BLEED_PRESET_ORDER.map((bpId) => {
                    const specDef = POD_BLEED_PRESETS[bpId];
                    const active = activeBleedId === bpId;
                    return (
                      <button
                        key={bpId}
                        type="button"
                        data-testid={`bleed-preset-${bpId}`}
                        title={`${specDef.label} (+${specDef.bleedMm}mm bleed, R=${specDef.cornerRadiusMm}mm corners)`}
                        onClick={() => onUpdateBleedPreset(bpId)}
                        aria-pressed={active}
                        className={`min-h-[24px] py-1 text-[10px] font-bold uppercase border-r last:border-r-0 border-black cursor-pointer ${
                          active
                            ? 'bg-[#FF2E93] text-black'
                            : 'bg-white hover:bg-[#FFF6B3] text-black'
                        }`}
                      >
                        {specDef.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {onToggleCornerMask && (
              <label className="flex items-center justify-between gap-2 pt-1 border-t border-black cursor-pointer select-none">
                <span className="text-[10px] font-bold uppercase">
                  CORNER CUT MASK (PREVIEW · R={formatSpec.cornerRadiusMm}MM)
                </span>
                <input
                  type="checkbox"
                  data-testid="toggle-corner-mask"
                  checked={showCornerMask}
                  onChange={onToggleCornerMask}
                  className="nb-checkbox cursor-pointer shrink-0"
                />
              </label>
            )}

        {card.format === 'custom' && (
          <div className="space-y-1.5 pt-1 border-t border-black">
            <div className="flex flex-wrap gap-1">
              {QUICK_CUSTOM_SIZES.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => {
                    setWFocused(false);
                    setHFocused(false);
                    skipWBlurRef.current = false;
                    skipHBlurRef.current = false;
                    setWDraft(formatUnitValue(q.widthMm));
                    setHDraft(formatUnitValue(q.heightMm));
                    setSizeClampHint(null);
                    onUpdateCustomSize(
                      {
                        widthMm: q.widthMm,
                        heightMm: q.heightMm,
                      },
                      { discrete: true }
                    );
                  }}
                  className="min-h-[24px] bg-white hover:bg-[#FFE600] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer"
                >
                  {q.label}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between gap-1">
              <div role="group" aria-label="Dimension unit" className="flex border border-black bg-white">
                {(['mm', 'px'] as const).map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    aria-pressed={sizeUnit === unit}
                    onClick={() => {
                      onSizeUnitChange(unit);
                      setWFocused(false);
                      setHFocused(false);
                      skipWBlurRef.current = false;
                      skipHBlurRef.current = false;
                      setWDraft(formatUnitValue(card.customSize.widthMm, unit));
                      setHDraft(formatUnitValue(card.customSize.heightMm, unit));
                      setSizeClampHint(null);
                    }}
                    className={`min-h-[24px] px-1.5 py-0.5 text-[10px] font-bold uppercase border-r last:border-r-0 border-black cursor-pointer ${
                      sizeUnit === unit ? 'bg-black text-[#FFE600]' : 'bg-white text-black'
                    }`}
                  >
                    {unit.toUpperCase()}
                  </button>
                ))}
              </div>
              <label className="min-h-[24px] flex items-center gap-1 text-[10px] font-bold uppercase cursor-pointer">
                <input
                  type="checkbox"
                  checked={card.customSize.lockAspect}
                  onChange={(e) =>
                    onUpdateCustomSize({ lockAspect: e.target.checked }, { discrete: true })
                  }
                  className="nb-checkbox"
                />
                <span>LOCK RATIO</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  const nextW = wFocused
                    ? parseDraftMm(wDraft, card.customSize.widthMm)
                    : card.customSize.widthMm;
                  const nextH = hFocused
                    ? parseDraftMm(hDraft, card.customSize.heightMm)
                    : card.customSize.heightMm;
                  setWFocused(false);
                  setHFocused(false);
                  skipWBlurRef.current = false;
                  skipHBlurRef.current = false;
                  setWDraft(formatUnitValue(nextH));
                  setHDraft(formatUnitValue(nextW));
                  setSizeClampHint(null);
                  onUpdateCustomSize(
                    {
                      widthMm: nextH,
                      heightMm: nextW,
                    },
                    { discrete: true }
                  );
                }}
                className="min-h-[24px] bg-white hover:bg-[#FFE600] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer"
              >
                SWAP W↔H
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <CustomDimensionInput
                axis="w"
                id="custom-size-w"
                label="WIDTH"
                sizeUnit={sizeUnit}
                minRawBound={minRawBound}
                maxRawBound={maxRawBound}
                value={wInputValue}
                focused={wFocused}
                draft={wDraft}
                snapshotRef={wSnapshotRef}
                skipBlurRef={skipWBlurRef}
                latestCustomSizeRef={latestCustomSizeRef}
                format={card.format}
                formatUnitValue={formatUnitValue}
                rawToClampedMm={rawToClampedMm}
                commitDimension={commitDimension}
                onUpdateCustomSize={onUpdateCustomSize}
                onCommitCustomSize={onCommitCustomSize}
                onCancelCustomSize={onCancelCustomSize}
                setFocused={setWFocused}
                setDraft={setWDraft}
                setSizeClampHint={setSizeClampHint}
              />
              <CustomDimensionInput
                axis="h"
                id="custom-size-h"
                label="HEIGHT"
                sizeUnit={sizeUnit}
                minRawBound={minRawBound}
                maxRawBound={maxRawBound}
                value={hInputValue}
                focused={hFocused}
                draft={hDraft}
                snapshotRef={hSnapshotRef}
                skipBlurRef={skipHBlurRef}
                latestCustomSizeRef={latestCustomSizeRef}
                format={card.format}
                formatUnitValue={formatUnitValue}
                rawToClampedMm={rawToClampedMm}
                commitDimension={commitDimension}
                onUpdateCustomSize={onUpdateCustomSize}
                onCommitCustomSize={onCommitCustomSize}
                onCancelCustomSize={onCancelCustomSize}
                setFocused={setHFocused}
                setDraft={setHDraft}
                setSizeClampHint={setSizeClampHint}
              />
            </div>
            <p className="text-[10px] font-bold text-black">
              Bounds: {MIN_CUSTOM_MM}–{MAX_CUSTOM_MM} mm ({minPxBound}–{maxPxBound} px @ 300 DPI)
            </p>
            {sizeClampHint && (
              <p role="status" className="text-[10px] font-bold uppercase text-[#B8005C]">
                {sizeClampHint}
              </p>
            )}
          </div>
        )}
      </div>
        );
      })()}

      {/* 2. Colors */}
      <InspectorSection title="COLORS & ALPHA" defaultOpen>
        <div className="grid grid-cols-2 gap-2">
          <ColorField
            id="style-bg-color"
            label="CARD BG"
            value={card.style.backgroundColor}
            coalesceKey="inline:style:backgroundColor"
            onChange={(v, ck) => onUpdateStyle({ backgroundColor: v }, ck)}
            onCommit={onCommitInlineEdit}
            onCancel={(ck, initial) =>
              onCancelTransform(ck, (prev) => ({
                ...prev,
                style: { ...prev.style, backgroundColor: initial },
              }))
            }
            opacity={card.style.backgroundOpacity ?? 100}
            opacityCoalesceKey="style:backgroundOpacity"
            onOpacityChange={(op, ck) => onUpdateStyle({ backgroundOpacity: op }, ck)}
          />
          <ColorField
            id="style-panel-color"
            label="PANEL BG"
            value={card.style.panelColor}
            coalesceKey="inline:style:panelColor"
            onChange={(v, ck) => onUpdateStyle({ panelColor: v }, ck)}
            onCommit={onCommitInlineEdit}
            onCancel={(ck, initial) =>
              onCancelTransform(ck, (prev) => ({
                ...prev,
                style: { ...prev.style, panelColor: initial },
              }))
            }
            opacity={card.style.panelOpacity ?? 100}
            opacityCoalesceKey="style:panelOpacity"
            onOpacityChange={(op, ck) => onUpdateStyle({ panelOpacity: op }, ck)}
          />
          <ColorField
            id="style-accent-color"
            label="ACCENT"
            value={card.style.accentColor}
            coalesceKey="inline:style:accentColor"
            onChange={(v, ck) => onUpdateStyle({ accentColor: v }, ck)}
            onCommit={onCommitInlineEdit}
            onCancel={(ck, initial) =>
              onCancelTransform(ck, (prev) => ({
                ...prev,
                style: { ...prev.style, accentColor: initial },
              }))
            }
            opacity={card.style.accentOpacity ?? 100}
            opacityCoalesceKey="style:accentOpacity"
            onOpacityChange={(op, ck) => onUpdateStyle({ accentOpacity: op }, ck)}
          />
          <ColorField
            id="style-frame-color"
            label="FRAME / BORDER"
            value={card.style.frameColor}
            coalesceKey="inline:style:frameColor"
            onChange={(v, ck) => onUpdateStyle({ frameColor: v }, ck)}
            onCommit={onCommitInlineEdit}
            onCancel={(ck, initial) =>
              onCancelTransform(ck, (prev) => ({
                ...prev,
                style: { ...prev.style, frameColor: initial },
              }))
            }
            opacity={card.style.frameOpacity ?? 100}
            opacityCoalesceKey="style:frameOpacity"
            onOpacityChange={(op, ck) => onUpdateStyle({ frameOpacity: op }, ck)}
          />
          <div className="col-span-2">
            <ColorField
              id="style-text-color"
              label="TEXT COLOR"
              value={card.style.textColor}
              coalesceKey="inline:style:textColor"
              onChange={(v, ck) => onUpdateStyle({ textColor: v }, ck)}
              onCommit={onCommitInlineEdit}
              onCancel={(ck, initial) =>
                onCancelTransform(ck, (prev) => ({
                  ...prev,
                  style: { ...prev.style, textColor: initial },
                }))
              }
              opacity={card.style.textOpacity ?? 100}
              opacityCoalesceKey="style:textOpacity"
              onOpacityChange={(op, ck) => onUpdateStyle({ textOpacity: op }, ck)}
            />
          </div>
          <ColorField
            id="style-stat-left-color"
            label="STAT LEFT COLOR"
            value={card.style.statLeftColor}
            coalesceKey="inline:style:statLeftColor"
            onChange={(v, ck) => onUpdateStyle({ statLeftColor: v }, ck)}
            onCommit={onCommitInlineEdit}
            onCancel={(ck, initial) =>
              onCancelTransform(ck, (prev) => ({
                ...prev,
                style: { ...prev.style, statLeftColor: initial },
              }))
            }
            opacity={card.style.statLeftOpacity ?? 100}
            opacityCoalesceKey="style:statLeftOpacity"
            onOpacityChange={(op, ck) => onUpdateStyle({ statLeftOpacity: op }, ck)}
          />
          <ColorField
            id="style-stat-right-color"
            label="STAT RIGHT COLOR"
            value={card.style.statRightColor}
            coalesceKey="inline:style:statRightColor"
            onChange={(v, ck) => onUpdateStyle({ statRightColor: v }, ck)}
            onCommit={onCommitInlineEdit}
            onCancel={(ck, initial) =>
              onCancelTransform(ck, (prev) => ({
                ...prev,
                style: { ...prev.style, statRightColor: initial },
              }))
            }
            opacity={card.style.statRightOpacity ?? 100}
            opacityCoalesceKey="style:statRightOpacity"
            onOpacityChange={(op, ck) => onUpdateStyle({ statRightOpacity: op }, ck)}
          />
        </div>

        {hasLowTextContrast && (
          <div
            role="status"
            data-testid="inspector-contrast-warning"
            className="bg-[#FFE600] text-black border-2 border-black px-2 py-1 text-[10px] font-bold uppercase flex items-center gap-1.5"
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>LOW TEXT CONTRAST ON PANEL BG</span>
          </div>
        )}
      </InspectorSection>

      <InspectorSection title="OBJECT COLOR & OPACITY (RGBA)" defaultOpen={false}>
        <div className="space-y-2">
          <div className="flex items-center gap-1.5">
            <select
              ref={objectRgbaTargetRef}
              aria-label="Object color target"
              data-testid="object-rgba-target-select"
              value={selectedColorTarget}
              onChange={(e) => setSelectedColorTarget(e.target.value as ColorStyleTargetId)}
              className="flex-1 min-w-0 min-h-[26px] bg-white border-2 border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer"
            >
              {COLOR_STYLE_TARGET_IDS.map((targetId) => {
                const hasCustom = Boolean(card.style.elementStyles?.[targetId]);
                return (
                  <option key={targetId} value={targetId}>
                    {COLOR_TARGET_LABELS[targetId]}
                    {hasCustom ? ' *' : ''}
                  </option>
                );
              })}
            </select>
            {card.style.elementStyles?.[selectedColorTarget] && (
              <button
                type="button"
                data-testid="object-rgba-reset-btn"
                onClick={() => {
                  resetObjectOverride();
                  requestAnimationFrame(() => objectRgbaTargetRef.current?.focus());
                }}
                className="min-h-[26px] bg-white hover:bg-[#FFE600] border-2 border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-1 shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>RESET</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2">
            {selectedColorTarget !== 'frame' && (
              <ColorField
                id={`obj-${selectedColorTarget}-bg`}
                label={selectedColorTarget === 'artwork' ? 'ART BOX BACKDROP' : 'BG / FILL OVERRIDE'}
                value={
                  activeObjOverride.bgColor ??
                  (selectedColorTarget === 'background'
                    ? card.style.backgroundColor
                    : selectedColorTarget === 'artwork'
                      ? card.artwork.backdrop === 'light' ||
                        (!card.artwork.backdrop &&
                          (card.preset === 'zine' || card.preset === 'minimal'))
                        ? '#FFFFFF'
                        : '#0D1117'
                      : selectedColorTarget === 'statLeft'
                        ? card.style.statLeftColor
                        : selectedColorTarget === 'statRight'
                          ? card.style.statRightColor
                          : card.style.panelColor)
                }
                coalesceKey={`inline:style:element:${selectedColorTarget}:bgColor`}
                onChange={(v, ck) => patchObjectOverride({ bgColor: v }, ck)}
                onCommit={onCommitInlineEdit}
                onCancel={(ck) => onCancelTransform(ck)}
                opacity={activeObjOverride.bgOpacity ?? 100}
                opacityCoalesceKey={`style:element:${selectedColorTarget}:bgOpacity`}
                opacityLabel={selectedColorTarget === 'artwork' ? 'BACKDROP ALPHA' : 'BG ALPHA'}
                onOpacityChange={(op, ck) => patchObjectOverride({ bgOpacity: op }, ck)}
              />
            )}

            {selectedColorTarget !== 'background' && selectedColorTarget !== 'frame' && selectedColorTarget !== 'artwork' && (
              <ColorField
                id={`obj-${selectedColorTarget}-text`}
                label="TEXT COLOR OVERRIDE"
                value={activeObjOverride.textColor ?? card.style.textColor}
                coalesceKey={`inline:style:element:${selectedColorTarget}:textColor`}
                onChange={(v, ck) => patchObjectOverride({ textColor: v }, ck)}
                onCommit={onCommitInlineEdit}
                onCancel={(ck) => onCancelTransform(ck)}
                opacity={activeObjOverride.textOpacity ?? 100}
                opacityCoalesceKey={`style:element:${selectedColorTarget}:textOpacity`}
                opacityLabel="TEXT ALPHA"
                onOpacityChange={(op, ck) => patchObjectOverride({ textOpacity: op }, ck)}
              />
            )}

            {selectedColorTarget !== 'background' &&
              selectedColorTarget !== 'artwork' &&
              selectedColorTarget !== 'subtitle' &&
              selectedColorTarget !== 'footer' && (
              <ColorField
                id={`obj-${selectedColorTarget}-border`}
                label="BORDER OVERRIDE"
                value={activeObjOverride.borderColor ?? card.style.frameColor}
                coalesceKey={`inline:style:element:${selectedColorTarget}:borderColor`}
                onChange={(v, ck) => patchObjectOverride({ borderColor: v }, ck)}
                onCommit={onCommitInlineEdit}
                onCancel={(ck) => onCancelTransform(ck)}
                opacity={activeObjOverride.borderOpacity ?? 100}
                opacityCoalesceKey={`style:element:${selectedColorTarget}:borderOpacity`}
                opacityLabel="BORDER ALPHA"
                onOpacityChange={(op, ck) => patchObjectOverride({ borderOpacity: op }, ck)}
              />
            )}

            {(TEXT_STYLE_TARGET_IDS as readonly string[]).includes(selectedColorTarget) && (
              <div className="pt-1.5 border-t border-black space-y-2">
                <label className="block space-y-1">
                  <span className="block text-[10px] font-bold uppercase">
                    FONT OVERRIDE ({COLOR_TARGET_LABELS[selectedColorTarget].toUpperCase()})
                  </span>
                  <select
                    data-testid="object-font-override-select"
                    value={activeObjOverride.fontId ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      patchObjectOverride({ fontId: val || undefined }, null);
                    }}
                    className="w-full bg-white border-2 border-black px-1.5 py-1 text-[10.5px] font-bold text-black cursor-pointer"
                  >
                    <option value="">(Inherit Card Font)</option>
                    <optgroup label="Built-in Fonts">
                      {Object.entries(BUILTIN_ELEMENT_FONTS).map(([bfId, bf]) => (
                        <option key={bfId} value={bfId}>
                          {bf.label}
                        </option>
                      ))}
                    </optgroup>
                    {(card.customFonts?.length ?? 0) > 0 && (
                      <optgroup label="Custom Uploaded Fonts">
                        {(card.customFonts ?? []).map((cf) => (
                          <option key={cf.id} value={cf.id}>
                            {cf.name} ({cf.format})
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>

                <div className="border border-black bg-[#FFF6B3] p-1.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-bold uppercase">
                      TEXT STROKE &amp; SHADOW OVERRIDE
                    </span>
                    {activeObjOverride.textEffect && (
                      <button
                        type="button"
                        onClick={() => {
                          patchObjectOverride({ textEffect: undefined }, null);
                          requestAnimationFrame(() => objStrokeInputRef.current?.focus());
                        }}
                        className="min-h-[24px] px-1.5 bg-white hover:bg-[#FF2E93] border border-black text-[10px] font-bold uppercase cursor-pointer"
                      >
                        CLEAR FX
                      </button>
                    )}
                  </div>
                  {(() => {
                    const baseFx = card.style.textEffect ?? {};
                    const fx: TextEffectConfig = activeObjOverride.textEffect ?? {};
                    const strokeW = fx.strokeWidth ?? baseFx.strokeWidth ?? 0;
                    const strokeCol = fx.strokeColor ?? baseFx.strokeColor ?? '#000000';
                    const shadowOp = fx.shadowOpacity ?? baseFx.shadowOpacity ?? 0;
                    const shadowCol = fx.shadowColor ?? baseFx.shadowColor ?? '#000000';
                    const patchFx = (p: Partial<TextEffectConfig>, ck: string | null) =>
                      patchObjectOverride({ textEffect: { ...fx, ...p } }, ck);
                    return (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor={`obj-${selectedColorTarget}-stroke`} className="text-[10px] font-bold uppercase">
                            STROKE ({strokeW}px)
                          </label>
                          <EffectColorInput
                            ariaLabel="Override text stroke color"
                            value={strokeCol}
                            onChange={(nextHex) =>
                              patchFx({ strokeColor: nextHex }, `style:element:${selectedColorTarget}:textEffect:strokeColor`)
                            }
                            onCommit={onCommitInlineEdit}
                          />
                        </div>
                        <input
                          ref={objStrokeInputRef}
                          id={`obj-${selectedColorTarget}-stroke`}
                          type="range"
                          min={0}
                          max={6}
                          step={0.5}
                          value={strokeW}
                          onChange={(e) =>
                            patchFx(
                              { strokeWidth: Number(e.target.value) },
                              `style:element:${selectedColorTarget}:textEffect:strokeWidth`
                            )
                          }
                          onPointerUp={() => onCommitInlineEdit()}
                          onBlur={() => onCommitInlineEdit()}
                          onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
                          className="nb-range"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor={`obj-${selectedColorTarget}-shadow`} className="text-[10px] font-bold uppercase">
                            SHADOW ({shadowOp}%)
                          </label>
                          <EffectColorInput
                            ariaLabel="Override text shadow color"
                            value={shadowCol}
                            onChange={(nextHex) =>
                              patchFx({ shadowColor: nextHex }, `style:element:${selectedColorTarget}:textEffect:shadowColor`)
                            }
                            onCommit={onCommitInlineEdit}
                          />
                        </div>
                        <input
                          id={`obj-${selectedColorTarget}-shadow`}
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          value={shadowOp}
                          onChange={(e) =>
                            patchFx(
                              { shadowOpacity: Number(e.target.value) },
                              `style:element:${selectedColorTarget}:textEffect:shadowOpacity`
                            )
                          }
                          onPointerUp={() => onCommitInlineEdit()}
                          onBlur={() => onCommitInlineEdit()}
                          onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
                          className="nb-range"
                        />
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}
          </div>
        </div>
      </InspectorSection>

      {/* 3. Typography & Vertical Alignment */}
      <InspectorSection title="TYPOGRAPHY & SCALE" defaultOpen>
        <div>
          <span className="block text-[10px] font-bold uppercase mb-1.5">
            FONT PAIRING
          </span>
          <div role="group" aria-label="Font pairing" className="space-y-1">
            {(Object.keys(FONT_PAIRINGS) as FontPairingId[]).map((pairId) => {
              const pair = FONT_PAIRINGS[pairId];
              const selected = card.style.fontPairing === pairId && !card.style.customFontId;
              return (
                <button
                  key={pairId}
                  type="button"
                  onClick={() => {
                    onUpdateStyle({ fontPairing: pairId, customFontId: undefined });
                  }}
                  aria-pressed={selected}
                  className={`w-full text-left px-2.5 py-1 border-2 border-black cursor-pointer flex items-center justify-between ${
                    selected
                      ? 'bg-[#FFE600] shadow-[3px_3px_0_0_#000]'
                      : 'bg-white hover:bg-[#FFF6B3]'
                  }`}
                >
                  <span className="text-xs font-bold uppercase">{pair.label}</span>
                  <span className="text-[10px] font-bold text-black">
                    {pairId === 'classic-rpg'
                      ? 'Crimson Pro + DM Sans'
                      : pairId === 'mono-tech'
                        ? 'Space Mono'
                        : 'DM Sans + Space Mono'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {onUploadCustomFont && (
          <div className="space-y-1.5 border-t border-black pt-2">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-bold uppercase">
                CUSTOM FONTS ({(card.customFonts ?? []).length}/{MAX_CUSTOM_FONTS})
              </span>
              <input
                ref={fontUploadInputRef}
                type="file"
                accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
                aria-label="Upload custom font file"
                data-testid="custom-font-file-input"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setFontBusy(true);
                  setFontFeedback(null);
                  try {
                    const res = await onUploadCustomFont(file);
                    if (res.ok && res.font) {
                      setFontFeedback({ kind: 'ok', text: `LOADED: ${res.font.name}` });
                    } else {
                      setFontFeedback({
                        kind: 'error',
                        text: res.error || 'Failed to load custom font.',
                      });
                    }
                  } catch {
                    setFontFeedback({
                      kind: 'error',
                      text: 'Unexpected error while loading custom font.',
                    });
                  } finally {
                    setFontBusy(false);
                  }
                }}
              />
              <button
                ref={uploadFontBtnRef}
                type="button"
                disabled={fontBusy || (card.customFonts ?? []).length >= MAX_CUSTOM_FONTS}
                data-testid="upload-custom-font-btn"
                onClick={() => fontUploadInputRef.current?.click()}
                className="min-h-[24px] bg-white hover:bg-[#FFE600] disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:shadow-none disabled:cursor-not-allowed border-2 border-black px-2 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-1"
              >
                <Upload className="w-3 h-3" />
                <span>{fontBusy ? 'LOADING...' : 'UPLOAD .TTF/.OTF/.WOFF'}</span>
              </button>
            </div>

            {fontFeedback && (
              <div
                role="status"
                data-testid="custom-font-feedback"
                className={`border-2 border-black px-2 py-1 text-[10px] font-bold uppercase ${
                  fontFeedback.kind === 'error'
                    ? 'bg-[#FF2E93] text-black'
                    : 'bg-[#FFF6B3] text-black'
                }`}
              >
                {fontFeedback.text}
              </div>
            )}

            {(card.customFonts ?? []).length > 0 && (
              <ul className="space-y-1">
                {(card.customFonts ?? []).map((cf) => {
                  const isActive = card.style.customFontId === cf.id;
                  return (
                    <li
                      key={cf.id}
                      data-testid={`custom-font-item-${cf.id}`}
                      className={`border-2 border-black px-1.5 py-0.5 flex items-center justify-between gap-1 ${
                        isActive ? 'bg-[#FFE600]' : 'bg-white'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectCustomFont?.(isActive ? null : cf.id)}
                        aria-pressed={isActive}
                        className="min-w-0 flex-1 text-left text-[10px] font-bold truncate cursor-pointer"
                      >
                        {cf.name} ({cf.format.toUpperCase()})
                      </button>
                      {onDeleteCustomFont && (
                        <button
                          type="button"
                          aria-label={`Remove font ${cf.name}`}
                          onClick={() => {
                            onDeleteCustomFont(cf.id);
                            requestAnimationFrame(() => uploadFontBtnRef.current?.focus());
                          }}
                          className="p-1 min-w-[24px] min-h-[24px] bg-white hover:bg-[#FF2E93] border border-black flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        <div>
          <span className="block text-[10px] font-bold uppercase mb-1">
            BODY VERTICAL ALIGN
          </span>
          <div role="group" aria-label="Body vertical alignment" className="grid grid-cols-3 border-2 border-black">
            {(['top', 'middle', 'bottom'] as VerticalAlign[]).map((val) => {
              const selected = card.layout.bodyVerticalAlign === val;
              return (
                <button
                  key={val}
                  type="button"
                  onClick={() =>
                    onUpdateLayout(
                      (prev) => ({ ...prev, bodyVerticalAlign: val }),
                      null,
                      'Body Vertical'
                    )
                  }
                  aria-pressed={selected}
                  className={`min-h-[24px] py-1 text-[10px] font-bold uppercase cursor-pointer border-r-2 last:border-r-0 border-black ${
                    selected
                      ? 'bg-black text-[#FFE600]'
                      : 'bg-white text-black hover:bg-[#FFF6B3]'
                  }`}
                >
                  {val}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2 pt-1 border-t border-black">
          <div>
            <div className="flex justify-between text-[10px] font-bold uppercase mb-1 tabular-nums">
              <label htmlFor="style-border-width">BORDER WIDTH</label>
              <span>{card.style.borderWidth} PT</span>
            </div>
            <input
              id="style-border-width"
              type="range"
              min={2}
              max={16}
              step={1}
              value={card.style.borderWidth}
              onChange={(e) => onUpdateStyle({ borderWidth: Number(e.target.value) })}
              onPointerUp={() => onCommitInlineEdit()}
              onBlur={() => onCommitInlineEdit()}
              onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
              className="nb-range"
            />
          </div>

          <div>
            <div className="flex justify-between text-[10px] font-bold uppercase mb-1 tabular-nums">
              <label htmlFor="style-art-height">ART BOX HEIGHT</label>
              <span>{card.style.artHeightPct}%</span>
            </div>
            <input
              id="style-art-height"
              type="range"
              min={20}
              max={60}
              step={1}
              value={card.style.artHeightPct}
              onChange={(e) => onUpdateStyle({ artHeightPct: Number(e.target.value) })}
              onPointerUp={() => onCommitInlineEdit()}
              onBlur={() => onCommitInlineEdit()}
              onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
              className="nb-range"
            />
          </div>

          <div>
            <div className="flex justify-between text-[10px] font-bold uppercase mb-1 tabular-nums">
              <label htmlFor="style-text-scale">TEXT SCALE</label>
              <span>{card.style.bodyFontScale}%</span>
            </div>
            <input
              id="style-text-scale"
              type="range"
              min={70}
              max={130}
              step={2}
              value={card.style.bodyFontScale}
              onChange={(e) => onUpdateStyle({ bodyFontScale: Number(e.target.value) })}
              onPointerUp={() => onCommitInlineEdit()}
              onBlur={() => onCommitInlineEdit()}
              onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
              className="nb-range"
            />
          </div>

          {/* Card-Wide Text Outline & Drop Shadow */}
          {(() => {
            const fx: TextEffectConfig = card.style.textEffect ?? {};
            const strokeW = fx.strokeWidth ?? 0;
            const strokeCol = fx.strokeColor ?? '#000000';
            const shadowOp = fx.shadowOpacity ?? 0;
            const shadowCol = fx.shadowColor ?? '#000000';
            const shadowOffX = fx.shadowOffsetX ?? 0;
            const shadowOffY = fx.shadowOffsetY ?? 2;
            const shadowBlur = fx.shadowBlur ?? 4;
            const patchFx = (p: Partial<TextEffectConfig>, ck: string | null) =>
              onUpdateStyle({ textEffect: { ...fx, ...p } }, ck);
            return (
              <div className="pt-2 border-t border-black space-y-1.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-bold uppercase">
                    TEXT OUTLINE &amp; SHADOW (ALL TEXT)
                  </span>
                  {card.style.textEffect && (
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateStyle({ textEffect: undefined }, null);
                        requestAnimationFrame(() => cardStrokeInputRef.current?.focus());
                      }}
                      className="min-h-[24px] px-1.5 bg-white hover:bg-[#FF2E93] border border-black text-[10px] font-bold uppercase cursor-pointer"
                    >
                      CLEAR FX
                    </button>
                  )}
                </div>

                <div>
                  <div className="flex justify-between items-center text-[10px] font-bold uppercase mb-1 tabular-nums">
                    <label htmlFor="style-text-stroke-width">OUTLINE ({strokeW}PX)</label>
                    <EffectColorInput
                      ariaLabel="Card text outline color"
                      value={strokeCol}
                      onChange={(nextHex) => patchFx({ strokeColor: nextHex }, 'style:textEffect:strokeColor')}
                      onCommit={onCommitInlineEdit}
                    />
                  </div>
                  <input
                    ref={cardStrokeInputRef}
                    id="style-text-stroke-width"
                    data-testid="card-text-stroke-width"
                    type="range"
                    min={0}
                    max={6}
                    step={0.5}
                    value={strokeW}
                    onChange={(e) => patchFx({ strokeWidth: Number(e.target.value) }, 'style:textEffect:strokeWidth')}
                    onPointerUp={() => onCommitInlineEdit()}
                    onBlur={() => onCommitInlineEdit()}
                    onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
                    className="nb-range"
                  />
                </div>

                <div>
                  <div className="flex justify-between items-center text-[10px] font-bold uppercase mb-1 tabular-nums">
                    <label htmlFor="style-text-shadow-opacity">DROP SHADOW ({shadowOp}%)</label>
                    <EffectColorInput
                      ariaLabel="Card text shadow color"
                      value={shadowCol}
                      onChange={(nextHex) => patchFx({ shadowColor: nextHex }, 'style:textEffect:shadowColor')}
                      onCommit={onCommitInlineEdit}
                    />
                  </div>
                  <input
                    id="style-text-shadow-opacity"
                    data-testid="card-text-shadow-opacity"
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={shadowOp}
                    onChange={(e) => patchFx({ shadowOpacity: Number(e.target.value) }, 'style:textEffect:shadowOpacity')}
                    onPointerUp={() => onCommitInlineEdit()}
                    onBlur={() => onCommitInlineEdit()}
                    onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
                    className="nb-range"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="text-[10px] font-bold uppercase flex flex-col gap-0.5 tabular-nums">
                      <span>OFF X ({shadowOffX}PX)</span>
                      <input
                        type="range"
                        min={-8}
                        max={8}
                        step={1}
                        value={shadowOffX}
                        onChange={(e) => patchFx({ shadowOffsetX: Number(e.target.value) }, 'style:textEffect:shadowOffsetX')}
                        onPointerUp={() => onCommitInlineEdit()}
                        onBlur={() => onCommitInlineEdit()}
                        onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
                        className="nb-range"
                      />
                    </label>
                    <label className="text-[10px] font-bold uppercase flex flex-col gap-0.5 tabular-nums">
                      <span>OFF Y ({shadowOffY}PX)</span>
                      <input
                        type="range"
                        min={-8}
                        max={8}
                        step={1}
                        value={shadowOffY}
                        onChange={(e) => patchFx({ shadowOffsetY: Number(e.target.value) }, 'style:textEffect:shadowOffsetY')}
                        onPointerUp={() => onCommitInlineEdit()}
                        onBlur={() => onCommitInlineEdit()}
                        onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
                        className="nb-range"
                      />
                    </label>
                  </div>
                  <label className="text-[10px] font-bold uppercase flex flex-col gap-0.5 tabular-nums">
                    <span>BLUR ({shadowBlur}PX)</span>
                    <input
                      type="range"
                      min={0}
                      max={12}
                      step={1}
                      value={shadowBlur}
                      onChange={(e) => patchFx({ shadowBlur: Number(e.target.value) }, 'style:textEffect:shadowBlur')}
                      onPointerUp={() => onCommitInlineEdit()}
                      onBlur={() => onCommitInlineEdit()}
                      onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommitInlineEdit)}
                      className="nb-range"
                    />
                  </label>
                </div>
              </div>
            );
          })()}
        </div>
      </InspectorSection>

      {/* 4. Multi-Layer Foil & Sparkle (3D + Snapshot + optional Pro 2D Bake) */}
      <InspectorSection
        title="FOIL & SPARKLE"
        icon={<Sparkles className="w-3.5 h-3.5 shrink-0" />}
        badge="3D + SNAPSHOT"
        defaultOpen={viewMode === '3d'}
        autoOpenWhen={viewMode === '3d'}
      >
        {viewMode === '2d' && (
          <div className="bg-[#FFF6B3] border border-black p-1.5 flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase">
              3D view, Snapshot PNG &amp; optional Pro 2D Bake.
            </span>
            <button
              type="button"
              data-testid="inspector-open-3d-btn"
              onClick={() => {
                onSwitchTo3D();
                requestAnimationFrame(() => {
                  const container = foilContainerRef.current;
                  if (!container || container.offsetParent === null) return;
                  container.querySelector<HTMLElement>('button:not([disabled])')?.focus();
                });
              }}
              className="min-h-[24px] bg-[#FF2E93] hover:bg-black hover:text-[#FFE600] text-black border border-black px-2 py-0.5 text-[10px] font-bold uppercase cursor-pointer shrink-0"
            >
              OPEN 3D
            </button>
          </div>
        )}
        <div ref={foilContainerRef}>
          <FoilControlsPanel
            foilLayers={card.style.foilLayers}
            onChange={onFoilLayersChange}
            onCommitInlineEdit={onCommitInlineEdit}
          />
        </div>
      </InspectorSection>

      {/* 5. Structural Feature Toggles & Resets */}
      <InspectorSection title="CARD MODULES & RESET" defaultOpen>
        <label className="flex items-center justify-between border-2 border-black p-1.5 bg-[#FFF6B3] cursor-pointer select-none">
          <span className="text-[11px] font-bold uppercase">SHOW COST BADGE</span>
          <input
            type="checkbox"
            checked={card.style.showCostBadge}
            onChange={(e) => onUpdateStyle({ showCostBadge: e.target.checked })}
            className="nb-checkbox cursor-pointer"
          />
        </label>

        <div className="border-2 border-black p-1.5 bg-[#FFF6B3] space-y-1.5">
          <label className="flex items-center justify-between cursor-pointer select-none">
            <span className="text-[11px] font-bold uppercase">SHOW RARITY BADGE</span>
            <input
              ref={showRarityCheckboxRef}
              type="checkbox"
              checked={card.style.showRarityBadge}
              onChange={(e) => onUpdateStyle({ showRarityBadge: e.target.checked })}
              className="nb-checkbox cursor-pointer shrink-0"
            />
          </label>
          {card.style.showRarityBadge && rarityHostLayerHidden && (
            <HiddenLayerBanner
              variant="inline"
              message={`${rarityHostLayerLabel} LAYER HIDDEN`}
              actionLabel={onShowRarityHostLayer ? 'SHOW' : undefined}
              onAction={
                onShowRarityHostLayer
                  ? () => {
                      onShowRarityHostLayer();
                      requestAnimationFrame(() => showRarityCheckboxRef.current?.focus());
                    }
                  : undefined
              }
            />
          )}
        </div>

        <div className="border-2 border-black p-1.5 bg-[#FFF6B3] space-y-1.5">
          <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
            <span className="text-[11px] font-bold uppercase">SHOW STAT PILLS</span>
            <input
              ref={showStatsCheckboxRef}
              type="checkbox"
              checked={card.style.showStatsFooter}
              onChange={(e) => onUpdateStyle({ showStatsFooter: e.target.checked })}
              className="nb-checkbox cursor-pointer shrink-0"
            />
          </label>
          {statsLayerHidden && (
            <HiddenLayerBanner
              variant="inline"
              message="STATS FOOTER LAYER HIDDEN"
              actionLabel="SHOW"
              onAction={() => {
                onShowStatsLayer();
                requestAnimationFrame(() => showStatsCheckboxRef.current?.focus());
              }}
            />
          )}
        </div>

        {(hasPosOrSizeOverride || hasAlignmentOverride) && (
          <div className={hasPosOrSizeOverride ? 'grid grid-cols-2 gap-1.5' : ''}>
            {hasPosOrSizeOverride && (
              <button
                type="button"
                data-testid="inspector-reset-positions-btn"
                onClick={() => {
                  onResetPositionsOnly();
                  requestAnimationFrame(() => resetStyleBtnRef.current?.focus());
                }}
                title="Restore default element positions & sizes while keeping alignments"
                className="nb-btn-sm bg-[#FFF6B3] hover:bg-[#FFE600] py-1.5 text-[10px] font-bold uppercase cursor-pointer flex items-center justify-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>RESET POS</span>
              </button>
            )}
            <button
              type="button"
              data-testid="inspector-reset-all-layout-btn"
              onClick={() => {
                onResetLayout();
                requestAnimationFrame(() => resetStyleBtnRef.current?.focus());
              }}
              title="Reset element positions, sizes & text alignments"
              className={`nb-btn-sm bg-white hover:bg-[#FFE600] py-1.5 text-[10px] font-bold uppercase cursor-pointer flex items-center justify-center gap-1 ${
                hasPosOrSizeOverride ? '' : 'w-full'
              }`}
            >
              <RotateCcw className="w-3 h-3" />
              <span>RESET LAYOUT</span>
            </button>
          </div>
        )}

        <button
          ref={resetStyleBtnRef}
          type="button"
          onClick={onResetStyle}
          className="nb-btn-sm w-full bg-white hover:bg-[#FFE600] py-1.5 text-[11px] font-bold uppercase cursor-pointer flex items-center justify-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>RESET PRESET STYLE</span>
        </button>
      </InspectorSection>
    </>
  );
});
