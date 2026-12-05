import http from 'node:http';

export type MockScenarioKind =
  | 'ok'
  | '429-rpm'
  | '429-rpd'
  | '403-project'
  | '500'
  | '502'
  | '503'
  | '401'
  | '400'
  | '404'
  | 'timeout'
  | 'empty'
  | 'malformed'
  | 'break-stream'
  | 'max-tokens';

export interface MockScenario {
  kind: MockScenarioKind;
  answerText?: string;
  delayMs?: number;
  retryDelayText?: string;
}

export interface RecordedRequest {
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
}

export interface MockServerHandle {
  baseUrl: string;
  port: number;
  setScenarios: (scenarios: MockScenario | MockScenario[]) => void;
  getRequests: () => RecordedRequest[];
  reset: () => void;
  close: () => Promise<void>;
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
  });
}

function detectFormat(urlPath: string): 'gemini' | 'openai' | 'ollama' {
  if (urlPath.startsWith('/v1beta/')) return 'gemini';
  if (urlPath.startsWith('/api/')) return 'ollama';
  return 'openai';
}

export function startMockServer(): Promise<MockServerHandle> {
  let queue: MockScenario[] = [{ kind: 'ok' }];
  let requests: RecordedRequest[] = [];
  const openTimers = new Set<NodeJS.Timeout>();

  const nextScenario = (): MockScenario => {
    if (queue.length > 1) {
      return queue.shift() as MockScenario;
    }
    return queue[0] ?? { kind: 'ok' };
  };

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url ?? '/').split('?')[0];
    const rawBody = await readBody(req);
    let parsedBody: unknown = rawBody;
    try {
      parsedBody = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      parsedBody = rawBody;
    }

    // Control endpoints
    if (urlPath === '/__scenario' && req.method === 'POST') {
      const payload = parsedBody as MockScenario | MockScenario[];
      queue = Array.isArray(payload) ? payload : [payload];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (urlPath === '/__requests' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(requests));
      return;
    }

    if (urlPath === '/__reset' && req.method === 'POST') {
      queue = [{ kind: 'ok' }];
      requests = [];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    // Record LLM request
    requests.push({
      method: req.method ?? 'GET',
      url: req.url ?? '/',
      headers: req.headers,
      body: parsedBody,
    });

    const format = detectFormat(urlPath);

    if (format === 'gemini' && urlPath === '/v1beta/models' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          models: [
            { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-2.5-flash-tts', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/imagen-3.0-generate', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
          ],
        }),
      );
      return;
    }

    if (format === 'openai' && (urlPath === '/v1/models' || urlPath === '/models') && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          data: [{ id: 'llama-3.1-8b-instant' }, { id: 'qwen-qwq-32b' }],
        }),
      );
      return;
    }

    if (format === 'ollama' && urlPath === '/api/tags') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ models: [{ name: 'qwen2.5:3b' }] }));
      return;
    }

    const scenario = nextScenario();
    if (scenario.delayMs && scenario.delayMs > 0) {
      await new Promise<void>((resolve) => {
        const t = setTimeout(() => {
          openTimers.delete(t);
          resolve();
        }, scenario.delayMs);
        openTimers.add(t);
      });
    }

    if (scenario.kind === 'timeout') {
      // Never respond; let client timeout abort.
      const t = setTimeout(() => {
        openTimers.delete(t);
        if (!res.writableEnded) {
          res.end();
        }
      }, 30_000);
      openTimers.add(t);
      req.on('close', () => {
        clearTimeout(t);
        openTimers.delete(t);
      });
      return;
    }

    const sendErrorJson = (status: number, message: string, extraHeaders?: Record<string, string>) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...extraHeaders });
      res.end(JSON.stringify({ error: { message, code: status } }));
    };

    switch (scenario.kind) {
      case '429-rpm':
        sendErrorJson(
          429,
          `Rate limit exceeded. Please retry in ${scenario.retryDelayText ?? '40ms'}.`,
        );
        return;
      case '429-rpd':
        sendErrorJson(429, 'Requests per day (RPD) daily quota exhausted.');
        return;
      case '403-project':
        sendErrorJson(403, 'The free tier is not available for this project.');
        return;
      case '500':
        sendErrorJson(500, 'Internal server error');
        return;
      case '502':
        sendErrorJson(502, 'Bad gateway');
        return;
      case '503':
        sendErrorJson(503, 'Service unavailable');
        return;
      case '401':
        sendErrorJson(401, 'API key not valid. Please pass a valid API key.');
        return;
      case '400':
        sendErrorJson(400, 'API_KEY_INVALID: Bad request key.');
        return;
      case '404':
        sendErrorJson(404, 'Model not found.');
        return;
      case 'malformed':
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.end('data: {not-valid-json\n\n');
        return;
      case 'break-stream':
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        if (format === 'gemini') {
          res.write('data: {"candidates":[{"content":{"parts":[{"text":"Partial broken "}]}}]}\n\n');
        } else if (format === 'ollama') {
          res.write('{"message":{"content":"Partial broken "},"done":false}\n');
        } else {
          res.write('data: {"choices":[{"delta":{"content":"Partial broken "}}]}\n\n');
        }
        setTimeout(() => {
          res.socket?.destroy();
        }, 20);
        return;
      case 'empty':
        if (format === 'gemini') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          res.end('data: {"candidates":[{"content":{"parts":[]}}]}\n\n');
        } else if (format === 'ollama') {
          res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
          res.end('{"message":{"content":""},"done":true}\n');
        } else {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          res.end('data: {"choices":[{"delta":{}}]}\n\ndata: [DONE]\n\n');
        }
        return;
      case 'max-tokens': {
        const text = scenario.answerText ?? 'Cut off answer';
        if (format === 'gemini') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          res.end(
            `data: ${JSON.stringify({
              candidates: [{ content: { parts: [{ text }] }, finishReason: 'MAX_TOKENS' }],
            })}\n\n`,
          );
        } else if (format === 'ollama') {
          res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
          res.end(
            `${JSON.stringify({ message: { content: text }, done: true, done_reason: 'length' })}\n`,
          );
        } else {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          res.end(
            `data: ${JSON.stringify({
              choices: [{ delta: { content: text }, finish_reason: 'length' }],
            })}\n\ndata: [DONE]\n\n`,
          );
        }
        return;
      }
      case 'ok': {
        const text = scenario.answerText ?? 'Mock answer from server.';
        const isStream =
          urlPath.includes('streamGenerateContent') ||
          Boolean((parsedBody as { stream?: boolean } | null)?.stream);

        if (format === 'gemini') {
          if (isStream) {
            res.writeHead(200, { 'Content-Type': 'text/event-stream' });
            res.end(
              `data: ${JSON.stringify({
                candidates: [{ content: { parts: [{ text }] } }],
              })}\n\n`,
            );
          } else {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }));
          }
          return;
        }

        if (format === 'ollama') {
          if (isStream) {
            res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
            res.end(
              `${JSON.stringify({ message: { content: text }, done: false })}\n` +
                `${JSON.stringify({ message: { content: '' }, done: true })}\n`,
            );
          } else {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ message: { content: text }, done: true }));
          }
          return;
        }

        if (isStream) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          res.end(
            `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`,
          );
        } else {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ choices: [{ message: { content: text } }] }));
        }
      }
    }
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        port,
        setScenarios: (s) => {
          queue = Array.isArray(s) ? [...s] : [s];
        },
        getRequests: () => [...requests],
        reset: () => {
          queue = [{ kind: 'ok' }];
          requests = [];
        },
        close: async () => {
          for (const t of openTimers) clearTimeout(t);
          openTimers.clear();
          await new Promise<void>((r) => server.close(() => r()));
        },
      });
    });
  });
}
