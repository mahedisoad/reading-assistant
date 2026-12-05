import { DEFAULT_TEMPERATURE, MAX_OUTPUT_TOKENS_CEILING } from './config';
import { DEFAULT_TIMEOUT_MS, fetchWithTimeout, mapHttpStatusError } from './http';
import type { ConnectionStep } from './ollama';
import { LLMError, type GenerateOptions, type LLMProvider } from './provider';

interface OpenAIChunk {
  choices?: Array<{
    delta?: {
      content?: string;
    };
    message?: {
      content?: string;
    };
    finish_reason?: string | null;
  }>;
  error?: {
    message?: string;
  };
}

async function readOpenAIError(response: Response): Promise<string> {
  try {
    const raw = await response.text();
    if (!raw) return response.statusText || 'Request failed';
    const parsed = JSON.parse(raw) as OpenAIChunk;
    return parsed.error?.message || raw.slice(0, 200);
  } catch {
    return response.statusText || 'Request failed';
  }
}

export async function testOpenAICompatConnection(
  rawBaseUrl: string,
  rawApiKey: string,
  rawModel: string,
): Promise<ConnectionStep[]> {
  const baseUrl = rawBaseUrl.trim().replace(/\/+$/, '');
  const apiKey = rawApiKey.trim();
  const model = rawModel.trim();

  if (!baseUrl || !model) {
    return [
      {
        step: 'Configuration',
        ok: false,
        status: 0,
        detail: 'Base URL and model name are required.',
      },
    ];
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const steps: ConnectionStep[] = [];
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Say OK' }],
        max_tokens: 16,
        temperature: 0,
        stream: false,
      }),
    });

    if (!res.ok) {
      const detail = await readOpenAIError(res);
      steps.push({
        step: 'POST /chat/completions',
        ok: false,
        status: res.status,
        detail,
      });
      return steps;
    }

    const data = (await res.json()) as OpenAIChunk;
    const reply = data.choices?.[0]?.message?.content?.trim() ?? '';
    steps.push({
      step: 'POST /chat/completions',
      ok: Boolean(reply),
      status: res.status,
      detail: reply ? `OK ("${reply}")` : '200 OK but response text was empty',
    });
  } catch (err) {
    steps.push({
      step: 'POST /chat/completions',
      ok: false,
      status: 0,
      detail: err instanceof Error ? err.message : 'Network or permission error',
    });
  }

  return steps;
}

export class OpenAICompatProvider implements LLMProvider {
  readonly name: string;
  readonly modelName: string;
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly model: string;

  constructor(baseUrl: string, apiKey: string, model: string, providerName = 'openai-compat') {
    this.baseUrl = baseUrl.trim().replace(/\/+$/, '');
    this.apiKey = apiKey.trim();
    this.model = model.trim();
    this.name = providerName;
    this.modelName = this.model;
  }

  async generate(options: GenerateOptions): Promise<string> {
    if (!this.baseUrl || !this.model) {
      throw new LLMError(
        'MISSING_KEY',
        `${this.name} base URL and model are required.`,
        401,
      );
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    const { response, cleanup, isTimedOut } = await fetchWithTimeout(
      `${this.baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: this.model,
          messages: [{ role: 'system', content: options.system }, ...options.messages],
          max_tokens: Math.min(options.maxTokens, MAX_OUTPUT_TOKENS_CEILING),
          temperature: options.temperature ?? DEFAULT_TEMPERATURE,
          stream: options.stream ?? true,
        }),
      },
      options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      options.signal,
      `Unable to reach ${this.name} endpoint.`,
    );

    if (!response.ok) {
      cleanup();
      const detail = await readOpenAIError(response);
      throw mapHttpStatusError(
        this.name,
        response.status,
        detail,
        response.headers.get('Retry-After'),
      );
    }

    if (!response.body) {
      cleanup();
      throw new LLMError('EMPTY_RESPONSE', `Empty response stream from ${this.name}.`);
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
          const data = line.slice(5).trim();
          if (!data || data === '[DONE]') {
            continue;
          }
          let parsed: OpenAIChunk;
          try {
            parsed = JSON.parse(data) as OpenAIChunk;
          } catch {
            throw new LLMError('STREAM_ERROR', `Malformed JSON in ${this.name} stream.`);
          }
          const choice = parsed.choices?.[0];
          if (choice?.finish_reason === 'length') {
            truncated = true;
          }
          const token = choice?.delta?.content;
          if (token) {
            fullText += token;
            options.onToken?.(token);
          }
        }
      }
    } catch (err) {
      if (err instanceof LLMError) {
        throw err;
      }
      if (isTimedOut()) {
        throw new LLMError('TIMEOUT', `${this.name} stream timed out.`);
      }
      if (options.signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw new LLMError('ABORTED', 'Request cancelled.');
      }
      throw new LLMError('STREAM_ERROR', `${this.name} stream interrupted.`);
    } finally {
      cleanup();
    }

    if (!fullText.trim()) {
      throw new LLMError('EMPTY_RESPONSE', `${this.name} returned an empty response.`);
    }

    options.onFinish?.({ truncated });
    return fullText;
  }
}
