# PROJECT BRIEF: Context-Aware Reading Assistant

Tagline: "Understand anything without leaving what you're reading."

## What it is
A Chrome extension (Manifest V3). While reading (AI chat answers, research papers, PDFs, docs, articles), the user selects any word/sentence/paragraph. A small action menu appears next to the selection. The user picks what they want (Meaning / Explain / Ask). A side panel then opens and shows a short answer (max 100 tokens) that is based on the context of what the user is reading.

## Problem
In a long AI chat (50-100 messages) or a paper, an unfamiliar term (e.g. "Catastrophic Forgetting") forces the user to leave the page, send a new message, read it, scroll back, and find their place again. This breaks reading flow.

## Solution
- The original page is never modified and the scroll position never changes.
- Select text -> action menu -> side panel opens with the answer.
- No always-visible sidebar. The panel opens only when needed.
- The host site's own left sidebar (e.g. ChatGPT chat history) auto-collapses while our panel is open, so page content is not squeezed. It is restored when our panel closes.

## Core differentiator
Not a dictionary, not a generic chatbot, not a simple "select and explain" tool. It understands the CONTEXT: which AI response the user is reading, the user prompt that produced it, and (only if needed) relevant older messages from the same conversation.

## Key capabilities
1. Select text -> action menu: Meaning | Explain | Ask.
2. Side panel with answer (max 100 tokens), follow-up questions, text input to ask anything about the selected/unknown text.
3. Any language for input and output (user sets default output language, can change anytime).
4. Context-aware: correct sense of ambiguous words (e.g. "Transformer" in ML vs electrical).
5. Works on ChatGPT, Gemini, Claude, DeepSeek, PDFs, articles, general sites.
6. Privacy-first, local model support (Ollama), free/open-source stack.

## Non-goals
Not a summarizer, not a full chatbot UI, not a translator-only tool, no browsing-history collection.

## Success criteria (for the competition demo)
- Select a term in a long ChatGPT answer -> correct, context-aware 100-token answer in under 3 seconds (local or API).
- Works on at least 2 AI chat platforms + 1 PDF + 1 normal website.
- Answer language switch works live (e.g. English text, Bangla answer).
- Original page and scroll position remain untouched.
