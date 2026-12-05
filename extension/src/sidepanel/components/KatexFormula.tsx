import katex from 'katex';

interface KatexFormulaProps {
  latex: string;
  displayMode?: boolean;
}

export function KatexFormula({ latex, displayMode = false }: KatexFormulaProps) {
  let html: string | null = null;
  try {
    html = katex.renderToString(latex, {
      throwOnError: false,
      displayMode,
      strict: false,
    });
  } catch {
    html = null;
  }

  if (!html) {
    return (
      <code
        data-testid="katex-fallback"
        className="block overflow-x-auto rounded bg-[var(--ra-code-bg)] p-2 font-mono text-xs text-[var(--ra-code-text)]"
      >
        {latex}
      </code>
    );
  }

  return (
    <div
      data-testid="katex-rendered"
      className="overflow-x-auto py-1 text-[var(--ra-text)]"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
