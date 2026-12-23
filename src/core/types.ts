export type StandardCardFormatId = 'poker' | 'tarot' | 'mini' | 'square';
export type CardFormatId = StandardCardFormatId | 'custom';
export type BleedPresetId = 'standard' | 'mpc' | 'tgc' | 'drivethru';

export interface CustomCardSize {
  widthMm: number;
  heightMm: number;
  lockAspect: boolean;
}

export interface CardFormatSpec {
  id: CardFormatId;
  label: string;
  compactLabel: string;
  shortLabel: string;
  dimensionsMm: string;
  trimWidthPx: number;
  trimHeightPx: number;
  bleedWidthPx: number;
  bleedHeightPx: number;
  /** Bleed margin on each side in pixels at 300 DPI (~2.5mm = 29.5px for standard) */
  bleedPx: number;
  /** Safe margin inside trim edge in pixels at 300 DPI (3mm = 35.4px for standard) */
  safePx: number;
  bleedMm: number;
  safeMm: number;
  cornerRadiusMm: number;
  cornerRadiusPx: number;
  bleedPreset: BleedPresetId;
  bleedPresetLabel: string;
}

export type PresetId = 'tcg' | 'pixel' | 'zine' | 'scifi' | 'noir' | 'minimal';

export type TextAlign = 'left' | 'center' | 'right';
export type VerticalAlign = 'top' | 'middle' | 'bottom';

export type BuiltInRarity = 'None' | 'Common' | 'Uncommon' | 'Rare' | 'Legendary';
export type Rarity = BuiltInRarity | (string & {});

export interface CustomRarityDef {
  id: string;
  label: string;
  badge: string;
  border: string;
  text: string;
  glow: string;
}

export type FontPairingId = 'classic-rpg' | 'mono-tech' | 'bold-display';

export type LayerId =
  | 'background'
  | 'artwork'
  | 'frame'
  | 'title'
  | 'cost'
  | 'body'
  | 'stats';

export interface LayerConfig {
  id: LayerId;
  label: string;
  visible: boolean;
}

export type FoilEffectType = 'holo' | 'gold' | 'prismatic' | 'scanline' | 'sparkle';
export type FoilMode = 'none' | FoilEffectType;

export interface FoilLayerConfig {
  id: string;
  type: FoilEffectType;
  enabled: boolean;
  colorPrimary: string;
  colorSecondary: string;
  opacity: number; // 10 to 100
}

export type ZoomMode = 'fit' | 'manual';

export type ViewMode = '2d' | '3d';

export type InspectorTab = 'content' | 'artwork' | 'style';

export type ProceduralArtId =
  | 'solar-flare'
  | 'ironclad-golem'
  | 'void-breach'
  | 'zine-obelisk';

export type ArtworkBackdrop = 'dark' | 'light' | 'transparent';

export interface FoilTiltState {
  rx: number;
  ry: number;
  lx: number;
  ly: number;
}

export interface ArtworkConfig {
  mode: 'procedural' | 'custom';
  proceduralId: ProceduralArtId;
  customDataUrl: string | null;
  customFileName: string | null;
  fit: 'cover' | 'contain';
  backdrop?: ArtworkBackdrop;
  /** 10 to 300 (%) */
  zoom: number;
  /** Independent horizontal scale override (10 to 300%; falls back to zoom) */
  scaleX?: number;
  /** Independent vertical scale override (10 to 300%; falls back to zoom) */
  scaleY?: number;
  /** 0 to 100 (%) */
  opacity?: number;
  panX: number; // -200 to 200
  panY: number; // -200 to 200
  flipX: boolean;
  flipY: boolean;
  rotation: number; // 0 to 360 (deg)
}

export type DraggableElementId =
  | 'artBox'
  | 'title'
  | 'subtitle'
  | 'cost'
  | 'rarity'
  | 'body'
  | 'statLeft'
  | 'statRight'
  | 'footer';

export type ResizableElementId = DraggableElementId;

export interface ElementSizeDelta {
  dw: number;
  dh: number;
}

export type CanvasSelection =
  | { kind: 'element'; id: DraggableElementId }
  | { kind: 'artwork' }
  | { kind: 'overlay'; id: string }
  | { kind: 'layer'; id: 'background' | 'frame' }
  | null;

export type ColorStyleTargetId =
  | 'background'
  | 'artwork'
  | 'frame'
  | 'title'
  | 'subtitle'
  | 'cost'
  | 'rarity'
  | 'body'
  | 'statLeft'
  | 'statRight'
  | 'footer';

export interface TextEffectConfig {
  strokeWidth?: number; // 0 to 8 px at 300 DPI base
  strokeColor?: string;
  shadowOpacity?: number; // 0 to 100 (%)
  shadowColor?: string;
  shadowBlur?: number; // 0 to 16
  shadowOffsetX?: number; // -12 to 12
  shadowOffsetY?: number; // -12 to 12
}

export interface RgbaColorOverride {
  bgColor?: string;
  bgOpacity?: number;
  textColor?: string;
  textOpacity?: number;
  borderColor?: string;
  borderOpacity?: number;
  fontId?: string;
  textEffect?: TextEffectConfig;
}

export type CustomFontFormat = 'truetype' | 'opentype' | 'woff' | 'woff2';

export interface CustomFontDef {
  id: string;
  name: string;
  familyName: string;
  dataUrl: string;
  format: CustomFontFormat;
}

export interface ElementOffset {
  x: number;
  y: number;
}

export interface CardLayoutOverrides {
  offsets: Partial<Record<DraggableElementId, ElementOffset>>;
  sizeDeltas: Partial<Record<ResizableElementId, ElementSizeDelta>>;
  titleAlign: TextAlign;
  subtitleAlign: TextAlign;
  footerAlign: TextAlign;
  statLeftAlign: TextAlign;
  statRightAlign: TextAlign;
  bodyVerticalAlign: VerticalAlign;
}

export interface CustomFrameConfig {
  enabled: boolean;
  dataUrl: string | null;
  fileName: string | null;
  fit: 'stretch' | 'cover' | 'contain';
  opacity: number; // 10 to 100
  hidePresetFrame: boolean;
  scaleToBleed: boolean;
  widthPct?: number; // 50 to 150 (%)
  heightPct?: number; // 50 to 150 (%)
}

export type ImageBlendMode =
  | 'source-over'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten';

export interface ImageOverlayLayer {
  id: string;
  name: string;
  dataUrl: string;
  visible: boolean;
  clipToArtBox: boolean;
  /** 1-based main Card Layer slot (1..card.layers.length; default topmost 7/7). */
  baseLayer: number;
  /** Stable LayerId anchor so reordering layers keeps overlays attached to their layer. */
  anchorLayerId?: LayerId;
  /** Ascending order among overlays sharing the same `baseLayer` (0 = bottom, higher = on top). */
  localZIndex: number;
  x: number; // -200 to 200 (% of reference half-span)
  y: number; // -200 to 200 (% of reference half-span)
  scale: number; // 10 to 300 (%)
  /** Independent horizontal scale override (10 to 300%; falls back to scale) */
  scaleX?: number;
  /** Independent vertical scale override (10 to 300%; falls back to scale) */
  scaleY?: number;
  rotation: number; // 0 to 360 (deg)
  opacity: number; // 0 to 100 (%)
  flipX: boolean;
  flipY: boolean;
  blendMode: ImageBlendMode;
}

export interface CardStyleConfig {
  backgroundColor: string;
  backgroundOpacity?: number;
  panelColor: string;
  panelOpacity?: number;
  accentColor: string;
  accentOpacity?: number;
  frameColor: string;
  frameOpacity?: number;
  textColor: string;
  textOpacity?: number;
  statLeftColor: string;
  statLeftOpacity?: number;
  statRightColor: string;
  statRightOpacity?: number;
  elementStyles?: Partial<Record<ColorStyleTargetId, RgbaColorOverride>>;
  fontPairing: FontPairingId;
  customFontId?: string | null;
  textEffect?: TextEffectConfig;
  borderWidth: number; // 2 to 16 normalized scale
  artHeightPct: number; // 20 to 60 (% of trim height)
  bodyFontScale: number; // 70 to 130 (% multiplier for body auto-fit)
  bodyAlign: TextAlign;
  showCostBadge: boolean;
  showStatsFooter: boolean;
  showRarityBadge: boolean;
  foilMode: FoilMode;
  foilLayers: FoilLayerConfig[];
}

export interface CardContentConfig {
  title: string;
  subtitle: string;
  cost: string;
  rarity: Rarity;
  description: string;
  statLeftLabel: string;
  statLeftValue: string;
  statRightLabel: string;
  statRightValue: string;
  footerText: string;
}

export interface CustomPresetDef {
  id: string;
  name: string;
  tag: string;
  basePreset: PresetId;
  swatchColors: [string, string, string];
  style: CardStyleConfig;
  layout?: CardLayoutOverrides;
  customFrame?: CustomFrameConfig;
  format?: CardFormatId;
  customSize?: CustomCardSize;
  bleedPreset?: BleedPresetId;
}

export interface CustomIconDef {
  key: string;
  label: string;
  dataUrl: string;
}

export interface CardState {
  schemaVersion: number;
  format: CardFormatId;
  customSize: CustomCardSize;
  bleedPreset?: BleedPresetId;
  preset: PresetId;
  content: CardContentConfig;
  artwork: ArtworkConfig;
  style: CardStyleConfig;
  layers: LayerConfig[];
  layout: CardLayoutOverrides;
  customFrame: CustomFrameConfig;
  overlays: ImageOverlayLayer[];
  customRarities: CustomRarityDef[];
  customIcons: CustomIconDef[];
  customFonts?: CustomFontDef[];
}

export type InlineIconKey =
  | 'ATK'
  | 'DEF'
  | 'HP'
  | 'MANA'
  | 'DMG'
  | 'FIRE'
  | 'ICE'
  | 'POISON'
  | 'SHIELD'
  | 'COIN'
  | 'STAR'
  | 'DRAW'
  | 'BOLT'
  | 'HEAL'
  | 'SKULL'
  | 'SPEED'
  | 'CRIT'
  | 'MAGIC'
  | 'TIME'
  | 'KEY';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutMetrics {
  /** Total canvas width/height in normalized 300-DPI logical coordinate space */
  totalW: number;
  totalH: number;
  /** Origin of the trim box inside the canvas (bleedPx when includeBleed=true, else 0) */
  ox: number;
  oy: number;
  /** Trim width and height (at 300 DPI) */
  tw: number;
  th: number;
  /** Reference scale unit derived from card trim size so Mini/Poker/Tarot/Square/Custom all scale gracefully */
  u: number;
  borderPx: number;
  artRect: Rect;
  titleRect: Rect;
  bodyRect: Rect;
  footerRect: Rect;
  costCenter: { x: number; y: number; r: number };
  /** Logical 300-DPI bounding boxes for interactive selection, dragging, resizing, and inline editing */
  elementRects: Record<DraggableElementId, Rect>;
}

export interface RenderCardOptions {
  includeBleed: boolean;
  /** Clips content layers strictly inside the Safe Area (defaults to !includeBleed) */
  clipToSafeArea?: boolean;
  /** Optional precomputed layout metrics to avoid redundant geometry calculation */
  layout?: LayoutMetrics;
  /** Optional loaded image for custom uploaded artwork */
  customImage?: HTMLImageElement | null;
  /** Optional loaded image for custom uploaded card frame overlay */
  customFrameImage?: HTMLImageElement | null;
  /** Optional loaded images keyed by `ImageOverlayLayer.id` */
  overlayImages?: Record<string, HTMLImageElement>;
  /** Optional loaded images keyed by uppercase `CustomIconDef.key` */
  customIconImages?: Record<string, HTMLImageElement>;
  /** Optional target pixel dimensions; defaults to full 300 DPI dimensions */
  targetWidth?: number;
  targetHeight?: number;
  /** True during full 300 DPI PNG export so offscreen caches never downscale */
  isExport?: boolean;
  /** True when uploaded custom artwork failed to decode */
  artworkError?: boolean;
  /** True while uploaded custom artwork is decoding */
  artworkLoading?: boolean;
  /** Font readiness generation counter for deterministic text-layout cache invalidation */
  fontsVersion?: number;
  /** Low-ink / B&W playtest draft rendering mode */
  lowInk?: boolean;
}

export interface RenderCardResult {
  textOverflowed: boolean;
  bodyFontSize: number;
  truncatedFields: string[];
}
