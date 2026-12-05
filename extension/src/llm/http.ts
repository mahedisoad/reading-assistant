import { isDailyQuotaError, parseRetryDelayMs } from './classifier';
import { LLMError } from './provider';

export const DEFAULT_TIMEOUT_MS = 15_000;

export interface TimeoutFetchResult {
  response: Response;
  cleanup: () => void;
  isTimedOut: () => boolean;
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  externalSignal?: AbortSignal,
  offlineMessage = 'Unable to reach provider.',
): Promise<TimeoutFetchResult> {
  if (externalSignal?.aborted) {
    throw new LLMError('ABORTED', 'Request cancelled.');
  }

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort();
  };
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const cleanup = () => {
    globalThis.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  };

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
    return { response, cleanup, isTimedOut: () => timedOut };
  } catch (err) {
    cleanup();
    if (timedOut) {
      throw new LLMError('TIMEOUT', `Request timed out after ${timeoutMs}ms.`);
    }
    if (externalSignal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      throw new LLMError('ABORTED', 'Request cancelled.');
    }
    throw new LLMError('MODEL_OFFLINE', offlineMessage);
  }
}

export function mapHttpStatusError(
  providerLabel: string,
  status: number,
  detail: string,
  retryAfterHeader?: string | null,
): LLMError {
  if (status === 400 || status === 401) {
    return new LLMError(
      'INVALID_KEY',
      `${providerLabel} API key error (${status}): ${detail}`,
      status,
    );
  }
  if (status === 403) {
    return new LLMError('FORBIDDEN', `${providerLabel} forbidden (403): ${detail}`, status);
  }
  if (status === 404) {
    return new LLMError(
      'NOT_FOUND',
      `${providerLabel} model not found (404): ${detail}`,
      status,
    );
  }
  if (status === 429) {
    if (isDailyQuotaError(detail)) {
      return new LLMError(
        'RATE_LIMIT',
        `${providerLabel} daily quota exhausted (429): ${detail}. Consider switching provider.`,
        status,
        null,
      );
    }
    const delayMs = parseRetryDelayMs(detail, retryAfterHeader);
    return new LLMError(
      'RATE_LIMIT',
      `${providerLabel} rate limit reached (429): ${detail}`,
      status,
      delayMs,
    );
  }
  if (status >= 500 && status <= 599) {
    return new LLMError(
      'SERVER_ERROR',
      `${providerLabel} server error (${status}): ${detail}`,
      status,
    );
  }
  return new LLMError('UNKNOWN', `${providerLabel} error (${status}): ${detail}`, status);
}
