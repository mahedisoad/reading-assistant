import {
  PANEL_PORT_NAME,
  SESSION_STORAGE_KEY,
  type RuntimeMessage,
} from '../shared/messages';
import { enableTabBypass, initPdfRedirect } from './pdf-redirect';

let lastSourceTabId: number | null = null;
let activePanelCount = 0;

async function resolveTargetTabId(): Promise<number | null> {
  if (lastSourceTabId !== null) {
    return lastSourceTabId;
  }
  try {
    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const webTab = tabs.find((t) => t.id !== undefined && !t.url?.startsWith('chrome-extension://'));
    return webTab?.id ?? null;
  } catch {
    return null;
  }
}

function sendTabMessage(tabId: number | null, message: RuntimeMessage): void {
  if (tabId === null) {
    return;
  }
  chrome.tabs.sendMessage(tabId, message).catch(() => {
    // Content script may not be present on restricted pages (chrome://, etc.).
  });
}

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error: unknown) => {
    console.warn('[RA] setPanelBehavior warning:', error);
  });

initPdfRedirect();

chrome.action.onClicked.addListener((tab) => {
  if (tab.id !== undefined) {
    lastSourceTabId = tab.id;
  }
  if (tab.windowId !== undefined) {
    chrome.sidePanel.open({ windowId: tab.windowId }).catch((error: unknown) => {
      console.warn('[RA] sidePanel.open onClicked warning:', error);
    });
  }
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PANEL_PORT_NAME) {
    return;
  }

  activePanelCount += 1;
  let connectedTabId: number | null = null;
  void resolveTargetTabId().then((tabId) => {
    connectedTabId = tabId;
    sendTabMessage(connectedTabId, { type: 'COLLAPSE_SIDEBAR' });
  });

  port.onDisconnect.addListener(() => {
    activePanelCount = Math.max(0, activePanelCount - 1);
    sendTabMessage(connectedTabId ?? lastSourceTabId, { type: 'RESTORE_SIDEBAR' });
  });
});

chrome.runtime.onMessage.addListener((message: RuntimeMessage, sender, sendResponse) => {
  if (message.type === 'SELECTION_ACTION') {
    if (sender.tab?.id !== undefined) {
      lastSourceTabId = sender.tab.id;
    }

    const windowId = sender.tab?.windowId;
    if (windowId !== undefined && activePanelCount === 0) {
      // Must be called synchronously inside the user-gesture message handler.
      chrome.sidePanel.open({ windowId }).catch((error: unknown) => {
        console.warn('[RA] sidePanel.open warning:', error);
      });
    }

    const enrichedPayload = {
      ...message.payload,
      isIncognito: sender.tab?.incognito ?? false,
    };

    chrome.storage.session
      .set({ [SESSION_STORAGE_KEY]: enrichedPayload })
      .then(() => {
        chrome.runtime
          .sendMessage({ type: 'SELECTION_UPDATED', payload: enrichedPayload } satisfies RuntimeMessage)
          .catch(() => {
            // Side panel may not be mounted yet; it will read from chrome.storage.session on load.
          });
        sendResponse({ ok: true });
      })
      .catch((error: unknown) => {
        console.error('[RA] error storing selection payload:', error);
        sendResponse({ ok: false });
      });

    return true;
  }

  if (message.type === 'OPEN_ORIGINAL_PDF') {
    const tabId = sender.tab?.id;
    if (tabId !== undefined) {
      void enableTabBypass(tabId, message.url)
        .then(() => chrome.tabs.update(tabId, { url: message.url }))
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }
    sendResponse({ ok: false });
    return false;
  }

  return false;
});
