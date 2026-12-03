# UI SPEC

## Flow
1. User selects text on any page.
2. A small floating action menu (Shadow DOM, does not shift page layout, position: fixed/absolute near selection end) shows 3 buttons:
   [ Meaning ]  [ Explain ]  [ Ask ]
3. User clicks one:
   - Meaning / Explain: panel opens and immediately starts generating.
   - Ask: panel opens with the selected text pinned at top and the input focused.
4. Host sidebar (e.g. ChatGPT history) collapses so the page keeps its readable width. Restored when the panel closes.
5. User reads answer, closes panel, continues reading. Scroll position unchanged.

## Floating menu
- Appears only for selections of 1 to ~500 characters, after mouseup/selectionchange with a short debounce.
- Disappears on click elsewhere, Esc, or scroll beyond threshold.
- Does not appear inside inputs/textareas or our own UI.
- Must not alter or wrap the selected DOM nodes.

## Side panel layout (top to bottom)
1. Header: title, language dropdown (any language, searchable), settings icon.
2. Selected text card: shows the selected text (truncated, expandable), small "context used" toggle.
3. Mode tabs: Meaning | Explain | Ask.
4. Explain sub-modes (chips): Simple, Beginner, Example, One sentence, Technical.
5. Answer area (max 100 tokens, streamed). Format for Explain:
   **Term**
   One-line definition.
   **In this context:** one or two lines.
   Format for Meaning: part of speech, short definition, synonyms, sense in this context.
6. Follow-up chat list + input box at bottom ("Ask anything about this text..."). The same input works for manually typed words with no selection.
7. States: empty, loading (skeleton), error (key missing / model offline), answer.

## Style
Clean, minimal, light and dark mode following system theme, readable font size 14-15px, no heavy animations. Support RTL languages (Arabic, Urdu) with dir="auto" on answer text.
