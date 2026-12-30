import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { isValidHexColor } from '../../core/presets';
import type { TextAlign } from '../../core/types';

export function handleRangeKeyUpCommit(
  e: ReactKeyboardEvent<HTMLInputElement>,
  onCommit?: () => void
): void {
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
    onCommit?.();
  }
}

export function HiddenLayerBanner({
  message,
  actionLabel,
  onAction,
  variant = 'box',
}: {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  variant?: 'box' | 'inline';
}) {
  return (
    <div
      className={
        variant === 'inline'
          ? 'flex items-center justify-between gap-2 pt-1 border-t border-black'
          : 'flex items-center justify-between gap-2 border-2 border-black bg-[#FFF6B3] px-2 py-1'
      }
    >
      <span className="text-[10px] font-bold uppercase text-[#B8005C]">{message}</span>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className={
            variant === 'inline'
              ? 'min-h-[24px] bg-black text-[#FFE600] px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer'
              : 'min-h-[24px] bg-black text-[#FFE600] hover:bg-[#FF2E93] hover:text-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer shrink-0'
          }
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

const ALIGN_BUTTONS: { id: TextAlign; Icon: typeof AlignLeft }[] = [
  { id: 'left', Icon: AlignLeft },
  { id: 'center', Icon: AlignCenter },
  { id: 'right', Icon: AlignRight },
];

export function MiniAlignStrip({
  label,
  value,
  onChange,
}: {
  label: string;
  value: TextAlign;
  onChange: (align: TextAlign) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex border border-black bg-white">
      {ALIGN_BUTTONS.map(({ id, Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          aria-label={`${label}: ${id}`}
          aria-pressed={value === id}
          title={`${label}: ${id.toUpperCase()}`}
          className={`min-w-[24px] min-h-[24px] flex items-center justify-center px-1 py-0.5 border-r last:border-r-0 border-black cursor-pointer ${
            value === id ? 'bg-black text-[#FFE600]' : 'bg-white text-black hover:bg-[#FFF6B3]'
          }`}
        >
          <Icon className="w-3 h-3" />
        </button>
      ))}
    </div>
  );
}

interface InspectorSectionProps {
  title: string;
  icon?: ReactNode;
  badge?: string;
  defaultOpen?: boolean;
  /** When transitioning from false -> true, automatically expands an uncontrolled section. */
  autoOpenWhen?: boolean;
  /** Incrementing trigger expands an uncontrolled section even if the condition was already active. */
  expandTrigger?: number;
  open?: boolean;
  onToggle?: () => void;
  action?: ReactNode;
  testId?: string;
  children: ReactNode;
}

export function InspectorSection({
  title,
  icon,
  badge,
  defaultOpen = true,
  autoOpenWhen = false,
  expandTrigger = 0,
  open: controlledOpen,
  onToggle,
  action,
  testId,
  children,
}: InspectorSectionProps) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen || autoOpenWhen);
  const contentId = useId();
  const prevAutoOpenRef = useRef(autoOpenWhen);
  const prevExpandTriggerRef = useRef(expandTrigger);

  useEffect(() => {
    if (autoOpenWhen && !prevAutoOpenRef.current && controlledOpen === undefined) {
      setInternalOpen(true);
    }
    prevAutoOpenRef.current = autoOpenWhen;
  }, [autoOpenWhen, controlledOpen]);

  useEffect(() => {
    if (
      expandTrigger > 0 &&
      expandTrigger !== prevExpandTriggerRef.current &&
      controlledOpen === undefined
    ) {
      setInternalOpen(true);
    }
    prevExpandTriggerRef.current = expandTrigger;
  }, [expandTrigger, controlledOpen]);

  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const handleToggle = () => {
    if (controlledOpen === undefined) {
      setInternalOpen((v) => !v);
    }
    onToggle?.();
  };

  return (
    <section data-testid={testId} className="border-2 border-black bg-white">
      <div
        className={`flex items-center justify-between gap-1 bg-[#FFF6B3] px-2 py-1 ${
          isOpen ? 'border-b border-black' : ''
        }`}
      >
        <button
          type="button"
          onClick={handleToggle}
          aria-expanded={isOpen}
          aria-controls={contentId}
          className="flex-1 min-h-[24px] flex items-center gap-1 min-w-0 text-left text-[10px] font-bold uppercase cursor-pointer"
        >
          {isOpen ? (
            <ChevronDown className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 shrink-0" />
          )}
          {icon}
          <span className="truncate">{title}</span>
          {badge && (
            <span className="bg-black text-[#FFE600] px-1 py-0 text-[10px] font-bold shrink-0">
              {badge}
            </span>
          )}
        </button>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div id={contentId} hidden={!isOpen} className={isOpen ? 'p-2 space-y-2' : undefined}>
        {isOpen ? children : null}
      </div>
    </section>
  );
}

interface ColorFieldProps {
  id: string;
  label: string;
  value: string;
  coalesceKey?: string;
  onChange: (hex: string, coalesceKey?: string | null) => void;
  onCommit?: () => void;
  onCancel?: (coalesceKey: string, initialHex: string) => void;
  opacity?: number;
  opacityCoalesceKey?: string;
  opacityLabel?: string;
  onOpacityChange?: (opacity: number, coalesceKey?: string | null) => void;
}

export function ColorField({
  id,
  label,
  value,
  coalesceKey,
  onChange,
  onCommit,
  onCancel,
  opacity,
  opacityCoalesceKey,
  opacityLabel = 'ALPHA',
  onOpacityChange,
}: ColorFieldProps) {
  const safeColor = isValidHexColor(value) ? value.toUpperCase() : '#000000';
  const [draft, setDraft] = useState(safeColor);
  const initialColorRef = useRef(safeColor);
  const colorInputRef = useRef<HTMLInputElement | null>(null);
  const isFocusedRef = useRef(false);
  const skipBlurRef = useRef(false);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  useEffect(() => {
    if (!isFocusedRef.current) {
      setDraft(safeColor);
    }
  }, [safeColor]);

  useEffect(() => {
    const el = colorInputRef.current;
    if (!el) return;
    const handleNativeCommit = () => {
      isFocusedRef.current = false;
      onCommitRef.current?.();
    };
    const handleNativeCancel = () => {
      isFocusedRef.current = false;
    };
    el.addEventListener('change', handleNativeCommit);
    el.addEventListener('cancel', handleNativeCancel);
    return () => {
      el.removeEventListener('change', handleNativeCommit);
      el.removeEventListener('cancel', handleNativeCancel);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (isFocusedRef.current) {
        onCommitRef.current?.();
      }
    };
  }, []);

  const handleTextChange = (raw: string) => {
    const trimmed = raw.trim().replace(/^#+/, '#');
    const formatted = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
    if (!/^#[0-9A-Fa-f]{0,6}$/.test(formatted)) return;
    const upper = formatted.toUpperCase();
    setDraft(upper);
    if (isValidHexColor(upper)) {
      onChange(upper, coalesceKey);
    }
  };

  const commitDraftColor = () => {
    if (/^#[0-9A-Fa-f]{3}$/.test(draft)) {
      const expanded =
        `#${draft[1]}${draft[1]}${draft[2]}${draft[2]}${draft[3]}${draft[3]}`.toUpperCase();
      setDraft(expanded);
      onChange(expanded, coalesceKey);
      onCommit?.();
      return;
    }
    if (!isValidHexColor(draft)) {
      setDraft(safeColor);
    }
    onCommit?.();
  };

  const handleBlur = () => {
    if (skipBlurRef.current) {
      skipBlurRef.current = false;
      return;
    }
    commitDraftColor();
  };

  return (
    <div>
      <label htmlFor={id} className="block text-[10px] font-bold uppercase mb-0.5">
        {label}
      </label>
      <div className="flex items-stretch border-2 border-black bg-white">
        <input
          ref={colorInputRef}
          id={id}
          type="color"
          value={safeColor}
          onFocus={() => {
            isFocusedRef.current = true;
            initialColorRef.current = safeColor;
          }}
          onClick={() => {
            isFocusedRef.current = true;
            initialColorRef.current = safeColor;
          }}
          onChange={(e) => {
            isFocusedRef.current = true;
            const next = e.target.value.toUpperCase();
            setDraft(next);
            onChange(next, coalesceKey);
          }}
          onBlur={() => {
            isFocusedRef.current = false;
            onCommit?.();
          }}
          className="w-8 h-7 p-0 border-0 border-r-2 border-black cursor-pointer bg-white shrink-0"
        />
        <input
          aria-label={`${label} Hex`}
          type="text"
          maxLength={16}
          value={draft}
          onChange={(e) => handleTextChange(e.target.value)}
          onFocus={() => {
            isFocusedRef.current = true;
            initialColorRef.current = safeColor;
            skipBlurRef.current = false;
          }}
          onBlur={() => {
            isFocusedRef.current = false;
            handleBlur();
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              skipBlurRef.current = true;
              commitDraftColor();
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              skipBlurRef.current = true;
              const initial = initialColorRef.current;
              setDraft(initial);
              if (coalesceKey && onCancel) {
                onCancel(coalesceKey, initial);
              } else {
                if (initial !== safeColor) {
                  onChange(initial);
                }
                onCommit?.();
              }
              e.currentTarget.blur();
            }
          }}
          className="w-full min-h-[28px] px-1.5 py-1 text-[11px] font-bold uppercase tabular-nums"
        />
      </div>
      {onOpacityChange && (
        <div className="mt-1">
          <div className="flex justify-between text-[10px] font-bold uppercase mb-0.5 tabular-nums">
            <label htmlFor={`${id}-opacity`}>{opacityLabel}</label>
            <span>{Math.round(opacity ?? 100)}%</span>
          </div>
          <input
            id={`${id}-opacity`}
            type="range"
            aria-label={`${label} opacity`}
            min={0}
            max={100}
            step={1}
            value={Math.round(opacity ?? 100)}
            onChange={(e) =>
              onOpacityChange(Number(e.target.value), opacityCoalesceKey ?? coalesceKey)
            }
            onPointerUp={() => onCommit?.()}
            onBlur={() => onCommit?.()}
            onKeyUp={(e) => handleRangeKeyUpCommit(e, onCommit)}
            className="nb-range"
          />
        </div>
      )}
    </div>
  );
}
