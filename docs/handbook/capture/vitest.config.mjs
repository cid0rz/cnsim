import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
// Only for the handbook's data: kept apart so that `npm test` never picks it up.
export default defineConfig({
  root: fileURLToPath(new URL('../../..', import.meta.url)),
  test: { include: ['docs/handbook/capture/*.capture.ts'] }
});
