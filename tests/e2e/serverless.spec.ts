import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { test, expect } from '@playwright/test';
import {
  closePeers,
  connectionStatus,
  createRoom,
  expectConverged,
  joinFromDialog,
  newPeer,
  openCollab,
  stroke,
  undo,
  wave,
  type Peer,
} from './support/app.js';
import { rng, scribble } from './support/scribble.js';

/*
 * The static GitHub Pages build, served from a sub-path with no Tinta server anywhere: rooms are signaled over
 * the real public MQTT brokers. Needs internet access; set TINTA_E2E_OFFLINE=1 to skip.
 */

const PORT = 4179;
const BASE = `http://127.0.0.1:${PORT}/tinta/`;

let server: ChildProcess | null = null;
const peers: Peer[] = [];

test.skip(!!process.env.TINTA_E2E_OFFLINE, 'needs the public MQTT brokers');
test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  const build = spawnSync(process.execPath, ['scripts/pages.mjs', 'build', '--base', '/tinta/'], { stdio: 'pipe', encoding: 'utf8' });
  if (build.status !== 0) throw new Error(`pages build failed:\n${build.stdout}\n${build.stderr}`);
  server = spawn(process.execPath, ['scripts/pages.mjs', 'serve', '--base', '/tinta/', '--port', String(PORT)], { stdio: 'pipe' });
  await expect.poll(async () => (await fetch(BASE).catch(() => null))?.status ?? 0, { timeout: 15_000 }).toBe(200);
  expect((await fetch(`http://127.0.0.1:${PORT}/healthz`)).status).toBe(404);
});

test.afterAll(() => {
  server?.kill();
});

test.afterEach(async () => {
  await closePeers(...peers.splice(0));
});

test('static build under /tinta/: join by invite link and by code over public MQTT brokers, drawing converges', async ({ browser }) => {
  test.setTimeout(240_000);
  const host = await newPeer(browser, 'Ana', {
    path: BASE,
    setupContext: (context) => context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://127.0.0.1:${PORT}` }),
  });
  peers.push(host);
  await stroke(host.page, wave(60, 60, 40));
  const code = await createRoom(host.page);

  const panel = await openCollab(host.page);
  await panel.getByRole('button', { name: 'Copy invite link' }).click();
  const link = await host.page.evaluate(() => navigator.clipboard.readText());
  expect(link).toBe(`${BASE}?room=${code}`);
  await host.page.keyboard.press('Escape');

  const byLink = await newPeer(browser, 'Bia', { path: link });
  peers.push(byLink);
  await joinFromDialog(byLink.page);
  await expect(connectionStatus(byLink.page)).not.toContainText('through the server');

  const byCode = await newPeer(browser, 'Caio', { path: BASE });
  peers.push(byCode);
  const joinPanel = await openCollab(byCode.page);
  await joinPanel.getByLabel('Room code').fill(`${code.slice(0, 3)}-${code.slice(3)}`);
  await joinPanel.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(connectionStatus(byCode.page)).toContainText('3 people', { timeout: 60_000 });
  await expect(connectionStatus(host.page)).toContainText('3 people', { timeout: 30_000 });

  const pages = [host.page, byLink.page, byCode.page];
  await expectConverged(pages, 60_000);
  const area = { x: 20, y: 20, width: 900, height: 560 };
  await Promise.all([scribble(host.page, rng(41), 6, area), scribble(byLink.page, rng(42), 6, area), scribble(byCode.page, rng(43), 6, area)]);
  await expectConverged(pages, 60_000);
  await undo(byLink.page);
  await expectConverged(pages, 60_000);
});

test('static build without RTCPeerConnection: the guest is relayed through the MQTT brokers', async ({ browser }) => {
  test.setTimeout(240_000);
  const host = await newPeer(browser, 'Ana', { path: BASE });
  peers.push(host);
  await stroke(host.page, wave(60, 60, 40));
  const code = await createRoom(host.page);
  const guest = await newPeer(browser, 'Bia', {
    path: `${BASE}?room=${code}`,
    initScript: 'delete window.RTCPeerConnection; delete window.webkitRTCPeerConnection;',
  });
  peers.push(guest);
  await joinFromDialog(guest.page);
  await expect(connectionStatus(guest.page)).toContainText('Connected through the server');
  const pages = [host.page, guest.page];
  await expectConverged(pages, 60_000);
  const area = { x: 20, y: 20, width: 900, height: 560 };
  await Promise.all([scribble(host.page, rng(51), 6, area), scribble(guest.page, rng(52), 6, area)]);
  await expectConverged(pages, 90_000);
  await undo(guest.page);
  await undo(host.page);
  await expectConverged(pages, 60_000);
});
