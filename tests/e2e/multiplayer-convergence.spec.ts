import { test, expect } from '@playwright/test';
import {
  canvasState,
  closePeers,
  connectionStatus,
  createRoom,
  expectConverged,
  joinAsGuest,
  newPeer,
  redo,
  shortcut,
  stroke,
  undo,
  wave,
  type Peer,
} from './support/app.js';
import { rng, scribble } from './support/scribble.js';

let host: Peer | undefined;
let bia: Peer | undefined;
let caio: Peer | undefined;

test.afterEach(async () => {
  await closePeers(host, bia, caio);
});

const WHOLE = { x: 20, y: 20, width: 900, height: 560 };

test('host and two guests drawing concurrently converge, including interleaved undo/redo and a mid-session resize', async ({ browser }) => {
  test.setTimeout(240_000);
  host = await newPeer(browser, 'Ana');
  await stroke(host.page, wave(40, 40, 30)); // solo work before the room exists must carry over
  const code = await createRoom(host.page);
  [bia, caio] = await Promise.all([joinAsGuest(browser, 'Bia', code), joinAsGuest(browser, 'Caio', code)]);
  const pages = [host.page, bia.page, caio.page];
  for (const page of pages) await expect(connectionStatus(page)).toContainText('3 people');
  await expectConverged(pages);

  // Phase 1: everyone draws mixed ops at the same time over the same area.
  await Promise.all(pages.map((page, i) => scribble(page, rng(100 + i), 10, WHOLE)));
  const phase1 = await expectConverged(pages);
  expect(phase1.ink).toBeGreaterThan(1000);

  // A guest's undo + redo is exact on every peer.
  await undo(bia.page);
  const undone = await expectConverged(pages);
  expect(undone.hash).not.toBe(phase1.hash);
  await redo(bia.page);
  expect((await expectConverged(pages)).hash).toBe(phase1.hash);

  // Interleaved: host and Bia undo while Caio keeps drawing; then Bia redoes, host draws, Caio undoes twice.
  await Promise.all([
    (async () => {
      await undo(host!.page);
      await undo(host!.page);
    })(),
    undo(bia.page),
    scribble(caio.page, rng(7), 3, WHOLE),
  ]);
  await Promise.all([redo(bia.page), scribble(host.page, rng(8), 2, WHOLE), (async () => {
    await undo(caio!.page);
    await undo(caio!.page);
  })()]);
  await expectConverged(pages);

  // Mid-session canvas resize by the host while both guests keep drawing.
  await Promise.all([
    (async () => {
      await shortcut(host!.page, 'Control+e');
      const dialog = host!.page.getByRole('dialog', { name: 'Image properties' });
      await dialog.getByLabel('Width').fill('1000');
      await dialog.getByLabel('Height').fill('600');
      await dialog.getByRole('button', { name: 'OK' }).click();
    })(),
    scribble(bia.page, rng(9), 4, WHOLE),
    scribble(caio.page, rng(10), 4, WHOLE),
  ]);
  const resized = await expectConverged(pages);
  expect(resized).toMatchObject({ width: 1000, height: 600 });

  // Phase 2 on the resized canvas.
  await Promise.all(pages.map((page, i) => scribble(page, rng(200 + i), 6, { x: 20, y: 20, width: 940, height: 560 })));
  const phase2 = await expectConverged(pages);
  expect(phase2).toMatchObject({ width: 1000, height: 600 });

  // Everyone undoes their newest op at the same moment.
  await Promise.all(pages.map((page) => undo(page)));
  await expectConverged(pages);
  for (const page of pages) expect(await canvasState(page)).toMatchObject({ width: 1000, height: 600 });
});
