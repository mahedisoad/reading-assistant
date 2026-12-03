import type { ChatMessage, CurrentMessageContext, PlatformAdapter, RestoreSidebar } from './types';

export const geminiAdapter: PlatformAdapter = {
  matches: (url: string) => url.includes('gemini.google.com'),
  getMessages: (): ChatMessage[] => [],
  getCurrentMessage: (): CurrentMessageContext => ({
    assistantMsg: null,
    userPrompt: null,
    index: -1,
  }),
  collapseSidebar: (): RestoreSidebar | null => null,
};

