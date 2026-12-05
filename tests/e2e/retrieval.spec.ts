import { expect, test, type Page } from '@playwright/test';
import { startMockServer, type MockServerHandle } from '../mock-server';
import { launchExtensionTest, type ExtensionTestContext } from './extension';

async function dragSelectPhraseInMessage(page: Page, msgSelector: string, phrase: string) {
  await page.locator(msgSelector).scrollIntoViewIfNeeded();
  const box = await page.locator(msgSelector).evaluate((el, targetPhrase) => {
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
  await page.mouse.move(box.endX, box.endY, { steps: 6 });
  await page.mouse.up();
}

test.describe('Phase 4: Long Conversation Retrieval', () => {
  let ext: ExtensionTestContext;
  let mockApi: MockServerHandle;

  test.beforeEach(async () => {
    ext = await launchExtensionTest();
    mockApi = await startMockServer();
  });

  test.afterEach(async () => {
    await mockApi.close();
    const collectedErrors = [...ext.errors];
    await ext.close();
    expect(collectedErrors, `Unexpected console/page errors:\n${collectedErrors.join('\n')}`).toEqual(
      [],
    );
  });

  test('retrieves earlier defining message for Explain, skips when defined in current or Meaning or shareContext=false, and supports skipping retrieval', async () => {
    mockApi.setScenarios(
      Array.from({ length: 6 }, () => ({
        kind: 'ok' as const,
        answerText:
          'Explanation grounded in earlier context.\nIn this context: retention risk.',
      })),
    );

    const [sw] = ext.context.serviceWorkers();
    await sw.evaluate(async (baseUrl) => {
      await chrome.storage.local.set({
        settings: {
          schemaVersion: 2,
          provider: 'gemini',
          providers: {
            gemini: {
              apiKey: 'AQ.TEST_RETRIEVAL_KEY',
              model: 'gemini-2.5-flash',
              baseUrl,
            },
          },
          outputLanguage: 'English',
          shareContext: true,
          enableEmbeddings: false,
        },
      });
    }, mockApi.baseUrl);

    const panelPage = await ext.context.newPage();
    ext.attachPageListeners(panelPage, 'panel-retrieval');
    await panelPage.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);

    const chatPage = await ext.context.newPage();
    ext.attachPageListeners(chatPage, 'long-chat');
    await chatPage.goto(`${ext.baseUrl}/long-chat.html`);

    // 1. Select "Catastrophic Forgetting" in message 52 (#msg-51) -> retrieves message 4 (#msg-3)
    await dragSelectPhraseInMessage(chatPage, '#msg-51', 'Catastrophic Forgetting');
    await chatPage.locator('#ra-floating-menu-host button[data-action="explain"]').click();

    await expect(panelPage.getByTestId('retrieved-badge')).toContainText(
      'Retrieved from earlier messages',
    );

    const req1Body = JSON.stringify(mockApi.getRequests()[0].body);
    expect(req1Body).toContain('Earlier in this conversation (message 4, assistant)');
    expect(req1Body).toContain('How should we schedule the training pipeline');

    // Context used lists retrieved chunk
    await panelPage.getByTestId('context-toggle').click();
    await expect(panelPage.getByTestId('retrieved-chunks-list')).toContainText(
      'Message 4 (assistant)',
    );

    // 2. "Don't use earlier messages for this answer" regenerates without older chunks
    await panelPage.getByTestId('skip-retrieval-btn').click();
    await expect(panelPage.getByTestId('retrieved-badge')).toHaveCount(0);
    expect(mockApi.getRequests()).toHaveLength(2);
    const req2Body = JSON.stringify(mockApi.getRequests()[1].body);
    expect(req2Body).not.toContain('Earlier in this conversation');

    // 3. Meaning mode never retrieves
    await panelPage.getByTestId('mode-meaning').click();
    await expect(panelPage.getByTestId('answer-text')).toBeVisible();
    expect(mockApi.getRequests()).toHaveLength(3);
    expect(JSON.stringify(mockApi.getRequests()[2].body)).not.toContain(
      'Earlier in this conversation',
    );

    // 4. Selecting "Gradient Clipping" (defined in message 52) sends NO older chunks
    await dragSelectPhraseInMessage(chatPage, '#msg-51', 'Gradient Clipping');
    await chatPage.locator('#ra-floating-menu-host button[data-action="explain"]').click();
    await expect(panelPage.getByTestId('retrieved-badge')).toHaveCount(0);
    expect(mockApi.getRequests()).toHaveLength(4);
    expect(JSON.stringify(mockApi.getRequests()[3].body)).not.toContain(
      'Earlier in this conversation',
    );

    // 5. shareContext OFF sends only selected text (no context, no earlier chunks)
    await sw.evaluate(async (baseUrl) => {
      await chrome.storage.local.set({
        settings: {
          schemaVersion: 2,
          provider: 'gemini',
          providers: {
            gemini: {
              apiKey: 'AQ.TEST_RETRIEVAL_KEY',
              model: 'gemini-2.5-flash',
              baseUrl,
            },
          },
          outputLanguage: 'English',
          shareContext: false,
          enableEmbeddings: false,
        },
      });
    }, mockApi.baseUrl);
    await panelPage.reload();
    await expect(panelPage.getByTestId('answer-text')).toBeVisible();
    mockApi.reset();
    mockApi.setScenarios({
      kind: 'ok',
      answerText: 'No context answer.',
    });
    await dragSelectPhraseInMessage(chatPage, '#msg-51', 'Catastrophic Forgetting');
    await chatPage.locator('#ra-floating-menu-host button[data-action="explain"]').click();
    await expect(panelPage.getByTestId('answer-text')).toHaveText('No context answer.');
    const req5Body = JSON.stringify(mockApi.getRequests()[0].body);
    expect(req5Body).not.toContain('Earlier in this conversation');
    expect(req5Body).not.toContain('Gradient Clipping');
  });

  test('uses mocked embeddings when BM25 misses and handles 200-message conversation fast', async () => {
    const [sw] = ext.context.serviceWorkers();
    await sw.evaluate(async () => {
      await chrome.storage.local.set({
        settings: {
          schemaVersion: 2,
          provider: 'mock',
          outputLanguage: 'English',
          shareContext: true,
          enableEmbeddings: true,
        },
      });
    });

    const panelPage = await ext.context.newPage();
    ext.attachPageListeners(panelPage, 'panel-embed');
    await panelPage.addInitScript(() => {
      (window as unknown as { __raMockEmbedder: (t: string) => Promise<number[]> }).__raMockEmbedder =
        async (text: string) => {
          if (text.includes('heterogeneous') || text.includes('phenomenon')) return [1, 0];
          return [0, 1];
        };
    });
    await panelPage.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);

    const chatPage = await ext.context.newPage();
    ext.attachPageListeners(chatPage, 'long-chat-200');
    await chatPage.goto(`${ext.baseUrl}/long-chat.html?count=200`);

    // "heterogeneous domain" does not appear anywhere in earlier messages, so BM25 misses and mocked embedder matches #msg-3
    await dragSelectPhraseInMessage(chatPage, '#msg-51', 'heterogeneous domain');
    await chatPage.locator('#ra-floating-menu-host button[data-action="explain"]').click();
    await expect(panelPage.getByTestId('retrieved-badge')).toBeVisible();
    await panelPage.getByTestId('context-toggle').click();
    await expect(panelPage.getByTestId('retrieved-chunks-list')).toContainText('(embedding)');
  });
});
