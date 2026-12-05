export interface SearchableRecord {
  selectedText?: string;
  term?: string;
  answer?: string;
  pageTitle?: string;
  sourceTitle?: string;
  domain?: string;
  sourceDomain?: string;
  mode?: string;
  language?: string;
  note?: string;
  tags?: string[];
  createdAt?: number;
}

export interface SearchOptions {
  enableFuzzy?: boolean;
}

export interface SearchResult<T extends SearchableRecord> {
  items: T[];
  usedFuzzy: boolean;
  tokens: string[];
}

export interface HighlightSegment {
  text: string;
  matched: boolean;
}

export function normalizeForSearch(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function tokenizeQuery(query: string): string[] {
  const norm = normalizeForSearch(query);
  return norm ? norm.split(' ').filter(Boolean) : [];
}

function getPrimaryText(record: SearchableRecord): string {
  return normalizeForSearch(record.selectedText ?? record.term ?? '');
}

function getAllFieldTexts(record: SearchableRecord): string[] {
  const fields: unknown[] = [
    record.selectedText,
    record.term,
    record.answer,
    record.pageTitle,
    record.sourceTitle,
    record.domain,
    record.sourceDomain,
    record.mode,
    record.language,
    record.note,
  ];
  if (Array.isArray(record.tags)) {
    fields.push(...record.tags);
  }
  return fields.map(normalizeForSearch).filter(Boolean);
}

function levenshteinAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;

  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
    } else {
      edits += 1;
      if (edits > 1) return false;
      if (la === lb && i + 1 < la && a[i] === b[j + 1] && a[i + 1] === b[j]) {
        // Adjacent transposition (e.g. transfromer <-> transformer) counts as 1 typo.
        i += 2;
        j += 2;
      } else if (la > lb) {
        i += 1;
      } else if (lb > la) {
        j += 1;
      } else {
        i += 1;
        j += 1;
      }
    }
  }
  if (i < la || j < lb) {
    edits += 1;
  }
  return edits <= 1;
}

function fieldContainsFuzzyToken(words: string[], token: string): boolean {
  if (token.length < 5) return false;
  for (const w of words) {
    if (Math.abs(w.length - token.length) <= 1 && levenshteinAtMostOne(w, token)) {
      return true;
    }
  }
  return false;
}

function scoreRecord(
  record: SearchableRecord,
  normalizedQuery: string,
  tokens: string[],
  fuzzy: boolean,
): number | null {
  const primary = getPrimaryText(record);
  const fields = getAllFieldTexts(record);
  const combined = fields.join(' ');
  const combinedWords = fuzzy ? combined.split(/[^\p{L}\p{N}]+/u).filter(Boolean) : [];

  for (const token of tokens) {
    const exactMatch = combined.includes(token);
    if (!exactMatch && (!fuzzy || !fieldContainsFuzzyToken(combinedWords, token))) {
      return null;
    }
  }

  if (primary === normalizedQuery) return 0;
  if (primary.startsWith(normalizedQuery)) return 1;
  if (primary.includes(normalizedQuery)) return 2;
  if (tokens.every((t) => primary.includes(t))) return 2;
  return 3;
}

export function searchRecords<T extends SearchableRecord>(
  records: readonly T[],
  query: string,
  options: SearchOptions = {},
): SearchResult<T> {
  const normalizedQuery = normalizeForSearch(query);
  const tokens = tokenizeQuery(query);

  if (tokens.length === 0) {
    const sorted = [...records].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
    return { items: sorted, usedFuzzy: false, tokens: [] };
  }

  const runPass = (fuzzy: boolean) => {
    const scored: Array<{ item: T; rank: number; createdAt: number }> = [];
    for (const item of records) {
      const rank = scoreRecord(item, normalizedQuery, tokens, fuzzy);
      if (rank !== null) {
        scored.push({ item, rank, createdAt: item.createdAt ?? 0 });
      }
    }
    scored.sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return b.createdAt - a.createdAt;
    });
    return scored.map((entry) => entry.item);
  };

  const exactItems = runPass(false);
  if (exactItems.length > 0 || options.enableFuzzy === false) {
    return { items: exactItems, usedFuzzy: false, tokens };
  }

  const hasLongToken = tokens.some((t) => t.length >= 5);
  if (!hasLongToken) {
    return { items: [], usedFuzzy: false, tokens };
  }

  const fuzzyItems = runPass(true);
  return {
    items: fuzzyItems,
    usedFuzzy: fuzzyItems.length > 0,
    tokens,
  };
}

/**
 * Splits `text` into highlighted and non-highlighted segments without using RegExp
 * on raw query tokens, so special characters and HTML-like strings are always safe.
 */
export function splitHighlightSegments(
  text: string,
  tokens: readonly string[],
): HighlightSegment[] {
  if (!text || tokens.length === 0) {
    return text ? [{ text, matched: false }] : [];
  }

  const cleanTokens = Array.from(new Set(tokens.map(normalizeForSearch).filter(Boolean)));
  if (cleanTokens.length === 0) {
    return [{ text, matched: false }];
  }

  // Build normalized string with an index map back to original character positions.
  let norm = '';
  const origIndices: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const folded = ch
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .normalize('NFKC')
      .toLowerCase();
    for (let k = 0; k < folded.length; k += 1) {
      norm += folded[k];
      origIndices.push(i);
    }
  }

  const ranges: Array<[number, number]> = [];
  for (const token of cleanTokens) {
    let from = 0;
    while (from < norm.length) {
      const idx = norm.indexOf(token, from);
      if (idx === -1) break;
      const startOrig = origIndices[idx];
      const endNorm = idx + token.length - 1;
      const endOrig = (origIndices[endNorm] ?? startOrig) + 1;
      ranges.push([startOrig, endOrig]);
      from = idx + token.length;
    }
  }

  if (ranges.length === 0) {
    return [{ text, matched: false }];
  }

  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of ranges) {
    const last = merged[merged.length - 1];
    if (!last || start > last[1]) {
      merged.push([start, end]);
    } else if (end > last[1]) {
      last[1] = end;
    }
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), matched: false });
    }
    segments.push({ text: text.slice(start, end), matched: true });
    cursor = end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), matched: false });
  }
  return segments;
}
