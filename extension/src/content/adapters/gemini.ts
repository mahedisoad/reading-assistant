import { cleanText, collapseSidebarWithSelectors, findCurrentMessage } from './helpers';
import { SELECTORS } from './selectors';
import type { ChatMessage, CurrentMessageContext, PlatformAdapter, RestoreSidebar } from './types';

export const geminiAdapter: PlatformAdapter = {
  matches: (url: string) => url.includes('gemini.google.com'),

  getMessages: (): ChatMessage[] => {
    try {
      const elements = Array.from(document.querySelectorAll(SELECTORS.gemini.message));
      return elements
        .map((el): ChatMessage | null => {
          const isUser = el.tagName.toLowerCase() === SELECTORS.gemini.userTag;
          const text = cleanText(el.textContent);
          if (!text) {
            return null;
          }
          return { role: isUser ? 'user' : 'assistant', text, el };
        })
        .filter((msg): msg is ChatMessage => msg !== null);
    } catch {
      return [];
    }
  },

  getCurrentMessage: (selection: Selection): CurrentMessageContext => {
    try {
      const messages = geminiAdapter.getMessages();
      return findCurrentMessage(messages, selection, SELECTORS.gemini.message);
    } catch {
      return { assistantMsg: null, userPrompt: null, index: -1 };
    }
  },

  collapseSidebar: (): RestoreSidebar | null => {
    return collapseSidebarWithSelectors(
      SELECTORS.gemini.sidebarToggle,
      SELECTORS.gemini.sidebarContainer,
    );
  },
};
