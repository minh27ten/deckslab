import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MutableRefObject,
} from 'react';
import { AlertTriangle, Edit3, Plus } from 'lucide-react';
import { INLINE_ICON_KEYS, INLINE_ICON_META, sanitizeCustomIconKey } from '../../core/iconLibrary';
import { wrapSelectionWithColorMarkup, wrapSelectionWithMarkup } from '../../core/markupParser';
import {
  BUILT_IN_RARITY_LIST,
  createCustomRarityDef,
  isReservedRarityName,
  MAX_CUSTOM_ICONS,
  MAX_CUSTOM_RARITIES,
  resolveRarityVisual,
} from '../../core/presets';
import { areCardStatesEqual } from '../../core/workbenchReducer';
import type {
  CardContentConfig,
  CardLayoutOverrides,
  CardState,
  CardStyleConfig,
  CustomRarityDef,
  Rarity,
} from '../../core/types';
import { useConfirmTimer } from '../../hooks/useConfirmTimer';
import { InlineIconGlyph } from '../InlineIconGlyph';
import { HiddenLayerBanner, MiniAlignStrip } from './InspectorSection';

export interface DescriptionHistoryState {
  undo: Array<{ text: string; start: number; end: number }>;
  redo: Array<{ text: string; start: number; end: number }>;
  lastCard: CardState | null;
  lastDesc: string | null;
}

interface ContentTabProps {
  card: CardState;
  costLayerHidden: boolean;
  rarityHidden: boolean;
  statsLayerHidden: boolean;
  statsContentHidden: boolean;
  bodyLayerHidden?: boolean;
  onShowBodyLayer?: () => void;
  textOverflowed: boolean;
  truncatedFields: string[];
  failedIconKeys?: ReadonlySet<string>;
  onRetryFailedAssets?: () => void;
  onUpdateContent: (
    patch: Partial<CardContentConfig>,
    options?: { forceSnapshot?: boolean; coalesceKey?: string | null }
  ) => void;
  onUpdateStyle: (patch: Partial<CardStyleConfig>) => void;
  onUpdateLayout: (
    updater: (prev: CardLayoutOverrides) => CardLayoutOverrides,
    coalesceKey?: string | null,
    label?: string
  ) => void;
  onAddCustomRarity: (def: CustomRarityDef) => void;
  onUpdateCustomRarity: (def: CustomRarityDef) => void;
  onDeleteCustomRarity: (id: string) => void;
  onAddCustomIcon: (
    key: string,
    file: File
  ) => Promise<{ ok: boolean; key?: string; renamedFrom?: string; error?: string }>;
  onDeleteCustomIcon: (key: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  descHistoryRef?: MutableRefObject<DescriptionHistoryState>;
}

export const ContentTab = memo(function ContentTab({
  card,
  costLayerHidden,
  rarityHidden,
  statsLayerHidden,
  statsContentHidden,
  bodyLayerHidden = false,
  onShowBodyLayer,
  textOverflowed,
  truncatedFields,
  failedIconKeys,
  onRetryFailedAssets,
  onUpdateContent,
  onUpdateStyle,
  onUpdateLayout,
  onAddCustomRarity,
  onUpdateCustomRarity,
  onDeleteCustomRarity,
  onAddCustomIcon,
  onDeleteCustomIcon,
  onUndo,
  onRedo,
  descHistoryRef,
}: ContentTabProps) {
  const [customRarityOpen, setCustomRarityOpen] = useState(false);
  const [editingRarityId, setEditingRarityId] = useState<string | null>(null);
  const [newRarityName, setNewRarityName] = useState('');
  const [newRarityColor, setNewRarityColor] = useState('#FF2E93');
  const {
    value: confirmDeleteRarityId,
    arm: armConfirmDeleteRarity,
    clear: clearConfirmDeleteRarity,
  } = useConfirmTimer<string | null>(null, 3000);
  const [customIconOpen, setCustomIconOpen] = useState(false);
  const [newIconKey, setNewIconKey] = useState('');
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [iconUploadError, setIconUploadError] = useState<string | null>(null);
  const [descLimitWarning, setDescLimitWarning] = useState<string | null>(null);
  const {
    value: confirmDeleteIconKey,
    arm: armConfirmDeleteIcon,
    clear: clearConfirmDeleteIcon,
  } = useConfirmTimer<string | null>(null, 3000);
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const [customInlineHex, setCustomInlineHex] = useState('#FF2E93');

  const DESC_HISTORY_MAX = 40;
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const iconInputRef = useRef<HTMLInputElement | null>(null);
  const customRarityToggleBtnRef = useRef<HTMLButtonElement | null>(null);
  const customIconToggleBtnRef = useRef<HTMLButtonElement | null>(null);
  const raritySelectBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const customIconInsertBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const localDescHistoryRef = useRef<DescriptionHistoryState>({
    undo: [],
    redo: [],
    lastCard: null,
    lastDesc: null,
  });
  const sharedDescHistoryRef = descHistoryRef ?? localDescHistoryRef;
  if (sharedDescHistoryRef.current.lastCard === null) {
    sharedDescHistoryRef.current.lastCard = card;
    sharedDescHistoryRef.current.lastDesc = card.content.description;
  }
  const descUndoStackRef = useMemo(
    () => ({
      get current() {
        return sharedDescHistoryRef.current.undo;
      },
      set current(val: Array<{ text: string; start: number; end: number }>) {
        sharedDescHistoryRef.current.undo = val;
      },
    }),
    [sharedDescHistoryRef]
  );
  const descRedoStackRef = useMemo(
    () => ({
      get current() {
        return sharedDescHistoryRef.current.redo;
      },
      set current(val: Array<{ text: string; start: number; end: number }>) {
        sharedDescHistoryRef.current.redo = val;
      },
    }),
    [sharedDescHistoryRef]
  );
  const lastManualDescEditAtRef = useRef(0);
  const descBatchSeqRef = useRef(0);
  const caretRafRef = useRef<number | null>(null);
  const lastDescCaretRef = useRef<{ start: number; end: number } | null>(null);
  const pendingLocalInsertRef = useRef(false);

  const pushDescUndo = (text: string, start: number, end: number) => {
    descUndoStackRef.current.push({ text, start, end });
    if (descUndoStackRef.current.length > DESC_HISTORY_MAX) {
      descUndoStackRef.current.shift();
    }
    descRedoStackRef.current = [];
  };

  useEffect(() => {
    const prev = sharedDescHistoryRef.current.lastCard ?? card;
    const prevDesc = sharedDescHistoryRef.current.lastDesc ?? card.content.description;
    const nextDesc = card.content.description;
    sharedDescHistoryRef.current.lastCard = card;
    sharedDescHistoryRef.current.lastDesc = nextDesc;

    const hasAnyLocalDescState =
      sharedDescHistoryRef.current.undo.length > 0 ||
      sharedDescHistoryRef.current.redo.length > 0 ||
      pendingLocalInsertRef.current ||
      lastManualDescEditAtRef.current !== 0 ||
      lastDescCaretRef.current !== null ||
      descLimitWarning !== null;
    const nonDescriptionCardChanged = hasAnyLocalDescState
      ? !areCardStatesEqual(prev, card, { ignoreDescription: true })
      : false;

    if (nonDescriptionCardChanged) {
      pendingLocalInsertRef.current = false;
      lastManualDescEditAtRef.current = 0;
      lastDescCaretRef.current = null;
      sharedDescHistoryRef.current.undo = [];
      sharedDescHistoryRef.current.redo = [];
      setDescLimitWarning(null);
      return;
    }

    if (nextDesc !== prevDesc) {
      if (pendingLocalInsertRef.current) {
        pendingLocalInsertRef.current = false;
      } else {
        lastDescCaretRef.current = null;
        lastManualDescEditAtRef.current = 0;
        sharedDescHistoryRef.current.undo = [];
        sharedDescHistoryRef.current.redo = [];
      }
      setDescLimitWarning(null);
    } else if (pendingLocalInsertRef.current) {
      pendingLocalInsertRef.current = false;
    }
  }, [card, sharedDescHistoryRef]);

  useEffect(() => {
    if (editingRarityId && !card.customRarities.some((r) => r.id === editingRarityId)) {
      setEditingRarityId(null);
      setNewRarityName('');
      setCustomRarityOpen(false);
    }
  }, [editingRarityId, card.customRarities]);

  useEffect(() => {
    return () => {
      pendingLocalInsertRef.current = false;
      if (caretRafRef.current !== null) {
        cancelAnimationFrame(caretRafRef.current);
      }
    };
  }, []);

  const usedCustomIconKeys = useMemo(() => {
    const keys = new Set<string>();
    const desc = card.content.description;
    const re = /\{([A-Za-z0-9_]+)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(desc)) !== null) {
      let bs = 0;
      let i = m.index - 1;
      while (i >= 0 && desc[i] === '\\') {
        bs++;
        i--;
      }
      if (bs % 2 === 1) continue;
      keys.add(m[1].toUpperCase());
    }
    return keys;
  }, [card.content.description]);

  const resolvedRarity = resolveRarityVisual(card.content.rarity, card.customRarities);

  const armDeleteCustomRarity = (id: string) => {
    if (confirmDeleteRarityId === id) {
      const list = card.customRarities;
      const idx = list.findIndex((r) => r.id === id);
      const fallbackRarity = idx !== -1 ? list[idx + 1] ?? list[idx - 1] ?? null : null;
      clearConfirmDeleteRarity();
      if (editingRarityId === id) {
        setEditingRarityId(null);
        setNewRarityName('');
        setCustomRarityOpen(false);
      }
      onDeleteCustomRarity(id);
      requestAnimationFrame(() => {
        if (fallbackRarity) {
          raritySelectBtnRefs.current[fallbackRarity.id]?.focus();
        } else {
          customRarityToggleBtnRef.current?.focus();
        }
      });
      return;
    }
    armConfirmDeleteRarity(id);
  };

  const armDeleteCustomIcon = (key: string) => {
    if (confirmDeleteIconKey === key) {
      const icons = card.customIcons ?? [];
      const idx = icons.findIndex((ic) => ic.key === key);
      const fallbackIcon = idx !== -1 ? icons[idx + 1] ?? icons[idx - 1] ?? null : null;
      clearConfirmDeleteIcon();
      onDeleteCustomIcon(key);
      requestAnimationFrame(() => {
        if (fallbackIcon) {
          customIconInsertBtnRefs.current[fallbackIcon.key]?.focus();
        } else {
          customIconToggleBtnRef.current?.focus();
        }
      });
      return;
    }
    armConfirmDeleteIcon(key);
  };

  const syncDescCaretFromEl = (el: HTMLTextAreaElement) => {
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    lastDescCaretRef.current = { start, end };
  };

  const resolveInsertRange = (el: HTMLTextAreaElement | null, current: string) => {
    if (caretRafRef.current !== null && lastDescCaretRef.current) {
      const start = Math.max(0, Math.min(current.length, lastDescCaretRef.current.start));
      const end = Math.max(start, Math.min(current.length, lastDescCaretRef.current.end));
      return { start, end, needsLeadingSpace: false };
    }
    if (el && document.activeElement === el) {
      return {
        start: el.selectionStart ?? current.length,
        end: el.selectionEnd ?? current.length,
        needsLeadingSpace: false,
      };
    }
    if (lastDescCaretRef.current) {
      const start = Math.max(0, Math.min(current.length, lastDescCaretRef.current.start));
      const end = Math.max(start, Math.min(current.length, lastDescCaretRef.current.end));
      return { start, end, needsLeadingSpace: false };
    }
    return {
      start: current.length,
      end: current.length,
      needsLeadingSpace: current.length > 0 && !/[\s\n]$/.test(current),
    };
  };

  const scheduleCaretRestore = (
    el: HTMLTextAreaElement | null,
    selStart: number,
    selEnd: number
  ) => {
    if (!el) return;
    const prevScrollTop = el.scrollTop;
    if (caretRafRef.current !== null) {
      cancelAnimationFrame(caretRafRef.current);
    }
    caretRafRef.current = requestAnimationFrame(() => {
      caretRafRef.current = null;
      el.focus({ preventScroll: true });
      el.setSelectionRange(selStart, selEnd);
      el.scrollTop = prevScrollTop;
    });
  };

  const insertInlineToken = (key: string) => {
    const token = `{${key}}`;
    const el = textareaRef.current;
    const current = card.content.description;
    const { start, end, needsLeadingSpace } = resolveInsertRange(el, current);
    const prefix = needsLeadingSpace ? ' ' : '';
    const before = current.slice(0, start);
    const after = current.slice(end);
    const inserted = `${prefix}${token}`;
    const next = `${before}${inserted}${after}`;
    if (next.length > 4000) {
      setDescLimitWarning('Description reached 4,000-character limit.');
      return;
    }

    setDescLimitWarning(null);
    pushDescUndo(current, start, end);
    lastManualDescEditAtRef.current = 0;
    pendingLocalInsertRef.current = true;
    const caret = start + inserted.length;
    lastDescCaretRef.current = { start: caret, end: caret };
    onUpdateContent({ description: next }, { forceSnapshot: true });
    scheduleCaretRestore(el, caret, caret);
  };

  const applyInlineFormat = (marker: '**' | '*') => {
    const el = textareaRef.current;
    const current = card.content.description;
    const { start, end, needsLeadingSpace } = resolveInsertRange(el, current);
    const sourceText = needsLeadingSpace
      ? `${current.slice(0, start)} ${current.slice(start)}`
      : current;
    const adjStart = needsLeadingSpace ? start + 1 : start;
    const adjEnd = needsLeadingSpace ? end + 1 : end;
    const res = wrapSelectionWithMarkup(sourceText, adjStart, adjEnd, marker, 4000);
    if (res.truncated) {
      setDescLimitWarning('Description reached 4,000-character limit.');
      return;
    }
    if (res.text === current) return;

    setDescLimitWarning(null);
    pushDescUndo(current, start, end);
    lastManualDescEditAtRef.current = 0;
    pendingLocalInsertRef.current = true;
    lastDescCaretRef.current = { start: res.selectionStart, end: res.selectionEnd };
    onUpdateContent({ description: res.text }, { forceSnapshot: true });
    scheduleCaretRestore(el, res.selectionStart, res.selectionEnd);
  };

  const applyInlineColor = (colorToken: string) => {
    const el = textareaRef.current;
    const current = card.content.description;
    const { start, end, needsLeadingSpace } = resolveInsertRange(el, current);
    const sourceText = needsLeadingSpace
      ? `${current.slice(0, start)} ${current.slice(start)}`
      : current;
    const adjStart = needsLeadingSpace ? start + 1 : start;
    const adjEnd = needsLeadingSpace ? end + 1 : end;
    const res = wrapSelectionWithColorMarkup(sourceText, adjStart, adjEnd, colorToken, 4000);
    if (res.truncated) {
      setDescLimitWarning('Description reached 4,000-character limit.');
      return;
    }
    if (res.text === current) return;

    setDescLimitWarning(null);
    pushDescUndo(current, start, end);
    lastManualDescEditAtRef.current = 0;
    pendingLocalInsertRef.current = true;
    lastDescCaretRef.current = { start: res.selectionStart, end: res.selectionEnd };
    onUpdateContent({ description: res.text }, { forceSnapshot: true });
    scheduleCaretRestore(el, res.selectionStart, res.selectionEnd);
  };

  const handleDescriptionKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    const el = e.currentTarget;
    if (key === 'z' && !e.shiftKey) {
      const prevEntry = descUndoStackRef.current.pop();
      if (!prevEntry) return;
      e.preventDefault();
      const curText = card.content.description;
      const curStart = el.selectionStart ?? curText.length;
      const curEnd = el.selectionEnd ?? curText.length;
      descRedoStackRef.current.push({ text: curText, start: curStart, end: curEnd });
      if (descRedoStackRef.current.length > DESC_HISTORY_MAX) {
        descRedoStackRef.current.shift();
      }
      lastManualDescEditAtRef.current = 0;
      pendingLocalInsertRef.current = true;
      lastDescCaretRef.current = { start: prevEntry.start, end: prevEntry.end };
      setDescLimitWarning(null);
      onUndo();
      scheduleCaretRestore(el, prevEntry.start, prevEntry.end);
    } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
      const nextEntry = descRedoStackRef.current.pop();
      if (!nextEntry) return;
      e.preventDefault();
      const curText = card.content.description;
      const curStart = el.selectionStart ?? curText.length;
      const curEnd = el.selectionEnd ?? curText.length;
      descUndoStackRef.current.push({ text: curText, start: curStart, end: curEnd });
      if (descUndoStackRef.current.length > DESC_HISTORY_MAX) {
        descUndoStackRef.current.shift();
      }
      lastManualDescEditAtRef.current = 0;
      pendingLocalInsertRef.current = true;
      lastDescCaretRef.current = { start: nextEntry.start, end: nextEntry.end };
      setDescLimitWarning(null);
      onRedo();
      scheduleCaretRestore(el, nextEntry.start, nextEntry.end);
    }
  };

  const trimmedRarityName = newRarityName.trim();
  const isReservedNewRarity = isReservedRarityName(trimmedRarityName);
  const isDuplicateCustomRarity =
    Boolean(trimmedRarityName) &&
    card.customRarities.some(
      (r) =>
        r.label.trim().toLowerCase() === trimmedRarityName.toLowerCase() &&
        r.id !== editingRarityId
    );
  const atCustomRarityLimit = card.customRarities.length >= MAX_CUSTOM_RARITIES;
  const canSaveCustomRarity =
    Boolean(trimmedRarityName) &&
    !isReservedNewRarity &&
    !isDuplicateCustomRarity &&
    (!atCustomRarityLimit || Boolean(editingRarityId));
  const atCustomIconLimit = (card.customIcons?.length ?? 0) >= MAX_CUSTOM_ICONS;

  const trimmedIconKey = newIconKey.trim().toUpperCase();
  const existingCustomIconKeys = useMemo(
    () => new Set((card.customIcons ?? []).map((ic) => ic.key.toUpperCase())),
    [card.customIcons]
  );
  const resolvedIconKeyPreview = trimmedIconKey
    ? sanitizeCustomIconKey(trimmedIconKey, existingCustomIconKeys)
    : null;
  const iconKeyCollision = Boolean(
    resolvedIconKeyPreview && resolvedIconKeyPreview !== trimmedIconKey
  );

  const handleSubmitCustomRarity = () => {
    if (!canSaveCustomRarity) return;
    if (editingRarityId) {
      const existing = card.customRarities.find((r) => r.id === editingRarityId);
      if (
        existing &&
        existing.label === trimmedRarityName &&
        existing.badge.toUpperCase() === newRarityColor.toUpperCase()
      ) {
        setEditingRarityId(null);
        setNewRarityName('');
        setCustomRarityOpen(false);
        return;
      }
      const updated = createCustomRarityDef(trimmedRarityName, newRarityColor, []);
      onUpdateCustomRarity({ ...updated, id: editingRarityId });
      setEditingRarityId(null);
      setNewRarityName('');
      setCustomRarityOpen(false);
      requestAnimationFrame(() => customRarityToggleBtnRef.current?.focus());
      return;
    }
    const def = createCustomRarityDef(
      trimmedRarityName,
      newRarityColor,
      card.customRarities.map((r) => r.id)
    );
    onAddCustomRarity(def);
    setNewRarityName('');
    setCustomRarityOpen(false);
    requestAnimationFrame(() => customRarityToggleBtnRef.current?.focus());
  };

  return (
    <>
      {/* Card Title + Align */}
      <div>
        <div className="flex items-center justify-between gap-1 mb-0.5">
          <label htmlFor="field-title" className="block text-[10px] font-bold uppercase">
            CARD TITLE
          </label>
          <MiniAlignStrip
            label="Title Align"
            value={card.layout.titleAlign}
            onChange={(align) =>
              onUpdateLayout((prev) => ({ ...prev, titleAlign: align }), null, 'Title Align')
            }
          />
        </div>
        <input
          id="field-title"
          type="text"
          maxLength={120}
          value={card.content.title}
          onChange={(e) => onUpdateContent({ title: e.target.value })}
          className="w-full bg-white border-2 border-black px-2 py-1 text-xs font-bold focus:bg-[#FFF6B3]"
        />
      </div>

      {/* Type / Subtitle + Align */}
      <div>
        <div className="flex items-center justify-between gap-1 mb-0.5">
          <label htmlFor="field-subtitle" className="block text-[10px] font-bold uppercase">
            TYPE / SUBTITLE
          </label>
          <MiniAlignStrip
            label="Subtitle Align"
            value={card.layout.subtitleAlign}
            onChange={(align) =>
              onUpdateLayout((prev) => ({ ...prev, subtitleAlign: align }), null, 'Subtitle Align')
            }
          />
        </div>
        <input
          id="field-subtitle"
          type="text"
          maxLength={120}
          value={card.content.subtitle}
          onChange={(e) => onUpdateContent({ subtitle: e.target.value })}
          className="w-full bg-white border-2 border-black px-2 py-1 text-xs font-bold focus:bg-[#FFF6B3]"
        />
      </div>

      {/* Cost & Rarity Row */}
      <div className="grid grid-cols-3 gap-2">
        <div>
          <div className="flex items-center justify-between gap-1 mb-0.5">
            <label htmlFor="field-cost" className="block text-[10px] font-bold uppercase">
              COST
            </label>
            {costLayerHidden && (
              <span
                title="Cost badge is disabled in Style toggles or [02] Layers"
                className="bg-black text-[#FFE600] px-1 text-[10px] font-bold uppercase cursor-help"
              >
                OFF
              </span>
            )}
          </div>
          <input
            id="field-cost"
            type="text"
            maxLength={4}
            value={card.content.cost}
            onChange={(e) => onUpdateContent({ cost: e.target.value })}
            className="w-full bg-white border-2 border-black px-2 py-1 text-xs font-bold text-center tabular-nums focus:bg-[#FFF6B3]"
          />
        </div>

        <div className="col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-1 mb-0.5">
            <label htmlFor="field-rarity" className="block text-[10px] font-bold uppercase">
              RARITY
            </label>
            <div className="flex items-center gap-1">
              {rarityHidden && (
                <span
                  title="Rarity badge is hidden in Style toggles or host layer in [02] Layers"
                  className="bg-black text-[#FFE600] px-1 text-[10px] font-bold uppercase cursor-help"
                >
                  OFF
                </span>
              )}
              <button
                ref={customRarityToggleBtnRef}
                type="button"
                disabled={!customRarityOpen && !editingRarityId && atCustomRarityLimit}
                onClick={() => {
                  if (customRarityOpen) {
                    setCustomRarityOpen(false);
                    setEditingRarityId(null);
                    setNewRarityName('');
                  } else {
                    setEditingRarityId(null);
                    setNewRarityName('');
                    setCustomRarityOpen(true);
                  }
                }}
                aria-expanded={customRarityOpen}
                aria-controls={customRarityOpen ? 'custom-rarity-form' : undefined}
                title={
                  customRarityOpen
                    ? editingRarityId
                      ? 'Close custom rarity editor'
                      : 'Close custom rarity builder'
                    : !editingRarityId && atCustomRarityLimit
                      ? `Custom rarity limit (${MAX_CUSTOM_RARITIES}/${MAX_CUSTOM_RARITIES}) reached`
                      : 'Create a custom rarity badge & color'
                }
                className="min-h-[24px] bg-[#FFF6B3] hover:bg-[#FFE600] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-0.5 disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:cursor-not-allowed"
              >
                <Plus className="w-2.5 h-2.5" />
                <span>
                  {customRarityOpen
                    ? editingRarityId
                      ? 'EDITING (CLOSE)'
                      : 'CLOSE'
                    : !editingRarityId && atCustomRarityLimit
                      ? `MAX (${MAX_CUSTOM_RARITIES}/${MAX_CUSTOM_RARITIES})`
                      : 'CUSTOM'}
                </span>
              </button>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className="w-6 h-7 border-2 border-black shrink-0 flex items-center justify-center text-[10px] font-bold"
              style={{
                backgroundColor: resolvedRarity ? resolvedRarity.badge : '#FFFFFF',
                color: resolvedRarity ? resolvedRarity.text : '#000000',
              }}
              aria-hidden="true"
            >
              {resolvedRarity ? '' : 'Ø'}
            </span>
            <select
              id="field-rarity"
              value={card.content.rarity}
              onChange={(e) => onUpdateContent({ rarity: e.target.value as Rarity })}
              className="w-full bg-white border-2 border-black px-2 py-1 text-xs font-bold cursor-pointer focus:bg-[#FFF6B3]"
            >
              {BUILT_IN_RARITY_LIST.map((r) => (
                <option key={r} value={r}>
                  {r === 'None' ? 'None (No Rarity)' : r}
                </option>
              ))}
              {card.customRarities.map((cr) => (
                <option key={cr.id} value={cr.id}>
                  {cr.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Inline Custom Rarity Builder */}
      <div
        id="custom-rarity-builder"
        hidden={!customRarityOpen && card.customRarities.length === 0}
        className={
          customRarityOpen || card.customRarities.length > 0
            ? 'border-2 border-black bg-[#FFF6B3] p-2 space-y-1.5'
            : undefined
        }
      >
          {customRarityOpen && (
            <div id="custom-rarity-form" className="flex items-center gap-1">
              <input
                type="color"
                aria-label="Custom Rarity Color"
                value={newRarityColor}
                onChange={(e) => setNewRarityColor(e.target.value.toUpperCase())}
                className="w-7 h-7 p-0 border-2 border-black bg-white cursor-pointer shrink-0"
              />
              <input
                type="text"
                maxLength={24}
                value={newRarityName}
                onChange={(e) => setNewRarityName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSubmitCustomRarity();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setEditingRarityId(null);
                    setNewRarityName('');
                    setCustomRarityOpen(false);
                    requestAnimationFrame(() => customRarityToggleBtnRef.current?.focus());
                  }
                }}
                placeholder="Mythic, Relic, Boss..."
                aria-label="Custom Rarity Name"
                className="flex-1 min-w-0 bg-white border-2 border-black px-1.5 py-1 text-[11px] font-bold"
              />
              <button
                type="button"
                disabled={!canSaveCustomRarity}
                onClick={handleSubmitCustomRarity}
                className="min-h-[24px] bg-[#FF2E93] hover:bg-black hover:text-[#FFE600] text-black disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:cursor-not-allowed border-2 border-black px-2 py-1 text-[10px] font-bold uppercase cursor-pointer shrink-0"
              >
                {editingRarityId ? 'SAVE' : 'ADD'}
              </button>
              {editingRarityId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingRarityId(null);
                    setNewRarityName('');
                    setCustomRarityOpen(false);
                    requestAnimationFrame(() => customRarityToggleBtnRef.current?.focus());
                  }}
                  className="min-h-[24px] bg-white hover:bg-[#FFE600] text-black border-2 border-black px-1.5 py-1 text-[10px] font-bold uppercase cursor-pointer shrink-0"
                >
                  CANCEL
                </button>
              )}
            </div>
          )}
          {customRarityOpen && isReservedNewRarity && (
            <p className="text-[10px] font-bold uppercase text-[#B8005C]">
              Reserved built-in rarity name: choose a different custom name.
            </p>
          )}
          {customRarityOpen && isDuplicateCustomRarity && (
            <p className="text-[10px] font-bold uppercase text-[#B8005C]">
              Duplicate rarity name: choose a unique name.
            </p>
          )}
          {card.customRarities.length > 0 && (
            <div role="group" aria-label="Custom rarities" className="flex flex-wrap gap-1">
              {card.customRarities.map((cr) => {
                const confirmingDel = confirmDeleteRarityId === cr.id;
                const isSelectedRarity = card.content.rarity === cr.id;
                return (
                  <span
                    key={cr.id}
                    className={`inline-flex items-center gap-1 border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                      isSelectedRarity ? 'bg-[#FFE600] shadow-[2px_2px_0_0_#000]' : 'bg-white'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 border border-black inline-block shrink-0"
                      style={{ backgroundColor: cr.badge }}
                    />
                    <button
                      ref={(el) => {
                        raritySelectBtnRefs.current[cr.id] = el;
                      }}
                      type="button"
                      aria-pressed={isSelectedRarity}
                      onClick={() => {
                        onUpdateContent({ rarity: cr.id });
                      }}
                      className="min-h-[24px] cursor-pointer hover:underline px-0.5"
                    >
                      {cr.label}
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit custom rarity ${cr.label}`}
                      title={`Edit custom rarity ${cr.label}`}
                      onClick={() => {
                        setEditingRarityId(cr.id);
                        setNewRarityName(cr.label);
                        setNewRarityColor(cr.badge);
                        setCustomRarityOpen(true);
                      }}
                      className="text-black hover:bg-[#FFE600] min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer border-l border-black"
                    >
                      <Edit3 className="w-2.5 h-2.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={
                        confirmingDel
                          ? `Confirm remove custom rarity ${cr.label}`
                          : `Remove custom rarity ${cr.label}`
                      }
                      title={
                        confirmingDel
                          ? `Click again to remove ${cr.label}`
                          : `Remove custom rarity ${cr.label}`
                      }
                      onClick={() => armDeleteCustomRarity(cr.id)}
                      className={`min-w-[24px] min-h-[24px] inline-flex items-center justify-center cursor-pointer border-l border-black px-1 text-[10px] font-bold ${
                        confirmingDel
                          ? 'bg-[#FF2E93] text-black'
                          : 'text-black hover:bg-[#FF2E93]'
                      }`}
                    >
                      {confirmingDel ? 'DEL?' : '×'}
                    </button>
                  </span>
                );
              })}
            </div>
          )}
      </div>

      {/* 1-Click Format & Inline Icon Insert Bar + Description Textarea */}
      <div>
        {bodyLayerHidden && (
          <div className="mb-1.5">
            <HiddenLayerBanner
              message="Body text layer is hidden in [02] Layers."
              actionLabel={onShowBodyLayer ? 'SHOW BODY LAYER' : undefined}
              onAction={onShowBodyLayer}
            />
          </div>
        )}
        <div className="flex items-center justify-between gap-1 mb-1">
          <label htmlFor="field-description" className="text-[10px] font-bold uppercase">
            DESCRIPTION &amp; ICONS
          </label>
          <div className="flex items-center gap-1">
            <MiniAlignStrip
              label="Body Align"
              value={card.style.bodyAlign}
              onChange={(align) => onUpdateStyle({ bodyAlign: align })}
            />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyInlineFormat('**')}
              title="Wrap selection in **bold**"
              aria-label="B - Insert bold markup"
              className="min-w-[24px] min-h-[24px] bg-white hover:bg-[#FFE600] border-2 border-black px-1.5 py-0.5 text-[10px] font-bold cursor-pointer"
            >
              **B**
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyInlineFormat('*')}
              title="Wrap selection in *italic*"
              aria-label="I - Insert italic markup"
              className="min-w-[24px] min-h-[24px] bg-white hover:bg-[#FFE600] border-2 border-black px-1.5 py-0.5 text-[10px] italic font-bold cursor-pointer"
            >
              *I*
            </button>
            <button
              type="button"
              data-testid="inline-color-markup-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setColorPickerOpen((v) => !v)}
              aria-expanded={colorPickerOpen}
              aria-controls={colorPickerOpen ? 'inline-color-markup-bar' : undefined}
              title="Wrap selection in inline color markup ([#HEX]...[/])"
              aria-label="Insert inline color markup"
              className={`min-w-[24px] min-h-[24px] border-2 border-black px-1.5 py-0.5 text-[10px] font-bold cursor-pointer ${
                colorPickerOpen ? 'bg-[#FFE600] text-black' : 'bg-white hover:bg-[#FFE600] text-black'
              }`}
            >
              COLOR
            </button>
          </div>
        </div>

        {colorPickerOpen && (
          <div
            id="inline-color-markup-bar"
            data-testid="inline-color-markup-bar"
            className="mb-1.5 p-1.5 bg-[#FFF6B3] border-2 border-black flex flex-wrap items-center gap-1"
          >
            {[
              { label: 'PINK', value: '#FF2E93' },
              { label: 'RED', value: '#DC2626' },
              { label: 'BLUE', value: '#2563EB' },
              { label: 'GREEN', value: '#16A34A' },
              { label: 'GOLD', value: '#D97706' },
              { label: 'PURPLE', value: '#9333EA' },
              { label: 'ACCENT', value: card.style.accentColor },
            ].map((sw) => (
              <button
                key={sw.label}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyInlineColor(sw.label === 'ACCENT' ? 'accent' : sw.value)}
                title={`Wrap in ${sw.label === 'ACCENT' ? '[accent]...[/]' : `[${sw.value}]...[/]`}`}
                className="min-h-[24px] bg-white hover:bg-[#FFE600] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
              >
                <span
                  aria-hidden="true"
                  className="w-2.5 h-2.5 border border-black inline-block shrink-0"
                  style={{ backgroundColor: sw.value }}
                />
                <span>{sw.label}</span>
              </button>
            ))}
            <div className="flex items-center gap-1 ml-auto">
              <input
                type="color"
                aria-label="Pick custom inline markup color"
                value={customInlineHex}
                onChange={(e) => setCustomInlineHex(e.target.value.toUpperCase())}
                className="w-6 h-6 border border-black bg-white cursor-pointer"
              />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyInlineColor(customInlineHex)}
                className="min-h-[24px] bg-[#FFE600] hover:bg-[#FF2E93] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer"
              >
                APPLY
              </button>
            </div>
          </div>
        )}

        <textarea
          ref={textareaRef}
          id="field-description"
          rows={5}
          maxLength={4000}
          value={card.content.description}
          onFocus={(e) => syncDescCaretFromEl(e.currentTarget)}
          onClick={(e) => syncDescCaretFromEl(e.currentTarget)}
          onSelect={(e) => syncDescCaretFromEl(e.currentTarget)}
          onKeyUp={(e) => syncDescCaretFromEl(e.currentTarget)}
          onKeyDown={handleDescriptionKeyDown}
          onChange={(e) => {
            const el = e.currentTarget;
            const prevText = card.content.description;
            const nextText = e.target.value;
            if (nextText !== prevText) {
              const now = Date.now();
              const caretNow = el.selectionStart ?? nextText.length;
              const deltaLen = nextText.length - prevText.length;
              const prevCaret = Math.max(
                0,
                Math.min(prevText.length, caretNow - Math.max(0, deltaLen))
              );
              if (lastManualDescEditAtRef.current === 0 || now - lastManualDescEditAtRef.current > 450) {
                descBatchSeqRef.current += 1;
                pushDescUndo(prevText, prevCaret, prevCaret);
              }
              lastManualDescEditAtRef.current = now;
            }
            pendingLocalInsertRef.current = true;
            setDescLimitWarning(null);
            syncDescCaretFromEl(el);
            onUpdateContent(
              { description: nextText },
              { coalesceKey: `content:description:${descBatchSeqRef.current}` }
            );
          }}
          className="w-full min-h-[96px] bg-white border-2 border-black p-1.5 text-xs leading-snug focus:bg-[#FFF6B3] resize-y"
        />
        {descLimitWarning && (
          <p role="status" className="text-[10px] font-bold uppercase text-[#B8005C] mt-0.5">
            {descLimitWarning}
          </p>
        )}
        <p className="text-[10px] font-bold text-black mt-0.5 mb-1.5">
          **bold** · *italic* · ***both*** · - bullet · <code className="whitespace-nowrap">---</code> rule · \*escape
        </p>

        {textOverflowed && (
          <div
            role="alert"
            data-testid="inspector-overflow-warning"
            className="mb-1.5 bg-[#FF2E93] text-black border-2 border-black px-2 py-1 text-[10px] font-bold uppercase flex items-center gap-1.5"
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>TEXT OVERFLOWS CARD BOX - SHORTEN COPY TO PREVENT CLIPPING</span>
          </div>
        )}

        {/* 20 Built-in Vector Icon Insert Buttons + Custom Icons */}
        <div className="p-1 bg-[#FFF6B3] border-2 border-black space-y-1">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-bold uppercase text-black">
              ICONS ({INLINE_ICON_KEYS.length}
              {(card.customIcons?.length ?? 0) > 0 ? `+${card.customIcons.length}` : ''})
            </span>
            <button
              ref={customIconToggleBtnRef}
              type="button"
              data-testid="toggle-custom-icon-btn"
              disabled={!customIconOpen && atCustomIconLimit}
              aria-expanded={customIconOpen}
              aria-controls={customIconOpen ? 'custom-icon-uploader' : undefined}
              title={
                atCustomIconLimit
                  ? `Custom icon limit (${MAX_CUSTOM_ICONS}) reached`
                  : 'Upload custom PNG/SVG inline icon'
              }
              onClick={() => {
                setIconUploadError(null);
                setCustomIconOpen((v) => !v);
              }}
              className="min-h-[24px] bg-white hover:bg-[#FFE600] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:cursor-not-allowed"
            >
              {customIconOpen
                ? 'CLOSE'
                : atCustomIconLimit
                  ? `MAX ${MAX_CUSTOM_ICONS}`
                  : '+ UPLOAD ICON'}
            </button>
          </div>

          <div
            id="custom-icon-uploader"
            hidden={!customIconOpen}
            className={customIconOpen ? 'bg-white border border-black p-1.5 space-y-1' : undefined}
          >
            {customIconOpen ? (
              <>
                <div className="flex gap-1">
                <input
                  type="text"
                  maxLength={16}
                  value={newIconKey}
                  onChange={(e) => {
                    setIconUploadError(null);
                    setNewIconKey(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''));
                  }}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (!uploadingIcon && !atCustomIconLimit) {
                        iconInputRef.current?.click();
                      }
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setIconUploadError(null);
                      setCustomIconOpen(false);
                      requestAnimationFrame(() => customIconToggleBtnRef.current?.focus());
                    }
                  }}
                  placeholder="TOKEN (e.g. WIND)"
                  aria-label="Custom Icon Token Key"
                  className="flex-1 min-w-0 bg-[#FFF6B3] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase"
                />
                <button
                  type="button"
                  disabled={uploadingIcon || atCustomIconLimit}
                  onClick={() => iconInputRef.current?.click()}
                  className="min-h-[24px] bg-[#FFE600] hover:bg-[#FF2E93] disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:cursor-not-allowed border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer shrink-0"
                >
                  {uploadingIcon ? 'CHECKING...' : 'CHOOSE FILE'}
                </button>
              </div>
              <input
                ref={iconInputRef}
                type="file"
                accept=".png,.svg,.webp,.jpg,.jpeg,.avif,.gif,.bmp,image/png,image/jpeg,image/webp,image/svg+xml,image/avif,image/gif,image/bmp"
                aria-label="Upload Custom Icon File"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  setUploadingIcon(true);
                  setIconUploadError(null);
                  try {
                    const res = await onAddCustomIcon(newIconKey, f);
                    if (res.ok) {
                      setNewIconKey('');
                      setCustomIconOpen(false);
                      requestAnimationFrame(() => customIconToggleBtnRef.current?.focus());
                    } else if (res.error) {
                      setIconUploadError(res.error);
                    }
                  } catch {
                    setIconUploadError('Failed to upload custom icon.');
                  } finally {
                    setUploadingIcon(false);
                  }
                }}
              />
              {iconUploadError && (
                <p role="alert" className="text-[10px] font-bold uppercase text-[#B8005C]">
                  {iconUploadError}
                </p>
              )}
              {resolvedIconKeyPreview && (
                <p
                  className={`text-[10px] font-bold uppercase ${
                    iconKeyCollision ? 'text-[#B8005C]' : 'text-black'
                  }`}
                >
                  {iconKeyCollision
                    ? `Note: "${trimmedIconKey}" resolves to {${resolvedIconKeyPreview}} on upload.`
                    : `Token preview: {${resolvedIconKeyPreview}}`}
                </p>
              )}
              <p className="text-[10px] font-bold text-black">
                PNG / SVG / WEBP · Inserts as {'{TOKEN}'} inside description text.
              </p>
              </>
            ) : null}
          </div>

          <div
            role="group"
            aria-label="Inline Icon Insert Bar"
            data-testid="builtin-icon-grid"
            className="grid grid-cols-[repeat(auto-fill,minmax(72px,1fr))] gap-1"
          >
            {INLINE_ICON_KEYS.map((iconKey) => (
              <button
                key={iconKey}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertInlineToken(iconKey)}
                title={`Insert {${iconKey}} (${INLINE_ICON_META[iconKey].label})`}
                className="min-h-[24px] bg-white hover:bg-[#FFE600] active:translate-x-[1px] active:translate-y-[1px] border-2 border-black px-1 py-0.5 text-[10px] font-bold flex items-center justify-center gap-0.5 cursor-pointer"
              >
                <InlineIconGlyph iconKey={iconKey} size={10} />
                <span className="truncate">{iconKey}</span>
              </button>
            ))}
          </div>

          {(card.customIcons ?? []).length > 0 && (
            <div
              role="group"
              aria-label="Custom Inline Icons"
              className="pt-1 border-t border-black flex flex-wrap items-center gap-1"
            >
              {card.customIcons.map((ic) => {
                const confirming = confirmDeleteIconKey === ic.key;
                const usedInDesc = usedCustomIconKeys.has(ic.key.toUpperCase());
                const isFailed = Boolean(failedIconKeys?.has(ic.key.toUpperCase()));
                return (
                  <span
                    key={ic.key}
                    className="inline-flex items-center border border-black bg-white"
                  >
                    <button
                      ref={(el) => {
                        customIconInsertBtnRefs.current[ic.key] = el;
                      }}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => insertInlineToken(ic.key)}
                      title={
                        isFailed
                          ? `Insert {${ic.key}} (${ic.label}): image decode failed`
                          : `Insert {${ic.key}} (${ic.label})`
                      }
                      className="min-h-[24px] px-1.5 py-0.5 text-[10px] font-bold flex items-center gap-1 hover:bg-[#FFE600] cursor-pointer"
                    >
                      {isFailed ? (
                        <span
                          title="Failed to decode icon image"
                          className="bg-[#FF2E93] text-black px-0.5 text-[10px] font-bold uppercase"
                        >
                          ERR
                        </span>
                      ) : (
                        <img
                          src={ic.dataUrl}
                          alt=""
                          className="w-3 h-3 object-contain"
                        />
                      )}
                      <span>{ic.key}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={
                        confirming
                          ? `Confirm delete custom icon ${ic.key}`
                          : `Delete custom icon ${ic.key}`
                      }
                      title={
                        confirming
                          ? usedInDesc
                            ? `Custom icon {${ic.key}} is used in description text - click again to delete`
                            : `Click again to delete {${ic.key}}`
                          : `Delete custom icon {${ic.key}}`
                      }
                      onClick={() => armDeleteCustomIcon(ic.key)}
                      className={`min-w-[24px] min-h-[24px] inline-flex items-center justify-center px-1.5 text-[10px] font-bold border-l border-black cursor-pointer ${
                        confirming
                          ? 'bg-[#FF2E93] text-black'
                          : 'bg-white hover:bg-[#FF2E93] text-black'
                      }`}
                    >
                      {confirming ? (usedInDesc ? 'IN USE?' : 'SURE?') : '×'}
                    </button>
                  </span>
                );
              })}
              {onRetryFailedAssets &&
                (card.customIcons ?? []).some((ic) =>
                  failedIconKeys?.has(ic.key.toUpperCase())
                ) && (
                  <button
                    type="button"
                    onClick={onRetryFailedAssets}
                    className="min-h-[24px] bg-black text-[#FFE600] hover:bg-[#FF2E93] hover:text-black border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer"
                  >
                    RETRY FAILED
                  </button>
                )}
            </div>
          )}
        </div>
      </div>

      {/* Dual Stats Row + Per-Stat Alignment */}
      <div className="grid grid-cols-2 gap-2 pt-1.5 border-t-2 border-black">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-1 gap-y-0.5 min-w-0">
            <span className="block text-[10px] font-bold uppercase truncate min-w-0">STAT LEFT</span>
            <MiniAlignStrip
              label="Stat Left Align"
              value={card.layout.statLeftAlign}
              onChange={(align) =>
                onUpdateLayout(
                  (prev) => ({ ...prev, statLeftAlign: align }),
                  null,
                  'Stat Left Align'
                )
              }
            />
          </div>
          <div className="grid grid-cols-2 gap-1">
            <input
              aria-label="Stat Left Label"
              type="text"
              maxLength={6}
              value={card.content.statLeftLabel}
              onChange={(e) => onUpdateContent({ statLeftLabel: e.target.value })}
              placeholder="ATK"
              className="w-full bg-white border-2 border-black px-1.5 py-1 text-[11px] font-bold uppercase focus:bg-[#FFF6B3]"
            />
            <input
              aria-label="Stat Left Value"
              type="text"
              maxLength={5}
              value={card.content.statLeftValue}
              onChange={(e) => onUpdateContent({ statLeftValue: e.target.value })}
              placeholder="6"
              className="w-full bg-white border-2 border-black px-1.5 py-1 text-[11px] font-bold text-center tabular-nums focus:bg-[#FFF6B3]"
            />
          </div>
        </div>

        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-1 gap-y-0.5 min-w-0">
            <span className="block text-[10px] font-bold uppercase truncate min-w-0">STAT RIGHT</span>
            <MiniAlignStrip
              label="Stat Right Align"
              value={card.layout.statRightAlign}
              onChange={(align) =>
                onUpdateLayout(
                  (prev) => ({ ...prev, statRightAlign: align }),
                  null,
                  'Stat Right Align'
                )
              }
            />
          </div>
          <div className="grid grid-cols-2 gap-1">
            <input
              aria-label="Stat Right Label"
              type="text"
              maxLength={6}
              value={card.content.statRightLabel}
              onChange={(e) => onUpdateContent({ statRightLabel: e.target.value })}
              placeholder="DEF"
              className="w-full bg-white border-2 border-black px-1.5 py-1 text-[11px] font-bold uppercase focus:bg-[#FFF6B3]"
            />
            <input
              aria-label="Stat Right Value"
              type="text"
              maxLength={5}
              value={card.content.statRightValue}
              onChange={(e) => onUpdateContent({ statRightValue: e.target.value })}
              placeholder="2"
              className="w-full bg-white border-2 border-black px-1.5 py-1 text-[11px] font-bold text-center tabular-nums focus:bg-[#FFF6B3]"
            />
          </div>
        </div>
      </div>
      {statsContentHidden && (
        <p className="text-[10px] font-bold uppercase text-[#B8005C]">
          Note: Stat Pills are currently hidden in Style / Layers.
        </p>
      )}

      {/* Footer / Serial + Align */}
      <div>
        <div className="flex items-center justify-between gap-1 mb-0.5">
          <label htmlFor="field-footer" className="block text-[10px] font-bold uppercase">
            FOOTER / SERIAL TEXT
          </label>
          <div className="flex items-center gap-1">
            {statsLayerHidden && (
              <span
                title="Stats & Footer layer is hidden in [02] Layers"
                className="bg-black text-[#FFE600] px-1 text-[10px] font-bold uppercase cursor-help"
              >
                OFF
              </span>
            )}
            <MiniAlignStrip
              label="Footer Align"
              value={card.layout.footerAlign}
              onChange={(align) =>
                onUpdateLayout((prev) => ({ ...prev, footerAlign: align }), null, 'Footer Align')
              }
            />
          </div>
        </div>
        <input
          id="field-footer"
          type="text"
          maxLength={80}
          value={card.content.footerText}
          onChange={(e) => onUpdateContent({ footerText: e.target.value })}
          className="w-full bg-white border-2 border-black px-2 py-1 text-xs font-bold focus:bg-[#FFF6B3]"
        />
      </div>

      {truncatedFields.length > 0 && (
        <div
          role="status"
          data-testid="inspector-truncated-warning"
          className="bg-[#FFE600] text-black border-2 border-black px-2 py-1 text-[10px] font-bold uppercase flex items-center gap-1.5"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>TRUNCATED WITH ELLIPSIS: {truncatedFields.join(', ')}</span>
        </div>
      )}
    </>
  );
});
