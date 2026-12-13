import type {
  ConfigurableProviderId,
  FallbackProviderType,
  FallbackSettings,
  ProviderConfig,
  ProvidersMap,
  ProviderType,
  ThemeMode,
  UserSettings,
} from './types';
import { normalizeThemeMode } from './theme';

export const SETTINGS_SCHEMA_VERSION = 2;

export const PROVIDER_META: Record<
  ConfigurableProviderId,
  { label: string; defaultBaseUrl: string; needsKey: boolean }
> = {
  gemini: {
    label: 'Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    needsKey: true,
  },
  groq: {
    label: 'Groq',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    needsKey: true,
  },
  openrouter: {
    label: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    needsKey: true,
  },
  ollama: {
    label: 'Ollama (local)',
    defaultBaseUrl: 'http://localhost:11434',
    needsKey: false,
  },
  'openai-compat': {
    label: 'Custom OpenAI-compatible',
    defaultBaseUrl: '',
    needsKey: true,
  },
};

export const PROVIDER_IDS: readonly ConfigurableProviderId[] = [
  'gemini',
  'groq',
  'openrouter',
  'ollama',
  'openai-compat',
];

function createEmptyProvidersMap(): ProvidersMap {
  return {
    gemini: { baseUrl: PROVIDER_META.gemini.defaultBaseUrl },
    groq: { baseUrl: PROVIDER_META.groq.defaultBaseUrl },
    openrouter: { baseUrl: PROVIDER_META.openrouter.defaultBaseUrl },
    ollama: { baseUrl: PROVIDER_META.ollama.defaultBaseUrl },
    'openai-compat': { baseUrl: '' },
  };
}

export const DEFAULT_FALLBACK_SETTINGS: FallbackSettings = {
  enabled: false,
  provider: '',
  providers: createEmptyProvidersMap(),
};

export const DEFAULT_SETTINGS: UserSettings = {
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  provider: '',
  providers: createEmptyProvidersMap(),
  outputLanguage: 'English',
  shareContext: true,
  saveHistory: true,
  storeFullUrl: false,
  autoReadAloud: false,
  voices: {},
  theme: 'system',
  enableEmbeddings: false,
  openPdfsInViewer: true,
  requestTimeoutMs: 15_000,
  fallback: DEFAULT_FALLBACK_SETTINGS,
};

function mergeProviderConfig(
  id: ConfigurableProviderId,
  stored?: ProviderConfig,
): ProviderConfig {
  const defaultBaseUrl = PROVIDER_META[id].defaultBaseUrl;
  return {
    apiKey: stored?.apiKey,
    model: stored?.model,
    baseUrl: stored?.baseUrl !== undefined ? stored.baseUrl : defaultBaseUrl,
  };
}

function mergeProvidersMap(stored?: ProvidersMap): ProvidersMap {
  return {
    gemini: mergeProviderConfig('gemini', stored?.gemini),
    groq: mergeProviderConfig('groq', stored?.groq),
    openrouter: mergeProviderConfig('openrouter', stored?.openrouter),
    ollama: mergeProviderConfig('ollama', stored?.ollama),
    'openai-compat': mergeProviderConfig('openai-compat', stored?.['openai-compat']),
  };
}

interface LegacySettingsShape {
  schemaVersion?: number;
  provider?: ProviderType;
  providers?: ProvidersMap;
  outputLanguage?: string;
  shareContext?: boolean;
  saveHistory?: boolean;
  storeFullUrl?: boolean;
  autoReadAloud?: boolean;
  voices?: Record<string, string>;
  theme?: ThemeMode;
  enableEmbeddings?: boolean;
  openPdfsInViewer?: boolean;
  requestTimeoutMs?: number;
  geminiApiKey?: string;
  geminiModel?: string;
  geminiBaseUrl?: string;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  openAICompatBaseUrl?: string;
  openAICompatApiKey?: string;
  openAICompatModel?: string;
  fallback?: {
    enabled?: boolean;
    provider?: FallbackProviderType;
    apiKey?: string;
    model?: string;
    baseUrl?: string;
    providers?: ProvidersMap;
  };
}

export function migrateSettings(raw: unknown): UserSettings {
  if (!raw || typeof raw !== 'object') {
    return structuredClone(DEFAULT_SETTINGS);
  }

  const stored = raw as LegacySettingsShape;
  const baseProviders = mergeProvidersMap(stored.providers);

  // Migrate v1 flat fields if present and v2 fields aren't already set
  if (stored.geminiApiKey && !baseProviders.gemini?.apiKey) {
    baseProviders.gemini = { ...baseProviders.gemini, apiKey: stored.geminiApiKey };
  }
  if (stored.geminiModel && !baseProviders.gemini?.model) {
    baseProviders.gemini = { ...baseProviders.gemini, model: stored.geminiModel };
  }
  if (stored.geminiBaseUrl && !stored.providers?.gemini?.baseUrl) {
    baseProviders.gemini = { ...baseProviders.gemini, baseUrl: stored.geminiBaseUrl };
  }

  if (stored.ollamaBaseUrl && !stored.providers?.ollama?.baseUrl) {
    baseProviders.ollama = { ...baseProviders.ollama, baseUrl: stored.ollamaBaseUrl };
  }
  if (stored.ollamaModel && !baseProviders.ollama?.model) {
    baseProviders.ollama = { ...baseProviders.ollama, model: stored.ollamaModel };
  }

  if (stored.openAICompatBaseUrl && !stored.providers?.['openai-compat']?.baseUrl) {
    baseProviders['openai-compat'] = {
      ...baseProviders['openai-compat'],
      baseUrl: stored.openAICompatBaseUrl,
    };
  }
  if (stored.openAICompatApiKey && !baseProviders['openai-compat']?.apiKey) {
    baseProviders['openai-compat'] = {
      ...baseProviders['openai-compat'],
      apiKey: stored.openAICompatApiKey,
    };
  }
  if (stored.openAICompatModel && !baseProviders['openai-compat']?.model) {
    baseProviders['openai-compat'] = {
      ...baseProviders['openai-compat'],
      model: stored.openAICompatModel,
    };
  }

  // Migrate fallback
  const fbStored = stored.fallback;
  const fbProviders = mergeProvidersMap(fbStored?.providers);
  const fbProvider = fbStored?.provider ?? '';
  if (fbProvider && fbStored && !fbStored.providers) {
    fbProviders[fbProvider] = {
      ...fbProviders[fbProvider],
      apiKey: fbStored.apiKey ?? fbProviders[fbProvider]?.apiKey,
      model: fbStored.model ?? fbProviders[fbProvider]?.model,
      baseUrl: fbStored.baseUrl ?? fbProviders[fbProvider]?.baseUrl,
    };
  }

  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    provider: stored.provider ?? '',
    providers: baseProviders,
    outputLanguage: stored.outputLanguage ?? DEFAULT_SETTINGS.outputLanguage,
    shareContext: stored.shareContext ?? DEFAULT_SETTINGS.shareContext,
    saveHistory: stored.saveHistory ?? DEFAULT_SETTINGS.saveHistory,
    storeFullUrl: stored.storeFullUrl ?? DEFAULT_SETTINGS.storeFullUrl,
    autoReadAloud: stored.autoReadAloud ?? DEFAULT_SETTINGS.autoReadAloud,
    voices: { ...(stored as { voices?: Record<string, string> }).voices },
    theme: normalizeThemeMode(stored.theme),
    enableEmbeddings: stored.enableEmbeddings ?? DEFAULT_SETTINGS.enableEmbeddings,
    openPdfsInViewer: stored.openPdfsInViewer ?? DEFAULT_SETTINGS.openPdfsInViewer,
    requestTimeoutMs: stored.requestTimeoutMs ?? DEFAULT_SETTINGS.requestTimeoutMs,
    fallback: {
      enabled: fbStored?.enabled ?? false,
      provider: fbProvider,
      providers: fbProviders,
    },
  };
}

export function getActiveProviderConfig(settings: UserSettings): ProviderConfig {
  if (!settings.provider || settings.provider === 'mock') {
    return {};
  }
  return settings.providers[settings.provider] ?? {};
}

export function getFallbackProviderConfig(fallback?: FallbackSettings): ProviderConfig {
  if (!fallback?.provider) {
    return {};
  }
  return fallback.providers[fallback.provider] ?? {};
}

export function isMainProviderConfigured(settings: UserSettings): {
  ok: boolean;
  reason?: 'no-provider' | 'no-key' | 'no-model';
} {
  if (!settings.provider) {
    return { ok: false, reason: 'no-provider' };
  }
  if (settings.provider === 'mock') {
    return { ok: true };
  }
  const cfg = getActiveProviderConfig(settings);
  if (PROVIDER_META[settings.provider].needsKey && !cfg.apiKey?.trim()) {
    return { ok: false, reason: 'no-key' };
  }
  if (!cfg.model?.trim()) {
    return { ok: false, reason: 'no-model' };
  }
  return { ok: true };
}

export async function getSettings(): Promise<UserSettings> {
  const result = await chrome.storage.local.get('settings');
  return migrateSettings(result.settings);
}

export async function saveSettings(settings: UserSettings): Promise<void> {
  await chrome.storage.local.set({
    settings: {
      ...settings,
      schemaVersion: SETTINGS_SCHEMA_VERSION,
    },
  });
}
