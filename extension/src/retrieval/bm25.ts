import { normalizeForSearch } from '../shared/search';
import type { ConversationChunk } from './chunk';

const ENGLISH_STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'has', 'he',
  'in', 'is', 'it', 'its', 'of', 'on', 'that', 'the', 'to', 'was', 'were', 'will',
  'with', 'this', 'these', 'those', 'they', 'their', 'them', 'or', 'but', 'not',
]);

export const BM25_MIN_SCORE = 0.5;
const K1 = 1.5;
const B = 0.75;

export interface ScoredChunk {
  chunk: ConversationChunk;
  score: number;
  source: 'bm25' | 'embedding';
}

export function tokenizeForBm25(text: string): string[] {
  const norm = normalizeForSearch(text);
  if (!norm) return [];
  const matches = norm.match(/[\p{L}\p{N}\p{M}]+/gu);
  if (!matches) return [];
  return matches.filter((token) => !ENGLISH_STOPWORDS.has(token));
}

export function rankBm25Chunks(
  query: string,
  chunks: readonly ConversationChunk[],
  options: { topK?: number; minScore?: number } = {},
): ScoredChunk[] {
  const topK = options.topK ?? 3;
  const minScore = options.minScore ?? BM25_MIN_SCORE;
  const queryTokens = Array.from(new Set(tokenizeForBm25(query)));
  if (queryTokens.length === 0 || chunks.length === 0) {
    return [];
  }

  const normQuery = normalizeForSearch(query);
  const tokenizedDocs = chunks.map((c) => tokenizeForBm25(c.text));
  const avgDocLen =
    tokenizedDocs.reduce((sum, doc) => sum + doc.length, 0) / Math.max(1, tokenizedDocs.length);

  // Document frequencies
  const df = new Map<string, number>();
  for (const tokens of tokenizedDocs) {
    const unique = new Set(tokens);
    for (const t of unique) {
      df.set(t, (df.get(t) ?? 0) + 1);
    }
  }

  // Find the earliest assistant message index that introduces/contains the full normalized query
  let firstAssistantIntroIdx: number | null = null;
  for (const c of chunks) {
    if (c.role === 'assistant' && normQuery && normalizeForSearch(c.text).includes(normQuery)) {
      if (firstAssistantIntroIdx === null || c.messageIndex < firstAssistantIntroIdx) {
        firstAssistantIntroIdx = c.messageIndex;
      }
    }
  }

  const N = chunks.length;
  const scored: ScoredChunk[] = [];

  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    const docTokens = tokenizedDocs[i];
    if (docTokens.length === 0) continue;

    const tf = new Map<string, number>();
    for (const t of docTokens) {
      tf.set(t, (tf.get(t) ?? 0) + 1);
    }

    let score = 0;
    for (const qToken of queryTokens) {
      const freq = tf.get(qToken) ?? 0;
      if (freq === 0) continue;
      const docFreq = df.get(qToken) ?? 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const denom = freq + K1 * (1 - B + B * (docTokens.length / Math.max(1, avgDocLen)));
      score += idf * ((freq * (K1 + 1)) / denom);
    }

    if (score <= 0) continue;

    const normChunk = normalizeForSearch(chunk.text);
    const hasExactPhrase = normQuery.length > 0 && normChunk.includes(normQuery);

    if (
      firstAssistantIntroIdx !== null &&
      chunk.role === 'assistant' &&
      chunk.messageIndex === firstAssistantIntroIdx
    ) {
      score *= 2.5;
    } else if (chunk.role === 'user' && hasExactPhrase && docTokens.length >= 4) {
      score *= 1.1;
    }

    if (score >= minScore) {
      scored.push({ chunk, score, source: 'bm25' });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.chunk.messageIndex - b.chunk.messageIndex;
  });

  return scored.slice(0, topK);
}

// Backwards-compatible helper export
export function rankBm25(query: string, chunks: string[]): string[] {
  const mapped: ConversationChunk[] = chunks.map((text, idx) => ({
    id: `raw:${idx}`,
    conversationId: 'raw',
    role: 'assistant',
    messageIndex: idx,
    chunkIndex: 0,
    messageHash: String(idx),
    text,
  }));
  return rankBm25Chunks(query, mapped, { minScore: 0 }).map((s) => s.chunk.text);
}
