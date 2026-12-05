import { useEffect, useState } from 'react';
import { testGeminiConnection } from '../../llm/gemini';
import { fetchProviderModels } from '../../llm/models';
import { testOllamaConnection, type ConnectionStep } from '../../llm/ollama';
import { testOpenAICompatConnection } from '../../llm/openai-compat';
import { PROVIDER_META } from '../../shared/storage';
import type { ConfigurableProviderId, ProviderConfig } from '../../shared/types';

interface ProviderConfigFieldsProps {
  prefix: 'main' | 'fallback';
  provider: ConfigurableProviderId;
  config: ProviderConfig;
  onChange: (patch: Partial<ProviderConfig>) => void;
  onRequestPermission: (baseUrl: string) => Promise<void>;
}

export function ProviderConfigFields({
  prefix,
  provider,
  config,
  onChange,
  onRequestPermission,
}: ProviderConfigFieldsProps) {
  const meta = PROVIDER_META[provider];
  const [models, setModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testSteps, setTestSteps] = useState<ConnectionStep[] | null>(null);

  const effectiveBaseUrl =
    config.baseUrl !== undefined ? config.baseUrl : meta.defaultBaseUrl;
  const apiKey = config.apiKey ?? '';
  const model = config.model ?? '';

  const loadModels = async () => {
    if (meta.needsKey && !apiKey.trim()) {
      setModels([]);
      setModelsError(null);
      return;
    }
    if (!effectiveBaseUrl.trim()) {
      setModels([]);
      return;
    }
    setLoadingModels(true);
    setModelsError(null);
    try {
      const res = await fetchProviderModels(provider, {
        apiKey,
        baseUrl: effectiveBaseUrl,
      });
      setModels(res.models);
      setModelsError(res.error ?? null);
    } finally {
      setLoadingModels(false);
    }
  };

  useEffect(() => {
    setTestSteps(null);
    const timer = window.setTimeout(() => {
      void loadModels();
    }, 250);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, apiKey, effectiveBaseUrl]);

  const handleTest = async () => {
    setTesting(true);
    setTestSteps(null);
    try {
      const url = effectiveBaseUrl.trim() || meta.defaultBaseUrl;
      if (url && (provider === 'openai-compat' || prefix === 'fallback')) {
        await onRequestPermission(url);
      }
      if (provider === 'gemini') {
        setTestSteps(await testGeminiConnection(apiKey, model, url));
      } else if (provider === 'ollama') {
        setTestSteps(await testOllamaConnection(url, model));
      } else {
        setTestSteps(await testOpenAICompatConnection(url, apiKey, model));
      }
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-3">
      {meta.needsKey ? (
        <label className="block space-y-1">
          <span className="text-xs font-medium text-[var(--ra-text-secondary)]">API Key</span>
          <input
            type="password"
            data-testid={`${prefix}-api-key`}
            value={apiKey}
            onChange={(e) => onChange({ apiKey: e.target.value })}
            placeholder={`Paste your ${meta.label} API key`}
            className="w-full rounded-md border border-[var(--ra-border)] bg-[var(--ra-input-bg)] px-2.5 py-1.5 text-sm text-[var(--ra-text)]"
          />
        </label>
      ) : (
        <p data-testid={`${prefix}-ollama-hint`} className="text-xs text-[var(--ra-text-muted)]">
          No key needed. Set <code className="rounded bg-[var(--ra-code-bg)] px-1 text-[var(--ra-code-text)]">OLLAMA_ORIGINS=chrome-extension://*</code> and restart Ollama.
        </p>
      )}

      <label className="block space-y-1">
        <span className="text-xs font-medium text-[var(--ra-text-secondary)]">Base URL</span>
        <input
          type="url"
          data-testid={`${prefix}-base-url`}
          value={effectiveBaseUrl}
          onChange={(e) => onChange({ baseUrl: e.target.value })}
          placeholder="https://..."
          className="w-full rounded-md border border-[var(--ra-border)] bg-[var(--ra-input-bg)] px-2.5 py-1.5 text-sm text-[var(--ra-text)]"
        />
      </label>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[var(--ra-text-secondary)]">Model</span>
          <button
            type="button"
            data-testid={`${prefix}-refresh-models`}
            disabled={loadingModels}
            onClick={() => void loadModels()}
            className="text-[11px] text-[var(--ra-link)] hover:underline disabled:opacity-50"
          >
            {loadingModels ? 'Loading...' : 'Refresh models'}
          </button>
        </div>

        {models.length > 0 && (
          <select
            aria-label="Select loaded model"
            data-testid={`${prefix}-model-select`}
            value={models.includes(model) ? model : ''}
            onChange={(e) => {
              if (e.target.value) {
                onChange({ model: e.target.value });
              }
            }}
            className="w-full rounded-md border border-[var(--ra-border)] bg-[var(--ra-input-bg)] px-2.5 py-1.5 text-sm text-[var(--ra-text)]"
          >
            <option value="">Choose a model...</option>
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        )}

        <input
          type="text"
          data-testid={`${prefix}-model-input`}
          value={model}
          onChange={(e) => onChange({ model: e.target.value })}
          placeholder="Or type a model name manually"
          className="w-full rounded-md border border-[var(--ra-border)] bg-[var(--ra-input-bg)] px-2.5 py-1.5 text-sm text-[var(--ra-text)]"
        />

        {modelsError && (
          <p className="text-[11px] text-[var(--ra-warning-text)]">{modelsError}</p>
        )}
      </div>

      <div className="space-y-2">
        <button
          type="button"
          data-testid={`${prefix}-test-connection`}
          disabled={testing}
          onClick={() => void handleTest()}
          className="rounded-md border border-[var(--ra-border)] bg-[var(--ra-card-muted)] px-2.5 py-1.5 text-xs font-medium text-[var(--ra-text-secondary)] hover:bg-[var(--ra-border-subtle)] disabled:opacity-50"
        >
          {testing ? 'Testing connection...' : 'Test connection'}
        </button>

        {testSteps && (
          <div
            data-testid={`${prefix}-test-results`}
            className="space-y-1 rounded-md border border-[var(--ra-border-subtle)] bg-[var(--ra-card-muted)] p-2 text-xs"
          >
            {testSteps.map((s) => (
              <div
                key={s.step}
                className={
                  s.ok
                    ? 'text-[var(--ra-success-text)]'
                    : 'text-[var(--ra-error-strong)]'
                }
              >
                <span className="font-medium">{s.step}:</span>{' '}
                <span>
                  {s.status ? `[${s.status}] ` : ''}
                  {s.detail}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
