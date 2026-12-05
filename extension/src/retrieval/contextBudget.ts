import type { ScoredChunk } from './bm25';

// ~1500 tokens * ~4 chars/token
export const MAX_CONTEXT_TOKENS = 1500;
export const CHARS_PER_TOKEN = 4;
export const MAX_CONTEXT_CHARS = MAX_CONTEXT_TOKENS * CHARS_PER_TOKEN;

export interface ContextBudgetResult {
  context: string;
  userPrompt?: string;
  includedChunks: ScoredChunk[];
  estimatedTokens: number;
}

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

export function formatRetrievedChunk(item: ScoredChunk): string {
  const msgNum = item.chunk.messageIndex + 1;
  const heading = item.chunk.heading ? ` [${item.chunk.heading}]` : '';
  return `Earlier in this conversation (message ${msgNum}, ${item.chunk.role})${heading}:\n${item.chunk.text}`;
}

export function assembleContextWithBudget(params: {
  currentResponse: string;
  userPrompt?: string;
  retrievedChunks: readonly ScoredChunk[];
  maxTokens?: number;
}): ContextBudgetResult {
  const maxChars = (params.maxTokens ?? MAX_CONTEXT_TOKENS) * CHARS_PER_TOKEN;
  const currentResponse = params.currentResponse.trim();
  const userPrompt = params.userPrompt?.trim() || undefined;

  // Priority 1: current response + its user prompt
  const promptChars = userPrompt ? userPrompt.length + 16 : 0;
  let clippedCurrent = currentResponse;
  if (clippedCurrent.length + promptChars > maxChars) {
    const allowedForCurrent = Math.max(200, maxChars - promptChars);
    clippedCurrent = clippedCurrent.slice(0, allowedForCurrent);
  }

  let remainingChars = Math.max(0, maxChars - clippedCurrent.length - promptChars);
  const includedChunks: ScoredChunk[] = [];
  const formattedChunks: string[] = [];

  // Add retrieved chunks in score order, truncating or dropping older/lower-ranked chunks if over budget.
  for (const item of params.retrievedChunks) {
    if (remainingChars < 80) break;
    const formatted = formatRetrievedChunk(item);
    if (formatted.length + 2 <= remainingChars) {
      includedChunks.push(item);
      formattedChunks.push(formatted);
      remainingChars -= formatted.length + 2;
    } else {
      // Truncate this chunk to fit remaining budget if enough room for a useful snippet
      const header = `Earlier in this conversation (message ${item.chunk.messageIndex + 1}, ${item.chunk.role}):\n`;
      if (remainingChars > header.length + 60) {
        const bodyBudget = remainingChars - header.length - 5;
        const truncatedText = `${item.chunk.text.slice(0, bodyBudget).trimEnd()}...`;
        includedChunks.push({
          ...item,
          chunk: { ...item.chunk, text: truncatedText },
        });
        formattedChunks.push(`${header}${truncatedText}`);
        remainingChars = 0;
      }
      break;
    }
  }

  const parts = [clippedCurrent, ...formattedChunks].filter(Boolean);
  const context = parts.join('\n\n');
  const estimatedTokens = estimateTokens(`${userPrompt ?? ''}\n${context}`);

  return {
    context,
    userPrompt,
    includedChunks,
    estimatedTokens,
  };
}
