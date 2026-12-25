import { defineConfig } from 'vite';

/** Two programs from the same code: the API and the background worker. */
export default defineConfig({
  build: { ssr: true, rolldownOptions: { input: ['src/server.ts', 'src/worker.ts'] } },
});
