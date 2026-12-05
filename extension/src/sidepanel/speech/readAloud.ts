export const MAX_READ_ALOUD_CHARS = 5000;
export const MAX_UTTERANCE_CHARS = 200;

export interface SpeechChunk {
  text: string;
  start: number;
  end: number;
}

export interface ChunkedSpeechResult {
  chunks: SpeechChunk[];
  cappedText: string;
  wasTruncated: boolean;
}

export interface VoiceChoice {
  voice: SpeechSynthesisVoice | null;
  matched: boolean;
  baseLang: string;
}

const SENTENCE_END_RE = /[.?!।؟\n]/;

function splitOversizedSegment(
  segment: string,
  baseOffset: number,
  maxLen: number,
): SpeechChunk[] {
  const out: SpeechChunk[] = [];
  let cursor = 0;

  while (cursor < segment.length) {
    // Skip leading whitespace for utterance text, but keep exact offsets.
    while (cursor < segment.length && /\s/.test(segment[cursor])) {
      cursor += 1;
    }
    if (cursor >= segment.length) break;

    let end = Math.min(cursor + maxLen, segment.length);
    if (end < segment.length) {
      const lastSpace = segment.lastIndexOf(' ', end);
      if (lastSpace > cursor) {
        end = lastSpace;
      }
    }

    const slice = segment.slice(cursor, end).trim();
    if (slice) {
      out.push({
        text: slice,
        start: baseOffset + cursor,
        end: baseOffset + end,
      });
    }
    cursor = end;
  }

  return out;
}

export function chunkTextForSpeech(
  rawText: string,
  maxChunkChars = MAX_UTTERANCE_CHARS,
): ChunkedSpeechResult {
  const wasTruncated = rawText.length > MAX_READ_ALOUD_CHARS;
  const cappedText = wasTruncated ? rawText.slice(0, MAX_READ_ALOUD_CHARS) : rawText;

  if (!cappedText.trim()) {
    return { chunks: [], cappedText, wasTruncated };
  }

  // Split into sentence-like segments keeping exact offsets.
  const rawSegments: Array<{ start: number; end: number }> = [];
  let segStart = 0;

  for (let i = 0; i < cappedText.length; i += 1) {
    if (SENTENCE_END_RE.test(cappedText[i])) {
      rawSegments.push({ start: segStart, end: i + 1 });
      segStart = i + 1;
    }
  }
  if (segStart < cappedText.length) {
    rawSegments.push({ start: segStart, end: cappedText.length });
  }

  const chunks: SpeechChunk[] = [];
  for (const seg of rawSegments) {
    const segText = cappedText.slice(seg.start, seg.end);
    const trimmed = segText.trim();
    if (!trimmed) continue;

    const leadingWs = segText.length - segText.trimStart().length;
    const trailingWs = segText.length - segText.trimEnd().length;
    const cleanStart = seg.start + leadingWs;
    const cleanEnd = seg.end - trailingWs;

    if (trimmed.length <= maxChunkChars) {
      chunks.push({ text: trimmed, start: cleanStart, end: cleanEnd });
    } else {
      chunks.push(...splitOversizedSegment(trimmed, cleanStart, maxChunkChars));
    }
  }

  return { chunks, cappedText, wasTruncated };
}

export function normalizeLangCode(lang: string): string {
  const clean = lang.trim().toLowerCase().replace(/_/g, '-');
  if (!clean) return 'en';
  return clean.split('-')[0] || 'en';
}

export function pickBestVoice(
  voices: readonly SpeechSynthesisVoice[],
  targetLang: string,
  preferredVoiceUri?: string,
): VoiceChoice {
  const cleanTarget = targetLang.trim().toLowerCase().replace(/_/g, '-');
  const baseLang = normalizeLangCode(cleanTarget);

  if (voices.length === 0) {
    return { voice: null, matched: false, baseLang };
  }

  if (preferredVoiceUri) {
    const preferred = voices.find((v) => v.voiceURI === preferredVoiceUri || v.name === preferredVoiceUri);
    if (preferred) {
      return { voice: preferred, matched: true, baseLang };
    }
  }

  const matching = voices.filter((v) => {
    const vLang = v.lang.toLowerCase().replace(/_/g, '-');
    return vLang === cleanTarget || vLang.startsWith(`${baseLang}-`) || vLang === baseLang;
  });

  if (matching.length > 0) {
    const sorted = [...matching].sort((a, b) => {
      const aExact = a.lang.toLowerCase().replace(/_/g, '-') === cleanTarget ? 1 : 0;
      const bExact = b.lang.toLowerCase().replace(/_/g, '-') === cleanTarget ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      const aLocal = a.localService ? 1 : 0;
      const bLocal = b.localService ? 1 : 0;
      return bLocal - aLocal;
    });
    return { voice: sorted[0], matched: true, baseLang };
  }

  const fallback = voices.find((v) => v.default) ?? voices[0];
  return { voice: fallback, matched: false, baseLang };
}

export async function detectSpeechLanguage(
  text: string,
  pageLang?: string,
): Promise<string> {
  try {
    if (typeof chrome !== 'undefined' && chrome.i18n?.detectLanguage) {
      const res = await chrome.i18n.detectLanguage(text.slice(0, 1000));
      const top = res.languages?.[0];
      if (top?.language && top.language !== 'und') {
        // Short selections (e.g. single words) often produce low-confidence guesses;
        // prefer pageLang unless detection is reliable.
        if (res.isReliable || !pageLang?.trim()) {
          return top.language;
        }
      }
    }
  } catch {
    // Fall back to pageLang / navigator.language
  }
  if (pageLang?.trim()) {
    return pageLang.trim();
  }
  if (typeof navigator !== 'undefined' && navigator.language) {
    return navigator.language;
  }
  return 'en';
}
