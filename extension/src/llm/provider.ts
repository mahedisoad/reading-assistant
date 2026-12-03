export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GenerateOptions {
  system: string;
  messages: LLMMessage[];
  maxTokens: number;
  stream?: boolean;
  signal?: AbortSignal;
  onToken?: (token: string) => void;
}

export interface LLMProvider {
  name: string;
  generate(options: GenerateOptions): Promise<string>;
}

