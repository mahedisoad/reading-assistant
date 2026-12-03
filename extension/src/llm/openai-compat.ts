import type { GenerateOptions, LLMProvider } from './provider';

export class OpenAICompatProvider implements LLMProvider {
  readonly name = 'openai-compat';

  async generate(_options: GenerateOptions): Promise<string> {
    throw new Error('Not implemented yet (Phase 2)');
  }
}

