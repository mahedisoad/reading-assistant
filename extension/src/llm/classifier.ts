import { LLMError } from './provider';

export interface ErrorClassification {
  retry: boolean;
  fallback: boolean;
  showKeyError: boolean;
  isDailyQuota: boolean;
  retryDelayMs: number | null;
}

const DEFAULT_RETRY_DELAY_MS = 1000;
const MAX_RETRY_DELAY_MS = 10_000;

export function parseRetryDelayMs(
  detail: string,
  retryAfterHeader?: string | null,
): number | null {
  if (retryAfterHeader) {
    const trimmed = retryAfterHeader.trim();
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.round(seconds * 1000);
    }
  }

  const msMatch = detail.match(/(\d+(?:\.\d+)?)\s*ms\b/i);
  if (msMatch) {
    return Math.round(Number(msMatch[1]));
  }

  const secMatch =
    detail.match(/retry\s*(?:in|after)?\s*[:=]?\s*"?(\d+(?:\.\d+)?)\s*s(?:ec(?:onds?)?)?"?/i) ??
    detail.match(/(\d+(?:\.\d+)?)\s*seconds?/i);
  if (secMatch) {
    return Math.round(Number(secMatch[1]) * 1000);
  }

  return null;
}

export function isDailyQuotaError(detail: string): boolean {
  const lower = detail.toLowerCase();
  if (
    lower.includes('per day') ||
    lower.includes('daily') ||
    lower.includes('rpd') ||
    lower.includes('requests per day') ||
    lower.includes('daily limit') ||
    lower.includes('per_day')
  ) {
    return true;
  }
  if (lower.includes('exceeded your current quota') && !lower.includes('retry in')) {
    return true;
  }
  return false;
}

export function computeBackoffMs(retryDelayMs: number | null | undefined, attempt = 0): number {
  if (retryDelayMs !== null && retryDelayMs !== undefined && Number.isFinite(retryDelayMs)) {
    return Math.max(0, Math.min(retryDelayMs, MAX_RETRY_DELAY_MS));
  }
  return Math.min(DEFAULT_RETRY_DELAY_MS * 2 ** attempt, MAX_RETRY_DELAY_MS);
}

export function classifyLLMError(error: LLMError): ErrorClassification {
  if (error.code === 'ABORTED') {
    return {
      retry: false,
      fallback: false,
      showKeyError: false,
      isDailyQuota: false,
      retryDelayMs: null,
    };
  }

  if (
    error.code === 'MISSING_KEY' ||
    error.code === 'INVALID_KEY' ||
    error.status === 400 ||
    error.status === 401
  ) {
    return {
      retry: false,
      fallback: false,
      showKeyError: true,
      isDailyQuota: false,
      retryDelayMs: null,
    };
  }

  if (error.code === 'RATE_LIMIT' || error.status === 429) {
    const daily = isDailyQuotaError(error.message);
    return {
      retry: !daily,
      fallback: true,
      showKeyError: false,
      isDailyQuota: daily,
      retryDelayMs: daily ? null : (error.retryDelayMs ?? parseRetryDelayMs(error.message)),
    };
  }

  // 403, 404, 5xx, network/offline, timeout, empty response, malformed/broken stream -> fallback
  return {
    retry: false,
    fallback: true,
    showKeyError: false,
    isDailyQuota: false,
    retryDelayMs: null,
  };
}

export function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new LLMError('ABORTED', 'Request cancelled.'));
      return;
    }
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(new LLMError('ABORTED', 'Request cancelled.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
