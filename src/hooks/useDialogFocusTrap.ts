import { useEffect, useRef, type MutableRefObject, type RefObject } from 'react';

export const MODAL_FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface UseDialogFocusTrapOptions {
  open: boolean;
  dialogRef: RefObject<HTMLDivElement | null>;
  initialFocusRef: RefObject<HTMLElement | null>;
  returnFocusRef?: MutableRefObject<HTMLElement | null>;
  skipRestoreRef?: MutableRefObject<boolean>;
  fallbackFocusSelectors?: readonly string[];
  onClose: () => void;
}

/**
 * Manages modal dialog keyboard focus: moves focus into `initialFocusRef` on open,
 * traps `Tab`/`Shift+Tab` within `dialogRef`, closes on `Escape` (ignoring IME composition),
 * and restores focus on close unless `skipRestoreRef.current` is set.
 */
export function useDialogFocusTrap({
  open,
  dialogRef,
  initialFocusRef,
  returnFocusRef,
  skipRestoreRef,
  fallbackFocusSelectors = [],
  onClose,
}: UseDialogFocusTrapOptions): void {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const fallbackRef = useRef(fallbackFocusSelectors);
  fallbackRef.current = fallbackFocusSelectors;

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current = document.activeElement as HTMLElement | null;
    if (skipRestoreRef) {
      skipRestoreRef.current = false;
    }
    const rafId = requestAnimationFrame(() => {
      initialFocusRef.current?.focus();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE_SELECTOR)
        ).filter(
          (el) =>
            el.getClientRects().length > 0 &&
            window.getComputedStyle(el).visibility !== 'hidden'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || active === first || !dialogRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !dialogRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      if (skipRestoreRef?.current) {
        skipRestoreRef.current = false;
        return;
      }
      const candidate = returnFocusRef?.current;
      const isVisibleFocusable = (el: HTMLElement | null | undefined): el is HTMLElement =>
        Boolean(
          el &&
            el.isConnected &&
            el.getClientRects().length > 0 &&
            window.getComputedStyle(el).visibility !== 'hidden'
        );
      const prev = isVisibleFocusable(candidate) ? candidate : previousFocusRef.current;
      if (isVisibleFocusable(prev)) {
        prev.focus();
        return;
      }
      for (const sel of fallbackRef.current) {
        const el = document.querySelector<HTMLElement>(sel);
        if (isVisibleFocusable(el)) {
          el.focus();
          return;
        }
      }
    };
  }, [open, dialogRef, initialFocusRef, returnFocusRef, skipRestoreRef]);
}
