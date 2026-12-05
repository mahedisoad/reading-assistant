import { expect, test, type Page } from '@playwright/test';
import { launchExtensionTest, type ExtensionTestContext } from './extension';

async function dragSelectAndExplain(page: Page, articleUrl: string, phrase: string) {
  await page.goto(articleUrl);
  const box = await page.locator('#p1, #p2').evaluateAll((els, targetPhrase) => {
    for (const el of els) {
      const textNode = el.firstChild;
      if (!textNode || textNode.nodeType !== Node.TEXT_NODE) continue;
      const content = textNode.textContent ?? '';
      const start = content.indexOf(targetPhrase);
      if (start === -1) continue;
      const range = document.createRange();
      range.setStart(textNode, start);
      range.setEnd(textNode, start + targetPhrase.length);
      const rect = range.getBoundingClientRect();
      return {
        startX: rect.left + 2,
        startY: rect.top + rect.height / 2,
        endX: rect.right - 2,
        endY: rect.top + rect.height / 2,
      };
    }
    return null;
  }, phrase);

  expect(box).not.toBeNull();
  if (!box) return;

  await page.mouse.move(box.startX, box.startY);
  await page.mouse.down();
  await page.mouse.move(box.endX, box.endY, { steps: 8 });
  await page.mouse.up();

  const explainBtn = page.locator('#ra-floating-menu-host button[data-action="explain"]');
  await expect(explainBtn).toBeVisible();
  await explainBtn.click();
}

test.describe('Local History & Saved Terms', () => {
  let ext: ExtensionTestContext;

  test.beforeEach(async () => {
    ext = await launchExtensionTest();
  });

  test.afterEach(async () => {
    const collectedErrors = [...ext.errors];
    await ext.close();
    expect(collectedErrors, `Unexpected console/page errors:\n${collectedErrors.join('\n')}`).toEqual(
      [],
    );
  });

  test('saves answer to history without full URL, stars/unstars term, searches, and deletes', async () => {
    const [sw] = ext.context.serviceWorkers();
    await sw.evaluate(async () => {
      await chrome.storage.local.set({
        settings: {
          provider: 'mock',
          outputLanguage: 'English',
          shareContext: true,
          saveHistory: true,
          storeFullUrl: false,
        },
      });
    });

    const panelPage = await ext.context.newPage();
    ext.attachPageListeners(panelPage, 'sidepanel');
    await panelPage.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);

    const articlePage = await ext.context.newPage();
    ext.attachPageListeners(articlePage, 'article');
    await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`, 'catastrophic forgetting');

    await expect(panelPage.getByTestId('answer-text')).toContainText('catastrophic forgetting');

    // Star (save) the term
    await panelPage.getByTestId('save-term-btn').click();
    await expect(panelPage.getByTestId('save-term-btn')).toHaveText('★ Saved');

    // Check Saved view & edit note
    await panelPage.getByTestId('nav-saved').click();
    await expect(panelPage.getByTestId('saved-item')).toHaveCount(1);
    await panelPage.getByTestId('saved-search').fill('catastrophic');
    await expect(panelPage.getByTestId('saved-item')).toHaveCount(1);
    await panelPage.getByTestId('saved-note-edit').click();
    await panelPage.getByTestId('saved-note-input').fill('Review before exam');
    await panelPage.getByTestId('saved-note-save').click();
    await expect(panelPage.getByTestId('saved-view')).toContainText('Note: Review before exam');

    // Check History view, verify full pageUrl is NOT stored by default, and search works
    await panelPage.getByTestId('nav-history').click();
    await expect(panelPage.getByTestId('history-item')).toHaveCount(1);
    await panelPage.getByTestId('history-search').fill('forgetting');
    await expect(panelPage.getByTestId('history-item')).toHaveCount(1);

    // Verify in IndexedDB that pageUrl is undefined when storeFullUrl is false
    const storedHistory = await panelPage.evaluate(async () => {
      return await new Promise<Array<{ pageUrl?: string; domain: string }>>((resolve) => {
        const req = indexedDB.open('reading-assistant-db', 1);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('history', 'readonly');
          const allReq = tx.objectStore('history').getAll();
          allReq.onsuccess = () => resolve(allReq.result as Array<{ pageUrl?: string; domain: string }>);
        };
      });
    });
    expect(storedHistory).toHaveLength(1);
    expect(storedHistory[0].domain).toBe('127.0.0.1');
    expect(storedHistory[0].pageUrl).toBeUndefined();

    // Delete history item
    await panelPage.getByTestId('history-delete-btn').click();
    await expect(panelPage.getByTestId('history-empty')).toBeVisible();

    // Toggle saveHistory OFF in Settings -> new lookup writes nothing to history
    await panelPage.getByTestId('settings-btn').click();
    await panelPage.getByTestId('settings-save-history').uncheck();
    await panelPage.getByTestId('settings-save').click();
    await panelPage.getByTestId('settings-back').click();

    await dragSelectAndExplain(
      articlePage,
      `${ext.baseUrl}/article.html`,
      'elastic weight consolidation',
    );
    await expect(panelPage.getByTestId('answer-text')).toContainText('elastic weight consolidation');

    await panelPage.getByTestId('nav-history').click();
    await expect(panelPage.getByTestId('history-empty')).toBeVisible();
  });
});
