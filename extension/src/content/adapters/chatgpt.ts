import { cleanText, collapseSidebarWithSelectors, findCurrentMessage } from './helpers';
import { SELECTORS } from './selectors';
import type { ChatMessage, CurrentMessageContext, PlatformAdapter, RestoreSidebar } from './types';

export const chatgptAdapter: PlatformAdapter = {
  matches: (url: string) =>
    url.includes('chatgpt.com') ||
    url.includes('chat.openai.com') ||
    url.includes('fake-chat.html') ||
    url.includes('long-chat.html') ||
    url.includes('bangla-chat.html'),

  getMessages: (): ChatMessage[] => {
    try {
      const elements = Array.from(document.querySelectorAll(SELECTORS.chatgpt.message));
      return elements
        .map((el): ChatMessage | null => {
          const roleAttr = el.getAttribute('data-message-author-role');
          if (roleAttr !== 'user' && roleAttr !== 'assistant') {
            return null;
          }
          const text = cleanText(el.textContent);
          if (!text) {
            return null;
          }
          return { role: roleAttr, text, el };
        })
        .filter((msg): msg is ChatMessage => msg !== null);
    } catch {
      return [];
    }
  },

  getCurrentMessage: (selection: Selection): CurrentMessageContext => {
    try {
      const messages = chatgptAdapter.getMessages();
      return findCurrentMessage(messages, selection, SELECTORS.chatgpt.message);
    } catch {
      return { assistantMsg: null, userPrompt: null, index: -1 };
    }
  },

  collapseSidebar: (): RestoreSidebar | null => {
    return collapseSidebarWithSelectors(
      SELECTORS.chatgpt.sidebarToggle,
      SELECTORS.chatgpt.sidebarContainer,
    );
  },
};
