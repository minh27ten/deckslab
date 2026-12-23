import { FONT_PAIRINGS } from './fontPairings';
import { ensureCustomFontFacesLoaded } from './fontUtils';
import type { CardStyleConfig, CustomFontDef } from './types';

export function preloadFontPairing(
  pairingId: CardStyleConfig['fontPairing'],
  customFonts?: readonly CustomFontDef[]
): Promise<unknown> {
  if (typeof document === 'undefined' || !('fonts' in document)) {
    return Promise.resolve();
  }
  const pair = Object.prototype.hasOwnProperty.call(FONT_PAIRINGS, pairingId)
    ? FONT_PAIRINGS[pairingId]
    : FONT_PAIRINGS['classic-rpg'];
  const sampleText = 'AaBb 0123 ÁÉÍÓÚ Đđ ẾỢỨỶ';
  const descriptors = new Set<string>([
    `400 24px ${pair.bodyFamily}`,
    `700 24px ${pair.bodyFamily}`,
    `italic 400 24px ${pair.bodyFamily}`,
    `italic 700 24px ${pair.bodyFamily}`,
    `${pair.headingWeight} 24px ${pair.headingFamily}`,
    `700 24px ${pair.monoFamily}`,
  ]);
  for (const builtinFamily of ['"Crimson Pro"', '"Space Mono"', '"DM Sans"']) {
    descriptors.add(`400 24px ${builtinFamily}`);
    descriptors.add(`700 24px ${builtinFamily}`);
    descriptors.add(`italic 400 24px ${builtinFamily}`);
    descriptors.add(`italic 700 24px ${builtinFamily}`);
  }
  const tasks: Promise<unknown>[] = Array.from(descriptors, (desc) =>
    document.fonts.load(desc, sampleText)
  );
  if (customFonts && customFonts.length > 0) {
    tasks.push(ensureCustomFontFacesLoaded(customFonts));
  }
  return Promise.allSettled(tasks);
}

export function triggerDownloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality?: number
): Promise<Blob | null> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mime, quality);
    } catch (err) {
      reject(err);
    }
  });
}

export function extractInlineIconKeys(description: string): Set<string> {
  const usedIconKeys = new Set<string>();
  for (const m of description.matchAll(/\{([A-Za-z0-9_]+)\}/g)) {
    const matchIdx = m.index ?? 0;
    let backslashes = 0;
    for (let i = matchIdx - 1; i >= 0 && description[i] === '\\'; i--) {
      backslashes++;
    }
    if (backslashes % 2 === 1) continue;
    usedIconKeys.add(m[1].toUpperCase());
  }
  return usedIconKeys;
}
