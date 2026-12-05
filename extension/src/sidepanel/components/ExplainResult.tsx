import {
  getBackgroundCardTitle,
  parseCodeExplainAnswer,
  parseExplainAnswer,
  parseFormulaExplainAnswer,
} from '../../llm/explainParser';
import type { ActionMode, SelectionKind } from '../../shared/types';

interface ExplainResultProps {
  mode: ActionMode;
  kind?: SelectionKind;
  answer: string;
  language: string;
}

function renderInlineCode(text: string) {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={idx}
          className="rounded bg-[var(--ra-code-bg)] px-1 py-0.5 font-mono text-xs text-[var(--ra-code-text)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function ExplainResult({ mode, kind = 'text', answer, language }: ExplainResultProps) {
  if (mode !== 'explain') {
    return (
      <div
        dir="auto"
        data-testid="answer-text"
        className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--ra-text-secondary)]"
      >
        {answer}
      </div>
    );
  }

  if (kind === 'code') {
    const parsed = parseCodeExplainAnswer(answer);
    return (
      <div dir="auto" data-testid="answer-text" className="space-y-2.5 text-sm">
        {parsed.summary && (
          <p className="font-medium leading-relaxed text-[var(--ra-text)]">
            {renderInlineCode(parsed.summary)}
          </p>
        )}
        {parsed.steps.length > 0 && (
          <ol data-testid="code-steps" className="list-decimal space-y-1.5 pl-5 text-[var(--ra-text-secondary)]">
            {parsed.steps.map((step, idx) => (
              <li key={idx} className="leading-snug">
                {renderInlineCode(step)}
              </li>
            ))}
          </ol>
        )}
        {parsed.note && (
          <p
            data-testid="code-note"
            className="rounded border border-[var(--ra-border-subtle)] bg-[var(--ra-card-muted)] p-2 text-xs text-[var(--ra-text-secondary)]"
          >
            {renderInlineCode(parsed.note)}
          </p>
        )}
      </div>
    );
  }

  if (kind === 'formula') {
    const parsed = parseFormulaExplainAnswer(answer);
    return (
      <div dir="auto" data-testid="answer-text" className="space-y-2.5 text-sm">
        {parsed.summary && (
          <p className="font-medium leading-relaxed text-[var(--ra-text)]">
            {parsed.summary}
          </p>
        )}
        {parsed.symbols.length > 0 && (
          <ul data-testid="formula-symbols" className="list-disc space-y-1 pl-5 text-xs text-[var(--ra-text-secondary)]">
            {parsed.symbols.map((sym, idx) => (
              <li key={idx}>{sym}</li>
            ))}
          </ul>
        )}
        {parsed.steps.length > 0 && (
          <ol data-testid="formula-steps" className="list-decimal space-y-1 pl-5 text-[var(--ra-text-secondary)]">
            {parsed.steps.map((step, idx) => (
              <li key={idx} className="leading-snug">
                {step}
              </li>
            ))}
          </ol>
        )}
      </div>
    );
  }

  const parsed = parseExplainAnswer(answer);
  const cardTitle = getBackgroundCardTitle(language);

  return (
    <div className="space-y-2.5">
      {parsed.background.length > 0 && (
        <div
          dir="auto"
          data-testid="background-card"
          className="rounded-md border border-[var(--ra-bg-card-border)] bg-[var(--ra-bg-card-bg)] p-2.5 text-xs text-[var(--ra-bg-card-text)]"
        >
          <p className="mb-1 text-[11px] font-semibold tracking-wide text-[var(--ra-bg-card-title)] uppercase">
            {cardTitle}
          </p>
          <ul className="space-y-1">
            {parsed.background.map((item, idx) => (
              <li key={idx} className="leading-snug">
                {item.term ? (
                  <>
                    <span className="font-semibold text-[var(--ra-bg-card-title)]">
                      {item.term}:
                    </span>{' '}
                    <span>{item.text}</span>
                  </>
                ) : (
                  <span>{item.text}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {parsed.explanation && (
        <div
          dir="auto"
          data-testid="answer-text"
          className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--ra-text-secondary)]"
        >
          {parsed.explanation}
        </div>
      )}
    </div>
  );
}
