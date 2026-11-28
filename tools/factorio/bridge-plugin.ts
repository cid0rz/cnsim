/**
 * Serves the live bridge from the app's own server (`npm run dev` and `vite preview`):
 *   GET  /bridge/events   server-sent events: what the game says, and whether it answers
 *   POST /bridge/send     one message for the game
 *
 * The app's server listens on this computer only, but can be started for the local network
 * (`--host`), and any web page can try to reach a local server: so these two answer only to a browser
 * on this computer showing the app itself.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { DEFAULT_GAME_PORT, TO_GAME_TYPES, ToGame } from '../../src/core/live.js';
import { GameLink } from './link.js';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOCAL_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const MAX_BODY = 4 * 1024 * 1024;

/** From this computer, addressed as this computer (no DNS rebinding), and not from another site. */
export function isTrusted(request: Pick<IncomingMessage, 'headers'> & { socket: { remoteAddress?: string } }): boolean {
  const { host, origin } = request.headers;
  if (!LOOPBACK.has(request.socket.remoteAddress ?? '') || !host) return false;
  try {
    if (!LOCAL_NAMES.has(new URL(`http://${host}`).hostname)) return false;
    if (origin && new URL(origin).host !== host) return false;
  } catch {
    return false;
  }
  const site = request.headers['sec-fetch-site'];
  return !site || site === 'same-origin' || site === 'none';
}

export function createBridge(gamePort = Number(process.env.CNSIM_GAME_PORT) || DEFAULT_GAME_PORT) {
  const clients = new Set<ServerResponse>();
  let link: GameLink | undefined;
  let closing: NodeJS.Timeout | undefined;

  const event = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;
  const broadcast = (data: unknown) => {
    for (const c of clients) c.write(event(data));
  };

  const open = async () => {
    clearTimeout(closing);
    if (link) return;
    link = new GameLink({ gamePort });
    link.on('online', (online) => broadcast({ kind: 'link', online, gamePort }));
    link.on('message', (message) => broadcast({ kind: 'game', message }));
    await link.start();
  };

  const close = () => {
    clearTimeout(closing);
    link?.stop();
    link = undefined;
  };

  /** Nobody is looking any more: leave the game as it was found. */
  const release = () => {
    closing = setTimeout(async () => {
      if (clients.size || !link) return;
      await link.send({ t: 'unwatch' });
      await link.send({ t: 'speed', speed: 1 });
      close();
    }, 3000);
  };

  async function handle(request: IncomingMessage, response: ServerResponse, next: () => void) {
    const path = request.url?.split('?')[0];
    if (path !== '/bridge/events' && path !== '/bridge/send') return next();
    const reply = (status: number, text = '') => {
      response.statusCode = status;
      response.end(text);
    };
    if (!isTrusted(request)) return reply(403, 'The game bridge only answers to this computer.');

    if (path === '/bridge/events' && request.method === 'GET') {
      response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      clients.add(response);
      request.on('close', () => {
        clients.delete(response);
        if (!clients.size) release();
      });
      await open();
      response.write(event({ kind: 'link', online: link!.online, gamePort }));
      return;
    }

    if (path === '/bridge/send' && request.method === 'POST') {
      // a JSON content type cannot be sent by another site without asking first
      if (!request.headers['content-type']?.startsWith('application/json')) return reply(415);
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > MAX_BODY) return reply(413, 'Too large.');
        chunks.push(chunk);
      }
      let message: ToGame;
      try {
        message = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return reply(400);
      }
      if (!TO_GAME_TYPES.includes(message?.t)) return reply(400, 'Unknown message.');
      if (!link) return reply(409, 'Not connected.');
      await link.send(message);
      return reply(204);
    }
    return reply(405);
  }

  return { handle, close };
}

export function factorioBridge(): Plugin {
  const attach = (server: { middlewares: { use: (fn: any) => void }; httpServer?: { on: (e: string, fn: () => void) => void } | null }) => {
    const bridge = createBridge();
    server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => void bridge.handle(req, res, next));
    server.httpServer?.on('close', bridge.close);
  };
  return { name: 'cnsim-factorio-bridge', configureServer: attach, configurePreviewServer: attach };
}
