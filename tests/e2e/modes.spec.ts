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

test.describe('Meaning, Explain, and Ask Mode Separation', () => {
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

  test('Ask starts empty with 0 requests, chips fill input only, and modes keep separate state', async () => {
    const [sw] = ext.context.serviceWorkers();
    await sw.evaluate(
      async ({ url }) => {
        await chrome.storage.local.set({
          settings: {
            schemaVersion: 2,
            provider: 'gemini',
            providers: {
              gemini: {
                apiKey: 'AQ.MODE_TEST',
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

    // 1. Click Ask on floating menu -> panel opens with empty Ask view & ZERO requests
    await dragSelectAndClick(articlePage, `${ext.baseUrl}/article.html`, 'catastrophic forgetting', 'ask');
    await expect(panelPage.getByTestId('ask-empty-state')).toBeVisible();
    expect(mockServer.getRequests()).toHaveLength(0);

    // 2. Click suggestion chip -> fills input only, STILL zero requests
    await panelPage.getByTestId('ask-chip-0').click();
    await expect(panelPage.getByTestId('manual-input')).toHaveValue('Why is this important here?');
    expect(mockServer.getRequests()).toHaveLength(0);

    // 3. Send question -> 1 request, answer appears under question
    mockServer.setScenarios({ kind: 'ok', answerText: 'Ask answer about importance.' });
    await panelPage.getByTestId('manual-submit').click();
    await expect(panelPage.getByTestId('ask-user-turn')).toHaveText('Why is this important here?');
    await expect(panelPage.getByTestId('ask-assistant-turn')).toHaveText(
      'Ask answer about importance.',
    );
    expect(mockServer.getRequests()).toHaveLength(1);

    // 4. Switch to Meaning -> generates Meaning (1 more request, total 2)
    mockServer.setScenarios({
      kind: 'ok',
      answerText:
        'catastrophic forgetting (noun)\nMeaning: Overwriting old knowledge.\nSynonyms: interference\nIn this context: Loss of prior task accuracy.',
    });
    await panelPage.getByTestId('mode-meaning').click();
    await expect(panelPage.getByTestId('answer-text')).toContainText('Meaning: Overwriting old knowledge.');
    await expect(panelPage.getByTestId('background-card')).toHaveCount(0);
    expect(mockServer.getRequests()).toHaveLength(2);
    const meaningPrompt = JSON.stringify(mockServer.getRequests()[1].body);
    expect(meaningPrompt).toContain('Do NOT include any background block');

    // 5. Switch to Explain -> generates Explain (total 3)
    mockServer.setScenarios({
      kind: 'ok',
      answerText: '[BACKGROUND]\n- Continual Learning: Sequential training.\n[EXPLAIN]\nDetailed explanation.',
    });
    await panelPage.getByTestId('mode-explain').click();
    await expect(panelPage.getByTestId('background-card')).toBeVisible();
    await expect(panelPage.getByTestId('answer-text')).toHaveText('Detailed explanation.');
    expect(mockServer.getRequests()).toHaveLength(3);

    // 6. Switch back Ask -> Meaning -> Explain -> ZERO extra requests, each keeps its own content!
    await panelPage.getByTestId('mode-ask').click();
    await expect(panelPage.getByTestId('ask-assistant-turn')).toHaveText(
      'Ask answer about importance.',
    );
    await panelPage.getByTestId('mode-meaning').click();
    await expect(panelPage.getByTestId('answer-text')).toContainText('Meaning: Overwriting old knowledge.');
    await panelPage.getByTestId('mode-explain').click();
    await expect(panelPage.getByTestId('answer-text')).toHaveText('Detailed explanation.');
    expect(mockServer.getRequests()).toHaveLength(3);

    // 7. Select new text -> all modes reset
    mockServer.setScenarios({
      kind: 'ok',
      answerText: 'elastic weight consolidation (noun)\nMeaning: Regularization method.\nSynonyms: EWC\nIn this context: Protects weights.',
    });
    await dragSelectAndClick(
      articlePage,
      `${ext.baseUrl}/article.html`,
      'elastic weight consolidation',
      'meaning',
    );
    await expect(panelPage.getByTestId('answer-text')).toContainText('Regularization method.');
    await panelPage.getByTestId('mode-ask').click();
    await expect(panelPage.getByTestId('ask-empty-state')).toBeVisible();
  });
});
