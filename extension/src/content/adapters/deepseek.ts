import { cleanText, collapseSidebarWithSelectors, findCurrentMessage } from './helpers';
import { SELECTORS } from './selectors';
import type { ChatMessage, CurrentMessageContext, PlatformAdapter, RestoreSidebar } from './types';

export const deepseekAdapter: PlatformAdapter = {
  matches: (url: string) => url.includes('chat.deepseek.com'),

  getMessages: (): ChatMessage[] => {
    try {
      const nodes = document.querySelectorAll(SELECTORS.deepseek.message);
      const messages: ChatMessage[] = [];
      for (const el of nodes) {
        const text = cleanText(el.textContent);
        if (!text) continue;
        const isUser = el.matches(SELECTORS.deepseek.userSelector);
        messages.push({ role: isUser ? 'user' : 'assistant', text, el });
      }
      return messages;
    } catch {
      return [];
    }
  },

  getCurrentMessage: (selection: Selection): CurrentMessageContext => {
    try {
      const messages = deepseekAdapter.getMessages();
      return findCurrentMessage(messages, selection, SELECTORS.deepseek.message);
    } catch {
      return { assistantMsg: null, userPrompt: null, index: -1 };
    }
  },

  collapseSidebar: (): RestoreSidebar | null =>
    collapseSidebarWithSelectors(
      SELECTORS.deepseek.sidebarToggle,
      SELECTORS.deepseek.sidebarContainer,
    ),
};
