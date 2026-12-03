import type { ChatMessage, CurrentMessageContext, PlatformAdapter, RestoreSidebar } from './types';

export const deepseekAdapter: PlatformAdapter = {
  matches: (url: string) => url.includes('chat.deepseek.com'),
  getMessages: (): ChatMessage[] => [],
  getCurrentMessage: (): CurrentMessageContext => ({
    assistantMsg: null,
    userPrompt: null,
    index: -1,
  }),
  collapseSidebar: (): RestoreSidebar | null => null,
};

