import { describe, expect, it } from 'vitest';
import {
  buildPdfViewerUrl,
  formatSourceDomain,
  getPdfFilenameFromUrl,
  isAttachmentDisposition,
  isKnownPdfRoute,
  isPdfContentType,
  isPdfExtensionUrl,
  isRedirectableUrl,
  isSuspiciousExtensionlessPdfUrl,
  parsePdfViewerUrl,
} from './pdf';

describe('PDF URL helpers', () => {
  it('builds and parses encoded viewer URLs', () => {
    const original = 'https://arxiv.org/pdf/1706.03762.pdf?download=1#page=3';
    const viewerUrl = buildPdfViewerUrl(
      original,
      (path) => `chrome-extension://abcdef123456/${path}`,
    );
    expect(viewerUrl).toBe(
      `chrome-extension://abcdef123456/src/pdf-viewer/viewer.html?file=${encodeURIComponent(original)}`,
    );
    expect(parsePdfViewerUrl(viewerUrl)).toBe(original);
  });

  it('parses unencoded viewer URLs produced by DNR regexSubstitution', () => {
    const original = 'https://example.com/papers/test.pdf?token=abc&v=2#page=5';
    const viewerUrl = `chrome-extension://abcdef123456/src/pdf-viewer/viewer.html?file=${original}`;
    expect(parsePdfViewerUrl(viewerUrl)).toBe(original);
  });

  it('rejects missing or unsafe file schemes in viewer URLs', () => {
    expect(parsePdfViewerUrl('chrome-extension://id/viewer.html')).toBeNull();
    expect(
      parsePdfViewerUrl('chrome-extension://id/viewer.html?file=javascript:alert(1)'),
    ).toBeNull();
    expect(
      parsePdfViewerUrl('chrome-extension://id/viewer.html?file=chrome://settings'),
    ).toBeNull();
  });

  it('detects .pdf URLs with query params, hash fragments, and file:// scheme', () => {
    expect(isPdfExtensionUrl('https://example.com/paper.pdf')).toBe(true);
    expect(isPdfExtensionUrl('https://example.com/PAPER.PDF?token=1#section')).toBe(true);
    expect(isPdfExtensionUrl('file:///C:/Users/demo/paper.pdf')).toBe(true);
    expect(isPdfExtensionUrl('https://example.com/article.html')).toBe(false);
    expect(isPdfExtensionUrl('chrome-extension://abc/viewer.html?file=a.pdf')).toBe(false);
  });

  it('detects known extensionless PDF routes', () => {
    expect(isKnownPdfRoute('https://arxiv.org/pdf/2301.00001')).toBe(true);
    expect(isKnownPdfRoute('https://arxiv.org/pdf/2301.00001v2?download=1')).toBe(true);
    expect(isKnownPdfRoute('https://openreview.net/pdf?id=abc123')).toBe(true);
    expect(isKnownPdfRoute('https://arxiv.org/abs/2301.00001')).toBe(false);
  });

  it('identifies suspicious extensionless URLs worth probing', () => {
    expect(isSuspiciousExtensionlessPdfUrl('https://example.org/download?file=123')).toBe(true);
    expect(isSuspiciousExtensionlessPdfUrl('https://example.org/paper/view/42')).toBe(true);
    expect(isSuspiciousExtensionlessPdfUrl('https://en.wikipedia.org/wiki/Transformer')).toBe(false);
    expect(isSuspiciousExtensionlessPdfUrl('https://example.org/page.html?pdf=1')).toBe(false);
  });

  it('checks Content-Type and Content-Disposition headers', () => {
    expect(isPdfContentType('application/pdf')).toBe(true);
    expect(isPdfContentType('application/pdf; charset=utf-8')).toBe(true);
    expect(isPdfContentType('text/html; charset=utf-8')).toBe(false);
    expect(isAttachmentDisposition('attachment; filename="paper.pdf"')).toBe(true);
    expect(isAttachmentDisposition('inline; filename="paper.pdf"')).toBe(false);
  });

  it('formats source domains including file:// URLs', () => {
    expect(formatSourceDomain('https://arxiv.org/pdf/2301.00001')).toBe('arxiv.org');
    expect(formatSourceDomain('file:///C:/Docs/paper.pdf')).toBe('local-file');
    expect(formatSourceDomain('manual-input')).toBe('manual-input');
  });

  it('extracts readable PDF filenames and validates redirectable schemes', () => {
    expect(getPdfFilenameFromUrl('https://example.com/my%20paper.pdf')).toBe('my paper.pdf');
    expect(isRedirectableUrl('https://example.com/a')).toBe(true);
    expect(isRedirectableUrl('file:///tmp/a.pdf')).toBe(true);
    expect(isRedirectableUrl('chrome-extension://abc/viewer.html')).toBe(false);
  });
});
