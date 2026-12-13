# Reading Assistant

**Understand anything without leaving what you're reading.**

![Version](https://img.shields.io/badge/version-v0.2.0-blue)
![License](https://img.shields.io/badge/license-MIT-green)

Reading Assistant is a lightweight Chrome extension that explains words, sentences, code snippets, and math formulas in a clean side panel using the surrounding page context—without modifying the page you are reading.

## Table of Contents

- [Screenshots](#screenshots)
- [What It Is & Problem It Solves](#what-it-is--problem-it-solves)
- [Features](#features)
- [Supported Sites & Limitations](#supported-sites--limitations)
- [Installation](#installation)
- [First-Time Setup](#first-time-setup)
- [How to Use](#how-to-use)
- [Privacy](#privacy)
- [Troubleshooting](#troubleshooting)
- [For Developers](#for-developers)
- [Roadmap](#roadmap)
- [Contributing, License & Acknowledgements](#contributing-license--acknowledgements)

---

## Screenshots

| Meaning (Light Theme) | Explain with Background Card (Dark Theme) |
| --- | --- |
| ![Meaning in light theme](docs/images/meaning-light.png) | ![Explain with background card in dark theme](docs/images/explain-dark.png) |

| Code Explanation (Dark Theme) | Settings (Light Theme) |
| --- | --- |
| ![Code explanation in dark theme](docs/images/code-dark.png) | ![Settings in light theme](docs/images/settings-light.png) |

---

## What It Is & Problem It Solves

When you read technical articles, research papers, documentation, or AI chat replies, unfamiliar terms, math formulas, or dense code blocks often force you to open new tabs and lose your place.

Reading Assistant keeps you focused: select any text, pick **Meaning**, **Explain**, or **Ask**, and get a concise, context-aware answer in Chrome's Side Panel—using your own free API key or a local Ollama model.

---

## Features

- **Select Text -> Floating Menu**: Highlight text on any webpage to reveal a minimal **Meaning | Explain | Ask** toolbar in an isolated Shadow DOM (never alters page layout or scroll position).
- **On-Demand Side Panel**: Opens only when you click an action or the toolbar icon.
- **Context-Aware Answers**: Extracts nearby paragraphs on normal websites, conversation context on AI chat pages (ChatGPT, Gemini), and cleaned page text/page numbers in PDFs.
- **Built-in PDF Viewer (PDF.js)**: Automatically opens PDFs (including `.pdf` links, `arxiv.org/pdf/...`, and local `file://` PDFs) in a bundled, CSP-safe PDF.js viewer with selectable text, lazy page rendering, zoom, search (`Ctrl+F`), password prompt, and a one-click fallback to Chrome's built-in viewer.
- **Per-Mode Output Language**: Keep different output languages for Meaning, Explain, and Ask—works with any language (English, Bangla, Hindi, Arabic, Spanish, Japanese, etc.) with automatic `dir="auto"` RTL/LTR support.
- **"Before You Read This" Background Card**: Explain mode automatically surfaces up to 2 short prerequisite concepts when needed, and hides the card for simple terms.
- **Code & Formula Explanation**: Automatically detects code blocks (`<pre><code>`) and math formulas (KaTeX, MathJax, MathML, Wikipedia math), renders formulas cleanly with bundled KaTeX, and explains code/math step by step.
- **Read Aloud**: Built-in Web Speech API playback for the selected text with sentence chunking, live sentence highlighting, Play/Pause/Stop, speed control (`0.7x`–`1.3x`), and per-language voice selection.
- **Local History & Saved Terms with Search**: Automatically saves lookups in IndexedDB with fast multi-word, case-insensitive, accent-folded search, `<mark>` match highlighting, typo tolerance, star/note support, and JSON/CSV export.
- **Light / Dark Theme**: Follows your system theme by default or switches manually via the header Sun/Moon button and Settings (`System`, `Light`, `Dark`).
- **Free Providers + Automatic Fallback**: Supports Google Gemini, Groq, OpenRouter, Ollama (local), and any Custom OpenAI-compatible endpoint, with an optional fallback provider if your main provider fails or hits rate limits.
- **Privacy-First**: Zero analytics, zero backend servers of our own, and all keys/history stay in your browser.

---

## Supported Sites & Limitations

**Works on:**
- Normal websites, blogs, documentation, and Wikipedia
- AI chat interfaces with dedicated context adapters: **ChatGPT** (`chatgpt.com`) and **Google Gemini** (`gemini.google.com`)
- **PDF documents** (direct `.pdf` links, extensionless PDFs like `arxiv.org/pdf/...`, and local `file://` PDFs when enabled) via the bundled PDF.js viewer (can be toggled off in **Settings** → **Open PDFs in Reading Assistant viewer**)

**Does not work on (browser restrictions & PDF notes):**
- Chrome internal pages (`chrome://extensions`, `chrome://settings`, New Tab page)
- The Chrome Web Store (`chromewebstore.google.com`)
- **Scanned / image-only PDFs**: PDFs without an embedded text layer cannot be selected (the viewer displays a notice when detected).
- **Local `file://` PDFs**: Require enabling **Allow access to file URLs** on the Reading Assistant card in `chrome://extensions` → **Details**.

---

## Installation

> **Note:** Reading Assistant works in Google Chrome and Chromium-based browsers that support the Side Panel API (such as Microsoft Edge or Brave). Because it is loaded as an unpacked extension, Chrome may show a "Disable developer mode extensions" banner on startup.

### Install from Release Zip

1. Open the **Releases** page of this repository and download `reading-assistant-v0.2.0.zip`.
2. **Unzip** the downloaded file into a **permanent folder** on your computer (for example, `Documents/Extensions/reading-assistant`). **Do not delete this folder afterwards**—Chrome loads the extension directly from it.
3. Open Chrome and go to `chrome://extensions`.
4. Turn on **Developer mode** using the toggle in the top-right corner.
5. Click **Load unpacked** in the top-left.
6. Select the **unzipped folder** (the folder that directly contains `manifest.json`).
7. Click the **Extensions (puzzle piece)** icon in Chrome's toolbar and **pin** Reading Assistant for quick access.

### Update to a New Version

1. Download the new `reading-assistant-v<version>.zip` from Releases.
2. Unzip it and **replace the files inside your existing permanent folder** (keeping the same folder preserves your Extension ID and saved Settings/History).
3. Open `chrome://extensions` and click the **Reload** icon on the Reading Assistant card.
4. Refresh any open browser tabs.

### Remove the Extension

1. Open `chrome://extensions`.
2. Click **Remove** on the Reading Assistant card.
3. Delete the unzipped folder from your computer if you no longer need it.

---

## First-Time Setup

1. Click the **Reading Assistant** toolbar icon (or select text and click an action) to open the Side Panel.
2. Click the **⚙ (Settings)** button in the top-right of the panel.
3. Under **Main provider**, choose one of the supported providers:
   - **Gemini**: Get a free key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey), paste it into **API Key**, and pick a model from the dropdown.
   - **Groq**: Get a key at [console.groq.com/keys](https://console.groq.com/keys).
   - **OpenRouter**: Get a key at [openrouter.ai/keys](https://openrouter.ai/keys).
   - **Ollama (local, no API key needed)**:
     1. Install Ollama from [ollama.com](https://ollama.com).
     2. Pull a model, for example: `ollama pull qwen2.5:3b`
     3. Set the environment variable `OLLAMA_ORIGINS=chrome-extension://*` and restart Ollama:
        - **Windows (PowerShell)**: `[Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS", "chrome-extension://*", "User")`, then quit Ollama from the system tray and reopen it.
        - **macOS (Terminal)**: `launchctl setenv OLLAMA_ORIGINS "chrome-extension://*"`, then quit and reopen the Ollama app.
        - **Linux (systemd)**: Run `sudo systemctl edit ollama`, add `Environment="OLLAMA_ORIGINS=chrome-extension://*"` under `[Service]`, then run `sudo systemctl daemon-reload && sudo systemctl restart ollama`.
4. Click **Test connection** to verify your key, base URL, and model.
5. *(Optional)* Enable **Fallback provider** below the main provider so a second provider takes over automatically if the main one hits a rate limit or network error.

> **Free-tier note:** Free-tier limits, available models, and regional availability for Gemini, Groq, and OpenRouter change over time and may return `429` (rate limit/quota) or `403` (region/permission) errors.

---

## How to Use

1. **Select text** on any webpage—a small **Meaning | Explain | Ask** menu appears near your selection.
2. Click:
   - **Meaning**: Short dictionary-style meaning, synonyms, and in-context sense.
   - **Explain**: Clear explanation with an optional **"Before you read this"** background card, or step-by-step breakdown for code and math formulas.
   - **Ask**: Opens an empty chat input with quick suggestion chips so you can ask your own follow-up question.
3. **Change Language**: Use the language dropdown in the header (each mode keeps its own language).
4. **Read Aloud**: Click **🔊 Read** in the Selected text card to listen with sentence highlighting, Pause/Resume/Stop, and speed (`0.7x`–`1.3x`).
5. **Save & Search History**: Click **☆ Save** under any answer to bookmark it with notes. Open **History** or **Saved** from the header to search by word, answer text, domain, mode, or language.
6. **Switch Theme**: Click the **Moon / Sun** icon in the header to toggle Light and Dark themes, or select **System / Light / Dark** in Settings.

---

## Privacy

- **What is sent**: Only the text you select (and nearby page context if **Share page context with AI** is enabled) is sent directly from your browser to the AI provider you configured.
- **What stays in your browser**: Your API keys (`chrome.storage.local`), answer cache, lookup history, and saved terms (`IndexedDB`) stay strictly on your device.
- **No tracking**: There is no analytics, no telemetry, and no Reading Assistant backend server.
- **Deleting data**: You can delete individual items, clear history, clear the answer cache, or click **Delete all history and saved terms** in Settings.

> **Important warnings:**
> - Free-tier AI providers may log or use submitted prompts to improve their models—do **not** select passwords, personal data, or confidential documents.
> - **Never share your API keys** with anyone or commit them to a repository.

---

## Troubleshooting

| Problem | Cause & Fix |
| --- | --- |
| Floating menu does not appear on a page | Refresh the tab after installing or reloading the extension. Content scripts do not run on `chrome://` pages or the Chrome Web Store. |
| `"Extension was reloaded"` message | The extension was updated or reloaded while the tab was open. Refresh the webpage to reconnect. |
| `400` / `401` error | Invalid or missing API key or invalid model name. Open **Settings**, re-check your key/model, and click **Test connection**. |
| `403` error | Your key does not have access or the provider's free tier is restricted in your region. Try another model or enable a fallback provider. |
| `404` error | The selected model name or base URL endpoint was not found. Click **Refresh models** in Settings and pick a valid model. |
| `429` error | Rate limit or daily quota reached. Wait a minute, switch models, or configure a fallback provider. |
| Ollama connection fails | Ensure Ollama is running, `OLLAMA_ORIGINS=chrome-extension://*` is set, and Ollama was restarted after setting it. |
| No voice for a language (Read Aloud) | Your OS has no TTS voice installed for that language. Install the language voice in OS settings or click **Read with closest voice**. |
| Two copies of the extension in `chrome://extensions` | You loaded the extension from a second folder. Remove the duplicate copy so only one remains. |
| Settings lost after moving/renaming the folder | Moving the folder changes Chrome's unpacked extension path if the `"key"` is missing or a new copy was loaded. Always keep the same folder when updating. |
| Local `file://` PDF fails to load in viewer | Open `chrome://extensions`, click **Details** on Reading Assistant, and turn on **Allow access to file URLs**. |
| Protected or cross-origin PDF fails to load | Click **Open in Chrome's built-in viewer** in the PDF toolbar or error card to view the original PDF directly. |

---

## For Developers

### Requirements
- **Node.js 20+** and **npm**
- **Google Chrome / Chromium** (Playwright uses bundled Chromium for E2E tests)

### Setup & Commands

```bash
npm ci                 # Install dependencies
npm run dev            # Start Vite dev server
npm run build          # Type-check (tsc -b) and build production extension to dist/
npm run lint           # Run ESLint
npm run test           # Run Vitest unit tests
npm run test:e2e       # Build extension and run Playwright E2E tests (mocked providers)
npm run verify         # Run lint + unit tests + build + E2E tests
npm run ext:id         # Print the deterministic Extension ID from manifest.json key
npm run release        # Build and package release/reading-assistant-v<version>.zip
```

### Project Structure

```text
extension/
  manifest.json                 # MV3 manifest
  src/
    background/service-worker.ts
    content/
      index.ts                  # Selection listener & message bridge
      floating-menu.ts          # Shadow DOM floating menu
      extractor.ts              # Text, code, and formula context extractor
      adapters/                 # Site adapters + selectors.ts
    llm/                        # Providers (Gemini, OpenAI-compat, Ollama, Mock), prompts, parsers
    retrieval/                  # Cache store & text chunking
    shared/                     # Types, storage migration, IndexedDB, search, theme
    sidepanel/                  # React UI, hooks, Read Aloud, KaTeX rendering
scripts/                        # ext-id.mjs and release.mjs
tests/
  e2e/                          # Playwright extension E2E specs
  fixtures/                     # Local HTML test fixtures
```

### Platform Adapters & `selectors.ts`

All site-specific DOM selectors live in [extension/src/content/adapters/selectors.ts](extension/src/content/adapters/selectors.ts). Adapters in [extension/src/content/adapters/](extension/src/content/adapters/) are isolated and always fall back to [generic.ts](extension/src/content/adapters/generic.ts) if a site updates its DOM. To fix a broken selector for ChatGPT or Gemini, update only `selectors.ts` and run `npm run verify`.

### Loading the Dev Build

Run `npm run build` (or `npm run dev`), open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the `dist/` folder.

---

## Roadmap

- Additional site adapters (Claude, Perplexity, arXiv HTML)
- Customizable keyboard shortcuts and saved prompt presets
- Exportable study flashcards (Anki/Markdown)

## Contributing, License & Acknowledgements

Contributions are welcome via issues and pull requests. Please run `npm run verify` before submitting changes.

Licensed under the [MIT License](LICENSE). Built with React, TypeScript, Vite, Tailwind CSS, KaTeX, and `idb`.

## 📫 Connect with Me

- 💼 LinkedIn: https://www.linkedin.com/in/s-m-mahedi/
- 📧 Email: smsoad007@gmail.com
