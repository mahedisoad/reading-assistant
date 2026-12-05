import type { ActionMode, SelectionKind } from '../shared/types';

export const MEANING_MAX_TOKENS = 130;
export const EXPLAIN_MAX_TOKENS = 225;
export const ASK_MAX_TOKENS = 200;
export const CODE_FORMULA_MAX_TOKENS = 350;

export const MEANING_WORD_LIMIT = 80;
export const EXPLAIN_WORD_LIMIT = 140;
export const ASK_WORD_LIMIT = 120;
export const CODE_FORMULA_WORD_LIMIT = 220;

export const MAX_OUTPUT_TOKENS_CEILING = Math.max(
  MEANING_MAX_TOKENS,
  EXPLAIN_MAX_TOKENS,
  ASK_MAX_TOKENS,
  CODE_FORMULA_MAX_TOKENS,
);

export const DEFAULT_TEMPERATURE = 0.3;

export function getMaxTokensForMode(mode: ActionMode, kind: SelectionKind = 'text'): number {
  if (mode === 'explain' && (kind === 'code' || kind === 'formula')) {
    return CODE_FORMULA_MAX_TOKENS;
  }
  switch (mode) {
    case 'meaning':
      return MEANING_MAX_TOKENS;
    case 'explain':
      return EXPLAIN_MAX_TOKENS;
    case 'ask':
      return ASK_MAX_TOKENS;
  }
}

export function getWordLimitForMode(mode: ActionMode, kind: SelectionKind = 'text'): number {
  if (mode === 'explain' && (kind === 'code' || kind === 'formula')) {
    return CODE_FORMULA_WORD_LIMIT;
  }
  switch (mode) {
    case 'meaning':
      return MEANING_WORD_LIMIT;
    case 'explain':
      return EXPLAIN_WORD_LIMIT;
    case 'ask':
      return ASK_WORD_LIMIT;
  }
}
