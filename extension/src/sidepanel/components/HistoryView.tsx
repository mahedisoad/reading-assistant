import { useCallback, useEffect, useState } from 'react';
import {
  parseCodeExplainAnswer,
  parseExplainAnswer,
  parseFormulaExplainAnswer,
} from '../../llm/explainParser';
import {
  clearHistory,
  deleteHistoryEntry,
  downloadTextFile,
  exportHistoryCsv,
  exportHistoryJson,
  searchHistoryEntries,
  subscribeDataChanged,
  type HistoryEntry,
} from '../../shared/db';
import type { ActionMode } from '../../shared/types';
import { HighlightedText } from './HighlightedText';

interface HistoryViewProps {
  saveHistoryEnabled?: boolean;
  onSelectEntry: (entry: HistoryEntry) => void;
}

export function HistoryView({ saveHistoryEnabled = true, onSelectEntry }: HistoryViewProps) {
  const [items, setItems] = useState<HistoryEntry[]>([]);
  const [domains, setDomains] = useState<string[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [usedFuzzy, setUsedFuzzy] = useState(false);
  const [tokens, setTokens] = useState<string[]>([]);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [mode, setMode] = useState<ActionMode | 'all'>('all');
  const [domain, setDomain] = useState('all');
  const [confirmClear, setConfirmClear] = useState(false);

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
    const res = await searchHistoryEntries({ search: debouncedSearch, mode, domain });
    setItems(res.items);
    setDomains(res.domains);
    setTotalCount(res.totalCount);
    setUsedFuzzy(res.usedFuzzy);
    setTokens(res.tokens);
  }, [debouncedSearch, domain, mode]);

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

  const handleDeleteOne = async (id: string) => {
    await deleteHistoryEntry(id);
    await load();
  };

  const handleClearAll = async () => {
    await clearHistory();
    setConfirmClear(false);
    await load();
  };

  const activeQuery = debouncedSearch.trim();
  const resultLabel = `${items.length} ${items.length === 1 ? 'result' : 'results'}`;

  return (
    <div data-testid="history-view" className="flex flex-1 flex-col space-y-3 overflow-y-auto p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">History</h2>
          <span
            data-testid="history-result-count"
            className="text-xs text-[var(--ra-text-muted)]"
          >
            {resultLabel}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="history-export-json"
            onClick={() =>
              downloadTextFile(
                'reading-assistant-history.json',
                exportHistoryJson(items),
                'application/json',
              )
            }
            className="rounded border border-[var(--ra-border)] bg-[var(--ra-surface)] px-2 py-1 text-xs text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]"
          >
            Export JSON
          </button>
          <button
            type="button"
            data-testid="history-export-csv"
            onClick={() =>
              downloadTextFile('reading-assistant-history.csv', exportHistoryCsv(items), 'text/csv')
            }
            className="rounded border border-[var(--ra-border)] bg-[var(--ra-surface)] px-2 py-1 text-xs text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]"
          >
            Export CSV
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-[160px] flex-1">
          <input
            type="text"
            dir="auto"
            aria-label="Search history"
            data-testid="history-search"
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
              data-testid="history-search-clear"
              onClick={handleClearSearch}
              className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded px-1 text-xs text-[var(--ra-text-muted)] hover:bg-[var(--ra-card-muted)] hover:text-[var(--ra-text)]"
            >
              ×
            </button>
          )}
        </div>
        <select
          aria-label="Filter by mode"
          data-testid="history-mode-filter"
          value={mode}
          onChange={(e) => setMode(e.target.value as ActionMode | 'all')}
          className="rounded-md border border-[var(--ra-border)] bg-[var(--ra-input-bg)] px-2 py-1 text-xs text-[var(--ra-text)]"
        >
          <option value="all">All modes</option>
          <option value="meaning">Meaning</option>
          <option value="explain">Explain</option>
          <option value="ask">Ask</option>
        </select>
        <select
          aria-label="Filter by domain"
          data-testid="history-domain-filter"
          value={domain}
          onChange={(e) => setDomain(e.target.value)}
          className="max-w-[130px] rounded-md border border-[var(--ra-border)] bg-[var(--ra-input-bg)] px-2 py-1 text-xs text-[var(--ra-text)]"
        >
          <option value="all">All domains</option>
          {domains.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </div>

      {usedFuzzy && (
        <p data-testid="history-fuzzy-note" className="text-xs text-[var(--ra-warning-text)]">
          Showing close matches
        </p>
      )}

      {items.length > 0 && (
        <div className="flex items-center justify-end gap-2">
          {!confirmClear ? (
            <button
              type="button"
              data-testid="history-delete-all"
              onClick={() => setConfirmClear(true)}
              className="text-xs text-[var(--ra-error-strong)] hover:underline"
            >
              Delete all
            </button>
          ) : (
            <>
              <span className="text-xs text-[var(--ra-text-muted)]">Delete all history?</span>
              <button
                type="button"
                data-testid="history-confirm-delete-all"
                onClick={() => void handleClearAll()}
                className="rounded bg-[var(--ra-error-strong)] px-2 py-0.5 text-xs text-[var(--ra-primary-text)] hover:opacity-90"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="rounded border border-[var(--ra-border)] px-2 py-0.5 text-xs text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]"
              >
                Cancel
              </button>
            </>
          )}
        </div>
      )}

      {items.length === 0 ? (
        activeQuery ? (
          <div data-testid="history-no-matches" className="space-y-2 py-2 text-xs text-[var(--ra-text-muted)]">
            <p dir="auto">No matches for &apos;{activeQuery}&apos;</p>
            <button
              type="button"
              data-testid="history-clear-search"
              onClick={handleClearSearch}
              className="rounded border border-[var(--ra-border)] bg-[var(--ra-surface)] px-2 py-1 text-xs text-[var(--ra-text-secondary)] hover:bg-[var(--ra-card-muted)]"
            >
              Clear search
            </button>
          </div>
        ) : totalCount === 0 && !saveHistoryEnabled ? (
          <p data-testid="history-empty" className="text-xs text-[var(--ra-text-muted)]">
            Save history is turned off in Settings.
          </p>
        ) : (
          <p data-testid="history-empty" className="text-xs text-[var(--ra-text-muted)]">
            {totalCount === 0 ? 'No history entries yet.' : 'No matching history entries.'}
          </p>
        )
      ) : (
        <ul data-testid="history-list" className="space-y-2">
          {items.map((item) => {
            const displaySnippet =
              item.mode === 'explain'
                ? item.kind === 'code'
                  ? parseCodeExplainAnswer(item.answer).summary || item.answer
                  : item.kind === 'formula'
                    ? parseFormulaExplainAnswer(item.answer).summary || item.answer
                    : parseExplainAnswer(item.answer).explanation || item.answer
                : item.answer;
            const metaLine = `${item.mode ?? ''} · ${item.language ?? ''} · ${item.domain ?? ''}`;
            return (
              <li
                key={item.id}
                data-testid="history-item"
                className="rounded-lg border border-[var(--ra-border-subtle)] bg-[var(--ra-surface)] p-2.5 shadow-[var(--ra-shadow)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectEntry(item)}
                    className="flex-1 text-left"
                  >
                    <p dir="auto" className="text-xs font-semibold text-[var(--ra-text)]">
                      <HighlightedText text={item.selectedText ?? ''} tokens={tokens} />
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
                    aria-label="Delete history item"
                    data-testid="history-delete-btn"
                    onClick={() => void handleDeleteOne(item.id)}
                    className="rounded px-1.5 py-0.5 text-xs text-[var(--ra-text-muted)] hover:bg-[var(--ra-card-muted)] hover:text-[var(--ra-error-strong)]"
                  >
                    ✕
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
