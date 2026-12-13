import type { RuntimeMessage } from '../shared/messages';
import { getSystemPrefersDark, normalizeThemeMode, resolveTheme } from '../shared/theme';
import type { ActionMode, ThemeMode } from '../shared/types';
import type { PlatformAdapter } from './adapters/types';
import { extractContext } from './extractor';
import { FloatingMenu } from './floating-menu';

const DEBOUNCE_MS = 150;
const MAX_SELECTION_LENGTH = 500;
const SCROLL_HIDE_THRESHOLD_PX = 24;

export interface SelectionControllerOptions {
  adapters?: ReadonlyArray<{ name: string; adapter: PlatformAdapter }>;
  getPageUrl?: () => string;
  getPageTitle?: () => string;
  scrollContainer?: HTMLElement | null;
  onBeforeSendAction?: () => void;
}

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

export function initSelectionController(options: SelectionControllerOptions = {}): () => void {
  const adapters = options.adapters ?? [];
  let debounceTimer: number | undefined;
  let activeSelectedText = '';
  let openedScrollY = 0;
  let currentThemeMode: ThemeMode = 'system';

  const getScrollPos = (): number =>
    options.scrollContainer ? options.scrollContainer.scrollTop : window.scrollY;

  const menu = new FloatingMenu({
    onSelectAction: (action: ActionMode) => {
      try {
        const selection = window.getSelection();
        const rawSelected = activeSelectedText || selection?.toString().trim() || '';
        const pageUrl = options.getPageUrl ? options.getPageUrl() : window.location.href;
        const baseTitle = options.getPageTitle ? options.getPageTitle() : document.title;
        const extracted = extractContext(selection, pageUrl, adapters, {
          pdfTitle: baseTitle,
        });
        const selectedText = extracted.selectedTextOverride || rawSelected;
        menu.hide();
        if (!selectedText) {
          return;
        }

        if (typeof chrome === 'undefined' || !chrome.runtime?.id || !chrome.runtime?.sendMessage) {
          console.warn(
            '[RA] Extension was reloaded. Refresh this page to reconnect Reading Assistant.',
          );
          return;
        }

        options.onBeforeSendAction?.();

        const pageTitle =
          extracted.pageNumber !== undefined && baseTitle
            ? `${baseTitle} — p. ${extracted.pageNumber}`
            : baseTitle;

        const message: RuntimeMessage = {
          type: 'SELECTION_ACTION',
          payload: {
            action,
            selectedText,
            pageUrl,
            pageTitle,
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

  const applyMenuTheme = (): void => {
    menu.setTheme(resolveTheme(currentThemeMode, getSystemPrefersDark()));
  };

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

  const onStorageChanged = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ): void => {
    if (areaName !== 'local' || !changes.settings) return;
    const nextSettings = changes.settings.newValue as { theme?: unknown } | undefined;
    currentThemeMode = normalizeThemeMode(nextSettings?.theme);
    applyMenuTheme();
  };

  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener(onStorageChanged);
  }

  const mediaQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
  const onSystemThemeChange = (): void => {
    if (currentThemeMode === 'system') {
      applyMenuTheme();
    }
  };
  mediaQuery?.addEventListener('change', onSystemThemeChange);

  const handleSelectionCheck = (): void => {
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
      openedScrollY = getScrollPos();
      menu.show(rect);
    } catch (err) {
      console.error('[RA] error checking selection:', err);
    }
  };

  const scheduleSelectionCheck = (): void => {
    if (debounceTimer !== undefined) {
      window.clearTimeout(debounceTimer);
    }
    debounceTimer = window.setTimeout(handleSelectionCheck, DEBOUNCE_MS);
  };

  const onMouseUp = (event: MouseEvent): void => {
    try {
      if (menu.containsTarget(event.target)) {
        return;
      }
      scheduleSelectionCheck();
    } catch (err) {
      console.error('[RA] error in mouseup listener:', err);
    }
  };

  const onMouseDown = (event: MouseEvent): void => {
    try {
      if (!menu.containsTarget(event.target) && menu.isVisible()) {
        menu.hide();
      }
    } catch (err) {
      console.error('[RA] error in mousedown listener:', err);
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    try {
      if (event.key === 'Escape' && menu.isVisible()) {
        menu.hide();
      }
    } catch (err) {
      console.error('[RA] error in keydown listener:', err);
    }
  };

  const onScroll = (): void => {
    try {
      if (menu.isVisible() && Math.abs(getScrollPos() - openedScrollY) > SCROLL_HIDE_THRESHOLD_PX) {
        menu.hide();
      }
    } catch (err) {
      console.error('[RA] error in scroll listener:', err);
    }
  };

  document.addEventListener('mouseup', onMouseUp);
  document.addEventListener('mousedown', onMouseDown);
  document.addEventListener('keydown', onKeyDown);
  const scrollTarget: HTMLElement | Window = options.scrollContainer ?? window;
  scrollTarget.addEventListener('scroll', onScroll, { passive: true });

  return () => {
    if (debounceTimer !== undefined) {
      window.clearTimeout(debounceTimer);
    }
    menu.hide();
    document.removeEventListener('mouseup', onMouseUp);
    document.removeEventListener('mousedown', onMouseDown);
    document.removeEventListener('keydown', onKeyDown);
    scrollTarget.removeEventListener('scroll', onScroll);
    mediaQuery?.removeEventListener('change', onSystemThemeChange);
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.removeListener(onStorageChanged);
    }
  };
}
