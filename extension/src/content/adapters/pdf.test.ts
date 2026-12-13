// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { cleanPdfText, extractPdfContext } from './pdf';

describe('PDF context adapter', () => {
  it('cleans hyphenated line breaks and extra whitespace', () => {
    const raw = 'Self-attention is a mech-\nanism that relates dif-\n  ferent positions.\n\n  It   works well.';
    expect(cleanPdfText(raw)).toBe(
      'Self-attention is a mechanism that relates different positions. It works well.',
    );
  });

  it('extracts surrounding page context and page number from PDF.js textLayer', () => {
    document.body.innerHTML = `
      <div data-ra-pdf-page="4">
        <div class="textLayer">
          <span style="top: 10px;">Neural networks learn repre-</span>
          <span style="top: 25px;">sentations from data.</span>
          <span style="top: 40px;">Attention mechanisms weigh tokens dynamically.</span>
        </div>
      </div>
    `;

    const spans = document.querySelectorAll('.textLayer span');
    const range = document.createRange();
    range.setStart(spans[0].firstChild as ChildNode, 21);
    range.setEnd(spans[1].firstChild as ChildNode, 9);

    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);

    const extracted = extractPdfContext(selection, 'Attention Is All You Need');
    expect(extracted).not.toBeNull();
    expect(extracted?.pageNumber).toBe(4);
    expect(extracted?.context).toContain('Title: Attention Is All You Need');
    expect(extracted?.context).toContain('Page: 4');
    expect(extracted?.context).toContain('representations from data.');
    expect(extracted?.context).toContain('Attention mechanisms weigh tokens dynamically.');
  });
});
