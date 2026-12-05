import {
  getActiveProviderConfig,
  getFallbackProviderConfig,
  PROVIDER_META,
} from '../shared/storage';
import type { ConfigurableProviderId, FallbackSettings, UserSettings } from '../shared/types';
import { GeminiProvider } from './gemini';
import { MockProvider } from './mock';
import { OllamaProvider } from './ollama';
import { OpenAICompatProvider } from './openai-compat';
import { LLMError, type LLMProvider } from './provider';

function buildConfigurableProvider(
  id: ConfigurableProviderId,
  cfg: { apiKey?: string; model?: string; baseUrl?: string },
): LLMProvider {
  const baseUrl = cfg.baseUrl?.trim() || PROVIDER_META[id].defaultBaseUrl;
  const model = cfg.model?.trim() ?? '';
  const apiKey = cfg.apiKey?.trim() ?? '';

  switch (id) {
    case 'gemini':
      return new GeminiProvider(apiKey, model, baseUrl);
    case 'ollama':
      return new OllamaProvider(baseUrl, model);
    case 'groq':
    case 'openrouter':
    case 'openai-compat':
      return new OpenAICompatProvider(baseUrl, apiKey, model, id);
  }
}

export function createProvider(settings: UserSettings): LLMProvider {
  if (!settings.provider) {
    throw new LLMError('MISSING_KEY', 'Choose a provider and add your key in Settings.', 401);
  }
  if (settings.provider === 'mock') {
    return new MockProvider();
  }
  return buildConfigurableProvider(settings.provider, getActiveProviderConfig(settings));
}

export function createFallbackProvider(fallback: FallbackSettings): LLMProvider {
  if (!fallback.provider) {
    throw new LLMError('MISSING_KEY', 'Choose a fallback provider in Settings.', 401);
  }
  return buildConfigurableProvider(fallback.provider, getFallbackProviderConfig(fallback));
}
