import { PROVIDER_META } from '../shared/storage';
import type { ConfigurableProviderId } from '../shared/types';

const GEMINI_EXCLUDED_PATTERN =
  /(?:tts|image|imagen|embedding|lyria|robotics|computer-use|deep-research|transcribe|veo|aqa)/i;

interface GeminiModelsResponse {
  models?: Array<{
    name?: string;
    supportedGenerationMethods?: string[];
  }>;
}

interface OllamaTagsResponse {
  models?: Array<{ name?: string }>;
}

interface OpenAIModelsResponse {
  data?: Array<{ id?: string }>;
}

export async function fetchProviderModels(
  provider: ConfigurableProviderId,
  opts: { apiKey?: string; baseUrl?: string },
): Promise<{ models: string[]; error?: string }> {
  const baseUrl = (opts.baseUrl?.trim() || PROVIDER_META[provider].defaultBaseUrl).replace(
    /\/+$/,
    '',
  );
  const apiKey = opts.apiKey?.trim() ?? '';

  if (!baseUrl) {
    return { models: [], error: 'Enter a base URL first.' };
  }
  if (PROVIDER_META[provider].needsKey && !apiKey) {
    return { models: [] };
  }

  try {
    if (provider === 'gemini') {
      const res = await fetch(`${baseUrl}/v1beta/models`, {
        method: 'GET',
        headers: { 'x-goog-api-key': apiKey },
      });
      if (!res.ok) {
        return { models: [], error: `Could not load models (${res.status}).` };
      }
      const data = (await res.json()) as GeminiModelsResponse;
      const models = (data.models ?? [])
        .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m) => (m.name ?? '').replace(/^models\//, ''))
        .filter((name) => Boolean(name) && !GEMINI_EXCLUDED_PATTERN.test(name));
      return { models };
    }

    if (provider === 'ollama') {
      const res = await fetch(`${baseUrl}/api/tags`, { method: 'GET' });
      if (!res.ok) {
        return { models: [], error: `Could not load Ollama models (${res.status}).` };
      }
      const data = (await res.json()) as OllamaTagsResponse;
      const models = (data.models ?? [])
        .map((m) => m.name ?? '')
        .filter(Boolean);
      return { models };
    }

    const headers: Record<string, string> = {};
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    const res = await fetch(`${baseUrl}/models`, { method: 'GET', headers });
    if (!res.ok) {
      return { models: [], error: `Could not load models (${res.status}).` };
    }
    const data = (await res.json()) as OpenAIModelsResponse;
    const models = (data.data ?? [])
      .map((m) => m.id ?? '')
      .filter(Boolean);
    return { models };
  } catch (err) {
    return {
      models: [],
      error: err instanceof Error ? err.message : 'Failed to fetch models.',
    };
  }
}
