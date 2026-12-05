import { expect, test, type Page } from '@playwright/test';
import { startMockServer, type MockServerHandle } from '../mock-server';
import { launchExtensionTest, type ExtensionTestContext } from './extension';

async function dragSelectSelectorAndExplain(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;

  await page.mouse.move(box.x + 2, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 2, box.y + box.height - 4, { steps: 10 });
  await page.mouse.up();

  const explainBtn = page.locator('#ra-floating-menu-host button[data-action="explain"]');
  await expect(explainBtn).toBeVisible();
  await explainBtn.click();
}

test.describe('Code and Formula Explanation', () => {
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

  test('detects Python code block, sends 350 tokens, renders steps, detects KaTeX formula, and supports kind override', async () => {
    const [sw] = ext.context.serviceWorkers();
    await sw.evaluate(
      async ({ url }) => {
        await chrome.storage.local.set({
          settings: {
            schemaVersion: 2,
            provider: 'gemini',
            providers: {
              gemini: {
                apiKey: 'AQ.CODE_MATH_TEST',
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

    const fixturePage = await ext.context.newPage();
    ext.attachPageListeners(fixturePage, 'code-and-math');
    await fixturePage.goto(`${ext.baseUrl}/code-and-math.html`);

    // 1. Select Python code block
    mockServer.setScenarios({
      kind: 'ok',
      answerText:
        '[SUMMARY]\nComputes softmax probabilities.\n[STEPS]\n1. `exp_vals` exponentiates logits.\n2. `return` divides by `total`.\n[NOTE]\nO(n) time.',
    });
    await dragSelectSelectorAndExplain(fixturePage, '#python-block code');

    await expect(panelPage.getByTestId('kind-chip')).toHaveText('Detected: Code (python)');
    await expect(panelPage.getByTestId('code-steps')).toContainText('exp_vals');
    await expect(panelPage.getByTestId('code-note')).toContainText('O(n) time.');

    const req0 = mockServer.getRequests()[0].body as {
      generationConfig: { maxOutputTokens: number };
      contents: Array<{ parts: Array<{ text: string }> }>;
    };
    expect(req0.generationConfig.maxOutputTokens).toBe(350);
    expect(req0.contents[0].parts[0].text).toContain('def softmax(logits):');

    // 2. Select KaTeX formula -> extracts real LaTeX, renders with KaTeX, sends 350 tokens
    mockServer.setScenarios({
      kind: 'ok',
      answerText:
        '[SUMMARY]\nStandard normal probability density.\n[SYMBOLS]\n- x = input value\n- sigma = standard deviation\n[STEPS]\n1. Normalizes squared distance from zero.',
    });
    await dragSelectSelectorAndExplain(fixturePage, '#katex-formula');

    await expect(panelPage.getByTestId('kind-chip')).toHaveText('Detected: Formula');
    await expect(panelPage.getByTestId('katex-rendered')).toBeVisible();
    await expect(panelPage.getByTestId('formula-symbols')).toContainText('sigma = standard deviation');

    const req1 = mockServer.getRequests()[1].body as {
      generationConfig: { maxOutputTokens: number };
      contents: Array<{ parts: Array<{ text: string }> }>;
    };
    expect(req1.generationConfig.maxOutputTokens).toBe(350);
    expect(req1.contents[0].parts[0].text).toContain('\\frac{1}{\\sigma\\sqrt{2\\pi}}');
    expect(req1.contents[0].parts[0].text).not.toContain('garbled katex glyphs');

    // 3. Override chip works (Formula -> Text)
    mockServer.setScenarios({
      kind: 'ok',
      answerText: '[EXPLAIN]\nOverridden as plain text explanation.',
    });
    await panelPage.getByTestId('kind-chip').click();
    await panelPage.getByTestId('kind-override-text').click();
    await expect(panelPage.getByTestId('kind-chip')).toHaveText('Detected: Text');
    await expect(panelPage.getByTestId('answer-text')).toHaveText(
      'Overridden as plain text explanation.',
    );
  });
});
