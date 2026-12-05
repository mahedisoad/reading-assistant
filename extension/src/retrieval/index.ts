import type { ActionMode, ConversationMessageSummary } from '../shared/types';
import { rankBm25Chunks, type ScoredChunk } from './bm25';
import {
  ConversationIndex,
  hashStringFnv1a,
  shouldRetrieveOlderMessages,
} from './chunk';
import { assembleContextWithBudget } from './contextBudget';
import { rankEmbeddingChunks, type EmbedProgressInfo } from './embed';

export const sharedConversationIndex = new ConversationIndex();

export interface RetrievalOutcome {
  context: string;
  userPrompt?: string;
  retrievedChunks: ScoredChunk[];
  retrievedChunksHash: string;
  usedRetrieval: boolean;
}

export async function retrieveConversationContext(params: {
  queryText: string;
  currentResponse: string;
  userPrompt?: string;
  mode: ActionMode;
  shareContext: boolean;
  skipRetrieval?: boolean;
  enableEmbeddings?: boolean;
  conversationId?: string;
  earlierMessages?: readonly ConversationMessageSummary[];
  signal?: AbortSignal;
  onEmbedProgress?: (info: EmbedProgressInfo) => void;
}): Promise<RetrievalOutcome> {
  if (!params.shareContext) {
    return {
      context: '',
      userPrompt: undefined,
      retrievedChunks: [],
      retrievedChunksHash: '',
      usedRetrieval: false,
    };
  }

  const baseBudget = assembleContextWithBudget({
    currentResponse: params.currentResponse,
    userPrompt: params.userPrompt,
    retrievedChunks: [],
  });

  if (
    params.skipRetrieval ||
    !params.conversationId ||
    !params.earlierMessages ||
    params.earlierMessages.length === 0 ||
    !shouldRetrieveOlderMessages({
      selectedText: params.queryText,
      currentResponse: params.currentResponse,
      mode: params.mode,
      shareContext: params.shareContext,
    })
  ) {
    return {
      context: baseBudget.context,
      userPrompt: baseBudget.userPrompt,
      retrievedChunks: [],
      retrievedChunksHash: '',
      usedRetrieval: false,
    };
  }

  const chunks = await sharedConversationIndex.updateIncrementalAsync(
    params.conversationId,
    params.earlierMessages,
  );
  if (params.signal?.aborted || chunks.length === 0) {
    return {
      context: baseBudget.context,
      userPrompt: baseBudget.userPrompt,
      retrievedChunks: [],
      retrievedChunksHash: '',
      usedRetrieval: false,
    };
  }

  let scored = rankBm25Chunks(params.queryText, chunks, { topK: 3 });

  if (scored.length === 0 && params.enableEmbeddings && !params.signal?.aborted) {
    scored = await rankEmbeddingChunks({
      query: params.queryText,
      chunks,
      topK: 3,
      signal: params.signal,
      onProgress: params.onEmbedProgress,
    });
  }

  if (params.signal?.aborted || scored.length === 0) {
    return {
      context: baseBudget.context,
      userPrompt: baseBudget.userPrompt,
      retrievedChunks: [],
      retrievedChunksHash: '',
      usedRetrieval: false,
    };
  }

  const budgeted = assembleContextWithBudget({
    currentResponse: params.currentResponse,
    userPrompt: params.userPrompt,
    retrievedChunks: scored,
  });

  const retrievedChunksHash = hashStringFnv1a(
    budgeted.includedChunks.map((c) => `${c.chunk.id}:${c.score.toFixed(4)}`).join('|'),
  );

  return {
    context: budgeted.context,
    userPrompt: budgeted.userPrompt,
    retrievedChunks: budgeted.includedChunks,
    retrievedChunksHash,
    usedRetrieval: budgeted.includedChunks.length > 0,
  };
}
