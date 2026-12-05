import type { SelectionPayload } from './types';

export type RuntimeMessage =
  | { type: 'SELECTION_ACTION'; payload: SelectionPayload }
  | { type: 'SELECTION_UPDATED'; payload: SelectionPayload }
  | { type: 'COLLAPSE_SIDEBAR' }
  | { type: 'RESTORE_SIDEBAR' }
  | { type: 'PANEL_CLOSED' };

export const SESSION_STORAGE_KEY = 'latestSelection';
export const PANEL_PORT_NAME = 'ra-sidepanel';
