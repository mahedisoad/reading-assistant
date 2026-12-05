import { normalizeForSearch } from '../shared/search';
import type { ActionMode } from '../shared/types';

export interface ConversationMessageInput {
  role: 'user' | 'assistant';
  text: string;
  index: number;
  hash?: string;
}

export interface ConversationChunk {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  messageIndex: number;
  chunkIndex: number;
  messageHash: string;
  heading?: string;
  text: string;
}

const DEFAULT_MIN_WORDS = 150;
const DEFAULT_MAX_WORDS = 250;

export function hashStringFnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function deriveConversationId(pageUrl: string, firstMessageText?: string): string {
  try {
    const url = new URL(pageUrl);
    const match = url.pathname.match(/\/(?:c|chat|app|share)\/([A-Za-z0-9_-]{4,})/);
    if (match?.[1]) {
      return `${url.hostname}:${match[1]}`;
    }
    return `${url.hostname}:${hashStringFnv1a(firstMessageText || pageUrl)}`;
  } catch {
    return `local:${hashStringFnv1a(firstMessageText || pageUrl || 'default')}`;
  }
}

export function extractHeading(text: string): string | undefined {
  const firstLine = text.split(/\r?\n/)[0]?.trim() ?? '';
  if (!firstLine) return undefined;
  const mdMatch = firstLine.match(/^#{1,4}\s+(.+)$/);
  if (mdMatch?.[1]) {
    return mdMatch[1].trim().slice(0, 80);
  }
  if (firstLine.length <= 70 && !/[.?!।؟]$/.test(firstLine) && firstLine.split(/\s+/).length <= 10) {
    return firstLine;
  }
  return undefined;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function splitParagraphIntoSentences(paragraph: string): string[] {
  const parts = paragraph
    .split(/(?<=[.?!।؟])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [paragraph.trim()];
}

export function chunkText(
  text: string,
  minWords = DEFAULT_MIN_WORDS,
  maxWords = DEFAULT_MAX_WORDS,
): string[] {
  const clean = text.trim();
  if (!clean) return [];

  if (countWords(clean) <= maxWords) {
    return [clean];
  }

  const paragraphs = clean
    .split(/\n{2,}|\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  const units: string[] = [];
  for (const para of paragraphs) {
    if (countWords(para) <= maxWords) {
      units.push(para);
    } else {
      units.push(...splitParagraphIntoSentences(para));
    }
  }

  const chunks: string[] = [];
  let currentParts: string[] = [];
  let currentWords = 0;

  for (const unit of units) {
    const unitWords = countWords(unit);
    if (currentWords > 0 && currentWords + unitWords > maxWords && currentWords >= minWords) {
      chunks.push(currentParts.join(' '));
      currentParts = [unit];
      currentWords = unitWords;
    } else if (currentWords > 0 && currentWords + unitWords > maxWords) {
      chunks.push(currentParts.join(' '));
      currentParts = [unit];
      currentWords = unitWords;
    } else {
      currentParts.push(unit);
      currentWords += unitWords;
    }
  }

  if (currentParts.length > 0) {
    chunks.push(currentParts.join(' '));
  }

  return chunks;
}

export function chunkMessage(
  conversationId: string,
  msg: ConversationMessageInput,
): ConversationChunk[] {
  const messageHash = msg.hash || hashStringFnv1a(`${msg.role}:${msg.text}`);
  const heading = extractHeading(msg.text);
  const parts = chunkText(msg.text);
  return parts.map((part, chunkIndex) => ({
    id: `${conversationId}:${msg.index}:${messageHash}:${chunkIndex}`,
    conversationId,
    role: msg.role,
    messageIndex: msg.index,
    chunkIndex,
    messageHash,
    heading,
    text: part,
  }));
}

interface IndexedMessageRecord {
  hash: string;
  chunks: ConversationChunk[];
}

export class ConversationIndex {
  private byConversation = new Map<string, Map<number, IndexedMessageRecord>>();

  updateSync(
    conversationId: string,
    messages: readonly ConversationMessageInput[],
  ): ConversationChunk[] {
    let msgMap = this.byConversation.get(conversationId);
    if (!msgMap) {
      msgMap = new Map<number, IndexedMessageRecord>();
      this.byConversation.set(conversationId, msgMap);
    }

    const activeIndices = new Set<number>();
    const allChunks: ConversationChunk[] = [];

    for (const msg of messages) {
      activeIndices.add(msg.index);
      const hash = msg.hash || hashStringFnv1a(`${msg.role}:${msg.text}`);
      const existing = msgMap.get(msg.index);
      if (existing && existing.hash === hash) {
        allChunks.push(...existing.chunks);
      } else {
        const chunks = chunkMessage(conversationId, { ...msg, hash });
        msgMap.set(msg.index, { hash, chunks });
        allChunks.push(...chunks);
      }
    }

    for (const idx of Array.from(msgMap.keys())) {
      if (!activeIndices.has(idx)) {
        msgMap.delete(idx);
      }
    }

    return allChunks;
  }

  async updateIncrementalAsync(
    conversationId: string,
    messages: readonly ConversationMessageInput[],
    batchSize = 25,
  ): Promise<ConversationChunk[]> {
    if (messages.length <= batchSize) {
      return this.updateSync(conversationId, messages);
    }

    let msgMap = this.byConversation.get(conversationId);
    if (!msgMap) {
      msgMap = new Map<number, IndexedMessageRecord>();
      this.byConversation.set(conversationId, msgMap);
    }

    const activeIndices = new Set<number>();
    const allChunks: ConversationChunk[] = [];

    for (let i = 0; i < messages.length; i += 1) {
      const msg = messages[i];
      activeIndices.add(msg.index);
      const hash = msg.hash || hashStringFnv1a(`${msg.role}:${msg.text}`);
      const existing = msgMap.get(msg.index);
      if (existing && existing.hash === hash) {
        allChunks.push(...existing.chunks);
      } else {
        const chunks = chunkMessage(conversationId, { ...msg, hash });
        msgMap.set(msg.index, { hash, chunks });
        allChunks.push(...chunks);
      }

      if ((i + 1) % batchSize === 0 && i + 1 < messages.length) {
        await new Promise<void>((resolve) => {
          if (typeof requestIdleCallback === 'function') {
            requestIdleCallback(() => resolve(), { timeout: 16 });
          } else {
            setTimeout(resolve, 0);
          }
        });
      }
    }

    for (const idx of Array.from(msgMap.keys())) {
      if (!activeIndices.has(idx)) {
        msgMap.delete(idx);
      }
    }

    return allChunks;
  }

  getStats(conversationId: string): { messageCount: number; chunkCount: number } {
    const msgMap = this.byConversation.get(conversationId);
    if (!msgMap) return { messageCount: 0, chunkCount: 0 };
    let chunkCount = 0;
    for (const entry of msgMap.values()) {
      chunkCount += entry.chunks.length;
    }
    return { messageCount: msgMap.size, chunkCount };
  }
}

function responseDefinesTerm(normalizedResponse: string, normalizedTerm: string): boolean {
  if (!normalizedTerm) return false;
  const escaped = normalizedTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const defPatterns = [
    new RegExp(`\\b${escaped}\\s+(?:is|are|means|refers to|stands for|denotes|describes)\\b`, 'u'),
    new RegExp(`\\b${escaped}\\s*[:—–-]\\s+\\S`, 'u'),
    new RegExp(`(?:defined as|known as|called)\\s+["']?${escaped}["']?`, 'u'),
  ];
  return defPatterns.some((re) => re.test(normalizedResponse));
}

export function shouldRetrieveOlderMessages(params: {
  selectedText: string;
  currentResponse: string;
  mode: ActionMode;
  shareContext: boolean;
}): boolean {
  if (!params.shareContext) return false;
  if (params.mode === 'meaning') return false;

  const normSelected = normalizeForSearch(params.selectedText);
  const normResponse = normalizeForSearch(params.currentResponse);
  if (!normSelected) return false;

  if (!normResponse.includes(normSelected)) {
    return true;
  }

  const selectedWords = normSelected.split(' ').filter(Boolean).length;
  const responseWords = normResponse.split(' ').filter(Boolean).length;

  // Short term inside a long response that does not define it
  if (selectedWords <= 4 && responseWords >= 50 && !responseDefinesTerm(normResponse, normSelected)) {
    return true;
  }

  return false;
}
