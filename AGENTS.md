# RULES FOR THE AI CODING AGENT (copy to AGENTS.md / GEMINI.md in the project root)

Read 01_PROJECT_BRIEF.md, 02_REQUIREMENTS.md, 03_UI_SPEC.md, 04_ARCHITECTURE.md, 05_TECH_STACK.md, 07_PROMPTS.md before coding. Follow 06_TASKS.md in order.

## Hard rules
1. NEVER modify the host page content, layout, or scroll position. Our only injection is the floating menu in a Shadow DOM. No inline tooltips, no highlight wrappers around page text.
2. No always-visible sidebar. The side panel opens only after the user picks Meaning / Explain / Ask (or via toolbar icon / shortcut).
3. Every LLM answer must use the mode token limits (Meaning: 130, Explain: 225, Explain code/formula: 350, Ask/follow-up: 200) and the prompts in 07_PROMPTS.md.
4. Any language must work for input and output. Never hardcode English/Bangla only. Use dir="auto" for answers.
5. Privacy: send only the selected text and minimal context. Respect the "share context" toggle. Never log text or API keys. No analytics, no remote servers in MVP.
6. Platform adapters are isolated, selector strings live in selectors.ts only, and every adapter falls back to the generic extractor on failure. Never throw into the host page.
7. Use TypeScript strict mode. No `any` unless commented. Small files, clear names, shared types in shared/types.ts.
8. chrome.sidePanel.open must be called from a user-gesture handler; do not call it from timers.
9. Free/open-source dependencies only. Ask before adding any paid service.

## Workflow
- Work on one task from 06_TASKS.md at a time; after each task tell me what to test manually in Chrome.
- When something is unclear, ask one short question instead of guessing.
- Show a short summary of changed files after each task.
- Do not refactor unrelated code. Keep the extension buildable at all times (npm run build must pass).
