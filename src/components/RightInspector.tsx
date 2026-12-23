import { memo, useCallback, useRef, useState, type KeyboardEvent } from 'react';
import { getLayerIdForElement, getWcagContrastRatio } from '../core/presets';
import type {
  ArtworkConfig,
  BleedPresetId,
  CanvasSelection,
  CardContentConfig,
  CardFormatId,
  CardLayoutOverrides,
  CardState,
  CardStyleConfig,
  CustomCardSize,
  CustomFontDef,
  CustomFrameConfig,
  CustomRarityDef,
  FoilLayerConfig,
  ImageOverlayLayer,
  InspectorTab,
  LayerId,
  ViewMode,
} from '../core/types';
import { ArtworkTab } from './inspector/ArtworkTab';
import { ContentTab, type DescriptionHistoryState } from './inspector/ContentTab';
import { StyleTab } from './inspector/StyleTab';

const INSPECTOR_TABS: InspectorTab[] = ['content', 'artwork', 'style'];

export interface RightInspectorProps {
  panelId?: string;
  panelRole?: 'tabpanel';
  panelLabelledBy?: string;
  card: CardState;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  viewMode: ViewMode;
  onSwitchTo3D: () => void;
  selection?: CanvasSelection;
  selectedOverlayId: string | null;
  failedOverlayIds?: ReadonlySet<string>;
  failedIconKeys?: ReadonlySet<string>;
  onRetryFailedAssets?: () => void;
  onSelectOverlay: (id: string | null) => void;
  onDuplicateOverlay?: (id: string) => void;
  onUploadCustomFont?: (
    file: File
  ) => Promise<{ ok: boolean; font?: CustomFontDef; error?: string }>;
  onSelectCustomFont?: (fontId: string | null) => void;
  onDeleteCustomFont?: (fontId: string) => void;
  textOverflowed: boolean;
  truncatedFields: string[];
  globalFileDrag: boolean;
  artworkDecodeState: 'idle' | 'loading' | 'ready' | 'error';
  frameDecodeState: 'idle' | 'loading' | 'ready' | 'error';
  onUpdateContent: (
    patch: Partial<CardContentConfig>,
    options?: { forceSnapshot?: boolean; coalesceKey?: string | null }
  ) => void;
  onCommitInlineEdit: () => void;
  onCancelTransform: (
    coalesceKey: string,
    fallbackUpdater?: (card: CardState) => CardState
  ) => void;
  onUpdateArtwork: (
    patch: Partial<ArtworkConfig> | ((prev: ArtworkConfig) => Partial<ArtworkConfig>),
    options?: { discrete?: boolean; coalesceKey?: string | null }
  ) => void;
  onUpdateStyle: (patch: Partial<CardStyleConfig>, coalesceKeyOverride?: string | null) => void;
  onUpdateLayout: (
    updater: (prev: CardLayoutOverrides) => CardLayoutOverrides,
    coalesceKey?: string | null,
    label?: string
  ) => void;
  onUpdateCustomFrame: (patch: Partial<CustomFrameConfig>, coalesceKey?: string | null) => void;
  onFoilLayersChange: (
    next: FoilLayerConfig[] | ((prev: FoilLayerConfig[]) => FoilLayerConfig[]),
    discrete?: boolean,
    coalesceKey?: string | null
  ) => void;
  onAddCustomRarity: (def: CustomRarityDef) => void;
  onUpdateCustomRarity: (def: CustomRarityDef) => void;
  onDeleteCustomRarity: (id: string) => void;
  showCornerMask?: boolean;
  onToggleCornerMask?: () => void;
  onUpdateFormat: (format: CardFormatId) => void;
  onUpdateBleedPreset?: (preset: BleedPresetId) => void;
  onUpdateCustomSize: (
    patch: Partial<CustomCardSize>,
    options?: { discrete?: boolean; coalesceKey?: string | null }
  ) => void;
  onCommitCustomSize: () => void;
  onCancelCustomSize: (snapshot: { format: CardFormatId; customSize: CustomCardSize }) => void;
  onAddCustomIcon: (
    key: string,
    file: File
  ) => Promise<{ ok: boolean; key?: string; renamedFrom?: string; error?: string }>;
  onDeleteCustomIcon: (id: string) => void;
  onUploadArtworkFile: (file: File) => void;
  onUploadOverlayFiles: (files: File[]) => void;
  onUploadMultipleArtworkOrOverlays: (files: File[]) => void;
  onUploadCustomFrameFile: (file: File) => void;
  onUpdateOverlay: (
    id: string,
    patch:
      | Partial<ImageOverlayLayer>
      | ((prev: ImageOverlayLayer) => Partial<ImageOverlayLayer>),
    options?: { discrete?: boolean; coalesceKey?: string | null }
  ) => void;
  onMoveOverlay: (id: string, direction: 'forward' | 'backward') => void;
  onDeleteOverlay: (id: string) => void;
  onResetStyle: () => void;
  onResetPositionsOnly: () => void;
  onResetLayout: () => void;
  onShowStatsLayer: () => void;
  onShowLayer?: (layerId: LayerId) => void;
  onUndo: () => void;
  onRedo: () => void;
  className?: string;
}

export const RightInspector = memo(function RightInspector({
  panelId,
  panelRole,
  panelLabelledBy,
  card,
  activeTab,
  onTabChange,
  viewMode,
  onSwitchTo3D,
  selection = null,
  selectedOverlayId,
  failedOverlayIds,
  failedIconKeys,
  onRetryFailedAssets,
  onSelectOverlay,
  onDuplicateOverlay,
  onUploadCustomFont,
  onSelectCustomFont,
  onDeleteCustomFont,
  textOverflowed,
  truncatedFields,
  globalFileDrag,
  artworkDecodeState,
  frameDecodeState,
  onUpdateContent,
  onCommitInlineEdit,
  onCancelTransform,
  onUpdateArtwork,
  onUpdateStyle,
  onUpdateLayout,
  onUpdateCustomFrame,
  onFoilLayersChange,
  onAddCustomRarity,
  onUpdateCustomRarity,
  onDeleteCustomRarity,
  showCornerMask,
  onToggleCornerMask,
  onUpdateFormat,
  onUpdateBleedPreset,
  onUpdateCustomSize,
  onCommitCustomSize,
  onCancelCustomSize,
  onAddCustomIcon,
  onDeleteCustomIcon,
  onUploadArtworkFile,
  onUploadOverlayFiles,
  onUploadMultipleArtworkOrOverlays,
  onUploadCustomFrameFile,
  onUpdateOverlay,
  onMoveOverlay,
  onDeleteOverlay,
  onResetStyle,
  onResetPositionsOnly,
  onResetLayout,
  onShowStatsLayer,
  onShowLayer,
  onUndo,
  onRedo,
  className = '',
}: RightInspectorProps) {
  const tabRefs = useRef<Partial<Record<InspectorTab, HTMLButtonElement | null>>>({});
  const descHistoryRef = useRef<DescriptionHistoryState>({
    undo: [],
    redo: [],
    lastCard: null,
    lastDesc: null,
  });
  const [sizeUnit, setSizeUnit] = useState<'mm' | 'px'>('mm');

  const statsLayerHidden =
    card.layers.find((layer) => layer.id === 'stats')?.visible === false;
  const frameLayerHidden =
    card.layers.find((layer) => layer.id === 'frame')?.visible === false;
  const titleLayerHidden =
    card.layers.find((layer) => layer.id === 'title')?.visible === false;
  const bodyLayerHidden =
    card.layers.find((layer) => layer.id === 'body')?.visible === false;
  const artworkLayerHidden =
    card.layers.find((layer) => layer.id === 'artwork')?.visible === false;
  const rarityHostLayerId: LayerId = getLayerIdForElement('rarity', card.preset);
  const rarityHostLayerHidden =
    rarityHostLayerId === 'frame' ? frameLayerHidden : titleLayerHidden;
  const rarityHostLayerLabel = rarityHostLayerId === 'frame' ? 'FRAME' : 'TITLE';
  const handleShowRarityHostLayer = useCallback(() => {
    onShowLayer?.(rarityHostLayerId);
  }, [onShowLayer, rarityHostLayerId]);
  const handleShowBodyLayer = useCallback(() => {
    onShowLayer?.('body');
  }, [onShowLayer]);
  const handleShowArtworkLayer = useCallback(() => {
    onShowLayer?.('artwork');
  }, [onShowLayer]);
  const handleShowFrameLayer = useCallback(() => {
    onShowLayer?.('frame');
  }, [onShowLayer]);
  const costLayerHidden =
    !card.style.showCostBadge ||
    card.layers.find((layer) => layer.id === 'cost')?.visible === false;
  const rarityHidden =
    !card.style.showRarityBadge ||
    ((card.preset === 'tcg' || card.preset === 'zine') && frameLayerHidden) ||
    ((card.preset === 'pixel' ||
      card.preset === 'scifi' ||
      card.preset === 'noir' ||
      card.preset === 'minimal') &&
      titleLayerHidden);
  const statsContentHidden = !card.style.showStatsFooter || statsLayerHidden;
  const panelContrastRatio = getWcagContrastRatio(
    card.style.textColor,
    card.style.panelColor
  );
  const hasLowTextContrast = panelContrastRatio !== null && panelContrastRatio < 4.5;

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (currentIndex + 1) % INSPECTOR_TABS.length;
    else if (e.key === 'ArrowLeft')
      nextIdx = (currentIndex - 1 + INSPECTOR_TABS.length) % INSPECTOR_TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = INSPECTOR_TABS.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      const nextTab = INSPECTOR_TABS[nextIdx];
      onTabChange(nextTab);
      tabRefs.current[nextTab]?.focus();
    }
  };

  return (
    <aside
      id={panelId}
      role={panelRole}
      aria-labelledby={panelLabelledBy}
      aria-label={panelLabelledBy ? undefined : 'Card Inspector'}
      className={`w-full lg:w-[296px] xl:w-[330px] shrink-0 bg-white lg:border-l-[3px] border-black flex flex-col overflow-hidden ${className}`}
    >
      {/* Header + Neo-Brutalist Tabs */}
      <div className="shrink-0 p-2.5 pb-0">
        <div className="bg-black text-[#FFE600] px-2 py-1 text-[11px] font-bold tracking-wider uppercase mb-1.5 flex items-center justify-between gap-2">
          <h2>[03] INSPECTOR</h2>
          <span className="text-[10px] text-white">{activeTab.toUpperCase()}</span>
        </div>

        <div
          role="tablist"
          aria-label="Inspector Tabs"
          className="grid grid-cols-3 border-[3px] border-black"
        >
          {INSPECTOR_TABS.map((tab, idx) => {
            const isSelected = activeTab === tab;
            return (
              <button
                key={tab}
                ref={(el) => {
                  tabRefs.current[tab] = el;
                }}
                id={`inspector-tab-${tab}`}
                role="tab"
                type="button"
                aria-selected={isSelected}
                aria-controls={`inspector-panel-${tab}`}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => onTabChange(tab)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`min-h-[26px] py-1 text-[11px] font-bold uppercase cursor-pointer border-r-[3px] last:border-r-0 border-black transition-colors ${
                  isSelected
                    ? 'bg-[#FFE600] text-black'
                    : 'bg-white text-black hover:bg-[#FFF6B3]'
                }`}
              >
                {tab}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto nb-scroll p-2.5">
        <div
          id="inspector-panel-content"
          role="tabpanel"
          aria-labelledby="inspector-tab-content"
          hidden={activeTab !== 'content'}
          className="space-y-2"
        >
          {activeTab === 'content' && (
            <ContentTab
              card={card}
              costLayerHidden={costLayerHidden}
              rarityHidden={rarityHidden}
              statsLayerHidden={statsLayerHidden}
              statsContentHidden={statsContentHidden}
              bodyLayerHidden={bodyLayerHidden}
              onShowBodyLayer={onShowLayer ? handleShowBodyLayer : undefined}
              textOverflowed={textOverflowed}
              truncatedFields={truncatedFields}
              failedIconKeys={failedIconKeys}
              onRetryFailedAssets={onRetryFailedAssets}
              onUpdateContent={onUpdateContent}
              onUpdateStyle={onUpdateStyle}
              onUpdateLayout={onUpdateLayout}
              onAddCustomRarity={onAddCustomRarity}
              onUpdateCustomRarity={onUpdateCustomRarity}
              onDeleteCustomRarity={onDeleteCustomRarity}
              onAddCustomIcon={onAddCustomIcon}
              onDeleteCustomIcon={onDeleteCustomIcon}
              onUndo={onUndo}
              onRedo={onRedo}
              descHistoryRef={descHistoryRef}
            />
          )}
        </div>

        <div
          id="inspector-panel-artwork"
          role="tabpanel"
          aria-labelledby="inspector-tab-artwork"
          hidden={activeTab !== 'artwork'}
          className="space-y-2"
        >
          {activeTab === 'artwork' && (
            <ArtworkTab
              card={card}
              selectedOverlayId={selectedOverlayId}
              failedOverlayIds={failedOverlayIds}
              onRetryFailedAssets={onRetryFailedAssets}
              onSelectOverlay={onSelectOverlay}
              globalFileDrag={globalFileDrag}
              artworkDecodeState={artworkDecodeState}
              frameDecodeState={frameDecodeState}
              frameLayerHidden={frameLayerHidden}
              artworkLayerHidden={artworkLayerHidden}
              onShowArtworkLayer={onShowLayer ? handleShowArtworkLayer : undefined}
              onShowFrameLayer={onShowLayer ? handleShowFrameLayer : undefined}
              onUpdateArtwork={onUpdateArtwork}
              onCommitInlineEdit={onCommitInlineEdit}
              onCancelTransform={onCancelTransform}
              onUpdateStyle={onUpdateStyle}
              onUpdateCustomFrame={onUpdateCustomFrame}
              onUploadArtworkFile={onUploadArtworkFile}
              onUploadOverlayFiles={onUploadOverlayFiles}
              onUploadMultipleArtworkOrOverlays={onUploadMultipleArtworkOrOverlays}
              onUploadCustomFrameFile={onUploadCustomFrameFile}
              onUpdateOverlay={onUpdateOverlay}
              onMoveOverlay={onMoveOverlay}
              onDeleteOverlay={onDeleteOverlay}
              onDuplicateOverlay={onDuplicateOverlay}
            />
          )}
        </div>

        <div
          id="inspector-panel-style"
          role="tabpanel"
          aria-labelledby="inspector-tab-style"
          hidden={activeTab !== 'style'}
          className="space-y-2"
        >
          {activeTab === 'style' && (
            <StyleTab
              card={card}
              viewMode={viewMode}
              selection={selection}
              sizeUnit={sizeUnit}
              onSizeUnitChange={setSizeUnit}
              onSwitchTo3D={onSwitchTo3D}
              hasLowTextContrast={hasLowTextContrast}
              statsLayerHidden={statsLayerHidden}
              showCornerMask={showCornerMask}
              onToggleCornerMask={onToggleCornerMask}
              onUpdateFormat={onUpdateFormat}
              onUpdateBleedPreset={onUpdateBleedPreset}
              onUpdateCustomSize={onUpdateCustomSize}
              onCommitCustomSize={onCommitCustomSize}
              onCancelCustomSize={onCancelCustomSize}
              onCommitInlineEdit={onCommitInlineEdit}
              onCancelTransform={onCancelTransform}
              onUpdateStyle={onUpdateStyle}
              onUpdateLayout={onUpdateLayout}
              onFoilLayersChange={onFoilLayersChange}
              onUploadCustomFont={onUploadCustomFont}
              onSelectCustomFont={onSelectCustomFont}
              onDeleteCustomFont={onDeleteCustomFont}
              onShowStatsLayer={onShowStatsLayer}
              rarityHostLayerHidden={rarityHostLayerHidden}
              rarityHostLayerLabel={rarityHostLayerLabel}
              onShowRarityHostLayer={onShowLayer ? handleShowRarityHostLayer : undefined}
              onResetPositionsOnly={onResetPositionsOnly}
              onResetLayout={onResetLayout}
              onResetStyle={onResetStyle}
            />
          )}
        </div>
      </div>
    </aside>
  );
});
