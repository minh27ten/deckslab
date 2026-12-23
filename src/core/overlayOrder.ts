import {
  clampFiniteNumber,
  MAX_IMAGE_OVERLAYS,
  sanitizeSingleLine,
} from './sanitizePrimitives';
import { clampMediaScale, normalizeRotationDeg } from './transformUtils';
import type { ImageBlendMode, ImageOverlayLayer, LayerConfig, LayerId } from './types';

export const VALID_BLEND_MODES: ImageBlendMode[] = [
  'source-over',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
];

export interface OverlayStackPosition {
  baseLayer: number;
  maxLayer: number;
  localZIndex: number;
  groupSize: number;
  layerLabel: string;
  layerId: LayerId;
}

/**
 * Canonicalizes overlays by clamping `baseLayer` into `[1, maxLayer]`, assigning dense
 * ascending `localZIndex` (`0..k-1`) within each `baseLayer`, and sorting by `(baseLayer, localZIndex)`.
 */
export function normalizeOverlayZOrder(
  overlays: readonly ImageOverlayLayer[],
  maxLayer = 7
): ImageOverlayLayer[] {
  const safeMax = Math.max(1, Math.round(maxLayer));
  const groups = new Map<number, { ov: ImageOverlayLayer; origIdx: number; sortKey: number }[]>();

  for (let i = 0; i < overlays.length; i++) {
    const ov = overlays[i];
    const baseLayer =
      typeof ov.baseLayer === 'number' && Number.isFinite(ov.baseLayer)
        ? Math.min(safeMax, Math.max(1, Math.round(ov.baseLayer)))
        : safeMax;
    const sortKey =
      typeof ov.localZIndex === 'number' && Number.isFinite(ov.localZIndex)
        ? ov.localZIndex
        : i;
    const list = groups.get(baseLayer);
    const entry = { ov, origIdx: i, sortKey };
    if (list) list.push(entry);
    else groups.set(baseLayer, [entry]);
  }

  const out: ImageOverlayLayer[] = [];
  const sortedBases = Array.from(groups.keys()).sort((a, b) => a - b);
  for (const base of sortedBases) {
    const entries = groups.get(base)!;
    entries.sort((a, b) => (a.sortKey !== b.sortKey ? a.sortKey - b.sortKey : a.origIdx - b.origIdx));
    for (let z = 0; z < entries.length; z++) {
      const prev = entries[z].ov;
      if (prev.baseLayer === base && prev.localZIndex === z) {
        out.push(prev);
      } else {
        out.push({ ...prev, baseLayer: base, localZIndex: z });
      }
    }
  }
  return out;
}

/**
 * Re-anchors overlays after `layers` are reordered or reset so each overlay remains
 * attached to its `anchorLayerId` (falling back to positional `layers[baseLayer - 1]`).
 */
export function syncOverlayBaseLayersToOrder(
  overlays: readonly ImageOverlayLayer[],
  layers: readonly LayerConfig[]
): ImageOverlayLayer[] {
  if (overlays.length === 0 || layers.length === 0) {
    return overlays as ImageOverlayLayer[];
  }
  const maxLayer = Math.max(1, layers.length);
  const indexById = new Map<LayerId, number>();
  for (let i = 0; i < layers.length; i++) {
    indexById.set(layers[i].id, i + 1);
  }
  const remapped = overlays.map((ov) => {
    const clampedBase =
      typeof ov.baseLayer === 'number' && Number.isFinite(ov.baseLayer)
        ? Math.min(maxLayer, Math.max(1, Math.round(ov.baseLayer)))
        : maxLayer;
    const resolvedBase =
      ov.anchorLayerId && indexById.has(ov.anchorLayerId)
        ? indexById.get(ov.anchorLayerId)!
        : clampedBase;
    const resolvedAnchor = layers[resolvedBase - 1]?.id ?? ov.anchorLayerId;
    if (ov.baseLayer === resolvedBase && ov.anchorLayerId === resolvedAnchor) {
      return ov;
    }
    return {
      ...ov,
      baseLayer: resolvedBase,
      anchorLayerId: resolvedAnchor,
    };
  });
  return normalizeOverlayZOrder(remapped, maxLayer);
}

/**
 * Deep-clones an overlay for copy/paste or duplicate flows with a unique ID and safe offset.
 */
export function cloneOverlayForPaste(
  source: ImageOverlayLayer,
  existingOverlays: readonly ImageOverlayLayer[],
  layers: readonly LayerConfig[],
  options?: { offsetStep?: number }
): ImageOverlayLayer {
  const maxLayer = Math.max(1, layers.length);
  const takenIds = new Set(existingOverlays.map((o) => o.id));
  const baseId = `overlay-${Date.now().toString(36)}`;
  let nextId = baseId;
  let idIdx = 2;
  while (
    takenIds.has(nextId) ||
    nextId === '__proto__' ||
    nextId === 'constructor' ||
    nextId === 'prototype'
  ) {
    nextId = `${baseId}-${idIdx++}`;
  }

  const rawBaseName = source.name.replace(/\s+Copy(?:\s+\d+)?$/i, '').trim() || 'Overlay';
  const takenNames = new Set(existingOverlays.map((o) => o.name.toLowerCase()));
  const formatCopyName = (base: string, suffix: string): string => {
    const maxBaseLen = Math.max(1, 120 - suffix.length);
    const clipped = sanitizeSingleLine(base, maxBaseLen, 'Overlay').trimEnd() || 'Overlay';
    return sanitizeSingleLine(`${clipped}${suffix}`, 120, 'Overlay Copy');
  };
  let nextName = formatCopyName(rawBaseName, ' Copy');
  let copyIdx = 2;
  while (takenNames.has(nextName.toLowerCase())) {
    nextName = formatCopyName(rawBaseName, ` Copy ${copyIdx++}`);
  }

  const rawStep = clampFiniteNumber(options?.offsetStep ?? 8, -200, 200, 8);
  const nextX = clampFiniteNumber(Math.round(clampFiniteNumber(source.x, -200, 200, 0) + rawStep), -200, 200, 0);
  const nextY = clampFiniteNumber(Math.round(clampFiniteNumber(source.y, -200, 200, 0) + rawStep), -200, 200, 0);
  const anchorIdx = source.anchorLayerId
    ? layers.findIndex((l) => l.id === source.anchorLayerId)
    : -1;
  const clampedBase =
    anchorIdx >= 0
      ? anchorIdx + 1
      : typeof source.baseLayer === 'number' && Number.isFinite(source.baseLayer)
        ? Math.min(maxLayer, Math.max(1, Math.round(source.baseLayer)))
        : maxLayer;
  const anchorLayerId = anchorIdx >= 0 ? layers[anchorIdx].id : layers[clampedBase - 1]?.id;
  const sourceLocalZ =
    typeof source.localZIndex === 'number' && Number.isFinite(source.localZIndex)
      ? source.localZIndex
      : 0;

  return {
    id: nextId,
    name: nextName,
    dataUrl: source.dataUrl,
    visible: true,
    clipToArtBox: source.clipToArtBox,
    baseLayer: clampedBase,
    anchorLayerId,
    localZIndex: sourceLocalZ + 0.5,
    x: nextX,
    y: nextY,
    scale: clampMediaScale(source.scale, 100),
    ...(typeof source.scaleX === 'number' ? { scaleX: clampMediaScale(source.scaleX, 100) } : {}),
    ...(typeof source.scaleY === 'number' ? { scaleY: clampMediaScale(source.scaleY, 100) } : {}),
    rotation: normalizeRotationDeg(source.rotation, { preserve360: true }),
    opacity: Math.round(clampFiniteNumber(source.opacity, 0, 100, 100)),
    flipX: Boolean(source.flipX),
    flipY: Boolean(source.flipY),
    blendMode: VALID_BLEND_MODES.includes(source.blendMode) ? source.blendMode : 'source-over',
  };
}

/**
 * Normalizes overlays once and partitions them by `baseLayer` (1..maxLayer) in ascending
 * `localZIndex` paint order so render and hit-test loops never re-sort 7× per frame.
 */
export function groupOverlaysByBaseLayer(
  overlays: readonly ImageOverlayLayer[],
  maxLayer = 7
): Map<number, ImageOverlayLayer[]> {
  const safeMax = Math.max(1, Math.round(maxLayer));
  const grouped = new Map<number, ImageOverlayLayer[]>();
  const normalized = normalizeOverlayZOrder(overlays, safeMax);
  for (const ov of normalized) {
    const list = grouped.get(ov.baseLayer);
    if (list) list.push(ov);
    else grouped.set(ov.baseLayer, [ov]);
  }
  return grouped;
}

/**
 * Returns all overlays anchored to `baseLayer` (1-based) in ascending `localZIndex` paint order.
 */
export function getOverlaysForBaseLayer(
  overlays: readonly ImageOverlayLayer[],
  baseLayer: number,
  maxLayer = 7
): ImageOverlayLayer[] {
  const safeMax = Math.max(1, Math.round(maxLayer));
  const targetBase = Math.min(safeMax, Math.max(1, Math.round(baseLayer)));
  return groupOverlaysByBaseLayer(overlays, safeMax).get(targetBase) ?? [];
}

/**
 * Resolves the exact `(baseLayer, localZIndex, groupSize, layerLabel)` metadata for an overlay.
 */
export function getOverlayStackPosition(
  overlays: readonly ImageOverlayLayer[],
  layers: readonly LayerConfig[],
  overlayId: string
): OverlayStackPosition | null {
  const maxLayer = Math.max(1, layers.length);
  const normalized = normalizeOverlayZOrder(overlays, maxLayer);
  const target = normalized.find((o) => o.id === overlayId);
  if (!target) return null;
  const group = normalized.filter((o) => o.baseLayer === target.baseLayer);
  const layer = layers[target.baseLayer - 1] ?? layers[layers.length - 1];
  return {
    baseLayer: target.baseLayer,
    maxLayer,
    localZIndex: target.localZIndex,
    groupSize: group.length,
    layerLabel: layer?.label ?? 'Stats Footer',
    layerId: layer?.id ?? 'stats',
  };
}

/**
 * Appends newly added overlays onto the topmost layer (`baseLayer = maxLayer`, i.e. 7/7)
 * with sequential `localZIndex` above any existing overlays on that layer.
 */
export function appendOverlaysAtTopLayer(
  existing: readonly ImageOverlayLayer[],
  incoming: readonly Omit<ImageOverlayLayer, 'baseLayer' | 'localZIndex'>[],
  maxLayer = 7,
  maxCount = MAX_IMAGE_OVERLAYS,
  layers?: readonly LayerConfig[]
): ImageOverlayLayer[] {
  const safeMax = Math.max(1, Math.round(maxLayer));
  const normalizedExisting = normalizeOverlayZOrder(existing, safeMax);
  const room = Math.max(0, maxCount - normalizedExisting.length);
  if (room === 0 || incoming.length === 0) return normalizedExisting;

  let maxLocal = -1;
  for (const ov of normalizedExisting) {
    if (ov.baseLayer === safeMax && ov.localZIndex > maxLocal) {
      maxLocal = ov.localZIndex;
    }
  }

  const topAnchorId = layers?.[safeMax - 1]?.id;
  const additions: ImageOverlayLayer[] = incoming.slice(0, room).map((item, idx) => ({
    ...item,
    baseLayer: safeMax,
    ...(topAnchorId ? { anchorLayerId: topAnchorId } : {}),
    localZIndex: maxLocal + 1 + idx,
  }));

  return normalizeOverlayZOrder([...normalizedExisting, ...additions], safeMax);
}

export function canMoveOverlay(
  overlays: readonly ImageOverlayLayer[],
  layers: readonly LayerConfig[],
  overlayId: string,
  direction: 'forward' | 'backward'
): boolean {
  const pos = getOverlayStackPosition(overlays, layers, overlayId);
  if (!pos) return false;
  if (direction === 'forward') {
    return pos.localZIndex < pos.groupSize - 1 || pos.baseLayer < pos.maxLayer;
  }
  return pos.localZIndex > 0 || pos.baseLayer > 1;
}

/**
 * Micro-steps Z-index reordering algorithm:
 *   1. Prioritize swapping `localZIndex` with the adjacent overlay sharing the SAME `baseLayer`.
 *   2. Only when at the top or bottom boundary of its current `baseLayer` group, jump to the
 *      adjacent `baseLayer` (`+1` at bottom `localZIndex = 0`, or `-1` at top `localZIndex = groupSize`).
 */
export function moveOverlayZOrder(
  overlays: readonly ImageOverlayLayer[],
  layers: readonly LayerConfig[],
  overlayId: string,
  direction: 'forward' | 'backward'
): ImageOverlayLayer[] {
  if (!canMoveOverlay(overlays, layers, overlayId, direction)) {
    return overlays as ImageOverlayLayer[];
  }
  const maxLayer = Math.max(1, layers.length);
  const normalized = normalizeOverlayZOrder(overlays, maxLayer);
  const target = normalized.find((o) => o.id === overlayId);
  if (!target) return overlays as ImageOverlayLayer[];

  const sameGroup = normalized.filter((o) => o.baseLayer === target.baseLayer);
  const pos = sameGroup.findIndex((o) => o.id === overlayId);
  if (pos === -1) return overlays as ImageOverlayLayer[];

  if (direction === 'forward') {
    if (pos < sameGroup.length - 1) {
      const sibling = sameGroup[pos + 1];
      const swapped = normalized.map((o) =>
        o.id === target.id
          ? { ...o, localZIndex: sibling.localZIndex }
          : o.id === sibling.id
            ? { ...o, localZIndex: target.localZIndex }
            : o
      );
      return normalizeOverlayZOrder(swapped, maxLayer);
    }
    if (target.baseLayer >= maxLayer) return normalized;
    const nextBase = target.baseLayer + 1;
    const nextAnchorId = layers[nextBase - 1]?.id;
    const updated = normalized.map((o) => {
      if (o.id === target.id) {
        return {
          ...o,
          baseLayer: nextBase,
          ...(nextAnchorId ? { anchorLayerId: nextAnchorId } : {}),
          localZIndex: 0,
        };
      }
      if (o.baseLayer === nextBase) {
        return { ...o, localZIndex: o.localZIndex + 1 };
      }
      return o;
    });
    return normalizeOverlayZOrder(updated, maxLayer);
  }

  // direction === 'backward'
  if (pos > 0) {
    const sibling = sameGroup[pos - 1];
    const swapped = normalized.map((o) =>
      o.id === target.id
        ? { ...o, localZIndex: sibling.localZIndex }
        : o.id === sibling.id
          ? { ...o, localZIndex: target.localZIndex }
          : o
    );
    return normalizeOverlayZOrder(swapped, maxLayer);
  }
  if (target.baseLayer <= 1) return normalized;
  const prevBase = target.baseLayer - 1;
  const prevAnchorId = layers[prevBase - 1]?.id;
  const prevCount = normalized.filter((o) => o.baseLayer === prevBase).length;
  const updated = normalized.map((o) =>
    o.id === target.id
      ? {
          ...o,
          baseLayer: prevBase,
          ...(prevAnchorId ? { anchorLayerId: prevAnchorId } : {}),
          localZIndex: prevCount,
        }
      : o
  );
  return normalizeOverlayZOrder(updated, maxLayer);
}
