import { test, expect, type Browser } from '@playwright/test';
import {
  BREAK_WEBRTC_HANG,
  BREAK_WEBRTC_THROW,
  closePeers,
  connectionStatus,
  createRoom,
  expectConverged,
  joinAsGuest,
  newPeer,
  openCollab,
  stroke,
  undo,
  wave,
  type Peer,
} from './support/app.js';
import { rng, scribble } from './support/scribble.js';

let host: Peer | undefined;
let guest: Peer | undefined;

test.afterEach(async () => {
  await closePeers(host, guest);
});

async function relayRoundTrip(browser: Browser, initScript: string) {
  host = await newPeer(browser, 'Ana');
  await stroke(host.page, wave(60, 60, 40));
  const code = await createRoom(host.page);
  guest = await joinAsGuest(browser, 'Bia', code, { initScript });
  await expect(connectionStatus(guest.page)).toContainText('Connected through the server');
  await expect(connectionStatus(guest.page)).toHaveClass(/conn-status--warn/);
  // The host's people list labels the guest's link as relayed.
  const panel = await openCollab(host.page);
  await expect(panel.locator('.people__item').filter({ hasText: 'Bia' }).locator('.people__meta')).toContainText('Connected through the server');
  await host.page.keyboard.press('Escape');

  await expectConverged([host.page, guest.page]);
  const area = { x: 20, y: 20, width: 900, height: 560 };
  await Promise.all([scribble(host.page, rng(31), 8, area), scribble(guest.page, rng(32), 8, area)]);
  await expectConverged([host.page, guest.page]);
  await undo(guest.page);
  await undo(host.page);
  await expectConverged([host.page, guest.page]);
}

test('no RTCPeerConnection at all: guest joins through the server relay and drawing converges', async ({ browser }) => {
  await relayRoundTrip(browser, 'delete window.RTCPeerConnection; delete window.webkitRTCPeerConnection;');
});

test('RTCPeerConnection that never connects: guest falls back to the relay after the link timeout', async ({ browser }) => {
  test.setTimeout(120_000);
  await relayRoundTrip(browser, BREAK_WEBRTC_HANG);
});

test('RTCPeerConnection constructor throws: guest falls back to the relay', async ({ browser }) => {
  // Regression: a throwing RTCPeerConnection constructor used to reject the direct attempt instead of resolving
  // it as failed, so the guest retried it until the join timeout and never tried the relay.
  test.setTimeout(90_000);
  await relayRoundTrip(browser, BREAK_WEBRTC_THROW);
});
