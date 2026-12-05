# REQUIREMENTS

## Must-have (MVP)
- M1. Text selection detection on any page. On selection, show a small floating action menu near the selection with 3 buttons: Meaning, Explain, Ask.
- M2. Clicking an option opens the Chrome side panel (via chrome.sidePanel) and sends the selected text + extracted context to it.
- M3. Meaning: returns part of speech, short definition, 1-3 synonyms, and the sense used in this context. Language = user's chosen language.
- M4. Explain: short context-aware explanation. Format: definition line + "In this context:" line.
- M5. Ask: user types a question about the selected text; answer uses the same context.
- M6. HARD LIMIT: Meaning answers are max 130 tokens (~80 words), Explain answers are max 225 tokens (~140 words total including up to 2 short prerequisite lines), Explain for code/formula is max 350 tokens (`CODE_FORMULA_MAX_TOKENS=350`, ~220 words), and Ask/follow-up answers are max 200 tokens (~120 words). Never cut mid-sentence: instruct the model to finish within the limit (shorter for non-English languages).
- M7. Side panel also has a text input where the user can type any word/sentence/concept (without selecting) and choose Meaning / Explain / Ask.
- M8. Follow-up questions in the panel (conversation kept in panel state, same context).
- M9. Any language: output language selector (default stored in settings), input can be any language, answer in the language the user chose; if the user types a question in another language, reply in that language.
- M10. Panel can be resized, opened, closed, reopened (native side panel behavior).
- M11. Host-site sidebar auto-collapse while panel is open, restore on close (per-platform adapter; if it fails, do nothing, never break the page).
- M12. AI chat context extraction for ChatGPT and one more platform (Gemini or Claude): current response, its user prompt, then older messages only if needed.
- M13. Settings: provider choice (Ollama local / Gemini free API / OpenAI-compatible), API key, language, context-sharing toggle.

## Should-have
- S1. Explain modes: simple, beginner, real-life example, one sentence, technical.
- S2. Semantic retrieval from older messages (embeddings) for long conversations.
- S3. PDF support via PDF.js viewer page.
- S4. Cache of previous answers (IndexedDB) keyed by term + context hash.
- S5. Show "context used" preview so the user sees what was sent to the AI.

## Nice-to-have
- N1. Highlight words the user looked up earlier.
- N2. Export looked-up terms as a glossary.
- N3. Keyboard shortcut to open panel.
- N4. Remaining platforms: DeepSeek, others.

## Out of scope
Page modification (no inline highlights/tooltips injected into content except our own floating menu), collecting browsing history, user accounts.

## Non-functional
- Latency: first token < 2s on API, < 5s on local model.
- Privacy: only selected text + minimal context leaves the device; user can turn off context sharing; no analytics.
- Never throw errors into the host page; wrap content script in try/catch; own UI in Shadow DOM.
