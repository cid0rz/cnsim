import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { factorioBridge } from './tools/factorio/bridge-plugin.js';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), factorioBridge()],
  server: {
    port: 3000,
    host: true
  }
});
