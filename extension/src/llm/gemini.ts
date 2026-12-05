import { DEFAULT_TEMPERATURE, MAX_OUTPUT_TOKENS_CEILING } from './config';
import { DEFAULT_TIMEOUT_MS, fetchWithTimeout, mapHttpStatusError } from './http';
import { LLMError, type GenerateOptions, type LLMProvider } from './provider';

export const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';

interface GeminiPart {
  text?: string;
}

interface GeminiStreamChunk {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
    finishReason?: string;
  }>;
  error?: {
    message?: string;
    code?: number;
    status?: string;
    details?: unknown;
  };
}

export interface GeminiConnectionStep {
  step: string;
  ok: boolean;
  status: number;
  detail: string;
}

// Remembers per model when optional generationConfig fields (like thinkingConfig) caused a 400.
const minimalBodyModels = new Set<string>();

export function resetGeminiMinimalCacheForTesting(): void {
  minimalBodyModels.clear();
}

export function supportsThinkingBudget(model: string): boolean {
  // Only Gemini 2.5 family uses thinkingBudget: 0; 3.x models reject thinkingBudget: 0 with 400.
  return model.includes('2.5');
}

export function formatGemini403Message(detail: string): string {
  if (detail.toLowerCase().includes('free tier is not available')) {
    return "Gemini free tier is not available for this key's project. Create a key in a new AI Studio project, or switch provider to Ollama/OpenAI-compatible.";
  }
  return `Gemini API error (403): ${detail}`;
}

export async function readGeminiErrorMessage(response: Response): Promise<string> {
  try {
    const raw = await response.text();
    if (!raw) {
      return response.statusText || 'Empty error response';
    }
    const parsed = JSON.parse(raw) as {
      error?: { message?: string; status?: string; details?: unknown };
    };
    if (parsed.error?.message) {
      const details = parsed.error.details
        ? ` | Details: ${JSON.stringify(parsed.error.details)}`
        : '';
      return `${parsed.error.message}${details}`;
    }
    return raw.slice(0, 400);
  } catch {
    return response.statusText || 'Request failed';
  }
}

export async function testGeminiConnection(
  rawApiKey: string,
  rawModel?: string,
  rawBaseUrl?: string,
): Promise<GeminiConnectionStep[]> {
  const apiKey = rawApiKey.trim();
  const model = (rawModel ?? '').trim();
  const baseUrl = (rawBaseUrl?.trim() || DEFAULT_GEMINI_BASE_URL).replace(/\/+$/, '');

  if (!apiKey) {
    return [
      {
        step: 'GET /v1beta/models',
        ok: false,
        status: 0,
        detail: 'API key is empty.',
      },
    ];
  }

  const steps: GeminiConnectionStep[] = [];

  try {
    const modelsRes = await fetch(`${baseUrl}/v1beta/models`, {
      method: 'GET',
      headers: { 'x-goog-api-key': apiKey },
    });

    if (!modelsRes.ok) {
      const errMsg = await readGeminiErrorMessage(modelsRes);
      steps.push({
        step: 'GET /v1beta/models',
        ok: false,
        status: modelsRes.status,
        detail: errMsg,
      });
      return steps;
    }

    steps.push({
      step: 'GET /v1beta/models',
      ok: true,
      status: modelsRes.status,
      detail: 'OK',
    });
  } catch (err) {
    steps.push({
      step: 'GET /v1beta/models',
      ok: false,
      status: 0,
      detail: err instanceof Error ? err.message : 'Network error',
    });
    return steps;
  }

  if (!model) {
    steps.push({
      step: 'Model selection',
      ok: false,
      status: 0,
      detail: 'Choose a model in Settings.',
    });
    return steps;
  }

  const runTestGenerate = async (minimal: boolean) => {
    const generationConfig: Record<string, unknown> = minimal
      ? { maxOutputTokens: 16 }
      : {
          maxOutputTokens: 16,
          temperature: 0,
          ...(supportsThinkingBudget(model) ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
        };

    return fetch(`${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'Say OK' }] }],
        generationConfig,
      }),
    });
  };

  try {
    let usedMinimal = minimalBodyModels.has(model);
    let genRes = await runTestGenerate(usedMinimal);

    if (genRes.status === 400 && !usedMinimal) {
      const firstErr = await readGeminiErrorMessage(genRes);
      if (!firstErr.toLowerCase().includes('api key')) {
        usedMinimal = true;
        genRes = await runTestGenerate(true);
        if (genRes.ok) {
          minimalBodyModels.add(model);
        }
      } else {
        steps.push({
          step: `POST ${model}:generateContent`,
          ok: false,
          status: 400,
          detail: firstErr,
        });
        return steps;
      }
    }

    if (!genRes.ok) {
      const errMsg = await readGeminiErrorMessage(genRes);
      steps.push({
        step: `POST ${model}:generateContent`,
        ok: false,
        status: genRes.status,
        detail: genRes.status === 403 ? formatGemini403Message(errMsg) : errMsg,
      });
      return steps;
    }

    const data = (await genRes.json()) as GeminiStreamChunk;
    const text =
      data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('')
        .trim() ?? '';

    steps.push({
      step: `POST ${model}:generateContent`,
      ok: Boolean(text),
      status: genRes.status,
      detail: text ? `OK ("${text}")` : '200 OK but response text was empty',
    });
  } catch (err) {
    steps.push({
      step: `POST ${model}:generateContent`,
      ok: false,
      status: 0,
      detail: err instanceof Error ? err.message : 'Network error',
    });
  }

  return steps;
}

export class GeminiProvider implements LLMProvider {
  readonly name = 'gemini';
  readonly modelName: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;

  constructor(apiKey: string, model = '', baseUrl = DEFAULT_GEMINI_BASE_URL) {
    this.apiKey = apiKey.trim();
    this.model = model.trim();
    this.modelName = this.model;
    this.baseUrl = (baseUrl.trim() || DEFAULT_GEMINI_BASE_URL).replace(/\/+$/, '');
  }

  private buildRequestBody(options: GenerateOptions, minimal: boolean): Record<string, unknown> {
    const generationConfig: Record<string, unknown> = {
      maxOutputTokens: Math.min(options.maxTokens, MAX_OUTPUT_TOKENS_CEILING),
    };
    if (!minimal) {
      generationConfig.temperature = options.temperature ?? DEFAULT_TEMPERATURE;
      if (supportsThinkingBudget(this.model)) {
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      }
    }

    return {
      system_instruction: {
        parts: [{ text: options.system }],
      },
      contents: options.messages.map((msg) => ({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }],
      })),
      generationConfig,
    };
  }

  async generate(options: GenerateOptions): Promise<string> {
    if (!this.apiKey) {
      throw new LLMError('MISSING_KEY', 'Gemini API key is missing. Add it in Settings.', 401);
    }
    if (!this.model) {
      throw new LLMError('MISSING_KEY', 'Choose a model in Settings.', 400);
    }

    const url = `${this.baseUrl}/v1beta/models/${encodeURIComponent(
      this.model,
    )}:streamGenerateContent?alt=sse`;

    const doFetch = (minimal: boolean) =>
      fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.apiKey,
          },
          body: JSON.stringify(this.buildRequestBody(options, minimal)),
        },
        options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        options.signal,
        'Unable to reach Gemini API. Check your connection.',
      );

    let usedMinimal = minimalBodyModels.has(this.model);
    let { response, cleanup, isTimedOut } = await doFetch(usedMinimal);

    if (response.status === 400 && !usedMinimal) {
      const firstDetail = await readGeminiErrorMessage(response);
      cleanup();
      if (firstDetail.toLowerCase().includes('api key')) {
        throw mapHttpStatusError('Gemini', 400, firstDetail);
      }
      usedMinimal = true;
      ({ response, cleanup, isTimedOut } = await doFetch(true));
      if (response.ok) {
        minimalBodyModels.add(this.model);
      }
    }

    if (!response.ok) {
      cleanup();
      const apiDetail = await readGeminiErrorMessage(response);
      if (response.status === 403) {
        throw new LLMError('FORBIDDEN', formatGemini403Message(apiDetail), 403);
      }
      throw mapHttpStatusError(
        'Gemini',
        response.status,
        apiDetail,
        response.headers.get('Retry-After'),
      );
    }

    if (!response.body) {
      cleanup();
      throw new LLMError('EMPTY_RESPONSE', 'Empty response stream from Gemini.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';
    let truncated = false;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) {
            continue;
          }
          const jsonStr = line.slice(5).trim();
          if (!jsonStr || jsonStr === '[DONE]') {
            continue;
          }
          let parsed: GeminiStreamChunk;
          try {
            parsed = JSON.parse(jsonStr) as GeminiStreamChunk;
          } catch {
            throw new LLMError('STREAM_ERROR', 'Malformed JSON in Gemini stream.');
          }
          if (parsed.error) {
            throw new LLMError('STREAM_ERROR', parsed.error.message ?? 'Gemini stream error.');
          }
          const candidate = parsed.candidates?.[0];
          if (candidate?.finishReason === 'MAX_TOKENS') {
            truncated = true;
          }
          const parts = candidate?.content?.parts ?? [];
          for (const part of parts) {
            if (part.text) {
              fullText += part.text;
              options.onToken?.(part.text);
            }
          }
        }
      }
    } catch (err) {
      if (err instanceof LLMError) {
        throw err;
      }
      if (isTimedOut()) {
        throw new LLMError('TIMEOUT', 'Gemini stream timed out.');
      }
      if (options.signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw new LLMError('ABORTED', 'Request cancelled.');
      }
      throw new LLMError('STREAM_ERROR', 'Gemini stream interrupted.');
    } finally {
      cleanup();
    }

    if (!fullText.trim()) {
      throw new LLMError(
        'EMPTY_RESPONSE',
        'Gemini returned an empty response. Check your model or run "Test connection" in Settings.',
      );
    }

    options.onFinish?.({ truncated });
    return fullText;
  }
}
