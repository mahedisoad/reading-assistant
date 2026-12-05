import { expect, test } from '@playwright/test';
import { startMockServer, type MockServerHandle } from '../mock-server';
import { launchExtensionTest, type ExtensionTestContext } from './extension';

test.describe('Settings Redesign & Persistence', () => {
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

  test('fresh profile shows onboarding, auto-saves on Back, persists across reload, isolates providers, and loads filtered models', async () => {
    const panelPage = await ext.context.newPage();
    ext.attachPageListeners(panelPage, 'sidepanel');
    await panelPage.goto(`chrome-extension://${ext.extensionId}/${ext.panelPath}`);

    // Fresh profile: onboarding card shown, never "Start Ollama"
    await expect(panelPage.getByTestId('onboarding-card')).toBeVisible();
    await expect(panelPage.getByTestId('onboarding-card')).toContainText(
      'Choose a provider and add your key',
    );
    await expect(panelPage.locator('body')).not.toContainText('Start Ollama');

    // Open Settings via onboarding button
    await panelPage.getByTestId('onboarding-open-settings').click();
    await expect(panelPage.getByTestId('settings-provider')).toHaveValue('');

    // Select Gemini, enter key & mock base URL -> model dropdown loads & excludes tts/image/embedding
    await panelPage.getByTestId('settings-provider').selectOption('gemini');
    await expect(panelPage.getByTestId('main-ollama-hint')).toHaveCount(0);
    await panelPage.getByTestId('main-base-url').fill(mockServer.baseUrl);
    await panelPage.getByTestId('main-api-key').fill('AQ.PERSIST_TEST_KEY');

    const modelSelect = panelPage.getByTestId('main-model-select');
    await expect(modelSelect).toBeVisible();
    const optionsText = await modelSelect.locator('option').allTextContents();
    expect(optionsText).toContain('gemini-2.5-flash-lite');
    expect(optionsText).toContain('gemini-3.5-flash-lite');
    expect(optionsText.join(' ')).not.toContain('tts');
    expect(optionsText.join(' ')).not.toContain('imagen');
    expect(optionsText.join(' ')).not.toContain('embedding');

    // Select model from dropdown, then press Back WITHOUT clicking Save
    await modelSelect.selectOption('gemini-3.5-flash-lite');
    await panelPage.getByTestId('settings-back').click();

    // Reopen Settings -> provider, key, and model are all still there
    await panelPage.getByTestId('settings-btn').click();
    await expect(panelPage.getByTestId('settings-provider')).toHaveValue('gemini');
    await expect(panelPage.getByTestId('main-api-key')).toHaveValue('AQ.PERSIST_TEST_KEY');
    await expect(panelPage.getByTestId('main-model-input')).toHaveValue('gemini-3.5-flash-lite');

    // Switch to Groq and type a Groq key & manual model -> switch back to Gemini -> Gemini key & model intact
    await panelPage.getByTestId('settings-provider').selectOption('groq');
    await panelPage.getByTestId('main-api-key').fill('gsk_GROQ_KEY');
    await panelPage.getByTestId('main-model-input').fill('llama-3.1-8b-instant');

    await panelPage.getByTestId('settings-provider').selectOption('gemini');
    await expect(panelPage.getByTestId('main-api-key')).toHaveValue('AQ.PERSIST_TEST_KEY');
    await expect(panelPage.getByTestId('main-model-input')).toHaveValue('gemini-3.5-flash-lite');

    // Selecting Ollama shows Ollama hint; Gemini does not
    await panelPage.getByTestId('settings-provider').selectOption('ollama');
    await expect(panelPage.getByTestId('main-ollama-hint')).toBeVisible();
    await panelPage.getByTestId('settings-provider').selectOption('gemini');
    await expect(panelPage.getByTestId('main-ollama-hint')).toHaveCount(0);

    await panelPage.getByTestId('settings-back').click();

    // Reload extension page (simulates browser/panel restart) -> still persisted
    await panelPage.reload();
    await expect(panelPage.getByTestId('onboarding-card')).toHaveCount(0);
    await panelPage.getByTestId('settings-btn').click();
    await expect(panelPage.getByTestId('settings-provider')).toHaveValue('gemini');
    await expect(panelPage.getByTestId('main-api-key')).toHaveValue('AQ.PERSIST_TEST_KEY');
    await expect(panelPage.getByTestId('main-model-input')).toHaveValue('gemini-3.5-flash-lite');
  });
});
