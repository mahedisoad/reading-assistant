import { getChunkVector, putChunkVector } from '../shared/db';
import type { ScoredChunk } from './bm25';
import type { ConversationChunk } from './chunk';

export const EMBED_MODEL_ID = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
export const EMBED_APPROX_SIZE_MB = 118;
export const EMBED_MIN_SIMILARITY = 0.35;

export interface EmbedProgressInfo {
  status: string;
  progress?: number;
}

export type EmbedderFn = (
  text: string,
  options?: { signal?: AbortSignal; onProgress?: (info: EmbedProgressInfo) => void },
) => Promise<number[]>;

let testEmbedder: EmbedderFn | null = null;
let cachedPipelinePromise: Promise<(text: string, opts?: Record<string, unknown>) => Promise<{ data?: ArrayLike<number> }>> | null = null;

export function setEmbedderForTesting(fn: EmbedderFn | null): void {
  testEmbedder = fn;
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

async function getTransformersExtractor(
  onProgress?: (info: EmbedProgressInfo) => void,
) {
  if (!cachedPipelinePromise) {
    cachedPipelinePromise = (async () => {
      const transformers = await import('@huggingface/transformers');
      if (transformers.env) {
        transformers.env.useBrowserCache = true;
      }
      const extractor = await transformers.pipeline('feature-extraction', EMBED_MODEL_ID, {
        progress_callback: (ev: { status?: string; progress?: number }) => {
          onProgress?.({
            status: ev.status ?? 'loading',
            progress: typeof ev.progress === 'number' ? ev.progress : undefined,
          });
        },
      });
      return extractor as unknown as (
        text: string,
        opts?: Record<string, unknown>,
      ) => Promise<{ data?: ArrayLike<number> }>;
    })();
  }
  try {
    return await cachedPipelinePromise;
  } catch (err) {
    cachedPipelinePromise = null;
    throw err;
  }
}

export async function embedText(
  text: string,
  options: { signal?: AbortSignal; onProgress?: (info: EmbedProgressInfo) => void } = {},
): Promise<number[]> {
  if (options.signal?.aborted) {
    return [];
  }

  if (testEmbedder) {
    return testEmbedder(text, options);
  }

  if (typeof window !== 'undefined') {
    const winEmbedder = (window as unknown as { __raMockEmbedder?: EmbedderFn }).__raMockEmbedder;
    if (typeof winEmbedder === 'function') {
      return winEmbedder(text, options);
    }
  }

  const extractor = await getTransformersExtractor(options.onProgress);
  if (options.signal?.aborted) {
    return [];
  }
  const output = await extractor(text, { pooling: 'mean', normalize: true });
  return output?.data ? Array.from(output.data) : [];
}

export async function rankEmbeddingChunks(params: {
  query: string;
  chunks: readonly ConversationChunk[];
  topK?: number;
  minSimilarity?: number;
  signal?: AbortSignal;
  onProgress?: (info: EmbedProgressInfo) => void;
}): Promise<ScoredChunk[]> {
  const topK = params.topK ?? 3;
  const minSimilarity = params.minSimilarity ?? EMBED_MIN_SIMILARITY;
  if (!params.query.trim() || params.chunks.length === 0 || params.signal?.aborted) {
    return [];
  }

  try {
    const queryVec = await embedText(params.query, {
      signal: params.signal,
      onProgress: params.onProgress,
    });
    if (queryVec.length === 0 || params.signal?.aborted) {
      return [];
    }

    const scored: ScoredChunk[] = [];
    for (const chunk of params.chunks) {
      if (params.signal?.aborted) {
        return [];
      }

      const cached = await getChunkVector(chunk.id);
      let chunkVec = cached?.vector;
      if (!chunkVec || chunkVec.length === 0) {
        chunkVec = await embedText(chunk.text, { signal: params.signal });
        if (chunkVec.length > 0 && !params.signal?.aborted) {
          await putChunkVector({
            id: chunk.id,
            conversationId: chunk.conversationId,
            messageHash: chunk.messageHash,
            chunkIndex: chunk.chunkIndex,
            vector: chunkVec,
            updatedAt: Date.now(),
          });
        }
      }

      if (chunkVec && chunkVec.length > 0) {
        const sim = cosineSimilarity(queryVec, chunkVec);
        if (sim >= minSimilarity) {
          scored.push({ chunk, score: sim, source: 'embedding' });
        }
      }
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.chunk.messageIndex - b.chunk.messageIndex;
    });

    return scored.slice(0, topK);
  } catch {
    // Silently fall back to BM25 results if model fails to load or run
    return [];
  }
}
