import { defineConfig } from 'vite';
import fs from 'node:fs';

// The server of a release (tools/serve.ts) as one file that needs nothing installed: `npm run package`.
export default defineConfig({
  publicDir: false,
  define: { __APP_VERSION__: JSON.stringify(JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version) },
  ssr: { noExternal: true },
  build: {
    ssr: 'tools/serve.ts',
    outDir: 'release/build/server',
    emptyOutDir: true,
    target: 'node22',
    minify: false
  }
});
