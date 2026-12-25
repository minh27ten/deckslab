export type FullscreenToggleAction =
  | 'exit-dom'
  | 'request-dom'
  | 'browser-native-hint'
  | 'unavailable';

export interface FullscreenToggleResult {
  ok: boolean;
  action: FullscreenToggleAction;
  isFullscreen: boolean;
  message?: string;
}

type VendorDocument = Document & {
  webkitFullscreenElement?: Element | null;
  mozFullScreenElement?: Element | null;
  msFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  mozFullScreenEnabled?: boolean;
  msFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
  mozCancelFullScreen?: () => Promise<void> | void;
  msExitFullscreen?: () => Promise<void> | void;
};

type VendorElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
  mozRequestFullScreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
};

function resolveDocument(doc?: Document | null): VendorDocument | null {
  if (doc !== undefined) return doc as VendorDocument | null;
  return typeof document === 'undefined' ? null : (document as VendorDocument);
}

function resolveWindow(win?: Window | null): Window | null {
  if (win !== undefined) return win;
  return typeof window === 'undefined' ? null : window;
}

export function resolveFullscreenToggleAction(opts: {
  hasDomFullscreenElement: boolean;
  isDisplayModeFullscreen: boolean;
  canRequestFullscreen: boolean;
  canExitFullscreen: boolean;
}): FullscreenToggleAction {
  if (opts.hasDomFullscreenElement) {
    return opts.canExitFullscreen ? 'exit-dom' : 'unavailable';
  }
  if (opts.isDisplayModeFullscreen) {
    return 'browser-native-hint';
  }
  if (!opts.canRequestFullscreen) {
    return 'unavailable';
  }
  return 'request-dom';
}

export function hasDomFullscreenElement(doc?: Document | null): boolean {
  const target = resolveDocument(doc);
  if (!target) return false;
  return Boolean(
    target.fullscreenElement ||
      target.webkitFullscreenElement ||
      target.mozFullScreenElement ||
      target.msFullscreenElement
  );
}

export function detectFullscreenActive(
  doc?: Document | null,
  win?: Window | null
): boolean {
  if (hasDomFullscreenElement(doc)) return true;
  const targetWin = resolveWindow(win);
  if (!targetWin || typeof targetWin.matchMedia !== 'function') return false;
  try {
    return targetWin.matchMedia('(display-mode: fullscreen)').matches === true;
  } catch {
    return false;
  }
}

export function canRequestDomFullscreen(doc?: Document | null): boolean {
  const target = resolveDocument(doc);
  const rootEl = target?.documentElement as VendorElement | null | undefined;
  if (!target || !rootEl) return false;
  if (
    target.fullscreenEnabled === false &&
    target.webkitFullscreenEnabled !== true &&
    target.mozFullScreenEnabled !== true &&
    target.msFullscreenEnabled !== true
  ) {
    return false;
  }
  return (
    typeof rootEl.requestFullscreen === 'function' ||
    typeof rootEl.webkitRequestFullscreen === 'function' ||
    typeof rootEl.mozRequestFullScreen === 'function' ||
    typeof rootEl.msRequestFullscreen === 'function'
  );
}

export function canExitDomFullscreen(doc?: Document | null): boolean {
  const target = resolveDocument(doc);
  if (!target) return false;
  return (
    typeof target.exitFullscreen === 'function' ||
    typeof target.webkitExitFullscreen === 'function' ||
    typeof target.mozCancelFullScreen === 'function' ||
    typeof target.msExitFullscreen === 'function'
  );
}

export async function toggleDocumentFullscreen(
  doc?: Document | null,
  win?: Window | null
): Promise<FullscreenToggleResult> {
  const targetDoc = resolveDocument(doc);
  const targetWin = resolveWindow(win);
  const hasEl = hasDomFullscreenElement(targetDoc);
  const isActive = detectFullscreenActive(targetDoc, targetWin);
  const action = resolveFullscreenToggleAction({
    hasDomFullscreenElement: hasEl,
    isDisplayModeFullscreen: isActive && !hasEl,
    canRequestFullscreen: canRequestDomFullscreen(targetDoc),
    canExitFullscreen: canExitDomFullscreen(targetDoc),
  });

  if (action === 'browser-native-hint') {
    return {
      ok: false,
      action,
      isFullscreen: true,
      message: 'Browser fullscreen is active. Press F11 to exit.',
    };
  }

  if (action === 'unavailable' || !targetDoc) {
    return {
      ok: false,
      action,
      isFullscreen: detectFullscreenActive(targetDoc, targetWin),
      message: 'Fullscreen is unavailable or blocked in this frame. Press F11.',
    };
  }

  if (action === 'exit-dom') {
    const exitFn =
      (typeof targetDoc.exitFullscreen === 'function' && targetDoc.exitFullscreen) ||
      (typeof targetDoc.webkitExitFullscreen === 'function' && targetDoc.webkitExitFullscreen) ||
      (typeof targetDoc.mozCancelFullScreen === 'function' && targetDoc.mozCancelFullScreen) ||
      (typeof targetDoc.msExitFullscreen === 'function' && targetDoc.msExitFullscreen) ||
      null;
    if (!exitFn) {
      return {
        ok: false,
        action: 'unavailable',
        isFullscreen: detectFullscreenActive(targetDoc, targetWin),
        message: 'Fullscreen is unavailable or blocked in this frame. Press F11.',
      };
    }
    try {
      await Promise.resolve(exitFn.call(targetDoc));
      return {
        ok: true,
        action,
        isFullscreen: detectFullscreenActive(targetDoc, targetWin),
      };
    } catch {
      return {
        ok: false,
        action,
        isFullscreen: detectFullscreenActive(targetDoc, targetWin),
        message: 'Could not exit fullscreen. Press Esc or F11.',
      };
    }
  }

  const rootEl = targetDoc.documentElement as VendorElement | null | undefined;
  const reqFn =
    (typeof rootEl?.requestFullscreen === 'function' && rootEl.requestFullscreen) ||
    (typeof rootEl?.webkitRequestFullscreen === 'function' && rootEl.webkitRequestFullscreen) ||
    (typeof rootEl?.mozRequestFullScreen === 'function' && rootEl.mozRequestFullScreen) ||
    (typeof rootEl?.msRequestFullscreen === 'function' && rootEl.msRequestFullscreen) ||
    null;
  if (!rootEl || !reqFn) {
    return {
      ok: false,
      action: 'unavailable',
      isFullscreen: detectFullscreenActive(targetDoc, targetWin),
      message: 'Fullscreen is unavailable or blocked in this frame. Press F11.',
    };
  }
  try {
    await Promise.resolve(reqFn.call(rootEl));
    return {
      ok: true,
      action,
      isFullscreen: detectFullscreenActive(targetDoc, targetWin),
    };
  } catch {
    return {
      ok: false,
      action,
      isFullscreen: detectFullscreenActive(targetDoc, targetWin),
      message: 'Fullscreen request blocked by browser or iframe. Press F11.',
    };
  }
}
