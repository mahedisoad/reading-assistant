import { deriveConversationId, hashStringFnv1a } from '../retrieval/chunk';
import type { ConversationMessageSummary, SelectionKind } from '../shared/types';
import { extractPdfContext, isPdfSelection } from './adapters/pdf';
import { SELECTORS } from './adapters/selectors';
import type { PlatformAdapter } from './adapters/types';

const MAX_GENERIC_CHARS = 1500;
const MAX_CHAT_RESPONSE_CHARS = 5000;
const MAX_USER_PROMPT_CHARS = 1000;
const BLOCK_SELECTOR = 'p, li, blockquote, pre, dd, dt, td, th, article, section, div';
const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';

export interface ExtractedContext {
  context: string;
  userPrompt?: string;
  source: string;
  kind: SelectionKind;
  codeLanguage?: string;
  latex?: string;
  selectedTextOverride?: string;
  pageNumber?: number;
  conversationId?: string;
  currentMessageIndex?: number;
  earlierMessages?: ConversationMessageSummary[];
  hasUnloadedMessages?: boolean;
}

export interface DetectedSelection {
  kind: SelectionKind;
  codeLanguage?: string;
  latex?: string;
  codeBlock?: string;
}

export function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function truncateAroundSelection(
  fullText: string,
  selectedText: string,
  maxChars = MAX_GENERIC_CHARS,
  preserveNewlines = false,
): string {
  const clean = preserveNewlines ? fullText.trim() : normalizeWhitespace(fullText);
  if (clean.length <= maxChars) {
    return clean;
  }

  const needle = preserveNewlines ? selectedText.trim() : normalizeWhitespace(selectedText);
  const idx = needle ? clean.indexOf(needle) : -1;
  if (idx === -1) {
    return clean.slice(0, maxChars);
  }

  const half = Math.floor(maxChars / 2);
  let start = Math.max(0, idx - half);
  const end = Math.min(clean.length, start + maxChars);
  if (end - start < maxChars) {
    start = Math.max(0, end - maxChars);
  }
  return clean.slice(start, end);
}

export function classifySelectionText(rawText: string): SelectionKind {
  const text = rawText.trim();
  if (!text) return 'text';

  const lines = text.split('\n');
  const hasCodeKeywords =
    /\b(?:def|function|import|export|class|return|const|let|var|async|await|if|elif|else|for|while)\b/.test(
      text,
    );
  const hasCodePunctuation = /[{};]|=>|::|\(\)\s*\{|^\s{2,}\S/m.test(text);
  if ((lines.length >= 2 && (hasCodeKeywords || hasCodePunctuation)) || (hasCodeKeywords && hasCodePunctuation)) {
    return 'code';
  }

  const hasGreekOrMathOp = /[∑∏∫∂∇√±≈≠≤≥∞αβγδεθλμπσωΔΣΩ]/.test(text);
  const hasEquation = /[a-zA-Z]\w*\s*(?:\([^)]+\))?\s*=\s*[^=]/.test(text) && /[\^_/*+-]/.test(text);
  const hasLatexCmd = /\\(?:frac|sum|int|sqrt|alpha|beta|sigma|theta|partial|cdot|times)\b/.test(
    text,
  );
  if (hasLatexCmd || hasGreekOrMathOp || hasEquation) {
    return 'formula';
  }

  return 'text';
}

export function extractCodeLanguage(el: Element): string | undefined {
  const candidates: Element[] = [el];
  const innerCode = el.querySelector(SELECTORS.detection.codeChild);
  if (innerCode) candidates.push(innerCode);

  for (const node of candidates) {
    const dataLang = node.getAttribute('data-language') || node.getAttribute('data-lang');
    if (dataLang?.trim()) {
      return dataLang.trim().toLowerCase();
    }
    const cls = typeof node.className === 'string' ? node.className : '';
    const match = cls.match(/(?:^|\s)(?:language|lang)-([a-z0-9_+#-]+)/i);
    if (match?.[1]) {
      return match[1].toLowerCase();
    }
  }

  const parent = el.parentElement;
  const header = parent?.querySelector(SELECTORS.detection.codeHeader);
  const headerText = header?.textContent?.trim().split(/\s+/)[0];
  if (headerText && /^[a-z0-9_+#-]{1,20}$/i.test(headerText)) {
    return headerText.toLowerCase();
  }
  return undefined;
}

export function extractLatexFromElement(container: Element): string {
  const annotation = container.querySelector(SELECTORS.detection.katexAnnotation);
  const annText = annotation?.textContent?.trim();
  if (annText) {
    return annText;
  }

  const dataLatex =
    container.getAttribute('data-latex') ||
    container.getAttribute('data-tex') ||
    container.getAttribute('aria-label');
  if (dataLatex?.trim()) {
    return dataLatex.trim();
  }

  const img = container.querySelector(SELECTORS.detection.wikiMathImg);
  const alt = img?.getAttribute('alt')?.trim();
  if (alt) {
    return alt;
  }

  const texScript = container.querySelector(SELECTORS.detection.mathJaxScript);
  if (texScript?.textContent?.trim()) {
    return texScript.textContent.trim();
  }

  const mathEl = container.tagName.toLowerCase() === 'math' ? container : container.querySelector('math');
  if (mathEl?.textContent?.trim()) {
    return normalizeWhitespace(mathEl.textContent);
  }

  return normalizeWhitespace(container.textContent ?? '');
}

function findFormulaContainer(range: Range): Element | null {
  const ancestor = range.commonAncestorContainer;
  const baseEl = ancestor instanceof Element ? ancestor : ancestor.parentElement;
  const direct = baseEl?.closest(SELECTORS.detection.formulaContainer) ?? null;
  if (direct) return direct;

  if (ancestor instanceof Element) {
    const inside = ancestor.querySelector(SELECTORS.detection.formulaContainer);
    if (inside && range.intersectsNode(inside)) {
      return inside;
    }
  }
  return null;
}

export function detectSelectionKind(selection: Selection | null): DetectedSelection {
  try {
    if (!selection || selection.rangeCount === 0) {
      return { kind: 'text' };
    }
    const range = selection.getRangeAt(0);
    const rawText = selection.toString().trim();

    const formulaEl = findFormulaContainer(range);
    if (formulaEl) {
      const latex = extractLatexFromElement(formulaEl);
      return {
        kind: 'formula',
        latex: latex || rawText,
      };
    }

    const ancestor = range.commonAncestorContainer;
    const baseEl = ancestor instanceof Element ? ancestor : ancestor.parentElement;
    const codeEl = baseEl?.closest(SELECTORS.detection.codeBlock) ?? null;
    if (codeEl) {
      const preEl = codeEl.closest('pre') ?? codeEl;
      const codeLanguage = extractCodeLanguage(preEl);
      const blockText = preEl.textContent ?? rawText;
      return {
        kind: 'code',
        codeLanguage,
        codeBlock: truncateAroundSelection(blockText, rawText, MAX_GENERIC_CHARS, true),
      };
    }

    const heuristicKind = classifySelectionText(rawText);
    if (heuristicKind === 'formula') {
      return { kind: 'formula', latex: rawText };
    }
    if (heuristicKind === 'code') {
      return { kind: 'code', codeBlock: rawText };
    }
    return { kind: 'text' };
  } catch {
    return { kind: 'text' };
  }
}

export function getHeadingChain(targetEl: Element | null): string[] {
  if (!targetEl || typeof document === 'undefined') {
    return [];
  }

  const allHeadings = Array.from(document.querySelectorAll(HEADING_SELECTOR));
  const chain: Array<{ level: number; text: string }> = [];

  for (const heading of allHeadings) {
    const pos = heading.compareDocumentPosition(targetEl);
    const precedes = (pos & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    const contains = heading.contains(targetEl);
    if (!precedes && !contains) {
      continue;
    }

    const level = Number.parseInt(heading.tagName.slice(1), 10);
    const text = normalizeWhitespace(heading.textContent ?? '');
    if (!text || Number.isNaN(level)) {
      continue;
    }

    while (chain.length > 0 && chain[chain.length - 1].level >= level) {
      chain.pop();
    }
    chain.push({ level, text });
  }

  return chain.map((item) => item.text);
}

export function extractGenericContext(selection: Selection | null): string {
  try {
    if (!selection || selection.rangeCount === 0) {
      return '';
    }
    const range = selection.getRangeAt(0);
    const selectedText = selection.toString().trim();
    const container = range.commonAncestorContainer;
    const baseEl = container instanceof Element ? container : container.parentElement;
    if (!baseEl) {
      return selectedText.slice(0, MAX_GENERIC_CHARS);
    }

    const blockEl = baseEl.closest(BLOCK_SELECTOR) ?? baseEl;
    const sectionEl = baseEl.closest('section, article, main') ?? blockEl;
    const sourceEl =
      (blockEl.textContent?.trim().length ?? 0) >= 80 ? blockEl : sectionEl;
    const cloned = sourceEl.cloneNode(true) as Element;
    for (const formulaNode of Array.from(cloned.querySelectorAll(SELECTORS.detection.formulaContainer))) {
      formulaNode.remove();
    }
    const rawBody = cloned.textContent ?? selectedText;

    const bodySnippet = truncateAroundSelection(rawBody, selectedText, MAX_GENERIC_CHARS);
    const title = typeof document !== 'undefined' ? normalizeWhitespace(document.title ?? '') : '';
    const headings = getHeadingChain(baseEl);

    const parts: string[] = [];
    if (title) {
      parts.push(`Title: ${title}`);
    }
    if (headings.length > 0) {
      parts.push(`Section: ${headings.join(' > ')}`);
    }
    if (bodySnippet) {
      parts.push(bodySnippet);
    }

    return parts.join('\n');
  } catch {
    return '';
  }
}

export function extractContext(
  selection: Selection | null,
  url: string,
  adapters: ReadonlyArray<{ name: string; adapter: PlatformAdapter }>,
  options?: { pdfTitle?: string },
): ExtractedContext {
  const detected = detectSelectionKind(selection);

  if (isPdfSelection(selection)) {
    const pdfExtracted = extractPdfContext(selection, options?.pdfTitle);
    if (pdfExtracted) {
      if (detected.kind === 'formula') {
        const latex = detected.latex ?? pdfExtracted.selectedTextClean;
        return {
          context: [latex ? `Formula (LaTeX): ${latex}` : '', pdfExtracted.context]
            .filter(Boolean)
            .join('\n\n'),
          source: 'pdf',
          kind: 'formula',
          latex,
          selectedTextOverride: pdfExtracted.selectedTextClean || undefined,
          pageNumber: pdfExtracted.pageNumber,
        };
      }
      if (detected.kind === 'code') {
        return {
          context: [
            detected.codeLanguage ? `Code language: ${detected.codeLanguage}` : '',
            detected.codeBlock ? `Code block:\n${detected.codeBlock}` : '',
            pdfExtracted.context,
          ]
            .filter(Boolean)
            .join('\n\n'),
          source: 'pdf',
          kind: 'code',
          codeLanguage: detected.codeLanguage,
          selectedTextOverride: pdfExtracted.selectedTextClean || undefined,
          pageNumber: pdfExtracted.pageNumber,
        };
      }
      return {
        context: pdfExtracted.context,
        source: 'pdf',
        kind: 'text',
        selectedTextOverride: pdfExtracted.selectedTextClean || undefined,
        pageNumber: pdfExtracted.pageNumber,
      };
    }
  }

  let adapterContext: string | undefined;
  let userPrompt: string | undefined;
  let source = 'generic';
  let conversationId: string | undefined;
  let currentMessageIndex: number | undefined;
  let earlierMessages: ConversationMessageSummary[] | undefined;
  let hasUnloadedMessages: boolean | undefined;

  if (selection && selection.rangeCount > 0) {
    const selectedText = selection.toString().trim();
    for (const entry of adapters) {
      try {
        if (!entry.adapter.matches(url)) {
          continue;
        }
        const current = entry.adapter.getCurrentMessage(selection);
        if (current.assistantMsg?.text) {
          adapterContext = truncateAroundSelection(
            current.assistantMsg.text,
            selectedText,
            MAX_CHAT_RESPONSE_CHARS,
          );
          userPrompt = current.userPrompt?.text
            ? truncateAroundSelection(current.userPrompt.text, '', MAX_USER_PROMPT_CHARS)
            : undefined;
          source = entry.name;
          if (current.index > 0) {
            const allMessages = entry.adapter.getMessages();
            conversationId = deriveConversationId(url, allMessages[0]?.text);
            currentMessageIndex = current.index;
            earlierMessages = allMessages.slice(0, current.index).map((m, idx) => ({
              role: m.role,
              index: idx,
              text: m.text,
              hash: hashStringFnv1a(`${m.role}:${m.text}`),
            }));
            const firstEl = allMessages[0]?.el;
            if (firstEl && typeof document !== 'undefined') {
              const hasTopSentinel = Boolean(
                document.querySelector('[data-virtualized="true"], [data-testid*="load-more"]'),
              );
              const firstAttrIdx = Number(firstEl.getAttribute('data-message-index') ?? '0');
              if (hasTopSentinel || firstAttrIdx > 0) {
                hasUnloadedMessages = true;
              }
            }
          }
          break;
        }
      } catch {
        // Adapter failed; fall back to generic extractor.
      }
    }
  }

  if (detected.kind === 'code') {
    const codeContext = [
      detected.codeLanguage ? `Code language: ${detected.codeLanguage}` : '',
      detected.codeBlock ? `Code block:\n${detected.codeBlock}` : '',
      adapterContext ?? '',
    ]
      .filter(Boolean)
      .join('\n\n');
    return {
      context: codeContext || extractGenericContext(selection),
      userPrompt,
      source,
      kind: 'code',
      codeLanguage: detected.codeLanguage,
      conversationId,
      currentMessageIndex,
      earlierMessages,
      hasUnloadedMessages,
    };
  }

  if (detected.kind === 'formula') {
    const surrounding = adapterContext ?? extractGenericContext(selection);
    const latex = detected.latex ?? '';
    return {
      context: [latex ? `Formula (LaTeX): ${latex}` : '', surrounding].filter(Boolean).join('\n\n'),
      userPrompt,
      source,
      kind: 'formula',
      latex,
      selectedTextOverride: latex || undefined,
      conversationId,
      currentMessageIndex,
      earlierMessages,
      hasUnloadedMessages,
    };
  }

  return {
    context: adapterContext ?? extractGenericContext(selection),
    userPrompt,
    source,
    kind: 'text',
    conversationId,
    currentMessageIndex,
    earlierMessages,
    hasUnloadedMessages,
  };
}
