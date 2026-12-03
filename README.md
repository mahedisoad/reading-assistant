# Reading Assistant

Context-aware Chrome extension (Manifest V3) for understanding words, concepts, and passages without leaving what you are reading.

## Development

Install dependencies:

```bash
npm install
```

Run Vite dev server:

```bash
npm run dev
```

Build the extension into `dist/`:

```bash
npm run build
```

Run tests and linter:

```bash
npm run test
npm run lint
```

## Load in Chrome

1. Run `npm run build`.
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `dist` folder in this repository.

## LLM Setup

### Ollama (local, privacy-first)

1. Install [Ollama](https://ollama.com/).
2. Allow Chrome extension origins before starting Ollama:

```powershell
# PowerShell
$env:OLLAMA_ORIGINS="chrome-extension://*"
ollama serve
```

```bash
# macOS / Linux
OLLAMA_ORIGINS="chrome-extension://*" ollama serve
```

3. Pull the recommended multilingual model:

```bash
ollama pull qwen2.5:3b
```

### Gemini API (free tier)

1. Get an API key from [Google AI Studio](https://aistudio.google.com/apikey).
2. Enter the key in the extension's Settings panel (stored locally in `chrome.storage.local`).

