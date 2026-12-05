// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { chatgptAdapter } from './adapters/chatgpt';
import {
  classifySelectionText,
  detectSelectionKind,
  extractCodeLanguage,
  extractContext,
  extractGenericContext,
  extractLatexFromElement,
  truncateAroundSelection,
} from './extractor';

describe('truncateAroundSelection', () => {
  it('returns full normalized text when under maxChars', () => {
    const out = truncateAroundSelection('  Hello   world  ', 'world', 1500);
    expect(out).toBe('Hello world');
  });

  it('keeps text centered around selection when exceeding maxChars', () => {
    const prefix = 'a'.repeat(1000);
    const target = 'TARGET_TERM';
    const suffix = 'b'.repeat(1000);
    const out = truncateAroundSelection(`${prefix} ${target} ${suffix}`, target, 1500);
    expect(out.length).toBe(1500);
    expect(out).toContain(target);
  });
});

describe('extractGenericContext', () => {
  it('includes page title, heading chain, and containing paragraph', () => {
    document.title = 'Continual Learning Guide';
    document.body.innerHTML = `
      <article>
        <h1>Neural Networks</h1>
        <h2>Forgetting</h2>
        <p id="target">Catastrophic forgetting occurs when new training overwrites old weights.</p>
      </article>
    `;

    const p = document.getElementById('target');
    const textNode = p?.firstChild;
    expect(textNode).toBeTruthy();

    const range = document.createRange();
    range.setStart(textNode as ChildNode, 0);
    range.setEnd(textNode as ChildNode, 23);

    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);

    const ctx = extractGenericContext(selection);
    expect(ctx).toContain('Title: Continual Learning Guide');
    expect(ctx).toContain('Section: Neural Networks > Forgetting');
    expect(ctx).toContain('Catastrophic forgetting occurs');
  });
});

describe('extractContext', () => {
  it('uses matching adapter and falls back to generic when adapter has no match', () => {
    document.title = 'Fallback Page';
    document.body.innerHTML = `<p id="p">Regular article paragraph about attention.</p>`;
    const p = document.getElementById('p');
    const range = document.createRange();
    range.setStart(p?.firstChild as ChildNode, 0);
    range.setEnd(p?.firstChild as ChildNode, 7);

    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);

    const out = extractContext(selection, 'https://example.com/article', [
      { name: 'chatgpt', adapter: chatgptAdapter },
    ]);
    expect(out.source).toBe('generic');
    expect(out.context).toContain('Title: Fallback Page');
    expect(out.context).toContain('Regular article paragraph');
  });
});

describe('code and formula detection', () => {
  it('classifies plain text, code, and formula heuristics', () => {
    expect(classifySelectionText('Catastrophic forgetting in neural networks')).toBe('text');
    expect(classifySelectionText('def add(a, b):\n    return a + b')).toBe('code');
    expect(classifySelectionText('f(x) = \\sum_{i=1}^n x_i^2')).toBe('formula');
  });

  it('extracts code language and LaTeX from KaTeX, Wikipedia img alt, and MathML', () => {
    document.body.innerHTML = `
      <pre id="p"><code class="language-python">def f(x):\n    return x</code></pre>
      <span class="katex" id="k"><math><annotation encoding="application/x-tex">\\alpha + \\beta</annotation></math><span class="katex-html">α+β</span></span>
      <span class="mwe-math-element" id="w"><img class="mwe-math-fallback-image-inline" alt="E = mc^2" /></span>
    `;

    expect(extractCodeLanguage(document.getElementById('p') as Element)).toBe('python');
    expect(extractLatexFromElement(document.getElementById('k') as Element)).toBe('\\alpha + \\beta');
    expect(extractLatexFromElement(document.getElementById('w') as Element)).toBe('E = mc^2');

    const codeEl = document.querySelector('#p code') as Element;
    const range = document.createRange();
    range.selectNodeContents(codeEl);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    const detected = detectSelectionKind(sel);
    expect(detected.kind).toBe('code');
    expect(detected.codeLanguage).toBe('python');
  });
});
