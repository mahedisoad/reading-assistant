// Centralized DOM selectors for platform adapters (Hard Rule 6: selector strings live here only).
export const SELECTORS = {
  chatgpt: {
    message: '[data-message-author-role]',
    sidebarToggle:
      'button[data-testid="close-sidebar-button"], button[data-testid="open-sidebar-button"], button[aria-label*="sidebar" i]',
    sidebarContainer: 'nav[aria-label="Chat history"], #chat-sidebar, aside',
  },
  gemini: {
    message: 'user-query, model-response',
    userTag: 'user-query',
    sidebarToggle: 'button[aria-label*="main menu" i], button[aria-label*="sidebar" i]',
    sidebarContainer: 'bard-sidenav, side-navigation-content',
  },
  claude: {
    message:
      '[data-testid="user-message"], [data-testid="assistant-message"], .font-claude-message',
    userSelector: '[data-testid="user-message"]',
    sidebarToggle: 'button[aria-label*="sidebar" i], button[data-testid="sidebar-toggle"]',
    sidebarContainer: 'nav[aria-label*="chat" i], aside',
  },
  deepseek: {
    message: '.ds-message, [data-role="user"], [data-role="assistant"]',
    userSelector: '[data-role="user"]',
    sidebarToggle: 'button[aria-label*="sidebar" i]',
    sidebarContainer: 'aside, nav',
  },
  pdf: {
    page: '[data-ra-pdf-page]',
    textLayer: '.textLayer',
  },
  detection: {
    codeBlock: 'pre, code, [data-testid="code-block"], .code-block, code-block',
    codeChild: 'code',
    codeHeader: '.code-block-header, [data-testid="code-header"], figcaption',
    formulaContainer: '.katex, .katex-mathml, mjx-container, .MathJax, math, .mwe-math-element',
    katexAnnotation: 'annotation[encoding="application/x-tex"], annotation',
    wikiMathImg: 'img.mwe-math-fallback-image-inline, img.mwe-math-fallback-image-display, img[alt]',
    mathJaxScript: 'script[type^="math/tex"]',
  },
} as const;
