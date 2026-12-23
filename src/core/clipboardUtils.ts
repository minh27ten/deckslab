export type ClipboardCopyMethod = 'clipboard' | 'execCommand' | 'manual';

/**
 * Copies plain text via `navigator.clipboard.writeText`, falling back to a temporary
 * off-screen readonly `<textarea>` + `document.execCommand('copy')` inside sandboxed iframes,
 * restoring previous focus without scrolling. Returns `'manual'` if both paths are blocked.
 */
export async function copyTextWithFallback(text: string): Promise<ClipboardCopyMethod> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return 'clipboard';
    }
  } catch {
    // Fallback for sandboxed iframes (e.g. itch.io embeds)
  }

  const prevActive = document.activeElement as HTMLElement | null;
  let temp: HTMLTextAreaElement | null = null;
  try {
    temp = document.createElement('textarea');
    temp.value = text;
    temp.setAttribute('readonly', 'true');
    temp.style.position = 'fixed';
    temp.style.left = '-9999px';
    document.body.appendChild(temp);
    temp.select();
    const ok = document.execCommand('copy');
    if (ok) return 'execCommand';
  } catch {
    // Fall through to manual copy state
  } finally {
    if (temp?.parentNode) {
      temp.parentNode.removeChild(temp);
    }
    if (prevActive && prevActive.isConnected) {
      try {
        prevActive.focus({ preventScroll: true });
      } catch {
        // Ignore focus restoration errors
      }
    }
  }

  return 'manual';
}
