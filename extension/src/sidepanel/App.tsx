import { useCallback, useRef, useState } from 'react';
import { EMBED_APPROX_SIZE_MB } from '../retrieval/embed';
import { isMainProviderConfigured } from '../shared/storage';
import type { ActionMode, SelectionKind } from '../shared/types';
import { ExplainResult } from './components/ExplainResult';
import { HistoryView } from './components/HistoryView';
import { KatexFormula } from './components/KatexFormula';
import { SavedView } from './components/SavedView';
import { COMMON_LANGUAGES, SettingsView } from './components/SettingsView';
import { useAssistant } from './hooks/useAssistant';
import { useReadAloud } from './hooks/useReadAloud';
import { useTheme } from './hooks/useTheme';

type PanelView = 'reader' | 'history' | 'saved' | 'settings';

const MODES: ReadonlyArray<{ id: ActionMode; label: string }> = [
  { id: 'meaning', label: 'Meaning' },
  { id: 'explain', label: 'Explain' },
  { id: 'ask', label: 'Ask' },
];

const ASK_SUGGESTIONS = [
  'Why is this important here?',
  'Give an example',
  'How is this different from ...?',
] as const;

export default function App() {
  const [view, setView] = useState<PanelView>('reader');
  const [showContext, setShowContext] = useState(false);
  const [showKindMenu, setShowKindMenu] = useState(false);
  const [editingCustomLang, setEditingCustomLang] = useState(false);
  const [customLangDraft, setCustomLangDraft] = useState('');
  const [inputValue, setInputValue] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const focusInput = useCallback(() => {
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, []);

  const {
    settings,
    payload,
    activeMode,
    effectiveKind,
    activeLanguage,
    canReanswerAsk,
    answer,
    askTurns,
    fallbackLabel,
    fallbackNotice,
    isTruncated,
    isSaved,
    isLoading,
    error,
    retrievedChunks,
    embedProgress,
    cancelEmbedding,
    regenerateWithoutEarlierMessages,
    selectMode,
    overrideKind,
    updateSettings,
    changeLanguage,
    setAsDefaultLanguage,
    reanswerLastAsk,
    submitInput,
    toggleSaveTerm,
    openStoredAnswer,
  } = useAssistant(focusInput);

  const speech = useReadAloud({
    text: payload?.selectedText ?? '',
    pageLang: payload?.pageLang,
    preferredVoices: settings.voices,
    autoPlay: settings.autoReadAloud ?? false,
  });

  const { resolvedTheme } = useTheme(settings.theme);
  const toggleTheme = () => {
    const nextTheme = resolvedTheme === 'dark' ? 'light' : 'dark';
    void updateSettings({ ...settings, theme: nextTheme });
  };

  const handleFormSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const text = inputValue.trim();
    if (!text) return;
    setInputValue('');
    void submitInput(text);
  };

  const configured = isMainProviderConfigured(settings);
  const hasAskAnswer = askTurns.some((t) => t.role === 'assistant' && t.content.trim().length > 0);
  const hasContent = activeMode === 'ask' ? askTurns.length > 0 : Boolean(answer);

  return (
    <div className="ra-theme-transition flex min-h-screen flex-col bg-[var(--ra-bg)] text-[var(--ra-text)]">
      <header className="flex items-center justify-between gap-2 border-b border-[var(--ra-border-subtle)] bg-[var(--ra-surface)] px-3 py-2.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="nav-reader"
            onClick={() => setView('reader')}
            className={`text-sm font-semibold tracking-tight ${
              view === 'reader'
                ? 'text-[var(--ra-text)]'
                : 'text-[var(--ra-text-muted)] hover:text-[var(--ra-text)]'
            }`}
          >
            Reading Assistant
          </button>
          <button
            type="button"
            data-testid="nav-history"
            onClick={() => setView((v) => (v === 'history' ? 'reader' : 'history'))}
            className={`rounded px-2 py-0.5 text-xs ${
              view === 'history'
                ? 'bg-[var(--ra-card-muted)] font-medium text-[var(--ra-text)]'
                : 'text-[var(--ra-text-muted)] hover:bg-[var(--ra-card-muted)] hover:text-[var(--ra-text)]'
            }`}
          >
            History
          </button>
          <button
            type="button"
            data-testid="nav-saved"
            onClick={() => setView((v) => (v === 'saved' ? 'reader' : 'saved'))}
            className={`rounded px-2 py-0.5 text-xs ${
              view === 'saved'
                ? 'bg-[var(--ra-card-muted)] font-medium text-[var(--ra-text)]'
                : 'text-[var(--ra-text-muted)] hover:bg-[var(--ra-card-muted)] hover:text-[var(--ra-text)]'
            }`}
          >
            Saved
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          {editingCustomLang ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (customLangDraft.trim()) {
                  changeLanguage(customLangDraft.trim());
                }
                setEditingCustomLang(false);
              }}
              className="flex items-center gap-1"
            >
              <input
                type="text"
                data-testid="language-custom-input"
                value={customLangDraft}
                onChange={(e) => setCustomLangDraft(e.target.value)}
                placeholder="Language..."
                className="w-24 rounded border border-[var(--ra-border)] bg-[var(--ra-input-bg)] px-1.5 py-0.5 text-xs text-[var(--ra-text)]"
              />
              <button
                type="submit"
                data-testid="language-custom-apply"
                className="rounded bg-[var(--ra-primary)] px-1.5 py-0.5 text-[11px] text-[var(--ra-primary-text)] hover:bg-[var(--ra-primary-hover)]"
              >
                OK
              </button>
            </form>
          ) : (
            <>
              <select
                aria-label="Output language"
                data-testid="language-select"
                value={activeLanguage}
                onChange={(e) => {
                  if (e.target.value === '__custom__') {
                    setCustomLangDraft(activeLanguage);
                    setEditingCustomLang(true);
                  } else {
                    changeLanguage(e.target.value);
                  }
                }}
                className="rounded border border-[var(--ra-border)] bg-[var(--ra-input-bg)] px-1.5 py-1 text-xs text-[var(--ra-text)]"
              >
                {!COMMON_LANGUAGES.includes(
                  activeLanguage as (typeof COMMON_LANGUAGES)[number],
                ) && <option value={activeLanguage}>{activeLanguage}</option>}
                {COMMON_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
                <option value="__custom__">Other...</option>
              </select>
              {activeLanguage !== settings.outputLanguage && (
                <button
                  type="button"
                  data-testid="set-default-language"
                  onClick={() => void setAsDefaultLanguage(activeLanguage)}
                  title={`Set ${activeLanguage} as default`}
                  className="rounded border border-[var(--ra-border)] px-1.5 py-0.5 text-[10px] text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]"
                >
                  Set default
                </button>
              )}
            </>
          )}
          <button
            type="button"
            data-testid="theme-toggle"
            aria-label={resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            onClick={toggleTheme}
            className="flex h-7 w-7 items-center justify-center rounded border border-[var(--ra-border)] bg-[var(--ra-surface)] text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)] hover:text-[var(--ra-text)]"
          >
            {resolvedTheme === 'dark' ? (
              <svg
                aria-hidden="true"
                data-testid="theme-icon-sun"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-3.5 w-3.5"
              >
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            ) : (
              <svg
                aria-hidden="true"
                data-testid="theme-icon-moon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-3.5 w-3.5"
              >
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              </svg>
            )}
          </button>
          <button
            type="button"
            aria-label="Settings"
            data-testid="settings-btn"
            onClick={() => setView((v) => (v === 'settings' ? 'reader' : 'settings'))}
            className="rounded border border-[var(--ra-border)] bg-[var(--ra-surface)] px-2 py-1 text-xs text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)] hover:text-[var(--ra-text)]"
          >
            ⚙
          </button>
        </div>
      </header>

      {view === 'settings' ? (
        <SettingsView
          settings={settings}
          onSave={updateSettings}
          onClose={() => setView('reader')}
        />
      ) : view === 'history' ? (
        <HistoryView
          saveHistoryEnabled={settings.saveHistory ?? true}
          onSelectEntry={(entry) => {
            openStoredAnswer({
              selectedText: entry.selectedText,
              mode: entry.mode,
              kind: entry.kind,
              codeLanguage: entry.codeLanguage,
              latex: entry.latex,
              language: entry.language,
              answer: entry.answer,
              pageTitle: entry.pageTitle,
              domain: entry.domain,
              pageUrl: entry.pageUrl,
              historyId: entry.id,
            });
            setView('reader');
          }}
        />
      ) : view === 'saved' ? (
        <SavedView
          onSelectEntry={(entry) => {
            openStoredAnswer({
              selectedText: entry.term,
              mode: entry.mode,
              kind: entry.kind,
              codeLanguage: entry.codeLanguage,
              latex: entry.latex,
              language: entry.language,
              answer: entry.answer,
              pageTitle: entry.sourceTitle,
              domain: entry.sourceDomain,
              historyId: entry.historyId,
              savedId: entry.id,
            });
            setView('reader');
          }}
        />
      ) : (
        <>
          <main className="flex-1 space-y-3 overflow-y-auto p-4">
            <section
              aria-label="Selected text"
              className="rounded-lg border border-[var(--ra-border-subtle)] bg-[var(--ra-surface)] p-3 shadow-[var(--ra-shadow)]"
            >
              <div className="mb-1 flex items-center justify-between text-xs text-[var(--ra-text-muted)]">
                <span>Selected text</span>
                {payload?.pageUrl && payload.pageUrl !== 'manual-input' && (
                  <span className="max-w-[180px] truncate">{payload.pageUrl}</span>
                )}
              </div>
              {payload?.selectedText ? (
                <>
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                    <div className="relative">
                      <button
                        type="button"
                        data-testid="kind-chip"
                        onClick={() => setShowKindMenu((prev) => !prev)}
                        className="rounded-full border border-[var(--ra-border)] bg-[var(--ra-card-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--ra-text-secondary)] hover:bg-[var(--ra-border-subtle)]"
                      >
                        Detected:{' '}
                        {effectiveKind === 'code'
                          ? `Code${payload.codeLanguage ? ` (${payload.codeLanguage})` : ''}`
                          : effectiveKind === 'formula'
                            ? 'Formula'
                            : 'Text'}
                      </button>
                      {showKindMenu && (
                        <div
                          data-testid="kind-override-menu"
                          className="mt-1 flex gap-1"
                        >
                          {(['text', 'code', 'formula'] as SelectionKind[]).map((k) => (
                            <button
                              key={k}
                              type="button"
                              data-testid={`kind-override-${k}`}
                              onClick={() => {
                                overrideKind(k);
                                setShowKindMenu(false);
                              }}
                              className={`rounded px-2 py-0.5 text-[11px] capitalize ${
                                effectiveKind === k
                                  ? 'bg-[var(--ra-primary)] text-[var(--ra-primary-text)]'
                                  : 'border border-[var(--ra-border)] bg-[var(--ra-surface)] text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]'
                              }`}
                            >
                              {k}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      {speech.status === 'speaking' ? (
                        <button
                          type="button"
                          data-testid="read-aloud-pause"
                          onClick={speech.pause}
                          className="rounded border border-[var(--ra-border)] bg-[var(--ra-surface)] px-2 py-0.5 text-[11px] text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]"
                        >
                          ⏸ Pause
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid="read-aloud-play"
                          onClick={() => void speech.play(false)}
                          className="rounded border border-[var(--ra-border)] bg-[var(--ra-surface)] px-2 py-0.5 text-[11px] text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]"
                        >
                          {speech.status === 'paused' ? '▶ Resume' : '🔊 Read'}
                        </button>
                      )}
                      {speech.status !== 'idle' && (
                        <button
                          type="button"
                          data-testid="read-aloud-stop"
                          onClick={speech.stop}
                          className="rounded border border-[var(--ra-border)] bg-[var(--ra-surface)] px-2 py-0.5 text-[11px] text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]"
                        >
                          ⏹ Stop
                        </button>
                      )}
                      <select
                        aria-label="Speech speed"
                        data-testid="read-aloud-rate"
                        value={String(speech.rate)}
                        onChange={(e) => speech.setRate(Number(e.target.value))}
                        className="rounded border border-[var(--ra-border)] bg-[var(--ra-input-bg)] px-1 py-0.5 text-[11px] text-[var(--ra-text)]"
                      >
                        <option value="0.7">0.7x</option>
                        <option value="0.85">0.85x</option>
                        <option value="1">1x</option>
                        <option value="1.15">1.15x</option>
                        <option value="1.3">1.3x</option>
                      </select>
                    </div>
                  </div>

                  {effectiveKind === 'code' ? (
                    <pre
                      data-testid="selected-text"
                      className="max-h-40 overflow-auto rounded border border-[var(--ra-border)] bg-[var(--ra-code-bg)] p-2 font-mono text-xs text-[var(--ra-code-text)]"
                    >
                      <code>{payload.selectedText}</code>
                    </pre>
                  ) : effectiveKind === 'formula' ? (
                    <div data-testid="selected-text">
                      <KatexFormula latex={payload.latex || payload.selectedText} />
                    </div>
                  ) : (
                    <p
                      dir="auto"
                      data-testid="selected-text"
                      className="text-sm leading-relaxed text-[var(--ra-text)]"
                    >
                      {speech.activeRange ? (
                        <>
                          <span>{payload.selectedText.slice(0, speech.activeRange.start)}</span>
                          <mark
                            data-testid="read-aloud-highlight"
                            className="rounded bg-[var(--ra-highlight-bg)] px-0.5 text-[var(--ra-highlight-text)]"
                          >
                            {payload.selectedText.slice(
                              speech.activeRange.start,
                              speech.activeRange.end,
                            )}
                          </mark>
                          <span>{payload.selectedText.slice(speech.activeRange.end)}</span>
                        </>
                      ) : (
                        payload.selectedText
                      )}
                    </p>
                  )}

                  {speech.wasTruncated && (
                    <p className="mt-1 text-[11px] text-[var(--ra-warning-text)]">
                      Selection exceeds 5000 characters; reading the first 5000 characters.
                    </p>
                  )}
                  {speech.missingVoiceLang && (
                    <div
                      data-testid="read-aloud-missing-voice"
                      className="mt-1.5 space-y-1 rounded border border-[var(--ra-warning-border)] bg-[var(--ra-warning-bg)] p-2 text-[11px] text-[var(--ra-warning-text)]"
                    >
                      <p>
                        No installed voice for {speech.missingVoiceLang}. Install a{' '}
                        {speech.missingVoiceLang} text-to-speech voice in your operating system
                        settings, or choose another voice in Settings.
                      </p>
                      <button
                        type="button"
                        data-testid="read-aloud-closest-btn"
                        onClick={() => void speech.play(true)}
                        className="rounded bg-[var(--ra-primary)] px-2 py-0.5 text-[11px] font-medium text-[var(--ra-primary-text)] hover:bg-[var(--ra-primary-hover)]"
                      >
                        Read with closest voice
                      </button>
                    </div>
                  )}
                  {speech.errorMessage && (
                    <p
                      data-testid="read-aloud-error"
                      className="mt-1 text-[11px] text-[var(--ra-error-strong)]"
                    >
                      {speech.errorMessage}
                    </p>
                  )}

                  <div className="mt-2">
                    <button
                      type="button"
                      data-testid="context-toggle"
                      onClick={() => setShowContext((prev) => !prev)}
                      className="text-xs font-medium text-[var(--ra-link)] hover:underline"
                    >
                      {showContext ? 'Hide context used' : 'Context used'}
                    </button>
                    {showContext && (
                      <div
                        dir="auto"
                        data-testid="context-preview"
                        className="mt-1.5 max-h-36 overflow-y-auto rounded border border-[var(--ra-border-subtle)] bg-[var(--ra-card-muted)] p-2 text-xs whitespace-pre-wrap text-[var(--ra-text-secondary)]"
                      >
                        {!settings.shareContext ? (
                          <span>Context sharing is off (only selected text is sent).</span>
                        ) : (
                          <>
                            {payload.userPrompt && (
                              <p className="mb-1">
                                <span className="font-semibold">User prompt:</span>{' '}
                                {payload.userPrompt}
                              </p>
                            )}
                            <p>{payload.context || 'No surrounding context extracted.'}</p>
                            {retrievedChunks.length > 0 && (
                              <div
                                data-testid="retrieved-chunks-list"
                                className="mt-2 space-y-1 border-t border-[var(--ra-border-subtle)] pt-1.5"
                              >
                                <p className="font-semibold text-[var(--ra-text)]">
                                  Retrieved earlier messages:
                                </p>
                                {retrievedChunks.map((rc) => (
                                  <div
                                    key={rc.chunk.id}
                                    data-testid="retrieved-chunk-item"
                                    className="rounded border border-[var(--ra-border-subtle)] bg-[var(--ra-surface)] p-1.5"
                                  >
                                    <p className="text-[11px] font-medium text-[var(--ra-text)]">
                                      Message {rc.chunk.messageIndex + 1} ({rc.chunk.role}) · score{' '}
                                      {rc.score.toFixed(2)} ({rc.source})
                                    </p>
                                    <p className="line-clamp-2 text-[11px] text-[var(--ra-text-muted)]">
                                      {rc.chunk.text}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}
                            {payload.hasUnloadedMessages && (
                              <p
                                data-testid="unloaded-messages-note"
                                className="mt-1.5 text-[11px] text-[var(--ra-warning-text)]"
                              >
                                Some older messages on this page are not loaded in the DOM and could
                                not be indexed.
                              </p>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <p
                  data-testid="empty-selection"
                  className="text-sm text-[var(--ra-text-muted)]"
                >
                  Select text on any page or type below to begin.
                </p>
              )}
            </section>

            <nav
              aria-label="Mode"
              className="flex gap-1 rounded-lg bg-[var(--ra-card-muted)] p-1"
            >
              {MODES.map((mode) => {
                const isActive = activeMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    data-testid={`mode-${mode.id}`}
                    onClick={() => selectMode(mode.id)}
                    className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium ${
                      isActive
                        ? 'bg-[var(--ra-surface)] text-[var(--ra-text)] shadow-[var(--ra-shadow)]'
                        : 'text-[var(--ra-text-muted)] hover:text-[var(--ra-text)]'
                    }`}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </nav>

            <section
              aria-label="Answer"
              className="rounded-lg border border-[var(--ra-border-subtle)] bg-[var(--ra-surface)] p-3 text-sm shadow-[var(--ra-shadow)]"
            >
              <p
                data-testid="active-action"
                className="mb-2 text-xs font-medium text-[var(--ra-link)]"
              >
                Mode: {activeMode}
              </p>

              {error && (
                <div
                  role="alert"
                  data-testid="error-banner"
                  className="mb-2 space-y-2 rounded-md border border-[var(--ra-error-border)] bg-[var(--ra-error-bg)] p-2.5 text-xs whitespace-pre-wrap text-[var(--ra-error-text)]"
                >
                  <p>{error.message}</p>
                  {error.showKeySettings && (
                    <button
                      type="button"
                      data-testid="error-open-settings"
                      onClick={() => setView('settings')}
                      className="rounded bg-[var(--ra-error-strong)] px-2 py-1 text-xs font-medium text-[var(--ra-primary-text)] hover:opacity-90"
                    >
                      Open Settings
                    </button>
                  )}
                </div>
              )}

              {embedProgress && (
                <div
                  data-testid="embed-progress-banner"
                  className="mb-2 flex items-center justify-between gap-2 rounded border border-[var(--ra-primary-soft-border)] bg-[var(--ra-primary-soft)] p-2 text-xs text-[var(--ra-primary-soft-text)]"
                >
                  <span>
                    Preparing search model (one time, about {EMBED_APPROX_SIZE_MB} MB)
                    {typeof embedProgress.progress === 'number'
                      ? ` — ${Math.round(embedProgress.progress)}%`
                      : '...'}
                  </span>
                  <button
                    type="button"
                    data-testid="embed-cancel-btn"
                    onClick={cancelEmbedding}
                    className="rounded border border-[var(--ra-border)] bg-[var(--ra-surface)] px-2 py-0.5 text-[11px] text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {activeMode !== 'ask' && isLoading && !answer && (
                <div data-testid="loading-skeleton" className="space-y-2 py-1">
                  <div className="h-3 w-3/4 animate-pulse rounded bg-[var(--ra-card-muted)]" />
                  <div className="h-3 w-full animate-pulse rounded bg-[var(--ra-card-muted)]" />
                  <div className="h-3 w-2/3 animate-pulse rounded bg-[var(--ra-card-muted)]" />
                </div>
              )}

              {activeMode !== 'ask' && answer && (
                <ExplainResult
                  mode={activeMode}
                  kind={effectiveKind}
                  answer={answer}
                  language={activeLanguage}
                />
              )}

              {activeMode === 'ask' && askTurns.length > 0 && (
                <div data-testid="ask-chat-list" className="space-y-2">
                  {askTurns.map((turn, idx) => (
                    <div
                      key={idx}
                      dir="auto"
                      data-testid={turn.role === 'user' ? 'ask-user-turn' : 'ask-assistant-turn'}
                      className={`rounded-lg p-2.5 text-sm whitespace-pre-wrap ${
                        turn.role === 'user'
                          ? 'ml-6 border border-[var(--ra-primary-soft-border)] bg-[var(--ra-primary-soft)] text-[var(--ra-text)]'
                          : 'mr-4 border border-[var(--ra-border-subtle)] bg-[var(--ra-card-muted)] text-[var(--ra-text-secondary)]'
                      }`}
                    >
                      {turn.content || '...'}
                    </div>
                  ))}
                  {canReanswerAsk && (
                    <button
                      type="button"
                      data-testid="reanswer-ask-btn"
                      onClick={() => void reanswerLastAsk()}
                      className="text-xs font-medium text-[var(--ra-link)] hover:underline"
                    >
                      Re-answer in {activeLanguage}
                    </button>
                  )}
                </div>
              )}

              {activeMode === 'ask' && askTurns.length === 0 && !isLoading && !error && (
                <div data-testid="ask-empty-state" className="space-y-2">
                  <p className="text-xs text-[var(--ra-text-muted)]">
                    Type a question below about the selected text.
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {ASK_SUGGESTIONS.map((chip, idx) => (
                      <button
                        key={chip}
                        type="button"
                        data-testid={`ask-chip-${idx}`}
                        onClick={() => {
                          setInputValue(chip);
                          focusInput();
                        }}
                        className="rounded-full border border-[var(--ra-border)] bg-[var(--ra-card-muted)] px-2.5 py-1 text-xs text-[var(--ra-text-secondary)] hover:bg-[var(--ra-border-subtle)]"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {((activeMode !== 'ask' && answer) || (activeMode === 'ask' && hasAskAnswer)) && (
                <>
                  {!payload?.isIncognito && (
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        data-testid="save-term-btn"
                        onClick={() => void toggleSaveTerm()}
                        className={`rounded border px-2 py-0.5 text-xs font-medium ${
                          isSaved
                            ? 'border-[var(--ra-warning-border)] bg-[var(--ra-warning-bg)] text-[var(--ra-warning-text)]'
                            : 'border-[var(--ra-border)] text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]'
                        }`}
                      >
                        {isSaved ? '★ Saved' : '☆ Save'}
                      </button>
                    </div>
                  )}
                  {retrievedChunks.length > 0 && (
                    <div
                      data-testid="retrieved-badge"
                      className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--ra-border-subtle)] bg-[var(--ra-card-muted)] px-2 py-1.5 text-xs text-[var(--ra-text-secondary)]"
                    >
                      <span>Retrieved from earlier messages</span>
                      {activeMode !== 'ask' && (
                        <button
                          type="button"
                          data-testid="skip-retrieval-btn"
                          onClick={regenerateWithoutEarlierMessages}
                          className="text-[11px] font-medium text-[var(--ra-link)] hover:underline"
                        >
                          Don&apos;t use earlier messages for this answer
                        </button>
                      )}
                    </div>
                  )}
                  {fallbackLabel && (
                    <p
                      data-testid="fallback-badge"
                      className="mt-2 text-xs text-[var(--ra-text-muted)]"
                    >
                      Answered by {fallbackLabel} (fallback)
                    </p>
                  )}
                  {fallbackNotice && (
                    <p
                      data-testid="fallback-notice"
                      className="mt-1 text-xs text-[var(--ra-warning-text)]"
                    >
                      {fallbackNotice}
                    </p>
                  )}
                  {isTruncated && (
                    <p
                      data-testid="truncated-note"
                      className="mt-1 text-xs text-[var(--ra-warning-text)]"
                    >
                      Answer was cut off, try &apos;one sentence&apos; mode
                    </p>
                  )}
                </>
              )}

              {activeMode !== 'ask' && !isLoading && !error && !hasContent && !configured.ok && (
                <div
                  data-testid="onboarding-card"
                  className="space-y-2 rounded-md border border-[var(--ra-primary-soft-border)] bg-[var(--ra-primary-soft)] p-3 text-xs text-[var(--ra-text-secondary)]"
                >
                  <p className="font-semibold text-[var(--ra-text)]">
                    Choose a provider and add your key
                  </p>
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
                  <button
                    type="button"
                    data-testid="onboarding-open-settings"
                    onClick={() => setView('settings')}
                    className="rounded bg-[var(--ra-primary)] px-2.5 py-1 text-xs font-medium text-[var(--ra-primary-text)] hover:bg-[var(--ra-primary-hover)]"
                  >
                    Open Settings
                  </button>
                </div>
              )}

              {activeMode !== 'ask' && !isLoading && !error && !hasContent && configured.ok && (
                <p className="text-xs text-[var(--ra-text-muted)]">
                  Choose a mode or enter text below.
                </p>
              )}
            </section>
          </main>

          <footer className="border-t border-[var(--ra-border-subtle)] bg-[var(--ra-surface)] p-3">
            <form onSubmit={handleFormSubmit} className="flex gap-2">
              <input
                ref={inputRef}
                type="text"
                dir="auto"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder={
                  payload
                    ? 'Ask anything about this text...'
                    : 'Type a word, sentence, or question...'
                }
                data-testid="manual-input"
                className="flex-1 rounded-md border border-[var(--ra-border)] bg-[var(--ra-input-bg)] px-3 py-1.5 text-sm text-[var(--ra-text)]"
              />
              <button
                type="submit"
                data-testid="manual-submit"
                className="rounded-md bg-[var(--ra-primary)] px-3 py-1.5 text-sm font-medium text-[var(--ra-primary-text)] hover:bg-[var(--ra-primary-hover)]"
              >
                {activeMode === 'ask' || payload ? 'Send' : 'Go'}
              </button>
            </form>
          </footer>
        </>
      )}
    </div>
  );
}
