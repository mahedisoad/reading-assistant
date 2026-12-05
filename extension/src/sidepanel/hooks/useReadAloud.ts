import { useCallback, useEffect, useRef, useState } from 'react';
import {
  chunkTextForSpeech,
  detectSpeechLanguage,
  normalizeLangCode,
  pickBestVoice,
  type SpeechChunk,
} from '../speech/readAloud';

export type SpeechStatus = 'idle' | 'speaking' | 'paused';

export interface ActiveSpeechRange {
  start: number;
  end: number;
}

interface UseReadAloudOptions {
  text: string;
  pageLang?: string;
  preferredVoices?: Record<string, string>;
  autoPlay?: boolean;
}

export function useReadAloud({
  text,
  pageLang,
  preferredVoices,
  autoPlay = false,
}: UseReadAloudOptions) {
  const [status, setStatus] = useState<SpeechStatus>('idle');
  const [rate, setRate] = useState(1);
  const [activeRange, setActiveRange] = useState<ActiveSpeechRange | null>(null);
  const [missingVoiceLang, setMissingVoiceLang] = useState<string | null>(null);
  const [wasTruncated, setWasTruncated] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() =>
    typeof window !== 'undefined' && 'speechSynthesis' in window
      ? window.speechSynthesis.getVoices()
      : [],
  );

  const sessionIdRef = useRef(0);
  const rateRef = useRef(rate);
  rateRef.current = rate;

  const stop = useCallback(() => {
    sessionIdRef.current += 1;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setStatus('idle');
    setActiveRange(null);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    const synth = window.speechSynthesis;
    const refresh = () => setVoices(synth.getVoices());
    refresh();
    synth.addEventListener?.('voiceschanged', refresh);
    return () => {
      synth.removeEventListener?.('voiceschanged', refresh);
    };
  }, []);

  // Stop immediately when selected text changes or panel unmounts.
  useEffect(() => {
    stop();
    setMissingVoiceLang(null);
    setErrorMessage(null);
    setWasTruncated(false);
  }, [text, stop]);

  useEffect(() => {
    return () => {
      stop();
    };
  }, [stop]);

  const speakChunks = useCallback(
    (chunks: SpeechChunk[], voice: SpeechSynthesisVoice | null, langCode: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setErrorMessage('Speech synthesis is not supported in this browser.');
        return;
      }

      const synth = window.speechSynthesis;
      synth.cancel();
      const currentSession = ++sessionIdRef.current;

      setStatus('speaking');
      setErrorMessage(null);

      const speakAt = (idx: number) => {
        if (sessionIdRef.current !== currentSession) return;
        if (idx >= chunks.length) {
          setStatus('idle');
          setActiveRange(null);
          return;
        }

        const chunk = chunks[idx];
        const utterance = new SpeechSynthesisUtterance(chunk.text);
        utterance.rate = rateRef.current;
        utterance.lang = voice?.lang || langCode;
        if (voice) {
          utterance.voice = voice;
        }

        utterance.onstart = () => {
          if (sessionIdRef.current !== currentSession) return;
          setActiveRange({ start: chunk.start, end: chunk.end });
        };

        utterance.onboundary = () => {
          if (sessionIdRef.current !== currentSession) return;
          setActiveRange({ start: chunk.start, end: chunk.end });
        };

        utterance.onend = () => {
          if (sessionIdRef.current !== currentSession) return;
          speakAt(idx + 1);
        };

        utterance.onerror = (ev) => {
          if (sessionIdRef.current !== currentSession) return;
          if (ev.error === 'canceled' || ev.error === 'interrupted') {
            return;
          }
          setErrorMessage(`Speech error: ${ev.error || 'playback failed'}`);
          setStatus('idle');
          setActiveRange(null);
        };

        synth.speak(utterance);
      };

      speakAt(0);
    },
    [],
  );

  const play = useCallback(
    async (allowFallbackVoice = false) => {
      if (!text.trim()) {
        setErrorMessage('No text selected to read aloud.');
        return;
      }
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setErrorMessage('Speech synthesis is not supported in this browser.');
        return;
      }

      if (status === 'paused') {
        window.speechSynthesis.resume();
        setStatus('speaking');
        return;
      }

      const { chunks, wasTruncated: truncated } = chunkTextForSpeech(text);
      setWasTruncated(truncated);
      if (chunks.length === 0) {
        setErrorMessage('No readable text found.');
        return;
      }

      const detectedLang = await detectSpeechLanguage(text, pageLang);
      const baseLang = normalizeLangCode(detectedLang);
      const availableVoices =
        voices.length > 0 ? voices : window.speechSynthesis.getVoices();
      const preferredUri = preferredVoices?.[baseLang];
      const choice = pickBestVoice(availableVoices, detectedLang, preferredUri);

      if (!choice.matched && !allowFallbackVoice && availableVoices.length > 0) {
        setMissingVoiceLang(baseLang);
        return;
      }

      setMissingVoiceLang(null);
      speakChunks(chunks, choice.voice, detectedLang);
    },
    [pageLang, preferredVoices, speakChunks, status, text, voices],
  );

  const pause = useCallback(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (status === 'speaking') {
      window.speechSynthesis.pause();
      setStatus('paused');
    }
  }, [status]);

  useEffect(() => {
    if (autoPlay && text.trim()) {
      void play(false);
    }
    // Only auto-trigger when text changes and autoPlay is enabled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, autoPlay]);

  return {
    status,
    rate,
    setRate,
    activeRange,
    missingVoiceLang,
    wasTruncated,
    errorMessage,
    voices,
    play,
    pause,
    stop,
  };
}
