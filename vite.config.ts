import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { factorioBridge } from './tools/factorio/bridge-plugin.js';
import { factorioAssets } from './tools/factorio/assets-plugin.js';
import { modImporter } from './tools/mods/mods-plugin.js';
import fs from 'node:fs';

const read = (file: string) => JSON.parse(fs.readFileSync(new URL(file, import.meta.url), 'utf8'));

// https://vitejs.dev/config/
export default defineConfig({
  define: {
    // what this app is, and which bridge mod it was made for (the Game tab says when the game has another)
    __APP_VERSION__: JSON.stringify(read('./package.json').version),
    __MOD_VERSION__: JSON.stringify(read('./factorio-mod/cnsim-bridge/info.json').version)
  },
  plugins: [react(), tailwindcss(), factorioBridge(), factorioAssets(import.meta.dirname), modImporter()],
  // no folder is copied into builds as is: the game's art must never end up in one
  publicDir: false,
  server: {
    port: 3000,
    // this computer only (`vite preview` follows): the dev server hands out any file of the project
    host: 'localhost',
    // and only to the app itself: by default Vite lets every page on localhost, whatever its port,
    // read what it serves
    cors: false
  },
  preview: { cors: false }
});
