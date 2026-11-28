/**
 * Serves the icons from the app's own server (`npm run dev` and `vite preview`) under /factorio/,
 * from wherever `cnsim.config.json` says. They never become part of a build.
 */
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { AssetSet, resolveAssets } from './assets.js';

/** What to answer for a path below /factorio/. Only files the set lists exist. */
export function assetReply(set: AssetSet, url: string): { status: 200; type: string; body?: string; file?: string } | { status: 404 } {
  let name: string;
  try {
    name = decodeURIComponent(url.split('?')[0]).replace(/^\/+/, '');
  } catch {
    return { status: 404 };
  }
  if (name === 'manifest.json' && set.manifest) return { status: 200, type: 'application/json', body: JSON.stringify(set.manifest) };
  const file = set.files.get(name);
  return file ? { status: 200, type: 'image/png', file } : { status: 404 };
}

export function factorioAssets(project = process.cwd()): Plugin {
  const attach = (server: { middlewares: { use(path: string, handler: (req: IncomingMessage, res: ServerResponse) => void): unknown }; config: { logger: { info(text: string): void } } }) => {
    // read once: restart the app after changing the configuration
    const set = resolveAssets(project);
    server.config.logger.info(set.note);
    server.middlewares.use('/factorio', (req, res) => {
      const reply = assetReply(set, req.url ?? '/');
      res.statusCode = reply.status;
      if (reply.status === 404) return void res.end();
      res.setHeader('Content-Type', reply.type);
      res.setHeader('Cache-Control', 'no-cache');
      if (reply.body !== undefined) return void res.end(reply.body);
      fs.createReadStream(reply.file!)
        .on('error', () => {
          res.statusCode = 404;
          res.end();
        })
        .pipe(res);
    });
  };
  return { name: 'cnsim-factorio-assets', configureServer: attach, configurePreviewServer: attach };
}
