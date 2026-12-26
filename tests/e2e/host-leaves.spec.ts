import { test, expect, type Browser } from '@playwright/test';
import {
  closePeers,
  connectionStatus,
  createRoom,
  expectConverged,
  joinAsGuest,
  newPeer,
  notice,
  openCollab,
  settle,
  stroke,
  undo,
  wave,
  type Peer,
} from './support/app.js';

let host: Peer | undefined;
let bia: Peer | undefined;
let caio: Peer | undefined;

test.afterEach(async () => {
  await closePeers(host, bia, caio);
});

async function room(browser: Browser) {
  host = await newPeer(browser, 'Ana');
  const code = await createRoom(host.page);
  bia = await joinAsGuest(browser, 'Bia', code);
  caio = await joinAsGuest(browser, 'Caio', code);
  await stroke(host.page, wave(80, 80, 30));
  await stroke(bia.page, wave(80, 250, 30));
  await stroke(caio.page, wave(80, 420, 30));
  return expectConverged([host.page, bia.page, caio.page]);
}

/** After the room is gone: same pixels, solo status, drawing and undo (including in-room work) still work. */
async function expectSoloWithCanvas(guest: Peer, shared: { hash: string; ink: number }) {
  const page = guest.page;
  await expect(notice(page, 'The host ended the room')).toBeVisible();
  await expect(connectionStatus(page)).toBeHidden();
  await expect(page).not.toHaveURL(/room=/);
  expect((await settle(page)).hash).toBe(shared.hash);

  await stroke(page, wave(500, 300, 30, 6, 25));
  const drawn = await settle(page);
  expect(drawn.ink).toBeGreaterThan(shared.ink);
  await undo(page);
  await expect.poll(async () => (await settle(page)).hash).toBe(shared.hash);
  // The guest's stroke from the room session is still undoable as their own op.
  await undo(page);
  await expect.poll(async () => (await settle(page)).ink).toBeLessThan(shared.ink);
  // And Collaborate offers a new room again.
  const panel = await openCollab(page);
  await expect(panel.getByRole('button', { name: 'Create room' })).toBeEnabled();
  await page.keyboard.press('Escape');
}

test('host ends the room from the collab panel', async ({ browser }) => {
  const shared = await room(browser);
  const panel = await openCollab(host!.page);
  await panel.getByRole('button', { name: 'End room' }).click();
  await expect(notice(host!.page, 'You ended the room')).toBeVisible();
  await expect(connectionStatus(host!.page)).toBeHidden();
  await expectSoloWithCanvas(bia!, shared);
  await expectSoloWithCanvas(caio!, shared);
  // The host is solo too and keeps its canvas.
  expect((await settle(host!.page)).hash).toBe(shared.hash);
});

test('host closes its tab', async ({ browser }) => {
  const shared = await room(browser);
  await host!.page.close({ runBeforeUnload: false });
  await expectSoloWithCanvas(bia!, shared);
  await expectSoloWithCanvas(caio!, shared);
});
