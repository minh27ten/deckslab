import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Holds a transient two-click confirmation state that automatically reverts to `initialValue`
 * after `timeoutMs` and cleans up pending timers on unmount.
 */
export function useConfirmTimer<T>(initialValue: T, timeoutMs = 3000) {
  const [value, setValue] = useState<T>(initialValue);
  const timerRef = useRef<number | null>(null);
  const initialRef = useRef(initialValue);
  initialRef.current = initialValue;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const clear = useCallback(() => {
    clearTimer();
    setValue(initialRef.current);
  }, [clearTimer]);

  const arm = useCallback(
    (nextValue: T) => {
      clearTimer();
      setValue(nextValue);
      timerRef.current = window.setTimeout(() => {
        setValue(initialRef.current);
        timerRef.current = null;
      }, timeoutMs);
    },
    [clearTimer, timeoutMs]
  );

  return { value, arm, clear } as const;
}
