import {
  buildPdfViewerUrl,
  isAttachmentDisposition,
  isKnownPdfRoute,
  isPdfContentType,
  isPdfExtensionUrl,
  isRedirectableUrl,
  isSuspiciousExtensionlessPdfUrl,
  PDF_VIEWER_PATH,
} from '../shared/pdf';
import { getSettings } from '../shared/storage';

const DNR_RULE_IDS = [1001, 1002, 1003, 1004] as const;
const BYPASS_RULE_ID_BASE = 9000;
const BYPASS_TTL_MS = 60_000;
const PROBE_TIMEOUT_MS = 3000;

interface BypassEntry {
  url: string;
  expiresAt: number;
}

const bypassByTab = new Map<number, BypassEntry>();
let redirectEnabled = true;

function getBypassRuleId(tabId: number): number {
  return BYPASS_RULE_ID_BASE + (Math.abs(tabId) % 900);
}

function normalizeUrlWithoutHash(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    u.hash = '';
    return u.href;
  } catch {
    return rawUrl.split('#')[0] ?? rawUrl;
  }
}

export function buildPdfDnrRules(viewerBaseUrl: string): chrome.declarativeNetRequest.Rule[] {
  const substitution = `${viewerBaseUrl}?file=\\0`;
  return [
    {
      id: 1001,
      priority: 1,
      action: {
        type: 'redirect' as chrome.declarativeNetRequest.RuleActionType,
        redirect: { regexSubstitution: substitution },
      },
      condition: {
        regexFilter: '^https?://[^?#]+\\.pdf(?:[?#].*)?$',
        isUrlFilterCaseSensitive: false,
        resourceTypes: ['main_frame' as chrome.declarativeNetRequest.ResourceType],
      },
    },
    {
      id: 1002,
      priority: 1,
      action: {
        type: 'redirect' as chrome.declarativeNetRequest.RuleActionType,
        redirect: { regexSubstitution: substitution },
      },
      condition: {
        regexFilter: '^https?://(?:www\\.)?arxiv\\.org/pdf/[^?#]+(?:[?#].*)?$',
        isUrlFilterCaseSensitive: false,
        resourceTypes: ['main_frame' as chrome.declarativeNetRequest.ResourceType],
      },
    },
    {
      id: 1003,
      priority: 1,
      action: {
        type: 'redirect' as chrome.declarativeNetRequest.RuleActionType,
        redirect: { regexSubstitution: substitution },
      },
      condition: {
        regexFilter: '^https?://(?:www\\.)?openreview\\.net/pdf(?:[?#].*)?$',
        isUrlFilterCaseSensitive: false,
        resourceTypes: ['main_frame' as chrome.declarativeNetRequest.ResourceType],
      },
    },
    {
      id: 1004,
      priority: 1,
      action: {
        type: 'redirect' as chrome.declarativeNetRequest.RuleActionType,
        redirect: { regexSubstitution: substitution },
      },
      condition: {
        regexFilter: '^https?://dl\\.acm\\.org/doi/pdf/[^?#]+(?:[?#].*)?$',
        isUrlFilterCaseSensitive: false,
        resourceTypes: ['main_frame' as chrome.declarativeNetRequest.ResourceType],
      },
    },
  ];
}

export async function syncPdfRedirectRules(enabled: boolean): Promise<void> {
  redirectEnabled = enabled;
  if (!chrome.declarativeNetRequest?.updateDynamicRules) {
    return;
  }

  try {
    if (!enabled) {
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [...DNR_RULE_IDS],
      });
      return;
    }

    const viewerBaseUrl = chrome.runtime.getURL(PDF_VIEWER_PATH);
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [...DNR_RULE_IDS],
      addRules: buildPdfDnrRules(viewerBaseUrl),
    });
  } catch (err) {
    console.warn('[RA] Failed to sync PDF DNR rules:', err);
  }
}

export async function enableTabBypass(tabId: number, originalUrl: string): Promise<void> {
  const normalized = normalizeUrlWithoutHash(originalUrl);
  bypassByTab.set(tabId, {
    url: normalized,
    expiresAt: Date.now() + BYPASS_TTL_MS,
  });

  if (chrome.declarativeNetRequest?.updateSessionRules) {
    const ruleId = getBypassRuleId(tabId);
    try {
      await chrome.declarativeNetRequest.updateSessionRules({
        removeRuleIds: [ruleId],
        addRules: [
          {
            id: ruleId,
            priority: 10,
            action: { type: 'allow' as chrome.declarativeNetRequest.RuleActionType },
            condition: {
              tabIds: [tabId],
              urlFilter: normalized,
              resourceTypes: ['main_frame' as chrome.declarativeNetRequest.ResourceType],
            },
          },
        ],
      });
    } catch (err) {
      console.warn('[RA] Failed to add bypass session rule:', err);
    }
  }
}

async function clearTabBypass(tabId: number): Promise<void> {
  bypassByTab.delete(tabId);
  if (chrome.declarativeNetRequest?.updateSessionRules) {
    try {
      await chrome.declarativeNetRequest.updateSessionRules({
        removeRuleIds: [getBypassRuleId(tabId)],
      });
    } catch {
      // Ignore cleanup errors
    }
  }
}

function isTabBypassed(tabId: number, url: string): boolean {
  const entry = bypassByTab.get(tabId);
  if (!entry) {
    return false;
  }
  if (Date.now() > entry.expiresAt) {
    void clearTabBypass(tabId);
    return false;
  }
  return entry.url === normalizeUrlWithoutHash(url);
}

async function probeUrlIsInlinePdf(url: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    let response = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
    });

    if (response.status === 405 || response.status === 501) {
      response = await fetch(url, {
        method: 'GET',
        headers: { Range: 'bytes=0-0' },
        redirect: 'follow',
        signal: controller.signal,
      });
    }

    if (!response.ok) {
      return false;
    }

    const disposition = response.headers.get('content-disposition');
    if (isAttachmentDisposition(disposition)) {
      return false;
    }

    const contentType = response.headers.get('content-type');
    return isPdfContentType(contentType);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function handleMainFrameNavigation(tabId: number, url: string): Promise<void> {
  if (!redirectEnabled || tabId < 0 || !isRedirectableUrl(url)) {
    return;
  }

  if (isTabBypassed(tabId, url)) {
    return;
  }

  // Clear stale bypass once the tab navigates to a different URL.
  if (bypassByTab.has(tabId)) {
    await clearTabBypass(tabId);
  }

  if (url.startsWith('file://') && isPdfExtensionUrl(url)) {
    await chrome.tabs.update(tabId, { url: buildPdfViewerUrl(url) }).catch(() => {});
    return;
  }

  // Fallback for http(s) URLs that DNR might not have caught (e.g. redirects or extensionless PDFs).
  if (isPdfExtensionUrl(url) || isKnownPdfRoute(url)) {
    await chrome.tabs.update(tabId, { url: buildPdfViewerUrl(url) }).catch(() => {});
    return;
  }

  if (isSuspiciousExtensionlessPdfUrl(url)) {
    const isPdf = await probeUrlIsInlinePdf(url);
    if (isPdf && redirectEnabled && !isTabBypassed(tabId, url)) {
      await chrome.tabs.update(tabId, { url: buildPdfViewerUrl(url) }).catch(() => {});
    }
  }
}

export function initPdfRedirect(): void {
  void getSettings()
    .then((settings) => syncPdfRedirectRules(settings.openPdfsInViewer ?? true))
    .catch((err: unknown) => {
      console.warn('[RA] Failed to read initial PDF redirect setting:', err);
    });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes.settings) {
      return;
    }
    const next = changes.settings.newValue as { openPdfsInViewer?: boolean } | undefined;
    const enabled = next?.openPdfsInViewer ?? true;
    void syncPdfRedirectRules(enabled);
  });

  if (chrome.webNavigation?.onCommitted) {
    chrome.webNavigation.onCommitted.addListener((details) => {
      if (details.frameId !== 0) {
        return;
      }
      void handleMainFrameNavigation(details.tabId, details.url);
    });
  }

  chrome.tabs.onRemoved.addListener((tabId) => {
    if (bypassByTab.has(tabId)) {
      void clearTabBypass(tabId);
    }
  });
}
