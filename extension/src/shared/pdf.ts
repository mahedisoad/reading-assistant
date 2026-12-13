export const PDF_VIEWER_PATH = 'src/pdf-viewer/viewer.html';

const NON_PDF_EXTENSIONS = new Set([
  'html',
  'htm',
  'xhtml',
  'php',
  'asp',
  'aspx',
  'jsp',
  'js',
  'mjs',
  'css',
  'json',
  'xml',
  'txt',
  'md',
  'csv',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'ico',
  'woff',
  'woff2',
  'ttf',
  'otf',
  'mp3',
  'mp4',
  'webm',
  'wav',
  'zip',
  'tar',
  'gz',
  'rar',
  '7z',
  'exe',
  'dmg',
]);

const KNOWN_PDF_ROUTE_PATTERNS: readonly RegExp[] = [
  /^https?:\/\/(?:www\.)?arxiv\.org\/pdf\/[^?#]+/i,
  /^https?:\/\/(?:www\.)?openreview\.net\/pdf(?:[?#]|$)/i,
  /^https?:\/\/dl\.acm\.org\/doi\/pdf\/[^?#]+/i,
  /^https?:\/\/proceedings\.mlr\.press\/[^?#]+\/[^?#]+\.pdf/i,
];

const SUSPICIOUS_PDF_HINT_RE =
  /(?:^|[/_\-?&=.])(pdf|download|paper|document|doc|article|manuscript|preprint|fulltext|attachment|export)(?:$|[/_\-?&=.\d])/i;

/**
 * Builds the extension PDF viewer URL for a given original PDF URL.
 */
export function buildPdfViewerUrl(
  fileUrl: string,
  getExtensionUrl: (path: string) => string = (path) =>
    typeof chrome !== 'undefined' && chrome.runtime?.getURL
      ? chrome.runtime.getURL(path)
      : path,
): string {
  const base = getExtensionUrl(PDF_VIEWER_PATH);
  const separator = base.includes('?') ? '&' : '?';
  return `${base}${separator}file=${encodeURIComponent(fileUrl)}`;
}

/**
 * Extracts and validates the original PDF URL from a viewer URL.
 * Returns null if the parameter is missing, invalid, or unsafe.
 */
export function parsePdfViewerUrl(viewerUrl: string): string | null {
  try {
    const parsed = new URL(viewerUrl);
    const marker = '?file=';
    const markerIdx = viewerUrl.indexOf(marker);
    let rawFile: string | null = null;

    if (markerIdx !== -1) {
      const tail = viewerUrl.slice(markerIdx + marker.length);
      if (/^(?:https?|file):\/\//i.test(tail)) {
        // Unencoded URL produced by declarativeNetRequest regexSubstitution.
        rawFile = tail;
      }
    }

    if (!rawFile) {
      rawFile = parsed.searchParams.get('file');
    }
    if (!rawFile) {
      return null;
    }

    const target = new URL(rawFile);
    if (
      target.protocol !== 'http:' &&
      target.protocol !== 'https:' &&
      target.protocol !== 'file:'
    ) {
      return null;
    }
    return target.href;
  } catch {
    return null;
  }
}

/**
 * Returns true if the URL is a top-level http(s) or file URL eligible for PDF handling
 * (excluding extension pages, chrome://, blob:, data:, etc.).
 */
export function isRedirectableUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.protocol !== 'http:' &&
      parsed.protocol !== 'https:' &&
      parsed.protocol !== 'file:'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns true if the URL pathname ends with `.pdf` (case-insensitive),
 * regardless of query string or hash fragment.
 */
export function isPdfExtensionUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (!isRedirectableUrl(rawUrl)) {
      return false;
    }
    return /\.pdf$/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

/**
 * Returns true if the URL matches a well-known extensionless PDF route (e.g. arxiv.org/pdf/...).
 */
export function isKnownPdfRoute(rawUrl: string): boolean {
  if (!isRedirectableUrl(rawUrl)) {
    return false;
  }
  return KNOWN_PDF_ROUTE_PATTERNS.some((pattern) => pattern.test(rawUrl));
}

/**
 * Returns true if an http(s) URL without a `.pdf` extension looks like it might serve a PDF
 * and is worth probing with a lightweight HEAD / ranged GET request.
 */
export function isSuspiciousExtensionlessPdfUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (isPdfExtensionUrl(rawUrl) || isKnownPdfRoute(rawUrl)) {
      return false;
    }
    const extMatch = parsed.pathname.match(/\.([a-z0-9]{1,8})$/i);
    if (extMatch && NON_PDF_EXTENSIONS.has(extMatch[1].toLowerCase())) {
      return false;
    }
    const pathAndQuery = `${parsed.pathname}${parsed.search}`;
    return SUSPICIOUS_PDF_HINT_RE.test(pathAndQuery);
  } catch {
    return false;
  }
}

/**
 * Checks whether a Content-Type header indicates a PDF response.
 */
export function isPdfContentType(contentType: string | null | undefined): boolean {
  if (!contentType) {
    return false;
  }
  const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  return mime === 'application/pdf' || mime === 'application/x-pdf';
}

/**
 * Checks whether a Content-Disposition header forces a file download (`attachment`).
 */
export function isAttachmentDisposition(contentDisposition: string | null | undefined): boolean {
  if (!contentDisposition) {
    return false;
  }
  return /^\s*attachment\b/i.test(contentDisposition);
}

/**
 * Formats a URL into a display domain for History / Saved terms.
 * Handles `file://` URLs cleanly as `local-file`.
 */
export function formatSourceDomain(pageUrl: string): string {
  if (!pageUrl || pageUrl === 'manual-input') {
    return 'manual-input';
  }
  try {
    const parsed = new URL(pageUrl);
    if (parsed.protocol === 'file:') {
      return 'local-file';
    }
    return parsed.hostname || 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Extracts a readable filename from a PDF URL for fallback document titles.
 */
export function getPdfFilenameFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1];
    if (last) {
      return decodeURIComponent(last);
    }
  } catch {
    // Fall through
  }
  return 'PDF Document';
}
