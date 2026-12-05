// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

describe('content script invalidated context guard', () => {
  it('does not throw or log [RA] error when chrome.runtime is undefined', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    // Ensure global chrome is undefined (invalidated extension context).
    vi.stubGlobal('chrome', undefined);
    await import('./index');

    document.body.innerHTML = '<p id="p">Lifelong learning is ongoing self-motivated learning.</p>';
    const p = document.getElementById('p') as HTMLElement;
    const range = document.createRange();
    range.setStart(p.firstChild as ChildNode, 0);
    range.setEnd(p.firstChild as ChildNode, 17);
    Object.defineProperty(range, 'getBoundingClientRect', {
      value: () => ({
        width: 100,
        height: 20,
        top: 10,
        bottom: 30,
        left: 10,
        right: 110,
        x: 10,
        y: 10,
        toJSON: () => ({}),
      }),
    });

    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);

    vi.useFakeTimers();
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    vi.advanceTimersByTime(200);
    vi.useRealTimers();

    const host = document.getElementById('ra-floating-menu-host');
    const explainBtn = host?.shadowRoot?.querySelector('button[data-action="explain"]');
    expect(explainBtn).toBeInstanceOf(HTMLButtonElement);

    (explainBtn as HTMLButtonElement).click();

    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      '[RA] Extension was reloaded. Refresh this page to reconnect Reading Assistant.',
    );

    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
});
