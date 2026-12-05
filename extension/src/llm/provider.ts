export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GenerateOptions {
  system: string;
  messages: LLMMessage[];
  maxTokens: number;
  temperature?: number;
  stream?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
  onToken?: (token: string) => void;
  onFinish?: (meta: { truncated: boolean }) => void;
}

export interface LLMProvider {
  name: string;
  modelName?: string;
  generate(options: GenerateOptions): Promise<string>;
}

export type LLMErrorCode =
  | 'MISSING_KEY'
  | 'INVALID_KEY'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'MODEL_OFFLINE'
  | 'RATE_LIMIT'
  | 'SERVER_ERROR'
  | 'TIMEOUT'
  | 'EMPTY_RESPONSE'
  | 'STREAM_ERROR'
  | 'ABORTED'
  | 'UNKNOWN';

export class LLMError extends Error {
  readonly code: LLMErrorCode;
  readonly status?: number;
  readonly retryDelayMs?: number | null;

  constructor(
    code: LLMErrorCode,
    message: string,
    status?: number,
    retryDelayMs?: number | null,
  ) {
    super(message);
    this.name = 'LLMError';
    this.code = code;
    this.status = status;
    this.retryDelayMs = retryDelayMs;
  }
}
