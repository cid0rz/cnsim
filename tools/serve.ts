/**
 * The app's own server for people who download a release (`node cnsim.mjs`): it hands out the built
 * app, the icons from the player's own game and the live bridge, on this computer only. It needs
 * nothing but Node: no packages are installed and no source is built.
 *
 *   node cnsim.mjs [--port N] [--no-open]
 *
 * Built into one file by `npm run package` (vite.serve.config.ts). Like the development server it
 * answers only a browser on this computer, addressed as this computer, and never sets CORS headers,
 * so no other web page can read anything from it.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createBridge } from './factorio/bridge-plugin.js';
import { createMods } from './mods/mods-plugin.js';
import { assetReply } from './factorio/assets-plugin.js';
import { AssetSet, resolveAssets } from './factorio/assets.js';

declare const __APP_VERSION__: string;

const LOCAL_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json'
};

/** Whether the request names this computer: any other name could be a page trying to reach it (DNS rebinding). */
export function addressedToThisComputer(request: Pick<http.IncomingMessage, 'headers'>): boolean {
  const { host } = request.headers;
  if (!host) return false;
  try {
    return LOCAL_NAMES.has(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}

/** The file below `root` that a request path names, or undefined if it would leave `root`. */
export function fileBelow(root: string, urlPath: string): string | undefined {
  let name: string;
  try {
    name = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  } catch {
    return undefined;
  }
  if (name.includes('\0') || name.includes('\\')) return undefined;
  const file = path.resolve(root, '.' + path.posix.normalize('/' + name));
  return file === root || file.startsWith(root + path.sep) ? file : undefined;
}

export interface AppServerOptions {
  /** The folder of the built app (index.html and its assets). */
  app: string;
  /** Where cnsim.config.json and factorio-assets/ are looked for. */
  project?: string;
  /** What to serve under /factorio/; read from the project folder if not given. */
  assets?: AssetSet;
  /** The UDP port of the game (`--enable-lua-udp`). */
  gamePort?: number;
}

export function createAppServer(options: AppServerOptions) {
  const app = path.resolve(options.app);
  const assets = options.assets ?? resolveAssets(path.resolve(options.project ?? path.dirname(app)));
  const bridge = createBridge(options.gamePort);
  const mods = createMods();

  const send = (response: http.ServerResponse, status: number, text = '') => {
    response.statusCode = status;
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    response.end(text);
  };

  const sendFile = (request: http.IncomingMessage, response: http.ServerResponse, file: string, cache: string) => {
    fs.stat(file, (problem, stat) => {
      if (problem || !stat.isFile()) return send(response, 404, 'Not found.');
      response.statusCode = 200;
      response.setHeader('Content-Type', TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream');
      response.setHeader('Content-Length', stat.size);
      response.setHeader('Cache-Control', cache);
      if (request.method === 'HEAD') return void response.end();
      fs.createReadStream(file)
        .on('error', () => response.destroy())
        .pipe(response);
    });
  };

  const server = http.createServer((request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    if (!addressedToThisComputer(request)) return send(response, 403, 'CNSim only answers on this computer.');
    void bridge.handle(request, response, () => void mods.handle(request, response, () => {
      if (request.method !== 'GET' && request.method !== 'HEAD') return send(response, 405);
      const path_ = request.url ?? '/';
      if (path_.startsWith('/factorio/')) {
        const reply = assetReply(assets, path_.slice('/factorio'.length));
        if (reply.status === 404) return send(response, 404);
        if (reply.body !== undefined) {
          response.setHeader('Content-Type', reply.type);
          response.setHeader('Cache-Control', 'no-cache');
          return void response.end(reply.body);
        }
        return sendFile(request, response, reply.file!, 'no-cache');
      }
      const file = fileBelow(app, path_);
      if (!file) return send(response, 400, 'Bad request.');
      fs.stat(file, (problem, stat) => {
        if (!problem && stat.isFile()) {
          // the built files carry a hash in their names; the page itself must be looked at again
          return sendFile(request, response, file, file.endsWith('.html') ? 'no-cache' : 'public, max-age=31536000, immutable');
        }
        // a path that is not a file is one of the app's own (there are none yet), so show the app
        if (path.extname(file)) return send(response, 404, 'Not found.');
        sendFile(request, response, path.join(app, 'index.html'), 'no-cache');
      });
    }));
  });
  server.on('close', () => bridge.close());
  return { server, assets };
}

/** The first port from `from` on that this computer lets us listen on. */
export async function listenFrom(server: http.Server, from: number, tries = 20): Promise<number> {
  for (let port = from; port < from + tries; port++) {
    const listening = await new Promise<boolean>((resolve) => {
      const failed = () => resolve(false);
      server.once('error', failed);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', failed);
        resolve(true);
      });
    });
    if (listening) return port;
  }
  throw new Error(`No free port between ${from} and ${from + tries - 1}. Use --port to choose another.`);
}

function openBrowser(url: string) {
  const [command, args] =
    process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  try {
    spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  } catch {
    /* the address is printed anyway */
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('-h') || args.includes('--help')) {
    console.log('Usage: node cnsim.mjs [--port N] [--no-open]\n\n  --port N    port to use (default 3000; the next free one is taken if busy)\n  --no-open   do not open the browser\n\nStop with Ctrl+C.');
    return;
  }
  const asked = args.indexOf('--port');
  const port = asked >= 0 ? Number(args[asked + 1]) : 3000;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('--port needs a number between 1 and 65535');
    process.exit(2);
  }
  const folder = path.dirname(fileURLToPath(import.meta.url));
  const { server, assets } = createAppServer({ app: path.join(folder, 'app'), project: folder });
  const actual = await listenFrom(server, port);
  const url = `http://localhost:${actual}/`;
  console.log(`CNSim ${typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : ''}\n${assets.note}\n\nOpen ${url}  (this computer only; stop with Ctrl+C)`);
  console.log('To follow your game: install the CNSim bridge mod and start Factorio with --enable-lua-udp 34200');
  if (!args.includes('--no-open')) openBrowser(url);
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
