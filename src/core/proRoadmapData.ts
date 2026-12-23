export interface ProFeatureDescriptor {
  code: string;
  title: string;
  detail: string;
  status: 'planned' | 'ready';
}

export const PRO_ROADMAP_ITEMS: readonly ProFeatureDescriptor[] = [
  {
    code: '01',
    title: 'CSV / JSON Batch Deck Builder (50-500 Cards)',
    detail:
      'Bind a spreadsheet or JSON array directly to card fields and generate an entire expansion set locally.',
    status: 'ready',
  },
  {
    code: '02',
    title: 'Conditional Rarity & Faction Rules',
    detail:
      'Auto-swap frames, accent palettes, cost crests, and foil layers based on card rarity, faction, or type columns.',
    status: 'ready',
  },
  {
    code: '03',
    title: 'Multi-Template Deck Management',
    detail:
      'Maintain Spells, Units, Relics, and Event templates inside one project workspace with shared icon libraries.',
    status: 'ready',
  },
  {
    code: '04',
    title: 'Print-and-Play PDF with Crop Marks & Duplex Backs',
    detail:
      'Export A4 / US Letter 9-up sheets at 300 DPI with corner crop marks, gutter bleed, and mirrored card backs.',
    status: 'ready',
  },
  {
    code: '05',
    title: 'Tabletop Simulator 10x7 Sheets (<=4096px) & Godot/Unity Bundles',
    detail:
      '1-click 10x7 TTS atlas sheets (<=4096px) plus Godot / Unity PNG + JSON metadata export bundles.',
    status: 'ready',
  },
];
