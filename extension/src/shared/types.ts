export type ActionMode = 'meaning' | 'explain' | 'ask';

export type SelectionKind = 'text' | 'code' | 'formula';

export type ThemeMode = 'system' | 'light' | 'dark';

export type ExplainStyle = 'simple' | 'beginner' | 'example' | 'one-sentence' | 'technical';

export type ConfigurableProviderId =
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'ollama'
  | 'openai-compat';

export type ProviderType = '' | ConfigurableProviderId | 'mock';
export type FallbackProviderType = '' | ConfigurableProviderId;

export interface ProviderConfig {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}

export type ProvidersMap = Partial<Record<ConfigurableProviderId, ProviderConfig>>;

export interface FallbackSettings {
  enabled: boolean;
  provider: FallbackProviderType;
  providers: ProvidersMap;
}

export interface UserSettings {
  schemaVersion: number;
  provider: ProviderType;
  providers: ProvidersMap;
  outputLanguage: string;
  shareContext: boolean;
  saveHistory?: boolean;
  storeFullUrl?: boolean;
  autoReadAloud?: boolean;
  voices?: Record<string, string>;
  theme?: ThemeMode;
  enableEmbeddings?: boolean;
  openPdfsInViewer?: boolean;
  requestTimeoutMs?: number;
  fallback: FallbackSettings;
}

export interface ConversationMessageSummary {
  role: 'user' | 'assistant';
  index: number;
  text: string;
  hash: string;
}

export interface SelectionPayload {
  action: ActionMode;
  selectedText: string;
  pageUrl: string;
  pageTitle?: string;
  pageLang?: string;
  isIncognito?: boolean;
  kind?: SelectionKind;
  codeLanguage?: string;
  latex?: string;
  context?: string;
  userPrompt?: string;
  conversationId?: string;
  currentMessageIndex?: number;
  earlierMessages?: ConversationMessageSummary[];
  hasUnloadedMessages?: boolean;
}
