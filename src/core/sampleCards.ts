import {
  CARD_PRESETS,
  createDefaultCustomFrame,
  createDefaultCustomSize,
  createDefaultLayers,
  createDefaultLayoutOverrides,
  CURRENT_SCHEMA_VERSION,
} from './presets';
import type { CardFormatId, CardState, PresetId, ProceduralArtId } from './types';

export interface SampleCardItem {
  id: string;
  label: string;
  badge: string;
  card: CardState;
}

export const SAMPLE_CARDS: SampleCardItem[] = [
  {
    id: 'solar-flare',
    label: 'SOLAR FLARE',
    badge: 'TCG',
    card: {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      format: 'poker',
      customSize: createDefaultCustomSize(),
      preset: 'tcg',
      content: {
        title: 'SOLAR FLARE',
        subtitle: 'Pyromancy Spell',
        cost: '3',
        rarity: 'Rare',
        description:
          'Deal 6 {DMG} to all enemies and inflict {FIRE} **Burn 2**.\n\nIf you played a *Solar* card this turn, gain 1 {MANA} and draw 1 {DRAW}.',
        statLeftLabel: 'ATK',
        statLeftValue: '6',
        statRightLabel: 'BURN',
        statRightValue: '2',
        footerText: 'DECKSLAB // 001',
      },
      artwork: {
        mode: 'procedural',
        proceduralId: 'solar-flare',
        customDataUrl: null,
        customFileName: null,
        fit: 'cover',
        backdrop: 'dark',
        zoom: 100,
        panX: 0,
        panY: 0,
        flipX: false,
        flipY: false,
        rotation: 0,
      },
      style: {
        ...CARD_PRESETS.tcg.defaultStyle,
        foilLayers: CARD_PRESETS.tcg.defaultStyle.foilLayers.map((l) => ({ ...l })),
      },
      layers: createDefaultLayers(),
      layout: createDefaultLayoutOverrides(),
      customFrame: createDefaultCustomFrame(),
      overlays: [],
      customRarities: [],
      customIcons: [],
    },
  },
  {
    id: 'ironclad-golem',
    label: 'IRONCLAD GOLEM',
    badge: 'PIXEL',
    card: {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      format: 'poker',
      customSize: createDefaultCustomSize(),
      preset: 'pixel',
      content: {
        title: 'IRONCLAD GOLEM',
        subtitle: 'Construct Unit',
        cost: '4',
        rarity: 'Uncommon',
        description:
          'Gain 8 {DEF} and 4 {SHIELD} when summoned.\n\n**Bulwark:** Whenever this unit takes {DMG}, restore 2 {HP} at end of turn.',
        statLeftLabel: 'HP',
        statLeftValue: '14',
        statRightLabel: 'ATK',
        statRightValue: '5',
        footerText: 'DUNGEON BIT // #042',
      },
      artwork: {
        mode: 'procedural',
        proceduralId: 'ironclad-golem',
        customDataUrl: null,
        customFileName: null,
        fit: 'cover',
        backdrop: 'dark',
        zoom: 100,
        panX: 0,
        panY: 0,
        flipX: false,
        flipY: false,
        rotation: 0,
      },
      style: {
        ...CARD_PRESETS.pixel.defaultStyle,
        foilLayers: CARD_PRESETS.pixel.defaultStyle.foilLayers.map((l) => ({ ...l })),
      },
      layers: createDefaultLayers(),
      layout: createDefaultLayoutOverrides(),
      customFrame: createDefaultCustomFrame(),
      overlays: [],
      customRarities: [],
      customIcons: [],
    },
  },
  {
    id: 'void-breach',
    label: 'VOID BREACH // 09',
    badge: 'SCI-FI',
    card: {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      format: 'poker',
      customSize: createDefaultCustomSize(),
      preset: 'scifi',
      content: {
        title: 'VOID BREACH // 09',
        subtitle: 'Orbital Relic',
        cost: '2',
        rarity: 'Legendary',
        description:
          'Channel 3 {MANA} and pull 2 {DRAW} from your discard pile into hand.\n\n**Exhaust.** *Warning: Dimensional instability exceeds safety threshold.*',
        statLeftLabel: 'FLUX',
        statLeftValue: '09',
        statRightLabel: 'SYNC',
        statRightValue: '3X',
        footerText: 'SEC-09 // 8841-VOID',
      },
      artwork: {
        mode: 'procedural',
        proceduralId: 'void-breach',
        customDataUrl: null,
        customFileName: null,
        fit: 'cover',
        backdrop: 'dark',
        zoom: 100,
        panX: 0,
        panY: 0,
        flipX: false,
        flipY: false,
        rotation: 0,
      },
      style: {
        ...CARD_PRESETS.scifi.defaultStyle,
        foilLayers: CARD_PRESETS.scifi.defaultStyle.foilLayers.map((l) => ({ ...l })),
      },
      layers: createDefaultLayers(),
      layout: createDefaultLayoutOverrides(),
      customFrame: createDefaultCustomFrame(),
      overlays: [],
      customRarities: [],
      customIcons: [],
    },
  },
  {
    id: 'zine-obelisk',
    label: 'OBELISK OF ASH',
    badge: 'ZINE',
    card: {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      format: 'poker',
      customSize: createDefaultCustomSize(),
      preset: 'zine',
      content: {
        title: 'OBELISK OF ASH',
        subtitle: 'OSR Relic',
        cost: '1',
        rarity: 'Rare',
        description:
          '**Cursed.** Spend 2 {HP} to inflict 4 {POISON} on any visible target.\n\n*When the obelisk cracks, gain 1 {STAR} and roll 1d6 on the Hex Table.*',
        statLeftLabel: 'HEX',
        statLeftValue: 'd6',
        statRightLabel: 'SOUL',
        statRightValue: '2',
        footerText: 'ZINE // VOL.04',
      },
      artwork: {
        mode: 'procedural',
        proceduralId: 'zine-obelisk',
        customDataUrl: null,
        customFileName: null,
        fit: 'cover',
        backdrop: 'light',
        zoom: 100,
        panX: 0,
        panY: 0,
        flipX: false,
        flipY: false,
        rotation: 0,
      },
      style: {
        ...CARD_PRESETS.zine.defaultStyle,
        foilLayers: CARD_PRESETS.zine.defaultStyle.foilLayers.map((l) => ({ ...l })),
      },
      layers: createDefaultLayers(),
      layout: createDefaultLayoutOverrides(),
      customFrame: createDefaultCustomFrame(),
      overlays: [],
      customRarities: [],
      customIcons: [],
    },
  },
  {
    id: 'velvet-oath',
    label: 'VELVET OATH',
    badge: 'NOIR',
    card: {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      format: 'tarot',
      customSize: createDefaultCustomSize(),
      preset: 'noir',
      content: {
        title: 'VELVET OATH',
        subtitle: 'Arcana Pact',
        cost: 'X',
        rarity: 'Legendary',
        description:
          'Pay 3 {HP} to bind a target in **Crimson Seal**.\n\n*While sealed, its owner loses 1 {MANA} at dawn.*',
        statLeftLabel: 'SEAL',
        statLeftValue: 'III',
        statRightLabel: 'DREAD',
        statRightValue: '7',
        footerText: 'NOIR ARCANA // XIII',
      },
      artwork: {
        mode: 'procedural',
        proceduralId: 'void-breach',
        customDataUrl: null,
        customFileName: null,
        fit: 'cover',
        backdrop: 'dark',
        zoom: 100,
        panX: 0,
        panY: 0,
        flipX: false,
        flipY: false,
        rotation: 0,
      },
      style: {
        ...CARD_PRESETS.noir.defaultStyle,
        foilLayers: CARD_PRESETS.noir.defaultStyle.foilLayers.map((l) => ({ ...l })),
      },
      layers: createDefaultLayers(),
      layout: createDefaultLayoutOverrides(),
      customFrame: createDefaultCustomFrame(),
      overlays: [],
      customRarities: [],
      customIcons: [],
    },
  },
  {
    id: 'amber-guild',
    label: 'AMBER GUILDHOUSE',
    badge: 'EURO',
    card: {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      format: 'mini',
      customSize: createDefaultCustomSize(),
      preset: 'minimal',
      content: {
        title: 'AMBER GUILDHOUSE',
        subtitle: 'Civic Structure',
        cost: '5',
        rarity: 'Uncommon',
        description:
          'Generate 2 {COIN} per adjacent trade route.\n\n**Upgrade:** Flip for +3 {STAR} at endgame scoring.',
        statLeftLabel: 'YIELD',
        statLeftValue: '+2',
        statRightLabel: 'VP',
        statRightValue: '3',
        footerText: 'EURO // IV-18',
      },
      artwork: {
        mode: 'procedural',
        proceduralId: 'solar-flare',
        customDataUrl: null,
        customFileName: null,
        fit: 'cover',
        backdrop: 'light',
        zoom: 100,
        panX: 0,
        panY: 0,
        flipX: false,
        flipY: false,
        rotation: 0,
      },
      style: {
        ...CARD_PRESETS.minimal.defaultStyle,
        foilLayers: CARD_PRESETS.minimal.defaultStyle.foilLayers.map((l) => ({ ...l })),
      },
      layers: createDefaultLayers(),
      layout: createDefaultLayoutOverrides(),
      customFrame: createDefaultCustomFrame(),
      overlays: [],
      customRarities: [],
      customIcons: [],
    },
  },
];

const PRESET_TO_DEFAULT_ART: Record<PresetId, ProceduralArtId> = {
  tcg: 'solar-flare',
  pixel: 'ironclad-golem',
  zine: 'zine-obelisk',
  scifi: 'void-breach',
  noir: 'void-breach',
  minimal: 'solar-flare',
};

/**
 * Creates a clean blank starter card for users building from scratch.
 */
export function createBlankCard(
  preset: PresetId = 'tcg',
  format: CardFormatId = 'poker'
): CardState {
  const defaultStyle = CARD_PRESETS[preset].defaultStyle;
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    format,
    customSize: createDefaultCustomSize(),
    preset,
    content: {
      title: 'UNTITLED CARD',
      subtitle: 'Card Type',
      cost: '1',
      rarity: 'Common',
      description: '',
      statLeftLabel: '',
      statLeftValue: '',
      statRightLabel: '',
      statRightValue: '',
      footerText: '',
    },
    artwork: {
      mode: 'procedural',
      proceduralId: PRESET_TO_DEFAULT_ART[preset],
      customDataUrl: null,
      customFileName: null,
      fit: 'cover',
      backdrop: preset === 'zine' || preset === 'minimal' ? 'light' : 'dark',
      zoom: 100,
      panX: 0,
      panY: 0,
      flipX: false,
      flipY: false,
      rotation: 0,
    },
    style: {
      ...defaultStyle,
      foilLayers: defaultStyle.foilLayers.map((l) => ({ ...l })),
    },
    layers: createDefaultLayers(),
    layout: createDefaultLayoutOverrides(),
    customFrame: createDefaultCustomFrame(),
    overlays: [],
    customRarities: [],
    customIcons: [],
  };
}

export function cloneCardState(card: CardState): CardState {
  const clonedOffsets: CardState['layout']['offsets'] = {};
  if (card.layout?.offsets) {
    for (const [k, v] of Object.entries(card.layout.offsets)) {
      if (v) {
        clonedOffsets[k as keyof typeof clonedOffsets] = { x: v.x, y: v.y };
      }
    }
  }
  const clonedSizeDeltas: CardState['layout']['sizeDeltas'] = {};
  if (card.layout?.sizeDeltas) {
    for (const [k, v] of Object.entries(card.layout.sizeDeltas)) {
      if (v) {
        clonedSizeDeltas[k as keyof typeof clonedSizeDeltas] = { dw: v.dw, dh: v.dh };
      }
    }
  }

  const clonedElementStyles: CardState['style']['elementStyles'] = card.style.elementStyles
    ? Object.fromEntries(
        Object.entries(card.style.elementStyles).map(([k, v]) => [
          k,
          v
            ? {
                ...v,
                ...(v.textEffect ? { textEffect: { ...v.textEffect } } : {}),
              }
            : v,
        ])
      )
    : undefined;

  return {
    ...card,
    customSize: { ...(card.customSize ?? createDefaultCustomSize()) },
    ...(card.bleedPreset && card.bleedPreset !== 'standard' ? { bleedPreset: card.bleedPreset } : {}),
    content: { ...card.content },
    artwork: { ...card.artwork },
    style: {
      ...card.style,
      ...(clonedElementStyles ? { elementStyles: clonedElementStyles } : {}),
      ...(card.style.textEffect ? { textEffect: { ...card.style.textEffect } } : {}),
      foilLayers: (card.style.foilLayers ?? []).map((l) => ({ ...l })),
    },
    layers: (card.layers ?? createDefaultLayers()).map((l) => ({ ...l })),
    layout: {
      ...(card.layout ?? createDefaultLayoutOverrides()),
      offsets: clonedOffsets,
      sizeDeltas: clonedSizeDeltas,
    },
    customFrame: { ...(card.customFrame ?? createDefaultCustomFrame()) },
    overlays: (card.overlays ?? []).map((o) => ({ ...o })),
    customRarities: (card.customRarities ?? []).map((r) => ({ ...r })),
    customIcons: (card.customIcons ?? []).map((i) => ({ ...i })),
    ...(card.customFonts ? { customFonts: card.customFonts.map((f) => ({ ...f })) } : {}),
  };
}
