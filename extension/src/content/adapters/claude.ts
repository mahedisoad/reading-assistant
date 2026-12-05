import { cleanText, collapseSidebarWithSelectors, findCurrentMessage } from './helpers';
import { SELECTORS } from './selectors';
import type { ChatMessage, CurrentMessageContext, PlatformAdapter, RestoreSidebar } from './types';

export const claudeAdapter: PlatformAdapter = {
  matches: (url: string) => url.includes('claude.ai'),

  getMessages: (): ChatMessage[] => {
    try {
      const nodes = document.querySelectorAll(SELECTORS.claude.message);
      const messages: ChatMessage[] = [];
      for (const el of nodes) {
        const text = cleanText(el.textContent);
        if (!text) continue;
        const isUser = el.matches(SELECTORS.claude.userSelector);
        messages.push({ role: isUser ? 'user' : 'assistant', text, el });
      }
      return messages;
    } catch {
      return [];
    }
  },

  getCurrentMessage: (selection: Selection): CurrentMessageContext => {
    try {
      const messages = claudeAdapter.getMessages();
      return findCurrentMessage(messages, selection, SELECTORS.claude.message);
    } catch {
      return { assistantMsg: null, userPrompt: null, index: -1 };
    }
  },

  collapseSidebar: (): RestoreSidebar | null =>
    collapseSidebarWithSelectors(SELECTORS.claude.sidebarToggle, SELECTORS.claude.sidebarContainer),
};
