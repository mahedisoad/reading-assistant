// Centralized DOM selectors for platform adapters (Rule 6: selector strings live here only).
export const SELECTORS = {
  chatgpt: {
    message: '[data-message-author-role]',
    sidebarToggle: 'button[aria-label*="sidebar" i]',
  },
  gemini: {
    message: '',
    sidebarToggle: '',
  },
  claude: {
    message: '',
    sidebarToggle: '',
  },
  deepseek: {
    message: '',
    sidebarToggle: '',
  },
} as const;

