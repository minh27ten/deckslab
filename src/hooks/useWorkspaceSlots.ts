import { useCallback, useRef, useState, type Dispatch, type MutableRefObject } from 'react';
import type { CardState } from '../core/types';
import type { WorkbenchAction } from '../core/workbenchReducer';
import {
  deleteWorkspaceSlot,
  listWorkspaceSlots,
  loadWorkspaceSlot,
  renameWorkspaceSlot,
  saveWorkspaceSlot,
  type WorkspacePrefs,
  type WorkspaceSlotMeta,
  type WorkspaceSlotRecord,
} from '../core/workspaceStorage';
import type { ShowNoticeFn } from './useNoticeToast';

interface UseWorkspaceSlotsOptions {
  latestCardRef: MutableRefObject<CardState>;
  latestPrefsRef: MutableRefObject<WorkspacePrefs>;
  activeSlotIdRef: MutableRefObject<string | null>;
  dispatch: Dispatch<WorkbenchAction>;
  onApplyLoadedSlot: (record: WorkspaceSlotRecord) => void;
  showNotice: ShowNoticeFn;
}

/**
 * Manages persisted workspace session slots with sequence-number guards preventing
 * stale async list/load/save/rename/delete responses from overwriting newer state.
 */
export function useWorkspaceSlots({
  latestCardRef,
  latestPrefsRef,
  activeSlotIdRef,
  dispatch,
  onApplyLoadedSlot,
  showNotice,
}: UseWorkspaceSlotsOptions) {
  const [workspaceSlots, setWorkspaceSlots] = useState<WorkspaceSlotMeta[]>([]);
  const [isSavingSlot, setIsSavingSlot] = useState(false);

  const workspaceSlotsRef = useRef(workspaceSlots);
  workspaceSlotsRef.current = workspaceSlots;

  const slotLoadSeqRef = useRef(0);
  const slotSaveSeqRef = useRef(0);
  const isSavingSlotRef = useRef(false);
  const slotRenameSeqRef = useRef(0);
  const slotDeleteSeqRef = useRef(0);
  const slotListRefreshSeqRef = useRef(0);

  const cancelSlotOps = useCallback(() => {
    slotLoadSeqRef.current++;
    slotSaveSeqRef.current++;
    slotRenameSeqRef.current++;
    slotDeleteSeqRef.current++;
    isSavingSlotRef.current = false;
    setIsSavingSlot(false);
  }, []);

  const handleSaveWorkspaceSlot = useCallback(
    async (name?: string, forceNew = false) => {
      if (isSavingSlotRef.current) return;
      isSavingSlotRef.current = true;
      const seq = ++slotSaveSeqRef.current;
      setIsSavingSlot(true);
      try {
        const activeCard = latestCardRef.current;
        const prefs = latestPrefsRef.current;
        const rawTargetId = forceNew ? null : activeSlotIdRef.current;
        const existingSlot = rawTargetId
          ? workspaceSlotsRef.current.find((s) => s.id === rawTargetId)
          : undefined;
        const targetId = existingSlot ? existingSlot.id : null;
        const slotName = name || existingSlot?.name || activeCard.content.title || 'Untitled Session';
        const { meta, evictedCount, ok } = await saveWorkspaceSlot(
          slotName,
          activeCard,
          prefs,
          targetId
        );
        if (ok) {
          const refreshSeq = ++slotListRefreshSeqRef.current;
          const list = await listWorkspaceSlots();
          if (refreshSeq === slotListRefreshSeqRef.current) {
            setWorkspaceSlots(list);
          }
          if (seq !== slotSaveSeqRef.current) return;
          dispatch({ type: 'SET_ACTIVE_SLOT', slotId: meta.id });
          showNotice(
            'ok',
            (evictedCount ?? 0) > 0
              ? `Saved session: ${meta.name} (${evictedCount} oldest removed at limit)`
              : `Saved session: ${meta.name}`
          );
        } else if (seq === slotSaveSeqRef.current) {
          showNotice('err', 'Browser storage full — use SAVE .JSON instead.');
        }
      } catch {
        if (seq === slotSaveSeqRef.current) {
          showNotice('err', 'Could not save session to browser storage.');
        }
      } finally {
        if (seq === slotSaveSeqRef.current) {
          isSavingSlotRef.current = false;
          setIsSavingSlot(false);
        }
      }
    },
    [activeSlotIdRef, dispatch, latestCardRef, latestPrefsRef, showNotice]
  );

  const handleLoadWorkspaceSlot = useCallback(
    async (slotId: string) => {
      const seq = ++slotLoadSeqRef.current;
      try {
        const record = await loadWorkspaceSlot(slotId);
        if (seq !== slotLoadSeqRef.current) return;
        if (!record) {
          showNotice('err', 'Could not load saved session.');
          return;
        }
        onApplyLoadedSlot(record);
        showNotice('ok', `Loaded session: ${record.meta.name}`);
      } catch {
        if (seq === slotLoadSeqRef.current) {
          showNotice('err', 'Could not load saved session.');
        }
      }
    },
    [onApplyLoadedSlot, showNotice]
  );

  const handleDeleteWorkspaceSlot = useCallback(
    async (slotId: string) => {
      const seq = ++slotDeleteSeqRef.current;
      try {
        const deleted = await deleteWorkspaceSlot(slotId);
        if (!deleted) {
          if (seq === slotDeleteSeqRef.current) {
            showNotice('err', 'Could not delete saved session.');
          }
          return;
        }
        if (activeSlotIdRef.current === slotId) {
          dispatch({ type: 'SET_ACTIVE_SLOT', slotId: null });
        }
        const refreshSeq = ++slotListRefreshSeqRef.current;
        const list = await listWorkspaceSlots();
        if (refreshSeq === slotListRefreshSeqRef.current) {
          setWorkspaceSlots(list);
        }
        if (seq !== slotDeleteSeqRef.current) return;
        showNotice('ok', 'Deleted saved session.');
      } catch {
        if (seq === slotDeleteSeqRef.current) {
          showNotice('err', 'Could not delete saved session.');
        }
      }
    },
    [activeSlotIdRef, dispatch, showNotice]
  );

  const handleRenameWorkspaceSlot = useCallback(
    async (slotId: string, newName: string) => {
      const seq = ++slotRenameSeqRef.current;
      try {
        const res = await renameWorkspaceSlot(slotId, newName);
        if (!res.ok || !res.meta) {
          if (seq === slotRenameSeqRef.current) {
            showNotice('err', 'Could not rename saved session.');
          }
          return;
        }
        const refreshSeq = ++slotListRefreshSeqRef.current;
        const list = await listWorkspaceSlots();
        if (refreshSeq === slotListRefreshSeqRef.current) {
          setWorkspaceSlots(list);
        }
        if (seq !== slotRenameSeqRef.current) return;
        showNotice('ok', `Renamed session: ${res.meta.name}`);
      } catch {
        if (seq === slotRenameSeqRef.current) {
          showNotice('err', 'Could not rename saved session.');
        }
      }
    },
    [showNotice]
  );

  return {
    workspaceSlots,
    setWorkspaceSlots,
    isSavingSlot,
    cancelSlotOps,
    handleSaveWorkspaceSlot,
    handleLoadWorkspaceSlot,
    handleDeleteWorkspaceSlot,
    handleRenameWorkspaceSlot,
  } as const;
}
