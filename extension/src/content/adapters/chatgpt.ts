import type { ChatMessage, CurrentMessageContext, PlatformAdapter, RestoreSidebar } from './types';

export const chatgptAdapter: PlatformAdapter = {
  matches: (url: string) => url.includes('chatgpt.com') || url.includes('chat.openai.com'),
  getMessages: (): ChatMessage[] => [],
  getCurrentMessage: (): CurrentMessageContext => ({
    assistantMsg: null,
    userPrompt: null,
    index: -1,
  }),
  collapseSidebar: (): RestoreSidebar | null => null,
};

