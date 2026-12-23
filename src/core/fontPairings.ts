import type { FontPairingId } from './types';

export interface FontPairingSpec {
  id: FontPairingId;
  label: string;
  headingFamily: string;
  headingWeight: '400' | '700';
  bodyFamily: string;
  monoFamily: string;
}

export const CORE_DEFAULT_FONT_FAMILIES = ['Crimson Pro', 'Space Mono', 'DM Sans'] as const;

export const FONT_PAIRINGS: Record<FontPairingId, FontPairingSpec> = {
  'classic-rpg': {
    id: 'classic-rpg',
    label: 'Classic RPG',
    headingFamily: '"Crimson Pro", Georgia, "Times New Roman", serif',
    headingWeight: '700',
    bodyFamily: '"Crimson Pro", Georgia, serif',
    monoFamily: '"Space Mono", Consolas, monospace',
  },
  'mono-tech': {
    id: 'mono-tech',
    label: 'Mono Tech',
    headingFamily: '"Space Mono", "Cascadia Mono", Consolas, monospace',
    headingWeight: '700',
    bodyFamily: '"Space Mono", "Cascadia Mono", Consolas, monospace',
    monoFamily: '"Space Mono", "Cascadia Mono", Consolas, monospace',
  },
  'bold-display': {
    id: 'bold-display',
    label: 'Bold Display',
    headingFamily: '"DM Sans", "Space Mono", "Segoe UI", Arial, sans-serif',
    headingWeight: '700',
    bodyFamily: '"DM Sans", "Space Mono", "Segoe UI", "Helvetica Neue", Arial, sans-serif',
    monoFamily: '"Space Mono", Consolas, monospace',
  },
};
