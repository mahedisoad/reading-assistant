import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type BrowserContext, type Page, type Worker } from '@playwright/test';

export interface ExtensionTestContext {
  context: BrowserContext;
  extensionId: string;
  panelPath: string;
  baseUrl: string;
  errors: string[];
  attachPageListeners: (page: Page, label: string) => void;
  close: () => Promise<void>;
}

const DIST_PATH = path.resolve(process.cwd(), 'dist');
const FIXTURES_PATH = path.resolve(process.cwd(), 'tests/fixtures');
const ARTIFACTS_PATH = path.resolve(process.cwd(), 'tests/artifacts');

function startFixtureServer(): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url ?? '/').split('?')[0];
      if (urlPath === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }
      const safeName = path.basename(urlPath === '/' ? 'article.html' : urlPath);
      const filePath = path.join(FIXTURES_PATH, safeName);

      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }

      const extName = path.extname(safeName).toLowerCase();
      const contentType =
        extName === '.pdf' ? 'application/pdf' : 'text/html; charset=utf-8';
      res.writeHead(200, { 'Content-Type': contentType });
      fs.createReadStream(filePath).pipe(res);
    });

    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

export async function launchExtensionTest(): Promise<ExtensionTestContext> {
  fs.mkdirSync(ARTIFACTS_PATH, { recursive: true });

  const manifestRaw = fs.readFileSync(path.join(DIST_PATH, 'manifest.json'), 'utf-8');
  const manifest = JSON.parse(manifestRaw) as { side_panel?: { default_path?: string } };
  const panelPath = manifest.side_panel?.default_path ?? 'src/sidepanel/index.html';

  const { server, baseUrl } = await startFixtureServer();

  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [
      `--disable-extensions-except=${DIST_PATH}`,
      `--load-extension=${DIST_PATH}`,
    ],
  });

  const errors: string[] = [];

  const recordConsole = (source: string, type: string, text: string) => {
    if (text.includes('[RA] error') || type === 'error') {
      errors.push(`[${source} console.${type}] ${text}`);
    }
  };

  let [serviceWorker]: Worker[] = context.serviceWorkers();
  if (!serviceWorker) {
    serviceWorker = await context.waitForEvent('serviceworker');
  }
  serviceWorker.on('console', (msg) => {
    recordConsole('service-worker', msg.type(), msg.text());
  });

  const extensionId = serviceWorker.url().split('/')[2];

  const attachPageListeners = (page: Page, label: string) => {
    page.on('console', (msg) => {
      recordConsole(label, msg.type(), msg.text());
    });
    page.on('pageerror', (err) => {
      errors.push(`[${label} pageerror] ${err.message}`);
    });
  };

  context.on('weberror', (webError) => {
    errors.push(`[weberror] ${webError.error().message}`);
  });

  return {
    context,
    extensionId,
    panelPath,
    baseUrl,
    errors,
    attachPageListeners,
    close: async () => {
      await context.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

