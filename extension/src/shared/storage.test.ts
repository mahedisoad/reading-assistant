import { describe, expect, it } from 'vitest';
import {
  getActiveProviderConfig,
  isMainProviderConfigured,
  migrateSettings,
  SETTINGS_SCHEMA_VERSION,
} from './storage';

describe('settings migration & per-provider storage', () => {
  it('starts fresh with no provider and no model selected', () => {
    const fresh = migrateSettings(undefined);
    expect(fresh.schemaVersion).toBe(SETTINGS_SCHEMA_VERSION);
    expect(fresh.provider).toBe('');
    expect(fresh.fallback.enabled).toBe(false);
    expect(fresh.fallback.provider).toBe('');
    expect(getActiveProviderConfig(fresh).model).toBeUndefined();
    expect(isMainProviderConfigured(fresh)).toEqual({ ok: false, reason: 'no-provider' });
  });

  it('migrates legacy v1 flat settings into v2 per-provider format without losing keys', () => {
    const legacy = {
      provider: 'gemini',
      geminiApiKey: 'AQ.legacy-key',
      geminiModel: 'gemini-3.5-flash-lite',
      ollamaBaseUrl: 'http://localhost:11434',
      ollamaModel: 'qwen2.5:3b',
      outputLanguage: 'Bangla',
      shareContext: false,
      fallback: {
        enabled: true,
        provider: 'groq',
        apiKey: 'gsk_legacy',
        model: 'llama-3.1-8b-instant',
        baseUrl: 'https://api.groq.com/openai/v1',
      },
    };

    const migrated = migrateSettings(legacy);
    expect(migrated.schemaVersion).toBe(SETTINGS_SCHEMA_VERSION);
    expect(migrated.provider).toBe('gemini');
    expect(migrated.providers.gemini?.apiKey).toBe('AQ.legacy-key');
    expect(migrated.providers.gemini?.model).toBe('gemini-3.5-flash-lite');
    expect(migrated.providers.ollama?.model).toBe('qwen2.5:3b');
    expect(migrated.outputLanguage).toBe('Bangla');
    expect(migrated.shareContext).toBe(false);
    expect(migrated.fallback.enabled).toBe(true);
    expect(migrated.fallback.provider).toBe('groq');
    expect(migrated.fallback.providers.groq?.apiKey).toBe('gsk_legacy');
    expect(migrated.fallback.providers.groq?.model).toBe('llama-3.1-8b-instant');
  });

  it('checks missing key vs missing model cleanly', () => {
    const noKey = migrateSettings({ provider: 'gemini', providers: { gemini: {} } });
    expect(isMainProviderConfigured(noKey)).toEqual({ ok: false, reason: 'no-key' });

    const noModel = migrateSettings({
      provider: 'gemini',
      providers: { gemini: { apiKey: 'AQ.123' } },
    });
    expect(isMainProviderConfigured(noModel)).toEqual({ ok: false, reason: 'no-model' });

    const ollamaNoModel = migrateSettings({ provider: 'ollama' });
    expect(isMainProviderConfigured(ollamaNoModel)).toEqual({ ok: false, reason: 'no-model' });

    const ready = migrateSettings({
      provider: 'ollama',
      providers: { ollama: { model: 'qwen2.5:3b' } },
    });
    expect(isMainProviderConfigured(ready)).toEqual({ ok: true });
  });

  it('defaults missing theme to system and preserves existing theme and other fields', () => {
    const withoutTheme = migrateSettings({
      provider: 'gemini',
      providers: { gemini: { apiKey: 'AQ.keep', model: 'gemini-2.5-flash' } },
      outputLanguage: 'Spanish',
      shareContext: false,
    });
    expect(withoutTheme.theme).toBe('system');
    expect(withoutTheme.provider).toBe('gemini');
    expect(withoutTheme.providers.gemini?.apiKey).toBe('AQ.keep');
    expect(withoutTheme.outputLanguage).toBe('Spanish');
    expect(withoutTheme.shareContext).toBe(false);

    const withDarkTheme = migrateSettings({
      provider: 'gemini',
      providers: { gemini: { apiKey: 'AQ.keep' } },
      theme: 'dark',
    });
    expect(withDarkTheme.theme).toBe('dark');
    expect(withDarkTheme.providers.gemini?.apiKey).toBe('AQ.keep');
  });
});
