# ARCHITECTURE

## Components (Chrome MV3)
1. content script (per page)
   - Detects selection, draws floating menu (Shadow DOM).
   - Runs context extractor: picks platform adapter by hostname, else generic extractor.
   - Sends message to background: {action, selectedText, context}.
2. background service worker
   - Receives message, opens side panel (chrome.sidePanel.open must be called inside a user-gesture message handler; fallback: toolbar icon / shortcut).
   - Routes messages between content script and panel. Stores latest payload in chrome.storage.session.
3. side panel (React + TS)
   - Renders UI, calls LLM service, streams answer, manages follow-up chat state.
4. LLM service layer (in extension, provider adapters)
   - OllamaProvider (http://localhost:11434), GeminiProvider, OpenAICompatProvider. Common interface: generate({system, messages, maxTokens:100, stream}).
5. optional backend (FastAPI): only if embeddings/retrieval is too heavy for the extension. MVP does NOT need it.

## Context extraction
Generic page: take selection, its containing paragraph/section, nearest heading chain, page title, plus up to ~1500 chars around selection.

AI chat adapters (one file each, same interface):
interface PlatformAdapter {
  matches(url): boolean
  getMessages(): {role:'user'|'assistant', text, el}[]
  getCurrentMessage(selection): {assistantMsg, userPrompt, index}
  collapseSidebar(): Restore | null
}
- Find the message element that contains the selection (Range.commonAncestorContainer -> closest message container). That is the "current response".
- The user prompt = the nearest previous user message element.
- ChatGPT: messages have data-message-author-role="user|assistant" (verify in DevTools; selectors can change).
- Gemini / Claude / DeepSeek: inspect the DOM and write selectors in one config file (selectors.ts) so fixes are one-line changes.
- Keep selectors in config, with a fallback to the generic extractor if the adapter fails.

## Retrieval from long conversations (S2)
- Priority 1: current response + its user prompt (always sent).
- Priority 2: if the term does NOT appear in the current response (or answer confidence is low), search older messages:
  a. Cheap pass: keyword/BM25 match of the term across earlier messages.
  b. If still nothing: embedding search (transformers.js MiniLM multilingual or Ollama nomic-embed-text) over message chunks, top-k = 2-3 chunks.
- Index chunks lazily and cache in IndexedDB by conversation id + message hash. Total context budget ~1500 tokens.

## Prompt contract (see 07_PROMPTS.md)
Input: selected text, mode, output language, context (current response, user prompt, optional retrieved chunks). Output: max 100 tokens.

## Sidebar collapse
Adapter.collapseSidebar() clicks the host's own sidebar toggle only if it is currently open, returns a restore function. Called when panel opens, restore called when panel closes (panel sends 'closed' via port disconnect). Wrapped in try/catch; failure is silent.

## Data and privacy
- Nothing stored on a server. Settings and cache in chrome.storage.local / IndexedDB. API key in chrome.storage.local, never in content script, never logged.
- Only selected text + minimal context sent. "Share context" toggle off -> only the selected text is sent.
- Local-first: default provider Ollama if detected.

## Performance
- Debounce selection (150 ms). Lazy-load embeddings model. Cancel in-flight request when a new selection is made (AbortController). Cache identical (text+context hash+mode+lang).

## PDF Viewer & Automatic Redirect
- **Viewer page (`extension/src/pdf-viewer/`)**: Bundles `pdfjs-dist` and its local worker with Vite (MV3 CSP-safe, no remote code). Renders pages lazily via `IntersectionObserver` with a real `.textLayer` for selection, zoom/fit-width, `Ctrl+F` search, password prompt, scanned-PDF notice, and light/dark theme sync.
- **Shared selection flow**: Reuses `selection-controller.ts` (`FloatingMenu` in Shadow DOM) and `adapters/pdf.ts` (cleans hyphenated line breaks, extracts surrounding page text, page number, and PDF title; calls `chrome.sidePanel.open` directly from the user-gesture click handler).
- **Hybrid redirect (`extension/src/background/pdf-redirect.ts`)**:
  - `declarativeNetRequest` dynamic rules (`resourceTypes: ["main_frame"]`) instantly redirect `.pdf` URLs and known extensionless routes (`arxiv.org/pdf/*`, `openreview.net/pdf*`, `dl.acm.org/doi/pdf/*`).
  - `webNavigation.onCommitted` (`frameId === 0`) handles `file://` PDFs and probes suspicious extensionless URLs via `HEAD` (or `Range: bytes=0-0` `GET`), redirecting `Content-Type: application/pdf` while skipping `Content-Disposition: attachment`.
  - **Bypass & toggle**: "Open in Chrome's built-in viewer" sets a tab-scoped DNR session `allow` rule + bypass entry so the unmodified original URL opens without looping. Disabling **Open PDFs in Reading Assistant viewer** removes all dynamic rules and skips navigation redirects.
  - **Limitations**: `file://` PDFs require the user to enable *Allow access to file URLs* in `chrome://extensions`; extensionless URLs without PDF-like path/query hints are not probed on every normal webpage navigation to avoid extra `HEAD` requests.

## Folder structure
extension/
  manifest.json
  src/
    background/service-worker.ts
    content/{index.ts, floating-menu.ts, extractor.ts}
    content/adapters/{chatgpt.ts, gemini.ts, claude.ts, deepseek.ts, generic.ts, selectors.ts, types.ts}
    sidepanel/{index.html, App.tsx, components/, hooks/}
    llm/{provider.ts, ollama.ts, gemini.ts, openai-compat.ts, prompts.ts}
    retrieval/{chunk.ts, bm25.ts, embed.ts, store.ts}
    shared/{types.ts, storage.ts, messages.ts}
  vite.config.ts, tsconfig.json, package.json
