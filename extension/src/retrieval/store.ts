import { getMaxTokensForMode } from '../llm/config';
import { PROMPT_VERSION } from '../llm/prompts';
import {
  clearCacheStore,
  getCacheEntry,
  putCacheEntry,
  type CachedAnswerEntry,
} from '../shared/db';
import type { ActionMode, SelectionKind } from '../shared/types';

export type { CachedAnswerEntry };

export interface AnswerCacheKeyParams {
  selectedText: string;
  context: string;
  mode: ActionMode;
  kind?: SelectionKind;
  language: string;
  provider: string;
  model: string;
  maxTokens?: number;
  retrievedChunksHash?: string;
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export async function buildAnswerCacheKey(params: AnswerCacheKeyParams): Promise<string> {
  const kind = params.kind ?? 'text';
  const tokenLimit = params.maxTokens ?? getMaxTokensForMode(params.mode, kind);
  const raw = [
    PROMPT_VERSION,
    String(tokenLimit),
    kind,
    params.selectedText,
    params.context,
    params.retrievedChunksHash ?? '',
    params.mode,
    params.language,
    params.provider,
    params.model,
  ].join('\0');

  if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
    const bytes = new TextEncoder().encode(raw);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return fnv1aHex(raw);
}

export async function getCachedAnswer(key: string): Promise<CachedAnswerEntry | undefined> {
  return getCacheEntry(key);
}

export async function setCachedAnswer(entry: CachedAnswerEntry): Promise<void> {
  await putCacheEntry(entry);
}

export async function clearCache(): Promise<void> {
  await clearCacheStore();
}
