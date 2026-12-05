import { expect, test, type Page } from '@playwright/test';
import { startMockServer, type MockServerHandle } from '../mock-server';
import { launchExtensionTest, type ExtensionTestContext } from './extension';

async function dragSelectAndClick(
  page: Page,
  articleUrl: string,
  phrase: string,
  action: 'meaning' | 'explain' | 'ask',
) {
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

  const btn = page.locator(`#ra-floating-menu-host button[data-action="${action}"]`);
  await expect(btn).toBeVisible();
  await btn.click();
}

test.describe('Per-Mode Output Language', () => {
  let ext: ExtensionTestContext;
  let mockServer: MockServerHandle;

  test.beforeEach(async () => {
    ext = await launchExtensionTest();
    mockServer = await startMockServer();
  });

  test.afterEach(async () => {
    const collectedErrors = [...ext.errors];
    await ext.close();
    await mockServer.close();
    expect(collectedErrors, `Unexpected console/page errors:\n${collectedErrors.join('\n')}`).toEqual(
      [],
    );
  });

  test('keeps separate language per mode, preserves Settings default, and resets on new selection', async () => {
    const [sw] = ext.context.serviceWorkers();
    await sw.evaluate(
      async ({ url }) => {
        await chrome.storage.local.set({
          settings: {
            schemaVersion: 2,
            provider: 'gemini',
            providers: {
              gemini: {
                apiKey: 'AQ.LANG_TEST',
                model: 'gemini-2.5-flash-lite',
                baseUrl: url,
              },
            },
            outputLanguage: 'English',
            shareContext: true,
          },
        });
      },
      { url: mockServer.baseUrl },
    );

    const panelPage = await ext.context.newPage();
    ext.attachPageListeners(panelPage, 'sidepanel');
    await panelPage.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);

    const articlePage = await ext.context.newPage();
    ext.attachPageListeners(articlePage, 'article');

    // 1. Select word -> Meaning in English (req 0)
    mockServer.setScenarios([
      { kind: 'ok', answerText: 'Meaning in English.' },
      { kind: 'ok', answerText: 'Meaning in Bangla.' },
      { kind: 'ok', answerText: '[EXPLAIN]\nExplain in English.' },
      { kind: 'ok', answerText: '[EXPLAIN]\nExplain in Hindi.' },
      { kind: 'ok', answerText: 'New word Meaning in English.' },
    ]);

    await dragSelectAndClick(articlePage, `${ext.baseUrl}/article.html`, 'catastrophic forgetting', 'meaning');
    await expect(panelPage.getByTestId('language-select')).toHaveValue('English');
    await expect(panelPage.getByTestId('answer-text')).toHaveText('Meaning in English.');

    // 2. Change Meaning to Bangla -> only Meaning request goes out in Bangla (req 1)
    await panelPage.getByTestId('language-select').selectOption('Bangla');
    await expect(panelPage.getByTestId('answer-text')).toHaveText('Meaning in Bangla.');
    expect(mockServer.getRequests()).toHaveLength(2);
    expect(JSON.stringify(mockServer.getRequests()[1].body)).toContain('Answer in Bangla.');

    // 3. Switch to Explain -> dropdown shows English, Explain request goes out in English (req 2)
    await panelPage.getByTestId('mode-explain').click();
    await expect(panelPage.getByTestId('language-select')).toHaveValue('English');
    await expect(panelPage.getByTestId('answer-text')).toHaveText('Explain in English.');
    expect(mockServer.getRequests()).toHaveLength(3);
    expect(JSON.stringify(mockServer.getRequests()[2].body)).toContain('Answer in English.');

    // 4. Switch back to Meaning -> dropdown shows Bangla, Bangla answer shown with ZERO new requests!
    await panelPage.getByTestId('mode-meaning').click();
    await expect(panelPage.getByTestId('language-select')).toHaveValue('Bangla');
    await expect(panelPage.getByTestId('answer-text')).toHaveText('Meaning in Bangla.');
    expect(mockServer.getRequests()).toHaveLength(3);

    // 5. Switch to Explain, change Explain to Hindi (req 3) -> Meaning stays Bangla!
    await panelPage.getByTestId('mode-explain').click();
    await panelPage.getByTestId('language-select').selectOption('Hindi');
    await expect(panelPage.getByTestId('answer-text')).toHaveText('Explain in Hindi.');
    expect(mockServer.getRequests()).toHaveLength(4);
    expect(JSON.stringify(mockServer.getRequests()[3].body)).toContain('Answer in Hindi.');

    await panelPage.getByTestId('mode-meaning').click();
    await expect(panelPage.getByTestId('language-select')).toHaveValue('Bangla');
    await expect(panelPage.getByTestId('answer-text')).toHaveText('Meaning in Bangla.');

    // 6. Settings default is still English!
    await panelPage.getByTestId('settings-btn').click();
    await expect(panelPage.getByTestId('settings-language')).toHaveValue('English');
    await panelPage.getByTestId('settings-back').click();

    // 7. New selection -> all modes reset to Settings default (English)
    await dragSelectAndClick(
      articlePage,
      `${ext.baseUrl}/article.html`,
      'elastic weight consolidation',
      'meaning',
    );
    await expect(panelPage.getByTestId('language-select')).toHaveValue('English');
    await expect(panelPage.getByTestId('answer-text')).toHaveText('New word Meaning in English.');
    await panelPage.getByTestId('mode-ask').click();
    await expect(panelPage.getByTestId('language-select')).toHaveValue('English');
  });
});
