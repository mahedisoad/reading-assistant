import type { GenerateOptions, LLMProvider } from './provider';

export class GeminiProvider implements LLMProvider {
  readonly name = 'gemini';

  async generate(_options: GenerateOptions): Promise<string> {
    throw new Error('Not implemented yet (Phase 2)');
  }
}

