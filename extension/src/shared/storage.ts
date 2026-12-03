import type { UserSettings } from './types';

export const DEFAULT_SETTINGS: UserSettings = {
  provider: 'ollama',
  outputLanguage: 'English',
  shareContext: true,
  ollamaModel: 'qwen2.5:3b',
};

export async function getSettings(): Promise<UserSettings> {
  const result = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(result.settings as Partial<UserSettings> | undefined) };
}

