import type { ActionMode, ExplainStyle, SelectionKind } from '../shared/types';
import {
  ASK_MAX_TOKENS,
  CODE_FORMULA_MAX_TOKENS,
  DEFAULT_TEMPERATURE,
  EXPLAIN_MAX_TOKENS,
  getMaxTokensForMode,
  getWordLimitForMode,
  MEANING_MAX_TOKENS,
} from './config';

export const PROMPT_VERSION = 'v6-retrieval-1500';
export {
  ASK_MAX_TOKENS,
  CODE_FORMULA_MAX_TOKENS,
  DEFAULT_TEMPERATURE,
  EXPLAIN_MAX_TOKENS,
  getMaxTokensForMode,
  getWordLimitForMode,
  MEANING_MAX_TOKENS,
};

export function buildSystemPrompt(
  outputLanguage: string,
  mode: ActionMode = 'meaning',
  kind: SelectionKind = 'text',
  hasRetrievedContext = false,
): string {
  const lang = outputLanguage.trim() || 'English';
  const wordLimit = getWordLimitForMode(mode, kind);
  const retrievalRule =
    hasRetrievedContext && (mode === 'explain' || mode === 'ask')
      ? ' Use earlier conversation messages only if they help explain the selected text in this context; do not invent facts.'
      : '';
  return (
    `You are a reading assistant inside a browser extension. ` +
    `The user selected some text while reading and wants help understanding it. ` +
    `Use the provided CONTEXT to decide the correct meaning in this specific situation. ` +
    `Answer in ${lang}. Be short: maximum ${wordLimit} words, always finish your last sentence. ` +
    `If the output language is not English, write shorter: use about 60% of the word limit. ` +
    `No greetings, no preamble, no markdown headings. ` +
    `If the context does not contain enough information, answer from general knowledge and do not invent facts from the context.` +
    retrievalRule
  );
}

export function buildMeaningPrompt(
  selected: string,
  context: string,
  userPrompt?: string,
  kind: SelectionKind = 'text',
  codeLanguage?: string,
): string {
  const combinedContext = [
    kind !== 'text' ? `Selection kind: ${kind}${codeLanguage ? ` (${codeLanguage})` : ''}` : '',
    userPrompt?.trim() ? `User prompt: ${userPrompt.trim()}` : '',
    context.trim(),
  ]
    .filter(Boolean)
    .join('\n');
  const ctx = combinedContext || 'None';
  const wordCount = selected.trim().split(/\s+/).filter(Boolean).length;
  const longSelectionRule =
    wordCount > 6 && kind === 'text'
      ? 'The selection is a phrase or sentence (>6 words): give the meaning of the key term or a one-line plain-language meaning of the sentence, NOT an essay.'
      : '';

  return [
    `SELECTED: ${selected}`,
    `CONTEXT: ${ctx}`,
    `Return ONLY the 4 lines below. Do NOT include any background block, do NOT write an explanation paragraph, and do NOT give examples.`,
    longSelectionRule,
    `Format:`,
    `${selected} ({part of speech})`,
    `Meaning: <one-line definition>`,
    `Synonyms: <up to 3>`,
    `In this context: <the sense used here, one line>`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildExplainPrompt(
  selected: string,
  context: string,
  userPrompt?: string,
  style?: ExplainStyle,
  kind: SelectionKind = 'text',
  codeLanguage?: string,
): string {
  const ctx = context.trim() || 'None';
  const skipBackground = style === 'one-sentence';

  if (kind === 'code') {
    const lines = [
      `SELECTED CODE${codeLanguage ? ` (${codeLanguage})` : ''}:`,
      selected,
      `USER PROMPT THAT PRODUCED THIS TEXT (if any): ${userPrompt?.trim() || 'None'}`,
      `CONTEXT: ${ctx}`,
    ];
    if (skipBackground) {
      lines.push(
        `Explain what this code does in one sentence.`,
        `Output ONLY:`,
        `[SUMMARY]`,
        `<one sentence>`,
      );
    } else {
      lines.push(
        `Explain the code line-by-line in the output language. Keep identifiers, keywords, and code fragments in \`backticks\`. Do NOT rewrite or fix the code unless asked.`,
        `Use these exact English marker lines:`,
        `[SUMMARY]`,
        `<one line: what the code does>`,
        `[STEPS]`,
        `1. <short line for important line or group of lines>`,
        `[NOTE]`,
        `<optional one line: output, complexity, or a common mistake>`,
      );
    }
    return lines.join('\n');
  }

  if (kind === 'formula') {
    const lines = [
      `SELECTED FORMULA (LaTeX): ${selected}`,
      `USER PROMPT THAT PRODUCED THIS TEXT (if any): ${userPrompt?.trim() || 'None'}`,
      `CONTEXT: ${ctx}`,
    ];
    if (skipBackground) {
      lines.push(
        `Explain what this formula expresses in one sentence.`,
        `Output ONLY:`,
        `[SUMMARY]`,
        `<one sentence>`,
      );
    } else {
      lines.push(
        `Explain the formula symbol-by-symbol in plain text (write math in LaTeX only inside the formula itself).`,
        `Use these exact English marker lines:`,
        `[SUMMARY]`,
        `<one line: what the formula expresses or computes>`,
        `[SYMBOLS]`,
        `- <symbol = meaning>`,
        `[STEPS]`,
        `<optional, max 3 lines: how the parts combine or a small numeric example>`,
      );
    }
    return lines.join('\n');
  }

  const lines = [
    `SELECTED: ${selected}`,
    `USER PROMPT THAT PRODUCED THIS TEXT (if any): ${userPrompt?.trim() || 'None'}`,
    `CONTEXT: ${ctx}`,
  ];

  if (skipBackground) {
    lines.push(
      `Explain the selected text in one sentence tied to the context.`,
      `Output ONLY this marker and text (no [BACKGROUND] section):`,
      `[EXPLAIN]`,
      `${selected}: <one sentence explanation>`,
    );
  } else {
    lines.push(
      `First decide whether understanding the selected text in its context requires any prerequisite concept the reader may not know.`,
      `Rules:`,
      `- If YES: include [BACKGROUND] with at most 2 prerequisite items, each ONE short line ("- <term>: <max 15 words>"). Never list the selected text itself as a prerequisite, and do not repeat background terms inside [EXPLAIN].`,
      `- If NO (simple word, common knowledge, or already explained in CONTEXT): omit [BACKGROUND] completely and output ONLY [EXPLAIN]. Never invent filler prerequisites.`,
      `- Use the exact English marker lines [BACKGROUND] and [EXPLAIN] (write the content in the output language). Stay within the token budget (max 140 words total including background and "In this context:"), always finish the last sentence, no markdown headings.`,
      `Format:`,
      `[BACKGROUND]`,
      `- <term>: <one short line>`,
      `[EXPLAIN]`,
      `${selected}`,
      `<1-2 sentence plain explanation>`,
      `In this context: <1-2 sentences tied to the context>`,
    );
    if (style) {
      lines.push(`Style modifier for [EXPLAIN]: ${style}`);
    }
  }

  return lines.join('\n');
}

export function buildAskPrompt(
  selected: string,
  context: string,
  question: string,
  userPrompt?: string,
  kind: SelectionKind = 'text',
  codeLanguage?: string,
): string {
  const cleanQuestion = question.trim();
  if (!cleanQuestion) {
    throw new Error('Ask mode requires a non-empty user question.');
  }
  const combinedContext = [
    kind !== 'text' ? `Selection kind: ${kind}${codeLanguage ? ` (${codeLanguage})` : ''}` : '',
    userPrompt?.trim() ? `User prompt: ${userPrompt.trim()}` : '',
    context.trim(),
  ]
    .filter(Boolean)
    .join('\n');
  const ctx = combinedContext || 'None';
  return [
    `SELECTED: ${selected}`,
    `CONTEXT: ${ctx}`,
    `QUESTION: ${cleanQuestion}`,
    `Answer the user's question about the selected text using the context. Reply in the language of the question unless the user chose another output language.`,
  ].join('\n');
}

export function buildUserPrompt(params: {
  mode: ActionMode;
  selected: string;
  context: string;
  userPrompt?: string;
  question?: string;
  style?: ExplainStyle;
  kind?: SelectionKind;
  codeLanguage?: string;
}): string {
  switch (params.mode) {
    case 'meaning':
      return buildMeaningPrompt(
        params.selected,
        params.context,
        params.userPrompt,
        params.kind,
        params.codeLanguage,
      );
    case 'explain':
      return buildExplainPrompt(
        params.selected,
        params.context,
        params.userPrompt,
        params.style,
        params.kind,
        params.codeLanguage,
      );
    case 'ask':
      return buildAskPrompt(
        params.selected,
        params.context,
        params.question ?? '',
        params.userPrompt,
        params.kind,
        params.codeLanguage,
      );
  }
}
