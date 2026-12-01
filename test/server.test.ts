import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import path from 'node:path';
import http from 'node:http';
import { createServer, resolveConfig, type ViteDevServer } from 'vite';

const root = path.join(import.meta.dirname, '..');
const configFile = path.join(root, 'vite.config.ts');

/** The app's own server, as `npm run dev` starts it: it hands out the files of the project. */
describe('the app server', () => {
  let server: ViteDevServer;
  let port: number;

  beforeAll(async () => {
    server = await createServer({ root, configFile, logLevel: 'silent', server: { port: 41730 } });
    await server.listen();
    port = (server.httpServer!.address() as { port: number }).port;
  }, 30000);
  afterAll(() => server?.close());

  const ask = (url: string, headers: Record<string, string> = {}, method = 'GET') =>
    new Promise<{ status: number; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
      http
        .request({ host: 'localhost', port, path: url, method, headers }, (res) => {
          res.resume();
          resolve({ status: res.statusCode!, headers: res.headers });
        })
        .on('error', reject)
        .end();
    });

  it('serves the app to itself', async () => {
    expect((await ask('/')).status).toBe(200);
    expect((await ask('/src/main.tsx', { origin: `http://localhost:${port}` })).status).toBe(200);
  });

  it('lets no other web page read its files, on this computer or elsewhere', async () => {
    for (const origin of ['http://localhost:8080', 'http://127.0.0.1:5000', 'https://example.com', 'null']) {
      for (const url of ['/package.json', '/src/main.tsx', '/README.md', '/factorio/manifest.json']) {
        const reply = await ask(url, { origin });
        expect(reply.headers['access-control-allow-origin'], `${origin} reading ${url}`).toBeUndefined();
      }
      // nor does a preflight grant it anything
      const preflight = await ask('/package.json', { origin, 'access-control-request-method': 'GET' }, 'OPTIONS');
      expect(preflight.headers['access-control-allow-origin'], `preflight from ${origin}`).toBeUndefined();
    }
  });

  it('answers only when addressed as this computer', async () => {
    expect((await ask('/', { host: 'example.com' })).status).toBe(403);
  });

  it('keeps the same rule for the built app (`vite preview`)', async () => {
    const config = await resolveConfig({ root, configFile, logLevel: 'silent' }, 'serve');
    expect(config.preview.cors).toBe(false);
  });
});
