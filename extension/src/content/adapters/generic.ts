import type { ChatMessage, CurrentMessageContext, PlatformAdapter, RestoreSidebar } from './types';

export const genericAdapter: PlatformAdapter = {
  matches: () => true,
  getMessages: (): ChatMessage[] => [],
  getCurrentMessage: (): CurrentMessageContext => ({
    assistantMsg: null,
    userPrompt: null,
    index: -1,
  }),
  collapseSidebar: (): RestoreSidebar | null => null,
};

