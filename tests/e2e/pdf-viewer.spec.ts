import { expect, test } from '@playwright/test';
import { launchExtensionTest, type ExtensionTestContext } from './extension';

test.describe('PDF Viewer & Automatic Redirect', () => {
  let ext: ExtensionTestContext;

  test.beforeEach(async () => {
    ext = await launchExtensionTest();
  });

  test.afterEach(async () => {
    const collectedErrors = [...ext.errors];
    await ext.close();
    expect(collectedErrors, `Unexpected console/page errors:\n${collectedErrors.join('\n')}`).toEqual([]);
  });

  test('redirects PDF navigation to viewer, selects text, shows mocked answer, bypasses, and respects setting OFF', async () => {
    const [sw] = ext.context.serviceWorkers();
    await sw.evaluate(async () => {
      await chrome.storage.local.set({
        settings: {
          provider: 'mock',
          outputLanguage: 'English',
          shareContext: true,
          openPdfsInViewer: true,
        },
      });
    });

    // Give DNR dynamic rules a brief moment to sync after storage write.
    await expect
      .poll(async () =>
        sw.evaluate(async () => {
          const rules = await chrome.declarativeNetRequest.getDynamicRules();
          return rules.length;
        }),
      )
      .toBeGreaterThan(0);

    const pdfUrl = `${ext.baseUrl}/sample.pdf`;
    const page = await ext.context.newPage();
    ext.attachPageListeners(page, 'pdf-viewer');

    // (1) Navigating to sample.pdf lands on our extension viewer.
    await page.goto(pdfUrl);
    await expect(page).toHaveURL(
      new RegExp(`^chrome-extension://${ext.extensionId}/src/pdf-viewer/viewer\\.html\\?file=`),
    );

    // Wait for PDF.js to render the text layer.
    const textSpan = page.locator('.ra-pdf-page .textLayer span').first();
    await expect(textSpan).toBeVisible({ timeout: 15_000 });

    // (2) Selecting text in the text layer shows the floating menu.
    const box = await page.locator('.ra-pdf-page .textLayer').evaluate((layer) => {
      const spans = Array.from(layer.querySelectorAll('span'));
      const targetSpan = spans.find((s) => (s.textContent ?? '').includes('Attention'));
      if (!targetSpan || !targetSpan.firstChild) {
        return null;
      }
      const text = targetSpan.firstChild.textContent ?? '';
      const range = document.createRange();
      range.setStart(targetSpan.firstChild, 0);
      range.setEnd(targetSpan.firstChild, Math.min(text.length, 20));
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
    await page.mouse.move(box.endX, box.endY, { steps: 8 });
    await page.mouse.up();

    const host = page.locator('#ra-floating-menu-host');
    await expect(host).toBeAttached();
    const explainBtn = host.locator('button[data-action="explain"]');
    await expect(explainBtn).toBeVisible();

    // (3) Clicking Explain stores selection with original PDF URL and renders mocked answer in Side Panel.
    await explainBtn.click();
    await expect(explainBtn).toBeHidden();

    const stored = await sw.evaluate(async () => {
      const res = await chrome.storage.session.get('latestSelection');
      return res.latestSelection as {
        action?: string;
        selectedText?: string;
        pageUrl?: string;
      } | undefined;
    });
    expect(stored?.action).toBe('explain');
    expect(stored?.selectedText).toContain('Attention');
    expect(stored?.pageUrl).toBe(pdfUrl);

    const panelPage = await ext.context.newPage();
    ext.attachPageListeners(panelPage, 'sidepanel');
    await panelPage.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);
    await expect(panelPage.getByTestId('selected-text')).toContainText('Attention');
    await expect(panelPage.getByTestId('answer-text')).toBeVisible({ timeout: 10_000 });
    await panelPage.close();

    // (4) Bypass link opens original PDF without redirecting back to the viewer.
    await page.getByTestId('open-builtin-viewer').click();
    await expect(page).toHaveURL(pdfUrl, { timeout: 10_000 });

    // (5) Turning the setting OFF disables the redirect.
    await sw.evaluate(async () => {
      const res = await chrome.storage.local.get('settings');
      const current = (res.settings as Record<string, unknown>) ?? {};
      await chrome.storage.local.set({
        settings: { ...current, openPdfsInViewer: false },
      });
    });

    await expect
      .poll(async () =>
        sw.evaluate(async () => {
          const rules = await chrome.declarativeNetRequest.getDynamicRules();
          return rules.length;
        }),
      )
      .toBe(0);

    const page2 = await ext.context.newPage();
    ext.attachPageListeners(page2, 'pdf-disabled');
    await page2.goto(pdfUrl);
    await expect(page2).toHaveURL(pdfUrl);
  });
});
