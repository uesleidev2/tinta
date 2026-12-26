import { test, expect } from '@playwright/test';
import {
  closePeers,
  connectionStatus,
  createRoom,
  docToClient,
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

test('remote cursors, participants list, and kicking a guest who keeps a working solo canvas', async ({ browser }) => {
  test.setTimeout(150_000);
  host = await newPeer(browser, 'Ana');
  const code = await createRoom(host.page);
  bia = await joinAsGuest(browser, 'Bia', code);
  caio = await joinAsGuest(browser, 'Caio', code);
  const pages = [host.page, bia.page, caio.page];

  // Bia's pointer shows up on the host and on Caio with her name.
  const target = await docToClient(bia.page, 300, 200);
  await bia.page.mouse.move(target.x - 20, target.y - 20);
  await bia.page.mouse.move(target.x, target.y, { steps: 5 });
  for (const page of [host.page, caio.page]) {
    const cursor = page.locator('.peer-cursor').filter({ has: page.locator('.peer-cursor__label', { hasText: /^Bia$/ }) });
    await expect(cursor).toBeVisible();
    // Positioned at the document point Bia hovers (transform = translate(x*zoom, y*zoom)).
    await expect.poll(() => cursor.evaluate((el) => (el as HTMLElement).style.transform)).toMatch(/translate\((299|300|301)(\.\d+)?px, (199|200|201)(\.\d+)?px\)/);
  }
  // A participant never sees their own cursor.
  await expect(bia.page.locator('.peer-cursor__label', { hasText: /^Bia$/ })).toHaveCount(0);

  // Everyone's collab panel lists all three people, with "you" and "host" tags.
  for (const [page, me] of [[host.page, 'Ana'], [bia.page, 'Bia'], [caio.page, 'Caio']] as const) {
    const panel = await openCollab(page);
    await expect(panel.locator('.collab-panel__count')).toHaveText('3');
    const names = panel.locator('.people__name');
    await expect(names).toHaveCount(3);
    await expect(names.filter({ hasText: /^Ana/ })).toContainText('host');
    await expect(names.filter({ hasText: new RegExp('^' + me) })).toContainText('you');
    for (const name of ['Ana', 'Bia', 'Caio']) await expect(names.filter({ hasText: new RegExp('^' + name) })).toHaveCount(1);
    await expect(panel.locator('.room-code__value')).toHaveText(code.slice(0, 3) + '-' + code.slice(3));
    // Only the host gets Remove buttons, one per guest.
    await expect(panel.getByRole('button', { name: 'Remove' })).toHaveCount(page === host.page ? 2 : 0);
    await page.keyboard.press('Escape');
  }

  // Shared drawing before the kick.
  await stroke(bia.page, wave(100, 100, 30));
  await stroke(host.page, wave(100, 300, 30));
  const before = await expectConverged(pages);

  // Host removes Bia.
  const panel = await openCollab(host.page);
  await panel.locator('.people__item').filter({ hasText: 'Bia' }).getByRole('button', { name: 'Remove' }).click();
  await expect(notice(bia.page, 'The host removed you from the room')).toBeVisible();
  await expect(connectionStatus(bia.page)).toBeHidden();
  await expect(bia.page).not.toHaveURL(/room=/);
  await expect(panel.locator('.collab-panel__count')).toHaveText('2');
  await expect(notice(host.page, 'Bia left')).toBeVisible();
  await expect(connectionStatus(caio.page)).toContainText('2 people');
  await expect(caio.page.locator('.peer-cursor__label', { hasText: /^Bia$/ })).toHaveCount(0);

  // Bia keeps the canvas and keeps drawing solo; her undo works and nothing reaches the room.
  const biaPage = bia.page;
  expect((await settle(biaPage)).hash).toBe(before.hash);
  await stroke(bia.page, wave(600, 400, 30, 6, 15));
  const solo = await settle(bia.page);
  expect(solo.ink).toBeGreaterThan(before.ink);
  await undo(bia.page);
  await expect.poll(async () => (await settle(biaPage)).hash).toBe(before.hash);
  // Her in-room stroke is still hers to undo after the kick.
  await undo(bia.page);
  await expect.poll(async () => (await settle(biaPage)).hash).not.toBe(before.hash);

  // The room carries on without her.
  await stroke(caio.page, wave(300, 500, 30));
  const room = await expectConverged([host.page, caio.page]);
  expect(room.hash).not.toBe(before.hash);
});
