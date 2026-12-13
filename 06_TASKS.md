# TASKS (do in order, one at a time, test after each)

## Phase 0: Setup
- [ ] T0.1 Init Vite + React + TS extension project with MV3 manifest (sidePanel, storage, activeTab, scripting, host permissions).
- [ ] T0.2 Load unpacked in Chrome; background worker + empty side panel open from the toolbar icon.

## Phase 1: Select -> menu -> panel (core loop, no AI yet)
- [ ] T1.1 Content script: detect selection, show floating menu (Meaning / Explain / Ask) in Shadow DOM.
- [ ] T1.2 Click handler sends {action, selectedText, pageUrl} to background.
- [ ] T1.3 Background opens side panel and forwards payload; panel displays the selected text and action.
- [ ] T1.4 Manual text input in panel (no selection needed).

## Phase 2: LLM
- [ ] T2.1 Provider interface + Ollama provider + Gemini provider with streaming and AbortController.
- [ ] T2.2 Prompt builder (07_PROMPTS.md), max_tokens=100, language param.
- [ ] T2.3 Meaning and Explain rendering, loading/error states.
- [ ] T2.4 Ask mode + follow-up chat in panel.
- [ ] T2.5 Settings page: provider, key, default language, share-context toggle.

## Phase 3: Context
- [ ] T3.1 Generic extractor (paragraph, heading chain, page title).
- [ ] T3.2 ChatGPT adapter: current response, user prompt, message list.
- [ ] T3.3 Second adapter (Gemini or Claude).
- [ ] T3.4 Sidebar collapse/restore in adapters.
- [ ] T3.5 "Context used" preview toggle in the panel.

## Phase 4: Long conversation retrieval
- [ ] T4.1 Message chunking + BM25 keyword retrieval across earlier messages.
- [ ] T4.2 Embedding retrieval (transformers.js) fallback + IndexedDB cache.

## Phase 5: Extras
- [ ] T5.1 Explain sub-modes (simple, beginner, example, one sentence, technical).
- [x] T5.2 PDF.js viewer integration (bundled `pdfjs-dist` viewer, lazy page rendering, PDF context adapter, hybrid DNR + `webNavigation` redirect, tab-scoped bypass, Settings toggle, unit & E2E tests).
- [ ] T5.3 Answer cache, RTL support, dark mode.
- [ ] T5.4 DeepSeek adapter.

## Phase 6: Polish for competition
- [ ] T6.1 Demo script: 3 scenarios (ChatGPT long chat, PDF paper, article) + language switch.
- [ ] T6.2 README, screenshots, short demo video, privacy statement.
