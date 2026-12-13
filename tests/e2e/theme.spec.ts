import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { launchExtensionTest, type ExtensionTestContext } from './extension';

const ARTIFACTS_DIR = path.resolve(process.cwd(), 'tests/artifacts');

async function dragSelectElement(page: Page, selector: string, phrase?: string) {
  const box = await page.locator(selector).evaluate((el, targetPhrase) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const textNode = walker.nextNode();
    if (!textNode || textNode.nodeType !== Node.TEXT_NODE) return null;
    const content = textNode.textContent ?? '';
    const start = targetPhrase ? content.indexOf(targetPhrase) : 0;
    if (start === -1) return null;
    const end = targetPhrase ? start + targetPhrase.length : Math.min(content.trimEnd().length, 24);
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
}

test.describe('Light / Dark Theme Toggle & Design Tokens', () => {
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

  test('follows system theme with no flash, toggles & persists across reopen, and returns to System in Settings', async () => {
    const [sw] = ext.context.serviceWorkers();
    await sw.evaluate(async () => {
      await chrome.storage.local.set({
        settings: {
          schemaVersion: 2,
          provider: 'mock',
          outputLanguage: 'English',
          shareContext: true,
        },
      });
    });

    // System dark -> opens in dark with no flash on first rendered frame
    const panelDark = await ext.context.newPage();
    ext.attachPageListeners(panelDark, 'panel-system-dark');
    await panelDark.emulateMedia({ colorScheme: 'dark' });
    await panelDark.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);

    const firstFrameThemeDark = await panelDark.evaluate(() =>
      document.documentElement.getAttribute('data-theme'),
    );
    expect(firstFrameThemeDark).toBe('dark');
    await expect(panelDark.getByTestId('theme-toggle')).toHaveAttribute(
      'aria-label',
      'Switch to light theme',
    );
    await expect(panelDark.getByTestId('theme-icon-sun')).toBeVisible();

    // System light -> follows system while user has not chosen
    await panelDark.emulateMedia({ colorScheme: 'light' });
    await expect(panelDark.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(panelDark.getByTestId('theme-toggle')).toHaveAttribute(
      'aria-label',
      'Switch to dark theme',
    );
    await expect(panelDark.getByTestId('theme-icon-moon')).toBeVisible();

    // Keyboard accessibility: Enter switches to dark, Space switches back to light
    await panelDark.getByTestId('theme-toggle').focus();
    await panelDark.keyboard.press('Enter');
    await expect(panelDark.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(panelDark.getByTestId('theme-icon-sun')).toBeVisible();

    await panelDark.keyboard.press('Space');
    await expect(panelDark.locator('html')).toHaveAttribute('data-theme', 'light');

    // Click toggle -> switches to dark and persists even when system is light
    await panelDark.getByTestId('theme-toggle').click();
    await expect(panelDark.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect
      .poll(async () =>
        sw.evaluate(async () => {
          const res = await chrome.storage.local.get('settings');
          return (res.settings as { theme?: string } | undefined)?.theme;
        }),
      )
      .toBe('dark');
    await panelDark.close();

    // Reopen panel with system=light -> persisted dark choice wins and ignores system
    const panelReopened = await ext.context.newPage();
    ext.attachPageListeners(panelReopened, 'panel-reopened');
    await panelReopened.emulateMedia({ colorScheme: 'light' });
    await panelReopened.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);
    await expect(panelReopened.locator('html')).toHaveAttribute('data-theme', 'dark');

    // Verify other settings were preserved
    const storedSettings = await sw.evaluate(async () => {
      const res = await chrome.storage.local.get('settings');
      return res.settings as { theme?: string; provider?: string; outputLanguage?: string };
    });
    expect(storedSettings.theme).toBe('dark');
    expect(storedSettings.provider).toBe('mock');
    expect(storedSettings.outputLanguage).toBe('English');

    // Settings "System" returns to following system (currently light)
    await panelReopened.getByTestId('settings-btn').click();
    await expect(panelReopened.getByTestId('settings-theme')).toHaveValue('dark');
    await panelReopened.getByTestId('settings-theme').selectOption('system');
    await expect(panelReopened.getByTestId('settings-saved')).toBeVisible();
    await expect(panelReopened.locator('html')).toHaveAttribute('data-theme', 'light');
  });

  test('floating menu Shadow DOM matches light/dark theme on white and dark pages and updates live', async () => {
    const [sw] = ext.context.serviceWorkers();
    await sw.evaluate(async () => {
      await chrome.storage.local.set({
        settings: {
          schemaVersion: 2,
          provider: 'mock',
          outputLanguage: 'English',
          shareContext: true,
          theme: 'light',
        },
      });
    });

    const panelPage = await ext.context.newPage();
    ext.attachPageListeners(panelPage, 'panel-floating-theme');
    await panelPage.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);

    const page = await ext.context.newPage();
    ext.attachPageListeners(page, 'fixture-theme');
    await page.goto(`${ext.baseUrl}/article.html`);
    // White website
    await page.evaluate(() => {
      document.body.style.backgroundColor = '#ffffff';
      document.body.style.color = '#111111';
    });

    await dragSelectElement(page, '#p1', 'Neural');
    const host = page.locator('#ra-floating-menu-host');
    await expect(host).toHaveAttribute('data-theme', 'light');
    const lightMenuBg = await host.evaluate((el) => {
      const menu = el.shadowRoot?.querySelector('.ra-menu');
      return menu ? getComputedStyle(menu).backgroundColor : '';
    });
    expect(lightMenuBg).toBe('rgb(255, 255, 255)');

    // Switch theme in panel WITHOUT reloading the website page
    await panelPage.getByTestId('theme-toggle').click();
    await expect(panelPage.locator('html')).toHaveAttribute('data-theme', 'dark');

    // Dark website
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      document.body.style.backgroundColor = '#09090b';
      document.body.style.color = '#fafafa';
    });

    await dragSelectElement(page, '#p1', 'networks');
    await expect(host).toHaveAttribute('data-theme', 'dark');
    const darkMenuBg = await host.evaluate((el) => {
      const menu = el.shadowRoot?.querySelector('.ra-menu');
      return menu ? getComputedStyle(menu).backgroundColor : '';
    });
    expect(darkMenuBg).toBe('rgb(30, 41, 59)');
  });

  test('captures light and dark screenshots for Meaning, Explain background, Code, Settings, and History', async () => {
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
    await panelPage.setViewportSize({ width: 420, height: 760 });
    ext.attachPageListeners(panelPage, 'panel-screenshots');
    await panelPage.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);

    const fixturePage = await ext.context.newPage();
    ext.attachPageListeners(fixturePage, 'fixture-screenshots');
    await fixturePage.goto(`${ext.baseUrl}/code-and-math.html`);

    // 1. Meaning
    await dragSelectElement(fixturePage, '#plain-text', 'Gradient');
    await fixturePage.locator('#ra-floating-menu-host button[data-action="meaning"]').click();
    await expect(panelPage.getByTestId('answer-text')).toBeVisible();
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'theme-light-meaning.png') });
    await panelPage.getByTestId('theme-toggle').click();
    await expect(panelPage.locator('html')).toHaveAttribute('data-theme', 'dark');
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'theme-dark-meaning.png') });

    // Switch back to light for next sequence
    await panelPage.getByTestId('theme-toggle').click();
    await expect(panelPage.locator('html')).toHaveAttribute('data-theme', 'light');

    // 2. Explain with background card
    await dragSelectElement(fixturePage, '#plain-text', 'parameters');
    await fixturePage.locator('#ra-floating-menu-host button[data-action="explain"]').click();
    await expect(panelPage.getByTestId('background-card')).toBeVisible();
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'theme-light-explain-bg.png') });
    await panelPage.getByTestId('theme-toggle').click();
    await expect(panelPage.locator('html')).toHaveAttribute('data-theme', 'dark');
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'theme-dark-explain-bg.png') });

    await panelPage.getByTestId('theme-toggle').click();

    // 3. Code answer
    await dragSelectElement(fixturePage, '#python-block', 'def softmax');
    await fixturePage.locator('#ra-floating-menu-host button[data-action="explain"]').click();
    await expect(panelPage.getByTestId('code-steps')).toBeVisible();
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'theme-light-code.png') });
    await panelPage.getByTestId('theme-toggle').click();
    await expect(panelPage.locator('html')).toHaveAttribute('data-theme', 'dark');
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'theme-dark-code.png') });

    await panelPage.getByTestId('theme-toggle').click();

    // 4. Settings
    await panelPage.getByTestId('settings-btn').click();
    await expect(panelPage.getByTestId('settings-view')).toBeVisible();
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'theme-light-settings.png') });
    await panelPage.getByTestId('theme-toggle').click();
    await expect(panelPage.locator('html')).toHaveAttribute('data-theme', 'dark');
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'theme-dark-settings.png') });

    await panelPage.getByTestId('theme-toggle').click();

    // 5. History
    await panelPage.getByTestId('nav-history').click();
    await expect(panelPage.getByTestId('history-view')).toBeVisible();
    await expect(panelPage.getByTestId('history-item').first()).toBeVisible();
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'theme-light-history.png') });
    await panelPage.getByTestId('theme-toggle').click();
    await expect(panelPage.locator('html')).toHaveAttribute('data-theme', 'dark');
    await panelPage.screenshot({ path: path.join(ARTIFACTS_DIR, 'theme-dark-history.png') });
  });
});
