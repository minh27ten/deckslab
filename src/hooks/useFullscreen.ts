import { useCallback, useEffect, useState } from 'react';
import { detectFullscreenActive, toggleDocumentFullscreen } from '../core/fullscreen';

export function useFullscreen(onFeedback?: (message: string) => void) {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => detectFullscreenActive());

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const syncState = () => {
      setIsFullscreen(detectFullscreenActive());
    };
    const mql =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: fullscreen)')
        : null;
    document.addEventListener('fullscreenchange', syncState);
    document.addEventListener('webkitfullscreenchange', syncState);
    document.addEventListener('mozfullscreenchange', syncState);
    document.addEventListener('MSFullscreenChange', syncState);
    window.addEventListener('resize', syncState);
    mql?.addEventListener?.('change', syncState);
    return () => {
      document.removeEventListener('fullscreenchange', syncState);
      document.removeEventListener('webkitfullscreenchange', syncState);
      document.removeEventListener('mozfullscreenchange', syncState);
      document.removeEventListener('MSFullscreenChange', syncState);
      window.removeEventListener('resize', syncState);
      mql?.removeEventListener?.('change', syncState);
    };
  }, []);

  const toggleFullscreen = useCallback(() => {
    void (async () => {
      const res = await toggleDocumentFullscreen();
      setIsFullscreen(res.isFullscreen);
      if (!res.ok && res.message) {
        onFeedback?.(res.message);
      }
    })();
  }, [onFeedback]);

  return { isFullscreen, toggleFullscreen } as const;
}
