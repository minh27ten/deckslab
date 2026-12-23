import { useEffect, useRef, type MutableRefObject } from 'react';
import { ELEMENT_LABELS } from '../../core/canvasHitTest';
import { INLINE_ICON_KEYS, INLINE_ICON_META } from '../../core/iconLibrary';
import { wrapSelectionWithMarkup } from '../../core/markupParser';
import type {
  CanvasSelection,
  CardContentConfig,
  CardState,
  DraggableElementId,
} from '../../core/types';
import { InlineIconGlyph } from '../InlineIconGlyph';

interface CanvasInlineEditorProps {
  card: CardState;
  selection: CanvasSelection;
  inlineEditingId: DraggableElementId | null;
  failedIconKeys?: ReadonlySet<string>;
  pctLeft: number;
  pctTop: number;
  pctW: number;
  pctH: number;
  cancelInlineEditRef?: MutableRefObject<(() => void) | null>;
  onSelect: (sel: CanvasSelection) => void;
  onStopInlineEdit: () => void;
  onUpdateContent: (
    patch: Partial<CardContentConfig>,
    options?: { coalesceKey?: string | null; forceSnapshot?: boolean }
  ) => void;
  onCommitInlineEdit?: () => void;
  onCancelInlineEdit?: (coalesceKey: string, snapshot: Partial<CardContentConfig>) => void;
}

export function CanvasInlineEditor({
  card,
  selection,
  inlineEditingId,
  failedIconKeys,
  pctLeft,
  pctTop,
  pctW,
  pctH,
  cancelInlineEditRef,
  onSelect,
  onStopInlineEdit,
  onUpdateContent,
  onCommitInlineEdit,
  onCancelInlineEdit,
}: CanvasInlineEditorProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const statValueInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const inlineUndoStackRef = useRef<Array<{ text: string; start: number; end: number }>>([]);
  const inlineRedoStackRef = useRef<Array<{ text: string; start: number; end: number }>>([]);
  const lastManualChangeAtRef = useRef(0);
  const pendingCaretRef = useRef<{ start: number; end: number } | null>(null);
  const caretRafRef = useRef<number | null>(null);
  const inlineInitialRef = useRef<{
    id: DraggableElementId;
    snapshot: Partial<CardContentConfig>;
  } | null>(null);
  const cardContentRef = useRef(card.content);
  cardContentRef.current = card.content;

  useEffect(() => {
    inlineUndoStackRef.current = [];
    inlineRedoStackRef.current = [];
    lastManualChangeAtRef.current = 0;
    pendingCaretRef.current = null;
    if (caretRafRef.current !== null) {
      cancelAnimationFrame(caretRafRef.current);
      caretRafRef.current = null;
    }
    if (!inlineEditingId) {
      inlineInitialRef.current = null;
      return;
    }
    const c = cardContentRef.current;
    const snapshot: Partial<CardContentConfig> =
      inlineEditingId === 'title'
        ? { title: c.title }
        : inlineEditingId === 'subtitle'
          ? { subtitle: c.subtitle }
          : inlineEditingId === 'cost'
            ? { cost: c.cost }
            : inlineEditingId === 'footer'
              ? { footerText: c.footerText }
              : inlineEditingId === 'body'
                ? { description: c.description }
                : inlineEditingId === 'statLeft'
                  ? { statLeftLabel: c.statLeftLabel, statLeftValue: c.statLeftValue }
                  : inlineEditingId === 'statRight'
                    ? { statRightLabel: c.statRightLabel, statRightValue: c.statRightValue }
                    : {};
    inlineInitialRef.current = { id: inlineEditingId, snapshot };

    const raf = requestAnimationFrame(() => {
      if (inlineEditingId === 'body') {
        const ta = textareaRef.current;
        if (ta) {
          ta.focus();
          const len = ta.value.length;
          ta.setSelectionRange(len, len);
        }
      } else {
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    });
    return () => {
      cancelAnimationFrame(raf);
      if (caretRafRef.current !== null) {
        cancelAnimationFrame(caretRafRef.current);
        caretRafRef.current = null;
      }
    };
  }, [inlineEditingId]);

  const finishInlineEdit = (relatedTarget?: EventTarget | null) => {
    if (!inlineInitialRef.current) return;
    const editedId = inlineEditingId;
    inlineInitialRef.current = null;
    inlineUndoStackRef.current = [];
    inlineRedoStackRef.current = [];
    lastManualChangeAtRef.current = 0;
    pendingCaretRef.current = null;
    if (caretRafRef.current !== null) {
      cancelAnimationFrame(caretRafRef.current);
      caretRafRef.current = null;
    }
    if (editedId && selection?.kind === 'element' && selection.id === editedId) {
      const c = cardContentRef.current;
      const becameEmpty =
        (editedId === 'subtitle' && !c.subtitle.trim()) ||
        (editedId === 'cost' && !c.cost.trim()) ||
        (editedId === 'footer' && !c.footerText.trim()) ||
        (editedId === 'statLeft' && !c.statLeftLabel.trim() && !c.statLeftValue.trim()) ||
        (editedId === 'statRight' && !c.statRightLabel.trim() && !c.statRightValue.trim());
      const returningToCanvas =
        relatedTarget instanceof HTMLElement && relatedTarget.dataset.testid === 'card-canvas';
      if (becameEmpty && !returningToCanvas) {
        onSelect(null);
      }
    }
    onCommitInlineEdit?.();
    onStopInlineEdit();
  };

  const cancelInlineEdit = () => {
    const initial = inlineInitialRef.current;
    inlineInitialRef.current = null;
    inlineUndoStackRef.current = [];
    inlineRedoStackRef.current = [];
    lastManualChangeAtRef.current = 0;
    pendingCaretRef.current = null;
    if (caretRafRef.current !== null) {
      cancelAnimationFrame(caretRafRef.current);
      caretRafRef.current = null;
    }
    if (initial && initial.id === inlineEditingId) {
      if (onCancelInlineEdit) {
        onCancelInlineEdit(`inline:${initial.id}`, initial.snapshot);
      } else {
        onUpdateContent(initial.snapshot, { forceSnapshot: true });
      }
    }
    onStopInlineEdit();
  };

  const cancelInlineEditFnRef = useRef(cancelInlineEdit);
  cancelInlineEditFnRef.current = cancelInlineEdit;

  useEffect(() => {
    if (!cancelInlineEditRef) return;
    cancelInlineEditRef.current = () => cancelInlineEditFnRef.current();
    return () => {
      cancelInlineEditRef.current = null;
    };
  }, [cancelInlineEditRef]);

  const pushInlineUndo = (text: string, start: number, end: number) => {
    inlineUndoStackRef.current.push({ text, start, end });
    if (inlineUndoStackRef.current.length > 64) {
      inlineUndoStackRef.current.shift();
    }
    inlineRedoStackRef.current = [];
  };

  const scheduleInlineTextareaCaret = (start: number, end: number) => {
    pendingCaretRef.current = { start, end };
    if (caretRafRef.current !== null) cancelAnimationFrame(caretRafRef.current);
    caretRafRef.current = requestAnimationFrame(() => {
      caretRafRef.current = null;
      const target = pendingCaretRef.current;
      const ta = textareaRef.current;
      if (!ta || !target) return;
      pendingCaretRef.current = null;
      ta.focus();
      ta.setSelectionRange(target.start, target.end);
    });
  };

  const insertInlineTokenInEditor = (token: string) => {
    const el = textareaRef.current;
    const current = cardContentRef.current.description;
    if (!el) {
      if (current.length + token.length > 4000) return;
      pushInlineUndo(current, current.length, current.length);
      lastManualChangeAtRef.current = 0;
      const nextText = `${current}${token}`;
      cardContentRef.current = { ...cardContentRef.current, description: nextText };
      onUpdateContent({ description: nextText }, { coalesceKey: 'inline:body' });
      return;
    }
    const start = pendingCaretRef.current?.start ?? el.selectionStart ?? current.length;
    const end = pendingCaretRef.current?.end ?? el.selectionEnd ?? current.length;
    const candidate = `${current.slice(0, start)}${token}${current.slice(end)}`;
    if (candidate.length > 4000) return;
    pushInlineUndo(current, start, end);
    lastManualChangeAtRef.current = 0;
    cardContentRef.current = { ...cardContentRef.current, description: candidate };
    onUpdateContent({ description: candidate }, { coalesceKey: 'inline:body' });
    const caret = start + token.length;
    scheduleInlineTextareaCaret(caret, caret);
  };

  const applyInlineMarkup = (marker: '**' | '*') => {
    const el = textareaRef.current;
    const current = cardContentRef.current.description;
    const start = pendingCaretRef.current?.start ?? el?.selectionStart ?? current.length;
    const end = pendingCaretRef.current?.end ?? el?.selectionEnd ?? current.length;
    const res = wrapSelectionWithMarkup(current, start, end, marker, 4000);
    if (res.truncated || res.text === current) return;
    pushInlineUndo(current, start, end);
    lastManualChangeAtRef.current = 0;
    cardContentRef.current = { ...cardContentRef.current, description: res.text };
    onUpdateContent({ description: res.text }, { coalesceKey: 'inline:body' });
    scheduleInlineTextareaCaret(res.selectionStart, res.selectionEnd);
  };

  if (!(inlineEditingId && selection?.kind === 'element' && inlineEditingId === selection.id)) {
    return null;
  }

  return (
    <div
      data-testid="canvas-inline-editor"
      tabIndex={-1}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cancelInlineEdit();
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          finishInlineEdit(e.relatedTarget);
        }
      }}
      className={`pointer-events-auto outline-none absolute ${
        (inlineEditingId === 'statRight' && pctLeft + pctW > 50) ||
        (pctLeft > 50 && pctLeft + pctW > 75)
          ? 'right-0 left-auto w-full'
          : 'left-0 right-0'
      } ${
        pctTop + pctH > 80 && inlineEditingId !== 'body' ? 'bottom-0 top-auto' : 'top-0 bottom-0'
      } bg-[#FFF6B3] border-2 border-black shadow-[4px_4px_0_0_#000] p-1 flex flex-col gap-1 z-40 min-w-[140px] ${
        inlineEditingId === 'body' ? 'min-h-[178px]' : 'min-h-[34px]'
      }`}
    >
      {inlineEditingId === 'body' ? (
        <>
          <div className="flex items-start gap-1 bg-white border-2 border-black p-1 shrink-0">
            <div
              tabIndex={-1}
              className="outline-none flex-1 min-w-0 max-h-[56px] p-1 overflow-y-auto nb-scroll flex flex-wrap items-center gap-0.5"
            >
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => applyInlineMarkup('**')}
                title="Bold (**text**)"
                aria-label="Wrap selection with bold markup"
                className="min-w-[24px] min-h-[24px] bg-black text-[#FFE600] hover:bg-[#FF2E93] hover:text-black border border-black px-1 text-[10px] font-bold cursor-pointer shrink-0"
              >
                **B**
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => applyInlineMarkup('*')}
                title="Italic (*text*)"
                aria-label="Wrap selection with italic markup"
                className="min-w-[24px] min-h-[24px] bg-white hover:bg-[#FFE600] border border-black px-1 text-[10px] font-bold italic cursor-pointer shrink-0"
              >
                *I*
              </button>
              {INLINE_ICON_KEYS.map((iconKey) => (
                <button
                  key={iconKey}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => insertInlineTokenInEditor(`{${iconKey}}`)}
                  title={`Insert {${iconKey}} (${INLINE_ICON_META[iconKey].label})`}
                  className="min-h-[24px] bg-[#FFF6B3] hover:bg-[#FFE600] border border-black px-1 py-0.5 text-[10px] font-bold flex items-center gap-0.5 cursor-pointer shrink-0"
                >
                  <InlineIconGlyph iconKey={iconKey} size={10} />
                  <span>{iconKey}</span>
                </button>
              ))}
              {(card.customIcons ?? []).map((ic) => {
                const iconFailed = Boolean(failedIconKeys?.has(ic.key.toUpperCase()));
                return (
                  <button
                    key={ic.key}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => insertInlineTokenInEditor(`{${ic.key}}`)}
                    title={
                      iconFailed
                        ? `Custom icon {${ic.key}} failed to decode`
                        : `Insert custom icon {${ic.key}}`
                    }
                    className={`min-h-[24px] border border-black px-1 py-0.5 text-[10px] font-bold flex items-center gap-0.5 cursor-pointer shrink-0 ${
                      iconFailed
                        ? 'bg-[#FFE600] hover:bg-[#FF2E93]'
                        : 'bg-[#FFF6B3] hover:bg-[#FFE600]'
                    }`}
                  >
                    {iconFailed ? (
                      <span className="inline-flex items-center justify-center px-0.5 bg-[#FF2E93] text-black border border-black text-[10px] font-bold leading-none">
                        ERR
                      </span>
                    ) : (
                      <img src={ic.dataUrl} alt="" className="w-2.5 h-2.5 object-contain" />
                    )}
                    <span>{ic.key}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              data-testid="inline-body-done-btn"
              onMouseDown={(e) => e.preventDefault()}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => finishInlineEdit()}
              className="min-h-[24px] bg-[#FF2E93] text-black border border-black px-2 py-0.5 text-[10px] font-bold uppercase cursor-pointer shrink-0"
            >
              DONE
            </button>
          </div>
          <textarea
            ref={textareaRef}
            maxLength={4000}
            aria-label="Inline Description Editor"
            value={card.content.description}
            onFocus={() => {
              pendingCaretRef.current = null;
            }}
            onClick={() => {
              pendingCaretRef.current = null;
            }}
            onSelect={() => {
              if (caretRafRef.current === null) pendingCaretRef.current = null;
            }}
            onKeyUp={() => {
              if (caretRafRef.current === null) pendingCaretRef.current = null;
            }}
            onChange={(e) => {
              pendingCaretRef.current = null;
              const prevText = cardContentRef.current.description;
              const nextText = e.target.value;
              if (nextText !== prevText) {
                const now = Date.now();
                const caretNow = e.target.selectionStart ?? nextText.length;
                const deltaLen = nextText.length - prevText.length;
                const prevCaret = Math.max(
                  0,
                  Math.min(prevText.length, caretNow - Math.max(0, deltaLen))
                );
                if (now - lastManualChangeAtRef.current > 450) {
                  pushInlineUndo(prevText, prevCaret, prevCaret);
                }
                lastManualChangeAtRef.current = now;
              } else {
                inlineRedoStackRef.current = [];
              }
              cardContentRef.current = {
                ...cardContentRef.current,
                description: nextText,
              };
              onUpdateContent({ description: nextText }, { coalesceKey: 'inline:body' });
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                finishInlineEdit();
                return;
              }
              if ((e.ctrlKey || e.metaKey) && !e.altKey) {
                const k = e.key.toLowerCase();
                if (k === 'z' && !e.shiftKey) {
                  e.preventDefault();
                  e.stopPropagation();
                  if (inlineUndoStackRef.current.length === 0) return;
                  const prevEntry = inlineUndoStackRef.current.pop()!;
                  const curText = cardContentRef.current.description;
                  const curStart = e.currentTarget.selectionStart ?? curText.length;
                  const curEnd = e.currentTarget.selectionEnd ?? curText.length;
                  inlineRedoStackRef.current.push({
                    text: curText,
                    start: curStart,
                    end: curEnd,
                  });
                  lastManualChangeAtRef.current = 0;
                  cardContentRef.current = {
                    ...cardContentRef.current,
                    description: prevEntry.text,
                  };
                  onUpdateContent({ description: prevEntry.text }, { coalesceKey: 'inline:body' });
                  scheduleInlineTextareaCaret(prevEntry.start, prevEntry.end);
                } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
                  e.preventDefault();
                  e.stopPropagation();
                  if (inlineRedoStackRef.current.length === 0) return;
                  const nextEntry = inlineRedoStackRef.current.pop()!;
                  const curText = cardContentRef.current.description;
                  const curStart = e.currentTarget.selectionStart ?? curText.length;
                  const curEnd = e.currentTarget.selectionEnd ?? curText.length;
                  inlineUndoStackRef.current.push({
                    text: curText,
                    start: curStart,
                    end: curEnd,
                  });
                  lastManualChangeAtRef.current = 0;
                  cardContentRef.current = {
                    ...cardContentRef.current,
                    description: nextEntry.text,
                  };
                  onUpdateContent({ description: nextEntry.text }, { coalesceKey: 'inline:body' });
                  scheduleInlineTextareaCaret(nextEntry.start, nextEntry.end);
                }
              }
            }}
            className="w-full flex-1 bg-white border-2 border-black p-1 text-[11px] font-bold leading-snug resize-none"
          />
        </>
      ) : inlineEditingId === 'statLeft' || inlineEditingId === 'statRight' ? (
        <div tabIndex={-1} className="outline-none flex items-center gap-1 h-full">
          <input
            ref={inputRef}
            type="text"
            maxLength={6}
            aria-label="Inline Stat Label"
            value={
              inlineEditingId === 'statLeft'
                ? card.content.statLeftLabel
                : card.content.statRightLabel
            }
            onChange={(e) =>
              onUpdateContent(
                inlineEditingId === 'statLeft'
                  ? { statLeftLabel: e.target.value }
                  : { statRightLabel: e.target.value },
                { coalesceKey: `inline:${inlineEditingId}` }
              )
            }
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                statValueInputRef.current?.focus();
                statValueInputRef.current?.select();
              }
            }}
            placeholder="LBL"
            className="w-1/2 h-full bg-white border-2 border-black px-1 text-[11px] font-bold uppercase"
          />
          <input
            ref={statValueInputRef}
            type="text"
            maxLength={5}
            aria-label="Inline Stat Value"
            value={
              inlineEditingId === 'statLeft'
                ? card.content.statLeftValue
                : card.content.statRightValue
            }
            onChange={(e) =>
              onUpdateContent(
                inlineEditingId === 'statLeft'
                  ? { statLeftValue: e.target.value }
                  : { statRightValue: e.target.value },
                { coalesceKey: `inline:${inlineEditingId}` }
              )
            }
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                finishInlineEdit();
              }
            }}
            placeholder="VAL"
            className="w-1/2 h-full bg-white border-2 border-black px-1 text-[11px] font-bold text-center"
          />
        </div>
      ) : (
        <input
          ref={inputRef}
          type="text"
          maxLength={
            inlineEditingId === 'cost' ? 4 : inlineEditingId === 'footer' ? 80 : 120
          }
          aria-label={`Inline ${ELEMENT_LABELS[inlineEditingId]} Editor`}
          value={
            inlineEditingId === 'title'
              ? card.content.title
              : inlineEditingId === 'subtitle'
                ? card.content.subtitle
                : inlineEditingId === 'cost'
                  ? card.content.cost
                  : card.content.footerText
          }
          onChange={(e) => {
            const val = e.target.value;
            const key = `inline:${inlineEditingId}`;
            if (inlineEditingId === 'title') onUpdateContent({ title: val }, { coalesceKey: key });
            else if (inlineEditingId === 'subtitle')
              onUpdateContent({ subtitle: val }, { coalesceKey: key });
            else if (inlineEditingId === 'cost')
              onUpdateContent({ cost: val }, { coalesceKey: key });
            else onUpdateContent({ footerText: val }, { coalesceKey: key });
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              finishInlineEdit();
            }
          }}
          className="w-full h-full bg-white border-2 border-black px-1.5 text-xs font-bold"
        />
      )}
    </div>
  );
}
