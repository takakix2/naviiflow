import solid from '@solidjs/vite-plugin';
import { defineConfig } from 'vitest/config';

// Without the browser condition Node resolves Solid to its server build, where
// effects never re-run — reactive tests then pass or fail for the wrong reason.
// `development` turns on Solid's diagnostics. Tests run in Vite's SSR environment,
// so the conditions go there too (and to packages loaded outside Vite).
const CONDITIONS = ['development', 'browser'];

export default defineConfig({
  plugins: [solid()],
  resolve: { conditions: CONDITIONS },
  ssr: { resolve: { conditions: CONDITIONS, externalConditions: CONDITIONS } },
  test: {
    environment: 'node',
  },
});
