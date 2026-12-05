import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchExtensionTest, type ExtensionTestContext } from './extension';

const ARTIFACTS_DIR = path.resolve(process.cwd(), 'tests/artifacts');

test.describe('Phase 2: LLM Streaming, Prompts, Language & Settings', () => {
  let ext: ExtensionTestContext;

  test.beforeEach(async () => {
    ext = await launchExtensionTest();
  });

  test.afterEach(async () => {
    const collectedErrors = [...ext.errors];
    await ext.close();
    expect(collectedErrors, `Unexpected console/page errors:\n${collectedErrors.join('\n')}`).toEqual([]);
  });

  test('shows missing key error state and opens Settings', async () => {
    const [sw] = ext.context.serviceWorkers();
    await sw.evaluate(async () => {
      await chrome.storage.local.set({
        settings: {
          schemaVersion: 2,
          provider: 'gemini',
          providers: { gemini: {} },
          outputLanguage: 'English',
          shareContext: true,
        },
      });
    });

    const page = await ext.context.newPage();
    ext.attachPageListeners(page, 'article-page');
    await page.goto(`${ext.baseUrl}/article.html`);

    const pBox = await page.locator('#p1').boundingBox();
    expect(pBox).not.toBeNull();
    if (!pBox) return;

    await page.mouse.move(pBox.x + 20, pBox.y + 12);
    await page.mouse.down();
    await page.mouse.move(pBox.x + 150, pBox.y + 12, { steps: 6 });
    await page.mouse.up();

    const explainBtn = page.locator('#ra-floating-menu-host button[data-action="explain"]');
    await expect(explainBtn).toBeVisible();
    await explainBtn.click();

    const panelPage = await ext.context.newPage();
    ext.attachPageListeners(panelPage, 'sidepanel');
    await panelPage.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);

    await expect(panelPage.getByTestId('error-banner')).toContainText('API key in Settings');
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'phase2-missing-key.png') });

    await panelPage.getByTestId('error-open-settings').click();
    await expect(panelPage.getByTestId('settings-view')).toBeVisible();
  });

  test('streams Explain & Meaning answers, switches language to Bangla, and handles follow-up', async () => {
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

    const page = await ext.context.newPage();
    ext.attachPageListeners(page, 'article-page');
    await page.goto(`${ext.baseUrl}/article.html`);

    const box = await page.locator('#p1').evaluate((el) => {
      const textNode = el.firstChild;
      if (!textNode || textNode.nodeType !== Node.TEXT_NODE) return null;
      const content = textNode.textContent ?? '';
      const target = 'catastrophic forgetting';
      const start = content.indexOf(target);
      if (start === -1) return null;
      const range = document.createRange();
      range.setStart(textNode, start);
      range.setEnd(textNode, start + target.length);
      const rect = range.getBoundingClientRect();
      return {
        startX: rect.left + 2,
        startY: rect.top + rect.height / 2,
        endX: rect.right - 2,
        endY: rect.top + rect.height / 2,
      };
    });

    expect(box).not.toBeNull();
    if (!box) return;

    await page.mouse.move(box.startX, box.startY);
    await page.mouse.down();
    await page.mouse.move(box.endX, box.endY, { steps: 10 });
    await page.mouse.up();

    const explainBtn = page.locator('#ra-floating-menu-host button[data-action="explain"]');
    await expect(explainBtn).toBeVisible();
    await explainBtn.click();

    const panelPage = await ext.context.newPage();
    ext.attachPageListeners(panelPage, 'sidepanel');
    await panelPage.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);

    // Explain format
    const answerEl = panelPage.getByTestId('answer-text');
    await expect(answerEl).toContainText('catastrophic forgetting');
    await expect(answerEl).toContainText('In this context:');
    await expect(answerEl).toContainText('English');
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'phase2-explain.png') });

    // Switch to Meaning
    await panelPage.getByTestId('mode-meaning').click();
    await expect(answerEl).toContainText('catastrophic forgetting (noun)');
    await expect(answerEl).toContainText('Meaning:');
    await expect(answerEl).toContainText('Synonyms:');

    // Switch language to Bangla
    await panelPage.getByTestId('language-select').selectOption('Bangla');
    await expect(answerEl).toContainText('Bangla');
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'phase2-meaning-bangla.png') });

    // Follow-up question
    await panelPage.getByTestId('manual-input').fill('Why does this happen?');
    await panelPage.getByTestId('manual-submit').click();

    const followUps = panelPage.getByTestId('ask-chat-list');
    await expect(followUps).toContainText('Why does this happen?');
    await expect(followUps).toContainText('Answer (English):');
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'phase2-followup.png') });
  });
});
