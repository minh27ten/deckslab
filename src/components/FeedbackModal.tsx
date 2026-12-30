import { memo, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { Check, Copy, ExternalLink, Mail, Send, X } from 'lucide-react';
import { copyTextWithFallback } from '../core/clipboardUtils';
import { APP_VERSION, IS_FULL_EDITION } from '../core/edition';
import type { CustomCardSize } from '../core/types';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';

interface FeedbackModalProps {
  open: boolean;
  onClose: () => void;
  cardFormat: string;
  customSize?: CustomCardSize;
  cardPreset: string;
  returnFocusRef?: MutableRefObject<HTMLElement | null>;
}

type FeedbackCategory = 'BUG REPORT' | 'FEATURE REQUEST' | 'GENERAL';

const SUPPORT_EMAIL = 'minh27ten@gmail.com';
const ITCH_DECKSLAB_URL = 'https://minh27ten.itch.io/deckslab';
const FEEDBACK_FALLBACK_FOCUS_SELECTORS = [
  '[data-testid="topbar-feedback-btn"]',
  '[aria-label="Toggle more actions"]',
] as const;

function sanitizeUnicodeForUri(str: string): string {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += str[i] + str[i + 1];
        i++;
      } else {
        out += '\uFFFD';
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      out += '\uFFFD';
    } else {
      out += str[i];
    }
  }
  return out;
}

export const FeedbackModal = memo(function FeedbackModal({
  open,
  onClose,
  cardFormat,
  customSize,
  cardPreset,
  returnFocusRef,
}: FeedbackModalProps) {
  const [category, setCategory] = useState<FeedbackCategory>('BUG REPORT');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'email' | 'message' | 'manual'>('idle');
  const [manualText, setManualText] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const copyEmailBtnRef = useRef<HTMLButtonElement | null>(null);
  const copyReportBtnRef = useRef<HTMLButtonElement | null>(null);
  const validationErrorRef = useRef<HTMLParagraphElement | null>(null);
  const lastCopyTriggerRef = useRef<'email' | 'message'>('email');
  const backdropMouseDownRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const copySeqRef = useRef(0);
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    if (validationError) {
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      validationErrorRef.current?.scrollIntoView({
        block: 'nearest',
        behavior: prefersReduced ? 'auto' : 'smooth',
      });
    }
  }, [validationError]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  useEffect(() => {
    setValidationError(null);
    if (!open) {
      copySeqRef.current += 1;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setCopyState('idle');
      setManualText(null);
    }
  }, [open]);

  useDialogFocusTrap({
    open,
    dialogRef,
    initialFocusRef: closeButtonRef,
    returnFocusRef,
    fallbackFocusSelectors: FEEDBACK_FALLBACK_FOCUS_SELECTORS,
    onClose,
  });

  useEffect(() => {
    if (copyState === 'manual' && manualText && manualText !== SUPPORT_EMAIL) {
      setCopyState('idle');
      setManualText(null);
    }
    // Clear stale manual report draft whenever the form fields change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, subject, message]);

  if (!open) return null;

  const editionLabel = IS_FULL_EDITION ? 'Pro' : 'Mini';
  const formatDesc =
    cardFormat === 'custom' && customSize
      ? `${cardFormat} (${customSize.widthMm}x${customSize.heightMm}mm)`
      : cardFormat;
  const fullSubject = sanitizeUnicodeForUri(
    `DeckSlab v${APP_VERSION} (${editionLabel}) - [${category}]${subject.trim() ? `: ${subject.trim()}` : ''}`
  );
  const bodyLines = [
    `Category: ${category}`,
    `App: DeckSlab v${APP_VERSION} (${editionLabel})`,
    `Active Card: ${formatDesc} / ${cardPreset}`,
  ];
  const trimmedMsg = message.trim();
  if (trimmedMsg) {
    bodyLines.push('', trimmedMsg);
  } else if (!subject.trim()) {
    bodyLines.push('', '(Describe your bug report or feature idea here)');
  }
  const fullBody = sanitizeUnicodeForUri(bodyLines.join('\n'));
  const rawMailBody = fullBody.replace(/\r?\n/g, '\r\n');

  const safeSliceString = (str: string, end: number): string => {
    let i = Math.max(0, Math.min(end, str.length));
    if (i > 0) {
      const code = str.charCodeAt(i - 1);
      if (code >= 0xd800 && code <= 0xdbff) {
        i--;
      } else if (code === 13 && i < str.length && str.charCodeAt(i) === 10) {
        i--;
      }
    }
    return str.slice(0, i);
  };

  const buildBoundedMailUrl = (makePrefix: (subj: string) => string, maxUrlLen: number) => {
    let activeSubject = fullSubject;
    let prefix = makePrefix(activeSubject);
    if (prefix.length > maxUrlLen - 40) {
      let lo = 0;
      let hi = activeSubject.length;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        const testSubj = `${safeSliceString(activeSubject, mid)}...`;
        if (makePrefix(testSubj).length <= maxUrlLen - 40) lo = mid;
        else hi = mid - 1;
      }
      activeSubject = lo > 0 ? `${safeSliceString(activeSubject, lo)}...` : '';
      prefix = makePrefix(activeSubject);
    }

    const full = `${prefix}${encodeURIComponent(rawMailBody)}`;
    if (full.length <= maxUrlLen) {
      return { url: full, truncated: activeSubject !== fullSubject };
    }

    const suffix = '\r\n\r\n[...truncated - use COPY REPORT for full details]';
    let lo = 0;
    let hi = rawMailBody.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      const candidate = `${prefix}${encodeURIComponent(safeSliceString(rawMailBody, mid) + suffix)}`;
      if (candidate.length <= maxUrlLen) lo = mid;
      else hi = mid - 1;
    }
    if (lo === 0) {
      const bare = `${prefix}${encodeURIComponent(suffix.trim())}`;
      if (bare.length <= maxUrlLen) return { url: bare, truncated: true };
      return { url: prefix.slice(0, maxUrlLen), truncated: true };
    }
    return {
      url: `${prefix}${encodeURIComponent(safeSliceString(rawMailBody, lo) + suffix)}`,
      truncated: true,
    };
  };

  const mailtoBuilt = buildBoundedMailUrl(
    (subj) => `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subj)}&body=`,
    1900
  );
  const gmailBuilt = buildBoundedMailUrl(
    (subj) =>
      `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(SUPPORT_EMAIL)}&su=${encodeURIComponent(subj)}&body=`,
    3800
  );
  const mailtoUrl = mailtoBuilt.url;
  const gmailWebUrl = gmailBuilt.url;
  const isMailUrlTruncated = mailtoBuilt.truncated || gmailBuilt.truncated;

  const copyText = async (text: string, stateKey: 'email' | 'message') => {
    const seq = ++copySeqRef.current;
    lastCopyTriggerRef.current = stateKey;
    const scheduleReset = (ms: number) => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        setCopyState('idle');
        setManualText(null);
        timerRef.current = null;
      }, ms);
    };

    setManualText(null);
    const method = await copyTextWithFallback(text);
    if (!openRef.current || seq !== copySeqRef.current) return;

    if (method !== 'manual') {
      setCopyState(stateKey);
      scheduleReset(2200);
      return;
    }

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setCopyState('manual');
    setManualText(text);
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
        aria-labelledby="feedback-modal-title"
        data-testid="feedback-modal"
        className="w-full max-w-xl bg-white border-4 border-black shadow-[8px_8px_0_0_#000] max-h-[94vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#FFE600] border-b-4 border-black px-4 py-2.5 flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-black shrink-0" />
              <h2 id="feedback-modal-title" className="text-sm sm:text-base font-bold uppercase">
                FEEDBACK &amp; BUG REPORT
              </h2>
            </div>
            <p className="text-[10.5px] font-bold text-black mt-0.5">
              100% ASYNC TEXT SUPPORT · <span className="normal-case">{SUPPORT_EMAIL}</span>
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close feedback dialog"
            className="nb-btn-sm bg-white hover:bg-[#FF2E93] text-black w-8 h-8 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <div className="p-3.5 overflow-y-auto nb-scroll space-y-3 bg-[#FFF6B3]">
          <div>
            <span id="feedback-cat-label" className="block text-[10px] font-bold uppercase mb-1">
              CATEGORY
            </span>
            <div
              role="group"
              aria-labelledby="feedback-cat-label"
              className="grid grid-cols-3 border-2 border-black bg-white"
            >
              {(['BUG REPORT', 'FEATURE REQUEST', 'GENERAL'] as FeedbackCategory[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  aria-pressed={category === cat}
                  className={`py-1.5 px-2 text-[10px] font-bold uppercase cursor-pointer border-r-2 last:border-r-0 border-black ${
                    category === cat
                      ? 'bg-black text-[#FFE600]'
                      : 'bg-white text-black hover:bg-[#FFE600]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="feedback-subject" className="block text-[10px] font-bold uppercase mb-1">
              SUMMARY / SUBJECT
            </label>
            <input
              id="feedback-subject"
              type="text"
              maxLength={120}
              value={subject}
              aria-invalid={Boolean(validationError) || undefined}
              aria-describedby={validationError ? 'feedback-validation-error' : undefined}
              onChange={(e) => {
                setSubject(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder="e.g. Tarot bleed alignment or custom font idea"
              className="w-full bg-white border-2 border-black px-2.5 py-1.5 text-xs font-bold focus:bg-[#FFF6B3]"
            />
          </div>

          <div>
            <label htmlFor="feedback-message" className="block text-[10px] font-bold uppercase mb-1">
              DETAILS (ZERO TELEMETRY: ONLY SENT IF YOU CHOOSE AN ACTION BELOW)
            </label>
            <textarea
              id="feedback-message"
              rows={4}
              maxLength={2500}
              value={message}
              aria-invalid={Boolean(validationError) || undefined}
              aria-describedby={validationError ? 'feedback-validation-error' : undefined}
              onChange={(e) => {
                setMessage(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder="Steps to reproduce, card size/format you need, or suggestions..."
              className="w-full bg-white border-2 border-black p-2 text-xs leading-snug resize-y focus:bg-[#FFF6B3]"
            />
          </div>

          {validationError && (
            <p
              ref={validationErrorRef}
              id="feedback-validation-error"
              role="alert"
              className="bg-[#FF2E93] text-black border-2 border-black px-2.5 py-1.5 text-[10.5px] font-bold uppercase"
            >
              {validationError}
            </p>
          )}

          <div className="bg-white border-2 border-black p-2.5 text-[10px] font-bold space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="uppercase text-black">
                DIRECT EMAIL: <span className="text-black select-all normal-case">{SUPPORT_EMAIL}</span>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  ref={copyEmailBtnRef}
                  type="button"
                  onClick={() => void copyText(SUPPORT_EMAIL, 'email')}
                  className="nb-btn-sm bg-[#FFF6B3] hover:bg-[#FFE600] text-black px-2 py-1 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-1"
                >
                  {copyState === 'email' ? (
                    <Check className="w-3 h-3" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copyState === 'email' ? 'COPIED EMAIL' : 'COPY EMAIL'}</span>
                </button>
                <button
                  ref={copyReportBtnRef}
                  type="button"
                  onClick={() => {
                    if (!subject.trim() && !message.trim()) {
                      setValidationError('Please enter a subject or details before copying a report.');
                      return;
                    }
                    setValidationError(null);
                    void copyText(`${fullSubject}\n\n${fullBody}`, 'message');
                  }}
                  className="nb-btn-sm bg-white hover:bg-[#FFE600] text-black px-2 py-1 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-1"
                >
                  {copyState === 'message' ? (
                    <Check className="w-3 h-3" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copyState === 'message' ? 'COPIED REPORT' : 'COPY REPORT'}</span>
                </button>
              </div>
            </div>
            <div role="status" aria-live="polite" aria-atomic="true">
              {isMailUrlTruncated && (
                <p className="text-[#B8005C]">
                  Long message trimmed for email links: click COPY REPORT for full text.
                </p>
              )}
              {copyState === 'email' && (
                <p className="text-black">Email address copied to clipboard.</p>
              )}
              {copyState === 'message' && (
                <p className="text-black">Full feedback report copied to clipboard.</p>
              )}
              {copyState === 'manual' && (
                <p className="text-[#B8005C]">
                  Clipboard restricted: select &amp; copy manually below.
                </p>
              )}
            </div>
            {copyState === 'manual' && (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase text-black">
                    MANUAL COPY BOX
                  </span>
                  <button
                    type="button"
                    aria-label="Hide manual copy box"
                    onClick={() => {
                      setCopyState('idle');
                      setManualText(null);
                      requestAnimationFrame(() =>
                        (lastCopyTriggerRef.current === 'message'
                          ? copyReportBtnRef.current
                          : copyEmailBtnRef.current
                        )?.focus()
                      );
                    }}
                    className="min-w-[24px] min-h-[24px] bg-white hover:bg-[#FF2E93] text-black border-2 border-black px-1.5 text-[10px] font-bold uppercase cursor-pointer inline-flex items-center gap-0.5 shrink-0"
                  >
                    <X className="w-3 h-3" />
                    <span>HIDE</span>
                  </button>
                </div>
                <textarea
                  readOnly
                  rows={manualText && manualText.includes('\n') ? 4 : 1}
                  aria-label="Manual copy text"
                  value={manualText ?? SUPPORT_EMAIL}
                  onFocus={(e) => e.currentTarget.select()}
                  className="w-full bg-[#FFF6B3] border-2 border-black px-2 py-1 text-[10px] font-bold text-black select-all resize-none"
                />
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="bg-white border-t-4 border-black px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          {!IS_FULL_EDITION ? (
            <a
              href={ITCH_DECKSLAB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="nb-btn-sm bg-white hover:bg-[#FFF6B3] text-black px-2.5 py-1.5 text-[10px] font-bold uppercase flex items-center gap-1 whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>ITCH.IO COMMENTS</span>
            </a>
          ) : (
            <span className="text-[10px] font-bold uppercase text-black">
              LOCAL ZERO-TELEMETRY WORKBENCH
            </span>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={mailtoUrl}
              onClick={(e) => {
                if (!subject.trim() && !message.trim()) {
                  e.preventDefault();
                  setValidationError('Please enter a subject or details before sending.');
                }
              }}
              className="nb-btn-sm bg-[#FFE600] hover:bg-black hover:text-[#FFE600] text-black px-2.5 py-1.5 text-[10px] font-bold uppercase flex items-center gap-1 whitespace-nowrap"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>OPEN EMAIL APP</span>
            </a>
            <a
              href={gmailWebUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                if (!subject.trim() && !message.trim()) {
                  e.preventDefault();
                  setValidationError('Please enter a subject or details before sending.');
                }
              }}
              className="nb-btn-sm bg-[#FF2E93] hover:bg-black hover:text-[#FFE600] text-black px-3 py-1.5 text-[10px] font-bold uppercase flex items-center gap-1 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>SEND VIA GMAIL WEB</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
});
