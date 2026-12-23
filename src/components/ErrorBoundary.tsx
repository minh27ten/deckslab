import { Component, createRef, type ErrorInfo, type ReactNode } from 'react';
import { clearRendererCaches } from '../core/cardRenderer';
import { APP_EDITION, APP_VERSION, DRAFT_STORAGE_KEY, IS_FULL_EDITION, LEGACY_DRAFT_STORAGE_KEYS } from '../core/edition';
import {
  MAX_CUSTOM_ICONS,
  normalizeOverlayZOrder,
  prepareCardForExportJson,
} from '../core/presets';
import {
  clearAllRecoveryLocalStorageSync,
  clearAllRecoveryStorage,
  clearDraftAndSessionsForRecovery,
  clearDraftAndSessionsLocalStorageSync,
  hydrateDraftAssetsFromIdb,
  loadCustomIcons,
  loadDraftIdbFlagsSync,
  loadInitialDraftSync,
  mergeCustomIcons,
} from '../core/workspaceStorage';
import { clearProDeckStorageAsync, clearProDeckStorageSync, exportProDeckBackupAsync } from '../pro/index';
import { clearDecodedImageCache } from '../hooks/useDecodedCardAssets';

const CRASH_LOOP_WINDOW_MS = 10_000;

function recordAndCheckCrashLoop(): boolean {
  try {
    if (typeof sessionStorage === 'undefined') return false;
    const key = `deckslab:${APP_EDITION}:error-timestamps`;
    const now = Date.now();
    const raw = sessionStorage.getItem(key);
    const parsed: number[] = raw ? JSON.parse(raw) : [];
    const recent = (Array.isArray(parsed) ? parsed : []).filter(
      (ts) => typeof ts === 'number' && Number.isFinite(ts) && now - ts <= CRASH_LOOP_WINDOW_MS
    );
    recent.push(now);
    sessionStorage.setItem(key, JSON.stringify(recent.slice(-5)));
    return recent.length >= 2;
  } catch {
    return false;
  }
}

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorName: string;
  message: string;
  errorStack: string;
  componentStack: string;
  backupStatus: string | null;
  confirmResetDraft: boolean;
  confirmWipeAll: boolean;
  busy: boolean;
  crashLoopDetected: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  private dialogRef = createRef<HTMLDivElement>();
  private resetConfirmTimer: number | null = null;
  private wipeConfirmTimer: number | null = null;

  state: ErrorBoundaryState = {
    hasError: false,
    errorName: '',
    message: '',
    errorStack: '',
    componentStack: '',
    backupStatus: null,
    confirmResetDraft: false,
    confirmWipeAll: false,
    busy: false,
    crashLoopDetected: false,
  };

  private clearResetConfirmTimer() {
    if (this.resetConfirmTimer !== null) {
      window.clearTimeout(this.resetConfirmTimer);
      this.resetConfirmTimer = null;
    }
  }

  private clearWipeConfirmTimer() {
    if (this.wipeConfirmTimer !== null) {
      window.clearTimeout(this.wipeConfirmTimer);
      this.wipeConfirmTimer = null;
    }
  }

  componentDidUpdate(_prevProps: ErrorBoundaryProps, prevState: ErrorBoundaryState): void {
    if (!prevState.hasError && this.state.hasError) {
      this.dialogRef.current?.focus();
    }
  }

  componentWillUnmount(): void {
    this.clearResetConfirmTimer();
    this.clearWipeConfirmTimer();
  }

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    if (typeof error === 'string') {
      return {
        hasError: true,
        errorName: 'Error',
        message: error.trim() || 'Unexpected workbench error.',
        errorStack: '',
      };
    }
    const errObj =
      error && typeof error === 'object' ? (error as { name?: unknown; message?: unknown; stack?: unknown }) : null;
    const errorName =
      typeof errObj?.name === 'string' && errObj.name.trim() ? errObj.name : 'Error';
    const message =
      typeof errObj?.message === 'string' && errObj.message.trim()
        ? errObj.message
        : 'Unexpected workbench error.';
    const errorStack = typeof errObj?.stack === 'string' ? errObj.stack.slice(0, 4000) : '';
    return {
      hasError: true,
      errorName,
      message,
      errorStack,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[DeckSlab ErrorBoundary]', error, info.componentStack);
    const crashLoopDetected = recordAndCheckCrashLoop();
    this.setState({
      componentStack:
        typeof info?.componentStack === 'string' ? info.componentStack.slice(0, 4000) : '',
      crashLoopDetected,
    });
  }

  handleSoftReload = () => {
    if (this.state.busy) return;
    this.clearResetConfirmTimer();
    this.clearWipeConfirmTimer();
    this.setState({ confirmResetDraft: false, confirmWipeAll: false });
    clearRendererCaches();
    window.location.reload();
  };

  handleDownloadBackup = async () => {
    if (this.state.busy) return;
    this.clearResetConfirmTimer();
    this.clearWipeConfirmTimer();
    this.setState({
      busy: true,
      backupStatus: null,
      confirmResetDraft: false,
      confirmWipeAll: false,
    });
    try {
      const { card } = loadInitialDraftSync();
      let payloadStr: string;
      let filename: string;
      let idbTimedOut = false;

      if (card) {
        let hydrated = card;
        let idbAssetMissing = false;
        let timeoutId: number | null = null;
        try {
          const flags = loadDraftIdbFlagsSync();
          const [assets, savedIconsRes] = await Promise.race([
            Promise.all([
              hydrateDraftAssetsFromIdb(card, flags).catch(() => ({})),
              loadCustomIcons().catch(() => ({ items: [], ok: false })),
            ]),
            new Promise<[Record<string, never>, { items: never[]; ok: false }]>((resolve) => {
              timeoutId = window.setTimeout(() => {
                idbTimedOut = true;
                resolve([{}, { items: [], ok: false }]);
              }, 1500);
            }),
          ]);
          const typedAssets = assets as Awaited<ReturnType<typeof hydrateDraftAssetsFromIdb>>;
          if (flags) {
            const expectedOverlayCount =
              typeof flags.overlayCount === 'number' ? flags.overlayCount : 0;
            const hydratedOverlayCount = Math.max(
              card.overlays.length,
              typedAssets.overlays?.length ?? 0
            );
            const expectedFontCount =
              typeof flags.fontCount === 'number' ? flags.fontCount : 0;
            const hydratedFontCount = Math.max(
              (card.customFonts ?? []).length,
              typedAssets.customFonts?.length ?? 0
            );
            if (
              (flags.hasArt &&
                !card.artwork.customDataUrl &&
                !typedAssets.artworkUrl) ||
              (flags.hasFrame && !card.customFrame.dataUrl && !typedAssets.frameUrl) ||
              (flags.hasOverlays &&
                ((!card.overlays.length && !(typedAssets.overlays?.length)) ||
                  (Boolean(flags.overlaysTruncated) && !(typedAssets.overlays?.length)) ||
                  (expectedOverlayCount > 0 && hydratedOverlayCount < expectedOverlayCount))) ||
              (flags.hasIcons &&
                (card.customIcons?.length ?? 0) === 0 &&
                (typedAssets.customIcons?.length ?? 0) === 0 &&
                (savedIconsRes.items?.length ?? 0) === 0) ||
              (flags.hasFonts &&
                (((card.customFonts?.length ?? 0) === 0 &&
                  !(typedAssets.customFonts?.length)) ||
                  (Boolean(flags.fontsTruncated) && !(typedAssets.customFonts?.length)) ||
                  (expectedFontCount > 0 && hydratedFontCount < expectedFontCount)))
            ) {
              idbAssetMissing = true;
            }
          }
          const mergedIcons = mergeCustomIcons(
            typedAssets.customIcons ?? card.customIcons ?? [],
            savedIconsRes.items ?? []
          );
          hydrated = {
            ...card,
            artwork: typedAssets.artworkUrl
              ? {
                  ...card.artwork,
                  mode: typedAssets.artworkMode ?? card.artwork.mode,
                  customDataUrl: typedAssets.artworkUrl,
                  customFileName: typedAssets.artworkFileName ?? card.artwork.customFileName,
                }
              : card.artwork,
            customFrame: typedAssets.frameUrl
              ? {
                  ...card.customFrame,
                  enabled: typedAssets.frameEnabled ?? card.customFrame.enabled,
                  dataUrl: typedAssets.frameUrl,
                  fileName: typedAssets.frameFileName ?? card.customFrame.fileName,
                }
              : card.customFrame,
            overlays: typedAssets.overlays
              ? normalizeOverlayZOrder(typedAssets.overlays, card.layers.length)
              : card.overlays,
            customIcons: mergedIcons.slice(0, MAX_CUSTOM_ICONS),
            ...(typedAssets.customFonts && typedAssets.customFonts.length > 0
              ? { customFonts: typedAssets.customFonts }
              : {}),
          };
        } catch {
          // Fall back to synchronous draft card when IndexedDB is unavailable
        } finally {
          if (timeoutId !== null) {
            window.clearTimeout(timeoutId);
          }
        }
        payloadStr = JSON.stringify(
          prepareCardForExportJson(hydrated, {
            stripDisabledFrame: false,
            stripRevertedArt: false,
          }),
          null,
          2
        );
        filename = `deckslab-recovery-${Date.now()}.deckslab.json`;
        if (idbTimedOut || idbAssetMissing) {
          this.setState({
            backupStatus: idbTimedOut
              ? `Backup exported (${filename}) — WARNING: IndexedDB timed out after 1.5s, some stored assets may be omitted.`
              : `Backup exported (${filename}) — WARNING: Some IndexedDB-stored assets could not be recovered.`,
          });
        }
      } else {
        let rawDraftText: string | null = null;
        try {
          for (const key of [DRAFT_STORAGE_KEY, ...LEGACY_DRAFT_STORAGE_KEYS]) {
            const raw = localStorage.getItem(key);
            if (typeof raw === 'string' && raw.length > 0) {
              rawDraftText = raw.slice(0, 500_000);
              break;
            }
          }
        } catch {
          rawDraftText = null;
        }
        payloadStr = JSON.stringify(
          {
            type: 'error-report',
            appVersion: APP_VERSION,
            appEdition: APP_EDITION,
            errorName: this.state.errorName || 'Error',
            message: this.state.message,
            errorStack: this.state.errorStack || undefined,
            componentStack: this.state.componentStack || undefined,
            rawDraftText: rawDraftText ?? undefined,
            timestamp: new Date().toISOString(),
          },
          null,
          2
        );
        filename = `deckslab-error-report-${Date.now()}.json`;
      }

      const blob = new Blob([payloadStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 15_000);
      this.setState((prev) => ({
        backupStatus: prev.backupStatus && prev.backupStatus.includes(filename)
          ? prev.backupStatus
          : idbTimedOut
            ? `Backup exported (${filename}) — WARNING: IndexedDB timed out after 1.5s, some stored assets may be omitted.`
            : `Backup exported: ${filename}`,
      }));
    } catch {
      this.setState({ backupStatus: 'Backup download failed in this browser context.' });
    } finally {
      this.setState({ busy: false });
    }
  };

  handleDownloadProBackup = async () => {
    if (this.state.busy || !IS_FULL_EDITION) return;
    this.clearResetConfirmTimer();
    this.clearWipeConfirmTimer();
    this.setState({
      busy: true,
      backupStatus: null,
      confirmResetDraft: false,
      confirmWipeAll: false,
    });
    let timeoutId: number | null = null;
    try {
      const result = await Promise.race([
        exportProDeckBackupAsync(),
        new Promise<'__TIMEOUT__'>((resolve) => {
          timeoutId = window.setTimeout(() => resolve('__TIMEOUT__'), 2000);
        }),
      ]);
      if (result === '__TIMEOUT__') {
        this.setState({ backupStatus: 'Pro Deck IndexedDB backup timed out after 2s.' });
        return;
      }
      if (result === null) {
        this.setState({ backupStatus: 'No saved Pro Deck Studio project found in browser storage.' });
        return;
      }
      const filename = `deckslab-pro-deck-backup-${Date.now()}.json`;
      const url = URL.createObjectURL(new Blob([result], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 15_000);
      this.setState({ backupStatus: `Pro Deck backup exported: ${filename}` });
    } catch {
      this.setState({ backupStatus: 'Pro Deck backup download failed in this browser context.' });
    } finally {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      this.setState({ busy: false });
    }
  };

  handleResetDraftAndSessions = async () => {
    if (this.state.busy) return;
    if (!this.state.confirmResetDraft) {
      this.clearResetConfirmTimer();
      this.clearWipeConfirmTimer();
      this.setState({ confirmResetDraft: true, confirmWipeAll: false });
      this.resetConfirmTimer = window.setTimeout(() => {
        this.resetConfirmTimer = null;
        this.setState({ confirmResetDraft: false });
      }, 5000);
      return;
    }
    this.clearResetConfirmTimer();
    this.clearWipeConfirmTimer();
    this.setState({ busy: true, confirmResetDraft: false, confirmWipeAll: false });
    clearRendererCaches();
    clearDecodedImageCache();
    clearDraftAndSessionsLocalStorageSync();
    let finished = false;
    try {
      await Promise.race([
        clearDraftAndSessionsForRecovery().then(() => {
          finished = true;
        }),
        new Promise<void>((resolve) => setTimeout(resolve, 3500)),
      ]);
    } catch {
      // Ignore cleanup failures before hard reload
    } finally {
      if (!finished) {
        clearDraftAndSessionsLocalStorageSync();
      }
    }
    window.location.reload();
  };

  handleFactoryWipeAll = async () => {
    if (this.state.busy) return;
    if (!this.state.confirmWipeAll) {
      this.clearResetConfirmTimer();
      this.clearWipeConfirmTimer();
      this.setState({ confirmWipeAll: true, confirmResetDraft: false });
      this.wipeConfirmTimer = window.setTimeout(() => {
        this.wipeConfirmTimer = null;
        this.setState({ confirmWipeAll: false });
      }, 5000);
      return;
    }
    this.clearResetConfirmTimer();
    this.clearWipeConfirmTimer();
    this.setState({ busy: true, confirmWipeAll: false, confirmResetDraft: false });
    clearRendererCaches();
    clearDecodedImageCache();
    clearAllRecoveryLocalStorageSync();
    clearProDeckStorageSync();
    let finished = false;
    try {
      await Promise.race([
        Promise.all([clearAllRecoveryStorage(), clearProDeckStorageAsync()]).then(() => {
          finished = true;
        }),
        new Promise<void>((resolve) => setTimeout(resolve, 3500)),
      ]);
    } catch {
      // Ignore cleanup failures before hard reload
    } finally {
      if (!finished) {
        clearAllRecoveryLocalStorageSync();
        clearProDeckStorageSync();
      }
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let hasSavedDraft = false;
    try {
      hasSavedDraft = Boolean(
        typeof localStorage !== 'undefined' &&
          (localStorage.getItem(DRAFT_STORAGE_KEY) ||
            LEGACY_DRAFT_STORAGE_KEYS.some((k) => Boolean(localStorage.getItem(k))))
      );
    } catch {
      hasSavedDraft = false;
    }

    return (
      <div className="min-h-screen w-full bg-[#FFF6B3] text-black flex items-center justify-center p-6">
        <div
          ref={this.dialogRef}
          tabIndex={-1}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="recovery-heading"
          aria-describedby={
            this.state.crashLoopDetected
              ? 'recovery-error-summary recovery-crash-loop'
              : 'recovery-error-summary'
          }
          className="max-w-lg w-full bg-white border-4 border-black shadow-[8px_8px_0_0_#000] p-6 space-y-4 outline-none"
        >
          <div className="bg-[#FF2E93] text-black border-[3px] border-black px-3 py-1.5 inline-block text-xs font-bold uppercase">
            WORKBENCH RECOVERY MODE
          </div>
          <h1 id="recovery-heading" className="text-lg font-bold uppercase">
            DECKSLAB ENCOUNTERED AN UNEXPECTED ERROR
          </h1>
          <p
            id="recovery-error-summary"
            className="text-xs bg-[#FFF6B3] border-[3px] border-black p-3 break-words"
          >
            {this.state.errorName ? `${this.state.errorName}: ` : ''}
            {this.state.message}
          </p>
          {this.state.crashLoopDetected && (
            <p
              id="recovery-crash-loop"
              className="text-xs font-bold bg-[#FF2E93] text-black border-[3px] border-black px-3 py-2 break-words"
            >
              REPEATED CRASH DETECTED: Reloading keeps failing. Export a backup with BACKUP DRAFT .JSON, then use RESET DRAFT &amp; SESSIONS.
            </p>
          )}
          <p className="text-[11px] font-bold text-black">
            RESET DRAFT &amp; SESSIONS clears corrupted drafts/sessions while keeping your Personal Presets &amp; Custom Icons intact.
          </p>
          <div role="alert" aria-live="assertive" aria-atomic="true" className="sr-only">
            {this.state.confirmWipeAll
              ? `WARNING: FACTORY WIPE ALL permanently deletes ALL saved drafts, sessions, personal presets, custom icons${
                  IS_FULL_EDITION ? ', and Pro Deck Studio projects/batches' : ''
                }. Click CONFIRM FACTORY WIPE? within 5s to proceed.`
              : this.state.confirmResetDraft
                ? 'WARNING: RESET DRAFT & SESSIONS permanently deletes your active draft and all saved sessions. Click CONFIRM RESET DRAFT? within 5s to proceed.'
                : ''}
          </div>
          <p
            id="recovery-reset-hint"
            className={
              this.state.confirmResetDraft
                ? 'text-[11px] font-bold bg-[#FF2E93] text-black border-[3px] border-black px-3 py-2 uppercase'
                : 'sr-only'
            }
          >
            {this.state.confirmResetDraft
              ? 'WARNING: RESET DRAFT & SESSIONS permanently deletes your active draft and all saved sessions. Click CONFIRM RESET DRAFT? within 5s to proceed.'
              : 'Reset Draft and Sessions permanently deletes your active draft and saved sessions.'}
          </p>
          <p
            id="recovery-wipe-hint"
            className={
              this.state.confirmWipeAll
                ? 'text-[11px] font-bold bg-[#FF2E93] text-black border-[3px] border-black px-3 py-2 uppercase'
                : 'sr-only'
            }
          >
            {this.state.confirmWipeAll
              ? `WARNING: FACTORY WIPE ALL permanently deletes ALL saved drafts, sessions, personal presets, custom icons${
                  IS_FULL_EDITION ? ', and Pro Deck Studio projects/batches' : ''
                }. Click CONFIRM FACTORY WIPE? within 5s to proceed.`
              : `Factory Wipe All permanently clears all DeckSlab drafts, sessions, personal presets, custom icons${
                  IS_FULL_EDITION ? ', and Pro Deck Studio data' : ''
                }.`}
          </p>
          {this.state.backupStatus && (
            <p
              role="status"
              aria-live="polite"
              className="text-xs font-bold bg-[#FFE600] border-[3px] border-black px-3 py-2 break-words"
            >
              {this.state.backupStatus}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={this.state.busy}
              onClick={this.handleSoftReload}
              className="nb-btn bg-[#FFE600] text-black px-4 py-2 min-h-[32px] text-xs font-bold uppercase cursor-pointer disabled:bg-[#FFF6B3] disabled:border-dashed disabled:shadow-none disabled:cursor-not-allowed"
            >
              {hasSavedDraft ? 'RELOAD (KEEP DRAFT)' : 'RELOAD WORKBENCH'}
            </button>
            <button
              type="button"
              disabled={this.state.busy}
              onClick={() => void this.handleDownloadBackup()}
              className="nb-btn bg-white text-black px-4 py-2 min-h-[32px] text-xs font-bold uppercase cursor-pointer disabled:bg-[#FFF6B3] disabled:border-dashed disabled:shadow-none disabled:cursor-not-allowed"
            >
              {hasSavedDraft ? 'BACKUP DRAFT .JSON' : 'EXPORT ERROR REPORT'}
            </button>
            {IS_FULL_EDITION && (
              <button
                type="button"
                disabled={this.state.busy}
                onClick={() => void this.handleDownloadProBackup()}
                className="nb-btn bg-white text-black px-4 py-2 min-h-[32px] text-xs font-bold uppercase cursor-pointer disabled:bg-[#FFF6B3] disabled:border-dashed disabled:shadow-none disabled:cursor-not-allowed"
              >
                BACKUP PRO DECK .JSON
              </button>
            )}
            <button
              type="button"
              disabled={this.state.busy}
              aria-describedby="recovery-reset-hint"
              onClick={() => void this.handleResetDraftAndSessions()}
              className="nb-btn bg-[#FF2E93] text-black px-4 py-2 min-h-[32px] text-xs font-bold uppercase cursor-pointer disabled:bg-[#FFF6B3] disabled:border-dashed disabled:shadow-none disabled:cursor-not-allowed"
            >
              {this.state.confirmResetDraft ? 'CONFIRM RESET DRAFT?' : 'RESET DRAFT & SESSIONS'}
            </button>
            <button
              type="button"
              disabled={this.state.busy}
              aria-describedby="recovery-wipe-hint"
              onClick={() => void this.handleFactoryWipeAll()}
              className="nb-btn bg-black text-[#FFE600] px-4 py-2 min-h-[32px] text-xs font-bold uppercase cursor-pointer disabled:bg-[#FFF6B3] disabled:text-black disabled:border-dashed disabled:shadow-none disabled:cursor-not-allowed"
            >
              {this.state.confirmWipeAll ? 'CONFIRM FACTORY WIPE?' : 'FACTORY WIPE ALL'}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
