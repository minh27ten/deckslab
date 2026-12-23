import type { DraggableElementId } from '../../core/types';

export const TEXT_EDITABLE_ELEMENTS = new Set<DraggableElementId>([
  'title',
  'subtitle',
  'cost',
  'body',
  'statLeft',
  'statRight',
  'footer',
]);

export type HandleDir = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

export const HANDLE_DIRS: readonly HandleDir[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export function getHandlePosClass(dir: HandleDir): string {
  switch (dir) {
    case 'nw':
      return '-top-3 -left-3';
    case 'n':
      return '-top-3 left-1/2 -translate-x-1/2';
    case 'ne':
      return '-top-3 -right-3';
    case 'e':
      return 'top-1/2 -right-3 -translate-y-1/2';
    case 'se':
      return '-bottom-3 -right-3';
    case 's':
      return '-bottom-3 left-1/2 -translate-x-1/2';
    case 'sw':
      return '-bottom-3 -left-3';
    case 'w':
      return 'top-1/2 -left-3 -translate-y-1/2';
  }
}

export function getHandleAxisSigns(dir: HandleDir): { sx: -1 | 0 | 1; sy: -1 | 0 | 1 } {
  const sx = dir.includes('e') ? 1 : dir.includes('w') ? -1 : 0;
  const sy = dir.includes('s') ? 1 : dir.includes('n') ? -1 : 0;
  return { sx, sy };
}

export function getHandleCursorClass(dir: HandleDir, rotationDeg = 0): string {
  const angleMap: Record<HandleDir, number> = {
    e: 0,
    se: 45,
    s: 90,
    sw: 135,
    w: 180,
    nw: 225,
    n: 270,
    ne: 315,
  };
  const deg = (((angleMap[dir] + rotationDeg) % 180) + 180) % 180;
  if (deg < 22.5 || deg >= 157.5) return 'cursor-ew-resize';
  if (deg < 67.5) return 'cursor-nwse-resize';
  if (deg < 112.5) return 'cursor-ns-resize';
  return 'cursor-nesw-resize';
}
