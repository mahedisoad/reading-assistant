export interface BackgroundItem {
  term: string;
  text: string;
}

export interface ParsedExplainAnswer {
  background: BackgroundItem[];
  explanation: string;
  hadStructure: boolean;
}

export interface ParsedCodeExplain {
  summary: string;
  steps: string[];
  note: string;
  hadStructure: boolean;
}

export interface ParsedFormulaExplain {
  summary: string;
  symbols: string[];
  steps: string[];
  hadStructure: boolean;
}

const BG_MARKER_RE = /(?:^|\n)\s*(?:\*{1,2}\s*)?\[\s*background\s*\](?:\s*\*{1,2})?\s*(?=\n|$)/i;
const EXPLAIN_MARKER_RE = /(?:^|\n)\s*(?:\*{1,2}\s*)?\[\s*explain\s*\](?:\s*\*{1,2})?\s*(?=\n|$)/i;
const TRAILING_PARTIAL_MARKER_RE = /\n?\s*\[[a-zA-Z\s]*$/;

const KNOWN_MARKERS = ['[BACKGROUND]', '[EXPLAIN]', '[SUMMARY]', '[STEPS]', '[NOTE]', '[SYMBOLS]'];

function stripPartialTrailingMarker(text: string): string {
  const match = text.match(TRAILING_PARTIAL_MARKER_RE);
  if (!match) return text;
  const candidate = match[0].trim().toUpperCase();
  if (KNOWN_MARKERS.some((m) => m.startsWith(candidate))) {
    return text.slice(0, match.index ?? text.length);
  }
  return text;
}

function parseBackgroundLine(rawLine: string): BackgroundItem | null {
  const withoutBullet = rawLine
    .trim()
    .replace(/^(?:[-*•]+|\d+[.)])\s+/, '')
    .trim();
  if (!withoutBullet) {
    return null;
  }

  const clean = withoutBullet.replace(/\*\*/g, '');
  const colonIdx = clean.indexOf(':');
  if (colonIdx > 0) {
    const term = clean.slice(0, colonIdx).trim();
    const text = clean.slice(colonIdx + 1).trim();
    if (term && text) {
      return { term, text };
    }
    if (text) {
      return { term: '', text };
    }
  }

  const dashIdx = clean.search(/\s+[—–-]\s+/);
  if (dashIdx > 0) {
    const term = clean.slice(0, dashIdx).trim();
    const text = clean.slice(dashIdx).replace(/^\s+[—–-]\s+/, '').trim();
    if (term && text) {
      return { term, text };
    }
  }

  return { term: '', text: clean };
}

function parseBackgroundBlock(block: string): BackgroundItem[] {
  const items: BackgroundItem[] = [];
  for (const line of block.split('\n')) {
    const parsed = parseBackgroundLine(line);
    if (parsed) {
      items.push(parsed);
      if (items.length >= 2) {
        break;
      }
    }
  }
  return items;
}

export function parseExplainAnswer(rawText: string): ParsedExplainAnswer {
  if (!rawText || !rawText.trim()) {
    return { background: [], explanation: '', hadStructure: false };
  }

  const text = stripPartialTrailingMarker(rawText);
  const bgMatch = text.match(BG_MARKER_RE);
  const explainMatch = text.match(EXPLAIN_MARKER_RE);

  if (bgMatch && explainMatch) {
    const bgStart = (bgMatch.index ?? 0) + bgMatch[0].length;
    const explainStart = explainMatch.index ?? 0;
    const explainEnd = explainStart + explainMatch[0].length;

    if (explainStart >= bgStart) {
      const bgBlock = text.slice(bgStart, explainStart);
      const explanation = text.slice(explainEnd).trim();
      return {
        background: parseBackgroundBlock(bgBlock),
        explanation,
        hadStructure: true,
      };
    }
  }

  if (explainMatch && !bgMatch) {
    const explainEnd = (explainMatch.index ?? 0) + explainMatch[0].length;
    return {
      background: [],
      explanation: text.slice(explainEnd).trim(),
      hadStructure: true,
    };
  }

  if (bgMatch && !explainMatch) {
    const bgStart = (bgMatch.index ?? 0) + bgMatch[0].length;
    const bgBlock = text.slice(bgStart);
    return {
      background: parseBackgroundBlock(bgBlock),
      explanation: '',
      hadStructure: true,
    };
  }

  const fallback = text
    .replace(/\[background\]/gi, '')
    .replace(/\[explain\]/gi, '')
    .trim();

  return {
    background: [],
    explanation: fallback,
    hadStructure: false,
  };
}

function splitMarkedSections(rawText: string): Array<{ tag: string; body: string }> {
  const text = stripPartialTrailingMarker(rawText);
  const markerRe = /(?:^|\n)\s*(?:\*{1,2}\s*)?\[\s*(summary|steps|note|symbols)\s*\](?:\s*\*{1,2})?\s*(?=\n|$)/gi;
  const matches = Array.from(text.matchAll(markerRe));
  if (matches.length === 0) {
    return [];
  }

  const sections: Array<{ tag: string; body: string }> = [];
  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i];
    const start = (m.index ?? 0) + m[0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
    sections.push({
      tag: m[1].toUpperCase(),
      body: text.slice(start, end).trim(),
    });
  }
  return sections;
}

function splitListLines(block: string): string[] {
  return block
    .split('\n')
    .map((line) => line.trim().replace(/^(?:[-*•]+|\d+[.)])\s+/, '').trim())
    .filter(Boolean);
}

export function parseCodeExplainAnswer(rawText: string): ParsedCodeExplain {
  if (!rawText || !rawText.trim()) {
    return { summary: '', steps: [], note: '', hadStructure: false };
  }

  const sections = splitMarkedSections(rawText);
  if (sections.length === 0) {
    return {
      summary: stripPartialTrailingMarker(rawText).trim(),
      steps: [],
      note: '',
      hadStructure: false,
    };
  }

  let summary = '';
  let steps: string[] = [];
  let note = '';

  for (const sec of sections) {
    if (sec.tag === 'SUMMARY') {
      summary = sec.body;
    } else if (sec.tag === 'STEPS') {
      steps = splitListLines(sec.body);
    } else if (sec.tag === 'NOTE') {
      note = sec.body;
    }
  }

  return { summary, steps, note, hadStructure: true };
}

export function parseFormulaExplainAnswer(rawText: string): ParsedFormulaExplain {
  if (!rawText || !rawText.trim()) {
    return { summary: '', symbols: [], steps: [], hadStructure: false };
  }

  const sections = splitMarkedSections(rawText);
  if (sections.length === 0) {
    return {
      summary: stripPartialTrailingMarker(rawText).trim(),
      symbols: [],
      steps: [],
      hadStructure: false,
    };
  }

  let summary = '';
  let symbols: string[] = [];
  let steps: string[] = [];

  for (const sec of sections) {
    if (sec.tag === 'SUMMARY') {
      summary = sec.body;
    } else if (sec.tag === 'SYMBOLS') {
      symbols = splitListLines(sec.body);
    } else if (sec.tag === 'STEPS') {
      steps = splitListLines(sec.body);
    }
  }

  return { summary, symbols, steps, hadStructure: true };
}

export function getBackgroundCardTitle(language: string): string {
  const lower = language.trim().toLowerCase();
  if (lower.includes('bangla') || lower.includes('bengali') || lower === 'bn') {
    return 'পড়ার আগে জেনে নিন';
  }
  return 'Before you read this';
}
