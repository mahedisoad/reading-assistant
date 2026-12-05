import type { LLMErrorCode } from '../../llm/provider';
import type { ActionMode } from '../../shared/types';

export interface AssistantError {
  code: LLMErrorCode;
  message: string;
  showKeySettings: boolean;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface SingleModeState {
  language: string;
  answer: string;
  isLoading: boolean;
  error: AssistantError | null;
  fallbackLabel: string | null;
  fallbackNotice: string | null;
  isTruncated: boolean;
  hasLoaded: boolean;
  historyId?: string;
  savedTermId: string | null;
}

export interface AskModeState {
  language: string;
  lastAnsweredLanguage: string | null;
  turns: ChatTurn[];
  isLoading: boolean;
  error: AssistantError | null;
  fallbackLabel: string | null;
  fallbackNotice: string | null;
  isTruncated: boolean;
  historyId?: string;
  savedTermId: string | null;
}

export interface PanelModesState {
  meaning: SingleModeState;
  explain: SingleModeState;
  ask: AskModeState;
}

export function createInitialSingleModeState(language = 'English'): SingleModeState {
  return {
    language,
    answer: '',
    isLoading: false,
    error: null,
    fallbackLabel: null,
    fallbackNotice: null,
    isTruncated: false,
    hasLoaded: false,
    historyId: undefined,
    savedTermId: null,
  };
}

export function createInitialAskModeState(language = 'English'): AskModeState {
  return {
    language,
    lastAnsweredLanguage: null,
    turns: [],
    isLoading: false,
    error: null,
    fallbackLabel: null,
    fallbackNotice: null,
    isTruncated: false,
    historyId: undefined,
    savedTermId: null,
  };
}

export function createInitialModesState(defaultLanguage = 'English'): PanelModesState {
  return {
    meaning: createInitialSingleModeState(defaultLanguage),
    explain: createInitialSingleModeState(defaultLanguage),
    ask: createInitialAskModeState(defaultLanguage),
  };
}

export type ModeStateAction =
  | { type: 'RESET_ALL'; defaultLanguage: string }
  | { type: 'SET_MODE_LANGUAGE'; mode: ActionMode; language: string }
  | { type: 'START_MODE'; mode: 'meaning' | 'explain' }
  | { type: 'RESET_MODE_STREAM'; mode: 'meaning' | 'explain' }
  | { type: 'APPEND_MODE_TOKEN'; mode: 'meaning' | 'explain'; token: string }
  | {
      type: 'FINISH_MODE_SUCCESS';
      mode: 'meaning' | 'explain';
      text: string;
      fallbackLabel: string | null;
      fallbackNotice: string | null;
      isTruncated: boolean;
      historyId?: string;
    }
  | { type: 'FINISH_MODE_ERROR'; mode: 'meaning' | 'explain'; error: AssistantError }
  | { type: 'START_ASK_TURN'; question: string }
  | { type: 'RESET_ASK_STREAM' }
  | { type: 'APPEND_ASK_TOKEN'; token: string }
  | {
      type: 'FINISH_ASK_SUCCESS';
      text: string;
      language: string;
      fallbackLabel: string | null;
      fallbackNotice: string | null;
      isTruncated: boolean;
      historyId?: string;
    }
  | { type: 'FINISH_ASK_ERROR'; error: AssistantError }
  | { type: 'SET_SAVED_TERM'; mode: ActionMode; savedTermId: string | null }
  | {
      type: 'LOAD_STORED_ENTRY';
      mode: ActionMode;
      language: string;
      answer: string;
      historyId?: string;
      savedId?: string;
    };

export function modeStateReducer(
  state: PanelModesState,
  action: ModeStateAction,
): PanelModesState {
  switch (action.type) {
    case 'RESET_ALL':
      return createInitialModesState(action.defaultLanguage);

    case 'SET_MODE_LANGUAGE':
      return {
        ...state,
        [action.mode]: {
          ...state[action.mode],
          language: action.language,
        },
      };

    case 'START_MODE':
      return {
        ...state,
        [action.mode]: {
          ...createInitialSingleModeState(state[action.mode].language),
          isLoading: true,
        },
      };

    case 'RESET_MODE_STREAM':
      return {
        ...state,
        [action.mode]: {
          ...state[action.mode],
          answer: '',
        },
      };

    case 'APPEND_MODE_TOKEN':
      return {
        ...state,
        [action.mode]: {
          ...state[action.mode],
          answer: state[action.mode].answer + action.token,
        },
      };

    case 'FINISH_MODE_SUCCESS':
      return {
        ...state,
        [action.mode]: {
          ...state[action.mode],
          answer: action.text,
          isLoading: false,
          error: null,
          fallbackLabel: action.fallbackLabel,
          fallbackNotice: action.fallbackNotice,
          isTruncated: action.isTruncated,
          hasLoaded: true,
          historyId: action.historyId,
        },
      };

    case 'FINISH_MODE_ERROR':
      return {
        ...state,
        [action.mode]: {
          ...state[action.mode],
          isLoading: false,
          error: action.error,
        },
      };

    case 'START_ASK_TURN':
      return {
        ...state,
        ask: {
          ...state.ask,
          turns: [
            ...state.ask.turns,
            { role: 'user', content: action.question },
            { role: 'assistant', content: '' },
          ],
          isLoading: true,
          error: null,
          fallbackLabel: null,
          fallbackNotice: null,
          isTruncated: false,
        },
      };

    case 'RESET_ASK_STREAM': {
      const turns = [...state.ask.turns];
      const last = turns[turns.length - 1];
      if (last && last.role === 'assistant') {
        turns[turns.length - 1] = { ...last, content: '' };
      }
      return { ...state, ask: { ...state.ask, turns } };
    }

    case 'APPEND_ASK_TOKEN': {
      const turns = [...state.ask.turns];
      const last = turns[turns.length - 1];
      if (last && last.role === 'assistant') {
        turns[turns.length - 1] = { ...last, content: last.content + action.token };
      }
      return { ...state, ask: { ...state.ask, turns } };
    }

    case 'FINISH_ASK_SUCCESS': {
      const turns = [...state.ask.turns];
      const last = turns[turns.length - 1];
      if (last && last.role === 'assistant') {
        turns[turns.length - 1] = { ...last, content: action.text };
      }
      return {
        ...state,
        ask: {
          ...state.ask,
          turns,
          lastAnsweredLanguage: action.language,
          isLoading: false,
          error: null,
          fallbackLabel: action.fallbackLabel,
          fallbackNotice: action.fallbackNotice,
          isTruncated: action.isTruncated,
          historyId: action.historyId ?? state.ask.historyId,
        },
      };
    }

    case 'FINISH_ASK_ERROR':
      return {
        ...state,
        ask: {
          ...state.ask,
          isLoading: false,
          error: action.error,
        },
      };

    case 'SET_SAVED_TERM':
      return {
        ...state,
        [action.mode]: {
          ...state[action.mode],
          savedTermId: action.savedTermId,
        },
      };

    case 'LOAD_STORED_ENTRY': {
      if (action.mode === 'ask') {
        return {
          ...createInitialModesState(action.language),
          ask: {
            ...createInitialAskModeState(action.language),
            lastAnsweredLanguage: action.language,
            turns: [{ role: 'assistant', content: action.answer }],
            historyId: action.historyId,
            savedTermId: action.savedId ?? null,
          },
        };
      }
      return {
        ...createInitialModesState(action.language),
        [action.mode]: {
          ...createInitialSingleModeState(action.language),
          answer: action.answer,
          hasLoaded: true,
          historyId: action.historyId,
          savedTermId: action.savedId ?? null,
        },
      };
    }
  }
}
