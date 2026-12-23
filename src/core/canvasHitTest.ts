import { getLayerIdForElement } from './presets';
import type {
  CanvasSelection,
  CardState,
  DraggableElementId,
  ImageOverlayLayer,
  LayoutMetrics,
  Rect,
} from './types';

export const ELEMENT_LABELS: Record<DraggableElementId, string> = {
  artBox: 'Art Box',
  title: 'Title',
  subtitle: 'Subtitle',
  cost: 'Cost Badge',
  rarity: 'Rarity Badge',
  body: 'Body Text',
  statLeft: 'Stat Left',
  statRight: 'Stat Right',
  footer: 'Footer / Serial',
};

export function pointInRect(px: number, py: number, r: Rect): boolean {
  return r.w > 0 && r.h > 0 && px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
}

export function pointInRotatedRect(px: number, py: number, r: Rect, deg: number): boolean {
  if (r.w <= 0 || r.h <= 0) return false;
  if (!deg) return pointInRect(px, py, r);
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const rad = (-deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = px - cx;
  const dy = py - cy;
  const rx = cx + dx * cos - dy * sin;
  const ry = cy + dx * sin + dy * cos;
  return rx >= r.x && rx <= r.x + r.w && ry >= r.y && ry <= r.y + r.h;
}

export function clientToLogicalCoords(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  logicalW: number,
  logicalH: number
): { lx: number; ly: number } | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  return {
    lx: ((clientX - rect.left) / rect.width) * logicalW,
    ly: ((clientY - rect.top) / rect.height) * logicalH,
  };
}

export interface HitTestCanvasParams {
  lx: number;
  ly: number;
  card: CardState;
  layout: LayoutMetrics;
  overlaysByBaseLayer: Map<number, ImageOverlayLayer[]>;
  overlayRects: Record<string, Rect>;
  failedOverlayIds?: ReadonlySet<string>;
  artworkLayerVisible: boolean;
  costLayerVisible: boolean;
  statsLayerVisible: boolean;
  rarityVisible: boolean;
  titleLayerVisible: boolean;
  bodyLayerVisible: boolean;
  artMoveMode: boolean;
  safeRect?: Rect | null;
}

export function hitTestCanvasAll({
  lx,
  ly,
  card,
  layout,
  overlaysByBaseLayer,
  overlayRects,
  failedOverlayIds,
  artworkLayerVisible,
  costLayerVisible,
  statsLayerVisible,
  rarityVisible,
  titleLayerVisible,
  bodyLayerVisible,
  artMoveMode,
  safeRect,
}: HitTestCanvasParams): Exclude<CanvasSelection, null>[] {
  const hits: Exclude<CanvasSelection, null>[] = [];
  const rarityHostLayer = getLayerIdForElement('rarity', card.preset);
  const inSafeArea = !safeRect || pointInRect(lx, ly, safeRect);

  for (let idx = card.layers.length - 1; idx >= 0; idx--) {
    const layer = card.layers[idx];
    const layerOverlays = overlaysByBaseLayer.get(idx + 1) ?? [];

    // Overlays on this baseLayer paint on top of it (by ascending localZIndex), so hit-test strictly top-down
    if (inSafeArea) {
      for (let i = layerOverlays.length - 1; i >= 0; i--) {
        const ov = layerOverlays[i];
        if (!ov.visible || failedOverlayIds?.has(ov.id)) continue;
        if (ov.clipToArtBox && (!artworkLayerVisible || !pointInRect(lx, ly, layout.artRect))) continue;
        const r = overlayRects[ov.id];
        if (r && pointInRotatedRect(lx, ly, r, ov.rotation)) {
          hits.push({ kind: 'overlay', id: ov.id });
        }
      }
    }

    if (!layer.visible) continue;

    if (layer.id === 'cost') {
      if (inSafeArea && costLayerVisible && pointInRect(lx, ly, layout.elementRects.cost)) {
        hits.push({ kind: 'element', id: 'cost' });
      }
    } else if (layer.id === 'stats') {
      if (inSafeArea && statsLayerVisible) {
        if (card.content.footerText.trim() && pointInRect(lx, ly, layout.elementRects.footer)) {
          hits.push({ kind: 'element', id: 'footer' });
        }
        if (
          card.style.showStatsFooter &&
          (card.content.statRightLabel.trim() || card.content.statRightValue.trim()) &&
          pointInRect(lx, ly, layout.elementRects.statRight)
        ) {
          hits.push({ kind: 'element', id: 'statRight' });
        }
        if (
          card.style.showStatsFooter &&
          (card.content.statLeftLabel.trim() || card.content.statLeftValue.trim()) &&
          pointInRect(lx, ly, layout.elementRects.statLeft)
        ) {
          hits.push({ kind: 'element', id: 'statLeft' });
        }
      }
    } else if (layer.id === 'title') {
      if (inSafeArea) {
        const rarityOnTopOfTitle = card.preset === 'noir' || card.preset === 'minimal';
        if (
          rarityOnTopOfTitle &&
          rarityHostLayer === 'title' &&
          rarityVisible &&
          pointInRect(lx, ly, layout.elementRects.rarity)
        ) {
          hits.push({ kind: 'element', id: 'rarity' });
        }
        if (titleLayerVisible) {
          if (
            card.content.subtitle.trim() &&
            pointInRect(lx, ly, layout.elementRects.subtitle)
          ) {
            hits.push({ kind: 'element', id: 'subtitle' });
          }
          if (pointInRect(lx, ly, layout.elementRects.title)) {
            hits.push({ kind: 'element', id: 'title' });
          }
        }
        if (
          !rarityOnTopOfTitle &&
          rarityHostLayer === 'title' &&
          rarityVisible &&
          pointInRect(lx, ly, layout.elementRects.rarity)
        ) {
          hits.push({ kind: 'element', id: 'rarity' });
        }
        if (titleLayerVisible && pointInRect(lx, ly, layout.titleRect)) {
          hits.push({ kind: 'element', id: 'title' });
        }
      }
    } else if (layer.id === 'frame') {
      if (
        rarityHostLayer !== 'title' &&
        rarityVisible &&
        pointInRect(lx, ly, layout.elementRects.rarity)
      ) {
        hits.push({ kind: 'element', id: 'rarity' });
      }
    } else if (layer.id === 'body') {
      if (inSafeArea && bodyLayerVisible && pointInRect(lx, ly, layout.elementRects.body)) {
        hits.push({ kind: 'element', id: 'body' });
      }
    } else if (layer.id === 'artwork' && artworkLayerVisible && inSafeArea) {
      if (pointInRect(lx, ly, layout.artRect)) {
        const r = layout.artRect;
        const rim = Math.max(10, Math.min(18, Math.min(r.w, r.h) * 0.14));
        const onRim =
          lx - r.x <= rim ||
          r.x + r.w - lx <= rim ||
          ly - r.y <= rim ||
          r.y + r.h - ly <= rim;
        if (artMoveMode || onRim) {
          hits.push({ kind: 'element', id: 'artBox' });
          hits.push({ kind: 'artwork' });
        } else {
          hits.push({ kind: 'artwork' });
          hits.push({ kind: 'element', id: 'artBox' });
        }
      }
    }
  }

  return hits;
}
