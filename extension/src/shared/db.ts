import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { searchRecords } from './search';
import type { ActionMode, SelectionKind } from './types';

export const APP_DB_NAME = 'reading-assistant-db';
export const APP_DB_VERSION = 2;

export interface HistoryEntry {
  id: string;
  selectedText: string;
  mode: ActionMode;
  kind?: SelectionKind;
  codeLanguage?: string;
  latex?: string;
  language: string;
  answer: string;
  provider: string;
  model: string;
  pageTitle: string;
  domain: string;
  pageUrl?: string;
  createdAt: number;
}

export interface SavedTermEntry {
  id: string;
  term: string;
  mode: ActionMode;
  kind?: SelectionKind;
  codeLanguage?: string;
  latex?: string;
  language: string;
  answer: string;
  note: string;
  tags: string[];
  sourceTitle: string;
  sourceDomain: string;
  createdAt: number;
  historyId?: string;
}

export interface CachedAnswerEntry {
  key: string;
  text: string;
  usedFallback: boolean;
  providerLabel?: string;
  createdAt: number;
}

export interface ChunkVectorEntry {
  id: string;
  conversationId: string;
  messageHash: string;
  chunkIndex: number;
  vector: number[];
  updatedAt: number;
}

interface ReadingAssistantDB extends DBSchema {
  history: {
    key: string;
    value: HistoryEntry;
    indexes: {
      createdAt: number;
      domain: string;
      selectedText: string;
    };
  };
  savedTerms: {
    key: string;
    value: SavedTermEntry;
    indexes: {
      createdAt: number;
      term: string;
    };
  };
  cache: {
    key: string;
    value: CachedAnswerEntry;
  };
  chunkVectors: {
    key: string;
    value: ChunkVectorEntry;
    indexes: {
      conversationId: string;
    };
  };
}

let dbPromise: Promise<IDBPDatabase<ReadingAssistantDB>> | null = null;
const dataChangeListeners = new Set<() => void>();

export function subscribeDataChanged(listener: () => void): () => void {
  dataChangeListeners.add(listener);
  return () => {
    dataChangeListeners.delete(listener);
  };
}

function notifyDataChanged(): void {
  for (const listener of dataChangeListeners) {
    try {
      listener();
    } catch {
      // Ignore listener errors
    }
  }
}

export function resetDbForTesting(): void {
  dbPromise = null;
}

export async function openAppDb(): Promise<IDBPDatabase<ReadingAssistantDB> | null> {
  if (typeof indexedDB === 'undefined') {
    return null;
  }
  if (!dbPromise) {
    dbPromise = openDB<ReadingAssistantDB>(APP_DB_NAME, APP_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('history')) {
          const historyStore = db.createObjectStore('history', { keyPath: 'id' });
          historyStore.createIndex('createdAt', 'createdAt');
          historyStore.createIndex('domain', 'domain');
          historyStore.createIndex('selectedText', 'selectedText');
        }
        if (!db.objectStoreNames.contains('savedTerms')) {
          const savedStore = db.createObjectStore('savedTerms', { keyPath: 'id' });
          savedStore.createIndex('createdAt', 'createdAt');
          savedStore.createIndex('term', 'term');
        }
        if (!db.objectStoreNames.contains('cache')) {
          db.createObjectStore('cache', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('chunkVectors')) {
          const vecStore = db.createObjectStore('chunkVectors', { keyPath: 'id' });
          vecStore.createIndex('conversationId', 'conversationId');
        }
      },
    });
  }
  return dbPromise;
}

export function createRecordId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function addHistoryEntry(entry: HistoryEntry): Promise<void> {
  const db = await openAppDb();
  if (!db) return;
  await db.put('history', entry);
  notifyDataChanged();
}

export interface HistoryQuery {
  search?: string;
  mode?: ActionMode | 'all';
  domain?: string;
}

export interface HistorySearchOutput {
  items: HistoryEntry[];
  usedFuzzy: boolean;
  tokens: string[];
  totalCount: number;
  domains: string[];
}

export async function searchHistoryEntries(query: HistoryQuery = {}): Promise<HistorySearchOutput> {
  const db = await openAppDb();
  if (!db) {
    return { items: [], usedFuzzy: false, tokens: [], totalCount: 0, domains: [] };
  }

  const all = await db.getAll('history');
  const domainSet = new Set<string>();
  for (const item of all) {
    if (item.domain) domainSet.add(item.domain);
  }
  const domains = Array.from(domainSet).sort();

  const modeFilter = query.mode && query.mode !== 'all' ? query.mode : null;
  const domainFilter = query.domain && query.domain !== 'all' ? query.domain : null;

  const filteredByFacets = all.filter((item) => {
    if (modeFilter && item.mode !== modeFilter) return false;
    if (domainFilter && item.domain !== domainFilter) return false;
    return true;
  });

  const result = searchRecords(filteredByFacets, query.search ?? '');
  return {
    items: result.items,
    usedFuzzy: result.usedFuzzy,
    tokens: result.tokens,
    totalCount: all.length,
    domains,
  };
}

export async function listHistory(query: HistoryQuery = {}): Promise<HistoryEntry[]> {
  const res = await searchHistoryEntries(query);
  return res.items;
}

export async function deleteHistoryEntry(id: string): Promise<void> {
  const db = await openAppDb();
  if (!db) return;
  await db.delete('history', id);
  notifyDataChanged();
}

export async function clearHistory(): Promise<void> {
  const db = await openAppDb();
  if (!db) return;
  await db.clear('history');
  notifyDataChanged();
}

export async function saveTerm(entry: SavedTermEntry): Promise<void> {
  const db = await openAppDb();
  if (!db) return;
  await db.put('savedTerms', entry);
  notifyDataChanged();
}

export interface SavedSearchOutput {
  items: SavedTermEntry[];
  usedFuzzy: boolean;
  tokens: string[];
  totalCount: number;
}

export async function searchSavedTerms(search = ''): Promise<SavedSearchOutput> {
  const db = await openAppDb();
  if (!db) {
    return { items: [], usedFuzzy: false, tokens: [], totalCount: 0 };
  }

  const all = await db.getAll('savedTerms');
  const result = searchRecords(all, search);
  return {
    items: result.items,
    usedFuzzy: result.usedFuzzy,
    tokens: result.tokens,
    totalCount: all.length,
  };
}

export async function listSavedTerms(search?: string): Promise<SavedTermEntry[]> {
  const res = await searchSavedTerms(search);
  return res.items;
}

export async function updateSavedTermNote(id: string, note: string): Promise<void> {
  const db = await openAppDb();
  if (!db) return;
  const existing = await db.get('savedTerms', id);
  if (!existing) return;
  await db.put('savedTerms', { ...existing, note });
  notifyDataChanged();
}

export async function deleteSavedTerm(id: string): Promise<void> {
  const db = await openAppDb();
  if (!db) return;
  await db.delete('savedTerms', id);
  notifyDataChanged();
}

export async function clearSavedTerms(): Promise<void> {
  const db = await openAppDb();
  if (!db) return;
  await db.clear('savedTerms');
  notifyDataChanged();
}

export async function clearAllUserData(): Promise<void> {
  await Promise.all([clearHistory(), clearSavedTerms()]);
}

export async function getCacheEntry(key: string): Promise<CachedAnswerEntry | undefined> {
  try {
    const db = await openAppDb();
    if (!db) return undefined;
    return await db.get('cache', key);
  } catch {
    return undefined;
  }
}

export async function putCacheEntry(entry: CachedAnswerEntry): Promise<void> {
  try {
    const db = await openAppDb();
    if (!db) return;
    await db.put('cache', entry);
  } catch {
    // Ignore cache write failures.
  }
}

export async function clearCacheStore(): Promise<void> {
  try {
    const db = await openAppDb();
    if (!db) return;
    await db.clear('cache');
  } catch {
    // Ignore clear errors.
  }
}

export async function getChunkVector(id: string): Promise<ChunkVectorEntry | undefined> {
  try {
    const db = await openAppDb();
    if (!db) return undefined;
    return await db.get('chunkVectors', id);
  } catch {
    return undefined;
  }
}

export async function putChunkVector(entry: ChunkVectorEntry): Promise<void> {
  try {
    const db = await openAppDb();
    if (!db) return;
    await db.put('chunkVectors', entry);
  } catch {
    // Ignore storage errors.
  }
}

function escapeCsvCell(value: string): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportHistoryJson(items: HistoryEntry[]): string {
  return JSON.stringify(items, null, 2);
}

export function exportHistoryCsv(items: HistoryEntry[]): string {
  const headers = [
    'id',
    'selectedText',
    'mode',
    'language',
    'answer',
    'provider',
    'model',
    'pageTitle',
    'domain',
    'pageUrl',
    'createdAt',
  ];
  const rows = items.map((item) =>
    [
      item.id,
      item.selectedText,
      item.mode,
      item.language,
      item.answer,
      item.provider,
      item.model,
      item.pageTitle,
      item.domain,
      item.pageUrl ?? '',
      new Date(item.createdAt).toISOString(),
    ]
      .map(escapeCsvCell)
      .join(','),
  );
  return [headers.join(','), ...rows].join('\n');
}

export function exportSavedJson(items: SavedTermEntry[]): string {
  return JSON.stringify(items, null, 2);
}

export function exportSavedCsv(items: SavedTermEntry[]): string {
  const headers = [
    'id',
    'term',
    'mode',
    'language',
    'answer',
    'note',
    'tags',
    'sourceTitle',
    'sourceDomain',
    'createdAt',
    'historyId',
  ];
  const rows = items.map((item) =>
    [
      item.id,
      item.term,
      item.mode,
      item.language,
      item.answer,
      item.note,
      item.tags.join('; '),
      item.sourceTitle,
      item.sourceDomain,
      new Date(item.createdAt).toISOString(),
      item.historyId ?? '',
    ]
      .map(escapeCsvCell)
      .join(','),
  );
  return [headers.join(','), ...rows].join('\n');
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
