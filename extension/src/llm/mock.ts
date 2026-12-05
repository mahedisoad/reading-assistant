import { LLMError, type GenerateOptions, type LLMProvider } from './provider';

const SIMPLE_WORDS = new Set(['often', 'hello', 'simple', 'apple', 'data', 'multiple', 'tasks']);

export class MockProvider implements LLMProvider {
  readonly name = 'mock';
  lastOptions: GenerateOptions | null = null;

  async generate(options: GenerateOptions): Promise<string> {
    this.lastOptions = options;
    if (options.signal?.aborted) {
      throw new LLMError('ABORTED', 'Request cancelled.');
    }

    const lastMsg = options.messages[options.messages.length - 1]?.content ?? '';
    const langMatch = options.system.match(/Answer in ([^.]+)\./);
    const language = langMatch ? langMatch[1] : 'English';

    const selectedMatch = lastMsg.match(/SELECTED:\s*(.+)/);
    const selected = selectedMatch ? selectedMatch[1].trim() : 'term';

    let answer: string;
    if (
      lastMsg.includes('Return ONLY the 4 lines below') ||
      lastMsg.includes('Give: part of speech')
    ) {
      answer = [
        `${selected} (noun)`,
        `Meaning: A concise definition of ${selected} in ${language}.`,
        `Synonyms: memory loss, interference, overwriting`,
        `In this context: Refers to ${selected} as described in the passage.`,
      ].join('\n');
    } else if (lastMsg.includes('SELECTED CODE')) {
      answer = [
        `[SUMMARY]`,
        `Defines a helper function in ${language}.`,
        `[STEPS]`,
        `1. \`def\` declares the function with its parameter.`,
        `2. \`return\` outputs the computed value.`,
        `[NOTE]`,
        `Runs in O(n) time.`,
      ].join('\n');
    } else if (lastMsg.includes('SELECTED FORMULA')) {
      answer = [
        `[SUMMARY]`,
        `Computes the formula value in ${language}.`,
        `[SYMBOLS]`,
        `- x = input variable`,
        `- \\sigma = standard deviation`,
        `[STEPS]`,
        `1. Combines the terms to normalize the input.`,
      ].join('\n');
    } else if (
      lastMsg.includes('[EXPLAIN]') ||
      lastMsg.includes('Explain the selected text')
    ) {
      const isSimple = SIMPLE_WORDS.has(selected.toLowerCase());
      if (isSimple) {
        answer = [
          `[EXPLAIN]`,
          `${selected}`,
          `${selected} is a common word explained simply in ${language}.`,
          `In this context: Used in its everyday sense in the passage.`,
        ].join('\n');
      } else {
        answer = [
          `[BACKGROUND]`,
          `- Continual Learning: Training a model on new tasks sequentially.`,
          `- Neural Weights: Learned parameters that store prior knowledge.`,
          `[EXPLAIN]`,
          `${selected}`,
          `${selected} is a key concept explained simply in ${language}.`,
          `In this context: The passage uses ${selected} to describe how prior knowledge degrades.`,
        ].join('\n');
      }
    } else if (lastMsg.includes('QUESTION:')) {
      answer = `Answer (${language}): ${selected} works according to the provided context.`;
    } else {
      answer = `Follow-up (${language}): Here is a concise answer based on the context.`;
    }

    const tokens = answer.split(' ');
    for (let i = 0; i < tokens.length; i += 1) {
      if (options.signal?.aborted) {
        throw new LLMError('ABORTED', 'Request cancelled.');
      }
      const piece = i === 0 ? tokens[i] : ` ${tokens[i]}`;
      options.onToken?.(piece);
    }

    options.onFinish?.({ truncated: false });
    return answer;
  }
}
