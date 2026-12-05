import { describe, expect, it } from 'vitest';
import { searchRecords, splitHighlightSegments, type SearchableRecord } from './search';

interface TestItem extends SearchableRecord {
  id: string;
}

const SAMPLE_RECORDS: TestItem[] = [
  {
    id: 'exact',
    selectedText: 'Transformer',
    answer: 'A neural network architecture using self-attention.',
    pageTitle: 'Attention Is All You Need',
    domain: 'arxiv.org',
    mode: 'meaning',
    language: 'English',
    createdAt: 100,
  },
  {
    id: 'starts-with',
    selectedText: 'Transformer (deep learning)',
    answer: 'Sequence transduction model.',
    pageTitle: 'Wikipedia',
    domain: 'en.wikipedia.org',
    mode: 'explain',
    language: 'English',
    createdAt: 200,
  },
  {
    id: 'contains',
    selectedText: 'Vision Transformer',
    answer: 'Applies attention to image patches.',
    pageTitle: 'ViT Paper',
    domain: 'arxiv.org',
    mode: 'explain',
    language: 'English',
    createdAt: 300,
  },
  {
    id: 'answer-only',
    selectedText: 'Self-attention',
    answer: 'Core mechanism inside a Transformer block.',
    pageTitle: 'Deep Learning Notes',
    domain: 'example.com',
    mode: 'ask',
    language: 'English',
    createdAt: 400,
  },
  {
    id: 'catastrophic',
    selectedText: 'Catastrophic Forgetting',
    answer: 'Loss of prior knowledge when learning new tasks.',
    pageTitle: 'Continual Learning',
    domain: 'ml.org',
    mode: 'meaning',
    language: 'English',
    createdAt: 500,
  },
  {
    id: 'bangla',
    selectedText: 'অ্যালগরিদম',
    answer: 'সমস্যা সমাধানের ধাপে ধাপে নির্দেশনা।',
    pageTitle: 'কম্পিউটার বিজ্ঞান',
    domain: 'bn.wikipedia.org',
    mode: 'meaning',
    language: 'Bangla',
    createdAt: 600,
  },
  {
    id: 'hindi',
    selectedText: 'कृत्रिम बुद्धिमत्ता',
    answer: 'मशीनों द्वारा मानव बुद्धि का अनुकरण।',
    pageTitle: 'एआई परिचय',
    domain: 'hi.wikipedia.org',
    mode: 'explain',
    language: 'Hindi',
    createdAt: 700,
  },
  {
    id: 'accented',
    selectedText: 'Café',
    answer: 'A small restaurant selling light meals and drinks.',
    pageTitle: 'Résumé & Café Guide',
    domain: 'culture.fr',
    mode: 'meaning',
    language: 'French',
    createdAt: 800,
  },
];

describe('searchRecords', () => {
  it('matches case-insensitively and by substring with ranking order', () => {
    const lower = searchRecords(SAMPLE_RECORDS, 'transformer');
    expect(lower.usedFuzzy).toBe(false);
    expect(lower.items.map((i) => i.id)).toEqual([
      'exact',
      'starts-with',
      'contains',
      'answer-only',
    ]);

    const prefix = searchRecords(SAMPLE_RECORDS, 'trans');
    expect(prefix.items.map((i) => i.id)).toEqual([
      'starts-with',
      'exact',
      'contains',
      'answer-only',
    ]);

    const upper = searchRecords(SAMPLE_RECORDS, 'TRANSFORMER');
    expect(upper.items.map((i) => i.id)).toEqual([
      'exact',
      'starts-with',
      'contains',
      'answer-only',
    ]);
  });

  it('supports multi-word AND queries in any order', () => {
    const res = searchRecords(SAMPLE_RECORDS, 'forgetting catastrophic');
    expect(res.items.map((i) => i.id)).toEqual(['catastrophic']);

    const crossField = searchRecords(SAMPLE_RECORDS, 'arxiv vision');
    expect(crossField.items.map((i) => i.id)).toEqual(['contains']);
  });

  it('supports Bangla, Hindi, and Latin accent folding', () => {
    expect(searchRecords(SAMPLE_RECORDS, 'অ্যালগরিদম').items.map((i) => i.id)).toEqual(['bangla']);
    expect(searchRecords(SAMPLE_RECORDS, 'ধাপে').items.map((i) => i.id)).toEqual(['bangla']);
    expect(searchRecords(SAMPLE_RECORDS, 'बुद्धिमत्ता').items.map((i) => i.id)).toEqual(['hindi']);
    expect(searchRecords(SAMPLE_RECORDS, 'cafe').items.map((i) => i.id)).toEqual(['accented']);
    expect(searchRecords(SAMPLE_RECORDS, 'résumé').items.map((i) => i.id)).toEqual(['accented']);
  });

  it('searches mode, language, and domain fields', () => {
    expect(searchRecords(SAMPLE_RECORDS, 'french').items.map((i) => i.id)).toEqual(['accented']);
    expect(searchRecords(SAMPLE_RECORDS, 'ask').items.some((i) => i.id === 'answer-only')).toBe(
      true,
    );
    expect(searchRecords(SAMPLE_RECORDS, 'arxiv.org').items.map((i) => i.id)).toEqual([
      'contains',
      'exact',
    ]);
  });

  it('tolerates missing/undefined fields in old records', () => {
    const oldRecords: TestItem[] = [
      { id: 'old-1', selectedText: 'Legacy term' },
      { id: 'old-2', answer: 'Only answer text' },
      { id: 'old-3' },
    ];
    expect(() => searchRecords(oldRecords, 'legacy')).not.toThrow();
    expect(searchRecords(oldRecords, 'legacy').items.map((i) => i.id)).toEqual(['old-1']);
    expect(searchRecords(oldRecords, 'answer').items.map((i) => i.id)).toEqual(['old-2']);
  });

  it('handles special characters and very long queries safely', () => {
    const specialRecords: TestItem[] = [
      { id: 'sp', selectedText: 'array[0] + (a*b)?\\', createdAt: 1 },
    ];
    expect(() => searchRecords(specialRecords, '( ) [ ] * + ? \\')).not.toThrow();
    expect(searchRecords(specialRecords, '[0]').items.map((i) => i.id)).toEqual(['sp']);
    expect(() => searchRecords(specialRecords, 'x'.repeat(2000))).not.toThrow();
  });

  it('returns all records newest first for empty query', () => {
    const empty = searchRecords(SAMPLE_RECORDS, '   ');
    expect(empty.usedFuzzy).toBe(false);
    expect(empty.items[0].id).toBe('accented');
    expect(empty.items[empty.items.length - 1].id).toBe('exact');
  });

  it('falls back to Levenshtein-1 fuzzy match for typos on 5+ char words', () => {
    const fuzzy = searchRecords(SAMPLE_RECORDS, 'transfromer');
    expect(fuzzy.usedFuzzy).toBe(true);
    expect(fuzzy.items.length).toBeGreaterThan(0);
    expect(fuzzy.items.some((i) => i.id === 'exact')).toBe(true);
  });
});

describe('splitHighlightSegments', () => {
  it('highlights case/accent matches safely without HTML injection', () => {
    const segs = splitHighlightSegments('Café & <script>Transformer</script>', ['transformer', 'cafe']);
    expect(segs.filter((s) => s.matched).map((s) => s.text)).toEqual(['Café', 'Transformer']);
  });
});
