import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { factorioBridge } from './tools/factorio/bridge-plugin.js';
import { factorioAssets } from './tools/factorio/assets-plugin.js';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), factorioBridge(), factorioAssets(import.meta.dirname)],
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
