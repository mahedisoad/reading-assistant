import type { ChatMessage, CurrentMessageContext, PlatformAdapter, RestoreSidebar } from './types';

export const claudeAdapter: PlatformAdapter = {
  matches: (url: string) => url.includes('claude.ai'),
  getMessages: (): ChatMessage[] => [],
  getCurrentMessage: (): CurrentMessageContext => ({
    assistantMsg: null,
    userPrompt: null,
    index: -1,
  }),
  collapseSidebar: (): RestoreSidebar | null => null,
};

