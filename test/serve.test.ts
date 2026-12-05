import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createAppServer, fileBelow, listenFrom, addressedToThisComputer } from '../tools/serve.js';

/** The server of a release: the built app, the icons and the bridge, for this computer only. */
describe('the release server', () => {
  let folder: string;
  let port: number;
  let server: http.Server;
  const secret = 'not for web pages';

  beforeAll(async () => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cnsim-serve-'));
    fs.mkdirSync(path.join(folder, 'app', 'assets'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'app', 'index.html'), '<!doctype html><title>CNSim</title>');
    fs.writeFileSync(path.join(folder, 'app', 'assets', 'index-abc.js'), 'console.log(1)');
    fs.writeFileSync(path.join(folder, 'secret.txt'), secret);
    fs.writeFileSync(path.join(folder, 'icon.png'), 'png');
    const made = createAppServer({
      app: path.join(folder, 'app'),
      assets: { kind: 'pack', files: new Map([['item/coal.png', path.join(folder, 'icon.png')]]), manifest: { signal: {}, item: { coal: 'item/coal.png' }, fluid: {} }, note: '' }
    });
    server = made.server;
    port = await listenFrom(server, 41800);
  });
  afterAll(() => {
    server?.close();
    fs.rmSync(folder, { recursive: true, force: true });
  });

  const ask = (url: string, headers: Record<string, string> = {}, method = 'GET') =>
    new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
      http
        .request({ host: '127.0.0.1', port, path: url, method, headers: { Host: `localhost:${port}`, ...headers } }, (res) => {
          let body = '';
          res.on('data', (c) => (body += c));
          res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body }));
        })
        .on('error', reject)
        .end();
    });

  it('serves the app, its files, and the app again for a path of its own', async () => {
    expect(await ask('/')).toMatchObject({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' } });
    const script = await ask('/assets/index-abc.js');
    expect(script).toMatchObject({ status: 200, body: 'console.log(1)' });
    expect(script.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect(script.headers['cache-control']).toContain('immutable');
    expect((await ask('/some/page')).body).toContain('<title>CNSim</title>');
    expect((await ask('/assets/missing.js')).status).toBe(404);
  });

  it('serves the icons the game provides, and nothing else under /factorio/', async () => {
    expect(JSON.parse((await ask('/factorio/manifest.json')).body).item.coal).toBe('item/coal.png');
    expect(await ask('/factorio/item/coal.png')).toMatchObject({ status: 200, body: 'png' });
    expect((await ask('/factorio/../secret.txt')).status).not.toBe(200);
    expect((await ask('/factorio/item/other.png')).status).toBe(404);
  });

  it('never gives out a file outside the app', async () => {
    for (const url of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/assets/../../secret.txt', '/..%5csecret.txt', '/%00', '/%E0%A4%A']) {
      const reply = await ask(url);
      expect(reply.body, url).not.toContain(secret);
      expect([200, 400, 404], url).toContain(reply.status);
      if (reply.status === 200) expect(reply.body, url).toContain('<title>CNSim</title>');
    }
    // the server resolves its folder first, which on Windows gives it a drive letter and backslashes
    const root = path.resolve('/a/app');
    expect(fileBelow(root, '/../x')).toBe(path.join(root, 'x'));
    expect(fileBelow(root, '/%5c')).toBeUndefined();
  });

  it('answers only a browser on this computer, addressed as this computer', async () => {
    expect((await ask('/', { Host: 'evil.example.com' })).status).toBe(403);
    expect((await ask('/', { Host: `localhost.evil.example.com:${port}` })).status).toBe(403);
    expect((await ask('/bridge/events', { Origin: 'http://example.com', 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
    expect((await ask('/bridge/send', { Origin: 'http://example.com' }, 'POST')).status).toBe(403);
    expect((await ask('/', {}, 'POST')).status).toBe(405);
    expect(addressedToThisComputer({ headers: { host: '[::1]:3000' } })).toBe(true);
    expect(addressedToThisComputer({ headers: {} })).toBe(false);
  });

  it('lets no other web page read it', async () => {
    for (const origin of ['http://localhost:8080', 'http://127.0.0.1:5000', 'http://example.com', 'null']) {
      for (const url of ['/', '/assets/index-abc.js', '/factorio/manifest.json']) {
        const reply = await ask(url, { Origin: origin });
        expect(reply.headers['access-control-allow-origin'], `${origin} ${url}`).toBeUndefined();
      }
    }
    const preflight = await ask('/bridge/send', { Origin: 'http://example.com', 'Access-Control-Request-Method': 'POST' }, 'OPTIONS');
    expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('takes the next port when one is busy', async () => {
    const other = http.createServer();
    const next = await listenFrom(other, port);
    expect(next).toBeGreaterThan(port);
    other.close();
  });
});
