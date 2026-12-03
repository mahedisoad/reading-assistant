# TECH STACK (free / open-source first)

- Chrome Extension Manifest V3, chrome.sidePanel API (permissions: sidePanel, storage, activeTab, scripting)
- React + TypeScript + Vite (use @crxjs/vite-plugin or vite-plugin-web-extension)
- Tailwind CSS for panel UI; content-script UI in Shadow DOM with plain CSS
- LLM providers (user selectable):
  - Ollama local (free). Multilingual models: qwen2.5 (3b/7b), gemma2/gemma3, llama3.1. Use a multilingual one since any language is supported.
  - Gemini API free tier (good multilingual, easy fallback)
  - Any OpenAI-compatible endpoint (OpenRouter free models, etc.)
- Embeddings (only for long-chat retrieval): transformers.js with a multilingual MiniLM model (runs in browser), or Ollama nomic-embed-text
- Storage: chrome.storage.local (settings, key), IndexedDB via idb (cache, chunk index)
- PDF: PDF.js (open PDFs in an extension-provided viewer page so text selection and context work)
- Optional backend: Python + FastAPI (only if retrieval needs it). Not required for MVP.
- Testing: Vitest for extractor logic, manual test checklist for platforms
- Ollama note: set OLLAMA_ORIGINS=chrome-extension://* so the extension can call localhost.
