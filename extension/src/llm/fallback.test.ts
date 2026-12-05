import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UserSettings } from '../shared/types';
import {
  classifyLLMError,
  computeBackoffMs,
  isDailyQuotaError,
  parseRetryDelayMs,
  sleepWithAbort,
} from './classifier';
import { generateWithFallback } from './orchestrator';
import { LLMError } from './provider';

describe('retry-delay parser & error classifier', () => {
  it('parses Retry-After header and message retry durations', () => {
    expect(parseRetryDelayMs('', '3')).toBe(3000);
    expect(parseRetryDelayMs('Please retry in 2.5s.')).toBe(2500);
    expect(parseRetryDelayMs('try again in 450ms')).toBe(450);
    expect(parseRetryDelayMs('no hint here')).toBeNull();
  });

  it('distinguishes daily quota errors from per-minute rate limits', () => {
    expect(isDailyQuotaError('Requests per day (RPD) limit reached')).toBe(true);
    expect(isDailyQuotaError('You exceeded your current quota')).toBe(true);
    expect(isDailyQuotaError('Rate limit exceeded, please retry in 2s')).toBe(false);
  });

  it('classifies errors into retry / fallback / showKeyError', () => {
    expect(classifyLLMError(new LLMError('INVALID_KEY', 'Bad key', 401))).toEqual({
      retry: false,
      fallback: false,
      showKeyError: true,
      isDailyQuota: false,
      retryDelayMs: null,
    });

    expect(classifyLLMError(new LLMError('RATE_LIMIT', 'Please retry in 1.5s', 429, 1500))).toEqual({
      retry: true,
      fallback: true,
      showKeyError: false,
      isDailyQuota: false,
      retryDelayMs: 1500,
    });

    expect(classifyLLMError(new LLMError('RATE_LIMIT', 'Daily quota exhausted', 429, null))).toEqual({
      retry: false,
      fallback: true,
      showKeyError: false,
      isDailyQuota: true,
      retryDelayMs: null,
    });

    expect(classifyLLMError(new LLMError('FORBIDDEN', 'Project unavailable', 403))).toMatchObject({
      retry: false,
      fallback: true,
      showKeyError: false,
    });

    expect(classifyLLMError(new LLMError('NOT_FOUND', 'Model not found', 404))).toMatchObject({
      retry: false,
      fallback: true,
      showKeyError: false,
    });
  });

  it('computes backoff timing and supports fake timers in sleepWithAbort', async () => {
    expect(computeBackoffMs(500, 0)).toBe(500);
    expect(computeBackoffMs(null, 0)).toBe(1000);
    expect(computeBackoffMs(null, 1)).toBe(2000);

    vi.useFakeTimers();
    let resolved = false;
    const p = sleepWithAbort(1200).then(() => {
      resolved = true;
    });
    await vi.advanceTimersByTimeAsync(1199);
    expect(resolved).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(resolved).toBe(true);
    vi.useRealTimers();
  });
});

describe('generateWithFallback with mocked fetch', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const baseSettings: UserSettings = {
    schemaVersion: 2,
    provider: 'gemini',
    providers: {
      gemini: {
        apiKey: 'main-gemini-secret',
        model: 'gemini-2.5-flash-lite',
        baseUrl: 'http://main.local',
      },
    },
    outputLanguage: 'English',
    shareContext: true,
    fallback: {
      enabled: true,
      provider: 'groq',
      providers: {
        groq: {
          apiKey: 'fb-groq-secret',
          baseUrl: 'http://fallback.local/openai/v1',
          model: 'llama-3.1-8b-instant',
        },
      },
    },
  };

  function sseResponse(text: string): Response {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`),
        );
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });
    return new Response(stream, { status: 200 });
  }

  it('falls back on 429, 403, and network error using fallback key & baseUrl', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      // 429 per-minute -> 1 retry -> still 429 -> fallback
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'Please retry in 10ms' } }), {
          status: 429,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'Please retry in 10ms' } }), {
          status: 429,
        }),
      )
      .mockResolvedValueOnce(sseResponse('Fallback answer.'));

    const res = await generateWithFallback({
      settings: baseSettings,
      options: {
        system: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
        maxTokens: 100,
      },
    });

    expect(res.usedFallback).toBe(true);
    expect(res.providerLabel).toBe('groq/llama-3.1-8b-instant');
    expect(res.text).toBe('Fallback answer.');

    expect(fetchSpy).toHaveBeenCalledTimes(3);
    const [fbUrl, fbInit] = fetchSpy.mock.calls[2];
    expect(String(fbUrl)).toBe('http://fallback.local/openai/v1/chat/completions');
    expect((fbInit?.headers as Record<string, string>).Authorization).toBe('Bearer fb-groq-secret');

    // 403 -> immediate fallback
    fetchSpy.mockReset();
    fetchSpy
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'free tier is not available' } }), {
          status: 403,
        }),
      )
      .mockResolvedValueOnce(sseResponse('From fallback on 403.'));

    const res403 = await generateWithFallback({
      settings: baseSettings,
      options: {
        system: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
        maxTokens: 100,
      },
    });
    expect(res403.usedFallback).toBe(true);
    expect(res403.text).toBe('From fallback on 403.');

    // Network error -> immediate fallback
    fetchSpy.mockReset();
    fetchSpy
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(sseResponse('From fallback on network error.'));

    const resNet = await generateWithFallback({
      settings: baseSettings,
      options: {
        system: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
        maxTokens: 100,
      },
    });
    expect(resNet.usedFallback).toBe(true);
    expect(resNet.text).toBe('From fallback on network error.');
  });

  it('does NOT fall back on 401 invalid key', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 401 }),
    );

    await expect(
      generateWithFallback({
        settings: baseSettings,
        options: {
          system: 'sys',
          messages: [{ role: 'user', content: 'hi' }],
          maxTokens: 100,
        },
      }),
    ).rejects.toThrow('API key not valid');

    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
