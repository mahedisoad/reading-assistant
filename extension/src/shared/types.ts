export type ActionMode = 'meaning' | 'explain' | 'ask';

export type ExplainStyle = 'simple' | 'beginner' | 'example' | 'one-sentence' | 'technical';

export type ProviderType = 'ollama' | 'gemini' | 'openai-compat';

export interface UserSettings {
  provider: ProviderType;
  outputLanguage: string;
  shareContext: boolean;
  geminiApiKey?: string;
  ollamaModel?: string;
  openAICompatBaseUrl?: string;
  openAICompatApiKey?: string;
  openAICompatModel?: string;
}

export interface SelectionPayload {
  action: ActionMode;
  selectedText: string;
  pageUrl: string;
  context?: string;
  userPrompt?: string;
}

