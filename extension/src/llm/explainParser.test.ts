import { describe, expect, it } from 'vitest';
import {
  getBackgroundCardTitle,
  parseCodeExplainAnswer,
  parseExplainAnswer,
  parseFormulaExplainAnswer,
} from './explainParser';

describe('parseExplainAnswer', () => {
  it('parses 2 background items and explanation', () => {
    const raw = [
      '[BACKGROUND]',
      '- Continual Learning: Training a model on sequential tasks over time.',
      '- Neural Weights: Learnable parameters that store model knowledge.',
      '[EXPLAIN]',
      'Catastrophic forgetting',
      'When a neural network overwrites old knowledge while learning new tasks.',
      'In this context: The paper discusses how replay buffers prevent it.',
    ].join('\n');

    const parsed = parseExplainAnswer(raw);
    expect(parsed.hadStructure).toBe(true);
    expect(parsed.background).toEqual([
      { term: 'Continual Learning', text: 'Training a model on sequential tasks over time.' },
      { term: 'Neural Weights', text: 'Learnable parameters that store model knowledge.' },
    ]);
    expect(parsed.explanation).toContain('Catastrophic forgetting');
    expect(parsed.explanation).toContain('In this context:');
  });

  it('parses 1 background item and caps at 2 items', () => {
    const one = parseExplainAnswer('[BACKGROUND]\n- Token: A unit of text.\n[EXPLAIN]\nMain text.');
    expect(one.background).toHaveLength(1);
    expect(one.explanation).toBe('Main text.');

    const three = parseExplainAnswer(
      '[BACKGROUND]\n- A: one\n- B: two\n- C: three\n[EXPLAIN]\nBody.',
    );
    expect(three.background).toHaveLength(2);
  });

  it('handles no background ([EXPLAIN] only) and missing markers', () => {
    const noBg = parseExplainAnswer('[EXPLAIN]\nSimple word explanation.');
    expect(noBg.hadStructure).toBe(true);
    expect(noBg.background).toEqual([]);
    expect(noBg.explanation).toBe('Simple word explanation.');

    const unstructured = parseExplainAnswer('Plain answer without any markers.\nIn this context: ok.');
    expect(unstructured.hadStructure).toBe(false);
    expect(unstructured.background).toEqual([]);
    expect(unstructured.explanation).toContain('Plain answer without any markers.');
  });

  it('handles case-insensitive markers and -, *, numbered bullets', () => {
    const raw = [
      '**[background]**',
      '* **Attention**: Mechanism weighting token relevance.',
      '2. Embedding — Vector representation of a token.',
      '[ Explain ]',
      'Transformer explanation.',
    ].join('\n');

    const parsed = parseExplainAnswer(raw);
    expect(parsed.hadStructure).toBe(true);
    expect(parsed.background).toEqual([
      { term: 'Attention', text: 'Mechanism weighting token relevance.' },
      { term: 'Embedding', text: 'Vector representation of a token.' },
    ]);
    expect(parsed.explanation).toBe('Transformer explanation.');
  });

  it('handles partial streaming chunks, trailing incomplete markers, and truncated output', () => {
    const partial1 = parseExplainAnswer('[BACKGROUND]\n- Term A: First line.\n[EXP');
    expect(partial1.background).toEqual([{ term: 'Term A', text: 'First line.' }]);
    expect(partial1.explanation).toBe('');

    const partial2 = parseExplainAnswer('[BACKGROUND]\n- Term A: First line.\n[EXPLAIN]\nParti');
    expect(partial2.background).toHaveLength(1);
    expect(partial2.explanation).toBe('Parti');

    const truncated = parseExplainAnswer('[BACKGROUND]\n- Only bg: No explain marker arrived.');
    expect(truncated.hadStructure).toBe(true);
    expect(truncated.background).toEqual([
      { term: 'Only bg', text: 'No explain marker arrived.' },
    ]);
  });

  it('handles Bangla text, empty string, and markers only', () => {
    const bangla = parseExplainAnswer(
      '[BACKGROUND]\n- নিউরাল নেটওয়ার্ক: মস্তিষ্কের মতো তথ্য প্রক্রিয়াকরণ মডেল।\n[EXPLAIN]\nসহজ ব্যাখ্যা।',
    );
    expect(bangla.background).toHaveLength(1);
    expect(bangla.background[0].term).toBe('নিউরাল নেটওয়ার্ক');
    expect(bangla.explanation).toBe('সহজ ব্যাখ্যা।');

    expect(parseExplainAnswer('')).toEqual({
      background: [],
      explanation: '',
      hadStructure: false,
    });
    expect(parseExplainAnswer('[BACKGROUND]\n[EXPLAIN]')).toEqual({
      background: [],
      explanation: '',
      hadStructure: true,
    });
  });

  it('returns localized background card title for English and Bangla', () => {
    expect(getBackgroundCardTitle('English')).toBe('Before you read this');
    expect(getBackgroundCardTitle('Bangla')).toBe('পড়ার আগে জেনে নিন');
    expect(getBackgroundCardTitle('Spanish')).toBe('Before you read this');
  });
});

describe('parseCodeExplainAnswer & parseFormulaExplainAnswer', () => {
  it('parses structured code and formula responses, Bangla text, partial streams, and missing markers', () => {
    const codeRaw = [
      '[SUMMARY]',
      'Computes softmax probabilities.',
      '[STEPS]',
      '1. `exp_vals` exponentiates each logit.',
      '2. `return` normalizes by `total`.',
      '[NOTE]',
      'O(n) time complexity.',
    ].join('\n');
    const parsedCode = parseCodeExplainAnswer(codeRaw);
    expect(parsedCode.hadStructure).toBe(true);
    expect(parsedCode.summary).toBe('Computes softmax probabilities.');
    expect(parsedCode.steps).toHaveLength(2);
    expect(parsedCode.note).toBe('O(n) time complexity.');

    const formulaRaw = [
      '[SUMMARY]',
      'স্বাভাবিক বণ্টনের ঘনত্ব নির্ণয় করে।',
      '[SYMBOLS]',
      '- x = ইনপুট মান',
      '- sigma = পরিমিত ব্যবধান',
      '[STEPS]',
      '1. গড় থেকে দূরত্ব বর্গ করে ভাগ করা হয়।',
    ].join('\n');
    const parsedFormula = parseFormulaExplainAnswer(formulaRaw);
    expect(parsedFormula.hadStructure).toBe(true);
    expect(parsedFormula.symbols).toHaveLength(2);
    expect(parsedFormula.steps).toHaveLength(1);

    expect(parseCodeExplainAnswer('Plain fallback text').hadStructure).toBe(false);
    expect(parseFormulaExplainAnswer('')).toEqual({
      summary: '',
      symbols: [],
      steps: [],
      hadStructure: false,
    });
  });
});
