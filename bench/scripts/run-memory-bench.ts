import { writeFileSync } from 'node:fs';
import type { Browser, CDPSession, Page } from 'playwright';
import { baseUrlFor, launchBrowser, startPreviewServers, type Engine } from './servers';

type Kind = 'light' | 'rich';

interface AllocPhase {
  frames: number;
  totalAllocKb: number;
  kbPerFrame: number;
}

interface GcRunMetrics {
  frames: number;
  totalAllocKb: number;
  kbPerFrame: number;
  gcCount: number;
  gcPauseMs: number;
}

interface MemoryCaseResult {
  engine: Engine;
  count: number;
  edges: number;
  kind: Kind;
  liveHeapAfterMountMb: number;
  drag1: AllocPhase;
  drag20: AllocPhase;
  stream20: AllocPhase;
  panZoom: AllocPhase;
  sustainedDrag180: GcRunMetrics;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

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

function sumProfileBytes(node: { selfSize?: number; children?: unknown[] }): number {
  let total = node.selfSize ?? 0;
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      total += sumProfileBytes(child as { selfSize?: number; children?: unknown[] });
    }
  }
  return total;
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

async function measureAllocPhase(cdp: CDPSession, frames: number, action: () => Promise<void>): Promise<AllocPhase> {
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('HeapProfiler.startSampling', {
    samplingInterval: 512,
    includeObjectsCollectedByMajorGC: true,
    includeObjectsCollectedByMinorGC: true,
  });
  await action();
  const { profile } = await cdp.send('HeapProfiler.stopSampling');
  const bytes = sumProfileBytes(profile.head);
  const totalAllocKb = round1(bytes / 1024);
  return {
    frames,
    totalAllocKb,
    kbPerFrame: round2(bytes / 1024 / Math.max(1, frames)),
  };
}

async function runMemoryCase(browser: Browser, engine: Engine, count: number, kind: Kind): Promise<MemoryCaseResult> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('HeapProfiler.enable');

  const wantEdges = expectedEdges(count);

  try {
    await page.goto(`${baseUrlFor(engine)}/?engine=${engine}&count=${count}&kind=${kind}`, {
      waitUntil: 'domcontentloaded',
    });

    await page.waitForFunction(
      ({ expectedN, expectedE, expectedEngine }) => {
        const b = window.__bench;
        if (!window.__benchReady || !b || b.engine !== expectedEngine) return false;
        const c = b.getRenderedCounts();
        return c.nodes === expectedN && c.edges === expectedE;
      },
      { expectedN: count, expectedE: wantEdges, expectedEngine: engine },
      { timeout: 15000 },
    );

    await nextFrame(page);
    await nextFrame(page);

    // Baseline live heap right after mount + forced GC
    await cdp.send('HeapProfiler.collectGarbage');
    const { metrics: baseMetrics } = await cdp.send('Performance.getMetrics');
    const heapUsed = baseMetrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? 0;
    const liveHeapAfterMountMb = round2(heapUsed / (1024 * 1024));

    const meta = await page.evaluate(() => {
      const b = window.__bench!;
      return {
        targetId: b.targetNodeId,
        pt: b.getNodeDragPoint(b.targetNodeId)!,
        vis20: b.visibleNodeIds.slice(0, 20),
      };
    });

    // Warm up JIT on drag path once so JIT compilation allocations aren't counted as steady-state frame churn
    await page.mouse.move(meta.pt.x, meta.pt.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) {
      await page.mouse.move(meta.pt.x + (i % 2) * 4, meta.pt.y);
      await nextFrame(page);
    }
    await page.mouse.up();
    await nextFrame(page);

    // 1. Single-node drag (60 frames)
    const pt1 = await page.evaluate((id) => window.__bench!.getNodeDragPoint(id)!, meta.targetId);
    await page.mouse.move(pt1.x, pt1.y);
    await page.mouse.down();
    await nextFrame(page);

    const drag1 = await measureAllocPhase(cdp, 60, async () => {
      for (let i = 1; i <= 60; i++) {
        const angle = (i / 60) * Math.PI * 2;
        await page.mouse.move(pt1.x + Math.cos(angle) * 32, pt1.y + Math.sin(angle) * 32);
        await nextFrame(page);
      }
    });
    await page.mouse.up();
    await nextFrame(page);

    // 2. 20-node multi-select drag (60 frames)
    await page.evaluate((ids) => window.__bench!.selectNodes(ids), meta.vis20);
    await nextFrame(page);
    const pt2 = await page.evaluate((id) => window.__bench!.getNodeDragPoint(id)!, meta.vis20[0]);
    await page.mouse.move(pt2.x, pt2.y);
    await page.mouse.down();
    await nextFrame(page);

    const drag20 = await measureAllocPhase(cdp, 60, async () => {
      for (let i = 1; i <= 60; i++) {
        const angle = (i / 60) * Math.PI * 2;
        await page.mouse.move(pt2.x + Math.cos(angle) * 28, pt2.y + Math.sin(angle) * 28);
        await nextFrame(page);
      }
    });
    await page.mouse.up();
    await page.evaluate(() => window.__bench!.clearSelection());
    await nextFrame(page);

    // 3. Data stream 20 nodes/frame (60 frames) — run purely inside browser rAF so Playwright IPC doesn't add noise
    const stream20 = await measureAllocPhase(cdp, 60, async () => {
      await page.evaluate(async () => {
        await new Promise<void>((resolve) => {
          let tick = 1;
          const step = () => {
            window.__bench!.stepDataStream(tick++, 20);
            if (tick <= 60) requestAnimationFrame(step);
            else requestAnimationFrame(() => resolve());
          };
          requestAnimationFrame(step);
        });
      });
    });

    // 4. Pan + Zoom (60 frames: 30 pan + 30 wheel)
    await page.mouse.move(10, 420);
    await page.mouse.down();
    await nextFrame(page);

    const panZoom = await measureAllocPhase(cdp, 60, async () => {
      for (let i = 1; i <= 30; i++) {
        await page.mouse.move(10 + i * 5, 420 + (i % 2 === 0 ? 3 : -3));
        await nextFrame(page);
      }
      await page.mouse.up();
      await page.mouse.move(640, 400);
      for (let i = 1; i <= 30; i++) {
        await page.mouse.wheel(0, i <= 15 ? -50 : 45);
        await nextFrame(page);
      }
    });

    // 5. Sustained 180-frame drag (3s @ 60fps) with GC event tracing + allocation sampling
    const pt5 = await page.evaluate((id) => window.__bench!.getNodeDragPoint(id)!, meta.targetId);
    await page.mouse.move(pt5.x, pt5.y);
    await page.mouse.down();
    await nextFrame(page);

    await cdp.send('HeapProfiler.collectGarbage');
    const traceEvents: { name: string; ph: string; dur?: number }[] = [];
    const onTrace = (d: { value: { name: string; ph: string; dur?: number }[] }) => {
      traceEvents.push(...d.value);
    };
    cdp.on('Tracing.dataCollected', onTrace);

    await cdp.send('HeapProfiler.startSampling', {
      samplingInterval: 512,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    });
    await cdp.send('Tracing.start', { categories: 'devtools.timeline,v8' });

    const sustainedFrames = 180;
    for (let i = 1; i <= sustainedFrames; i++) {
      const angle = (i / 60) * Math.PI * 2;
      await page.mouse.move(pt5.x + Math.cos(angle) * 35, pt5.y + Math.sin(angle) * 35);
      await nextFrame(page);
    }

    const traceDone = new Promise<void>((r) => cdp.once('Tracing.tracingComplete', () => r()));
    await cdp.send('Tracing.end');
    await traceDone;
    cdp.off('Tracing.dataCollected', onTrace);

    const { profile: sustainedProfile } = await cdp.send('HeapProfiler.stopSampling');
    await page.mouse.up();

    const gcEvents = traceEvents.filter(
      (ev) =>
        ev.ph === 'X' &&
        (ev.name === 'MinorGC' || ev.name === 'MajorGC' || ev.name === 'V8.GC_SCAVENGER' || ev.name === 'V8.GC_MC_INCREMENTAL'),
    );
    // Avoid double-counting devtools wrapper (MinorGC) + inner V8 event: count MinorGC + MajorGC
    const timelineGc = traceEvents.filter((ev) => ev.ph === 'X' && (ev.name === 'MinorGC' || ev.name === 'MajorGC'));
    const chosenGc = timelineGc.length > 0 ? timelineGc : gcEvents;
    const gcPauseMs = round2(chosenGc.reduce((acc, ev) => acc + (ev.dur ?? 0) / 1000, 0));
    const sustainedBytes = sumProfileBytes(sustainedProfile.head);

    return {
      engine,
      count,
      edges: wantEdges,
      kind,
      liveHeapAfterMountMb,
      drag1,
      drag20,
      stream20,
      panZoom,
      sustainedDrag180: {
        frames: sustainedFrames,
        totalAllocKb: round1(sustainedBytes / 1024),
        kbPerFrame: round2(sustainedBytes / 1024 / sustainedFrames),
        gcCount: chosenGc.length,
        gcPauseMs,
      },
    };
  } finally {
    await context.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const includeUnmemo = args.includes('--include-unmemo');
  const enginesArgIdx = args.indexOf('--engines');
  const engines: Engine[] =
    enginesArgIdx >= 0
      ? (args[enginesArgIdx + 1].split(',').map((s) => s.trim()) as Engine[])
      : includeUnmemo
        ? ['naviiflow', 'reactflow', 'reactflow-unmemo']
        : ['naviiflow', 'reactflow'];
  const counts = [25, 50, 100, 200, 300];
  const kinds: Kind[] = ['light', 'rich'];

  const servers = startPreviewServers(engines);
  const browser = await launchBrowser();

  try {
    for (const engine of engines) await waitForServer(baseUrlFor(engine));
    console.log('Warming up...');
    for (const engine of engines) await runMemoryCase(browser, engine, 100, 'light');

    const results: MemoryCaseResult[] = [];
    for (const kind of kinds) {
      for (const count of counts) {
        for (const engine of engines) {
          process.stdout.write(`Memory ${kind.padEnd(5)} | ${String(count).padStart(4)} nodes | ${engine.padEnd(16)}... `);
          const res = await runMemoryCase(browser, engine, count, kind);
          results.push(res);
          console.log(
            `live=${res.liveHeapAfterMountMb}MB | drag1=${res.drag1.totalAllocKb}KB (${res.drag1.kbPerFrame}KB/f) | stream20=${res.stream20.totalAllocKb}KB | 180f-drag: ${res.sustainedDrag180.totalAllocKb}KB, GC=${res.sustainedDrag180.gcCount} (${res.sustainedDrag180.gcPauseMs}ms)`,
          );
        }
      }
    }

    const suffix = enginesArgIdx >= 0 ? `-${engines.join('+')}` : '';
    const outPath = new URL(`../results-memory${suffix}.json`, import.meta.url).pathname;
    writeFileSync(outPath, JSON.stringify(results, null, 2));
    console.log(`\nSaved memory benchmark JSON to ${outPath}`);
  } finally {
    await browser.close();
    for (const s of servers) s.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
