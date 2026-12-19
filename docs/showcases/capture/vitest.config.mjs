import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
// Only for the showcase documents' data: kept apart so that `npm test` never picks it up.
export default defineConfig({
  root: fileURLToPath(new URL('../../..', import.meta.url)),
  test: { include: ['docs/showcases/capture/*.capture.ts'], testTimeout: 120000 }
});
