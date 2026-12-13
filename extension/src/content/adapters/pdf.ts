import { SELECTORS } from './selectors';

const MAX_PDF_CONTEXT_CHARS = 1800;

export interface PdfExtractedContext {
  context: string;
  selectedTextClean: string;
  pageNumber?: number;
}

/**
 * Cleans common PDF text-layer artifacts:
 * - Joins words broken by end-of-line hyphens (e.g. "trans-\nformer" -> "transformer")
 * - Replaces line breaks with spaces while collapsing extra whitespace
 */
export function cleanPdfText(raw: string): string {
  if (!raw) {
    return '';
  }
  return raw
    .replace(/\u00ad/g, '')
    .replace(/([A-Za-zÀ-ÖØ-öø-ÿ])-\s*\r?\n\s*([A-Za-zÀ-ÖØ-öø-ÿ])/g, '$1$2')
    .replace(/\r?\n+/g, ' ')
    .replace(/[ \t\f\v]+/g, ' ')
    .trim();
}

/**
 * Joins text spans from a PDF.js `.textLayer` element in reading order,
 * preserving line breaks where `top` position changes so hyphenation cleanup works.
 */
export function extractTextLayerContent(textLayerEl: Element): string {
  const spans = Array.from(textLayerEl.querySelectorAll('span'));
  if (spans.length === 0) {
    return cleanPdfText(textLayerEl.textContent ?? '');
  }

  const lines: string[] = [];
  let currentLine = '';
  let lastTop: string | null = null;

  for (const span of spans) {
    const piece = span.textContent ?? '';
    if (!piece) {
      continue;
    }
    const top = (span as HTMLElement).style?.top ?? '';
    if (lastTop !== null && top && top !== lastTop && currentLine) {
      lines.push(currentLine);
      currentLine = piece;
    } else {
      currentLine += currentLine && !currentLine.endsWith(' ') && !piece.startsWith(' ') ? ` ${piece}` : piece;
    }
    if (top) {
      lastTop = top;
    }
  }
  if (currentLine) {
    lines.push(currentLine);
  }

  return cleanPdfText(lines.join('\n'));
}

function truncateAroundNeedle(text: string, needle: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  const idx = needle ? text.toLowerCase().indexOf(needle.toLowerCase()) : -1;
  if (idx === -1) {
    return text.slice(0, maxChars);
  }
  const half = Math.floor(maxChars / 2);
  let start = Math.max(0, idx - half);
  const end = Math.min(text.length, start + maxChars);
  if (end - start < maxChars) {
    start = Math.max(0, end - maxChars);
  }
  return text.slice(start, end);
}

function findPdfPageElement(node: Node | null): Element | null {
  if (!node) {
    return null;
  }
  const el = node instanceof Element ? node : node.parentElement;
  return el?.closest(SELECTORS.pdf.page) ?? null;
}

export function isPdfSelection(selection: Selection | null): boolean {
  if (!selection || selection.rangeCount === 0) {
    return false;
  }
  const range = selection.getRangeAt(0);
  return Boolean(
    findPdfPageElement(range.commonAncestorContainer) ?? findPdfPageElement(range.startContainer),
  );
}

export function extractPdfContext(
  selection: Selection | null,
  pdfTitle?: string,
): PdfExtractedContext | null {
  try {
    if (!selection || selection.rangeCount === 0) {
      return null;
    }

    const range = selection.getRangeAt(0);
    const pageEl =
      findPdfPageElement(range.commonAncestorContainer) ?? findPdfPageElement(range.startContainer);
    if (!pageEl) {
      return null;
    }

    const selectedTextClean = cleanPdfText(selection.toString());
    const pageAttr = pageEl.getAttribute('data-ra-pdf-page');
    const parsedPage = pageAttr ? Number.parseInt(pageAttr, 10) : Number.NaN;
    const pageNumber = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : undefined;

    const textLayer = pageEl.querySelector(SELECTORS.pdf.textLayer) ?? pageEl;
    let pageText = extractTextLayerContent(textLayer);

    // If selection is near the start or end of a short page, include adjacent page snippet if rendered.
    if (pageText.length < 400 && pageNumber !== undefined) {
      const prevEl = pageEl.previousElementSibling?.matches(SELECTORS.pdf.page)
        ? pageEl.previousElementSibling
        : null;
      const nextEl = pageEl.nextElementSibling?.matches(SELECTORS.pdf.page)
        ? pageEl.nextElementSibling
        : null;
      const prevLayer = prevEl?.querySelector(SELECTORS.pdf.textLayer);
      const nextLayer = nextEl?.querySelector(SELECTORS.pdf.textLayer);
      const prevText = prevLayer ? extractTextLayerContent(prevLayer).slice(-400) : '';
      const nextText = nextLayer ? extractTextLayerContent(nextLayer).slice(0, 400) : '';
      pageText = [prevText, pageText, nextText].filter(Boolean).join(' ');
    }

    const bodySnippet = truncateAroundNeedle(pageText, selectedTextClean, MAX_PDF_CONTEXT_CHARS);
    const title = (pdfTitle ?? (typeof document !== 'undefined' ? document.title : '')).trim();

    const parts: string[] = [];
    if (title) {
      parts.push(`Title: ${title}`);
    }
    if (pageNumber !== undefined) {
      parts.push(`Page: ${pageNumber}`);
    }
    if (bodySnippet) {
      parts.push(bodySnippet);
    }

    return {
      context: parts.join('\n'),
      selectedTextClean,
      pageNumber,
    };
  } catch {
    return null;
  }
}
