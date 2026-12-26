import { test, expect } from '@playwright/test';
import { canvasState, closePeers, createRoom, expectConverged, joinAsGuest, newPeer, settle, stroke, undo, wave, type Peer } from './support/app.js';
import { rng, scribble } from './support/scribble.js';

let host: Peer | undefined;
let guest: Peer | undefined;

test.afterEach(async () => {
  await closePeers(host, guest);
});

test('a guest joining after ~30 ops (with undo) matches the host and can only undo its own ops', async ({ browser }) => {
  test.setTimeout(180_000);
  host = await newPeer(browser, 'Ana');
  // Some history before the room exists, some after.
  await scribble(host.page, rng(1), 8, { x: 20, y: 20, width: 1000, height: 580 });
  const code = await createRoom(host.page);
  await scribble(host.page, rng(2), 22, { x: 20, y: 20, width: 1000, height: 580 });
  await undo(host.page);
  await undo(host.page);
  await undo(host.page);
  const hostState = await settle(host.page);

  guest = await joinAsGuest(browser, 'Bia', code);
  const joined = await expectConverged([host.page, guest.page]);
  expect(joined.hash).toBe(hostState.hash);
  expect(joined.ink).toBeGreaterThan(1000);

  // Nothing of the guest's to undo: the toolbar button is disabled and Ctrl+Z is a no-op on every peer.
  await expect(guest.page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await undo(guest.page);
  await undo(guest.page);
  await guest.page.waitForTimeout(1000);
  expect((await expectConverged([host.page, guest.page])).hash).toBe(hostState.hash);

  // The guest draws twice; its undo removes only its own strokes, newest first.
  await stroke(guest.page, wave(100, 500, 40, 8, 20));
  const one = await expectConverged([host.page, guest.page]);
  await stroke(guest.page, wave(500, 100, 40, 8, 20, 2));
  await expectConverged([host.page, guest.page]);
  await expect(guest.page.getByRole('button', { name: 'Undo' })).toBeEnabled();
  await undo(guest.page);
  expect((await expectConverged([host.page, guest.page])).hash).toBe(one.hash);
  await undo(guest.page);
  expect((await expectConverged([host.page, guest.page])).hash).toBe(hostState.hash);
  await expect(guest.page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await undo(guest.page);
  await guest.page.waitForTimeout(800);
  expect((await expectConverged([host.page, guest.page])).hash).toBe(hostState.hash);

  // The host can still undo its own pre-room and in-room work, and the guest follows.
  await undo(host.page);
  const hostUndo = await expectConverged([host.page, guest.page]);
  expect(hostUndo.hash).not.toBe(hostState.hash);
  expect((await canvasState(guest.page)).hash).toBe(hostUndo.hash);
});
