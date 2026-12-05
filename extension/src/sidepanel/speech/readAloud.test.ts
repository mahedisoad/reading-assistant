import { describe, expect, it } from 'vitest';
import { chunkTextForSpeech, MAX_READ_ALOUD_CHARS, pickBestVoice } from './readAloud';

describe('chunkTextForSpeech', () => {
  it('splits long paragraphs at sentence boundaries without dropping text', () => {
    const sentences = [
      'First sentence is clear and concise.',
      'Second sentence explains the core concept in detail!',
      'Third sentence asks a question?',
      'বাংলা বাক্য এখানে শেষ হয়।',
      'Line one\nLine two',
    ];
    const full = sentences.join(' ');
    const res = chunkTextForSpeech(full, 60);
    expect(res.wasTruncated).toBe(false);
    expect(res.chunks.length).toBeGreaterThanOrEqual(4);
    for (const chunk of res.chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(60);
      expect(res.cappedText.slice(chunk.start, chunk.end)).toBe(chunk.text);
    }
    const rejoined = res.chunks.map((c) => c.text).join(' ');
    expect(rejoined).toContain('First sentence');
    expect(rejoined).toContain('বাংলা বাক্য এখানে শেষ হয়।');
    expect(rejoined).toContain('Line two');
  });

  it('caps input at 5000 characters and marks wasTruncated', () => {
    const longText = 'word '.repeat(1200);
    const res = chunkTextForSpeech(longText);
    expect(res.wasTruncated).toBe(true);
    expect(res.cappedText.length).toBe(MAX_READ_ALOUD_CHARS);
  });
});

describe('pickBestVoice', () => {
  const makeVoice = (name: string, lang: string, localService = true, isDefault = false) =>
    ({
      name,
      lang,
      localService,
      default: isDefault,
      voiceURI: name,
    }) as SpeechSynthesisVoice;

  const voices = [
    makeVoice('Google US', 'en-US', false, true),
    makeVoice('Microsoft David', 'en-US', true, false),
    makeVoice('Bangla Voice', 'bn-BD', true, false),
  ];

  it('prefers local voice for matching language and honors preferredVoiceUri', () => {
    const enChoice = pickBestVoice(voices, 'en-US');
    expect(enChoice.matched).toBe(true);
    expect(enChoice.voice?.name).toBe('Microsoft David');

    const prefChoice = pickBestVoice(voices, 'en-US', 'Google US');
    expect(prefChoice.matched).toBe(true);
    expect(prefChoice.voice?.name).toBe('Google US');

    const bnChoice = pickBestVoice(voices, 'bn');
    expect(bnChoice.matched).toBe(true);
    expect(bnChoice.voice?.name).toBe('Bangla Voice');
  });

  it('reports matched=false and returns closest voice when language is missing', () => {
    const jaChoice = pickBestVoice(voices, 'ja-JP');
    expect(jaChoice.matched).toBe(false);
    expect(jaChoice.baseLang).toBe('ja');
    expect(jaChoice.voice?.name).toBe('Google US');
  });
});
