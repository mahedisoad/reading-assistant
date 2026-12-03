export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  el: Element;
}

export interface CurrentMessageContext {
  assistantMsg: ChatMessage | null;
  userPrompt: ChatMessage | null;
  index: number;
}

export type RestoreSidebar = () => void;

export interface PlatformAdapter {
  matches(url: string): boolean;
  getMessages(): ChatMessage[];
  getCurrentMessage(selection: Selection): CurrentMessageContext;
  collapseSidebar(): RestoreSidebar | null;
}

