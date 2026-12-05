import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { startMockServer, type MockServerHandle } from '../mock-server';
import { launchExtensionTest, type ExtensionTestContext } from './extension';

const ARTIFACTS_DIR = path.resolve(process.cwd(), 'tests/artifacts');
const MAIN_KEY = 'AQ.MAIN_SECRET_KEY_999';
const FALLBACK_KEY = 'gsk_FALLBACK_SECRET_KEY_888';

async function dragSelectAndExplain(page: Page, articleUrl: string, phrase = 'catastrophic forgetting') {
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

async function configureSettingsViaUI(
  panelPage: Page,
  opts: {
    mainProvider: 'gemini' | 'ollama' | 'openai-compat';
    mainUrl: string;
    mainKey?: string;
    mainModel: string;
    fallbackEnabled: boolean;
    fallbackProvider?: 'gemini' | 'groq' | 'openrouter' | 'ollama' | 'openai-compat';
    fallbackUrl?: string;
    fallbackKey?: string;
    fallbackModel?: string;
  },
) {
  await panelPage.getByTestId('settings-btn').click();
  await panelPage.getByTestId('settings-provider').selectOption(opts.mainProvider);

  if (opts.mainProvider !== 'ollama') {
    await panelPage.getByTestId('main-api-key').fill(opts.mainKey ?? '');
  }
  await panelPage.getByTestId('main-base-url').fill(opts.mainUrl);
  await panelPage.getByTestId('main-model-input').fill(opts.mainModel);

  const fbCheckbox = panelPage.getByTestId('fallback-enabled');
  if (opts.fallbackEnabled) {
    await fbCheckbox.check();
  } else {
    await fbCheckbox.uncheck();
  }

  if (opts.fallbackProvider) {
    await panelPage.getByTestId('fallback-provider').selectOption(opts.fallbackProvider);
  }
  if (opts.fallbackUrl !== undefined) {
    await panelPage.getByTestId('fallback-base-url').fill(opts.fallbackUrl);
  }
  if (opts.fallbackProvider !== 'ollama' && opts.fallbackKey !== undefined) {
    await panelPage.getByTestId('fallback-api-key').fill(opts.fallbackKey);
  }
  if (opts.fallbackModel !== undefined) {
    await panelPage.getByTestId('fallback-model-input').fill(opts.fallbackModel);
  }

  await panelPage.getByTestId('settings-save').click();
  await expect(panelPage.getByTestId('settings-saved')).toBeVisible();
  await panelPage.getByTestId('settings-back').click();
}

test.describe('Fallback & Cache System (Scenarios A-T)', () => {
  let ext: ExtensionTestContext;
  let mainMock: MockServerHandle;
  let fallbackMock: MockServerHandle;
  const consoleLogs: string[] = [];

  test.beforeEach(async () => {
    ext = await launchExtensionTest();
    mainMock = await startMockServer();
    fallbackMock = await startMockServer();
    consoleLogs.length = 0;
  });

  test.afterEach(async () => {
    const collectedErrors = ext.errors.filter(
      (e) => !e.includes('Failed to load resource:'),
    );
    await ext.close();
    await mainMock.close();
    await fallbackMock.close();

    // Scenario S: keys must never appear in console logs or errors.
    for (const entry of [...consoleLogs, ...collectedErrors]) {
      expect(entry).not.toContain(MAIN_KEY);
      expect(entry).not.toContain(FALLBACK_KEY);
    }
    expect(collectedErrors, `Unexpected console/page errors:\n${collectedErrors.join('\n')}`).toEqual(
      [],
    );
  });

  async function openPanel(): Promise<Page> {
    const panelPage = await ext.context.newPage();
    ext.attachPageListeners(panelPage, 'sidepanel');
    panelPage.on('console', (msg) => consoleLogs.push(msg.text()));
    await panelPage.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);
    return panelPage;
  }

  async function assertNoKeyLeakedInPage(panelPage: Page) {
    const html = await panelPage.locator('body').innerText();
    expect(html).not.toContain(MAIN_KEY);
    expect(html).not.toContain(FALLBACK_KEY);
    for (const req of [...mainMock.getRequests(), ...fallbackMock.getRequests()]) {
      expect(req.url).not.toContain(MAIN_KEY);
      expect(req.url).not.toContain(FALLBACK_KEY);
    }
  }

  test('A, M, P, S: 429 RPM auto-retries with backoff, falls back, checks isolation & max_tokens=100', async () => {
    mainMock.setScenarios([{ kind: '429-rpm' }, { kind: '429-rpm' }]);
    fallbackMock.setScenarios({ kind: 'ok', answerText: 'Fallback Groq answer.' });

    const panelPage = await openPanel();
    await configureSettingsViaUI(panelPage, {
      mainProvider: 'gemini',
      mainUrl: mainMock.baseUrl,
      mainKey: MAIN_KEY,
      mainModel: 'gemini-2.5-flash-lite',
      fallbackEnabled: true,
      fallbackProvider: 'groq',
      fallbackUrl: `${fallbackMock.baseUrl}/v1`,
      fallbackKey: FALLBACK_KEY,
      fallbackModel: 'llama-3.1-8b-instant',
    });

    const articlePage = await ext.context.newPage();
    ext.attachPageListeners(articlePage, 'article');
    await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`);

    await expect(panelPage.getByTestId('answer-text')).toHaveText('Fallback Groq answer.');
    await expect(panelPage.getByTestId('fallback-badge')).toHaveText(
      'Answered by groq/llama-3.1-8b-instant (fallback)',
    );
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'fallback-scenario-A.png') });

    // Main was called twice (initial + 1 backoff retry), fallback called once.
    const mainReqs = mainMock.getRequests();
    const fbReqs = fallbackMock.getRequests();
    expect(mainReqs).toHaveLength(2);
    expect(fbReqs).toHaveLength(1);

    // M: Keys & headers isolated
    expect(mainReqs[0].headers['x-goog-api-key']).toBe(MAIN_KEY);
    expect(mainReqs[0].headers.authorization).toBeUndefined();
    expect(fbReqs[0].headers.authorization).toBe(`Bearer ${FALLBACK_KEY}`);
    expect(fbReqs[0].headers['x-goog-api-key']).toBeUndefined();

    // P: Explain max tokens = 225 and same prompt/language in both
    const mainBody = mainReqs[0].body as {
      generationConfig: { maxOutputTokens: number };
      system_instruction: { parts: Array<{ text: string }> };
    };
    const fbBody = fbReqs[0].body as {
      max_tokens: number;
      messages: Array<{ role: string; content: string }>;
    };
    expect(mainBody.generationConfig.maxOutputTokens).toBe(225);
    expect(fbBody.max_tokens).toBe(225);
    expect(fbBody.messages[0].content).toBe(mainBody.system_instruction.parts[0].text);

    await assertNoKeyLeakedInPage(panelPage);
  });

  test('B: 429 per-day quota skips retry, immediately falls back, mentions daily limit', async () => {
    mainMock.setScenarios({ kind: '429-rpd' });
    fallbackMock.setScenarios({ kind: 'ok', answerText: 'Daily quota fallback answer.' });

    const panelPage = await openPanel();
    await configureSettingsViaUI(panelPage, {
      mainProvider: 'gemini',
      mainUrl: mainMock.baseUrl,
      mainKey: MAIN_KEY,
      mainModel: 'gemini-2.5-flash-lite',
      fallbackEnabled: true,
      fallbackProvider: 'groq',
      fallbackUrl: `${fallbackMock.baseUrl}/v1`,
      fallbackKey: FALLBACK_KEY,
      fallbackModel: 'llama-3.1-8b-instant',
    });

    const articlePage = await ext.context.newPage();
    await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`);

    await expect(panelPage.getByTestId('answer-text')).toHaveText('Daily quota fallback answer.');
    await expect(panelPage.getByTestId('fallback-notice')).toContainText('daily quota');
    expect(mainMock.getRequests()).toHaveLength(1);
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'fallback-scenario-B.png') });
  });

  test('C, D, E, G, H, J, T: 403, 500/502/503, network down, empty, malformed, 404, broken stream all fall back', async () => {
    const panelPage = await openPanel();
    await configureSettingsViaUI(panelPage, {
      mainProvider: 'gemini',
      mainUrl: mainMock.baseUrl,
      mainKey: MAIN_KEY,
      mainModel: 'gemini-2.5-flash-lite',
      fallbackEnabled: true,
      fallbackProvider: 'groq',
      fallbackUrl: `${fallbackMock.baseUrl}/v1`,
      fallbackKey: FALLBACK_KEY,
      fallbackModel: 'llama-3.1-8b-instant',
    });

    const cases: Array<{ kind: Parameters<MockServerHandle['setScenarios']>[0]; label: string }> = [
      { kind: { kind: '403-project' }, label: 'C-403' },
      { kind: { kind: '500' }, label: 'D-500' },
      { kind: { kind: '502' }, label: 'D-502' },
      { kind: { kind: '503' }, label: 'D-503' },
      { kind: { kind: 'empty' }, label: 'G-empty' },
      { kind: { kind: 'malformed' }, label: 'H-malformed' },
      { kind: { kind: '404' }, label: 'J-404' },
      { kind: { kind: 'break-stream' }, label: 'T-broken-stream' },
    ];

    const articlePage = await ext.context.newPage();
    for (const c of cases) {
      mainMock.reset();
      fallbackMock.reset();
      mainMock.setScenarios(c.kind);
      fallbackMock.setScenarios({ kind: 'ok', answerText: `OK-${c.label}` });

      await panelPage.getByTestId('settings-btn').click();
      await panelPage.getByTestId('clear-cache-btn').click();
      await panelPage.getByTestId('settings-back').click();

      await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`);
      await expect(panelPage.getByTestId('answer-text')).toHaveText(`OK-${c.label}`);
      await expect(panelPage.getByTestId('fallback-badge')).toBeVisible();
      if (c.label === 'T-broken-stream') {
        await expect(panelPage.getByTestId('answer-text')).not.toContainText('Partial broken');
      }
    }

    // E: Network error (main server closed)
    await mainMock.close();
    fallbackMock.reset();
    fallbackMock.setScenarios({ kind: 'ok', answerText: 'OK-E-network' });
    await panelPage.getByTestId('settings-btn').click();
    await panelPage.getByTestId('clear-cache-btn').click();
    await panelPage.getByTestId('settings-back').click();
    await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`);
    await expect(panelPage.getByTestId('answer-text')).toHaveText('OK-E-network');
  });

  test('F: Main timeout aborts and falls back', async () => {
    mainMock.setScenarios({ kind: 'timeout' });
    fallbackMock.setScenarios({ kind: 'ok', answerText: 'Timeout fallback answer.' });

    const [sw] = ext.context.serviceWorkers();
    await sw.evaluate(
      async ({ mainUrl, fbUrl, mainKey, fbKey }) => {
        await chrome.storage.local.set({
          settings: {
            schemaVersion: 2,
            provider: 'gemini',
            providers: {
              gemini: {
                apiKey: mainKey,
                model: 'gemini-2.5-flash-lite',
                baseUrl: mainUrl,
              },
            },
            outputLanguage: 'English',
            shareContext: true,
            requestTimeoutMs: 300,
            fallback: {
              enabled: true,
              provider: 'groq',
              providers: {
                groq: {
                  apiKey: fbKey,
                  baseUrl: `${fbUrl}/v1`,
                  model: 'llama-3.1-8b-instant',
                },
              },
            },
          },
        });
      },
      { mainUrl: mainMock.baseUrl, fbUrl: fallbackMock.baseUrl, mainKey: MAIN_KEY, fbKey: FALLBACK_KEY },
    );

    const articlePage = await ext.context.newPage();
    await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`);
    const panelPage = await openPanel();
    await expect(panelPage.getByTestId('answer-text')).toHaveText('Timeout fallback answer.');
  });

  test('I: 401/400 invalid key does NOT fall back and shows Open Settings button', async () => {
    for (const statusKind of ['401', '400'] as const) {
      mainMock.reset();
      fallbackMock.reset();
      mainMock.setScenarios({ kind: statusKind });

      const panelPage = await openPanel();
      await configureSettingsViaUI(panelPage, {
        mainProvider: 'gemini',
        mainUrl: mainMock.baseUrl,
        mainKey: MAIN_KEY,
        mainModel: 'gemini-2.5-flash-lite',
        fallbackEnabled: true,
        fallbackProvider: 'groq',
        fallbackUrl: `${fallbackMock.baseUrl}/v1`,
        fallbackKey: FALLBACK_KEY,
        fallbackModel: 'llama-3.1-8b-instant',
      });

      const articlePage = await ext.context.newPage();
      await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`);

      await expect(panelPage.getByTestId('error-banner')).toContainText(statusKind);
      await expect(panelPage.getByTestId('error-open-settings')).toBeVisible();
      expect(fallbackMock.getRequests().filter((r) => r.method === 'POST')).toHaveLength(0);

      if (statusKind === '401') {
        await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'fallback-scenario-I.png') });
      }
      await assertNoKeyLeakedInPage(panelPage);
      await panelPage.close();
      await articlePage.close();
    }
  });

  test('K, L: Both fail shows both provider errors; fallback disabled makes zero fallback calls', async () => {
    mainMock.setScenarios({ kind: '500' });
    fallbackMock.setScenarios({ kind: '429-rpd' });

    const panelPage = await openPanel();
    await configureSettingsViaUI(panelPage, {
      mainProvider: 'gemini',
      mainUrl: mainMock.baseUrl,
      mainKey: MAIN_KEY,
      mainModel: 'gemini-2.5-flash-lite',
      fallbackEnabled: true,
      fallbackProvider: 'groq',
      fallbackUrl: `${fallbackMock.baseUrl}/v1`,
      fallbackKey: FALLBACK_KEY,
      fallbackModel: 'llama-3.1-8b-instant',
    });

    const articlePage = await ext.context.newPage();
    await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`);

    const banner = panelPage.getByTestId('error-banner');
    await expect(banner).toContainText('gemini/gemini-2.5-flash-lite');
    await expect(banner).toContainText('groq/llama-3.1-8b-instant');
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'fallback-scenario-K.png') });

    // L: Disable fallback -> zero fallback requests
    fallbackMock.reset();
    mainMock.reset();
    mainMock.setScenarios({ kind: '500' });
    await configureSettingsViaUI(panelPage, {
      mainProvider: 'gemini',
      mainUrl: mainMock.baseUrl,
      mainKey: MAIN_KEY,
      mainModel: 'gemini-2.5-flash-lite',
      fallbackEnabled: false,
    });
    await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`);
    await expect(banner).toContainText('500');
    expect(fallbackMock.getRequests().filter((r) => r.method === 'POST')).toHaveLength(0);
  });

  test('N, O: Ollama fallback works without key; same provider+key shows warning in Settings', async () => {
    const panelPage = await openPanel();

    // O: Same provider + same key warning
    await panelPage.getByTestId('settings-btn').click();
    await panelPage.getByTestId('settings-provider').selectOption('gemini');
    await panelPage.getByTestId('main-api-key').fill(MAIN_KEY);
    await panelPage.getByTestId('fallback-enabled').check();
    await panelPage.getByTestId('fallback-provider').selectOption('gemini');
    await panelPage.getByTestId('fallback-api-key').fill(MAIN_KEY);
    await expect(panelPage.getByTestId('fallback-same-warning')).toBeVisible();
    await panelPage.getByTestId('settings-back').click();

    // N: Ollama fallback (no key header, num_predict=100)
    mainMock.setScenarios({ kind: '503' });
    fallbackMock.setScenarios({ kind: 'ok', answerText: 'Ollama fallback answer.' });
    await configureSettingsViaUI(panelPage, {
      mainProvider: 'gemini',
      mainUrl: mainMock.baseUrl,
      mainKey: MAIN_KEY,
      mainModel: 'gemini-2.5-flash-lite',
      fallbackEnabled: true,
      fallbackProvider: 'ollama',
      fallbackUrl: fallbackMock.baseUrl,
      fallbackModel: 'qwen2.5:3b',
    });

    const articlePage = await ext.context.newPage();
    await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`);

    await expect(panelPage.getByTestId('answer-text')).toHaveText('Ollama fallback answer.');
    const fbReq = fallbackMock.getRequests()[0];
    expect(fbReq.headers.authorization).toBeUndefined();
    expect(fbReq.headers['x-goog-api-key']).toBeUndefined();
    expect((fbReq.body as { options: { num_predict: number } }).options.num_predict).toBe(225);
  });

  test('Q, R: Cache hits with zero requests & clears in Settings; new selection cancels in-flight', async () => {
    mainMock.setScenarios({ kind: '500' });
    fallbackMock.setScenarios({ kind: 'ok', answerText: 'Cached fallback answer.' });

    const panelPage = await openPanel();
    await configureSettingsViaUI(panelPage, {
      mainProvider: 'gemini',
      mainUrl: mainMock.baseUrl,
      mainKey: MAIN_KEY,
      mainModel: 'gemini-2.5-flash-lite',
      fallbackEnabled: true,
      fallbackProvider: 'groq',
      fallbackUrl: `${fallbackMock.baseUrl}/v1`,
      fallbackKey: FALLBACK_KEY,
      fallbackModel: 'llama-3.1-8b-instant',
    });

    const articlePage = await ext.context.newPage();
    await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`, 'catastrophic forgetting');
    await expect(panelPage.getByTestId('answer-text')).toHaveText('Cached fallback answer.');

    // Q: Second lookup of same text -> zero provider requests
    mainMock.reset();
    fallbackMock.reset();
    await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`, 'catastrophic forgetting');
    await expect(panelPage.getByTestId('answer-text')).toHaveText('Cached fallback answer.');
    expect(mainMock.getRequests()).toHaveLength(0);
    expect(fallbackMock.getRequests()).toHaveLength(0);

    // Clear cache -> calls providers again
    await panelPage.getByTestId('settings-btn').click();
    await panelPage.getByTestId('clear-cache-btn').click();
    await panelPage.getByTestId('settings-back').click();

    mainMock.setScenarios({ kind: 'ok', answerText: 'Fresh after clear.' });
    await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`, 'catastrophic forgetting');
    await expect(panelPage.getByTestId('answer-text')).toHaveText('Fresh after clear.');
    expect(mainMock.getRequests()).toHaveLength(1);

    // R: Cancel slow in-flight request when selecting new text
    mainMock.reset();
    mainMock.setScenarios([
      { kind: 'ok', delayMs: 800, answerText: 'STALE_SLOW_ANSWER' },
      { kind: 'ok', delayMs: 10, answerText: 'FAST_NEW_ANSWER' },
    ]);
    await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`, 'elastic weight consolidation');
    await pageWait(100);
    await dragSelectAndExplain(articlePage, `${ext.baseUrl}/article.html`, 'replay buffers');
    await expect(panelPage.getByTestId('answer-text')).toHaveText('FAST_NEW_ANSWER');
    await pageWait(850);
    await expect(panelPage.getByTestId('answer-text')).toHaveText('FAST_NEW_ANSWER');
  });
});

function pageWait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
