import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchExtensionTest, type ExtensionTestContext } from './extension';

const ARTIFACTS_DIR = path.resolve(process.cwd(), 'tests/artifacts');

test.describe('Phase 1: Selection -> Floating Menu -> Side Panel', () => {
  let ext: ExtensionTestContext;

  test.beforeEach(async () => {
    ext = await launchExtensionTest();
  });

  test.afterEach(async () => {
    const collectedErrors = [...ext.errors];
    await ext.close();
    expect(collectedErrors, `Unexpected console/page errors:\n${collectedErrors.join('\n')}`).toEqual([]);
  });

  test('selects text with mouse drag, clicks Explain, and reads payload in side panel', async () => {
    const [swInit] = ext.context.serviceWorkers();
    await swInit.evaluate(async () => {
      await chrome.storage.local.set({
        settings: { provider: 'mock', outputLanguage: 'English', shareContext: true },
      });
    });

    const page = await ext.context.newPage();
    ext.attachPageListeners(page, 'article-page');

    await page.goto(`${ext.baseUrl}/article.html`);

    // Locate the target phrase in #p1 and drag across it with the mouse.
    const box = await page.locator('#p1').evaluate((el) => {
      const textNode = el.firstChild;
      if (!textNode || textNode.nodeType !== Node.TEXT_NODE) {
        return null;
      }
      const content = textNode.textContent ?? '';
      const target = 'catastrophic forgetting';
      const start = content.indexOf(target);
      if (start === -1) {
        return null;
      }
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

    // Assert floating menu appears in Shadow DOM with Meaning, Explain, Ask.
    const host = page.locator('#ra-floating-menu-host');
    await expect(host).toBeAttached();

    const explainBtn = host.locator('button[data-action="explain"]');
    const meaningBtn = host.locator('button[data-action="meaning"]');
    const askBtn = host.locator('button[data-action="ask"]');

    await expect(meaningBtn).toBeVisible();
    await expect(explainBtn).toBeVisible();
    await expect(askBtn).toBeVisible();

    await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'phase1-floating-menu.png') });

    // Click Explain and verify background stored the selection in chrome.storage.session.
    await explainBtn.click();

    await expect(explainBtn).toBeHidden();

    const [sw] = ext.context.serviceWorkers();
    const stored = await sw.evaluate(async () => {
      const res = await chrome.storage.session.get('latestSelection');
      return res.latestSelection as { action?: string; selectedText?: string } | undefined;
    });
    expect(stored?.action).toBe('explain');
    expect(stored?.selectedText).toContain('catastrophic forgetting');

    // Open side panel page in a new tab and verify it displays the selected text.
    const panelPage = await ext.context.newPage();
    ext.attachPageListeners(panelPage, 'sidepanel');

    await panelPage.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);
    await expect(panelPage.getByTestId('selected-text')).toContainText('catastrophic forgetting');
    await expect(panelPage.getByTestId('active-action')).toContainText('explain');

    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'phase1-sidepanel.png') });

    // Test manual text input in panel with no active selection (T1.4).
    const freshPanel = await ext.context.newPage();
    ext.attachPageListeners(freshPanel, 'sidepanel-manual');
    await sw.evaluate(async () => {
      await chrome.storage.session.remove('latestSelection');
    });
    await freshPanel.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);
    await freshPanel.getByTestId('mode-meaning').click();
    await freshPanel.getByTestId('manual-input').fill('elastic weight consolidation');
    await freshPanel.getByTestId('manual-submit').click();

    await expect(freshPanel.getByTestId('selected-text')).toHaveText('elastic weight consolidation');
    await expect(freshPanel.getByTestId('active-action')).toContainText('meaning');

    await freshPanel.screenshot({ path: path.join(ARTIFACTS_DIR, 'phase1-manual-input.png') });
  });

  test('does not show menu in textarea and hides menu on Escape', async () => {
    const page = await ext.context.newPage();
    ext.attachPageListeners(page, 'article-page');

    await page.goto(`${ext.baseUrl}/article.html`);

    // Select inside textarea -> menu must NOT appear.
    const textarea = page.locator('#notes');
    const taBox = await textarea.boundingBox();
    expect(taBox).not.toBeNull();
    if (!taBox) return;

    await page.mouse.move(taBox.x + 10, taBox.y + 15);
    await page.mouse.down();
    await page.mouse.move(taBox.x + 120, taBox.y + 15, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(250);

    await expect(page.locator('#ra-floating-menu-host')).toHaveCount(0);

    // Select text on fake-chat.html and press Escape -> menu hides.
    await page.goto(`${ext.baseUrl}/fake-chat.html`);
    const pBox = await page.locator('[data-message-author-role="assistant"] p').first().boundingBox();
    expect(pBox).not.toBeNull();
    if (!pBox) return;

    await page.mouse.move(pBox.x + 20, pBox.y + 10);
    await page.mouse.down();
    await page.mouse.move(pBox.x + 140, pBox.y + 10, { steps: 5 });
    await page.mouse.up();

    const explainBtn = page.locator('#ra-floating-menu-host button[data-action="explain"]');
    await expect(explainBtn).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(explainBtn).toBeHidden();
  });
});

