import { describe, expect, it } from 'vitest';
import { createInitialModesState, modeStateReducer } from './modeState';

describe('modeStateReducer', () => {
  it('keeps Meaning, Explain, and Ask states completely separate', () => {
    let state = createInitialModesState();

    state = modeStateReducer(state, { type: 'START_MODE', mode: 'meaning' });
    state = modeStateReducer(state, {
      type: 'FINISH_MODE_SUCCESS',
      mode: 'meaning',
      text: 'Meaning answer',
      fallbackLabel: null,
      fallbackNotice: null,
      isTruncated: false,
      historyId: 'h1',
    });

    state = modeStateReducer(state, { type: 'START_MODE', mode: 'explain' });
    state = modeStateReducer(state, {
      type: 'FINISH_MODE_SUCCESS',
      mode: 'explain',
      text: '[EXPLAIN]\nExplain answer',
      fallbackLabel: null,
      fallbackNotice: null,
      isTruncated: false,
      historyId: 'h2',
    });

    state = modeStateReducer(state, { type: 'START_ASK_TURN', question: 'Why?' });
    state = modeStateReducer(state, {
      type: 'FINISH_ASK_SUCCESS',
      text: 'Ask answer',
      language: 'English',
      fallbackLabel: null,
      fallbackNotice: null,
      isTruncated: false,
      historyId: 'h3',
    });

    expect(state.meaning.answer).toBe('Meaning answer');
    expect(state.explain.answer).toBe('[EXPLAIN]\nExplain answer');
    expect(state.ask.turns).toEqual([
      { role: 'user', content: 'Why?' },
      { role: 'assistant', content: 'Ask answer' },
    ]);

    // Language change affects ONLY the active mode
    state = modeStateReducer(state, {
      type: 'SET_MODE_LANGUAGE',
      mode: 'meaning',
      language: 'Bangla',
    });
    expect(state.meaning.language).toBe('Bangla');
    expect(state.explain.language).toBe('English');
    expect(state.ask.language).toBe('English');

    // Reset all clears all three modes and restores defaultLanguage
    state = modeStateReducer(state, { type: 'RESET_ALL', defaultLanguage: 'Spanish' });
    expect(state.meaning.answer).toBe('');
    expect(state.meaning.hasLoaded).toBe(false);
    expect(state.meaning.language).toBe('Spanish');
    expect(state.explain.answer).toBe('');
    expect(state.explain.hasLoaded).toBe(false);
    expect(state.explain.language).toBe('Spanish');
    expect(state.ask.turns).toEqual([]);
    expect(state.ask.language).toBe('Spanish');
  });
});
