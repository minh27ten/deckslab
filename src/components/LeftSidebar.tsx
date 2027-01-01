import { memo, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  FolderClock,
  Pencil,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  canMoveOverlay,
  CARD_PRESETS,
  groupOverlaysByBaseLayer,
  MAX_CUSTOM_PRESETS,
  PRESET_ORDER,
} from '../core/presets';
import { SAMPLE_CARDS } from '../core/sampleCards';
import type {
  CanvasSelection,
  CustomPresetDef,
  ImageOverlayLayer,
  LayerConfig,
  LayerId,
  PresetId,
} from '../core/types';
import { MAX_WORKSPACE_SLOTS, type WorkspaceSlotMeta } from '../core/workspaceStorage';

interface LeftSidebarProps {
  panelId?: string;
  panelRole?: 'tabpanel';
  panelLabelledBy?: string;
  activePreset: PresetId;
  activeSampleId: string | null;
  layers: LayerConfig[];
  workspaceSlots: WorkspaceSlotMeta[];
  activeSlotId: string | null;
  isSavingSlot?: boolean;
  onSaveWorkspaceSlot: (name?: string, forceNew?: boolean) => void;
  onLoadWorkspaceSlot: (slotId: string) => void;
  onRenameWorkspaceSlot?: (slotId: string, newName: string) => void;
  onDeleteWorkspaceSlot: (slotId: string) => void;
  onSelectPreset: (presetId: PresetId) => void;
  customPresets: CustomPresetDef[];
  activeCustomPresetId?: string | null;
  onSaveCustomPreset: (name?: string, overwriteId?: string) => void;
  onApplyCustomPreset: (presetId: string) => void;
  onRenameCustomPreset?: (presetId: string, newName: string) => void;
  onDeleteCustomPreset: (presetId: string) => void;
  onExportCustomPreset: (presetId: string) => void;
  onImportCustomPresetJson: (file: File) => void;
  onSelectSample: (sampleId: string) => void;
  onNewBlankCard: () => void;
  onResetWorkspace: () => void;
  onResetLayers: () => void;
  onToggleLayer: (id: LayerId) => void;
  onMoveLayer: (id: LayerId, direction: 'forward' | 'backward') => void;
  highlightedLayerId?: LayerId | null;
  overlayCountsByLayerId?: Partial<Record<LayerId, number>>;
  overlays?: ImageOverlayLayer[];
  selection?: CanvasSelection;
  onSelectLayer?: (id: LayerId) => void;
  onSelectOverlay?: (id: string) => void;
  onToggleOverlay?: (id: string) => void;
  onMoveOverlay?: (id: string, direction: 'forward' | 'backward') => void;
  onDeleteOverlay?: (id: string) => void;
  onDuplicateOverlay?: (id: string) => void;
  className?: string;
}

const COMPACT_PRESET_TITLES: Record<PresetId, string> = {
  tcg: 'TCG / Rogue',
  pixel: 'Pixel / RPG',
  zine: 'Zine / OSR',
  scifi: 'Sci-Fi HUD',
  noir: 'Gothic Noir',
  minimal: 'Modern Euro',
};

export const LeftSidebar = memo(function LeftSidebar({
  panelId,
  panelRole,
  panelLabelledBy,
  activePreset,
  activeSampleId,
  layers,
  workspaceSlots,
  activeSlotId,
  isSavingSlot = false,
  onSaveWorkspaceSlot,
  onLoadWorkspaceSlot,
  onRenameWorkspaceSlot,
  onDeleteWorkspaceSlot,
  onSelectPreset,
  customPresets,
  activeCustomPresetId = null,
  onSaveCustomPreset,
  onApplyCustomPreset,
  onRenameCustomPreset,
  onDeleteCustomPreset,
  onExportCustomPreset,
  onImportCustomPresetJson,
  onSelectSample,
  onNewBlankCard,
  onResetWorkspace,
  onResetLayers,
  onToggleLayer,
  onMoveLayer,
  highlightedLayerId = null,
  overlayCountsByLayerId,
  overlays = [],
  selection = null,
  onSelectLayer,
  onSelectOverlay,
  onToggleOverlay,
  onMoveOverlay,
  onDeleteOverlay,
  onDuplicateOverlay,
  className = '',
}: LeftSidebarProps) {
  // Render top-of-stack first so the topmost visible layer is at the top of the list
  const displayLayers = [...layers].reverse();
  const overlaysByBaseLayer = groupOverlaysByBaseLayer(overlays, layers.length);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmOverwriteSlotId, setConfirmOverwriteSlotId] = useState<string | null>(null);
  const [confirmOverwritePresetId, setConfirmOverwritePresetId] = useState<string | null>(null);
  const [confirmDeleteSlotId, setConfirmDeleteSlotId] = useState<string | null>(null);
  const [confirmDeletePresetId, setConfirmDeletePresetId] = useState<string | null>(null);
  const [confirmDeleteOverlayId, setConfirmDeleteOverlayId] = useState<string | null>(null);
  const [confirmEvictSlot, setConfirmEvictSlot] = useState(false);
  const [confirmEvictPresetAction, setConfirmEvictPresetAction] = useState<'save' | 'import' | null>(null);
  const [renamingSlotId, setRenamingSlotId] = useState<string | null>(null);
  const [renamingSlotDraft, setRenamingSlotDraft] = useState('');
  const [renamingPresetId, setRenamingPresetId] = useState<string | null>(null);
  const [renamingPresetDraft, setRenamingPresetDraft] = useState('');
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [customPresetsOpen, setCustomPresetsOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [slotNameDraft, setSlotNameDraft] = useState('');
  const [customPresetName, setCustomPresetName] = useState('');
  const presetFileInputRef = useRef<HTMLInputElement | null>(null);
  const presetNameInputRef = useRef<HTMLInputElement | null>(null);
  const slotNewBtnRef = useRef<HTMLButtonElement | null>(null);
  const slotBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const slotRenameBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const presetSaveBtnRef = useRef<HTMLButtonElement | null>(null);
  const presetBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const presetRenameBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const layerFwdBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const layerBwdBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const ovFwdBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const ovBwdBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const ovDeleteBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const ovToggleBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const resetLayersBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (selection?.kind === 'overlay') {
      setLayersOpen(true);
    }
  }, [selection?.kind]);
  const confirmTimerRef = useRef<number | null>(null);
  const overwriteTimerRef = useRef<number | null>(null);
  const deleteTimerRef = useRef<number | null>(null);
  const overlayDeleteTimerRef = useRef<number | null>(null);
  const evictTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setConfirmOverwriteSlotId(null);
    setRenamingSlotId(null);
  }, [activeSlotId]);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
      }
      if (overwriteTimerRef.current !== null) {
        window.clearTimeout(overwriteTimerRef.current);
      }
      if (deleteTimerRef.current !== null) {
        window.clearTimeout(deleteTimerRef.current);
      }
      if (overlayDeleteTimerRef.current !== null) {
        window.clearTimeout(overlayDeleteTimerRef.current);
      }
      if (evictTimerRef.current !== null) {
        window.clearTimeout(evictTimerRef.current);
      }
    };
  }, []);

  const armEvictConfirm = (kind: 'slot' | 'preset-save' | 'preset-import') => {
    setConfirmEvictSlot(kind === 'slot');
    setConfirmEvictPresetAction(
      kind === 'preset-save' ? 'save' : kind === 'preset-import' ? 'import' : null
    );
    if (evictTimerRef.current !== null) {
      window.clearTimeout(evictTimerRef.current);
    }
    evictTimerRef.current = window.setTimeout(() => {
      setConfirmEvictSlot(false);
      setConfirmEvictPresetAction(null);
      evictTimerRef.current = null;
    }, 3000);
  };

  const toggleSessionsOpen = () => {
    if (sessionsOpen) {
      setSlotNameDraft('');
      setConfirmEvictSlot(false);
      setRenamingSlotId(null);
      setSessionsOpen(false);
    } else {
      setSessionsOpen(true);
    }
  };

  const toggleCustomPresetsOpen = () => {
    if (customPresetsOpen) {
      setCustomPresetName('');
      setConfirmEvictPresetAction(null);
      setRenamingPresetId(null);
      setCustomPresetsOpen(false);
    } else {
      setCustomPresetsOpen(true);
    }
  };

  const clearOverwriteConfirm = () => {
    if (overwriteTimerRef.current !== null) {
      window.clearTimeout(overwriteTimerRef.current);
      overwriteTimerRef.current = null;
    }
    setConfirmOverwriteSlotId(null);
    setConfirmOverwritePresetId(null);
  };

  const activeSlot = activeSlotId
    ? workspaceSlots.find((s) => s.id === activeSlotId) ?? null
    : null;
  const activeCustomPreset = activeCustomPresetId
    ? customPresets.find((p) => p.id === activeCustomPresetId) ?? null
    : null;
  const atSlotLimit = workspaceSlots.length >= MAX_WORKSPACE_SLOTS;
  const atCustomPresetLimit = customPresets.length >= MAX_CUSTOM_PRESETS;

  const createNewSlotGuarded = () => {
    if (isSavingSlot) return;
    clearOverwriteConfirm();
    if (atSlotLimit && !confirmEvictSlot) {
      setSessionsOpen(true);
      armEvictConfirm('slot');
      return;
    }
    setConfirmEvictSlot(false);
    const name = sessionsOpen ? slotNameDraft.trim() || undefined : undefined;
    onSaveWorkspaceSlot(name, true);
    setSlotNameDraft('');
    setSessionsOpen(true);
  };

  const saveNewCustomPresetGuarded = () => {
    if (atCustomPresetLimit && confirmEvictPresetAction !== 'save') {
      setCustomPresetsOpen(true);
      armEvictConfirm('preset-save');
      return;
    }
    setConfirmEvictPresetAction(null);
    const name = customPresetsOpen ? customPresetName.trim() || undefined : undefined;
    onSaveCustomPreset(name);
    setCustomPresetName('');
    setCustomPresetsOpen(true);
  };

  const handleHeaderSaveSlot = () => {
    if (isSavingSlot) return;
    if (activeSlot) {
      if (confirmOverwriteSlotId === activeSlot.id) {
        clearOverwriteConfirm();
        onSaveWorkspaceSlot(undefined, false);
        setSessionsOpen(true);
        return;
      }
      setConfirmOverwritePresetId(null);
      setConfirmOverwriteSlotId(activeSlot.id);
      if (overwriteTimerRef.current !== null) window.clearTimeout(overwriteTimerRef.current);
      overwriteTimerRef.current = window.setTimeout(() => {
        setConfirmOverwriteSlotId(null);
        overwriteTimerRef.current = null;
      }, 3000);
      return;
    }
    createNewSlotGuarded();
  };

  const handleHeaderSaveCustomPreset = () => {
    if (!customPresetsOpen) {
      setCustomPresetsOpen(true);
      requestAnimationFrame(() => presetNameInputRef.current?.focus());
      return;
    }
    saveNewCustomPresetGuarded();
  };

  const armOverwritePreset = (presetId: string, presetName: string) => {
    if (confirmOverwritePresetId === presetId) {
      clearOverwriteConfirm();
      onSaveCustomPreset(presetName, presetId);
      return;
    }
    setConfirmOverwriteSlotId(null);
    setConfirmOverwritePresetId(presetId);
    if (overwriteTimerRef.current !== null) window.clearTimeout(overwriteTimerRef.current);
    overwriteTimerRef.current = window.setTimeout(() => {
      setConfirmOverwritePresetId(null);
      overwriteTimerRef.current = null;
    }, 3000);
  };

  const armDeleteSlot = (slotId: string) => {
    if (confirmDeleteSlotId === slotId) {
      if (deleteTimerRef.current !== null) {
        window.clearTimeout(deleteTimerRef.current);
        deleteTimerRef.current = null;
      }
      const idx = workspaceSlots.findIndex((s) => s.id === slotId);
      const fallbackSlot =
        workspaceSlots[idx + 1] ?? workspaceSlots[idx - 1] ?? null;
      setConfirmDeleteSlotId(null);
      setConfirmEvictSlot(false);
      onDeleteWorkspaceSlot(slotId);
      requestAnimationFrame(() => {
        if (fallbackSlot) {
          slotBtnRefs.current[fallbackSlot.id]?.focus();
        } else {
          slotNewBtnRef.current?.focus();
        }
      });
      return;
    }
    setConfirmDeletePresetId(null);
    setConfirmDeleteSlotId(slotId);
    if (deleteTimerRef.current !== null) window.clearTimeout(deleteTimerRef.current);
    deleteTimerRef.current = window.setTimeout(() => {
      setConfirmDeleteSlotId(null);
      deleteTimerRef.current = null;
    }, 3000);
  };

  const armDeletePreset = (presetId: string) => {
    if (confirmDeletePresetId === presetId) {
      if (deleteTimerRef.current !== null) {
        window.clearTimeout(deleteTimerRef.current);
        deleteTimerRef.current = null;
      }
      const idx = customPresets.findIndex((p) => p.id === presetId);
      const fallbackPreset =
        customPresets[idx + 1] ?? customPresets[idx - 1] ?? null;
      setConfirmDeletePresetId(null);
      setConfirmEvictPresetAction(null);
      onDeleteCustomPreset(presetId);
      requestAnimationFrame(() => {
        if (fallbackPreset) {
          presetBtnRefs.current[fallbackPreset.id]?.focus();
        } else {
          presetSaveBtnRef.current?.focus();
        }
      });
      return;
    }
    setConfirmDeleteSlotId(null);
    setConfirmDeletePresetId(presetId);
    if (deleteTimerRef.current !== null) window.clearTimeout(deleteTimerRef.current);
    deleteTimerRef.current = window.setTimeout(() => {
      setConfirmDeletePresetId(null);
      deleteTimerRef.current = null;
    }, 3000);
  };

  const handleResetClick = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
      }
      confirmTimerRef.current = window.setTimeout(() => {
        setConfirmReset(false);
        confirmTimerRef.current = null;
      }, 3000);
      return;
    }
    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
    setConfirmReset(false);
    onResetWorkspace();
  };

  return (
    <aside
      id={panelId}
      role={panelRole}
      aria-labelledby={panelLabelledBy}
      aria-label={panelLabelledBy ? undefined : 'Presets, Sessions and Layers'}
      className={`w-full lg:w-[244px] xl:w-[268px] shrink-0 bg-white lg:border-r-[3px] border-black flex flex-col overflow-hidden ${className}`}
    >
      <div className="flex-1 overflow-y-auto nb-scroll p-2 space-y-2.5">
        {/* [00] WORKSPACES (Saved Progress Slots) */}
        <section aria-labelledby="workspaces-heading" className="border-2 border-black bg-[#FFF6B3]">
          <div className="bg-black text-[#FFE600] px-1.5 py-1 text-[10px] font-bold tracking-normal uppercase flex flex-wrap items-center justify-between gap-1 min-w-0">
            <h2 id="workspaces-heading" className="min-w-0">
              <button
                type="button"
                onClick={toggleSessionsOpen}
                aria-expanded={sessionsOpen}
                aria-controls="sidebar-sessions-panel"
                className="min-h-[24px] flex items-center gap-1 text-left cursor-pointer min-w-0"
              >
                {sessionsOpen ? (
                  <ChevronDown className="w-3 h-3 shrink-0" />
                ) : (
                  <ChevronRight className="w-3 h-3 shrink-0" />
                )}
                <FolderClock className="w-3.5 h-3.5 shrink-0" />
                <span className="whitespace-nowrap">
                  [00] SESSIONS ({workspaceSlots.length}/{MAX_WORKSPACE_SLOTS})
                </span>
              </button>
            </h2>
            <button
              type="button"
              disabled={isSavingSlot}
              onClick={handleHeaderSaveSlot}
              title={
                isSavingSlot
                  ? 'Saving session...'
                  : activeSlot
                    ? confirmOverwriteSlotId === activeSlot.id
                      ? `Click again to overwrite session "${activeSlot.name}"`
                      : `Update active session "${activeSlot.name}"`
                    : atSlotLimit && confirmEvictSlot
                      ? `Session limit (${MAX_WORKSPACE_SLOTS}/${MAX_WORKSPACE_SLOTS}) full: click again to save & remove oldest`
                      : 'Save current card as a named session slot'
              }
              className={`min-h-[24px] px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-0.5 shrink-0 disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:shadow-none disabled:cursor-wait ${
                (activeSlot && confirmOverwriteSlotId === activeSlot.id) ||
                (!activeSlot && atSlotLimit && confirmEvictSlot)
                  ? 'bg-[#FF2E93] text-black'
                  : 'bg-[#FFE600] hover:bg-[#FF2E93] text-black'
              }`}
            >
              <BookmarkPlus className="w-2.5 h-2.5 shrink-0" />
              <span>
                {isSavingSlot
                  ? 'SAVING'
                  : activeSlot && confirmOverwriteSlotId === activeSlot.id
                    ? 'UPDATE?'
                    : !activeSlot && atSlotLimit && confirmEvictSlot
                      ? 'EVICT OLDEST?'
                      : 'SAVE'}
              </span>
            </button>
          </div>

          {!sessionsOpen && activeSlot && (
            <button
              type="button"
              onClick={() => setSessionsOpen(true)}
              className="w-full min-h-[24px] px-2 py-0.5 border-t border-black bg-white hover:bg-[#FFE600] text-[10px] font-bold text-black flex items-center justify-between gap-1 cursor-pointer text-left"
            >
              <span className="truncate">ACTIVE: {activeSlot.name}</span>
              <span className="bg-black text-[#FFE600] px-1 text-[10px] uppercase shrink-0">
                {activeSlot.preset}
              </span>
            </button>
          )}

          <div
            id="sidebar-sessions-panel"
            hidden={!sessionsOpen}
            className={sessionsOpen ? 'p-1.5 space-y-1.5' : undefined}
          >
            {sessionsOpen ? (
              <>
              <div className="flex gap-1">
                <input
                  type="text"
                  maxLength={48}
                  value={slotNameDraft}
                  onChange={(e) => setSlotNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229 || e.repeat) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      createNewSlotGuarded();
                    }
                  }}
                  placeholder="Session name (optional)"
                  aria-label="New session name"
                  className="flex-1 min-w-0 bg-white border border-black px-1.5 py-0.5 text-[10px] font-bold"
                />
                <button
                  ref={slotNewBtnRef}
                  type="button"
                  disabled={isSavingSlot}
                  onClick={createNewSlotGuarded}
                  title={
                    isSavingSlot
                      ? 'Saving session...'
                      : atSlotLimit && confirmEvictSlot
                        ? `Session limit (${MAX_WORKSPACE_SLOTS}/${MAX_WORKSPACE_SLOTS}) reached: click again to remove oldest`
                        : 'Create a new saved session slot'
                  }
                  className="min-h-[24px] bg-[#FF2E93] hover:bg-black hover:text-[#FFE600] text-black border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer shrink-0 disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:shadow-none disabled:cursor-wait"
                >
                  {isSavingSlot
                    ? 'SAVING'
                    : atSlotLimit && confirmEvictSlot
                      ? 'EVICT OLDEST?'
                      : '+ NEW'}
                </button>
              </div>

              {workspaceSlots.length === 0 ? (
                <p className="text-[10px] font-bold text-black px-1">
                  Auto-draft saves automatically. Save named slots here to switch cards anytime.
                </p>
              ) : (
                <ul className="space-y-1 max-h-36 overflow-y-auto nb-scroll p-1">
                  {workspaceSlots.map((slot) => {
                    const isActive = activeSlotId === slot.id;
                    const confirmingDelete = confirmDeleteSlotId === slot.id;
                    const isRenaming = renamingSlotId === slot.id;
                    if (isRenaming) {
                      const commitRename = () => {
                        const trimmed = renamingSlotDraft.trim();
                        setRenamingSlotId(null);
                        if (trimmed && trimmed !== slot.name) {
                          onRenameWorkspaceSlot?.(slot.id, trimmed);
                        }
                      };
                      return (
                        <li key={slot.id} className="flex items-center gap-1">
                          <input
                            type="text"
                            maxLength={48}
                            autoFocus
                            value={renamingSlotDraft}
                            aria-label={`Rename session ${slot.name}`}
                            onChange={(e) => setRenamingSlotDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitRename();
                                requestAnimationFrame(() =>
                                  slotRenameBtnRefs.current[slot.id]?.focus()
                                );
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                setRenamingSlotId(null);
                                requestAnimationFrame(() =>
                                  slotRenameBtnRefs.current[slot.id]?.focus()
                                );
                              }
                            }}
                            className="flex-1 min-w-0 min-h-[24px] bg-white border border-black px-1.5 py-0.5 text-[10px] font-bold"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              commitRename();
                              requestAnimationFrame(() =>
                                slotRenameBtnRefs.current[slot.id]?.focus()
                              );
                            }}
                            aria-label="Save session name"
                            className="border border-black bg-[#FFE600] hover:bg-black hover:text-[#FFE600] p-1 min-w-[24px] min-h-[24px] flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingSlotId(null);
                              requestAnimationFrame(() =>
                                slotRenameBtnRefs.current[slot.id]?.focus()
                              );
                            }}
                            aria-label="Cancel rename session"
                            className="border border-black bg-white hover:bg-[#FF2E93] p-1 min-w-[24px] min-h-[24px] flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </li>
                      );
                    }
                    return (
                      <li key={slot.id} className="flex items-center gap-1">
                        <button
                          ref={(el) => {
                            slotBtnRefs.current[slot.id] = el;
                          }}
                          type="button"
                          aria-pressed={isActive}
                          title={slot.name}
                          onClick={() => {
                            clearOverwriteConfirm();
                            onLoadWorkspaceSlot(slot.id);
                          }}
                          className={`flex-1 min-w-0 min-h-[24px] text-left px-1.5 py-1 border border-black text-[10px] font-bold cursor-pointer flex items-center justify-between gap-1 ${
                            isActive
                              ? 'bg-[#FFE600] text-black shadow-[2px_2px_0_0_#000]'
                              : 'bg-white hover:bg-[#FFE600] text-black'
                          }`}
                        >
                          <span className="truncate">{slot.name}</span>
                          <span className="text-[10px] uppercase bg-black text-white px-1 shrink-0">
                            {slot.preset}
                          </span>
                        </button>
                        {onRenameWorkspaceSlot && (
                          <button
                            ref={(el) => {
                              slotRenameBtnRefs.current[slot.id] = el;
                            }}
                            type="button"
                            onClick={() => {
                              setRenamingSlotId(slot.id);
                              setRenamingSlotDraft(slot.name);
                            }}
                            title={`Rename session ${slot.name}`}
                            aria-label={`Rename session ${slot.name}`}
                            className="border border-black bg-white hover:bg-[#FFE600] p-1 min-w-[24px] min-h-[24px] flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => armDeleteSlot(slot.id)}
                          title={
                            confirmingDelete
                              ? `Click again to delete session ${slot.name}`
                              : `Delete session ${slot.name}`
                          }
                          aria-label={
                            confirmingDelete
                              ? `Confirm delete session ${slot.name}`
                              : `Delete session ${slot.name}`
                          }
                          className={`border border-black p-1 min-w-[24px] min-h-[24px] flex items-center justify-center cursor-pointer shrink-0 text-[10px] font-bold uppercase ${
                            confirmingDelete
                              ? 'bg-[#FF2E93] text-black px-1.5'
                              : 'bg-white hover:bg-[#FF2E93] text-black'
                          }`}
                        >
                          {confirmingDelete ? 'SURE?' : <Trash2 className="w-3 h-3" />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              </>
            ) : null}
          </div>
        </section>

        {/* [01] PRESETS & SAMPLES */}
        <section aria-labelledby="presets-heading">
          <div className="bg-black text-[#FFE600] px-2 py-1 text-[11px] font-bold tracking-wider uppercase mb-1.5 flex items-center justify-between gap-2">
            <h2 id="presets-heading" className="truncate">
              [01] PRESETS
            </h2>
            <span className="text-[10px] text-white shrink-0">{PRESET_ORDER.length} STYLES</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-1.5" data-testid="builtin-preset-grid">
            {PRESET_ORDER.map((presetId) => {
              const preset = CARD_PRESETS[presetId];
              const isSelected = activePreset === presetId && !activeCustomPresetId;
              return (
                <button
                  key={presetId}
                  type="button"
                  title={`${preset.name} - ${preset.description}`}
                  onClick={() => onSelectPreset(presetId)}
                  aria-pressed={isSelected}
                  className={`w-full text-left p-1.5 border-2 border-black cursor-pointer transition-transform ${
                    isSelected
                      ? 'bg-[#FFE600] shadow-[3px_3px_0_0_#000] -translate-x-0.5 -translate-y-0.5'
                      : 'bg-white hover:bg-[#FFF6B3] shadow-[2px_2px_0_0_#000]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-bold uppercase bg-black text-white px-1 py-0.5 leading-none">
                      {preset.tag}
                    </span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {preset.swatchColors.map((color, idx) => (
                        <span
                          key={idx}
                          className="w-2 h-2 border border-black inline-block"
                          style={{ backgroundColor: color }}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="text-[11px] font-bold text-black leading-tight mt-1 truncate">
                    {COMPACT_PRESET_TITLES[presetId]}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Custom User Presets */}
          <div className="mt-2 border-2 border-black bg-[#FFF6B3]">
            <div className="px-1.5 py-1 flex flex-wrap items-center justify-between gap-1 border-b border-black bg-white min-w-0">
              <button
                type="button"
                onClick={toggleCustomPresetsOpen}
                aria-expanded={customPresetsOpen}
                aria-controls="sidebar-presets-panel"
                className="min-w-0 min-h-[24px] flex items-center gap-0.5 text-[10px] font-bold uppercase cursor-pointer text-left"
              >
                {customPresetsOpen ? (
                  <ChevronDown className="w-3 h-3 shrink-0" />
                ) : (
                  <ChevronRight className="w-3 h-3 shrink-0" />
                )}
                <span className="whitespace-nowrap">
                  MY PRESETS ({customPresets.length}/{MAX_CUSTOM_PRESETS})
                </span>
              </button>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (atCustomPresetLimit && confirmEvictPresetAction !== 'import') {
                      setCustomPresetsOpen(true);
                      armEvictConfirm('preset-import');
                      return;
                    }
                    setConfirmEvictPresetAction(null);
                    presetFileInputRef.current?.click();
                  }}
                  title={
                    atCustomPresetLimit && confirmEvictPresetAction === 'import'
                      ? `Preset limit (${MAX_CUSTOM_PRESETS}/${MAX_CUSTOM_PRESETS}) full: click again to import & remove oldest`
                      : 'Import custom preset .json file'
                  }
                  className={`min-h-[24px] text-black border border-black px-1 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-0.5 ${
                    atCustomPresetLimit && confirmEvictPresetAction === 'import'
                      ? 'bg-[#FF2E93]'
                      : 'bg-white hover:bg-[#FFE600]'
                  }`}
                >
                  <Upload className="w-2.5 h-2.5" />
                  <span>
                    {atCustomPresetLimit && confirmEvictPresetAction === 'import'
                      ? 'EVICT?'
                      : 'IMPORT'}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="save-custom-preset-btn"
                  onClick={handleHeaderSaveCustomPreset}
                  title={
                    atCustomPresetLimit && confirmEvictPresetAction === 'save'
                      ? `Preset limit (${MAX_CUSTOM_PRESETS}/${MAX_CUSTOM_PRESETS}) full: click again to save & remove oldest`
                      : customPresetsOpen
                        ? 'Save current style, format, custom frame & foil as a personal preset'
                        : 'Open personal presets & name a new preset'
                  }
                  className={`min-h-[24px] text-black border border-black px-1 py-0.5 text-[10px] font-bold uppercase cursor-pointer ${
                    atCustomPresetLimit && confirmEvictPresetAction === 'save'
                      ? 'bg-[#FF2E93]'
                      : 'bg-[#FFE600] hover:bg-[#FF2E93]'
                  }`}
                >
                  {atCustomPresetLimit && confirmEvictPresetAction === 'save' ? 'EVICT?' : '+ SAVE'}
                </button>
              </div>
              <input
                ref={presetFileInputRef}
                type="file"
                aria-label="Import custom preset JSON"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    setCustomPresetsOpen(true);
                    onImportCustomPresetJson(f);
                  }
                  e.target.value = '';
                }}
              />
            </div>

            {!customPresetsOpen && activeCustomPreset && (
              <button
                type="button"
                data-testid="collapsed-active-preset-strip"
                onClick={() => setCustomPresetsOpen(true)}
                className="w-full min-h-[24px] px-2 py-0.5 border-b border-black bg-[#FFE600] hover:bg-[#FFF6B3] text-[10px] font-bold text-black flex items-center justify-between gap-1 cursor-pointer text-left"
              >
                <span className="truncate">ACTIVE: {activeCustomPreset.name}</span>
                <span className="bg-black text-[#FFE600] px-1 text-[10px] uppercase shrink-0">
                  {activeCustomPreset.tag}
                </span>
              </button>
            )}

            <div
              id="sidebar-presets-panel"
              hidden={!customPresetsOpen}
              className={customPresetsOpen ? 'p-1.5 space-y-1.5' : undefined}
            >
              {customPresetsOpen ? (
                <>
                <div className="flex gap-1">
                  <input
                    ref={presetNameInputRef}
                    type="text"
                    maxLength={28}
                    value={customPresetName}
                    onChange={(e) => setCustomPresetName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing || e.keyCode === 229 || e.repeat) return;
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        saveNewCustomPresetGuarded();
                      }
                    }}
                    placeholder="Preset name..."
                    aria-label="New custom preset name"
                    className="flex-1 min-w-0 bg-white border border-black px-1.5 py-0.5 text-[10px] font-bold"
                  />
                  <button
                    ref={presetSaveBtnRef}
                    type="button"
                    onClick={saveNewCustomPresetGuarded}
                    className={`min-h-[24px] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer shrink-0 ${
                      atCustomPresetLimit && confirmEvictPresetAction === 'save'
                        ? 'bg-[#FF2E93] text-black'
                        : 'bg-black text-[#FFE600] hover:bg-[#FF2E93] hover:text-black'
                    }`}
                  >
                    {atCustomPresetLimit && confirmEvictPresetAction === 'save'
                      ? 'EVICT OLDEST?'
                      : 'SAVE'}
                  </button>
                </div>

                {customPresets.length === 0 ? (
                  <p className="text-[10px] font-bold text-black">
                    Save current card colors, typography, custom frame &amp; foil as a reusable personal preset.
                  </p>
                ) : (
                  <ul className="space-y-1 max-h-32 overflow-y-auto nb-scroll p-1">
                    {customPresets.map((cp) => {
                      const confirmingDelete = confirmDeletePresetId === cp.id;
                      const confirmingOverwrite = confirmOverwritePresetId === cp.id;
                      const isActiveCustom = activeCustomPresetId === cp.id;
                      const isRenaming = renamingPresetId === cp.id;
                      if (isRenaming) {
                        const commitPresetRename = () => {
                          const trimmed = renamingPresetDraft.trim();
                          setRenamingPresetId(null);
                          if (trimmed && trimmed !== cp.name) {
                            onRenameCustomPreset?.(cp.id, trimmed);
                          }
                        };
                        return (
                          <li
                            key={cp.id}
                            className="flex items-center gap-1 border border-black bg-white p-1"
                          >
                            <input
                              type="text"
                              maxLength={28}
                              autoFocus
                              value={renamingPresetDraft}
                              aria-label={`Rename preset ${cp.name}`}
                              onChange={(e) => setRenamingPresetDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitPresetRename();
                                  requestAnimationFrame(() =>
                                    presetRenameBtnRefs.current[cp.id]?.focus()
                                  );
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setRenamingPresetId(null);
                                  requestAnimationFrame(() =>
                                    presetRenameBtnRefs.current[cp.id]?.focus()
                                  );
                                }
                              }}
                              className="flex-1 min-w-0 min-h-[24px] bg-[#FFF6B3] border border-black px-1.5 py-0.5 text-[10px] font-bold"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                commitPresetRename();
                                requestAnimationFrame(() =>
                                  presetRenameBtnRefs.current[cp.id]?.focus()
                                );
                              }}
                              aria-label="Save preset name"
                              className="min-w-[24px] min-h-[24px] flex items-center justify-center bg-[#FFE600] hover:bg-black hover:text-[#FFE600] border border-black cursor-pointer shrink-0"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingPresetId(null);
                                requestAnimationFrame(() =>
                                  presetRenameBtnRefs.current[cp.id]?.focus()
                                );
                              }}
                              aria-label="Cancel rename preset"
                              className="min-w-[24px] min-h-[24px] flex items-center justify-center bg-white hover:bg-[#FF2E93] border border-black cursor-pointer shrink-0"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </li>
                        );
                      }
                      return (
                        <li
                          key={cp.id}
                          className={`flex flex-col gap-1 border border-black p-1.5 ${
                            isActiveCustom
                              ? 'bg-[#FFE600] shadow-[2px_2px_0_0_#000]'
                              : 'bg-white'
                          }`}
                        >
                          <button
                            ref={(el) => {
                              presetBtnRefs.current[cp.id] = el;
                            }}
                            type="button"
                            aria-pressed={isActiveCustom}
                            onClick={() => onApplyCustomPreset(cp.id)}
                            title={`Apply ${cp.name}`}
                            className="w-full min-h-[24px] text-left cursor-pointer overflow-hidden"
                          >
                            <div className="flex items-center gap-1 min-w-0">
                              <span className="text-[10px] font-bold uppercase bg-black text-[#FFE600] px-1 shrink-0">
                                {cp.tag}
                              </span>
                              <span className="text-[10px] font-bold truncate">{cp.name}</span>
                            </div>
                          </button>
                          <div className="flex items-center justify-end gap-1">
                            {onRenameCustomPreset && (
                              <button
                                ref={(el) => {
                                  presetRenameBtnRefs.current[cp.id] = el;
                                }}
                                type="button"
                                onClick={() => {
                                  setRenamingPresetId(cp.id);
                                  setRenamingPresetDraft(cp.name);
                                }}
                                title={`Rename preset ${cp.name}`}
                                aria-label={`Rename preset ${cp.name}`}
                                className="p-1 min-w-[24px] min-h-[24px] flex items-center justify-center bg-white hover:bg-[#FFE600] border border-black cursor-pointer shrink-0"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => armOverwritePreset(cp.id, cp.name)}
                              title={
                                confirmingOverwrite
                                  ? `Click again to overwrite preset ${cp.name}`
                                  : `Update preset ${cp.name} with current card style & layout`
                              }
                              aria-label={
                                confirmingOverwrite
                                  ? `Confirm update preset ${cp.name}`
                                  : `Update preset ${cp.name}`
                              }
                              className={`min-w-[24px] min-h-[24px] flex items-center justify-center border border-black cursor-pointer shrink-0 text-[10px] font-bold uppercase ${
                                confirmingOverwrite
                                  ? 'bg-[#FF2E93] text-black px-1.5'
                                  : 'p-1 bg-white hover:bg-[#FFE600] text-black'
                              }`}
                            >
                              {confirmingOverwrite ? 'UPDATE?' : <RefreshCw className="w-3 h-3" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => onExportCustomPreset(cp.id)}
                              title="Export custom preset JSON"
                              aria-label={`Export preset ${cp.name}`}
                              className="p-1 min-w-[24px] min-h-[24px] flex items-center justify-center bg-white hover:bg-[#FFE600] border border-black cursor-pointer shrink-0"
                            >
                              <Download className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => armDeletePreset(cp.id)}
                              title={
                                confirmingDelete
                                  ? `Click again to delete preset ${cp.name}`
                                  : `Delete custom preset ${cp.name}`
                              }
                              aria-label={
                                confirmingDelete
                                  ? `Confirm delete preset ${cp.name}`
                                  : `Delete preset ${cp.name}`
                              }
                              className={`border border-black cursor-pointer shrink-0 min-w-[24px] min-h-[24px] flex items-center justify-center text-[10px] font-bold uppercase ${
                                confirmingDelete
                                  ? 'bg-[#FF2E93] text-black px-1.5'
                                  : 'p-1 bg-white hover:bg-[#FF2E93] text-black'
                              }`}
                            >
                              {confirmingDelete ? 'SURE?' : <Trash2 className="w-3 h-3" />}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
                </>
              ) : null}
            </div>
          </div>

          {/* Pre-loaded Sample Cards & Blank Starter */}
          <div className="mt-2 pt-2 border-t-2 border-black">
            <div className="text-[10px] font-bold uppercase tracking-wider text-black mb-1 flex items-center justify-between gap-1">
              <span>SAMPLES</span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={onNewBlankCard}
                  title="Start a clean blank card using the active preset & format"
                  aria-label="New blank card"
                  className="min-h-[24px] bg-white hover:bg-[#FFE600] text-black border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-0.5"
                >
                  <FilePlus2 className="w-2.5 h-2.5" />
                  <span>BLANK</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetClick}
                  title={
                    confirmReset
                      ? 'Click again to confirm resetting workspace & local draft'
                      : 'Reset workspace to default sample card'
                  }
                  aria-label={confirmReset ? 'Sure? Confirm reset workspace' : 'Reset all workspace'}
                  className={`min-h-[24px] border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-0.5 ${
                    confirmReset
                      ? 'bg-[#FF2E93] text-black'
                      : 'bg-white hover:bg-[#FFE600] text-black'
                  }`}
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  <span>{confirmReset ? 'SURE?' : 'RESET ALL'}</span>
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1">
              {SAMPLE_CARDS.map((sample) => {
                const isActive = activeSampleId === sample.id;
                return (
                  <button
                    key={sample.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => onSelectSample(sample.id)}
                    className={`w-full min-h-[24px] text-left px-2 py-0.5 border-2 border-black cursor-pointer flex items-center justify-between gap-1.5 text-[10px] font-bold ${
                      isActive
                        ? 'bg-[#FF2E93] text-black shadow-[2px_2px_0_0_#000]'
                        : 'bg-[#FFF6B3] text-black hover:bg-[#FFE600] shadow-[2px_2px_0_0_#000]'
                    }`}
                  >
                    <span className="truncate">{sample.label}</span>
                    <span
                      className={`text-[10px] px-1 py-0.5 border border-black shrink-0 ${
                        isActive ? 'bg-black text-[#FFE600]' : 'bg-white text-black'
                      }`}
                    >
                      {sample.badge}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* [02] LAYERS (collapsed by default) */}
        <section aria-labelledby="layers-heading">
          <div className="bg-black text-[#FFE600] px-2 py-1 text-[11px] font-bold tracking-wider uppercase mb-1.5 flex items-center justify-between gap-1.5 min-w-0">
            <h2 id="layers-heading" className="flex-1 min-w-0">
              <button
                type="button"
                onClick={() => setLayersOpen((v) => !v)}
                aria-expanded={layersOpen}
                data-testid="btn-toggle-layers"
                className="w-full min-h-[24px] min-w-0 flex items-center gap-1 text-left cursor-pointer overflow-hidden"
              >
                {layersOpen ? (
                  <ChevronDown className="w-3 h-3 shrink-0" />
                ) : (
                  <ChevronRight className="w-3 h-3 shrink-0" />
                )}
                <span className="truncate">
                  [02] LAYERS ({layers.length + overlays.length})
                </span>
              </button>
            </h2>
            {layersOpen && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  ref={resetLayersBtnRef}
                  type="button"
                  onClick={onResetLayers}
                  title="Reset layer order and visibility to default"
                  aria-label="Reset layers"
                  className="min-h-[24px] bg-white hover:bg-[#FFE600] text-black border border-black px-1.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer flex items-center gap-0.5 leading-none"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  <span>RESET</span>
                </button>
              </div>
            )}
          </div>

          {layersOpen && (
          <ul className="space-y-1">
            {displayLayers.flatMap((layer, revIdx) => {
              const baseLayerNum = displayLayers.length - revIdx;
              const isHighlighted = highlightedLayerId === layer.id;
              const overlayCount = overlayCountsByLayerId?.[layer.id] ?? 0;
              const layerOverlaysDesc = [...(overlaysByBaseLayer.get(baseLayerNum) ?? [])].reverse();
              const nodes = layerOverlaysDesc.map((ov) => {
                const isOvSelected = selection?.kind === 'overlay' && selection.id === ov.id;
                const canFwd = canMoveOverlay(overlays, layers, ov.id, 'forward');
                const canBwd = canMoveOverlay(overlays, layers, ov.id, 'backward');
                const confirmingOvDel = confirmDeleteOverlayId === ov.id;
                return (
                  <li
                    key={`ov-${ov.id}`}
                    data-testid={`layer-overlay-item-${ov.id}`}
                    className={`ml-3 border-2 px-1.5 py-0.5 flex items-center justify-between gap-1 ${
                      ov.visible
                        ? isOvSelected
                          ? 'bg-[#FFE600] border-black shadow-[inset_4px_0_0_0_#FF2E93] text-black'
                          : 'bg-[#FFF6B3] border-black text-black'
                        : isOvSelected
                          ? 'bg-[#FFF6B3] border-dashed border-black shadow-[inset_4px_0_0_0_#FF2E93] text-black'
                          : 'bg-white border-dashed border-black text-black'
                    }`}
                  >
                    <div className="flex items-center gap-1 min-w-0 flex-1">
                      <button
                        ref={(el) => {
                          ovToggleBtnRefs.current[ov.id] = el;
                        }}
                        type="button"
                        onClick={() => onToggleOverlay?.(ov.id)}
                        title={`${ov.visible ? 'Hide' : 'Show'} overlay ${ov.name}`}
                        aria-label={`${ov.visible ? 'Hide' : 'Show'} overlay ${ov.name}`}
                        aria-pressed={ov.visible}
                        className={`min-w-[24px] min-h-[24px] border border-black flex items-center justify-center shrink-0 cursor-pointer ${
                          ov.visible ? 'bg-[#FFE600] text-black' : 'bg-white text-black'
                        }`}
                      >
                        {ov.visible ? (
                          <Eye className="w-3 h-3" />
                        ) : (
                          <EyeOff className="w-3 h-3" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectOverlay?.(ov.id)}
                        aria-pressed={isOvSelected}
                        title={`Select overlay ${ov.name} on canvas`}
                        className={`min-w-0 min-h-[24px] flex-1 text-left px-1 py-0.5 text-[10px] font-bold truncate cursor-pointer flex items-center ${
                          ov.visible ? '' : 'line-through'
                        }`}
                      >
                        {ov.name}
                      </button>
                      <span className="bg-black text-white px-1 py-0 text-[10px] font-bold shrink-0">
                        OV
                      </span>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {onDuplicateOverlay && (
                        <button
                          type="button"
                          onClick={() => onDuplicateOverlay(ov.id)}
                          title={`Duplicate overlay ${ov.name}`}
                          aria-label={`Duplicate overlay ${ov.name}`}
                          className="min-w-[24px] min-h-[24px] border border-black bg-white hover:bg-[#FFE600] flex items-center justify-center cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                      )}
                      {onMoveOverlay && (
                        <>
                          <button
                            ref={(el) => {
                              ovFwdBtnRefs.current[ov.id] = el;
                            }}
                            type="button"
                            disabled={!canFwd}
                            onClick={() => {
                              onMoveOverlay(ov.id, 'forward');
                              requestAnimationFrame(() => {
                                const btn = ovFwdBtnRefs.current[ov.id];
                                if (btn && !btn.disabled) btn.focus();
                                else ovBwdBtnRefs.current[ov.id]?.focus();
                              });
                            }}
                            title="Bring overlay forward"
                            aria-label={`Bring overlay ${ov.name} forward`}
                            className="min-w-[24px] min-h-[24px] border border-black bg-white hover:bg-[#FFE600] disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:cursor-not-allowed flex items-center justify-center cursor-pointer"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            ref={(el) => {
                              ovBwdBtnRefs.current[ov.id] = el;
                            }}
                            type="button"
                            disabled={!canBwd}
                            onClick={() => {
                              onMoveOverlay(ov.id, 'backward');
                              requestAnimationFrame(() => {
                                const btn = ovBwdBtnRefs.current[ov.id];
                                if (btn && !btn.disabled) btn.focus();
                                else ovFwdBtnRefs.current[ov.id]?.focus();
                              });
                            }}
                            title="Send overlay backward"
                            aria-label={`Send overlay ${ov.name} backward`}
                            className="min-w-[24px] min-h-[24px] border border-black bg-white hover:bg-[#FFE600] disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:cursor-not-allowed flex items-center justify-center cursor-pointer"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </>
                      )}
                      {onDeleteOverlay && (
                        <button
                          ref={(el) => {
                            ovDeleteBtnRefs.current[ov.id] = el;
                          }}
                          type="button"
                          onClick={() => {
                            if (confirmingOvDel) {
                              if (overlayDeleteTimerRef.current !== null) {
                                window.clearTimeout(overlayDeleteTimerRef.current);
                                overlayDeleteTimerRef.current = null;
                              }
                              const remaining = layerOverlaysDesc.filter((o) => o.id !== ov.id);
                              const ovIdx = layerOverlaysDesc.findIndex((o) => o.id === ov.id);
                              const fallbackOv =
                                remaining[Math.min(ovIdx, remaining.length - 1)] ??
                                overlays.find((o) => o.id !== ov.id) ??
                                null;
                              setConfirmDeleteOverlayId(null);
                              onDeleteOverlay(ov.id);
                              requestAnimationFrame(() => {
                                if (fallbackOv) {
                                  (
                                    ovDeleteBtnRefs.current[fallbackOv.id] ??
                                    ovToggleBtnRefs.current[fallbackOv.id]
                                  )?.focus();
                                } else {
                                  resetLayersBtnRef.current?.focus();
                                }
                              });
                            } else {
                              setConfirmDeleteOverlayId(ov.id);
                              if (overlayDeleteTimerRef.current !== null) {
                                window.clearTimeout(overlayDeleteTimerRef.current);
                              }
                              overlayDeleteTimerRef.current = window.setTimeout(() => {
                                overlayDeleteTimerRef.current = null;
                                setConfirmDeleteOverlayId(null);
                              }, 2500);
                            }
                          }}
                          title={confirmingOvDel ? `Click again to delete ${ov.name}` : `Delete overlay ${ov.name}`}
                          aria-label={confirmingOvDel ? `Confirm delete overlay ${ov.name}` : `Delete overlay ${ov.name}`}
                          className={`min-w-[24px] min-h-[24px] border border-black flex items-center justify-center cursor-pointer ${
                            confirmingOvDel
                              ? 'bg-[#FF2E93] text-black px-1 text-[10px] font-bold uppercase'
                              : 'bg-white hover:bg-[#FF2E93]'
                          }`}
                        >
                          {confirmingOvDel ? 'SURE?' : <Trash2 className="w-3 h-3" />}
                        </button>
                      )}
                    </div>
                  </li>
                );
              });

              nodes.push(
              <li
                key={layer.id}
                className={`border-2 px-1.5 py-0.5 flex items-center justify-between gap-1.5 ${
                  layer.visible
                    ? isHighlighted
                      ? 'bg-[#FFF6B3] border-black shadow-[inset_4px_0_0_0_#FF2E93] text-black'
                      : 'bg-white border-black text-black'
                    : isHighlighted
                      ? 'bg-[#FFF6B3] border-dashed border-black shadow-[inset_4px_0_0_0_#FF2E93] text-black'
                      : 'bg-white border-dashed border-black text-black'
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onToggleLayer(layer.id)}
                    title={
                      layer.id === 'cost'
                        ? 'Toggle Cost Badge visibility (synced with Style module toggle)'
                        : `${layer.visible ? 'Hide' : 'Show'} ${layer.label} layer`
                    }
                    aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.label} layer`}
                    aria-pressed={layer.visible}
                    className={`w-6 h-6 border-2 border-black flex items-center justify-center shrink-0 cursor-pointer ${
                      layer.visible
                        ? 'bg-[#FFE600] text-black'
                        : 'bg-[#FFF6B3] text-black'
                    }`}
                  >
                    {layer.visible ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectLayer?.(layer.id)}
                    aria-pressed={isHighlighted}
                    title={`Select ${layer.label} on canvas`}
                    className={`min-w-0 min-h-[24px] flex-1 text-left px-1 py-0.5 text-[10px] font-bold truncate cursor-pointer hover:underline flex items-center ${layer.visible ? '' : 'line-through'}`}
                  >
                    {layer.label}
                  </button>
                  {overlayCount > 0 && (
                    <span
                      title={`${overlayCount} composite overlay(s) stacked on slot ${displayLayers.length - revIdx}/${displayLayers.length} (above ${layer.label})`}
                      className="bg-black text-[#FFE600] px-1 py-0 text-[10px] font-bold tabular-nums shrink-0"
                    >
                      {overlayCount} OV
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    ref={(el) => {
                      layerFwdBtnRefs.current[layer.id] = el;
                    }}
                    type="button"
                    disabled={revIdx === 0}
                    onClick={() => {
                      requestAnimationFrame(() =>
                        (revIdx === 1
                          ? layerBwdBtnRefs.current[layer.id]
                          : layerFwdBtnRefs.current[layer.id]
                        )?.focus()
                      );
                      onMoveLayer(layer.id, 'forward');
                    }}
                    title="Bring layer forward"
                    aria-label={`Move ${layer.label} layer forward`}
                    className="w-6 h-6 border-2 border-black bg-white hover:bg-[#FFE600] disabled:bg-[#FFF6B3] disabled:border-dashed disabled:cursor-not-allowed flex items-center justify-center cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    ref={(el) => {
                      layerBwdBtnRefs.current[layer.id] = el;
                    }}
                    type="button"
                    disabled={revIdx === displayLayers.length - 1}
                    onClick={() => {
                      requestAnimationFrame(() =>
                        (revIdx === displayLayers.length - 2
                          ? layerFwdBtnRefs.current[layer.id]
                          : layerBwdBtnRefs.current[layer.id]
                        )?.focus()
                      );
                      onMoveLayer(layer.id, 'backward');
                    }}
                    title="Send layer backward"
                    aria-label={`Move ${layer.label} layer backward`}
                    className="w-6 h-6 border-2 border-black bg-white hover:bg-[#FFE600] disabled:bg-[#FFF6B3] disabled:border-dashed disabled:cursor-not-allowed flex items-center justify-center cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
              );
              return nodes;
            })}
          </ul>
          )}
        </section>
      </div>
    </aside>
  );
});
