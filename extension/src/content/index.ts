import type { RuntimeMessage } from '../shared/messages';
import { chatgptAdapter } from './adapters/chatgpt';
import { claudeAdapter } from './adapters/claude';
import { deepseekAdapter } from './adapters/deepseek';
import { geminiAdapter } from './adapters/gemini';
import type { PlatformAdapter, RestoreSidebar } from './adapters/types';
import { initSelectionController } from './selection-controller';

const ADAPTERS: ReadonlyArray<{ name: string; adapter: PlatformAdapter }> = [
  { name: 'chatgpt', adapter: chatgptAdapter },
  { name: 'gemini', adapter: geminiAdapter },
  { name: 'claude', adapter: claudeAdapter },
  { name: 'deepseek', adapter: deepseekAdapter },
];

let restoreSidebarFn: RestoreSidebar | null = null;

initSelectionController({ adapters: ADAPTERS });

if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message: RuntimeMessage) => {
    try {
      if (message.type === 'COLLAPSE_SIDEBAR') {
        if (!restoreSidebarFn) {
          const matched = ADAPTERS.find((entry) => entry.adapter.matches(window.location.href));
          if (matched) {
            restoreSidebarFn = matched.adapter.collapseSidebar();
          }
        }
      } else if (message.type === 'RESTORE_SIDEBAR') {
        if (restoreSidebarFn) {
          const restore = restoreSidebarFn;
          restoreSidebarFn = null;
          restore();
        }
      }
    } catch {
      // Never throw into host page (Hard Rule 6).
    }
  });
}
