import type { ResolvedTheme } from '../shared/theme';
import type { ActionMode } from '../shared/types';

export interface FloatingMenuCallbacks {
  onSelectAction: (action: ActionMode) => void;
}

const HOST_ID = 'ra-floating-menu-host';

const MENU_STYLES = `
  :host {
    all: initial;
    position: fixed;
    z-index: 2147483647;
    top: 0;
    left: 0;
    pointer-events: none;
    --ra-menu-bg: #ffffff;
    --ra-menu-border: #cbd5e1;
    --ra-menu-text: #0f172a;
    --ra-menu-hover: #f1f5f9;
    --ra-menu-focus: #2563eb;
    --ra-menu-shadow: 0 4px 16px rgba(15, 23, 42, 0.18), 0 0 0 1px rgba(15, 23, 42, 0.06);
  }
  :host([data-theme="dark"]) {
    --ra-menu-bg: #1e293b;
    --ra-menu-border: #475569;
    --ra-menu-text: #f8fafc;
    --ra-menu-hover: #334155;
    --ra-menu-focus: #60a5fa;
    --ra-menu-shadow: 0 6px 20px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.1);
  }
  .ra-menu {
    position: fixed;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 4px;
    border-radius: 8px;
    background: var(--ra-menu-bg);
    border: 1px solid var(--ra-menu-border);
    box-shadow: var(--ra-menu-shadow);
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    pointer-events: auto;
    user-select: none;
  }
  .ra-btn {
    appearance: none;
    border: none;
    background: transparent;
    color: var(--ra-menu-text);
    font-size: 12px;
    font-weight: 500;
    line-height: 1;
    padding: 6px 10px;
    border-radius: 6px;
    cursor: pointer;
    transition: background-color 120ms ease;
  }
  @media (prefers-reduced-motion: reduce) {
    .ra-btn {
      transition: none;
    }
  }
  .ra-btn:hover {
    background: var(--ra-menu-hover);
  }
  .ra-btn:focus-visible {
    outline: 2px solid var(--ra-menu-focus);
    outline-offset: 1px;
  }
`;

const ACTIONS: ReadonlyArray<{ action: ActionMode; label: string }> = [
  { action: 'meaning', label: 'Meaning' },
  { action: 'explain', label: 'Explain' },
  { action: 'ask', label: 'Ask' },
];

export class FloatingMenu {
  private host: HTMLDivElement | null = null;
  private menuEl: HTMLDivElement | null = null;
  private callbacks: FloatingMenuCallbacks;
  private resolvedTheme: ResolvedTheme = 'light';

  constructor(callbacks: FloatingMenuCallbacks) {
    this.callbacks = callbacks;
  }

  setTheme(theme: ResolvedTheme): void {
    this.resolvedTheme = theme;
    if (this.host) {
      this.host.setAttribute('data-theme', theme);
    }
    if (this.menuEl) {
      this.menuEl.setAttribute('data-theme', theme);
    }
  }

  show(rect: DOMRect): void {
    const { host, menuEl } = this.ensureMounted();
    host.setAttribute('data-theme', this.resolvedTheme);
    menuEl.setAttribute('data-theme', this.resolvedTheme);
    if (!host.isConnected) {
      document.documentElement.appendChild(host);
    }

    menuEl.style.display = 'inline-flex';
    // Position just below selection end, clamped to viewport.
    const menuRect = menuEl.getBoundingClientRect();
    const menuWidth = menuRect.width || 190;
    const menuHeight = menuRect.height || 34;
    const margin = 8;

    let left = rect.right - menuWidth / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - menuWidth - margin));

    let top = rect.bottom + margin;
    if (top + menuHeight + margin > window.innerHeight) {
      top = Math.max(margin, rect.top - menuHeight - margin);
    }

    menuEl.style.left = `${Math.round(left)}px`;
    menuEl.style.top = `${Math.round(top)}px`;
  }

  hide(): void {
    if (this.menuEl) {
      this.menuEl.style.display = 'none';
    }
  }

  isVisible(): boolean {
    return this.menuEl !== null && this.menuEl.style.display !== 'none';
  }

  containsTarget(target: EventTarget | null): boolean {
    if (!this.host || !(target instanceof Node)) {
      return false;
    }
    return target === this.host || this.host.contains(target);
  }

  private ensureMounted(): { host: HTMLDivElement; menuEl: HTMLDivElement } {
    if (this.host && this.menuEl) {
      return { host: this.host, menuEl: this.menuEl };
    }

    const existing = document.getElementById(HOST_ID);
    if (existing instanceof HTMLDivElement) {
      existing.remove();
    }

    const host = document.createElement('div');
    host.id = HOST_ID;
    host.setAttribute('data-theme', this.resolvedTheme);
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = MENU_STYLES;

    const menuEl = document.createElement('div');
    menuEl.className = 'ra-menu';
    menuEl.setAttribute('data-theme', this.resolvedTheme);
    menuEl.setAttribute('role', 'toolbar');
    menuEl.setAttribute('aria-label', 'Reading Assistant actions');
    menuEl.style.display = 'none';

    for (const item of ACTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ra-btn';
      btn.textContent = item.label;
      btn.dataset.action = item.action;

      // Prevent mousedown from collapsing the text selection before click fires.
      btn.addEventListener('mousedown', (event) => {
        event.preventDefault();
      });

      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        this.callbacks.onSelectAction(item.action);
      });

      menuEl.appendChild(btn);
    }

    shadow.appendChild(style);
    shadow.appendChild(menuEl);

    this.host = host;
    this.menuEl = menuEl;
    return { host, menuEl };
  }
}
