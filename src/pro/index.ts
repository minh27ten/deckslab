// Open-Core standalone Mini stub (Pro modules are maintained privately).

import type { MutableRefObject, ReactElement } from 'react';
import type { ProFeatureDescriptor } from '../core/proRoadmapData';
import type { CardState } from '../core/types';

export interface ProDeckStudioModalProps {
  open: boolean;
  initialTab?: ProStudioTabId;
  onClose: () => void;
  currentCard: CardState;
  includeBleed: boolean;
  fontsReadyTick: number;
  onLoadCardToWorkbench: (card: CardState, label: string) => void;
  onShowNotice: (kind: 'ok' | 'warn' | 'err', text: string) => void;
  returnFocusRef?: MutableRefObject<HTMLElement | null>;
}

export type ProStudioTabId = 'batch' | 'rules' | 'templates' | 'pnp' | 'engines';

export type { ProFeatureDescriptor };

export const PRO_EDITION_MARKER = '';
export const PRO_EDITION_TITLE = '';
export const PRO_EDITION_SUBTITLE = '';

export const PRO_FEATURES: readonly ProFeatureDescriptor[] = Object.freeze([]);

export function getProEditionBanner(): string {
  return '';
}

export function ProDeckStudioModal(_props: ProDeckStudioModalProps): ReactElement | null {
  return null;
}

export function clearProDeckStorageSync(): void {
  // No-op in mini build
}

export function clearProDeckStorageAsync(): Promise<void> {
  return Promise.resolve();
}

export function exportProDeckBackupAsync(): Promise<string | null> {
  return Promise.resolve(null);
}
