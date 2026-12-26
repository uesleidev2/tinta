import { createLogger, type PeerId, type SignalPayload } from '@tinta/shared';
import { describe, expect, it } from 'vitest';
import { Emitter } from '../src/emitter.js';
import type { PeerLink } from '../src/link.js';
import type { RoomInfo, RoomMembership, SignalingClient, SignalingEvents } from '../src/signaling-client.js';
import { createGuestTransport, createHostTransport } from '../src/transport.js';
import type { RtcPeerConnectionFactory } from '../src/webrtc-link.js';
import { fakeRtcFactory } from './helpers/fake-rtc.js';

const log = createLogger('test:transport');
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('condition not met in time');
    await sleep(2);
  }
}

/** Two signaling endpoints that forward signal/relay messages to each other, like the server would. */
class LinkedSignaling implements SignalingClient {
  readonly events = new Emitter<SignalingEvents>(log);
  other!: LinkedSignaling;
  ready = true;
  relayed = 0;

  constructor(readonly peerId: PeerId) {}

  async connect(): Promise<void> {}
  createRoom(): Promise<RoomMembership> {
    throw new Error('not used');
  }
  joinRoom(): Promise<RoomMembership> {
    throw new Error('not used');
  }
  peekRoom(): Promise<RoomInfo> {
    throw new Error('not used');
  }
  leaveRoom(): void {}
  kick(): void {}
  signal(_to: PeerId, payload: SignalPayload): void {
    if (!this.ready) return;
    queueMicrotask(() => this.other.events.emit('signal', { from: this.peerId, payload }));
  }
  relay(_to: PeerId, data: string): void {
    if (!this.ready) return;
    this.relayed++;
    queueMicrotask(() => this.other.events.emit('relay', { from: this.peerId, data }));
  }
  on<K extends keyof SignalingEvents>(event: K, listener: SignalingEvents[K]): () => void {
    return this.events.on(event, listener);
  }
  close(): void {}
}

const HOST = 'host000000000001';
const GUEST = 'guest00000000001';

function setup(guestFactory: RtcPeerConnectionFactory | null, hostFactory: RtcPeerConnectionFactory | null) {
  const hostSignaling = new LinkedSignaling(HOST);
  const guestSignaling = new LinkedSignaling(GUEST);
  hostSignaling.other = guestSignaling;
  guestSignaling.other = hostSignaling;
  const host = createHostTransport({ signaling: hostSignaling, iceServers: [], createPeerConnection: hostFactory, connectTimeoutMs: 80, log });
  const guest = createGuestTransport({ signaling: guestSignaling, hostPeerId: HOST, iceServers: [], createPeerConnection: guestFactory, connectTimeoutMs: 80, log });
  const hostLinks: Array<{ peerId: PeerId; link: PeerLink }> = [];
  host.onLink((peerId, link) => hostLinks.push({ peerId, link }));
  return { host, guest, hostLinks, hostSignaling, guestSignaling };
}

async function roundTrip(guestLink: PeerLink, hostLinks: Array<{ peerId: PeerId; link: PeerLink }>): Promise<PeerLink> {
  guestLink.send({ t: 'ping', nonce: 7, sentAt: 1 }, true);
  await waitFor(() => hostLinks.length > 0 && hostLinks.at(-1)!.link.state === 'open');
  const hostLink = hostLinks.at(-1)!.link;
  const got: unknown[] = [];
  hostLink.onMessage((m) => got.push(m));
  if (got.length === 0) guestLink.send({ t: 'ping', nonce: 8, sentAt: 1 }, true);
  await waitFor(() => got.length > 0);
  const back: unknown[] = [];
  guestLink.onMessage((m) => back.push(m));
  hostLink.send({ t: 'pong', nonce: 8, sentAt: 1 }, true);
  await waitFor(() => back.length === 1);
  expect(back[0]).toEqual({ t: 'pong', nonce: 8, sentAt: 1 });
  return hostLink;
}

describe('transports', () => {
  it('uses the relay when WebRTC is unavailable', async () => {
    const { guest, hostLinks, guestSignaling } = setup(null, null);
    const link = await guest.connect();
    expect(link.kind).toBe('relay');
    const hostLink = await roundTrip(link, hostLinks);
    expect(hostLink.kind).toBe('relay');
    expect(hostLinks[0]!.peerId).toBe(GUEST);
    expect(guestSignaling.relayed).toBeGreaterThan(0);
  });

  it('opens a direct link when negotiation succeeds', async () => {
    const { guest, hostLinks, guestSignaling } = setup(fakeRtcFactory().factory, fakeRtcFactory().factory);
    const link = await guest.connect();
    expect(link.kind).toBe('direct');
    const hostLink = await roundTrip(link, hostLinks);
    expect(hostLink.kind).toBe('direct');
    expect(guestSignaling.relayed).toBe(0);
  });

  it('falls back to the relay when the direct link does not open in time, replacing the host side link', async () => {
    const { guest, hostLinks } = setup(fakeRtcFactory({ connects: false }).factory, fakeRtcFactory().factory);
    const link = await guest.connect();
    expect(link.kind).toBe('relay');
    await roundTrip(link, hostLinks);
    expect(hostLinks.map((l) => l.link.kind)).toEqual(['direct', 'relay']);
    expect(hostLinks[0]!.link.state).toBe('closed');
  });

  it('falls back to the relay when RTCPeerConnection exists but throws', async () => {
    const throwing: RtcPeerConnectionFactory = () => {
      throw new Error('blocked by policy');
    };
    const { guest, hostLinks } = setup(throwing, throwing);
    const link = await guest.connect();
    expect(link.kind).toBe('relay');
    await roundTrip(link, hostLinks);
  });

  it('closes relay links when signaling drops and refuses to connect until it is back', async () => {
    const { guest, hostLinks, guestSignaling, hostSignaling } = setup(null, null);
    const link = await guest.connect();
    const hostLink = await roundTrip(link, hostLinks);
    guestSignaling.ready = false;
    guestSignaling.events.emit('disconnected');
    hostSignaling.events.emit('disconnected');
    expect(link.state).toBe('closed');
    expect(hostLink.state).toBe('closed');
    await expect(guest.connect()).rejects.toMatchObject({ code: 'connection-failed' });
  });
});
