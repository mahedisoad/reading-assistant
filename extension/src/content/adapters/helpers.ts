import type { ChatMessage, CurrentMessageContext, RestoreSidebar } from './types';

export function cleanText(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

export function findCurrentMessage(
  messages: ChatMessage[],
  selection: Selection,
  messageSelector: string,
): CurrentMessageContext {
  if (selection.rangeCount === 0 || messages.length === 0) {
    return { assistantMsg: null, userPrompt: null, index: -1 };
  }

  const range = selection.getRangeAt(0);
  const ancestor = range.commonAncestorContainer;
  const baseEl = ancestor instanceof Element ? ancestor : ancestor.parentElement;
  const messageEl = baseEl?.closest(messageSelector) ?? null;

  if (!messageEl) {
    return { assistantMsg: null, userPrompt: null, index: -1 };
  }

  const index = messages.findIndex((m) => m.el === messageEl || m.el.contains(messageEl));
  if (index === -1) {
    return { assistantMsg: null, userPrompt: null, index: -1 };
  }

  const target = messages[index];
  if (target.role !== 'assistant') {
    return { assistantMsg: null, userPrompt: target, index };
  }

  let userPrompt: ChatMessage | null = null;
  for (let i = index - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'user') {
      userPrompt = messages[i];
      break;
    }
  }

  return { assistantMsg: target, userPrompt, index };
}

function isSidebarOpen(sidebarEl: Element): boolean {
  const expanded = sidebarEl.getAttribute('aria-expanded');
  if (expanded === 'false') {
    return false;
  }
  const style = window.getComputedStyle(sidebarEl);
  if (style.display === 'none' || style.visibility === 'hidden') {
    return false;
  }
  // In JSDOM getBoundingClientRect returns 0x0, so only treat zero width as closed if display/aria says so or width is explicitly 0 when layout exists.
  if (expanded === 'true') {
    return true;
  }
  const rect = sidebarEl.getBoundingClientRect();
  return rect.width > 0 || style.display !== 'none';
}

export function collapseSidebarWithSelectors(
  toggleSelector: string,
  sidebarSelector: string,
): RestoreSidebar | null {
  try {
    if (!toggleSelector || !sidebarSelector) {
      return null;
    }
    const sidebarEl = document.querySelector(sidebarSelector);
    const toggleBtn = document.querySelector(toggleSelector);
    if (!sidebarEl || !(toggleBtn instanceof HTMLElement)) {
      return null;
    }

    if (!isSidebarOpen(sidebarEl)) {
      return null;
    }

    toggleBtn.click();

    return () => {
      try {
        const currentBtn = document.querySelector(toggleSelector);
        const currentSidebar = document.querySelector(sidebarSelector);
        if (currentBtn instanceof HTMLElement && currentSidebar && !isSidebarOpen(currentSidebar)) {
          currentBtn.click();
        }
      } catch {
        // Silent restore failure per Hard Rule 6.
      }
    };
  } catch {
    return null;
  }
}
