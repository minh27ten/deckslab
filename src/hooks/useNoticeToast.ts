import { useCallback, useEffect, useRef, useState } from 'react';

export interface NoticeToast {
  id: number;
  kind: 'ok' | 'warn' | 'err';
  text: string;
}

export type ShowNoticeFn = (
  kind: 'ok' | 'warn' | 'err',
  text: string,
  options?: { lowPriority?: boolean }
) => void;

/**
 * Manages transient workbench toast notifications with low-priority suppression
 * while an error/warning is fresh, plus pause-on-hover/focus auto-dismissal.
 */
export function useNoticeToast() {
  const [notice, setNotice] = useState<NoticeToast | null>(null);
  const [toastPaused, setToastPaused] = useState(false);
  const toastPausedRef = useRef(false);
  toastPausedRef.current = toastPaused;
  const noticeSeqRef = useRef(0);
  const noticeMetaRef = useRef<{ kind: 'ok' | 'warn' | 'err'; shownAt: number } | null>(null);

  const showNotice: ShowNoticeFn = useCallback((kind, text, options) => {
    if (
      kind === 'ok' &&
      options?.lowPriority &&
      (noticeMetaRef.current?.kind === 'err' || noticeMetaRef.current?.kind === 'warn') &&
      (toastPausedRef.current || Date.now() - noticeMetaRef.current.shownAt < 2500)
    ) {
      return;
    }
    noticeMetaRef.current = { kind, shownAt: Date.now() };
    setToastPaused(false);
    setNotice({ id: ++noticeSeqRef.current, kind, text });
  }, []);

  const clearNotice = useCallback(() => {
    noticeMetaRef.current = null;
    setToastPaused(false);
    setNotice(null);
  }, []);

  useEffect(() => {
    if (!notice) {
      noticeMetaRef.current = null;
      return;
    }
    if (toastPaused) return;
    const t = setTimeout(() => {
      noticeMetaRef.current = null;
      setNotice(null);
    }, notice.kind === 'err' ? 5000 : 3200);
    return () => clearTimeout(t);
  }, [notice, toastPaused]);

  return {
    notice,
    toastPaused,
    setToastPaused,
    showNotice,
    clearNotice,
  } as const;
}
