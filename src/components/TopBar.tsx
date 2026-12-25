import { memo, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  FolderOpen,
  HelpCircle,
  Layers,
  Mail,
  Maximize2,
  Minimize2,
  Redo2,
  Save,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { APP_VERSION, IS_FULL_EDITION } from '../core/edition';
import { ALL_FORMAT_ORDER, resolveCardFormatSpec } from '../core/presets';
import type { BleedPresetId, CardFormatId, CustomCardSize, ViewMode } from '../core/types';

interface TopBarProps {
  format: CardFormatId;
  customSize?: CustomCardSize;
  bleedPreset?: BleedPresetId;
  onFormatChange: (format: CardFormatId) => void;
  showGuides: boolean;
  onToggleGuides: () => void;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  includeBleed: boolean;
  onToggleBleed: () => void;
  isExporting: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onExportPng: () => void;
  onSaveJson: () => void;
  onLoadJsonClick: () => void;
  onOpenFeedback: () => void;
  onOpenGuide: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onOpenRoadmap: () => void;
  onOpenProStudio?: () => void;
}

export const TopBar = memo(function TopBar({
  format,
  customSize,
  bleedPreset,
  onFormatChange,
  showGuides,
  onToggleGuides,
  viewMode,
  onViewModeChange,
  includeBleed,
  onToggleBleed,
  isExporting,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onExportPng,
  onSaveJson,
  onLoadJsonClick,
  onOpenFeedback,
  onOpenGuide,
  isFullscreen,
  onToggleFullscreen,
  onOpenRoadmap,
  onOpenProStudio,
}: TopBarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const moreButtonRef = useRef<HTMLButtonElement | null>(null);
  const is3D = viewMode === '3d';

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 640px)');
    const onMqChange = () => {
      if (mq.matches) {
        setMobileMenuOpen(false);
      }
    };
    onMqChange();
    mq.addEventListener?.('change', onMqChange);
    return () => mq.removeEventListener?.('change', onMqChange);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const raf = requestAnimationFrame(() => {
      const firstFocus = drawerRef.current?.querySelector<HTMLElement>(
        'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])'
      );
      firstFocus?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !drawerRef.current?.contains(target) &&
        !moreButtonRef.current?.contains(target)
      ) {
        setMobileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setMobileMenuOpen(false);
        requestAnimationFrame(() => moreButtonRef.current?.focus());
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen]);

  const headerSpec = resolveCardFormatSpec(format, customSize, bleedPreset);

  return (
    <header
      ref={headerRef}
      className={`relative shrink-0 bg-[#FFE600] border-b-[3px] border-black px-1.5 sm:px-2 py-1 lg:py-1.5 flex flex-wrap ${
        IS_FULL_EDITION ? 'min-[1440px]:flex-nowrap' : 'xl:flex-nowrap'
      } items-center justify-between gap-1 lg:gap-1.5 z-30`}
    >
      {/* Row 1 Left: Brand Lockup */}
      <div className="order-1 flex items-center shrink-0">
        <div className="flex flex-col leading-none">
          <div className="flex items-center gap-1 sm:gap-1.5">
            <h1 className="text-sm sm:text-base 2xl:text-lg font-bold tracking-tight text-black uppercase whitespace-nowrap">
              DeckSlab
            </h1>
            <span className="bg-[#FF2E93] text-black border-2 border-black px-1 py-0.5 text-[10px] font-bold leading-none shadow-[2px_2px_0_0_#000]">
              v{APP_VERSION}
              {IS_FULL_EDITION ? ' PRO' : ''}
            </span>
          </div>
          <p className="hidden xl:block text-[10px] font-bold tracking-wide text-black uppercase mt-0.5 whitespace-nowrap">
            <span className={IS_FULL_EDITION ? 'hidden min-[1660px]:inline' : 'hidden 2xl:inline'}>
              BY MINH27TEN // ZERO-WATERMARK CARD WORKBENCH
            </span>
            <span className={IS_FULL_EDITION ? 'min-[1660px]:hidden' : '2xl:hidden'}>BY MINH27TEN</span>
          </p>
        </div>
      </div>

      {/* Row 2 on <640px mobile / Center on >=640px: Format, Bleed (mobile), Guides (tablet+), 2D/3D */}
      <div className="order-3 sm:order-2 w-full sm:w-auto min-w-0 max-w-full flex items-center justify-between sm:justify-start gap-1 lg:gap-1.5">
        {/* Card Format Selector */}
        <div className="flex-1 sm:flex-initial min-w-0 flex items-center bg-white border-2 border-black px-1 sm:px-1.5 py-0.5 shadow-[2px_2px_0_0_#000] min-h-[26px]">
          <select
            aria-label="Card Format"
            value={format}
            onChange={(e) => onFormatChange(e.target.value as CardFormatId)}
            className="w-full sm:w-auto bg-white text-black text-[10px] sm:text-[10.5px] min-[1440px]:text-[11px] font-bold cursor-pointer sm:max-w-[128px] xl:max-w-[144px] 2xl:max-w-[200px]"
          >
            {ALL_FORMAT_ORDER.map((id) => {
              const spec = resolveCardFormatSpec(id, customSize, bleedPreset);
              return (
                <option key={id} value={id}>
                  {spec.compactLabel}
                </option>
              );
            })}
          </select>
        </div>

        {/* Desktop Undo / Redo lives alongside Format on sm+ */}
        <div className="hidden sm:flex border-2 border-black bg-white shadow-[2px_2px_0_0_#000] shrink-0">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="min-w-[24px] min-h-[24px] px-1.5 py-0.5 text-black border-2 border-transparent enabled:hover:bg-[#FFF6B3] disabled:bg-[#FFF6B3] disabled:text-black disabled:border-black disabled:border-dashed disabled:cursor-not-allowed cursor-pointer flex items-center justify-center"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <span aria-hidden="true" className="w-[2px] bg-black self-stretch shrink-0" />
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
            className="min-w-[24px] min-h-[24px] px-1.5 py-0.5 text-black border-2 border-transparent enabled:hover:bg-[#FFF6B3] disabled:bg-[#FFF6B3] disabled:text-black disabled:border-black disabled:border-dashed disabled:cursor-not-allowed cursor-pointer flex items-center justify-center"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Print Guides Toggle (hidden behind MORE on <640px mobile) */}
        <button
          type="button"
          onClick={onToggleGuides}
          disabled={is3D}
          aria-pressed={showGuides && !is3D}
          title={
            is3D
              ? 'Print guides are available in 2D Edit mode'
              : 'Toggle visual print guides (Bleed / Trim / Safe / Die-Cut) — never baked into PNG export'
          }
          className={`hidden sm:flex min-h-[26px] nb-btn-sm px-1.5 py-0.5 text-[10px] min-[1440px]:text-[10.5px] font-bold uppercase whitespace-nowrap items-center gap-1 disabled:bg-[#FFF6B3] disabled:text-black disabled:border-black disabled:line-through disabled:shadow-none disabled:cursor-not-allowed ${
            showGuides && !is3D
              ? 'bg-black text-[#FFE600] cursor-pointer'
              : 'bg-white text-black hover:bg-[#FFF6B3] cursor-pointer'
          }`}
        >
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden 2xl:inline">
            {is3D ? 'GUIDES (2D)' : `GUIDES: ${showGuides ? 'ON' : 'OFF'}`}
          </span>
          <span className="2xl:hidden">
            {is3D ? 'GUIDES (2D)' : showGuides ? 'GUIDES:ON' : 'GUIDES'}
          </span>
        </button>

        {/* 2D Edit vs 3D Foil Mode Switcher */}
        <div
          role="group"
          aria-label="Workspace View Mode"
          className="flex border-2 border-black bg-white shadow-[2px_2px_0_0_#000] shrink-0"
        >
          <button
            type="button"
            onClick={() => onViewModeChange('2d')}
            aria-pressed={viewMode === '2d'}
            className={`min-h-[24px] px-1.5 py-0.5 text-[10px] min-[1440px]:text-[10.5px] font-bold uppercase whitespace-nowrap cursor-pointer border-r-2 border-black transition-colors ${
              viewMode === '2d'
                ? 'bg-black text-[#FFE600]'
                : 'bg-white text-black hover:bg-[#FFF6B3]'
            }`}
          >
            2D EDIT
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('3d')}
            aria-pressed={viewMode === '3d'}
            className={`min-h-[24px] px-1.5 py-0.5 text-[10px] min-[1440px]:text-[10.5px] font-bold uppercase whitespace-nowrap cursor-pointer flex items-center gap-1 transition-colors ${
              viewMode === '3d'
                ? 'bg-[#FF2E93] text-black'
                : 'bg-white text-black hover:bg-[#FFF6B3]'
            }`}
          >
            <Sparkles className="w-3 h-3 shrink-0" />
            <span className="hidden 2xl:inline">3D FOIL PREVIEW</span>
            <span className="2xl:hidden">3D FOIL</span>
          </button>
        </div>
      </div>

      {/* Row 1 Right on <640px / Right Actions on >=640px */}
      <div className="order-2 sm:order-3 min-w-0 max-w-full flex items-center gap-1 lg:gap-1.5 shrink-0">
        {/* Mobile Undo / Redo on Row 1 */}
        <div className="flex sm:hidden border-2 border-black bg-white shadow-[2px_2px_0_0_#000] shrink-0">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="min-w-[24px] min-h-[24px] px-1 py-0.5 text-black border-2 border-transparent enabled:hover:bg-[#FFF6B3] disabled:bg-[#FFF6B3] disabled:text-black disabled:border-black disabled:border-dashed disabled:cursor-not-allowed cursor-pointer flex items-center justify-center"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <span aria-hidden="true" className="w-[2px] bg-black self-stretch shrink-0" />
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
            className="min-w-[24px] min-h-[24px] px-1 py-0.5 text-black border-2 border-transparent enabled:hover:bg-[#FFF6B3] disabled:bg-[#FFF6B3] disabled:text-black disabled:border-black disabled:border-dashed disabled:cursor-not-allowed cursor-pointer flex items-center justify-center"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <label
          title={`Include ${headerSpec.bleedMm}mm (${headerSpec.bleedPresetLabel}) print bleed around card trim edge; unticked (0mm Bleed) clips content strictly to Safe Area`}
          className="hidden sm:flex min-h-[26px] items-center gap-1 bg-white border-2 border-black px-1 sm:px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer select-none shadow-[2px_2px_0_0_#000]"
        >
          <input
            type="checkbox"
            checked={includeBleed}
            onChange={onToggleBleed}
            className="w-3.5 h-3.5 accent-[#FF2E93] cursor-pointer"
          />
          <span className="whitespace-nowrap hidden 2xl:inline">+{headerSpec.bleedMm}mm Bleed</span>
          <span className="whitespace-nowrap 2xl:hidden">+Bleed</span>
        </label>

        <button
          type="button"
          onClick={onExportPng}
          disabled={isExporting}
          title={
            is3D
              ? 'Exports flat 2D 300 DPI print PNG (without foil overlay). Use SNAPSHOT in 3D view to capture foil.'
              : 'Export 300 DPI PNG (zero watermark, no guides)'
          }
          className="min-h-[26px] nb-btn bg-[#FF2E93] text-black px-1.5 sm:px-2 2xl:px-2.5 py-0.5 text-[10px] sm:text-[10.5px] 2xl:text-[11px] font-bold uppercase whitespace-nowrap cursor-pointer flex items-center gap-1 hover:bg-black hover:text-[#FFE600] disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:shadow-none disabled:cursor-wait"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden 2xl:inline">
            {isExporting
              ? 'EXPORTING...'
              : is3D
                ? 'EXPORT 2D PNG'
                : 'EXPORT 300 DPI PNG'}
          </span>
          <span className="2xl:hidden">
            {isExporting ? 'EXPORTING...' : is3D ? '2D PNG' : 'EXPORT PNG'}
          </span>
        </button>

        <button
          ref={moreButtonRef}
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          aria-expanded={mobileMenuOpen}
          aria-controls="topbar-more-drawer"
          aria-label="Toggle more actions"
          className="sm:hidden min-h-[26px] nb-btn-sm bg-white text-black px-1.5 py-0.5 text-[10px] font-bold uppercase flex items-center gap-0.5 cursor-pointer"
        >
          <span>MORE</span>
          {mobileMenuOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>

        {/* Desktop & Tablet inline secondary actions; Mobile floating drawer */}
        <div
          ref={drawerRef}
          id="topbar-more-drawer"
          onBlur={() => {
            if (!mobileMenuOpen) return;
            requestAnimationFrame(() => {
              const active = document.activeElement;
              if (!active || active === document.body) return;
              if (
                drawerRef.current &&
                !drawerRef.current.contains(active) &&
                active !== moreButtonRef.current
              ) {
                setMobileMenuOpen(false);
              }
            });
          }}
          className={`${
            mobileMenuOpen
              ? 'absolute left-0 right-0 top-full bg-[#FFE600] border-b-[3px] border-black shadow-[0_6px_0_0_#000] px-2 py-2 flex flex-wrap items-center gap-1.5 z-40'
              : 'hidden'
          } sm:static sm:bg-transparent sm:border-b-0 sm:shadow-none sm:px-0 sm:py-0 sm:flex sm:w-auto items-center gap-1 lg:gap-1.5`}
        >
          <label
            title={`Include ${headerSpec.bleedMm}mm (${headerSpec.bleedPresetLabel}) print bleed around card trim edge; unticked (0mm Bleed) clips content strictly to Safe Area`}
            className="sm:hidden min-h-[26px] flex items-center gap-1 bg-white border-2 border-black px-2 py-0.5 text-[10px] font-bold uppercase cursor-pointer select-none shadow-[2px_2px_0_0_#000]"
          >
            <input
              type="checkbox"
              checked={includeBleed}
              onChange={onToggleBleed}
              className="w-3.5 h-3.5 accent-[#FF2E93] cursor-pointer"
            />
            <span className="whitespace-nowrap">+{headerSpec.bleedMm}mm Bleed</span>
          </label>

          <button
            type="button"
            onClick={() => {
              const wasOpen = mobileMenuOpen;
              onToggleGuides();
              setMobileMenuOpen(false);
              if (wasOpen) {
                requestAnimationFrame(() => moreButtonRef.current?.focus());
              }
            }}
            disabled={is3D}
            aria-pressed={showGuides && !is3D}
            title={
              is3D
                ? 'Print guides are available in 2D Edit mode'
                : 'Toggle visual print guides (Bleed / Trim / Safe / Die-Cut) — never baked into PNG export'
            }
            className={`sm:hidden min-h-[26px] nb-btn-sm px-2 py-0.5 text-[10px] font-bold uppercase whitespace-nowrap flex items-center gap-1 disabled:bg-[#FFF6B3] disabled:text-black disabled:border-black disabled:line-through disabled:shadow-none disabled:cursor-not-allowed ${
              showGuides && !is3D ? 'bg-black text-[#FFE600]' : 'bg-white text-black'
            }`}
          >
            <Layers className="w-3 h-3 shrink-0" />
            <span>{is3D ? 'GUIDES (2D)' : `GUIDES: ${showGuides ? 'ON' : 'OFF'}`}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const wasOpen = mobileMenuOpen;
              onSaveJson();
              setMobileMenuOpen(false);
              if (wasOpen) {
                requestAnimationFrame(() => moreButtonRef.current?.focus());
              }
            }}
            title="Save current card state as .JSON (Ctrl+S)"
            aria-label="Save .JSON"
            className="min-h-[26px] nb-btn-sm bg-white text-black hover:bg-[#FFF6B3] px-1.5 py-0.5 text-[10px] 2xl:text-[10.5px] font-bold uppercase whitespace-nowrap cursor-pointer flex items-center gap-1"
          >
            <Save className="w-3.5 h-3.5 shrink-0" />
            <span className="xl:hidden">SAVE</span>
            <span className="hidden xl:inline">SAVE .JSON</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const wasOpen = mobileMenuOpen;
              onLoadJsonClick();
              setMobileMenuOpen(false);
              if (wasOpen) {
                requestAnimationFrame(() => moreButtonRef.current?.focus());
              }
            }}
            title="Load a saved DeckSlab .JSON card file"
            aria-label="Load .JSON"
            className="min-h-[26px] nb-btn-sm bg-white text-black hover:bg-[#FFF6B3] px-1.5 py-0.5 text-[10px] 2xl:text-[10.5px] font-bold uppercase whitespace-nowrap cursor-pointer flex items-center gap-1"
          >
            <FolderOpen className="w-3.5 h-3.5 shrink-0" />
            <span className="xl:hidden">LOAD</span>
            <span className="hidden xl:inline">LOAD .JSON</span>
          </button>

          <button
            type="button"
            data-testid="topbar-guide-btn"
            onClick={() => {
              onOpenGuide();
              setMobileMenuOpen(false);
            }}
            aria-label="Quick start guide"
            title="Quick Start & Shortcuts (?)"
            className="min-w-[26px] min-h-[26px] nb-btn-sm bg-white text-black hover:bg-[#FFF6B3] px-1.5 py-0.5 text-[10px] font-bold uppercase whitespace-nowrap cursor-pointer flex items-center justify-center"
          >
            <HelpCircle className="w-3.5 h-3.5 shrink-0" />
          </button>

          <button
            type="button"
            data-testid="topbar-fullscreen-btn"
            onClick={() => {
              onToggleFullscreen();
              setMobileMenuOpen(false);
            }}
            aria-pressed={isFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit fullscreen (Esc / F11)' : 'Fullscreen workspace (F11)'}
            className={`min-w-[26px] min-h-[26px] nb-btn-sm px-1.5 py-0.5 text-[10px] font-bold uppercase whitespace-nowrap cursor-pointer flex items-center justify-center ${
              isFullscreen
                ? 'bg-[#FF2E93] text-black hover:bg-[#FFE600]'
                : 'bg-white text-black hover:bg-[#FFF6B3]'
            }`}
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            data-testid="topbar-feedback-btn"
            onClick={() => {
              onOpenFeedback();
              setMobileMenuOpen(false);
            }}
            aria-label="Feedback"
            title="Send bug report or feature request (minh27ten@gmail.com)"
            className="min-w-[26px] min-h-[26px] nb-btn-sm bg-white text-black hover:bg-[#FFF6B3] px-1.5 py-0.5 text-[10px] 2xl:text-[10.5px] font-bold uppercase whitespace-nowrap cursor-pointer flex items-center justify-center gap-1"
          >
            <Mail className="w-3.5 h-3.5 shrink-0" />
            <span className="sm:hidden xl:inline">FEEDBACK</span>
          </button>

          {IS_FULL_EDITION && onOpenProStudio && (
            <button
              type="button"
              data-testid="topbar-pro-studio-btn"
              onClick={() => {
                onOpenProStudio();
                setMobileMenuOpen(false);
              }}
              title="Open DeckSlab Pro Deck Studio (Ctrl+Shift+D)"
              className="min-h-[26px] nb-btn-sm bg-[#FF2E93] text-black hover:bg-black hover:text-[#FFE600] px-1.5 2xl:px-2 py-0.5 text-[10px] 2xl:text-[10.5px] font-bold uppercase whitespace-nowrap cursor-pointer flex items-center gap-1"
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>DECK STUDIO</span>
            </button>
          )}

          <button
            type="button"
            data-testid="topbar-roadmap-btn"
            onClick={() => {
              onOpenRoadmap();
              setMobileMenuOpen(false);
            }}
            className="min-h-[26px] nb-btn-sm bg-black text-[#FFE600] hover:bg-[#FFE600] hover:text-black px-1.5 2xl:px-2 py-0.5 text-[10px] 2xl:text-[10.5px] font-bold uppercase whitespace-nowrap cursor-pointer flex items-center"
          >
            <span className="hidden 2xl:inline">
              {IS_FULL_EDITION ? 'PRO EDITION' : 'PRO FEATURES'}
            </span>
            <span className="2xl:hidden">
              {IS_FULL_EDITION ? 'PRO' : 'FEATURES'}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
});
