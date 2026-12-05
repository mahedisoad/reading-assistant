import { createFallbackProvider, createProvider } from '../llm';
import { getFallbackProviderConfig } from '../shared/storage';
import type { UserSettings } from '../shared/types';
import { classifyLLMError, computeBackoffMs, sleepWithAbort } from './classifier';
import { LLMError, type GenerateOptions, type LLMProvider } from './provider';

export interface OrchestratedResult {
  text: string;
  usedFallback: boolean;
  providerLabel: string;
  truncated: boolean;
  notice?: string;
}

export interface OrchestrateParams {
  settings: UserSettings;
  options: GenerateOptions;
  onResetStream?: () => void;
  mainProviderOverride?: LLMProvider;
  fallbackProviderOverride?: LLMProvider;
}

function formatProviderLabel(provider: LLMProvider): string {
  return provider.modelName ? `${provider.name}/${provider.modelName}` : provider.name;
}

function toLLMError(err: unknown): LLMError {
  if (err instanceof LLMError) {
    return err;
  }
  return new LLMError('UNKNOWN', err instanceof Error ? err.message : 'Unexpected provider error.');
}

export async function generateWithFallback({
  settings,
  options,
  onResetStream,
  mainProviderOverride,
  fallbackProviderOverride,
}: OrchestrateParams): Promise<OrchestratedResult> {
  const mainProvider = mainProviderOverride ?? createProvider(settings);
  const timeoutMs = settings.requestTimeoutMs ?? options.timeoutMs;
  let truncated = false;
  const effectiveOptions: GenerateOptions = {
    ...options,
    timeoutMs,
    onFinish: (meta) => {
      truncated = meta.truncated;
      options.onFinish?.(meta);
    },
  };

  let mainError: LLMError;
  try {
    const text = await mainProvider.generate(effectiveOptions);
    return {
      text,
      usedFallback: false,
      providerLabel: formatProviderLabel(mainProvider),
      truncated,
    };
  } catch (err) {
    mainError = toLLMError(err);
  }

  let classification = classifyLLMError(mainError);
  if (mainError.code === 'ABORTED') {
    throw mainError;
  }

  // Auto-retry once with backoff for per-minute 429 rate limits.
  if (classification.retry) {
    const delayMs = computeBackoffMs(classification.retryDelayMs, 0);
    await sleepWithAbort(delayMs, options.signal);
    truncated = false;
    onResetStream?.();
    try {
      const text = await mainProvider.generate(effectiveOptions);
      return {
        text,
        usedFallback: false,
        providerLabel: formatProviderLabel(mainProvider),
        truncated,
      };
    } catch (retryErr) {
      mainError = toLLMError(retryErr);
      if (mainError.code === 'ABORTED') {
        throw mainError;
      }
      classification = classifyLLMError(mainError);
    }
  }

  // Never fall back for invalid-key / missing-key errors on the main provider.
  if (classification.showKeyError || !classification.fallback) {
    throw mainError;
  }

  const fallbackConfig = settings.fallback;
  if (!fallbackConfig?.enabled || !fallbackConfig.provider) {
    throw mainError;
  }

  const fallbackProvider = fallbackProviderOverride ?? createFallbackProvider(fallbackConfig);
  const fbCfg = getFallbackProviderConfig(fallbackConfig);
  const fallbackLabel = `${fallbackConfig.provider}/${fbCfg.model?.trim() || 'default'}`;

  truncated = false;
  onResetStream?.();

  try {
    const text = await fallbackProvider.generate(effectiveOptions);
    const notice = classification.isDailyQuota
      ? mainError.message
      : mainError.status === 403
        ? mainError.message
        : undefined;
    return {
      text,
      usedFallback: true,
      providerLabel: fallbackLabel,
      truncated,
      notice,
    };
  } catch (fbErr) {
    const fallbackError = toLLMError(fbErr);
    if (fallbackError.code === 'ABORTED') {
      throw fallbackError;
    }
    throw new LLMError(
      fallbackError.code,
      `Main (${formatProviderLabel(mainProvider)}) failed: ${mainError.message}\n` +
        `Fallback (${fallbackLabel}) failed: ${fallbackError.message}`,
      fallbackError.status,
    );
  }
}
