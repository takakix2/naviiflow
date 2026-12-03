import { writeFileSync } from 'node:fs';
import type { Browser, CDPSession, Page } from 'playwright';
import { baseUrlFor, launchBrowser, startPreviewServers, type Engine } from './servers';

type Kind = 'light' | 'rich';

interface PhaseMetrics {
  frames: number;
  avgFrameMs: number;
  p95FrameMs: number;
  maxFrameMs: number;
  fps: number;
  droppedOver17ms: number;
  droppedOver33ms: number;
  scriptMs: number;
  layoutMs: number;
  taskMs: number;
}

interface CaseResult {
  engine: Engine;
  count: number;
  edges: number;
  kind: Kind;
  throttle: number;
  readyMs: number;
  jsHeapMb: number;
  drag1: PhaseMetrics;
  drag20: PhaseMetrics;
  stream20: PhaseMetrics;
  panZoom: PhaseMetrics;
}

function expectedEdges(count: number): number {
  const cols = Math.ceil(Math.sqrt(count));
  let e = 0;
  for (let i = 0; i < count; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    if (col > 0) e++;
    if (row > 0 && col % 3 === 1) e++;
  }
  return e;
}

function summarizeFrames(deltas: number[], cdpBefore: Record<string, number>, cdpAfter: Record<string, number>): PhaseMetrics {
  const sorted = [...deltas].sort((a, b) => a - b);
  const n = sorted.length || 1;
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const avg = sum / n;
  const p95 = sorted[Math.min(n - 1, Math.floor(n * 0.95))] ?? 0;
  const max = sorted[n - 1] ?? 0;
  const dropped17 = deltas.filter((d) => d > 17.5).length;
  const dropped33 = deltas.filter((d) => d > 33.4).length;

  const diffSec = (key: string) => Math.max(0, (cdpAfter[key] ?? 0) - (cdpBefore[key] ?? 0));

  return {
    frames: deltas.length,
    avgFrameMs: round2(avg),
    p95FrameMs: round2(p95),
    maxFrameMs: round2(max),
    fps: round1(sum > 0 ? (deltas.length * 1000) / sum : 0),
    droppedOver17ms: dropped17,
    droppedOver33ms: dropped33,
    scriptMs: round2(diffSec('ScriptDuration') * 1000),
    layoutMs: round2((diffSec('LayoutDuration') + diffSec('RecalcStyleDuration')) * 1000),
    taskMs: round2(diffSec('TaskDuration') * 1000),
  };
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

async function readCdpMetrics(cdp: CDPSession): Promise<Record<string, number>> {
  const { metrics } = await cdp.send('Performance.getMetrics');
  const out: Record<string, number> = {};
  for (const m of metrics) out[m.name] = m.value;
  return out;
}

async function startRafSampler(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as {
      __rafDeltas: number[];
      __rafStop: boolean;
    };
    w.__rafDeltas = [];
    w.__rafStop = false;
    let prev = performance.now();
    const loop = (now: number) => {
      if (w.__rafStop) return;
      w.__rafDeltas.push(now - prev);
      prev = now;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame((now) => {
      prev = now;
      requestAnimationFrame(loop);
    });
  });
}

async function stopRafSampler(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const w = window as unknown as {
      __rafDeltas: number[];
      __rafStop: boolean;
    };
    w.__rafStop = true;
    return w.__rafDeltas;
  });
}

async function nextFrame(page: Page) {
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
}

async function waitForServer(url: string, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Preview server did not start at ${url}`);
}

async function runCase(browser: Browser, engine: Engine, count: number, kind: Kind, throttle: number): Promise<CaseResult> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');

  const wantEdges = expectedEdges(count);

  try {
    const navStart = performance.now();
    await page.goto(`${baseUrlFor(engine)}/?engine=${engine}&count=${count}&kind=${kind}`, {
      waitUntil: 'domcontentloaded',
    });

    await page.waitForFunction(
      ({ expectedN, expectedE, expectedEngine }) => {
        const b = window.__bench;
        if (!window.__benchReady || !b) return false;
        if (b.engine !== expectedEngine) return false;
        const c = b.getRenderedCounts();
        return c.nodes === expectedN && c.edges === expectedE;
      },
      { expectedN: count, expectedE: wantEdges, expectedEngine: engine },
      { timeout: 15000 },
    );
    const readyMs = round1(performance.now() - navStart);

    // Let layout settle before throttling and measuring
    await nextFrame(page);
    await nextFrame(page);

    if (throttle > 1) {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
    }

    const meta = await page.evaluate(() => {
      const b = window.__bench!;
      const targetId = b.targetNodeId;
      const pt = b.getNodeDragPoint(targetId);
      const rect = b.getNodeScreenRect(targetId);
      const vis20 = b.visibleNodeIds.slice(0, 20);
      return { targetId, pt, rect, vis20 };
    });

    if (!meta.pt || !meta.rect) {
      throw new Error(`[${engine} ${count} ${kind}] Target node ${meta.targetId} not found on screen`);
    }

    // ── Phase 1: Single-node continuous drag (48 frames) ──
    await page.mouse.move(meta.pt.x, meta.pt.y);
    await page.mouse.down();
    await nextFrame(page);

    const m1Before = await readCdpMetrics(cdp);
    await startRafSampler(page);

    const steps1 = 48;
    for (let i = 1; i <= steps1; i++) {
      const angle = (i / steps1) * Math.PI * 1.5; // ends at 270 deg so final position != start
      const x = meta.pt.x + Math.cos(angle) * 36;
      const y = meta.pt.y + Math.sin(angle) * 36;
      await page.mouse.move(x, y);
      await nextFrame(page);
    }

    const d1 = await stopRafSampler(page);
    const m1After = await readCdpMetrics(cdp);

    const rectAfter1 = await page.evaluate((id) => window.__bench!.getNodeScreenRect(id), meta.targetId);
    await page.mouse.up();
    await nextFrame(page);

    if (!rectAfter1 || Math.hypot(rectAfter1.x - meta.rect.x, rectAfter1.y - meta.rect.y) < 12) {
      throw new Error(
        `[${engine} ${count} ${kind}] Single-node drag did not move node! before=${JSON.stringify(meta.rect)} after=${JSON.stringify(rectAfter1)}`,
      );
    }
    const drag1 = summarizeFrames(d1, m1Before, m1After);

    // ── Phase 2: 20-node multi-select drag (40 frames) ──
    const multiIds = meta.vis20;
    const probeSecondId = multiIds[Math.min(10, multiIds.length - 1)];
    await page.evaluate((ids) => window.__bench!.selectNodes(ids), multiIds);
    await nextFrame(page);
    await nextFrame(page);

    const multiStart = await page.evaluate(
      ({ first, second }) => ({
        pt: window.__bench!.getNodeDragPoint(first),
        r1: window.__bench!.getNodeScreenRect(first),
        r2: window.__bench!.getNodeScreenRect(second),
      }),
      { first: multiIds[0], second: probeSecondId },
    );
    if (!multiStart.pt || !multiStart.r1 || !multiStart.r2) {
      throw new Error(`[${engine} ${count} ${kind}] Multi-drag nodes missing`);
    }

    await page.mouse.move(multiStart.pt.x, multiStart.pt.y);
    await page.mouse.down();
    await nextFrame(page);

    const m2Before = await readCdpMetrics(cdp);
    await startRafSampler(page);

    const steps2 = 40;
    for (let i = 1; i <= steps2; i++) {
      const dx = (i / steps2) * 40;
      const dy = Math.sin((i / steps2) * Math.PI) * 20 + 18;
      await page.mouse.move(multiStart.pt.x + dx, multiStart.pt.y + dy);
      await nextFrame(page);
    }

    const d2 = await stopRafSampler(page);
    const m2After = await readCdpMetrics(cdp);

    const multiEnd = await page.evaluate(
      ({ first, second }) => ({
        r1: window.__bench!.getNodeScreenRect(first),
        r2: window.__bench!.getNodeScreenRect(second),
      }),
      { first: multiIds[0], second: probeSecondId },
    );
    await page.mouse.up();
    await page.evaluate(() => window.__bench!.clearSelection());
    await nextFrame(page);

    if (
      !multiEnd.r1 ||
      !multiEnd.r2 ||
      Math.hypot(multiEnd.r1.x - multiStart.r1.x, multiEnd.r1.y - multiStart.r1.y) < 15 ||
      Math.hypot(multiEnd.r2.x - multiStart.r2.x, multiEnd.r2.y - multiStart.r2.y) < 15
    ) {
      throw new Error(`[${engine} ${count} ${kind}] Multi-select drag did not move all selected nodes`);
    }
    const drag20 = summarizeFrames(d2, m2Before, m2After);

    // ── Phase 3: High-frequency data stream (20 nodes/frame × 60 frames) ──
    const m3Before = await readCdpMetrics(cdp);
    const streamOut = await page.evaluate(async () => {
      const deltas: number[] = [];
      const totalTicks = 60;
      await new Promise<void>((resolve) => {
        let tick = 1;
        let prev = performance.now();
        const step = (now: number) => {
          deltas.push(now - prev);
          prev = now;
          window.__bench!.stepDataStream(tick, 20);
          tick++;
          if (tick <= totalTicks) {
            requestAnimationFrame(step);
          } else {
            requestAnimationFrame((endNow) => {
              deltas.push(endNow - prev);
              resolve();
            });
          }
        };
        requestAnimationFrame((startNow) => {
          prev = startNow;
          window.__bench!.stepDataStream(tick++, 20);
          requestAnimationFrame(step);
        });
      });
      const firstId = window.__bench!.visibleNodeIds[0];
      return {
        deltas,
        valText: window.__bench!.getNodeValueText(firstId),
      };
    });
    const m3After = await readCdpMetrics(cdp);

    // React may flush the final heavy commit one macrotask later when frame budget overflows
    if (streamOut.valText !== '6000') {
      await page.waitForFunction(
        () => {
          const b = window.__bench!;
          return b.getNodeValueText(b.visibleNodeIds[0]) === '6000';
        },
        undefined,
        { timeout: 3000 },
      );
    }
    const stream20 = summarizeFrames(streamOut.deltas, m3Before, m3After);

    // ── Phase 4: Pan (24 frames) + Wheel Zoom (24 frames) ──
    const vpBefore = await page.evaluate(() => window.__bench!.getViewportTransform());
    await page.mouse.move(10, 420);
    await page.mouse.down();
    await nextFrame(page);

    const m4Before = await readCdpMetrics(cdp);
    await startRafSampler(page);

    for (let i = 1; i <= 24; i++) {
      await page.mouse.move(10 + i * 6, 420 + (i % 2 === 0 ? 4 : -4));
      await nextFrame(page);
    }
    await page.mouse.up();
    const vpMid = await page.evaluate(() => window.__bench!.getViewportTransform());
    if (!vpMid || vpMid === vpBefore) {
      throw new Error(`[${engine} ${count} ${kind}] Pan did not update viewport transform`);
    }
    await page.mouse.move(640, 400);
    for (let i = 1; i <= 24; i++) {
      const deltaY = i <= 16 ? -60 : 50;
      await page.mouse.wheel(0, deltaY);
      await nextFrame(page);
    }

    const d4 = await stopRafSampler(page);
    const m4After = await readCdpMetrics(cdp);

    const vpAfter = await page.evaluate(() => window.__bench!.getViewportTransform());
    if (!vpAfter || vpAfter === vpMid) {
      throw new Error(`[${engine} ${count} ${kind}] Zoom did not update viewport transform`);
    }
    const panZoom = summarizeFrames(d4, m4Before, m4After);

    const finalCdp = await readCdpMetrics(cdp);
    const jsHeapMb = round2((finalCdp.JSHeapUsedSize ?? 0) / (1024 * 1024));

    return {
      engine,
      count,
      edges: wantEdges,
      kind,
      throttle,
      readyMs,
      jsHeapMb,
      drag1,
      drag20,
      stream20,
      panZoom,
    };
  } finally {
    await context.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const throttleArgIdx = args.indexOf('--throttle');
  const throttle = throttleArgIdx >= 0 ? Number(args[throttleArgIdx + 1] ?? '1') : 1;
  const includeUnmemo = args.includes('--include-unmemo');
  const countsArgIdx = args.indexOf('--counts');
  const counts = countsArgIdx >= 0 ? args[countsArgIdx + 1].split(',').map((s) => Number(s.trim())) : [25, 50, 100, 200, 300];
  const kindsArgIdx = args.indexOf('--kinds');
  const kinds: Kind[] = kindsArgIdx >= 0 ? (args[kindsArgIdx + 1].split(',') as Kind[]) : ['light', 'rich'];

  const enginesArgIdx = args.indexOf('--engines');
  const engines: Engine[] =
    enginesArgIdx >= 0
      ? (args[enginesArgIdx + 1].split(',').map((s) => s.trim()) as Engine[])
      : includeUnmemo
        ? ['naviiflow', 'reactflow', 'reactflow-unmemo']
        : ['naviiflow', 'reactflow'];

  const servers = startPreviewServers(engines);
  const browser = await launchBrowser();

  try {
    for (const engine of engines) await waitForServer(baseUrlFor(engine));

    // Warmup run so JIT / browser caches don't skew the first measurement
    console.log('Warming up browser...');
    for (const engine of engines) await runCase(browser, engine, 100, 'light', 1);

    const results: CaseResult[] = [];
    for (const kind of kinds) {
      for (const count of counts) {
        // Interleave engines at each (kind, count) so system drift affects both equally
        for (const engine of engines) {
          process.stdout.write(
            `Running ${kind.padEnd(5)} | ${String(count).padStart(4)} nodes | ${engine.padEnd(16)} (CPU ${throttle}x)... `,
          );
          const res = await runCase(browser, engine, count, kind, throttle);
          results.push(res);
          console.log(
            `ready=${res.readyMs}ms | drag1: ${res.drag1.fps}fps (script ${res.drag1.scriptMs}ms, p95 ${res.drag1.p95FrameMs}ms) | drag20: ${res.drag20.fps}fps (script ${res.drag20.scriptMs}ms) | stream20: ${res.stream20.fps}fps (script ${res.stream20.scriptMs}ms)`,
          );
        }
      }
    }

    const suffix = enginesArgIdx >= 0 ? `-${engines.join('+')}` : '';
    const outPath = new URL(`../results-cpu${throttle}x${suffix}.json`, import.meta.url).pathname;
    writeFileSync(outPath, JSON.stringify(results, null, 2));
    console.log(`\nSaved detailed JSON to ${outPath}`);
  } finally {
    await browser.close();
    for (const s of servers) s.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
