import { expect, test, type Page } from '@playwright/test';
import { launchExtensionTest, type ExtensionTestContext } from './extension';

async function dragSelectPhrase(page: Page, url: string, selector: string, phrase?: string) {
  await page.goto(url);
  const box = await page.locator(selector).evaluate((el, targetPhrase) => {
    const textNode = el.firstChild;
    if (!textNode || textNode.nodeType !== Node.TEXT_NODE) return null;
    const content = textNode.textContent ?? '';
    const start = targetPhrase ? content.indexOf(targetPhrase) : 0;
    if (start === -1) return null;
    const end = targetPhrase ? start + targetPhrase.length : content.trimEnd().length;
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
  }, phrase ?? null);

  expect(box).not.toBeNull();
  if (!box) return;

  await page.mouse.move(box.startX, box.startY);
  await page.mouse.down();
  await page.mouse.move(box.endX, box.endY, { steps: 8 });
  await page.mouse.up();

  const btn = page.locator('#ra-floating-menu-host button[data-action="meaning"]');
  await expect(btn).toBeVisible();
  await btn.click();
}

async function installSpeechMock(panelPage: Page, voicesList: Array<{ name: string; lang: string }>) {
  await panelPage.addInitScript((mockVoices) => {
    const spoken: Array<{ text: string; lang: string; rate: number }> = [];
    let cancelled = 0;
    let paused = 0;
    let resumed = 0;
    const activeUtterances: Array<{
      text: string;
      onstart?: () => void;
      onboundary?: () => void;
      onend?: () => void;
    }> = [];

    class MockUtterance {
      text: string;
      lang = 'en-US';
      rate = 1;
      voice: unknown = null;
      onstart: (() => void) | null = null;
      onboundary: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((ev: { error: string }) => void) | null = null;

      constructor(text: string) {
        this.text = text;
      }
    }

    (window as unknown as { SpeechSynthesisUtterance: typeof MockUtterance }).SpeechSynthesisUtterance =
      MockUtterance;

    const synthMock = {
      getVoices: () =>
        mockVoices.map((v) => ({
          name: v.name,
          lang: v.lang,
          voiceURI: v.name,
          localService: true,
          default: true,
        })),
      speak: (u: MockUtterance) => {
        spoken.push({ text: u.text, lang: u.lang, rate: u.rate });
        activeUtterances.push(u as unknown as (typeof activeUtterances)[number]);
        setTimeout(() => {
          u.onstart?.();
          u.onboundary?.();
        }, 20);
      },
      cancel: () => {
        cancelled += 1;
        activeUtterances.length = 0;
      },
      pause: () => {
        paused += 1;
      },
      resume: () => {
        resumed += 1;
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    Object.defineProperty(window, 'speechSynthesis', {
      value: synthMock,
      configurable: true,
    });

    (window as unknown as Record<string, unknown>).__speechSpy = {
      getSpoken: () => spoken,
      getCounts: () => ({ cancelled, paused, resumed }),
      finishNext: () => {
        const u = activeUtterances.shift();
        u?.onend?.();
      },
    };
  }, voicesList);
}

test.describe('Read Aloud (Web Speech API)', () => {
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

  test('reads single word, reads long paragraph with sentence highlight, stops on Stop/change, and shows missing voice note', async () => {
    const [sw] = ext.context.serviceWorkers();
    await sw.evaluate(async () => {
      await chrome.storage.local.set({
        settings: {
          schemaVersion: 2,
          provider: 'mock',
          outputLanguage: 'English',
          shareContext: true,
          autoReadAloud: false,
        },
      });
    });

    const panelPage = await ext.context.newPage();
    ext.attachPageListeners(panelPage, 'sidepanel');
    await installSpeechMock(panelPage, [{ name: 'Mock English', lang: 'en-US' }]);
    await panelPage.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);

    const fixturePage = await ext.context.newPage();
    ext.attachPageListeners(fixturePage, 'code-and-math');

    const initialScrollY = await fixturePage.evaluate(() => window.scrollY);

    // 1. Single word -> does NOT auto-play (autoReadAloud is false)
    await dragSelectPhrase(fixturePage, `${ext.baseUrl}/code-and-math.html`, '#plain-text', 'Gradient');
    await expect(panelPage.getByTestId('selected-text')).toContainText('Gradient');
    let spoken = await panelPage.evaluate(() =>
      (window as unknown as { __speechSpy: { getSpoken: () => Array<{ text: string }> } }).__speechSpy.getSpoken(),
    );
    expect(spoken).toHaveLength(0);

    // Click Read -> speaks exact single word
    await panelPage.getByTestId('read-aloud-play').click();
    await expect(panelPage.getByTestId('read-aloud-stop')).toBeVisible();
    spoken = await panelPage.evaluate(() =>
      (window as unknown as { __speechSpy: { getSpoken: () => Array<{ text: string }> } }).__speechSpy.getSpoken(),
    );
    expect(spoken).toHaveLength(1);
    expect(spoken[0].text).toBe('Gradient');

    // 2. Long paragraph -> queues sentence chunks, highlights active sentence, Stop cancels
    await dragSelectPhrase(fixturePage, `${ext.baseUrl}/code-and-math.html`, '#plain-text');
    await expect(panelPage.getByTestId('selected-text')).toContainText('Gradient descent updates');

    await panelPage.getByTestId('read-aloud-play').click();
    await expect(panelPage.getByTestId('read-aloud-highlight')).toBeVisible();
    await expect(panelPage.getByTestId('read-aloud-highlight')).toContainText('Gradient descent');

    await panelPage.evaluate(() =>
      (window as unknown as { __speechSpy: { finishNext: () => void } }).__speechSpy.finishNext(),
    );
    await expect(panelPage.getByTestId('read-aloud-highlight')).toContainText('It scales well');

    await panelPage.getByTestId('read-aloud-stop').click();
    await expect(panelPage.getByTestId('read-aloud-highlight')).toHaveCount(0);

    // 3. Missing voice note when language has no installed voice (e.g. Bangla page with only en-US voice)
    await sw.evaluate(async () => {
      await chrome.storage.session.set({
        latestSelection: {
          action: 'meaning',
          selectedText: 'পরীক্ষা',
          pageUrl: 'https://example.com',
          pageLang: 'bn',
          kind: 'text',
        },
      });
    });
    await panelPage.reload();
    await panelPage.getByTestId('read-aloud-play').click();
    await expect(panelPage.getByTestId('read-aloud-missing-voice')).toContainText(
      'No installed voice for bn',
    );
    await panelPage.getByTestId('read-aloud-closest-btn').click();
    await expect(panelPage.getByTestId('read-aloud-stop')).toBeVisible();

    const finalScrollY = await fixturePage.evaluate(() => window.scrollY);
    expect(finalScrollY).toBe(initialScrollY);
  });
});
