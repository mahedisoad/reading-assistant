import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  addHistoryEntry,
  clearAllUserData,
  clearHistory,
  deleteHistoryEntry,
  deleteSavedTerm,
  exportHistoryCsv,
  exportHistoryJson,
  exportSavedCsv,
  exportSavedJson,
  listHistory,
  listSavedTerms,
  resetDbForTesting,
  saveTerm,
  updateSavedTermNote,
  type HistoryEntry,
  type SavedTermEntry,
} from './db';

describe('IndexedDB db module', () => {
  beforeEach(async () => {
    resetDbForTesting();
    await clearAllUserData();
  });

  const sampleHistory: HistoryEntry = {
    id: 'h1',
    selectedText: 'catastrophic forgetting',
    mode: 'explain',
    language: 'English',
    answer: 'Catastrophic forgetting means overwriting prior knowledge.',
    provider: 'mock',
    model: 'mock',
    pageTitle: 'Neural Networks',
    domain: 'en.wikipedia.org',
    createdAt: 1000,
  };

  const olderHistory: HistoryEntry = {
    id: 'h2',
    selectedText: 'backpropagation',
    mode: 'meaning',
    language: 'Bangla',
    answer: 'Gradient calculation algorithm.',
    provider: 'ollama',
    model: 'qwen2.5:3b',
    pageTitle: 'Deep Learning',
    domain: 'example.com',
    createdAt: 500,
  };

  it('adds, queries newest-first, searches, filters, and deletes history entries', async () => {
    await addHistoryEntry(olderHistory);
    await addHistoryEntry(sampleHistory);

    const all = await listHistory();
    expect(all.map((i) => i.id)).toEqual(['h1', 'h2']);

    const bySearch = await listHistory({ search: 'forgetting' });
    expect(bySearch).toHaveLength(1);
    expect(bySearch[0].id).toBe('h1');

    const byMode = await listHistory({ mode: 'meaning' });
    expect(byMode.map((i) => i.id)).toEqual(['h2']);

    const byDomain = await listHistory({ domain: 'en.wikipedia.org' });
    expect(byDomain.map((i) => i.id)).toEqual(['h1']);

    await deleteHistoryEntry('h1');
    expect((await listHistory()).map((i) => i.id)).toEqual(['h2']);

    await clearHistory();
    expect(await listHistory()).toEqual([]);
  });

  it('saves terms, searches, updates notes, deletes, and clears all user data', async () => {
    const term: SavedTermEntry = {
      id: 's1',
      term: 'Transformer',
      mode: 'explain',
      language: 'English',
      answer: 'Self-attention architecture.',
      note: '',
      tags: ['ml', 'nlp'],
      sourceTitle: 'Attention Is All You Need',
      sourceDomain: 'arxiv.org',
      createdAt: 2000,
      historyId: 'h1',
    };

    await saveTerm(term);
    await addHistoryEntry(sampleHistory);

    expect(await listSavedTerms('Attention')).toHaveLength(1);
    await updateSavedTermNote('s1', 'Key paper term');
    const updated = await listSavedTerms();
    expect(updated[0].note).toBe('Key paper term');

    await deleteSavedTerm('s1');
    expect(await listSavedTerms()).toHaveLength(0);

    await saveTerm(term);
    await clearAllUserData();
    expect(await listSavedTerms()).toHaveLength(0);
    expect(await listHistory()).toHaveLength(0);
  });

  it('exports history and saved terms as JSON and escaped CSV', () => {
    const hJson = exportHistoryJson([sampleHistory]);
    expect(JSON.parse(hJson)).toHaveLength(1);

    const hCsv = exportHistoryCsv([
      { ...sampleHistory, answer: 'Line 1, "quoted"\nLine 2' },
    ]);
    expect(hCsv).toContain('id,selectedText,mode,language,answer');
    expect(hCsv).toContain('"Line 1, ""quoted""\nLine 2"');

    const sEntry: SavedTermEntry = {
      id: 's1',
      term: 'Transformer',
      mode: 'meaning',
      language: 'English',
      answer: 'Architecture',
      note: 'Important',
      tags: ['ml'],
      sourceTitle: 'Paper',
      sourceDomain: 'arxiv.org',
      createdAt: 1000,
    };
    expect(JSON.parse(exportSavedJson([sEntry]))).toHaveLength(1);
    expect(exportSavedCsv([sEntry])).toContain('term,mode,language,answer,note,tags');
  });
});
