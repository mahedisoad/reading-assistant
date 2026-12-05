import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { generateWithFallback } from '../../llm/orchestrator';
import {
  ASK_MAX_TOKENS,
  buildSystemPrompt,
  buildUserPrompt,
  DEFAULT_TEMPERATURE,
  getMaxTokensForMode,
} from '../../llm/prompts';
import { LLMError, type LLMMessage } from '../../llm/provider';
import { retrieveConversationContext } from '../../retrieval';
import type { ScoredChunk } from '../../retrieval/bm25';
import type { EmbedProgressInfo } from '../../retrieval/embed';
import { buildAnswerCacheKey, getCachedAnswer, setCachedAnswer } from '../../retrieval/store';
import { addHistoryEntry, createRecordId, deleteSavedTerm, saveTerm } from '../../shared/db';
import { PANEL_PORT_NAME, SESSION_STORAGE_KEY, type RuntimeMessage } from '../../shared/messages';
import {
  DEFAULT_SETTINGS,
  getActiveProviderConfig,
  getSettings,
  isMainProviderConfigured,
  saveSettings,
} from '../../shared/storage';
import type {
  ActionMode,
  SelectionKind,
  SelectionPayload,
  UserSettings,
} from '../../shared/types';
import {
  createInitialModesState,
  modeStateReducer,
  type AssistantError,
  type PanelModesState,
} from './modeState';

export type { AssistantError, ChatTurn } from './modeState';

function getMainModelName(settings: UserSettings): string {
  if (settings.provider === 'mock') {
    return 'mock';
  }
  return getActiveProviderConfig(settings).model ?? '';
}

function extractDomain(pageUrl: string): string {
  if (!pageUrl || pageUrl === 'manual-input') {
    return 'manual-input';
  }
  try {
    return new URL(pageUrl).hostname || 'unknown';
  } catch {
    return 'unknown';
  }
}

function toAssistantError(err: unknown): AssistantError {
  if (err instanceof LLMError) {
    return {
      code: err.code,
      message: err.message,
      showKeySettings:
        err.code === 'MISSING_KEY' ||
        err.code === 'INVALID_KEY' ||
        err.status === 400 ||
        err.status === 401,
    };
  }
  return {
    code: 'UNKNOWN',
    message: 'Unexpected error generating answer.',
    showKeySettings: false,
  };
}

export function useAssistant(onFocusInput: () => void) {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [payload, setPayload] = useState<SelectionPayload | null>(null);
  const [activeMode, setActiveMode] = useState<ActionMode>('explain');
  const [kindOverride, setKindOverride] = useState<SelectionKind | null>(null);
  const [modesState, dispatch] = useReducer(modeStateReducer, undefined, createInitialModesState);
  const [retrievedByMode, setRetrievedByMode] = useState<Record<ActionMode, ScoredChunk[]>>({
    meaning: [],
    explain: [],
    ask: [],
  });
  const [embedProgress, setEmbedProgress] = useState<EmbedProgressInfo | null>(null);
  const embedAbortRef = useRef<AbortController | null>(null);

  const modesStateRef = useRef<PanelModesState>(modesState);
  modesStateRef.current = modesState;

  const settingsRef = useRef<UserSettings>(DEFAULT_SETTINGS);
  const askFirstPromptRef = useRef<string>('');
  const abortMapRef = useRef<Record<ActionMode, AbortController | null>>({
    meaning: null,
    explain: null,
    ask: null,
  });

  const cancelAllRequests = useCallback(() => {
    (['meaning', 'explain', 'ask'] as const).forEach((m) => {
      abortMapRef.current[m]?.abort();
      abortMapRef.current[m] = null;
    });
    embedAbortRef.current?.abort();
    embedAbortRef.current = null;
    setEmbedProgress(null);
  }, []);

  const cancelEmbedding = useCallback(() => {
    embedAbortRef.current?.abort();
    embedAbortRef.current = null;
    setEmbedProgress(null);
  }, []);

  const checkConfigured = useCallback((activeSettings: UserSettings): AssistantError | null => {
    const check = isMainProviderConfigured(activeSettings);
    if (check.ok) return null;
    const msg =
      check.reason === 'no-model'
        ? 'Choose a model in Settings.'
        : check.reason === 'no-key'
          ? 'Add your API key in Settings.'
          : 'Choose a provider and add your key in Settings.';
    return { code: 'MISSING_KEY', message: msg, showKeySettings: true };
  }, []);

  const runSingleMode = useCallback(
    async (
      targetPayload: SelectionPayload,
      mode: 'meaning' | 'explain',
      activeSettings: UserSettings,
      targetLanguage: string,
      kindOverrideParam?: SelectionKind | null,
      skipRetrieval = false,
    ) => {
      abortMapRef.current[mode]?.abort();
      const controller = new AbortController();
      abortMapRef.current[mode] = controller;
      const embedController = new AbortController();
      embedAbortRef.current = embedController;
      const onMainAbort = () => embedController.abort();
      controller.signal.addEventListener('abort', onMainAbort, { once: true });

      dispatch({ type: 'START_MODE', mode });

      const configErr = checkConfigured(activeSettings);
      if (configErr) {
        dispatch({ type: 'FINISH_MODE_ERROR', mode, error: configErr });
        abortMapRef.current[mode] = null;
        return;
      }

      const kind: SelectionKind = kindOverrideParam ?? targetPayload.kind ?? 'text';
      const isIncognito = Boolean(targetPayload.isIncognito);
      const retrieval = await retrieveConversationContext({
        queryText: targetPayload.selectedText,
        currentResponse: targetPayload.context ?? '',
        userPrompt: targetPayload.userPrompt,
        mode,
        shareContext: activeSettings.shareContext,
        skipRetrieval,
        enableEmbeddings: activeSettings.enableEmbeddings ?? false,
        conversationId: targetPayload.conversationId,
        earlierMessages: targetPayload.earlierMessages,
        signal: embedController.signal,
        onEmbedProgress: setEmbedProgress,
      });
      setEmbedProgress(null);
      if (embedAbortRef.current === embedController) {
        embedAbortRef.current = null;
      }
      if (controller.signal.aborted) return;

      setRetrievedByMode((prev) => ({ ...prev, [mode]: retrieval.retrievedChunks }));

      const contextToSend = retrieval.context;
      const userPromptToSend = retrieval.userPrompt;
      const system = buildSystemPrompt(targetLanguage, mode, kind, retrieval.usedRetrieval);
      const maxTokens = getMaxTokensForMode(mode, kind);
      const userPromptContent = buildUserPrompt({
        mode,
        selected: targetPayload.selectedText,
        context: contextToSend,
        userPrompt: userPromptToSend,
        kind,
        codeLanguage: targetPayload.codeLanguage,
      });

      const cacheKey = !isIncognito
        ? await buildAnswerCacheKey({
            selectedText: targetPayload.selectedText,
            context: `${userPromptToSend ?? ''}\n${contextToSend}`,
            mode,
            kind,
            language: targetLanguage,
            provider: activeSettings.provider,
            model: getMainModelName(activeSettings),
            maxTokens,
            retrievedChunksHash: retrieval.retrievedChunksHash,
          })
        : null;

      if (cacheKey) {
        const cached = await getCachedAnswer(cacheKey);
        if (controller.signal.aborted) return;
        if (cached) {
          let historyId: string | undefined;
          if (!isIncognito && cached.text.trim() && activeSettings.saveHistory !== false) {
            const label = cached.providerLabel ?? '';
            const [usedProvider, usedModel] = label.includes('/')
              ? label.split('/', 2)
              : [activeSettings.provider, getMainModelName(activeSettings)];
            historyId = createRecordId();
            await addHistoryEntry({
              id: historyId,
              selectedText: targetPayload.selectedText,
              mode,
              kind,
              codeLanguage: targetPayload.codeLanguage,
              latex: targetPayload.latex,
              language: targetLanguage,
              answer: cached.text,
              provider: usedProvider,
              model: usedModel,
              pageTitle: targetPayload.pageTitle ?? '',
              domain: extractDomain(targetPayload.pageUrl),
              pageUrl: activeSettings.storeFullUrl ? targetPayload.pageUrl : undefined,
              createdAt: Date.now(),
            });
          }
          dispatch({
            type: 'FINISH_MODE_SUCCESS',
            mode,
            text: cached.text,
            fallbackLabel: cached.usedFallback ? (cached.providerLabel ?? 'fallback') : null,
            fallbackNotice: null,
            isTruncated: false,
            historyId,
          });
          abortMapRef.current[mode] = null;
          return;
        }
      }

      try {
        const result = await generateWithFallback({
          settings: activeSettings,
          options: {
            system,
            messages: [{ role: 'user', content: userPromptContent }],
            maxTokens,
            temperature: DEFAULT_TEMPERATURE,
            stream: true,
            signal: controller.signal,
            onToken: (token) => {
              if (!controller.signal.aborted) {
                dispatch({ type: 'APPEND_MODE_TOKEN', mode, token });
              }
            },
          },
          onResetStream: () => {
            if (!controller.signal.aborted) {
              dispatch({ type: 'RESET_MODE_STREAM', mode });
            }
          },
        });

        if (controller.signal.aborted) return;

        let historyId: string | undefined;
        if (!isIncognito && result.text.trim()) {
          if (cacheKey) {
            await setCachedAnswer({
              key: cacheKey,
              text: result.text,
              usedFallback: result.usedFallback,
              providerLabel: result.usedFallback ? result.providerLabel : undefined,
              createdAt: Date.now(),
            });
          }
          if (activeSettings.saveHistory !== false) {
            const [usedProvider, usedModel] = result.providerLabel.includes('/')
              ? result.providerLabel.split('/', 2)
              : [activeSettings.provider, getMainModelName(activeSettings)];
            historyId = createRecordId();
            await addHistoryEntry({
              id: historyId,
              selectedText: targetPayload.selectedText,
              mode,
              kind,
              codeLanguage: targetPayload.codeLanguage,
              latex: targetPayload.latex,
              language: targetLanguage,
              answer: result.text,
              provider: usedProvider,
              model: usedModel,
              pageTitle: targetPayload.pageTitle ?? '',
              domain: extractDomain(targetPayload.pageUrl),
              pageUrl: activeSettings.storeFullUrl ? targetPayload.pageUrl : undefined,
              createdAt: Date.now(),
            });
          }
        }

        dispatch({
          type: 'FINISH_MODE_SUCCESS',
          mode,
          text: result.text,
          fallbackLabel: result.usedFallback ? result.providerLabel : null,
          fallbackNotice: result.notice ?? null,
          isTruncated: result.truncated,
          historyId,
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof LLMError && err.code === 'ABORTED') return;
        dispatch({ type: 'FINISH_MODE_ERROR', mode, error: toAssistantError(err) });
      } finally {
        if (abortMapRef.current[mode] === controller) {
          abortMapRef.current[mode] = null;
        }
      }
    },
    [checkConfigured],
  );

  const handleIncomingPayload = useCallback(
    (incoming: SelectionPayload, currentSettings: UserSettings) => {
      cancelAllRequests();
      askFirstPromptRef.current = '';
      setKindOverride(null);
      setRetrievedByMode({ meaning: [], explain: [], ask: [] });
      dispatch({ type: 'RESET_ALL', defaultLanguage: currentSettings.outputLanguage });
      setPayload(incoming);
      setActiveMode(incoming.action);

      if (incoming.action === 'ask') {
        onFocusInput();
      } else {
        void runSingleMode(
          incoming,
          incoming.action,
          currentSettings,
          currentSettings.outputLanguage,
          null,
        );
      }
    },
    [cancelAllRequests, onFocusInput, runSingleMode],
  );

  useEffect(() => {
    let mounted = true;
    const port = chrome.runtime.connect({ name: PANEL_PORT_NAME });

    async function init() {
      const loadedSettings = await getSettings();
      if (!mounted) return;
      settingsRef.current = loadedSettings;
      setSettings(loadedSettings);

      const session = await chrome.storage.session.get(SESSION_STORAGE_KEY);
      if (!mounted) return;
      const stored = session[SESSION_STORAGE_KEY] as SelectionPayload | undefined;
      if (stored) {
        handleIncomingPayload(stored, loadedSettings);
      } else {
        dispatch({ type: 'RESET_ALL', defaultLanguage: loadedSettings.outputLanguage });
      }
    }

    void init();

    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ) => {
      if (areaName === 'local' && changes.settings?.newValue) {
        void getSettings().then((nextSettings) => {
          settingsRef.current = nextSettings;
          setSettings(nextSettings);
        });
      }
    };

    const handleMessage = (message: RuntimeMessage) => {
      if (message.type === 'SELECTION_UPDATED') {
        handleIncomingPayload(message.payload, settingsRef.current);
      }
    };

    chrome.storage.onChanged.addListener(handleStorageChange);
    chrome.runtime.onMessage.addListener(handleMessage);
    return () => {
      mounted = false;
      cancelAllRequests();
      port.disconnect();
      chrome.storage.onChanged.removeListener(handleStorageChange);
      chrome.runtime.onMessage.removeListener(handleMessage);
    };
  }, [cancelAllRequests, handleIncomingPayload]);

  const selectMode = useCallback(
    (mode: ActionMode) => {
      setActiveMode(mode);
      if (!payload) return;

      if (mode === 'ask') {
        onFocusInput();
        return;
      }

      const current = modesStateRef.current[mode];
      if (!current.hasLoaded && !current.isLoading && !current.answer) {
        void runSingleMode(payload, mode, settingsRef.current, current.language, kindOverride);
      }
    },
    [kindOverride, onFocusInput, payload, runSingleMode],
  );

  const overrideKind = useCallback(
    (nextKind: SelectionKind) => {
      setKindOverride(nextKind);
      if (!payload || activeMode === 'ask') return;
      const lang = modesStateRef.current[activeMode].language;
      void runSingleMode(payload, activeMode, settingsRef.current, lang, nextKind);
    },
    [activeMode, payload, runSingleMode],
  );

  const updateSettings = useCallback(async (updated: UserSettings) => {
    settingsRef.current = updated;
    setSettings(updated);
    await saveSettings(updated);
  }, []);

  const changeLanguage = useCallback(
    (newLanguage: string) => {
      const cleanLang = newLanguage.trim() || 'English';
      dispatch({ type: 'SET_MODE_LANGUAGE', mode: activeMode, language: cleanLang });
      if (payload && activeMode !== 'ask') {
        void runSingleMode(payload, activeMode, settingsRef.current, cleanLang, kindOverride);
      }
    },
    [activeMode, kindOverride, payload, runSingleMode],
  );

  const setAsDefaultLanguage = useCallback(
    async (language: string) => {
      const updated = { ...settingsRef.current, outputLanguage: language };
      await updateSettings(updated);
    },
    [updateSettings],
  );

  const submitInput = useCallback(
    async (rawText: string) => {
      const question = rawText.trim();
      if (!question) return;

      const modeLanguage = modesStateRef.current[activeMode].language;

      // If no selection yet, treat manual input as a new selection in the active mode.
      if (!payload) {
        const manualPayload: SelectionPayload = {
          action: activeMode,
          selectedText: question,
          pageUrl: 'manual-input',
        };
        setPayload(manualPayload);
        if (activeMode !== 'ask') {
          await runSingleMode(manualPayload, activeMode, settingsRef.current, modeLanguage);
          return;
        }
      }

      const activePayload: SelectionPayload = payload ?? {
        action: 'ask',
        selectedText: question,
        pageUrl: 'manual-input',
      };

      setActiveMode('ask');
      const askLanguage = modesStateRef.current.ask.language;

      const configErr = checkConfigured(settingsRef.current);
      if (configErr) {
        dispatch({ type: 'START_ASK_TURN', question });
        dispatch({ type: 'FINISH_ASK_ERROR', error: configErr });
        return;
      }

      abortMapRef.current.ask?.abort();
      const controller = new AbortController();
      abortMapRef.current.ask = controller;

      const prevTurns = modesStateRef.current.ask.turns;
      dispatch({ type: 'START_ASK_TURN', question });

      const effectiveKind = kindOverride ?? activePayload.kind ?? 'text';
      let contextToSend = settingsRef.current.shareContext
        ? (activePayload.context ?? '')
        : '';
      let userPromptToSend = settingsRef.current.shareContext
        ? activePayload.userPrompt
        : undefined;
      let usedRetrieval = false;

      if (prevTurns.length === 0) {
        const embedController = new AbortController();
        embedAbortRef.current = embedController;
        controller.signal.addEventListener('abort', () => embedController.abort(), { once: true });
        const retrieval = await retrieveConversationContext({
          queryText: `${activePayload.selectedText} ${question}`,
          currentResponse: activePayload.context ?? '',
          userPrompt: activePayload.userPrompt,
          mode: 'ask',
          shareContext: settingsRef.current.shareContext,
          enableEmbeddings: settingsRef.current.enableEmbeddings ?? false,
          conversationId: activePayload.conversationId,
          earlierMessages: activePayload.earlierMessages,
          signal: embedController.signal,
          onEmbedProgress: setEmbedProgress,
        });
        setEmbedProgress(null);
        if (embedAbortRef.current === embedController) {
          embedAbortRef.current = null;
        }
        if (controller.signal.aborted) return;
        contextToSend = retrieval.context;
        userPromptToSend = retrieval.userPrompt;
        usedRetrieval = retrieval.usedRetrieval;
        setRetrievedByMode((prev) => ({ ...prev, ask: retrieval.retrievedChunks }));
      }

      const messages: LLMMessage[] = [];
      if (prevTurns.length === 0) {
        const firstPrompt = buildUserPrompt({
          mode: 'ask',
          selected: activePayload.selectedText,
          context: contextToSend,
          userPrompt: userPromptToSend,
          question,
          kind: effectiveKind,
          codeLanguage: activePayload.codeLanguage,
        });
        askFirstPromptRef.current = firstPrompt;
        messages.push({ role: 'user', content: firstPrompt });
      } else {
        if (askFirstPromptRef.current) {
          messages.push({ role: 'user', content: askFirstPromptRef.current });
        }
        for (let i = 1; i < prevTurns.length; i += 1) {
          messages.push({ role: prevTurns[i].role, content: prevTurns[i].content });
        }
        messages.push({ role: 'user', content: question });
      }

      try {
        const result = await generateWithFallback({
          settings: settingsRef.current,
          options: {
            system: buildSystemPrompt(askLanguage, 'ask', effectiveKind, usedRetrieval),
            messages,
            maxTokens: ASK_MAX_TOKENS,
            temperature: DEFAULT_TEMPERATURE,
            stream: true,
            signal: controller.signal,
            onToken: (token) => {
              if (!controller.signal.aborted) {
                dispatch({ type: 'APPEND_ASK_TOKEN', token });
              }
            },
          },
          onResetStream: () => {
            if (!controller.signal.aborted) {
              dispatch({ type: 'RESET_ASK_STREAM' });
            }
          },
        });

        if (controller.signal.aborted) return;

        let historyId: string | undefined;
        if (
          !activePayload.isIncognito &&
          result.text.trim() &&
          settingsRef.current.saveHistory !== false
        ) {
          const [usedProvider, usedModel] = result.providerLabel.includes('/')
            ? result.providerLabel.split('/', 2)
            : [settingsRef.current.provider, getMainModelName(settingsRef.current)];
          historyId = createRecordId();
          await addHistoryEntry({
            id: historyId,
            selectedText: activePayload.selectedText,
            mode: 'ask',
            kind: effectiveKind,
            codeLanguage: activePayload.codeLanguage,
            latex: activePayload.latex,
            language: askLanguage,
            answer: `Q: ${question}\n\n${result.text}`,
            provider: usedProvider,
            model: usedModel,
            pageTitle: activePayload.pageTitle ?? '',
            domain: extractDomain(activePayload.pageUrl),
            pageUrl: settingsRef.current.storeFullUrl ? activePayload.pageUrl : undefined,
            createdAt: Date.now(),
          });
        }

        dispatch({
          type: 'FINISH_ASK_SUCCESS',
          text: result.text,
          language: askLanguage,
          fallbackLabel: result.usedFallback ? result.providerLabel : null,
          fallbackNotice: result.notice ?? null,
          isTruncated: result.truncated,
          historyId,
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof LLMError && err.code === 'ABORTED') return;
        dispatch({ type: 'FINISH_ASK_ERROR', error: toAssistantError(err) });
      } finally {
        if (abortMapRef.current.ask === controller) {
          abortMapRef.current.ask = null;
        }
      }
    },
    [activeMode, checkConfigured, kindOverride, payload, runSingleMode],
  );

  const reanswerLastAsk = useCallback(async () => {
    const turns = modesStateRef.current.ask.turns;
    const lastUserTurn = [...turns].reverse().find((t) => t.role === 'user');
    if (lastUserTurn) {
      await submitInput(lastUserTurn.content);
    }
  }, [submitInput]);

  const toggleSaveTerm = useCallback(async () => {
    if (!payload?.selectedText || payload.isIncognito) return;

    const currentSavedId =
      activeMode === 'ask'
        ? modesStateRef.current.ask.savedTermId
        : modesStateRef.current[activeMode].savedTermId;

    if (currentSavedId) {
      await deleteSavedTerm(currentSavedId);
      dispatch({ type: 'SET_SAVED_TERM', mode: activeMode, savedTermId: null });
      return;
    }

    const answerToSave =
      activeMode === 'ask'
        ? modesStateRef.current.ask.turns
            .map((t) => (t.role === 'user' ? `Q: ${t.content}` : t.content))
            .join('\n\n')
        : modesStateRef.current[activeMode].answer;

    if (!answerToSave.trim()) return;

    const historyId =
      activeMode === 'ask'
        ? modesStateRef.current.ask.historyId
        : modesStateRef.current[activeMode].historyId;

    const id = createRecordId();
    const effectiveKind = kindOverride ?? payload.kind ?? 'text';
    await saveTerm({
      id,
      term: payload.selectedText,
      mode: activeMode,
      kind: effectiveKind,
      codeLanguage: payload.codeLanguage,
      latex: payload.latex,
      language: modesStateRef.current[activeMode].language,
      answer: answerToSave,
      note: '',
      tags: [],
      sourceTitle: payload.pageTitle ?? '',
      sourceDomain: extractDomain(payload.pageUrl),
      createdAt: Date.now(),
      historyId,
    });
    dispatch({ type: 'SET_SAVED_TERM', mode: activeMode, savedTermId: id });
  }, [activeMode, kindOverride, payload]);

  const openStoredAnswer = useCallback(
    (entry: {
      selectedText: string;
      mode: ActionMode;
      kind?: SelectionKind;
      codeLanguage?: string;
      latex?: string;
      language: string;
      answer: string;
      pageTitle: string;
      domain: string;
      pageUrl?: string;
      historyId?: string;
      savedId?: string;
    }) => {
      cancelAllRequests();
      setKindOverride(null);
      setActiveMode(entry.mode);
      setPayload({
        action: entry.mode,
        selectedText: entry.selectedText,
        pageUrl: entry.pageUrl ?? (entry.domain ? `https://${entry.domain}` : 'saved'),
        pageTitle: entry.pageTitle,
        kind: entry.kind ?? 'text',
        codeLanguage: entry.codeLanguage,
        latex: entry.latex,
      });
      dispatch({
        type: 'LOAD_STORED_ENTRY',
        mode: entry.mode,
        language: entry.language,
        answer: entry.answer,
        historyId: entry.historyId,
        savedId: entry.savedId,
      });
    },
    [cancelAllRequests],
  );

  const regenerateWithoutEarlierMessages = useCallback(() => {
    if (!payload || activeMode === 'ask') return;
    const targetLang = modesStateRef.current[activeMode].language;
    void runSingleMode(payload, activeMode, settingsRef.current, targetLang, kindOverride, true);
  }, [activeMode, kindOverride, payload, runSingleMode]);

  const activeSingle = activeMode === 'ask' ? null : modesState[activeMode];
  const askState = modesState.ask;
  const activeLanguage = modesState[activeMode].language;
  const canReanswerAsk =
    activeMode === 'ask' &&
    !askState.isLoading &&
    askState.turns.some((t) => t.role === 'user') &&
    askState.lastAnsweredLanguage !== null &&
    askState.lastAnsweredLanguage !== askState.language;

  const effectiveKind: SelectionKind = kindOverride ?? payload?.kind ?? 'text';

  return {
    settings,
    payload,
    activeMode,
    effectiveKind,
    activeLanguage,
    canReanswerAsk,
    answer: activeSingle ? activeSingle.answer : '',
    askTurns: askState.turns,
    fallbackLabel: activeSingle ? activeSingle.fallbackLabel : askState.fallbackLabel,
    fallbackNotice: activeSingle ? activeSingle.fallbackNotice : askState.fallbackNotice,
    isTruncated: activeSingle ? activeSingle.isTruncated : askState.isTruncated,
    isSaved: Boolean(activeSingle ? activeSingle.savedTermId : askState.savedTermId),
    isLoading: activeSingle ? activeSingle.isLoading : askState.isLoading,
    error: activeSingle ? activeSingle.error : askState.error,
    retrievedChunks: retrievedByMode[activeMode],
    embedProgress,
    cancelEmbedding,
    regenerateWithoutEarlierMessages,
    selectMode,
    overrideKind,
    updateSettings,
    changeLanguage,
    setAsDefaultLanguage,
    reanswerLastAsk,
    submitInput,
    toggleSaveTerm,
    openStoredAnswer,
  };
}
