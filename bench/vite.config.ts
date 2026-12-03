import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import solid from '@solidjs/vite-plugin';

const NAVIIFLOW_ENTRY = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const NAVIIFLOW_ROOT = fileURLToPath(new URL('..', import.meta.url));
const SOLID_FILES = [/\/src\/solid\//, /\/naviiflow\/src\//, /\.\.\/src\//];

export default defineConfig({
  plugins: [react({ exclude: SOLID_FILES }), solid({ include: SOLID_FILES })],
  resolve: {
    alias: [{ find: /^naviiflow$/, replacement: NAVIIFLOW_ENTRY }],
    dedupe: ['solid-js', '@solidjs/web'],
  },
  server: {
    port: 5179,
    strictPort: true,
    fs: { allow: ['.', NAVIIFLOW_ROOT] },
  },
  preview: {
    port: 4179,
    strictPort: true,
  },
});
