import { test, expect, type Page } from '@playwright/test';
import { closePeers, createRoom, expectConverged, joinAsGuest, newPeer, pixel, setSize, shortcut, useTool, type Peer, type Point } from './support/app.js';

/**
 * Performance smoke. Bounds are deliberately generous (several times the measured numbers in docs/TESTING.md)
 * so the test only fails on real regressions, not on a busy machine.
 */
const BOUNDS = {
  bigStrokeRemoteMs: 4_000,
  deepUndoMs: 4_000,
  deepUndoRemoteMs: 5_000,
  shallowUndoMs: 1_500,
};

let host: Peer | undefined;
let guest: Peer | undefined;

test.afterEach(async () => {
  await closePeers(host, guest);
});

/** Arms an in-page watcher: resolves with Date.now() once pixel (x,y) of the base canvas satisfies `want` and the whole overlay is empty. */
async function armPixelWatch(page: Page, x: number, y: number, want: 'white' | 'ink'): Promise<void> {
  await page.evaluate(
    ([px, py, mode]) => {
      const w = window as unknown as { __watch?: Promise<number> };
      w.__watch = new Promise<number>((resolve) => {
        const base = document.querySelector('.canvas-layer--base') as HTMLCanvasElement;
        const overlay = document.querySelector('.canvas-layer--overlay') as HTMLCanvasElement;
        const tick = () => {
          const d = base.getContext('2d')!.getImageData(px as number, py as number, 1, 1).data;
          const white = d[0] === 255 && d[1] === 255 && d[2] === 255;
          let pending = false;
          if ((mode === 'white') === white) {
            const o = overlay.getContext('2d')!.getImageData(0, 0, overlay.width, overlay.height).data;
            for (let i = 3; i < o.length; i += 4) {
              if (o[i] !== 0) {
                pending = true;
                break;
              }
            }
          }
          if ((mode === 'white') === white && !pending) resolve(Date.now());
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    },
    [x, y, want] as const,
  );
}

async function watchResult(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __watch: Promise<number> }).__watch);
}

/** Records Date.now() at the next pointerup / keydown in the page. */
async function armInputStamp(page: Page, event: 'pointerup' | 'keydown'): Promise<void> {
  await page.evaluate((type) => {
    const w = window as unknown as { __stamp?: Promise<number> };
    w.__stamp = new Promise((resolve) => window.addEventListener(type, () => resolve(Date.now()), { capture: true, once: true }));
  }, event);
}

async function inputStamp(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __stamp: Promise<number> }).__stamp);
}

test('2000-point size-40 brush stroke and deep undo with 300 ops in history', async ({ browser }) => {
  test.setTimeout(300_000);
  host = await newPeer(browser, 'Ana');
  const code = await createRoom(host.page);
  guest = await joinAsGuest(browser, 'Bia', code);
  const metrics: Record<string, number> = {};

  // 1. One 2000-point brush stroke at size 40 by the host: a spiral over the whole canvas.
  await useTool(host.page, 'brush');
  await setSize(host.page, 40);
  const box = await host.page.locator('.canvas-layer--base').boundingBox();
  const points: Point[] = Array.from({ length: 2000 }, (_, i) => {
    const t = i / 2000;
    const r = 40 + 250 * t;
    const a = t * Math.PI * 24;
    return { x: 576 + r * Math.cos(a) * 1.6, y: 324 + r * Math.sin(a) };
  });
  const probe = { x: Math.round(points[1999]!.x), y: Math.round(points[1999]!.y) };
  // Measured on the guest: the host draws its own pending stroke straight into the visible canvas, so only a
  // remote peer shows the moment the committed op is rasterized (host commit + transfer + guest rasterization).
  await armPixelWatch(guest.page, probe.x, probe.y, 'ink');
  await armInputStamp(host.page, 'pointerup');
  const toClient = (p: Point) => ({ x: box!.x + (p.x + 0.5) * (box!.width / 1152), y: box!.y + (p.y + 0.5) * (box!.height / 648) });
  // Raw CDP input, pipelined (not awaited one by one) so the app receives the points as fast as it can take them.
  const cdp = await host.context.newCDPSession(host.page);
  const mouse = (type: 'mouseMoved' | 'mousePressed' | 'mouseReleased', p: Point, buttons: number) => {
    const c = toClient(p);
    return cdp.send('Input.dispatchMouseEvent', { type, x: c.x, y: c.y, button: 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 });
  };
  const t0 = Date.now();
  await mouse('mouseMoved', points[0]!, 0);
  await mouse('mousePressed', points[0]!, 1);
  await Promise.all(points.slice(1).map((p) => mouse('mouseMoved', p, 1)));
  metrics.bigStrokeInputMs = Date.now() - t0;
  await mouse('mouseReleased', points[1999]!, 0);
  const up = await inputStamp(host.page);
  metrics.bigStrokeRemoteMs = (await watchResult(guest.page)) - up;
  await expectConverged([host.page, guest.page]);

  // 2. The guest adds 298 single-click pencil ops (300 history entries including the host's undo below).
  await useTool(guest.page, 'pencil');
  const gbox = (await guest.page.locator('.canvas-layer--base').boundingBox())!;
  const t1 = Date.now();
  for (let i = 0; i < 298; i++) {
    const x = 20 + (i % 50) * 22;
    const y = 20 + Math.floor(i / 50) * 20;
    await guest.page.mouse.click(gbox.x + x + 0.5, gbox.y + y + 0.5);
  }
  await expect.poll(async () => (await pixel(host!.page, 20 + 47 * 22, 20 + 5 * 20))[0], { timeout: 30_000 }).toBeLessThan(255);
  await expectConverged([host.page, guest.page], 60_000);
  metrics.ops298CommitMs = Date.now() - t1;

  // 3. Host undoes its stroke, 298 ops deep: every peer rebuilds from the floor and replays 298 ops.
  await armPixelWatch(host.page, probe.x, probe.y, 'white');
  await armPixelWatch(guest.page, probe.x, probe.y, 'white');
  await armInputStamp(host.page, 'keydown');
  await shortcut(host.page, 'Control+z');
  const key = await inputStamp(host.page);
  metrics.deepUndoMs = (await watchResult(host.page)) - key;
  metrics.deepUndoRemoteMs = (await watchResult(guest.page)) - key;
  await expectConverged([host.page, guest.page]);

  // 4. Redo it (deep again), then a shallow guest undo for comparison.
  await armPixelWatch(host.page, probe.x, probe.y, 'ink');
  await armInputStamp(host.page, 'keydown');
  await shortcut(host.page, 'Control+y');
  const key2 = await inputStamp(host.page);
  metrics.deepRedoMs = (await watchResult(host.page)) - key2;
  await expectConverged([host.page, guest.page]);

  const last = { x: 20 + (297 % 50) * 22, y: 20 + Math.floor(297 / 50) * 20 };
  await armPixelWatch(guest.page, last.x, last.y, 'white');
  await armInputStamp(guest.page, 'keydown');
  await shortcut(guest.page, 'Control+z');
  const key3 = await inputStamp(guest.page);
  metrics.shallowUndoMs = (await watchResult(guest.page)) - key3;
  await expectConverged([host.page, guest.page]);

  console.log('PERF ' + JSON.stringify(metrics));
  for (const [name, value] of Object.entries(metrics)) test.info().annotations.push({ type: 'perf', description: `${name}=${value}` });
  expect(metrics.bigStrokeRemoteMs).toBeLessThan(BOUNDS.bigStrokeRemoteMs);
  expect(metrics.deepUndoMs).toBeLessThan(BOUNDS.deepUndoMs);
  expect(metrics.deepUndoRemoteMs).toBeLessThan(BOUNDS.deepUndoRemoteMs);
  expect(metrics.deepRedoMs).toBeLessThan(BOUNDS.deepUndoMs);
  expect(metrics.shallowUndoMs).toBeLessThan(BOUNDS.shallowUndoMs);
});
