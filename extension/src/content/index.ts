// Content script skeleton: log selected text on mouseup (no UI yet).
const DEBOUNCE_MS = 150;
let timerId: number | undefined;

document.addEventListener('mouseup', () => {
  try {
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
    }
    timerId = window.setTimeout(() => {
      try {
        const selection = window.getSelection();
        const text = selection?.toString().trim() ?? '';
        if (text.length > 0 && text.length <= 500) {
          console.log('[Reading Assistant] Selected text:', text);
        }
      } catch (err) {
        console.error('[Reading Assistant] Selection handler error:', err);
      }
    }, DEBOUNCE_MS);
  } catch (err) {
    console.error('[Reading Assistant] Mouseup listener error:', err);
  }
});

