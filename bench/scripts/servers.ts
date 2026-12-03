import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';

export type Engine = 'naviiflow' | 'naviiflow-cull' | 'reactflow' | 'reactflow-unmemo' | 'dschz' | 'dschz-nocull';

// @dschz/solid-flow needs Solid 2.0, which cannot share a bundle with the Solid 1.x
// the other arms use, so it is built and served from its own directory.
const SERVERS = {
  main: { port: 4179, dir: new URL('..', import.meta.url).pathname },
  dschz: { port: 4180, dir: new URL('../dschz', import.meta.url).pathname },
} as const;

const serverFor = (engine: Engine) => (engine.startsWith('dschz') ? SERVERS.dschz : SERVERS.main);

export function baseUrlFor(engine: Engine): string {
  return `http://127.0.0.1:${serverFor(engine).port}`;
}

export function startPreviewServers(engines: Engine[]): ChildProcess[] {
  const wanted = new Set(engines.map(serverFor));
  return [...wanted].map((s) => {
    console.log(`Starting preview server on http://127.0.0.1:${s.port} (${s.dir})...`);
    return spawn('bun', ['x', 'vite', 'preview', '--port', String(s.port), '--strictPort', '--host', '127.0.0.1'], {
      cwd: s.dir,
      stdio: 'ignore',
    });
  });
}

const CHROME_PATHS = ['/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];

export function launchBrowser() {
  const executablePath = CHROME_PATHS.find((p) => existsSync(p));
  return chromium.launch({
    executablePath,
    headless: true,
    args: ['--disable-dev-shm-usage'],
  });
}
