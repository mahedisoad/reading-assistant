import type { SelectionPayload } from './types';

export type RuntimeMessage =
  | { type: 'SELECTION_ACTION'; payload: SelectionPayload }
  | { type: 'PANEL_CLOSED' };

