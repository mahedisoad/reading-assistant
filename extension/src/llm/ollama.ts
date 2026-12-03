import type { GenerateOptions, LLMProvider } from './provider';

export class OllamaProvider implements LLMProvider {
  readonly name = 'ollama';

  async generate(_options: GenerateOptions): Promise<string> {
    throw new Error('Not implemented yet (Phase 2)');
  }
}

