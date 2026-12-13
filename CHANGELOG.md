# Changelog

All notable changes to Reading Assistant are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-14

### Added
- **Built-in PDF Viewer (PDF.js)**: Bundled `pdfjs-dist` viewer page (`src/pdf-viewer/viewer.html`) with CSP-safe local worker, lazy `IntersectionObserver` page rendering, real selectable `.textLayer`, page navigation/input, zoom & fit-width, `Ctrl+F` in-document search, download button, password prompt, and light/dark theme sync.
- **Automatic PDF Redirect**: Hybrid `declarativeNetRequest` (`main_frame` `.pdf` URLs and known routes like `arxiv.org/pdf/*`, `openreview.net/pdf*`, `dl.acm.org/doi/pdf/*`) plus `webNavigation.onCommitted` fallback for `file://` PDFs and extensionless PDFs (verified via `HEAD` / ranged `GET`, skipping `Content-Disposition: attachment`).
- **PDF Context Extraction & Cleanup**: Dedicated PDF adapter that cleans hyphenated line breaks and broken lines, extracts surrounding page text, page number, and PDF title, and reuses the shared Shadow DOM floating menu and Side Panel flow.
- **Settings Toggle**: Added **Open PDFs in Reading Assistant viewer** (default ON) in Settings to enable or disable PDF redirects live.
- **Scanned PDF Notice & Bypass**: Displays a notice for image-only/scanned PDFs without a text layer, a `file://` permission hint ("Allow access to file URLs") when local file loading fails, and an **Open in Chrome's built-in viewer** tab-scoped bypass button.

## [0.1.0] - 2026-12-06

### Added
- Initial release of Reading Assistant (Chrome MV3): Shadow DOM floating menu (`Meaning | Explain | Ask`), on-demand Side Panel, context adapters (generic, ChatGPT, Gemini), per-mode output language, code/formula KaTeX rendering, Read Aloud, local History & Saved terms in IndexedDB, Light/Dark theme, multi-provider LLM support with automatic fallback, and long-conversation retrieval (BM25 + optional lazy embeddings).
