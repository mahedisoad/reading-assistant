import { splitHighlightSegments } from '../../shared/search';

interface HighlightedTextProps {
  text: string;
  tokens: readonly string[];
}

export function HighlightedText({ text, tokens }: HighlightedTextProps) {
  const segments = splitHighlightSegments(text, tokens);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.matched ? (
          <mark
            key={idx}
            data-testid="search-highlight"
            className="rounded bg-[var(--ra-highlight-bg)] px-0.5 text-[var(--ra-highlight-text)]"
          >
            {seg.text}
          </mark>
        ) : (
          <span key={idx}>{seg.text}</span>
        ),
      )}
    </>
  );
}
