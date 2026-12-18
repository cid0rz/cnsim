/**
 * The mod importer's side of the app's server:
 *   GET  /mods/api/overview   the game, the mods folder and what is installed
 *   POST /mods/api/plan       what loading some mods takes: order, missing parts, version problems
 *   POST /mods/api/import     the import; answers with lines of JSON: progress, then the packs or an error
 *   GET  /mods/api/icon       a picture from an installed mod or from the game, for the app to show
 *
 * Like the bridge, it answers only a browser on this computer showing the app itself: it reads the
 * player's mods and runs their game.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import type { Plugin } from 'vite';
import { isTrusted } from '../factorio/bridge-plugin.js';
import { importMods, ImportError, overview, planFor } from './importer.js';
import { findGame, findModsFolder, listInstalled } from './scan.js';
import { openSource } from './source.js';

const MAX_BODY = 64 * 1024;
const PREFIX = '/mods/api/';

async function body(request: IncomingMessage): Promise<any | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) return undefined;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    return undefined;
  }
}

const names = (v: unknown): string[] | undefined =>
  Array.isArray(v) && v.length > 0 && v.length <= 40 && v.every((n) => typeof n === 'string' && /^[\w.\- ]{1,100}$/.test(n)) ? (v as string[]) : undefined;

/** A picture named as the game's data names them: "__mod__/graphics/x.png". */
export function iconFile(spec: string, env: NodeJS.ProcessEnv = process.env): Buffer | undefined {
  const m = /^__([\w.\- ]+)__\/(.+\.png)$/i.exec(spec);
  if (!m || m[2].split('/').some((p) => p === '..' || p === '')) return undefined;
  const [, mod, file] = m;
  const game = findGame(env);
  if (game) {
    const own = path.join(game.data, mod, file);
    if (game.official.includes(mod) || mod === 'core') return fs.existsSync(own) ? fs.readFileSync(own) : undefined;
  }
  const folder = findModsFolder(env);
  if (!folder) return undefined;
  const found = listInstalled(folder).filter((x) => x.name === mod).sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }))[0];
  return found ? openSource(found.location)?.read(file) : undefined;
}

export function createMods(env: NodeJS.ProcessEnv = process.env) {
  let busy = false;

  async function handle(request: IncomingMessage, response: ServerResponse, next: () => void) {
    const url = request.url ?? '';
    const route = url.split('?')[0];
    if (!route.startsWith(PREFIX)) return next();
    const reply = (status: number, text = '', type = 'text/plain; charset=utf-8') => {
      response.statusCode = status;
      response.setHeader('Content-Type', type);
      response.end(text);
    };
    const json = (value: unknown, status = 200) => reply(status, JSON.stringify(value), 'application/json');
    if (!isTrusted(request)) return reply(403, 'The mod importer only answers to this computer.');

    try {
      if (route === `${PREFIX}overview` && request.method === 'GET') return json(overview(env));

      if (route === `${PREFIX}icon` && request.method === 'GET') {
        const spec = new URL(url, 'http://localhost').searchParams.get('path') ?? '';
        const bytes = iconFile(spec, env);
        if (!bytes) return reply(404);
        response.statusCode = 200;
        response.setHeader('Content-Type', 'image/png');
        response.setHeader('Cache-Control', 'max-age=3600');
        return void response.end(bytes);
      }

      if (request.method !== 'POST') return reply(405);
      // a JSON content type cannot be sent by another site without asking first
      if (!request.headers['content-type']?.startsWith('application/json')) return reply(415);
      const data = await body(request);
      const wanted = names(data?.names);
      if (!wanted) return reply(400, 'Choose some mods.');

      if (route === `${PREFIX}plan`) {
        const game = findGame(env);
        const folder = findModsFolder(env);
        if (!game || !folder) return json({ error: 'The game or its mods folder was not found.' }, 409);
        return json(planFor(wanted, listInstalled(folder), game.version).view);
      }

      if (route === `${PREFIX}import`) {
        if (busy) return reply(409, 'An import is already running.');
        busy = true;
        response.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-cache' });
        const line = (value: unknown) => response.write(`${JSON.stringify(value)}\n`);
        try {
          const result = await importMods(wanted, { relax: data.relax === true, progress: (text) => line({ progress: text }) }, env);
          line({ result });
        } catch (e) {
          line({ error: (e as Error).message, problems: e instanceof ImportError ? e.problems : [] });
        } finally {
          busy = false;
          response.end();
        }
        return;
      }
      return reply(404);
    } catch (e) {
      if (!response.headersSent) return reply(500, (e as Error).message);
      response.end();
    }
  }

  return { handle };
}

export function modImporter(): Plugin {
  const attach = (server: { middlewares: { use: (fn: any) => void } }) => {
    const mods = createMods();
    server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => void mods.handle(req, res, next));
  };
  return { name: 'cnsim-mod-importer', configureServer: attach, configurePreviewServer: attach };
}
