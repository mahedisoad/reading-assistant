import { expect, test, type Page } from '@playwright/test';
import { launchExtensionTest, type ExtensionTestContext } from './extension';

async function dragSelectPhrase(page: Page, url: string, selector: string, phrase: string) {
  await page.goto(url);
  const box = await page.locator(selector).evaluate((el, targetPhrase) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const textNode = walker.nextNode();
    if (!textNode || textNode.nodeType !== Node.TEXT_NODE) return null;
    const content = textNode.textContent ?? '';
    const start = content.indexOf(targetPhrase);
    if (start === -1) return null;
    const end = start + targetPhrase.length;
    const range = document.createRange();
    range.setStart(textNode, start);
    range.setEnd(textNode, end);
    const rects = range.getClientRects();
    if (rects.length === 0) return null;
    const first = rects[0];
    const last = rects[rects.length - 1];
    return {
      startX: first.left + 2,
      startY: first.top + first.height / 2,
      endX: last.right - 2,
      endY: last.top + last.height / 2,
    };
  }, phrase);

  expect(box).not.toBeNull();
  if (!box) return;

  await page.mouse.move(box.startX, box.startY);
  await page.mouse.down();
  await page.mouse.move(box.endX, box.endY, { steps: 8 });
  await page.mouse.up();
}

test.describe('History & Saved Search', () => {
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

  test('searches Transformer across Meaning/Explain, highlights matches in light/dark, handles empty & live updates, and searches Saved', async () => {
    const [sw] = ext.context.serviceWorkers();
    await sw.evaluate(async () => {
      await chrome.storage.local.set({
        settings: {
          schemaVersion: 2,
          provider: 'mock',
          outputLanguage: 'English',
          shareContext: true,
          saveHistory: true,
          theme: 'light',
        },
      });
    });

    const panelPage = await ext.context.newPage();
    ext.attachPageListeners(panelPage, 'panel-history-search');
    await panelPage.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);

    // Run Explain and Meaning on "Transformer" via MockProvider
    await panelPage.getByTestId('mode-explain').click();
    await panelPage.getByTestId('manual-input').fill('Transformer');
    await panelPage.getByTestId('manual-submit').click();
    await expect(panelPage.getByTestId('answer-text')).toBeVisible();
    await panelPage.getByTestId('save-term-btn').click();
    await expect(panelPage.getByTestId('save-term-btn')).toContainText('Saved');

    await panelPage.getByTestId('mode-meaning').click();
    await expect(panelPage.getByTestId('answer-text')).toBeVisible();

    // Open History
    await panelPage.getByTestId('nav-history').click();
    await expect(panelPage.getByTestId('history-view')).toBeVisible();
    await expect(panelPage.getByTestId('history-item')).toHaveCount(2);

    // Search "transformer" -> both records appear with highlighted match and count
    const searchInput = panelPage.getByTestId('history-search');
    await searchInput.fill('transformer');
    await expect(panelPage.getByTestId('history-result-count')).toHaveText('2 results');
    await expect(panelPage.getByTestId('history-item')).toHaveCount(2);
    const firstMark = panelPage.getByTestId('search-highlight').first();
    await expect(firstMark).toHaveText(/Transformer/i);

    // Verify highlight is clearly styled in light and dark themes
    const lightMarkBg = await firstMark.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(lightMarkBg).not.toBe('rgba(0, 0, 0, 0)');
    await panelPage.getByTestId('theme-toggle').click();
    await expect(panelPage.locator('html')).toHaveAttribute('data-theme', 'dark');
    const darkMarkBg = await firstMark.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(darkMarkBg).not.toBe('rgba(0, 0, 0, 0)');
    expect(darkMarkBg).not.toBe(lightMarkBg);

    // Search prefix "trans" -> still found
    await searchInput.fill('trans');
    await expect(panelPage.getByTestId('history-item')).toHaveCount(2);

    // Search "xyzabc" -> empty state + Clear search button
    await searchInput.fill('xyzabc');
    await expect(panelPage.getByTestId('history-no-matches')).toContainText("No matches for 'xyzabc'");
    await panelPage.getByTestId('history-clear-search').click();
    await expect(searchInput).toHaveValue('');
    await expect(panelPage.getByTestId('history-item')).toHaveCount(2);

    // Add a new answer from a web page while History is still open -> updates live without reopening
    const fixturePage = await ext.context.newPage();
    ext.attachPageListeners(fixturePage, 'fixture-live-history');
    await dragSelectPhrase(fixturePage, `${ext.baseUrl}/article.html`, '#p1', 'Neural');
    await fixturePage.locator('#ra-floating-menu-host button[data-action="explain"]').click();
    await expect(panelPage.getByTestId('history-item')).toHaveCount(3);

    // Saved view search works with highlighting
    await panelPage.getByTestId('nav-saved').click();
    await expect(panelPage.getByTestId('saved-view')).toBeVisible();
    await panelPage.getByTestId('saved-search').fill('trans');
    await expect(panelPage.getByTestId('saved-result-count')).toHaveText('1 result');
    await expect(panelPage.getByTestId('search-highlight').first()).toHaveText(/Trans/i);
  });
});
