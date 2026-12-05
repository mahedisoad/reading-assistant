import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchExtensionTest, type ExtensionTestContext } from './extension';

const ARTIFACTS_DIR = path.resolve(process.cwd(), 'tests/artifacts');

test.describe('Phase 3: Chat Adapter, Context Used & Sidebar Collapse', () => {
  let ext: ExtensionTestContext;

  test.beforeEach(async () => {
    ext = await launchExtensionTest();
  });

  test.afterEach(async () => {
    const collectedErrors = [...ext.errors];
    await ext.close();
    expect(collectedErrors, `Unexpected console/page errors:\n${collectedErrors.join('\n')}`).toEqual([]);
  });

  test('extracts chat context + user prompt, collapses sidebar on open, and restores on close', async () => {
    const [sw] = ext.context.serviceWorkers();
    await sw.evaluate(async () => {
      await chrome.storage.local.set({
        settings: {
          provider: 'mock',
          outputLanguage: 'English',
          shareContext: true,
        },
      });
    });

    const chatPage = await ext.context.newPage();
    ext.attachPageListeners(chatPage, 'fake-chat');
    await chatPage.goto(`${ext.baseUrl}/fake-chat.html`);

    const initialScrollY = await chatPage.evaluate(() => window.scrollY);
    const initialMessagesText = await chatPage
      .locator('[data-message-author-role]')
      .allTextContents();

    // Verify sidebar starts visible.
    await expect(chatPage.locator('#chat-sidebar')).toBeVisible();

    // Drag-select "Transformer" inside the assistant answer.
    const box = await chatPage
      .locator('[data-message-author-role="assistant"] strong')
      .first()
      .boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;

    await chatPage.mouse.move(box.x + 2, box.y + box.height / 2);
    await chatPage.mouse.down();
    await chatPage.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 8 });
    await chatPage.mouse.up();

    const explainBtn = chatPage.locator('#ra-floating-menu-host button[data-action="explain"]');
    await expect(explainBtn).toBeVisible();
    await explainBtn.click();

    // Open side panel (simulates panel opening and connecting its port).
    const panelPage = await ext.context.newPage();
    ext.attachPageListeners(panelPage, 'sidepanel');
    await panelPage.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);

    // Sidebar on fake-chat.html should now be collapsed.
    await expect(chatPage.locator('#chat-sidebar')).toBeHidden();

    // Context used preview should show both the assistant response and the user prompt.
    await panelPage.getByTestId('context-toggle').click();
    const preview = panelPage.getByTestId('context-preview');
    await expect(preview).toBeVisible();
    await expect(preview).toContainText('Why do large language models use attention?');
    await expect(preview).toContainText('In modern sequence modeling, the Transformer architecture');
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'phase3-context-preview.png') });

    // Close panel -> port disconnects -> sidebar is restored.
    await panelPage.close();
    await expect(chatPage.locator('#chat-sidebar')).toBeVisible();
    await chatPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'phase3-sidebar-restored.png') });

    // Verify page scroll position and message DOM content are completely unchanged.
    const finalScrollY = await chatPage.evaluate(() => window.scrollY);
    const finalMessagesText = await chatPage
      .locator('[data-message-author-role]')
      .allTextContents();
    expect(finalScrollY).toBe(initialScrollY);
    expect(finalMessagesText).toEqual(initialMessagesText);
  });
});
