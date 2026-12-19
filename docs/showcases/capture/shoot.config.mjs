import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
// Only for the pictures of the game: needs Factorio with the fCPU mod and ffmpeg; kept apart so that `npm test` never picks it up.
export default defineConfig({
  root: fileURLToPath(new URL('../../..', import.meta.url)),
  test: { include: ['docs/showcases/capture/*.shoot.ts'], testTimeout: 3600000, hookTimeout: 600000, fileParallelism: false }
});
