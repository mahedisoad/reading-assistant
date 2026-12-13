import { useCallback, useEffect, useRef, useState } from 'react';
import { clearAllUserData } from '../../shared/db';
import {
  DEFAULT_FALLBACK_SETTINGS,
  getActiveProviderConfig,
  getFallbackProviderConfig,
  PROVIDER_IDS,
  PROVIDER_META,
} from '../../shared/storage';
import { normalizeLangCode } from '../speech/readAloud';
import type {
  ConfigurableProviderId,
  FallbackProviderType,
  ProviderConfig,
  ProviderType,
  ThemeMode,
  UserSettings,
} from '../../shared/types';
import { clearCache } from '../../retrieval/store';
import { ProviderConfigFields } from './ProviderConfigFields';

export const COMMON_LANGUAGES = [
  'English',
  'Bangla',
  'Spanish',
  'French',
  'German',
  'Arabic',
  'Hindi',
  'Japanese',
  'Chinese',
  'Urdu',
  'Portuguese',
] as const;

interface SettingsViewProps {
  settings: UserSettings;
  onSave: (updated: UserSettings) => Promise<void>;
  onClose: () => void;
}

async function requestOriginPermission(baseUrl: string): Promise<void> {
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
    if (typeof chrome !== 'undefined' && chrome.permissions?.request) {
      await chrome.permissions.request({ origins: [`${parsed.origin}/*`] });
    }
  } catch {
    // Ignore invalid URL or denied permission; fetch will surface the exact error.
  }
}

function hasSameProviderAndKey(settings: UserSettings): boolean {
  const fb = settings.fallback;
  if (!fb?.enabled || !fb.provider || !settings.provider || settings.provider === 'mock') {
    return false;
  }
  const mainCfg = getActiveProviderConfig(settings);
  const fbCfg = getFallbackProviderConfig(fb);
  if (fb.provider === 'ollama' && settings.provider === 'ollama') {
    return (fbCfg.baseUrl ?? '').trim() === (mainCfg.baseUrl ?? '').trim();
  }
  const fbKey = (fbCfg.apiKey ?? '').trim();
  const mainKey = (mainCfg.apiKey ?? '').trim();
  if (!fbKey || !mainKey) return false;
  return fb.provider === settings.provider && fbKey === mainKey;
}

function sanitizeSettings(draft: UserSettings): UserSettings {
  const cleanMap = (map: UserSettings['providers']): UserSettings['providers'] => {
    const out: UserSettings['providers'] = {};
    for (const id of PROVIDER_IDS) {
      const cfg = map[id];
      if (cfg) {
        out[id] = {
          apiKey: cfg.apiKey?.trim(),
          model: cfg.model?.trim(),
          baseUrl: cfg.baseUrl !== undefined ? cfg.baseUrl.trim() : PROVIDER_META[id].defaultBaseUrl,
        };
      }
    }
    return out;
  };

  return {
    ...draft,
    providers: cleanMap(draft.providers),
    fallback: {
      ...(draft.fallback ?? DEFAULT_FALLBACK_SETTINGS),
      providers: cleanMap(draft.fallback?.providers ?? DEFAULT_FALLBACK_SETTINGS.providers),
    },
  };
}

export function SettingsView({ settings, onSave, onClose }: SettingsViewProps) {
  const [draft, setDraft] = useState<UserSettings>(settings);
  const [saved, setSaved] = useState(false);
  const [cacheCleared, setCacheCleared] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [allDataDeleted, setAllDataDeleted] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() =>
    typeof window !== 'undefined' && 'speechSynthesis' in window
      ? window.speechSynthesis.getVoices()
      : [],
  );
  const [selectedVoiceUri, setSelectedVoiceUri] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const refresh = () => setVoices(synth.getVoices());
    refresh();
    synth.addEventListener?.('voiceschanged', refresh);
    return () => synth.removeEventListener?.('voiceschanged', refresh);
  }, []);

  const dirtyRef = useRef(false);
  const latestDraftRef = useRef<UserSettings>(settings);
  const debounceRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    setDraft((prev) => {
      if (prev.theme === settings.theme) return prev;
      const next = { ...prev, theme: settings.theme };
      latestDraftRef.current = next;
      return next;
    });
  }, [settings.theme]);

  const commitSave = useCallback(
    async (next: UserSettings) => {
      const cleaned = sanitizeSettings(next);
      dirtyRef.current = false;
      await onSave(cleaned);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 1500);
    },
    [onSave],
  );

  const updateDraft = useCallback(
    (updater: (prev: UserSettings) => UserSettings) => {
      setDraft((prev) => {
        const next = updater(prev);
        latestDraftRef.current = next;
        dirtyRef.current = true;
        if (debounceRef.current !== undefined) {
          window.clearTimeout(debounceRef.current);
        }
        debounceRef.current = window.setTimeout(() => {
          void commitSave(latestDraftRef.current);
        }, 350);
        return next;
      });
    },
    [commitSave],
  );

  useEffect(() => {
    return () => {
      if (debounceRef.current !== undefined) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, []);

  const handleBack = async () => {
    if (debounceRef.current !== undefined) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = undefined;
    }
    if (dirtyRef.current) {
      await commitSave(latestDraftRef.current);
    }
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (debounceRef.current !== undefined) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = undefined;
    }
    const mainCfg = getActiveProviderConfig(latestDraftRef.current);
    if (latestDraftRef.current.provider === 'openai-compat' && mainCfg.baseUrl) {
      await requestOriginPermission(mainCfg.baseUrl);
    }
    const fbCfg = getFallbackProviderConfig(latestDraftRef.current.fallback);
    if (latestDraftRef.current.fallback?.enabled && fbCfg.baseUrl) {
      await requestOriginPermission(fbCfg.baseUrl);
    }
    await commitSave(latestDraftRef.current);
  };

  const updateMainProviderConfig = (id: ConfigurableProviderId, patch: Partial<ProviderConfig>) => {
    updateDraft((prev) => ({
      ...prev,
      providers: {
        ...prev.providers,
        [id]: {
          baseUrl: PROVIDER_META[id].defaultBaseUrl,
          ...prev.providers[id],
          ...patch,
        },
      },
    }));
  };

  const updateFallbackProviderConfig = (
    id: ConfigurableProviderId,
    patch: Partial<ProviderConfig>,
  ) => {
    updateDraft((prev) => ({
      ...prev,
      fallback: {
        ...prev.fallback,
        providers: {
          ...prev.fallback.providers,
          [id]: {
            baseUrl: PROVIDER_META[id].defaultBaseUrl,
            ...prev.fallback.providers[id],
            ...patch,
          },
        },
      },
    }));
  };

  const fallback = draft.fallback ?? DEFAULT_FALLBACK_SETTINGS;
  const showSameWarning = hasSameProviderAndKey(draft);

  const handleClearCache = async () => {
    await clearCache();
    setCacheCleared(true);
    window.setTimeout(() => setCacheCleared(false), 1500);
  };

  const handleDeleteAllData = async () => {
    await clearAllUserData();
    setConfirmDeleteAll(false);
    setAllDataDeleted(true);
    window.setTimeout(() => setAllDataDeleted(false), 1500);
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      data-testid="settings-view"
      className="flex-1 space-y-4 overflow-y-auto p-4 text-sm"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">Settings</h2>
          {saved && (
            <span
              data-testid="settings-saved"
              className="text-xs text-[var(--ra-success-text)]"
            >
              Saved
            </span>
          )}
        </div>
        <button
          type="button"
          data-testid="settings-back"
          onClick={() => void handleBack()}
          className="rounded px-2 py-1 text-xs text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]"
        >
          Back
        </button>
      </div>

      <div
        data-testid="first-run-hint"
        className="rounded-md border border-[var(--ra-primary-soft-border)] bg-[var(--ra-primary-soft)] p-2.5 text-xs text-[var(--ra-text-secondary)]"
      >
        <p>
          Get a free key:{' '}
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noreferrer"
            className="text-[var(--ra-link)] underline"
          >
            aistudio.google.com/apikey
          </a>
          ,{' '}
          <a
            href="https://console.groq.com/keys"
            target="_blank"
            rel="noreferrer"
            className="text-[var(--ra-link)] underline"
          >
            console.groq.com/keys
          </a>
          ,{' '}
          <a
            href="https://openrouter.ai/keys"
            target="_blank"
            rel="noreferrer"
            className="text-[var(--ra-link)] underline"
          >
            openrouter.ai/keys
          </a>
        </p>
        <p className="mt-1 font-medium text-[var(--ra-text)]">Your keys are stored only in this browser.</p>
      </div>

      <div className="space-y-3 rounded-lg border border-[var(--ra-border-subtle)] bg-[var(--ra-surface)] p-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--ra-text-muted)]">
          Main provider
        </h3>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-[var(--ra-text-secondary)]">
            Main Provider
          </span>
          <select
            data-testid="settings-provider"
            value={draft.provider === 'mock' ? '' : draft.provider}
            onChange={(e) =>
              updateDraft((prev) => ({
                ...prev,
                provider: e.target.value as ProviderType,
              }))
            }
            className="w-full rounded-md border border-[var(--ra-border)] bg-[var(--ra-input-bg)] px-2.5 py-1.5 text-sm text-[var(--ra-text)]"
          >
            <option value="">Select a provider</option>
            {PROVIDER_IDS.map((id) => (
              <option key={id} value={id}>
                {PROVIDER_META[id].label}
              </option>
            ))}
          </select>
        </label>

        {draft.provider && draft.provider !== 'mock' && (
          <ProviderConfigFields
            prefix="main"
            provider={draft.provider}
            config={draft.providers[draft.provider] ?? {}}
            onChange={(patch) =>
              updateMainProviderConfig(draft.provider as ConfigurableProviderId, patch)
            }
            onRequestPermission={requestOriginPermission}
          />
        )}
      </div>

      <div
        data-testid="fallback-section"
        className="space-y-3 rounded-lg border border-[var(--ra-border-subtle)] bg-[var(--ra-surface)] p-3"
      >
        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--ra-text-muted)]">
          Fallback provider (optional)
        </h3>

        <label className="flex items-center gap-2 text-xs font-medium text-[var(--ra-text-secondary)]">
          <input
            type="checkbox"
            data-testid="fallback-enabled"
            checked={fallback.enabled}
            onChange={(e) =>
              updateDraft((prev) => ({
                ...prev,
                fallback: { ...prev.fallback, enabled: e.target.checked },
              }))
            }
            className="h-4 w-4 rounded border-[var(--ra-border)]"
          />
          <span>Use a fallback provider if the main one fails</span>
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-[var(--ra-text-secondary)]">
            Fallback Provider
          </span>
          <select
            data-testid="fallback-provider"
            value={fallback.provider}
            onChange={(e) =>
              updateDraft((prev) => ({
                ...prev,
                fallback: {
                  ...prev.fallback,
                  provider: e.target.value as FallbackProviderType,
                },
              }))
            }
            className="w-full rounded-md border border-[var(--ra-border)] bg-[var(--ra-input-bg)] px-2.5 py-1.5 text-sm text-[var(--ra-text)]"
          >
            <option value="">Select a provider</option>
            {PROVIDER_IDS.map((id) => (
              <option key={id} value={id}>
                {PROVIDER_META[id].label}
              </option>
            ))}
          </select>
        </label>

        {fallback.provider && (
          <ProviderConfigFields
            prefix="fallback"
            provider={fallback.provider}
            config={fallback.providers[fallback.provider] ?? {}}
            onChange={(patch) =>
              updateFallbackProviderConfig(fallback.provider as ConfigurableProviderId, patch)
            }
            onRequestPermission={requestOriginPermission}
          />
        )}

        {showSameWarning && (
          <p
            role="alert"
            data-testid="fallback-same-warning"
            className="rounded border border-[var(--ra-warning-border)] bg-[var(--ra-warning-bg)] p-2 text-xs text-[var(--ra-warning-text)]"
          >
            Warning: Fallback provider and key are the same as the main provider.
          </p>
        )}
      </div>

      <label className="block space-y-1">
        <span className="text-xs font-medium text-[var(--ra-text-secondary)]">
          Theme
        </span>
        <select
          data-testid="settings-theme"
          value={draft.theme ?? 'system'}
          onChange={(e) => {
            const nextTheme = e.target.value as ThemeMode;
            updateDraft((prev) => ({ ...prev, theme: nextTheme }));
          }}
          className="w-full rounded-md border border-[var(--ra-border)] bg-[var(--ra-input-bg)] px-2.5 py-1.5 text-sm text-[var(--ra-text)]"
        >
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-medium text-[var(--ra-text-secondary)]">
          Default Output Language
        </span>
        <input
          type="text"
          list="ra-languages"
          data-testid="settings-language"
          value={draft.outputLanguage}
          onChange={(e) =>
            updateDraft((prev) => ({ ...prev, outputLanguage: e.target.value }))
          }
          className="w-full rounded-md border border-[var(--ra-border)] bg-[var(--ra-input-bg)] px-2.5 py-1.5 text-sm text-[var(--ra-text)]"
        />
        <datalist id="ra-languages">
          {COMMON_LANGUAGES.map((lang) => (
            <option key={lang} value={lang} />
          ))}
        </datalist>
      </label>

      <label className="flex items-center justify-between gap-2 rounded-md border border-[var(--ra-border-subtle)] bg-[var(--ra-surface)] p-2.5">
        <span className="text-xs font-medium text-[var(--ra-text-secondary)]">
          Share page context with AI
        </span>
        <input
          type="checkbox"
          data-testid="settings-share-context"
          checked={draft.shareContext}
          onChange={(e) =>
            updateDraft((prev) => ({ ...prev, shareContext: e.target.checked }))
          }
          className="h-4 w-4 rounded border-[var(--ra-border)]"
        />
      </label>

      <label className="flex items-center justify-between gap-2 rounded-md border border-[var(--ra-border-subtle)] bg-[var(--ra-surface)] p-2.5">
        <span className="text-xs font-medium text-[var(--ra-text-secondary)]">
          Open PDFs in Reading Assistant viewer
        </span>
        <input
          type="checkbox"
          data-testid="settings-open-pdfs"
          checked={draft.openPdfsInViewer ?? true}
          onChange={(e) =>
            updateDraft((prev) => ({ ...prev, openPdfsInViewer: e.target.checked }))
          }
          className="h-4 w-4 rounded border-[var(--ra-border)]"
        />
      </label>

      <label className="flex items-center justify-between gap-2 rounded-md border border-[var(--ra-border-subtle)] bg-[var(--ra-surface)] p-2.5">
        <span className="text-xs font-medium text-[var(--ra-text-secondary)]">
          Search older messages with AI embeddings (downloads a small model)
        </span>
        <input
          type="checkbox"
          data-testid="settings-enable-embeddings"
          checked={draft.enableEmbeddings ?? false}
          onChange={(e) =>
            updateDraft((prev) => ({ ...prev, enableEmbeddings: e.target.checked }))
          }
          className="h-4 w-4 rounded border-[var(--ra-border)]"
        />
      </label>

      <div className="space-y-2 rounded-lg border border-[var(--ra-border-subtle)] bg-[var(--ra-surface)] p-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--ra-text-muted)]">
          History &amp; Privacy
        </h3>
        <label className="flex items-center justify-between gap-2 text-xs font-medium text-[var(--ra-text-secondary)]">
          <span>Save history</span>
          <input
            type="checkbox"
            data-testid="settings-save-history"
            checked={draft.saveHistory ?? true}
            onChange={(e) =>
              updateDraft((prev) => ({ ...prev, saveHistory: e.target.checked }))
            }
            className="h-4 w-4 rounded border-[var(--ra-border)]"
          />
        </label>
        <label className="flex items-center justify-between gap-2 text-xs font-medium text-[var(--ra-text-secondary)]">
          <span>Store full page URL</span>
          <input
            type="checkbox"
            data-testid="settings-store-full-url"
            checked={draft.storeFullUrl ?? false}
            onChange={(e) =>
              updateDraft((prev) => ({ ...prev, storeFullUrl: e.target.checked }))
            }
            className="h-4 w-4 rounded border-[var(--ra-border)]"
          />
        </label>
        <p data-testid="privacy-data-note" className="text-[11px] text-[var(--ra-text-muted)]">
          History and saved terms are stored only in this browser.
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {!confirmDeleteAll ? (
            <button
              type="button"
              data-testid="delete-all-data-btn"
              onClick={() => setConfirmDeleteAll(true)}
              className="rounded border border-[var(--ra-error-border)] bg-[var(--ra-error-bg)] px-2.5 py-1 text-xs font-medium text-[var(--ra-error-text)] hover:opacity-90"
            >
              Delete all history and saved terms
            </button>
          ) : (
            <>
              <button
                type="button"
                data-testid="confirm-delete-all-data"
                onClick={() => void handleDeleteAllData()}
                className="rounded bg-[var(--ra-error-strong)] px-2.5 py-1 text-xs font-medium text-[var(--ra-primary-text)] hover:opacity-90"
              >
                Confirm delete all
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteAll(false)}
                className="rounded border border-[var(--ra-border)] px-2 py-1 text-xs text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]"
              >
                Cancel
              </button>
            </>
          )}
        {allDataDeleted && (
          <span
            data-testid="all-data-deleted"
            className="text-xs text-[var(--ra-success-text)]"
          >
            Deleted
          </span>
        )}
      </div>
    </div>

      <div
        data-testid="voice-settings-section"
        className="space-y-2 rounded-lg border border-[var(--ra-border-subtle)] bg-[var(--ra-surface)] p-3"
      >
        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--ra-text-muted)]">
          Voice (Read Aloud)
        </h3>
        <label className="flex items-center justify-between gap-2 text-xs font-medium text-[var(--ra-text-secondary)]">
          <span>Read aloud automatically when I select text</span>
          <input
            type="checkbox"
            data-testid="settings-auto-read-aloud"
            checked={draft.autoReadAloud ?? false}
            onChange={(e) =>
              updateDraft((prev) => ({ ...prev, autoReadAloud: e.target.checked }))
            }
            className="h-4 w-4 rounded border-[var(--ra-border)]"
          />
        </label>

        {voices.length > 0 ? (
          <div className="space-y-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--ra-text-secondary)]">
                Preferred voice (saved per language)
              </span>
              <select
                data-testid="settings-voice-select"
                value={selectedVoiceUri}
                onChange={(e) => {
                  const uri = e.target.value;
                  setSelectedVoiceUri(uri);
                  const chosen = voices.find((v) => v.voiceURI === uri);
                  if (chosen) {
                    const langKey = normalizeLangCode(chosen.lang);
                    updateDraft((prev) => ({
                      ...prev,
                      voices: { ...(prev.voices ?? {}), [langKey]: uri },
                    }));
                  }
                }}
                className="w-full rounded-md border border-[var(--ra-border)] bg-[var(--ra-input-bg)] px-2.5 py-1.5 text-xs text-[var(--ra-text)]"
              >
                <option value="">Automatic (best match)</option>
                {Array.from(
                  voices.reduce<Map<string, SpeechSynthesisVoice[]>>((acc, v) => {
                    const group = v.lang || 'Other';
                    const list = acc.get(group) ?? [];
                    list.push(v);
                    acc.set(group, list);
                    return acc;
                  }, new Map()),
                ).map(([langGroup, groupVoices]) => (
                  <optgroup key={langGroup} label={langGroup}>
                    {groupVoices.map((v) => (
                      <option key={v.voiceURI} value={v.voiceURI}>
                        {v.name} ({v.lang})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <button
              type="button"
              data-testid="settings-test-voice"
              onClick={() => {
                if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
                window.speechSynthesis.cancel();
                const u = new SpeechSynthesisUtterance('Reading Assistant voice test.');
                const chosen = voices.find((v) => v.voiceURI === selectedVoiceUri);
                if (chosen) {
                  u.voice = chosen;
                  u.lang = chosen.lang;
                }
                window.speechSynthesis.speak(u);
              }}
              className="rounded border border-[var(--ra-border)] bg-[var(--ra-surface)] px-2.5 py-1 text-xs font-medium text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]"
            >
              Test voice
            </button>
          </div>
        ) : (
          <p className="text-[11px] text-[var(--ra-text-muted)]">
            No browser text-to-speech voices detected yet.
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="submit"
          data-testid="settings-save"
          className="rounded-md bg-[var(--ra-primary)] px-3 py-1.5 text-xs font-medium text-[var(--ra-primary-text)] hover:bg-[var(--ra-primary-hover)]"
        >
          Save Settings
        </button>
        <button
          type="button"
          data-testid="clear-cache-btn"
          onClick={() => void handleClearCache()}
          className="rounded-md border border-[var(--ra-border)] bg-[var(--ra-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]"
        >
          Clear answer cache
        </button>
        {cacheCleared && (
          <span
            data-testid="cache-cleared"
            className="text-xs text-[var(--ra-success-text)]"
          >
            Cache cleared
          </span>
        )}
      </div>
    </form>
  );
}
