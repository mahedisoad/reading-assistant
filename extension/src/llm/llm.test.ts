import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildAnswerCacheKey } from '../retrieval/store';
import { GeminiProvider, resetGeminiMinimalCacheForTesting } from './gemini';
import { MockProvider } from './mock';
import { fetchProviderModels } from './models';
import { OLLAMA_CORS_HINT, OllamaProvider } from './ollama';
import { OpenAICompatProvider } from './openai-compat';
import {
  ASK_MAX_TOKENS,
  buildAskPrompt,
  buildExplainPrompt,
  buildMeaningPrompt,
  buildSystemPrompt,
  CODE_FORMULA_MAX_TOKENS,
  EXPLAIN_MAX_TOKENS,
  getMaxTokensForMode,
  getWordLimitForMode,
  MEANING_MAX_TOKENS,
  PROMPT_VERSION,
} from './prompts';

describe('prompts', () => {
  it('sets 130/225/200 token limits, 80/140/120 word limits, 60% non-English rule, and cache key sensitivity', async () => {
    expect(MEANING_MAX_TOKENS).toBe(130);
    expect(EXPLAIN_MAX_TOKENS).toBe(225);
    expect(ASK_MAX_TOKENS).toBe(200);
    expect(CODE_FORMULA_MAX_TOKENS).toBe(350);
    expect(getMaxTokensForMode('meaning')).toBe(130);
    expect(getMaxTokensForMode('explain')).toBe(225);
    expect(getMaxTokensForMode('explain', 'code')).toBe(350);
    expect(getMaxTokensForMode('explain', 'formula')).toBe(350);
    expect(getMaxTokensForMode('ask')).toBe(200);
    expect(getWordLimitForMode('meaning')).toBe(80);
    expect(getWordLimitForMode('explain')).toBe(140);
    expect(getWordLimitForMode('ask')).toBe(120);

    const meaningSys = buildSystemPrompt('Bangla', 'meaning');
    expect(meaningSys).toContain('Answer in Bangla.');
    expect(meaningSys).toContain('maximum 80 words');
    expect(meaningSys).toContain('60% of the word limit');
    expect(meaningSys).toContain('always finish your last sentence');

    const explainSys = buildSystemPrompt('English', 'explain');
    expect(explainSys).toContain('maximum 140 words');

    const askSys = buildSystemPrompt('English', 'ask');
    expect(askSys).toContain('maximum 120 words');

    expect(PROMPT_VERSION).toBeTruthy();
    const key1 = await buildAnswerCacheKey({
      selectedText: 'term',
      context: 'ctx',
      mode: 'explain',
      language: 'English',
      provider: 'gemini',
      model: 'gemini-2.5-flash-lite',
      maxTokens: 225,
    });
    const key2 = await buildAnswerCacheKey({
      selectedText: 'term',
      context: 'ctx',
      mode: 'explain',
      language: 'English',
      provider: 'gemini',
      model: 'gemini-2.5-flash-lite',
      maxTokens: 160,
    });
    const key3 = await buildAnswerCacheKey({
      selectedText: 'term',
      context: 'ctx',
      mode: 'explain',
      language: 'Bangla',
      provider: 'gemini',
      model: 'gemini-2.5-flash-lite',
      maxTokens: 225,
    });
    const key4 = await buildAnswerCacheKey({
      selectedText: 'term',
      context: 'ctx',
      mode: 'meaning',
      language: 'English',
      provider: 'gemini',
      model: 'gemini-2.5-flash-lite',
      maxTokens: 130,
    });
    const key5 = await buildAnswerCacheKey({
      selectedText: 'term',
      context: 'ctx',
      mode: 'explain',
      kind: 'code',
      language: 'English',
      provider: 'gemini',
      model: 'gemini-2.5-flash-lite',
    });
    expect(key1).toMatch(/^[0-9a-f]+$/);
    expect(key1).not.toBe(key2);
    expect(key1).not.toBe(key3);
    expect(key1).not.toBe(key4);
    expect(key1).not.toBe(key5);
  });

  it('builds Meaning, Explain, and Ask prompts matching 07_PROMPTS.md', () => {
    const meaning = buildMeaningPrompt('Transformer', 'In ML, a Transformer uses self-attention.');
    expect(meaning).toContain('SELECTED: Transformer');
    expect(meaning).toContain('CONTEXT: In ML, a Transformer uses self-attention.');
    expect(meaning).toContain('Do NOT include any background block');
    expect(meaning).toContain('Synonyms:');

    const longMeaning = buildMeaningPrompt(
      'Neural networks often suffer from catastrophic forgetting here',
      'ctx',
    );
    expect(longMeaning).toContain('NOT an essay');

    const explain = buildExplainPrompt('catastrophic forgetting', 'Neural nets forget.', 'Why?');
    expect(explain).toContain('USER PROMPT THAT PRODUCED THIS TEXT (if any): Why?');
    expect(explain).toContain('In this context:');

    const ask = buildAskPrompt('attention', 'Context here', 'How does it scale?');
    expect(ask).toContain('QUESTION: How does it scale?');

    expect(() => buildAskPrompt('attention', 'Context here', '   ')).toThrow(
      'Ask mode requires a non-empty user question.',
    );
  });
});

describe('MockProvider', () => {
  it('streams formatted Meaning and Explain answers with language and maxTokens=100', async () => {
    const provider = new MockProvider();
    const tokens: string[] = [];

    const meaningOut = await provider.generate({
      system: buildSystemPrompt('Bangla', 'meaning'),
      messages: [{ role: 'user', content: buildMeaningPrompt('forgetting', 'Some context') }],
      maxTokens: MEANING_MAX_TOKENS,
      stream: true,
      onToken: (t) => tokens.push(t),
    });

    expect(provider.lastOptions?.maxTokens).toBe(130);
    expect(tokens.join('')).toBe(meaningOut);
    expect(meaningOut).toContain('forgetting (noun)');
    expect(meaningOut).toContain('Meaning:');
    expect(meaningOut).toContain('Synonyms:');
    expect(meaningOut).toContain('In this context:');
    expect(meaningOut).toContain('Bangla');

    const explainOut = await provider.generate({
      system: buildSystemPrompt('English', 'explain'),
      messages: [{ role: 'user', content: buildExplainPrompt('forgetting', 'Some context') }],
      maxTokens: EXPLAIN_MAX_TOKENS,
      stream: true,
    });
    expect(explainOut).toContain('forgetting');
    expect(explainOut).toContain('In this context:');
  });
});

describe('GeminiProvider & OllamaProvider', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws MISSING_KEY when Gemini API key is empty', async () => {
    const provider = new GeminiProvider('');
    await expect(
      provider.generate({
        system: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
        maxTokens: 100,
      }),
    ).rejects.toMatchObject({ code: 'MISSING_KEY' });
  });

  it('sends maxOutputTokens=100 in Gemini request body and streams SSE', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"candidates":[{"content":{"parts":[{"text":"Hello "}]}}]}\n\n'),
        );
        controller.enqueue(
          encoder.encode('data: {"candidates":[{"content":{"parts":[{"text":"world."}]}}]}\n\n'),
        );
        controller.close();
      },
    });

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(stream, { status: 200 }));

    const provider = new GeminiProvider('  AQ.Abc_123-xyz\n', 'gemini-2.5-flash-lite');
    const tokens: string[] = [];
    const result = await provider.generate({
      system: buildSystemPrompt('French'),
      messages: [{ role: 'user', content: 'Explain this' }],
      maxTokens: 100,
      onToken: (t) => tokens.push(t),
    });

    expect(result).toBe('Hello world.');
    expect(tokens).toEqual(['Hello ', 'world.']);

    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toContain('gemini-2.5-flash-lite:streamGenerateContent');
    expect(String(url)).not.toContain('key=');
    expect(String(url)).not.toContain('AQ.');
    expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('AQ.Abc_123-xyz');

    const parsedBody = JSON.parse(String(init?.body)) as {
      generationConfig: {
        maxOutputTokens: number;
        thinkingConfig?: { thinkingBudget: number };
      };
      system_instruction: { parts: Array<{ text: string }> };
    };
    expect(parsedBody.generationConfig.maxOutputTokens).toBe(100);
    expect(parsedBody.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
    expect(parsedBody.system_instruction.parts[0].text).toContain('Answer in French.');
  });

  it('does not send thinkingConfig for 3.x models and retries once with minimal body on 400', async () => {
    resetGeminiMinimalCacheForTesting();
    const encoder = new TextEncoder();
    const okStream1 = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"candidates":[{"content":{"parts":[{"text":"OK 3.5"}]}}]}\n\n'));
        controller.close();
      },
    });
    const okStream2 = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"candidates":[{"content":{"parts":[{"text":"OK minimal"}]}}]}\n\n'));
        controller.close();
      },
    });

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(okStream1, { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'Invalid temperature' } }), { status: 400 }),
      )
      .mockResolvedValueOnce(new Response(okStream2, { status: 200 }));

    const provider35 = new GeminiProvider('AQ.AnotherKey_99', 'gemini-3.5-flash-lite');
    const res35 = await provider35.generate({
      system: 'sys',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 100,
    });
    expect(res35).toBe('OK 3.5');

    const body35 = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)) as {
      generationConfig: { thinkingConfig?: unknown; temperature?: number };
    };
    expect(body35.generationConfig.thinkingConfig).toBeUndefined();

    // 400 -> retries once with minimal body (no temperature / thinkingConfig)
    const provider25 = new GeminiProvider('AQ.AnotherKey_99', 'gemini-2.5-flash');
    const resMinimal = await provider25.generate({
      system: 'sys',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 100,
    });
    expect(resMinimal).toBe('OK minimal');
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    const retryBody = JSON.parse(String(fetchSpy.mock.calls[2][1]?.body)) as {
      generationConfig: { maxOutputTokens: number; temperature?: number; thinkingConfig?: unknown };
    };
    expect(retryBody.generationConfig).toEqual({ maxOutputTokens: 100 });
  });

  it('filters Gemini models list to text generateContent models only', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          models: [
            { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-2.5-flash-tts', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/imagen-3.0-generate', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
          ],
        }),
        { status: 200 },
      ),
    );

    const res = await fetchProviderModels('gemini', { apiKey: 'AQ.k' });
    expect(res.models).toEqual(['gemini-2.5-flash-lite', 'gemini-3.5-flash-lite']);
  });

  it('sends num_predict=100 in Ollama request, streams NDJSON, and maps network error to CORS hint', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('{"message":{"content":"Hi "},"done":false}\n'));
        controller.enqueue(encoder.encode('{"message":{"content":"there."},"done":true}\n'));
        controller.close();
      },
    });

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(stream, { status: 200 }));

    const provider = new OllamaProvider('http://localhost:11434', 'qwen2.5:3b');
    const tokens: string[] = [];
    const out = await provider.generate({
      system: 'sys',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 100,
      onToken: (t) => tokens.push(t),
    });

    expect(out).toBe('Hi there.');
    expect(tokens).toEqual(['Hi ', 'there.']);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toBe('http://localhost:11434/api/chat');
    const body = JSON.parse(String(init?.body)) as {
      options: { num_predict: number; temperature: number };
    };
    expect(body.options.num_predict).toBe(100);
    expect(body.options.temperature).toBe(0.3);

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(
      provider.generate({
        system: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
        maxTokens: 100,
      }),
    ).rejects.toThrow(OLLAMA_CORS_HINT);
  });

  it('maps Gemini 403 free-tier error to friendly message', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ error: { message: 'The free tier is not available in your region' } }),
        { status: 403 },
      ),
    );
    const provider = new GeminiProvider('AQ.key', 'gemini-2.5-flash-lite');
    await expect(
      provider.generate({
        system: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
        maxTokens: 100,
      }),
    ).rejects.toThrow("Gemini free tier is not available for this key's project");
  });

  it('sends Bearer header and max_tokens=100 for OpenAICompatProvider', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"OK."}}]}\n\n'));
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(stream, { status: 200 }));

    const provider = new OpenAICompatProvider(
      'https://openrouter.ai/api/v1',
      'sk-or-test',
      'llama-3.1',
    );
    const out = await provider.generate({
      system: 'sys',
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 100,
    });
    expect(out).toBe('OK.');
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer sk-or-test');
    const body = JSON.parse(String(init?.body)) as { max_tokens: number; stream: boolean };
    expect(body.max_tokens).toBe(100);
    expect(body.stream).toBe(true);
  });

  it('passes 130/225/200 tokens across Gemini, Ollama, and OpenAI-compatible and detects cut-off', async () => {
    const encoder = new TextEncoder();

    const makeGeminiRes = (finishReason = 'STOP') => {
      const s = new ReadableStream({
        start(c) {
          c.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                candidates: [{ content: { parts: [{ text: 'OK' }] }, finishReason }],
              })}\n\n`,
            ),
          );
          c.close();
        },
      });
      return new Response(s, { status: 200 });
    };

    const makeOllamaRes = (doneReason = 'stop') => {
      const s = new ReadableStream({
        start(c) {
          c.enqueue(
            encoder.encode(
              `${JSON.stringify({ message: { content: 'OK' }, done: true, done_reason: doneReason })}\n`,
            ),
          );
          c.close();
        },
      });
      return new Response(s, { status: 200 });
    };

    const makeOpenAIRes = (finishReason = 'stop') => {
      const s = new ReadableStream({
        start(c) {
          c.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                choices: [{ delta: { content: 'OK' }, finish_reason: finishReason }],
              })}\n\ndata: [DONE]\n\n`,
            ),
          );
          c.close();
        },
      });
      return new Response(s, { status: 200 });
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    // Explain (225) + MAX_TOKENS cut-off on Gemini
    fetchSpy.mockResolvedValueOnce(makeGeminiRes('MAX_TOKENS'));
    let geminiTruncated = false;
    await new GeminiProvider('AQ.k', 'gemini-2.5-flash-lite').generate({
      system: 'sys',
      messages: [{ role: 'user', content: 'explain' }],
      maxTokens: EXPLAIN_MAX_TOKENS,
      onFinish: (m) => {
        geminiTruncated = m.truncated;
      },
    });
    expect(geminiTruncated).toBe(true);
    expect(
      (
        JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)) as {
          generationConfig: { maxOutputTokens: number };
        }
      ).generationConfig.maxOutputTokens,
    ).toBe(225);

    // Meaning (130) + length cut-off on Ollama
    fetchSpy.mockResolvedValueOnce(makeOllamaRes('length'));
    let ollamaTruncated = false;
    await new OllamaProvider('http://localhost:11434', 'qwen2.5:3b').generate({
      system: 'sys',
      messages: [{ role: 'user', content: 'meaning' }],
      maxTokens: MEANING_MAX_TOKENS,
      onFinish: (m) => {
        ollamaTruncated = m.truncated;
      },
    });
    expect(ollamaTruncated).toBe(true);
    expect(
      (JSON.parse(String(fetchSpy.mock.calls[1][1]?.body)) as { options: { num_predict: number } })
        .options.num_predict,
    ).toBe(130);

    // Ask (200) + length cut-off on OpenAI-compatible
    fetchSpy.mockResolvedValueOnce(makeOpenAIRes('length'));
    let openaiTruncated = false;
    await new OpenAICompatProvider('https://openrouter.ai/api/v1', 'k', 'm').generate({
      system: 'sys',
      messages: [{ role: 'user', content: 'ask' }],
      maxTokens: ASK_MAX_TOKENS,
      onFinish: (m) => {
        openaiTruncated = m.truncated;
      },
    });
    expect(openaiTruncated).toBe(true);
    expect(
      (JSON.parse(String(fetchSpy.mock.calls[2][1]?.body)) as { max_tokens: number }).max_tokens,
    ).toBe(200);
  });
});
