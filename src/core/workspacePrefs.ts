import { LEGACY_PREFS_STORAGE_KEYS, WORKSPACE_PREFS_STORAGE_KEY } from './edition';
import {
  clampFiniteNumber,
  isPrototypePollutionKey,
  isReservedRarityName,
  MAX_CUSTOM_RARITIES,
  MAX_STAGE_ZOOM,
  MIN_STAGE_ZOOM,
  normalizeHexColor,
  pickWcagContrastInk,
  sanitizeSingleLine,
  slugifyFilename,
} from './presets';
import { getSafeLocalStorage, getStorageItemWithLegacy } from './workspaceIdb';
import type { CustomRarityDef, InspectorTab, ViewMode, ZoomMode } from './types';

export interface WorkspacePrefs {
  showGuides: boolean;
  showCornerMask?: boolean;
  includeBleed: boolean;
  viewMode: ViewMode;
  zoomMode: ZoomMode;
  zoomPercent: number;
  autoOrbit: boolean;
  inspectorTab: InspectorTab;
  activeSlotId: string | null;
  savedCustomRarities: CustomRarityDef[];
  onboardingDismissed?: boolean;
}

export function createDefaultWorkspacePrefs(): WorkspacePrefs {
  return {
    showGuides: false,
    showCornerMask: false,
    includeBleed: false,
    viewMode: '2d',
    zoomMode: 'fit',
    zoomPercent: 100,
    autoOrbit: false,
    inspectorTab: 'content',
    activeSlotId: null,
    savedCustomRarities: [],
    onboardingDismissed: false,
  };
}

export function sanitizeWorkspacePrefs(raw: unknown): WorkspacePrefs {
  const defaults = createDefaultWorkspacePrefs();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }
  const obj = raw as Record<string, unknown>;
  const viewMode: ViewMode = obj.viewMode === '3d' ? '3d' : '2d';
  const zoomMode: ZoomMode = obj.zoomMode === 'manual' ? 'manual' : 'fit';
  const zoomPercent = Math.round(
    clampFiniteNumber(obj.zoomPercent, MIN_STAGE_ZOOM, MAX_STAGE_ZOOM, defaults.zoomPercent)
  );
  const inspectorTab: InspectorTab =
    obj.inspectorTab === 'artwork' || obj.inspectorTab === 'style' ? obj.inspectorTab : 'content';
  const rawActiveSlotId =
    typeof obj.activeSlotId === 'string' && obj.activeSlotId.trim()
      ? sanitizeSingleLine(obj.activeSlotId, 64, '').trim()
      : '';
  const activeSlotId =
    rawActiveSlotId && !isPrototypePollutionKey(rawActiveSlotId) ? rawActiveSlotId : null;

  const savedCustomRarities: CustomRarityDef[] = [];
  if (Array.isArray(obj.savedCustomRarities)) {
    const seen = new Set<string>();
    const scanLimit = Math.min(obj.savedCustomRarities.length, 128);
    for (let i = 0; i < scanLimit; i++) {
      const item = obj.savedCustomRarities[i];
      if (savedCustomRarities.length >= MAX_CUSTOM_RARITIES) break;
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const r = item as Record<string, unknown>;
      const label = sanitizeSingleLine(r.label, 24, '').trim();
      if (!label || isReservedRarityName(label)) continue;
      const id = sanitizeSingleLine(r.id, 40, '').trim() || `custom-${slugifyFilename(label)}`;
      if (isPrototypePollutionKey(id) || isReservedRarityName(id) || seen.has(id.toLowerCase())) continue;
      seen.add(id.toLowerCase());
      const badge = normalizeHexColor(r.badge, '#FF2E93');
      savedCustomRarities.push({
        id,
        label,
        badge,
        border: normalizeHexColor(r.border, '#FF69B4'),
        text: normalizeHexColor(r.text, pickWcagContrastInk(badge, '#111111', '#FFFFFF')),
        glow: normalizeHexColor(r.glow, '#FFB3D9'),
      });
    }
  }

  return {
    showGuides: Boolean(obj.showGuides),
    showCornerMask: Boolean(obj.showCornerMask),
    includeBleed: Boolean(obj.includeBleed),
    viewMode,
    zoomMode,
    zoomPercent,
    autoOrbit: Boolean(obj.autoOrbit),
    inspectorTab,
    activeSlotId: activeSlotId || null,
    savedCustomRarities,
    onboardingDismissed: Boolean(obj.onboardingDismissed),
  };
}

export function loadWorkspacePrefsSync(): WorkspacePrefs {
  try {
    const raw = getStorageItemWithLegacy(WORKSPACE_PREFS_STORAGE_KEY, LEGACY_PREFS_STORAGE_KEYS);
    if (!raw) return createDefaultWorkspacePrefs();
    return sanitizeWorkspacePrefs(JSON.parse(raw));
  } catch {
    return createDefaultWorkspacePrefs();
  }
}

export function saveWorkspacePrefsSync(prefs: WorkspacePrefs): void {
  try {
    const storage = getSafeLocalStorage();
    if (!storage) return;
    storage.setItem(WORKSPACE_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or restricted file:/// errors
  }
}
