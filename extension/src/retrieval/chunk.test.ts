import { describe, expect, it } from 'vitest';
import { chunkText } from './chunk';

describe('chunkText', () => {
  it('returns empty array for empty input', () => {
    expect(chunkText('')).toEqual([]);
  });

  it('returns non-empty text as a chunk', () => {
    expect(chunkText('hello')).toEqual(['hello']);
  });
});

