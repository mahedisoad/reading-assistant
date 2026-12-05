// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { chatgptAdapter } from './chatgpt';
import { geminiAdapter } from './gemini';

describe('chatgptAdapter', () => {
  it('extracts current assistant message and nearest preceding user prompt', () => {
    document.body.innerHTML = `
      <aside id="chat-sidebar" aria-expanded="true"></aside>
      <button id="sidebar-toggle" aria-label="Close sidebar"></button>
      <div data-message-author-role="user">First user question</div>
      <div data-message-author-role="assistant"><p>First assistant answer about Transformer.</p></div>
      <div data-message-author-role="user">Second user question</div>
      <div data-message-author-role="assistant"><p>Second assistant answer.</p></div>
    `;

    const firstAssistantP = document.querySelectorAll('[data-message-author-role="assistant"] p')[0];
    const range = document.createRange();
    range.setStart(firstAssistantP.firstChild as ChildNode, 29);
    range.setEnd(firstAssistantP.firstChild as ChildNode, 40);

    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);

    const ctx = chatgptAdapter.getCurrentMessage(selection as Selection);
    expect(ctx.index).toBe(1);
    expect(ctx.assistantMsg?.text).toContain('First assistant answer about Transformer.');
    expect(ctx.userPrompt?.text).toBe('First user question');
  });

  it('collapses sidebar only when open and restores on callback', () => {
    document.body.innerHTML = `
      <aside id="chat-sidebar" aria-expanded="true"></aside>
      <button id="sidebar-toggle" aria-label="Toggle sidebar"></button>
    `;
    const sidebar = document.getElementById('chat-sidebar') as HTMLElement;
    const toggle = document.getElementById('sidebar-toggle') as HTMLButtonElement;
    let clicks = 0;
    toggle.addEventListener('click', () => {
      clicks += 1;
      const isExpanded = sidebar.getAttribute('aria-expanded') === 'true';
      sidebar.setAttribute('aria-expanded', String(!isExpanded));
    });

    const restore = chatgptAdapter.collapseSidebar();
    expect(clicks).toBe(1);
    expect(sidebar.getAttribute('aria-expanded')).toBe('false');
    expect(restore).not.toBeNull();

    restore?.();
    expect(clicks).toBe(2);
    expect(sidebar.getAttribute('aria-expanded')).toBe('true');

    // When already collapsed, collapseSidebar returns null and does not click.
    sidebar.setAttribute('aria-expanded', 'false');
    expect(chatgptAdapter.collapseSidebar()).toBeNull();
    expect(clicks).toBe(2);
  });
});

describe('geminiAdapter', () => {
  it('matches gemini.google.com and extracts user/assistant turns', () => {
    expect(geminiAdapter.matches('https://gemini.google.com/app/123')).toBe(true);
    document.body.innerHTML = `
      <user-query>Explain attention</user-query>
      <model-response><p>Attention weighs token relevance.</p></model-response>
    `;
    const p = document.querySelector('model-response p') as HTMLElement;
    const range = document.createRange();
    range.setStart(p.firstChild as ChildNode, 0);
    range.setEnd(p.firstChild as ChildNode, 9);

    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);

    const ctx = geminiAdapter.getCurrentMessage(selection as Selection);
    expect(ctx.assistantMsg?.text).toBe('Attention weighs token relevance.');
    expect(ctx.userPrompt?.text).toBe('Explain attention');
  });
});
