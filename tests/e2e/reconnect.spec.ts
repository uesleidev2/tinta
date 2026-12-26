import { test, expect, type BrowserContext, type WebSocketRoute } from '@playwright/test';
import {
  closePeers,
  connectionStatus,
  createRoom,
  expectConverged,
  joinAsGuest,
  newPeer,
  settle,
  stroke,
  undo,
  wave,
  type Peer,
} from './support/app.js';

/**
 * Network loss is simulated in two layers because neither is enough on its own:
 * - context.setOffline(true) blocks new HTTP requests (Socket.IO polling) but does NOT close an already-open
 *   WebSocket, and does not affect WebRTC between local peers;
 * - so every Socket.IO WebSocket is proxied through context.routeWebSocket, and the "cable" closes the open
 *   ones and refuses new ones while it is unplugged.
 * The guest is forced onto the server relay (no RTCPeerConnection) so the signaling socket is its link to the host.
 */
const NO_WEBRTC = 'delete window.RTCPeerConnection; delete window.webkitRTCPeerConnection;';

class Cable {
  private plugged = true;
  private readonly open = new Set<WebSocketRoute>();

  async install(context: BrowserContext): Promise<void> {
    await context.routeWebSocket(/\/socket\.io\//, (ws) => {
      if (!this.plugged) {
        void ws.close({ code: 1001, reason: 'offline' });
        return;
      }
      ws.connectToServer();
      this.open.add(ws);
      ws.onClose(() => this.open.delete(ws));
    });
  }

  async unplug(context: BrowserContext): Promise<void> {
    this.plugged = false;
    await context.setOffline(true);
    for (const ws of [...this.open]) await ws.close({ code: 1001, reason: 'offline' });
    this.open.clear();
  }

  async plug(context: BrowserContext): Promise<void> {
    this.plugged = true;
    await context.setOffline(false);
  }
}

let host: Peer | undefined;
let guest: Peer | undefined;

test.afterEach(async () => {
  await closePeers(host, guest);
});

test('relay guest loses the network, shows reconnecting, then catches up and commits its offline ops exactly once', async ({ browser }) => {
  test.setTimeout(150_000);
  host = await newPeer(browser, 'Ana');
  const code = await createRoom(host.page);
  const cable = new Cable();
  guest = await joinAsGuest(browser, 'Bia', code, { initScript: NO_WEBRTC, setupContext: (context) => cable.install(context) });
  await expect(connectionStatus(guest.page)).toContainText('Connected through the server');
  await stroke(guest.page, wave(60, 60, 30));
  await stroke(host.page, wave(60, 160, 30));
  const before = await expectConverged([host.page, guest.page]);

  await cable.unplug(guest.context);
  await expect(connectionStatus(guest.page)).toContainText('Reconnecting', { timeout: 20_000 });

  // Both sides keep drawing during the outage.
  await stroke(host.page, wave(60, 300, 40, 6, 30));
  await stroke(host.page, wave(400, 300, 40, 6, 30, 1));
  await stroke(guest.page, wave(60, 480, 40, 6, 30, 2));
  await stroke(guest.page, wave(400, 480, 40, 6, 30, 3));
  await guest.page.waitForTimeout(3000);
  // The host doesn't have the guest's offline strokes yet.
  const hostDuring = await settle(host.page);
  expect(hostDuring.hash).not.toBe(before.hash);

  await expect(connectionStatus(guest.page)).toContainText('Reconnecting');
  await cable.plug(guest.context);
  await expect(connectionStatus(guest.page)).toContainText('2 people', { timeout: 40_000 });
  await expect(connectionStatus(guest.page)).toContainText('Connected through the server');
  const after = await expectConverged([host.page, guest.page]);
  expect(after.hash).not.toBe(hostDuring.hash);

  // Exactly-once: each of the guest's two offline strokes is one op. Two undos remove both and nothing else;
  // undoing a third time reaches the pre-outage stroke.
  await undo(guest.page);
  await undo(guest.page);
  const withoutOffline = await expectConverged([host.page, guest.page]);
  expect(withoutOffline.hash).toBe(hostDuring.hash);
  await undo(guest.page);
  const third = await expectConverged([host.page, guest.page]);
  expect(third.ink).toBeLessThan(withoutOffline.ink);
});

test('direct-link guest survives a signaling outage without dropping the session', async ({ browser }) => {
  test.setTimeout(120_000);
  host = await newPeer(browser, 'Ana');
  const code = await createRoom(host.page);
  const cable = new Cable();
  guest = await joinAsGuest(browser, 'Bia', code, { setupContext: (context) => cable.install(context) });
  await expect(connectionStatus(guest.page)).toContainText('Direct connection');

  // Only signaling goes down; the DataChannel to the host is independent of it.
  await cable.unplug(guest.context);
  await stroke(host.page, wave(60, 100, 30));
  await stroke(guest.page, wave(60, 300, 30));
  await expectConverged([host.page, guest.page]);
  await guest.page.waitForTimeout(4000);
  await expect(connectionStatus(guest.page)).toContainText('2 people');
  await cable.plug(guest.context);

  await stroke(guest.page, wave(400, 300, 30));
  await expectConverged([host.page, guest.page]);
  await expect(connectionStatus(guest.page)).toContainText('Direct connection');
});
