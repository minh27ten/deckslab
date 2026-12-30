import { memo, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { Check, Copy, ExternalLink, Mail, X } from 'lucide-react';
import { copyTextWithFallback } from '../core/clipboardUtils';
import { APP_VERSION, IS_FULL_EDITION } from '../core/edition';
import { PRO_ROADMAP_ITEMS } from '../core/proRoadmapData';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import {
  PRO_EDITION_SUBTITLE,
  PRO_EDITION_TITLE,
  PRO_FEATURES,
  type ProStudioTabId,
} from '../pro/index';

interface ProRoadmapModalProps {
  open: boolean;
  onClose: () => void;
  onOpenFeedback: () => void;
  onOpenProStudio?: (tab?: ProStudioTabId) => void;
  returnFocusRef?: MutableRefObject<HTMLElement | null>;
}

const MODULE_CODE_TO_TAB: Record<string, ProStudioTabId> = {
  '01': 'batch',
  '02': 'rules',
  '03': 'templates',
  '04': 'pnp',
  '05': 'engines',
};

const SUPPORT_EMAIL = 'minh27ten@gmail.com';
const ITCH_DECKSLAB_URL = 'https://minh27ten.itch.io/deckslab';
const ROADMAP_FALLBACK_FOCUS_SELECTORS = [
  '[data-testid="topbar-roadmap-btn"]',
  '[aria-label="Toggle more actions"]',
] as const;

export const ProRoadmapModal = memo(function ProRoadmapModal({
  open,
  onClose,
  onOpenFeedback,
  onOpenProStudio,
  returnFocusRef,
}: ProRoadmapModalProps) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const copyEmailBtnRef = useRef<HTMLButtonElement | null>(null);
  const handingOffToFeedbackRef = useRef(false);
  const backdropMouseDownRef = useRef(false);
  const copyTimerRef = useRef<number | null>(null);
  const copySeqRef = useRef(0);
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) {
      copySeqRef.current += 1;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      setCopyState('idle');
    }
  }, [open]);

  useDialogFocusTrap({
    open,
    dialogRef,
    initialFocusRef: closeButtonRef,
    returnFocusRef,
    skipRestoreRef: handingOffToFeedbackRef,
    fallbackFocusSelectors: ROADMAP_FALLBACK_FOCUS_SELECTORS,
    onClose,
  });

  if (!open) return null;

  const items = IS_FULL_EDITION ? PRO_FEATURES : PRO_ROADMAP_ITEMS;
  const allReady = items.length > 0 && items.every((item) => item.status === 'ready');
  const headingTitle = IS_FULL_EDITION
    ? PRO_EDITION_TITLE
    : allReady
      ? 'DECKSLAB PRO - OFFLINE FULL EDITION'
      : 'DECKSLAB PRO - OFFLINE PRO FEATURES';
  const subtitle = IS_FULL_EDITION
    ? PRO_EDITION_SUBTITLE
    : 'NO SUBSCRIPTIONS. NO CLOUD LOCK-IN. NO WATERMARKS EVER.';

  const scheduleCopyReset = (ms: number) => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopyState('idle');
      copyTimerRef.current = null;
    }, ms);
  };

  const handleCopyEmail = async () => {
    const seq = ++copySeqRef.current;
    const method = await copyTextWithFallback(SUPPORT_EMAIL);
    if (!openRef.current || seq !== copySeqRef.current) return;

    if (method !== 'manual') {
      setCopyState('copied');
      scheduleCopyReset(2000);
      return;
    }

    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopyState('manual');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-3"
      onMouseDown={(e) => {
        backdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const startedOnBackdrop = backdropMouseDownRef.current;
        backdropMouseDownRef.current = false;
        if (startedOnBackdrop && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pro-roadmap-title"
        className="w-full max-w-2xl bg-white border-4 border-black shadow-[8px_8px_0_0_#000] max-h-[94vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#FFE600] border-b-4 border-black px-4 py-2.5 flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2
                id="pro-roadmap-title"
                className="text-sm sm:text-base font-bold uppercase text-black"
              >
                {headingTitle}
              </h2>
              <span className="bg-[#FF2E93] text-black border-2 border-black px-1.5 py-0.5 text-[10px] font-bold uppercase">
                {IS_FULL_EDITION ? (allReady ? 'PRO ACTIVE' : 'PRO SCAFFOLD') : 'ONE-TIME LICENSE'}
              </span>
            </div>
            <p className="text-[10.5px] font-bold text-black mt-0.5">{subtitle}</p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label={IS_FULL_EDITION ? 'Close Pro Edition dialog' : 'Close Pro Features dialog'}
            className="nb-btn-sm bg-white hover:bg-[#FF2E93] text-black w-8 h-8 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div
          role="region"
          tabIndex={0}
          aria-label={
            IS_FULL_EDITION
              ? 'Pro Edition features and shortcuts'
              : 'Pro Features and shortcuts'
          }
          className="p-3 overflow-y-auto nb-scroll space-y-2 bg-[#FFF6B3]"
        >
          <p className="text-[11px] leading-snug bg-white border-2 border-black p-2.5">
            {IS_FULL_EDITION ? (
              allReady ? (
                <>
                  <strong>DeckSlab v{APP_VERSION} Pro</strong> runs 100% offline with zero
                  telemetry and zero subscriptions. All 5 batch, conditional rule, multi-template,
                  Print-and-Play PDF, and TTS/Godot/Unity modules are active in{' '}
                  <strong>Pro Deck Studio</strong>.
                </>
              ) : (
                <>
                  <strong>DeckSlab v{APP_VERSION} Pro Preview</strong> runs 100% offline with zero
                  telemetry and zero subscriptions. Below is the Pro batch module roadmap scheduled
                  for the full desktop/offline release.
                </>
              )
            ) : (
              <>
                <strong>DeckSlab v{APP_VERSION}</strong> runs 100% client-side with zero
                telemetry, zero watermarks, and full 300 DPI PNG exports.{' '}
                {allReady ? 'The offline' : 'The upcoming offline'}{' '}
                <strong>DeckSlab Pro</strong> edition is built for indie studios shipping full
                decks as a single one-time purchase.
              </>
            )}
          </p>

          <div className="space-y-1.5">
            {items.map((item) => {
              const status = 'status' in item ? item.status : 'planned';
              return (
                <div
                  key={item.code}
                  className="bg-white border-2 border-black p-2 shadow-[2px_2px_0_0_#000] flex items-start gap-2.5"
                >
                  <span className="bg-black text-[#FFE600] px-1.5 py-0.5 text-[11px] font-bold shrink-0">
                    [{item.code}]
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h3 className="text-[11px] font-bold uppercase text-black leading-tight">
                        {item.title}
                      </h3>
                      {IS_FULL_EDITION && (
                        <div className="flex items-center gap-1.5">
                          <span className="bg-[#FFE600] text-black border border-black px-1 py-0.5 text-[10px] font-bold uppercase leading-none">
                            {status === 'ready' ? 'READY' : 'PLANNED'}
                          </span>
                          {status === 'ready' && onOpenProStudio && MODULE_CODE_TO_TAB[item.code] && (
                            <button
                              type="button"
                              aria-label={`Open ${item.title} in Pro Deck Studio`}
                              onClick={() => {
                                handingOffToFeedbackRef.current = true;
                                onClose();
                                onOpenProStudio(MODULE_CODE_TO_TAB[item.code]);
                              }}
                              className="min-h-[24px] min-w-[44px] inline-flex items-center justify-center bg-[#FF2E93] hover:bg-black hover:text-[#FFE600] text-black border border-black px-2 py-0.5 text-[10px] font-bold uppercase leading-none cursor-pointer"
                            >
                              OPEN
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <p className="text-[10.5px] text-black leading-snug mt-0.5">{item.detail}</p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-white border-2 border-black px-2.5 py-1.5 text-[10px] font-bold uppercase text-black flex flex-wrap items-center justify-between gap-2">
            <span>
              SHORTCUTS: CTRL+Z UNDO · CTRL+Y REDO · CTRL+S SAVE .JSON · CTRL+V PASTE IMG ·
              CTRL+0/+/- OR CTRL+WHEEL ZOOM · CTRL+D DUPLICATE · DEL DELETE · [ / ] CYCLE
              {IS_FULL_EDITION ? ' · CTRL+SHIFT+D DECK STUDIO' : ''}
            </span>
            <span>
              ARROWS NUDGE (SHIFT 10PX) · ENTER EDIT INLINE · ESCAPE CANCEL · DBL-CLICK ART TO
              CENTER
            </span>
          </div>
        </div>

        {/* Footer / Voluntary Pro Follow & Async Feedback (100% Zero-Telemetry) */}
        <div className="bg-white border-t-4 border-black px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                ref={copyEmailBtnRef}
                type="button"
                onClick={handleCopyEmail}
                className="min-h-[26px] nb-btn-sm bg-[#FFF6B3] hover:bg-[#FFE600] text-black px-2 py-1 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-1"
              >
                {copyState === 'copied' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span className="normal-case">{copyState === 'copied' ? 'COPIED EMAIL' : SUPPORT_EMAIL}</span>
              </button>
              {copyState === 'manual' && (
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    readOnly
                    aria-label="Support email address for manual copy"
                    value={SUPPORT_EMAIL}
                    onFocus={(e) => e.currentTarget.select()}
                    className="bg-[#FFF6B3] border-2 border-black px-2 py-1 text-[10px] font-bold text-black select-all w-[170px]"
                  />
                  <button
                    type="button"
                    aria-label="Dismiss manual copy box"
                    onClick={() => {
                      setCopyState('idle');
                      requestAnimationFrame(() => copyEmailBtnRef.current?.focus());
                    }}
                    className="min-w-[24px] min-h-[26px] bg-white hover:bg-[#FF2E93] text-black border-2 border-black px-1 text-[10px] font-bold cursor-pointer flex items-center justify-center"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
            {copyState === 'manual' && (
              <p className="text-[10px] font-bold text-[#B8005C]">
                Clipboard blocked: select and copy email above.
              </p>
            )}
          </div>

          <span aria-live="polite" className="sr-only">
            {copyState === 'copied'
              ? 'Support email copied to clipboard.'
              : copyState === 'manual'
                ? `Clipboard restricted; copy manually: ${SUPPORT_EMAIL}`
                : ''}
          </span>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                handingOffToFeedbackRef.current = true;
                onClose();
                onOpenFeedback();
              }}
              className="min-h-[26px] nb-btn-sm bg-white hover:bg-[#FFE600] text-black px-2 py-1 text-[10px] font-bold uppercase flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>EMAIL FEEDBACK</span>
            </button>
            {IS_FULL_EDITION && onOpenProStudio && (
              <button
                type="button"
                onClick={() => {
                  handingOffToFeedbackRef.current = true;
                  onClose();
                  onOpenProStudio('batch');
                }}
                className="min-h-[26px] nb-btn-sm bg-[#FF2E93] text-black hover:bg-black hover:text-[#FFE600] px-2.5 py-1 text-[10px] font-bold uppercase flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <span>OPEN PRO DECK STUDIO</span>
              </button>
            )}
            {!IS_FULL_EDITION && (
              <a
                href={ITCH_DECKSLAB_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[26px] nb-btn-sm bg-[#FF2E93] text-black hover:bg-black hover:text-[#FFE600] px-2.5 py-1 text-[10px] font-bold uppercase flex items-center gap-1 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{allReady ? 'GET DECKSLAB FULL ($4.99)' : 'FOLLOW ON ITCH.IO FOR PRO LAUNCH'}</span>
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
