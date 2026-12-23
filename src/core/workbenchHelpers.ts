import { MAX_CUSTOM_RARITIES } from './presets';
import { cloneCardState, SAMPLE_CARDS } from './sampleCards';
import { loadInitialDraftSync } from './workspaceStorage';
import type { WorkbenchState } from './workbenchReducer';
import type { CardState, CardStyleConfig, CustomRarityDef } from './types';

export type MobilePanel = 'presets' | 'stage' | 'inspector';

export const MOBILE_PANELS: { id: MobilePanel; label: string }[] = [
  { id: 'presets', label: '01: PRESETS' },
  { id: 'stage', label: '02: STAGE' },
  { id: 'inspector', label: '03: INSPECTOR' },
];

export const DISCRETE_STYLE_KEYS = new Set<keyof CardStyleConfig>([
  'showCostBadge',
  'showRarityBadge',
  'showStatsFooter',
  'fontPairing',
  'customFontId',
  'bodyAlign',
]);

export interface InitWorkbenchOptions {
  initialSlotId?: string | null;
  initialSavedRarities?: CustomRarityDef[];
}

export function mergeSavedRaritiesIntoCard(
  card: CardState,
  savedRarities: CustomRarityDef[]
): CardState {
  if (savedRarities.length === 0) return card;
  const existingIds = new Set(card.customRarities.map((r) => r.id.toLowerCase()));
  const missing = savedRarities.filter((r) => !existingIds.has(r.id.toLowerCase()));
  if (missing.length === 0) return card;
  return {
    ...card,
    customRarities: [...card.customRarities, ...missing].slice(0, MAX_CUSTOM_RARITIES),
  };
}

export function initWorkbenchState({
  initialSlotId = null,
  initialSavedRarities = [],
}: InitWorkbenchOptions = {}): WorkbenchState {
  const { card: restoredCard, restoredWithoutLargeArt } = loadInitialDraftSync();
  if (restoredCard) {
    return {
      card: mergeSavedRaritiesIntoCard(restoredCard, initialSavedRarities),
      activeSampleId: null,
      activeSlotId: initialSlotId,
      past: [],
      future: [],
      lastCommitAt: 0,
      lastCoalesceKey: null,
      hasModified: true,
      isBootDraft: true,
      restoredWithoutLargeArt,
      restoredPrunedArt: false,
      lastUndoRedoLabel: null,
      lastUndoRedoTick: 0,
    };
  }

  return {
    card: mergeSavedRaritiesIntoCard(cloneCardState(SAMPLE_CARDS[0].card), initialSavedRarities),
    activeSampleId: SAMPLE_CARDS[0].id,
    activeSlotId: null,
    past: [],
    future: [],
    lastCommitAt: 0,
    lastCoalesceKey: null,
    hasModified: false,
    isBootDraft: false,
    restoredWithoutLargeArt: false,
    restoredPrunedArt: false,
    lastUndoRedoLabel: null,
    lastUndoRedoTick: 0,
  };
}

export function isTextEditingElement(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type.toLowerCase();
    return ['text', 'search', 'url', 'tel', 'email', 'password', 'number'].includes(type);
  }
  return false;
}

export function isInteractiveDeleteBlocker(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (isTextEditingElement(el)) return true;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'A') {
    return true;
  }
  const role = el.getAttribute('role');
  return role === 'tab' || role === 'slider' || role === 'menuitem' || role === 'listbox';
}

export const IMAGE_MIME_ALIASES: Record<string, string> = {
  'image/x-ms-bmp': 'image/bmp',
  'image/x-png': 'image/png',
  'image/pjpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/svg': 'image/svg+xml',
  'application/svg+xml': 'image/svg+xml',
};

export const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
  'image/avif',
  'image/gif',
  'image/bmp',
]);

export function normalizeFileMime(file: Pick<File, 'type'>): string {
  const base = (file.type || '').split(';')[0].trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(IMAGE_MIME_ALIASES, base)
    ? IMAGE_MIME_ALIASES[base]
    : base;
}

export function isAllowedImageFile(file: Pick<File, 'type' | 'name'>): boolean {
  const mime = normalizeFileMime(file);
  if (ALLOWED_IMAGE_MIMES.has(mime)) return true;
  return /\.(png|jpe?g|webp|svg|avif|gif|bmp)$/i.test(file.name);
}

export function isCompactViewport(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? !window.matchMedia('(min-width: 64rem)').matches
    : false;
}

export function isJsonFile(file: Pick<File, 'type' | 'name'>): boolean {
  const mime = (file.type || '').split(';')[0].trim().toLowerCase();
  return mime === 'application/json' || /\.json$/i.test(file.name);
}

export function inferImageMimeFromName(name: string): string | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return null;
}

export function normalizeImageDataUrlHeader(dataUrl: string, fileName: string): string {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1 || !dataUrl.startsWith('data:')) return dataUrl;
  const header = dataUrl.slice(0, commaIdx);
  const rawHeaderMime = header.slice(5).split(';')[0].trim().toLowerCase();
  const aliasedMime = Object.prototype.hasOwnProperty.call(IMAGE_MIME_ALIASES, rawHeaderMime)
    ? IMAGE_MIME_ALIASES[rawHeaderMime]
    : undefined;
  if (aliasedMime) {
    const restParams = header.slice(5).includes(';')
      ? header.slice(5 + header.slice(5).indexOf(';'))
      : '';
    return `data:${aliasedMime}${restParams}${dataUrl.slice(commaIdx)}`;
  }
  if (
    rawHeaderMime === '' ||
    rawHeaderMime === 'application/octet-stream' ||
    rawHeaderMime === 'text/xml' ||
    rawHeaderMime === 'application/xml' ||
    rawHeaderMime === 'text/plain'
  ) {
    const inferred = inferImageMimeFromName(fileName);
    if (inferred) {
      const suffix = header.toLowerCase().includes(';base64') ? ';base64' : '';
      return `data:${inferred}${suffix}${dataUrl.slice(commaIdx)}`;
    }
  }
  return dataUrl;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(normalizeImageDataUrlHeader(reader.result, file.name));
      } else {
        reject(new Error('Empty file read result'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export const MAX_EMBEDDED_ASSET_CHARS = 96 * 1024 * 1024;

export function estimateCardEmbeddedChars(
  card: CardState,
  exclude?: { art?: boolean; frame?: boolean }
): number {
  let total = 0;
  if (!exclude?.art && card.artwork.customDataUrl) {
    total += card.artwork.customDataUrl.length;
  }
  if (!exclude?.frame && card.customFrame.dataUrl) {
    total += card.customFrame.dataUrl.length;
  }
  for (const ov of card.overlays ?? []) {
    total += ov.dataUrl?.length ?? 0;
  }
  for (const ic of card.customIcons ?? []) {
    total += ic.dataUrl?.length ?? 0;
  }
  for (const cf of card.customFonts ?? []) {
    total += cf.dataUrl?.length ?? 0;
  }
  return total;
}

export function isPresetLikeJson(parsed: unknown): boolean {
  if (Array.isArray(parsed)) {
    return (
      parsed.length > 0 &&
      parsed.every(
        (item) =>
          item &&
          typeof item === 'object' &&
          !Array.isArray(item) &&
          typeof (item as Record<string, unknown>).basePreset === 'string' &&
          !(item as Record<string, unknown>).content
      )
    );
  }
  return Boolean(
    parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as Record<string, unknown>).basePreset === 'string' &&
      !(parsed as Record<string, unknown>).content
  );
}
