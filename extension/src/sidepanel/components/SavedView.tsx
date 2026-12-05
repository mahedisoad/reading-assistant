import { useCallback, useEffect, useState } from 'react';
import {
  parseCodeExplainAnswer,
  parseExplainAnswer,
  parseFormulaExplainAnswer,
} from '../../llm/explainParser';
import {
  deleteSavedTerm,
  downloadTextFile,
  exportSavedCsv,
  exportSavedJson,
  searchSavedTerms,
  subscribeDataChanged,
  updateSavedTermNote,
  type SavedTermEntry,
} from '../../shared/db';
import { HighlightedText } from './HighlightedText';

interface SavedViewProps {
  onSelectEntry: (entry: SavedTermEntry) => void;
}

export function SavedView({ onSelectEntry }: SavedViewProps) {
  const [items, setItems] = useState<SavedTermEntry[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [usedFuzzy, setUsedFuzzy] = useState(false);
  const [tokens, setTokens] = useState<string[]>([]);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (!trimmed) {
      setDebouncedSearch('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(async () => {
    const res = await searchSavedTerms(debouncedSearch);
    setItems(res.items);
    setTotalCount(res.totalCount);
    setUsedFuzzy(res.usedFuzzy);
    setTokens(res.tokens);
  }, [debouncedSearch]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    return subscribeDataChanged(() => {
      void load();
    });
  }, [load]);

  const handleClearSearch = () => {
    setSearchInput('');
    setDebouncedSearch('');
  };

  const handleSaveNote = async (id: string) => {
    await updateSavedTermNote(id, noteDraft);
    setEditingId(null);
    await load();
  };

  const handleRemove = async (id: string) => {
    await deleteSavedTerm(id);
    await load();
  };

  const activeQuery = debouncedSearch.trim();
  const resultLabel = `${items.length} ${items.length === 1 ? 'result' : 'results'}`;

  return (
    <div data-testid="saved-view" className="flex flex-1 flex-col space-y-3 overflow-y-auto p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">Saved Terms</h2>
          <span
            data-testid="saved-result-count"
            className="text-xs text-[var(--ra-text-muted)]"
          >
            {resultLabel}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="saved-export-json"
            onClick={() =>
              downloadTextFile(
                'reading-assistant-saved.json',
                exportSavedJson(items),
                'application/json',
              )
            }
            className="rounded border border-[var(--ra-border)] bg-[var(--ra-surface)] px-2 py-1 text-xs text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]"
          >
            Export JSON
          </button>
          <button
            type="button"
            data-testid="saved-export-csv"
            onClick={() =>
              downloadTextFile('reading-assistant-saved.csv', exportSavedCsv(items), 'text/csv')
            }
            className="rounded border border-[var(--ra-border)] bg-[var(--ra-surface)] px-2 py-1 text-xs text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]"
          >
            Export CSV
          </button>
        </div>
      </div>

      <div className="relative">
        <input
          type="text"
          dir="auto"
          aria-label="Search saved terms"
          data-testid="saved-search"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && searchInput) {
              e.preventDefault();
              handleClearSearch();
            }
          }}
          placeholder="Search words, answers, pages..."
          className="w-full rounded-md border border-[var(--ra-border)] bg-[var(--ra-input-bg)] py-1 pr-7 pl-2.5 text-xs text-[var(--ra-text)]"
        />
        {searchInput && (
          <button
            type="button"
            aria-label="Clear search"
            data-testid="saved-search-clear"
            onClick={handleClearSearch}
            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded px-1 text-xs text-[var(--ra-text-muted)] hover:bg-[var(--ra-card-muted)] hover:text-[var(--ra-text)]"
          >
            ×
          </button>
        )}
      </div>

      {usedFuzzy && (
        <p data-testid="saved-fuzzy-note" className="text-xs text-[var(--ra-warning-text)]">
          Showing close matches
        </p>
      )}

      {items.length === 0 ? (
        activeQuery ? (
          <div data-testid="saved-no-matches" className="space-y-2 py-2 text-xs text-[var(--ra-text-muted)]">
            <p dir="auto">No matches for &apos;{activeQuery}&apos;</p>
            <button
              type="button"
              data-testid="saved-clear-search"
              onClick={handleClearSearch}
              className="rounded border border-[var(--ra-border)] bg-[var(--ra-surface)] px-2 py-1 text-xs text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]"
            >
              Clear search
            </button>
          </div>
        ) : (
          <p data-testid="saved-empty" className="text-xs text-[var(--ra-text-muted)]">
            {totalCount === 0
              ? 'No saved terms yet. Click the ★ Save button under an answer to save it.'
              : 'No matching saved terms.'}
          </p>
        )
      ) : (
        <ul data-testid="saved-list" className="space-y-2">
          {items.map((item) => {
            const displaySnippet =
              item.mode === 'explain'
                ? item.kind === 'code'
                  ? parseCodeExplainAnswer(item.answer).summary || item.answer
                  : item.kind === 'formula'
                    ? parseFormulaExplainAnswer(item.answer).summary || item.answer
                    : parseExplainAnswer(item.answer).explanation || item.answer
                : item.answer;
            const metaLine = `${item.mode ?? ''} · ${item.language ?? ''} · ${item.sourceDomain ?? ''}`;
            return (
              <li
                key={item.id}
                data-testid="saved-item"
                className="space-y-1.5 rounded-lg border border-[var(--ra-border-subtle)] bg-[var(--ra-surface)] p-2.5 shadow-[var(--ra-shadow)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectEntry(item)}
                    className="flex-1 text-left"
                  >
                    <p dir="auto" className="text-xs font-semibold text-[var(--ra-text)]">
                      <HighlightedText text={item.term ?? ''} tokens={tokens} />
                    </p>
                    <p dir="auto" className="mt-0.5 text-[11px] text-[var(--ra-text-muted)]">
                      <HighlightedText text={metaLine} tokens={tokens} />
                    </p>
                    <p
                      dir="auto"
                      className="mt-1 line-clamp-2 text-xs text-[var(--ra-text-secondary)]"
                    >
                      <HighlightedText text={displaySnippet} tokens={tokens} />
                    </p>
                  </button>
                  <button
                    type="button"
                    aria-label="Remove saved term"
                    data-testid="saved-delete-btn"
                    onClick={() => void handleRemove(item.id)}
                    className="rounded px-1.5 py-0.5 text-xs text-[var(--ra-text-muted)] hover:bg-[var(--ra-card-muted)] hover:text-[var(--ra-error-strong)]"
                  >
                    ✕
                  </button>
                </div>

                {editingId === item.id ? (
                  <div className="flex gap-1.5 pt-1">
                    <input
                      type="text"
                      dir="auto"
                      data-testid="saved-note-input"
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="Add a note..."
                      className="flex-1 rounded border border-[var(--ra-border)] bg-[var(--ra-input-bg)] px-2 py-1 text-xs text-[var(--ra-text)]"
                    />
                    <button
                      type="button"
                      data-testid="saved-note-save"
                      onClick={() => void handleSaveNote(item.id)}
                      className="rounded bg-[var(--ra-primary)] px-2 py-1 text-xs text-[var(--ra-primary-text)] hover:bg-[var(--ra-primary-hover)]"
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between text-xs">
                    <span dir="auto" className="text-[var(--ra-text-muted)]">
                      {item.note ? (
                        <>
                          Note: <HighlightedText text={item.note} tokens={tokens} />
                        </>
                      ) : (
                        'No note'
                      )}
                    </span>
                    <button
                      type="button"
                      data-testid="saved-note-edit"
                      onClick={() => {
                        setEditingId(item.id);
                        setNoteDraft(item.note);
                      }}
                      className="text-[var(--ra-link)] hover:underline"
                    >
                      {item.note ? 'Edit note' : 'Add note'}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
