import { afterEach, describe, expect, it } from 'vitest';
import { rankBm25Chunks, tokenizeForBm25 } from './bm25';
import {
  chunkMessage,
  chunkText,
  ConversationIndex,
  shouldRetrieveOlderMessages,
} from './chunk';
import { assembleContextWithBudget, MAX_CONTEXT_TOKENS } from './contextBudget';
import { cosineSimilarity, rankEmbeddingChunks, setEmbedderForTesting } from './embed';
import { buildAnswerCacheKey } from './store';

describe('Phase 4 Retrieval: chunking, BM25, embeddings, budget, and cache', () => {
  afterEach(() => {
    setEmbedderForTesting(null);
  });

  it('splits long messages into 150-250 word chunks at paragraph/sentence boundaries and keeps role/index/heading', () => {
    const sentence = 'Neural networks update shared weights during sequential training across tasks.';
    const para1 = Array.from({ length: 18 }, () => sentence).join(' '); // ~180 words
    const para2 = Array.from({ length: 18 }, () => sentence).join(' '); // ~180 words
    const full = `## Continual Learning\n${para1}\n\n${para2}`;

    const rawChunks = chunkText(full);
    expect(rawChunks.length).toBeGreaterThanOrEqual(2);
    for (const c of rawChunks) {
      const words = c.split(/\s+/).length;
      expect(words).toBeLessThanOrEqual(260);
    }

    const msgChunks = chunkMessage('conv-1', { role: 'assistant', index: 3, text: full });
    expect(msgChunks[0].role).toBe('assistant');
    expect(msgChunks[0].messageIndex).toBe(3);
    expect(msgChunks[0].heading).toBe('Continual Learning');
  });

  it('tokenizes English (removing stopwords) and Bangla/Unicode text properly', () => {
    expect(tokenizeForBm25('The Catastrophic Forgetting in a model')).toEqual([
      'catastrophic',
      'forgetting',
      'model',
    ]);
    expect(tokenizeForBm25('ব্যাকপ্রোপাগেশন হলো একটি অ্যালগরিদম')).toEqual([
      'ব্যাকপ্রোপাগেশন',
      'হলো',
      'একটি',
      'অ্যালগরিদম',
    ]);
  });

  it('ranks the defining assistant message first in BM25', () => {
    const idx = new ConversationIndex();
    const chunks = idx.updateSync('conv-bm25', [
      {
        index: 0,
        role: 'user',
        text: 'Let us discuss neural network training schedules and batch sizes.',
      },
      {
        index: 1,
        role: 'assistant',
        text: 'Batch normalization and warmup help stabilize optimization.',
      },
      {
        index: 2,
        role: 'user',
        text: 'What is Catastrophic Forgetting?',
      },
      {
        index: 3,
        role: 'assistant',
        text: 'Catastrophic Forgetting is a phenomenon where learning a new task overwrites earlier weights and causes sudden loss of old knowledge.',
      },
      {
        index: 4,
        role: 'assistant',
        text: 'Also watch out for Catastrophic Forgetting later in fine-tuning.',
      },
    ]);

    const ranked = rankBm25Chunks('Catastrophic Forgetting', chunks);
    expect(ranked.length).toBeGreaterThan(0);
    expect(ranked[0].chunk.messageIndex).toBe(3);
    expect(ranked[0].chunk.role).toBe('assistant');
  });

  it('decides when to retrieve older messages accurately', () => {
    // Missing from current response -> retrieve
    expect(
      shouldRetrieveOlderMessages({
        selectedText: 'EWC',
        currentResponse: 'Gradient clipping prevents exploding updates.',
        mode: 'explain',
        shareContext: true,
      }),
    ).toBe(true);

    // Short term inside long non-defining response -> retrieve
    const longNonDefining = `${Array.from({ length: 90 }, () => 'word').join(' ')} Catastrophic Forgetting remains an issue.`;
    expect(
      shouldRetrieveOlderMessages({
        selectedText: 'Catastrophic Forgetting',
        currentResponse: longNonDefining,
        mode: 'explain',
        shareContext: true,
      }),
    ).toBe(true);

    // Defined in current response -> do NOT retrieve
    expect(
      shouldRetrieveOlderMessages({
        selectedText: 'Gradient Clipping',
        currentResponse:
          'Gradient Clipping is a technique that caps the norm of gradients during backpropagation.',
        mode: 'explain',
        shareContext: true,
      }),
    ).toBe(false);

    // Meaning mode -> never retrieve
    expect(
      shouldRetrieveOlderMessages({
        selectedText: 'EWC',
        currentResponse: 'Short text.',
        mode: 'meaning',
        shareContext: true,
      }),
    ).toBe(false);

    // shareContext false -> never retrieve
    expect(
      shouldRetrieveOlderMessages({
        selectedText: 'EWC',
        currentResponse: 'Short text.',
        mode: 'explain',
        shareContext: false,
      }),
    ).toBe(false);
  });

  it('enforces ~1500 token context budget, keeping current response + prompt first and trimming older chunks', () => {
    const longChunkText = Array.from({ length: 1100 }, () => 'alpha').join(' ');
    const res = assembleContextWithBudget({
      currentResponse: 'Current response text.',
      userPrompt: 'Current user prompt.',
      retrievedChunks: [
        {
          source: 'bm25',
          score: 3.2,
          chunk: {
            id: 'c1',
            conversationId: 'conv',
            role: 'assistant',
            messageIndex: 3,
            chunkIndex: 0,
            messageHash: 'h1',
            text: longChunkText,
          },
        },
        {
          source: 'bm25',
          score: 2.1,
          chunk: {
            id: 'c2',
            conversationId: 'conv',
            role: 'user',
            messageIndex: 2,
            chunkIndex: 0,
            messageHash: 'h2',
            text: longChunkText,
          },
        },
      ],
    });

    expect(res.estimatedTokens).toBeLessThanOrEqual(MAX_CONTEXT_TOKENS + 10);
    expect(res.context.startsWith('Current response text.')).toBe(true);
    expect(res.context).toContain('Earlier in this conversation (message 4, assistant)');
    expect(res.includedChunks.length).toBe(1);
  });

  it('re-indexes incrementally by message hash and indexes 100 messages well under 500 ms', () => {
    const idx = new ConversationIndex();
    const messages = Array.from({ length: 100 }, (_, i) => ({
      index: i,
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      text: `Message ${i}: optimization, gradients, and training stability details.`,
    }));

    const t0 = performance.now();
    const firstChunks = idx.updateSync('conv-100', messages);
    const elapsed = performance.now() - t0;

    expect(firstChunks).toHaveLength(100);
    expect(elapsed).toBeLessThan(500);

    // Update only 1 message -> other 99 chunk object references remain identical
    const updated = [...messages];
    updated[5] = { index: 5, role: 'assistant', text: 'Updated message 5 content.' };
    const secondChunks = idx.updateSync('conv-100', updated);
    expect(secondChunks[0]).toBe(firstChunks[0]);
    expect(secondChunks[5]).not.toBe(firstChunks[5]);
    expect(secondChunks[5].text).toBe('Updated message 5 content.');
  });

  it('changes answer cache key when retrievedChunksHash changes', async () => {
    const keyA = await buildAnswerCacheKey({
      selectedText: 'Catastrophic Forgetting',
      context: 'ctx',
      mode: 'explain',
      language: 'English',
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      retrievedChunksHash: 'hash-a',
    });
    const keyB = await buildAnswerCacheKey({
      selectedText: 'Catastrophic Forgetting',
      context: 'ctx',
      mode: 'explain',
      language: 'English',
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      retrievedChunksHash: 'hash-b',
    });
    expect(keyA).not.toBe(keyB);
  });

  it('ranks embedding chunks using cosine similarity with mocked embedder', async () => {
    setEmbedderForTesting(async (text) => {
      if (text.includes('forgetting') || text.includes('retention')) return [1, 0, 0];
      if (text.includes('memory loss')) return [0.95, 0.05, 0];
      return [0, 1, 0];
    });

    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1, 4);

    const results = await rankEmbeddingChunks({
      query: 'retention',
      chunks: [
        {
          id: 'e1',
          conversationId: 'c',
          role: 'assistant',
          messageIndex: 1,
          chunkIndex: 0,
          messageHash: 'm1',
          text: 'Unrelated topic about cooking pasta.',
        },
        {
          id: 'e2',
          conversationId: 'c',
          role: 'assistant',
          messageIndex: 3,
          chunkIndex: 0,
          messageHash: 'm3',
          text: 'Sudden memory loss in sequential neural models.',
        },
      ],
    });

    expect(results).toHaveLength(1);
    expect(results[0].chunk.messageIndex).toBe(3);
    expect(results[0].source).toBe('embedding');
  });
});
