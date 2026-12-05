import type { RuntimeMessage } from '../shared/messages';
import { getSystemPrefersDark, normalizeThemeMode, resolveTheme } from '../shared/theme';
import type { ActionMode, ThemeMode } from '../shared/types';
import { chatgptAdapter } from './adapters/chatgpt';
import { claudeAdapter } from './adapters/claude';
import { deepseekAdapter } from './adapters/deepseek';
import { geminiAdapter } from './adapters/gemini';
import type { PlatformAdapter, RestoreSidebar } from './adapters/types';
import { extractContext } from './extractor';
import { FloatingMenu } from './floating-menu';

const DEBOUNCE_MS = 150;
const MAX_SELECTION_LENGTH = 500;
const SCROLL_HIDE_THRESHOLD_PX = 24;

const ADAPTERS: ReadonlyArray<{ name: string; adapter: PlatformAdapter }> = [
  { name: 'chatgpt', adapter: chatgptAdapter },
  { name: 'gemini', adapter: geminiAdapter },
  { name: 'claude', adapter: claudeAdapter },
  { name: 'deepseek', adapter: deepseekAdapter },
];

let debounceTimer: number | undefined;
let activeSelectedText = '';
let openedScrollY = 0;
let restoreSidebarFn: RestoreSidebar | null = null;

function isEditableElement(node: Node | null): boolean {
  if (!node) {
    return false;
  }
  const el = node instanceof Element ? node : node.parentElement;
  if (!el) {
    return false;
  }
  return Boolean(
    el.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'),
  );
}

function getSelectionRect(selection: Selection): DOMRect | null {
  if (selection.rangeCount === 0) {
    return null;
  }
  const range = selection.getRangeAt(0);
  const rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    const rects = range.getClientRects();
    return rects.length > 0 ? rects[rects.length - 1] : null;
  }
  return rect;
}

const menu = new FloatingMenu({
  onSelectAction: (action: ActionMode) => {
    try {
      const selection = window.getSelection();
      const rawSelected = activeSelectedText || selection?.toString().trim() || '';
      const extracted = extractContext(selection, window.location.href, ADAPTERS);
      const selectedText = extracted.selectedTextOverride || rawSelected;
      menu.hide();
      if (!selectedText) {
        return;
      }

      if (typeof chrome === 'undefined' || !chrome.runtime?.id || !chrome.runtime?.sendMessage) {
        console.warn('[RA] Extension was reloaded. Refresh this page to reconnect Reading Assistant.');
        return;
      }

      const message: RuntimeMessage = {
        type: 'SELECTION_ACTION',
        payload: {
          action,
          selectedText,
          pageUrl: window.location.href,
          pageTitle: document.title,
          pageLang: document.documentElement.lang || undefined,
          kind: extracted.kind,
          codeLanguage: extracted.codeLanguage,
          latex: extracted.latex,
          context: extracted.context,
          userPrompt: extracted.userPrompt,
          conversationId: extracted.conversationId,
          currentMessageIndex: extracted.currentMessageIndex,
          earlierMessages: extracted.earlierMessages,
          hasUnloadedMessages: extracted.hasUnloadedMessages,
        },
      };

      chrome.runtime.sendMessage(message).catch((err: unknown) => {
        console.warn('[RA] Could not reach background worker:', err);
      });
    } catch (err) {
      console.error('[RA] error handling menu click:', err);
    }
  },
});

let currentThemeMode: ThemeMode = 'system';

function applyMenuTheme(): void {
  menu.setTheme(resolveTheme(currentThemeMode, getSystemPrefersDark()));
}

applyMenuTheme();

if (typeof chrome !== 'undefined' && chrome.storage?.local) {
  chrome.storage.local
    .get('settings')
    .then((result) => {
      const settings = result?.settings as { theme?: unknown } | undefined;
      currentThemeMode = normalizeThemeMode(settings?.theme);
      applyMenuTheme();
    })
    .catch(() => {
      // Fall back to system theme
    });
}

if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes.settings) return;
    const nextSettings = changes.settings.newValue as { theme?: unknown } | undefined;
    currentThemeMode = normalizeThemeMode(nextSettings?.theme);
    applyMenuTheme();
  });
}

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (currentThemeMode === 'system') {
      applyMenuTheme();
    }
  });
}

if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message: RuntimeMessage) => {
    try {
      if (message.type === 'COLLAPSE_SIDEBAR') {
        if (!restoreSidebarFn) {
          const matched = ADAPTERS.find((entry) => entry.adapter.matches(window.location.href));
          if (matched) {
            restoreSidebarFn = matched.adapter.collapseSidebar();
          }
        }
      } else if (message.type === 'RESTORE_SIDEBAR') {
        if (restoreSidebarFn) {
          const restore = restoreSidebarFn;
          restoreSidebarFn = null;
          restore();
        }
      }
    } catch {
      // Never throw into host page (Hard Rule 6).
    }
  });
}

function handleSelectionCheck(): void {
  try {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) {
      activeSelectedText = '';
      menu.hide();
      return;
    }

    if (isEditableElement(selection.anchorNode) || isEditableElement(selection.focusNode)) {
      activeSelectedText = '';
      menu.hide();
      return;
    }

    const text = selection.toString().trim();
    if (text.length === 0 || text.length > MAX_SELECTION_LENGTH) {
      activeSelectedText = '';
      menu.hide();
      return;
    }

    const rect = getSelectionRect(selection);
    if (!rect) {
      return;
    }

    activeSelectedText = text;
    openedScrollY = window.scrollY;
    menu.show(rect);
  } catch (err) {
    console.error('[RA] error checking selection:', err);
  }
}

function scheduleSelectionCheck(): void {
  if (debounceTimer !== undefined) {
    window.clearTimeout(debounceTimer);
  }
  debounceTimer = window.setTimeout(handleSelectionCheck, DEBOUNCE_MS);
}

document.addEventListener('mouseup', (event) => {
  try {
    if (menu.containsTarget(event.target)) {
      return;
    }
    scheduleSelectionCheck();
  } catch (err) {
    console.error('[RA] error in mouseup listener:', err);
  }
});

document.addEventListener('mousedown', (event) => {
  try {
    if (!menu.containsTarget(event.target) && menu.isVisible()) {
      menu.hide();
    }
  } catch (err) {
    console.error('[RA] error in mousedown listener:', err);
  }
});

document.addEventListener('keydown', (event) => {
  try {
    if (event.key === 'Escape' && menu.isVisible()) {
      menu.hide();
    }
  } catch (err) {
    console.error('[RA] error in keydown listener:', err);
  }
});

window.addEventListener(
  'scroll',
  () => {
    try {
      if (menu.isVisible() && Math.abs(window.scrollY - openedScrollY) > SCROLL_HIDE_THRESHOLD_PX) {
        menu.hide();
      }
    } catch (err) {
      console.error('[RA] error in scroll listener:', err);
    }
  },
  { passive: true },
);
