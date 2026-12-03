import { fileURLToPath } from 'node:url';
import solid from '@solidjs/vite-plugin';
import { defineConfig } from 'vite';

const BENCH_ROOT = fileURLToPath(new URL('..', import.meta.url));

// A separate build: Solid 2.0 cannot share a page with the Solid 1.x the other arms use.
export default defineConfig({
  plugins: [solid()],
  server: { port: 5180, strictPort: true, fs: { allow: ['.', BENCH_ROOT] } },
  preview: { port: 4180, strictPort: true },
});
