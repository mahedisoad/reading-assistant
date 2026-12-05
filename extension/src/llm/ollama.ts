import { DEFAULT_TEMPERATURE, MAX_OUTPUT_TOKENS_CEILING } from './config';
import { DEFAULT_TIMEOUT_MS, fetchWithTimeout, mapHttpStatusError } from './http';
import { LLMError, type GenerateOptions, type LLMProvider } from './provider';

export const DEFAULT_OLLAMA_URL = 'http://localhost:11434';
export const DEFAULT_OLLAMA_MODEL = 'qwen2.5:3b';
export const OLLAMA_CORS_HINT =
  'Start Ollama and set OLLAMA_ORIGINS=chrome-extension://* then restart Ollama.';

export interface ConnectionStep {
  step: string;
  ok: boolean;
  status: number;
  detail: string;
}

interface OllamaStreamChunk {
  message?: {
    content?: string;
  };
  done?: boolean;
  done_reason?: string;
  error?: string;
}

interface OllamaTagsResponse {
  models?: Array<{ name?: string }>;
}

export async function testOllamaConnection(
  rawBaseUrl?: string,
  rawModel?: string,
): Promise<ConnectionStep[]> {
  const baseUrl = (rawBaseUrl?.trim() || DEFAULT_OLLAMA_URL).replace(/\/+$/, '');
  const model = rawModel?.trim() || '';
  const steps: ConnectionStep[] = [];

  try {
    const tagsRes = await fetch(`${baseUrl}/api/tags`, { method: 'GET' });
    if (!tagsRes.ok) {
      const text = await tagsRes.text().catch(() => '');
      steps.push({
        step: 'GET /api/tags',
        ok: false,
        status: tagsRes.status,
        detail: text || tagsRes.statusText || 'Failed to list models',
      });
      return steps;
    }

    const tagsData = (await tagsRes.json()) as OllamaTagsResponse;
    const names = (tagsData.models ?? []).map((m) => m.name).filter((n): n is string => Boolean(n));
    steps.push({
      step: 'GET /api/tags',
      ok: true,
      status: tagsRes.status,
      detail: names.length > 0 ? `OK (${names.slice(0, 5).join(', ')})` : 'OK (no models pulled)',
    });
  } catch {
    steps.push({
      step: 'GET /api/tags',
      ok: false,
      status: 0,
      detail: OLLAMA_CORS_HINT,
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

  try {
    const chatRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Say OK' }],
        stream: false,
        options: { num_predict: 16, temperature: 0 },
      }),
    });

    if (!chatRes.ok) {
      const text = await chatRes.text().catch(() => '');
      steps.push({
        step: `POST /api/chat (${model})`,
        ok: false,
        status: chatRes.status,
        detail: text || chatRes.statusText || 'Chat request failed',
      });
      return steps;
    }

    const data = (await chatRes.json()) as OllamaStreamChunk;
    const reply = data.message?.content?.trim() ?? '';
    steps.push({
      step: `POST /api/chat (${model})`,
      ok: Boolean(reply),
      status: chatRes.status,
      detail: reply ? `OK ("${reply}")` : '200 OK but response text was empty',
    });
  } catch {
    steps.push({
      step: `POST /api/chat (${model})`,
      ok: false,
      status: 0,
      detail: OLLAMA_CORS_HINT,
    });
  }

  return steps;
}

export class OllamaProvider implements LLMProvider {
  readonly name = 'ollama';
  readonly modelName: string;
  private readonly baseUrl: string;
  private readonly model: string;

  constructor(baseUrl = DEFAULT_OLLAMA_URL, model = '') {
    this.baseUrl = (baseUrl.trim() || DEFAULT_OLLAMA_URL).replace(/\/+$/, '');
    this.model = model.trim();
    this.modelName = this.model;
  }

  async generate(options: GenerateOptions): Promise<string> {
    if (!this.model) {
      throw new LLMError('MISSING_KEY', 'Choose a model in Settings.', 400);
    }
    const url = `${this.baseUrl}/api/chat`;
    const body = {
      model: this.model,
      messages: [{ role: 'system', content: options.system }, ...options.messages],
      stream: options.stream ?? true,
      options: {
        num_predict: Math.min(options.maxTokens, MAX_OUTPUT_TOKENS_CEILING),
        temperature: options.temperature ?? DEFAULT_TEMPERATURE,
      },
    };

    const { response, cleanup, isTimedOut } = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      options.signal,
      OLLAMA_CORS_HINT,
    );

    if (!response.ok) {
      cleanup();
      const errText = await response.text().catch(() => '');
      throw mapHttpStatusError(
        'Ollama',
        response.status,
        errText || response.statusText,
        response.headers.get('Retry-After'),
      );
    }

    if (!response.body) {
      cleanup();
      throw new LLMError('EMPTY_RESPONSE', 'Empty response stream from Ollama.');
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
          if (!line) {
            continue;
          }
          let parsed: OllamaStreamChunk;
          try {
            parsed = JSON.parse(line) as OllamaStreamChunk;
          } catch {
            throw new LLMError('STREAM_ERROR', 'Malformed JSON in Ollama stream.');
          }
          if (parsed.error) {
            throw new LLMError('STREAM_ERROR', parsed.error);
          }
          if (parsed.done_reason === 'length') {
            truncated = true;
          }
          const token = parsed.message?.content;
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
        throw new LLMError('TIMEOUT', 'Ollama stream timed out.');
      }
      if (options.signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw new LLMError('ABORTED', 'Request cancelled.');
      }
      throw new LLMError('STREAM_ERROR', 'Ollama stream interrupted.');
    } finally {
      cleanup();
    }

    if (!fullText.trim()) {
      throw new LLMError('EMPTY_RESPONSE', 'Ollama returned an empty response.');
    }

    options.onFinish?.({ truncated });
    return fullText;
  }
}
