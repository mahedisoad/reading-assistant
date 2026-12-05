import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { startMockServer, type MockServerHandle } from '../mock-server';
import { launchExtensionTest, type ExtensionTestContext } from './extension';

const ARTIFACTS_DIR = path.resolve(process.cwd(), 'tests/artifacts');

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

test.describe('Explain Mode Prerequisite Hint', () => {
  let ext: ExtensionTestContext;
  let mainMock: MockServerHandle;
  let fallbackMock: MockServerHandle;

  test.beforeEach(async () => {
    ext = await launchExtensionTest();
    mainMock = await startMockServer();
    fallbackMock = await startMockServer();
  });

  test.afterEach(async () => {
    const collectedErrors = ext.errors.filter(
      (e) => !e.includes('Failed to load resource:'),
    );
    await ext.close();
    await mainMock.close();
    await fallbackMock.close();
    expect(collectedErrors, `Unexpected console/page errors:\n${collectedErrors.join('\n')}`).toEqual(
      [],
    );
  });

  test('renders Background card for technical term, hides it for simple word, and renders in History/Saved', async () => {
    const [sw] = ext.context.serviceWorkers();
    await sw.evaluate(async () => {
      await chrome.storage.local.set({
        settings: {
          provider: 'mock',
          outputLanguage: 'English',
          shareContext: true,
          saveHistory: true,
        },
      });
    });

    const panelPage = await ext.context.newPage();
    ext.attachPageListeners(panelPage, 'sidepanel');
    await panelPage.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);

    const articlePage = await ext.context.newPage();
    ext.attachPageListeners(articlePage, 'article');

    // 1. Technical term -> shows Background card + explanation, markers never visible
    await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`, 'catastrophic forgetting');
    await expect(panelPage.getByTestId('background-card')).toBeVisible();
    await expect(panelPage.getByTestId('background-card')).toContainText('Before you read this');
    await expect(panelPage.getByTestId('background-card')).toContainText('Continual Learning:');
    await expect(panelPage.getByTestId('answer-text')).toContainText('catastrophic forgetting');
    const bodyText = await panelPage.locator('body').innerText();
    expect(bodyText).not.toContain('[BACKGROUND]');
    expect(bodyText).not.toContain('[EXPLAIN]');
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'explain-prereq-card.png') });

    // Save term & verify Saved and History entries render with the Background card
    await panelPage.getByTestId('save-term-btn').click();
    await panelPage.getByTestId('nav-saved').click();
    await panelPage.getByTestId('saved-item').first().locator('button').first().click();
    await expect(panelPage.getByTestId('background-card')).toBeVisible();

    // Seed an old-format history entry without markers and verify it still renders
    await panelPage.evaluate(async () => {
      await new Promise<void>((resolve) => {
        const req = indexedDB.open('reading-assistant-db', 1);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('history', 'readwrite');
          tx.objectStore('history').put({
            id: 'legacy-entry-1',
            selectedText: 'legacy term',
            mode: 'explain',
            language: 'English',
            answer: 'Legacy plain explanation without markers.',
            provider: 'mock',
            model: 'mock',
            pageTitle: 'Legacy',
            domain: 'example.com',
            createdAt: Date.now() - 10_000,
          });
          tx.oncomplete = () => resolve();
        };
      });
    });

    await panelPage.getByTestId('nav-history').click();
    await expect(panelPage.getByTestId('history-item')).toHaveCount(2);
    await panelPage.getByTestId('history-item').nth(1).locator('button').first().click();
    await expect(panelPage.getByTestId('answer-text')).toHaveText(
      'Legacy plain explanation without markers.',
    );
    await expect(panelPage.getByTestId('background-card')).toHaveCount(0);

    // 2. Simple word -> no Background card
    await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`, 'often');
    await expect(panelPage.getByTestId('answer-text')).toContainText('often');
    await expect(panelPage.getByTestId('background-card')).toHaveCount(0);
  });

  test('handles unstructured answer and fallback path with 160 tokens', async () => {
    const [sw] = ext.context.serviceWorkers();
    await sw.evaluate(
      async ({ mainUrl, fbUrl }) => {
        await chrome.storage.local.set({
          settings: {
            schemaVersion: 2,
            provider: 'gemini',
            providers: {
              gemini: {
                apiKey: 'AQ.TEST',
                model: 'gemini-2.5-flash-lite',
                baseUrl: mainUrl,
              },
            },
            outputLanguage: 'English',
            shareContext: true,
            fallback: {
              enabled: true,
              provider: 'groq',
              providers: {
                groq: {
                  apiKey: 'gsk_TEST',
                  baseUrl: `${fbUrl}/v1`,
                  model: 'llama-3.1-8b-instant',
                },
              },
            },
          },
        });
      },
      { mainUrl: mainMock.baseUrl, fbUrl: fallbackMock.baseUrl },
    );

    const panelPage = await ext.context.newPage();
    ext.attachPageListeners(panelPage, 'sidepanel');
    await panelPage.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);

    const articlePage = await ext.context.newPage();

    // Unstructured answer from main
    mainMock.setScenarios({
      kind: 'ok',
      answerText: 'Plain unstructured explanation from Gemini.',
    });
    await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`, 'catastrophic forgetting');
    await expect(panelPage.getByTestId('answer-text')).toHaveText(
      'Plain unstructured explanation from Gemini.',
    );
    await expect(panelPage.getByTestId('background-card')).toHaveCount(0);
    expect(
      (mainMock.getRequests()[0].body as { generationConfig: { maxOutputTokens: number } })
        .generationConfig.maxOutputTokens,
    ).toBe(225);

    // Fallback path with [BACKGROUND] + [EXPLAIN]
    mainMock.setScenarios({ kind: '500' });
    fallbackMock.setScenarios({
      kind: 'ok',
      answerText: '[BACKGROUND]\n- Replay: Re-training on stored samples.\n[EXPLAIN]\nElastic weight consolidation protects weights.',
    });
    await dragSelectAndExplain(
      articlePage,
      `${ext.baseUrl}/article.html`,
      'elastic weight consolidation',
    );
    await expect(panelPage.getByTestId('background-card')).toContainText('Replay:');
    await expect(panelPage.getByTestId('answer-text')).toContainText(
      'Elastic weight consolidation protects weights.',
    );
    await expect(panelPage.getByTestId('fallback-badge')).toBeVisible();
    expect((fallbackMock.getRequests()[0].body as { max_tokens: number }).max_tokens).toBe(225);

    // Cut-off response (finishReason MAX_TOKENS) -> shows truncated note
    mainMock.setScenarios({ kind: 'max-tokens', answerText: '[EXPLAIN]\nTruncated mid' });
    await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`, 'replay buffers');
    await expect(panelPage.getByTestId('truncated-note')).toContainText(
      "Answer was cut off, try 'one sentence' mode",
    );
  });
});
