import { createLogger, type PeerMessage, type SignalPayload } from '@tinta/shared';
import { describe, expect, it } from 'vitest';
import type { LinkState } from '../src/link.js';
import { createWebRtcLink, type WebRtcLink } from '../src/webrtc-link.js';
import { fakeRtcFactory } from './helpers/fake-rtc.js';

const log = createLogger('test:webrtc');
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('condition not met in time');
    await sleep(2);
  }
}

function pair(options: { connects?: boolean; connectTimeoutMs?: number } = {}) {
  const offererRtc = fakeRtcFactory({ connects: options.connects });
  const answererRtc = fakeRtcFactory();
  const signals: Array<{ from: 'offerer' | 'answerer'; payload: SignalPayload }> = [];
  let answerer: WebRtcLink | null = null;
  const offerer = createWebRtcLink({
    role: 'offerer',
    iceServers: [{ urls: 'stun:example.org' }],
    createPeerConnection: offererRtc.factory,
    sendSignal: (payload) => {
      signals.push({ from: 'offerer', payload });
      queueMicrotask(() => answerer!.handleSignal(payload));
    },
    connectTimeoutMs: options.connectTimeoutMs ?? 500,
    log,
  });
  answerer = createWebRtcLink({
    role: 'answerer',
    iceServers: [],
    createPeerConnection: answererRtc.factory,
    sendSignal: (payload) => {
      signals.push({ from: 'answerer', payload });
      queueMicrotask(() => offerer.handleSignal(payload));
    },
    connectTimeoutMs: options.connectTimeoutMs ?? 500,
    log,
  });
  return { offerer, answerer, offererRtc, answererRtc, signals };
}

const collect = (link: WebRtcLink) => {
  const messages: unknown[] = [];
  const states: LinkState[] = [];
  link.onMessage((m) => messages.push(m));
  link.onState((s) => states.push(s));
  return { messages, states };
};

describe('webrtc link', () => {
  it('negotiates two channels and carries reliable, unreliable and chunked messages', async () => {
    const { offerer, answerer, offererRtc, signals } = pair();
    const a = collect(offerer);
    const b = collect(answerer);
    await waitFor(() => offerer.state === 'open' && answerer.state === 'open');
    const [reliable, unreliable] = offererRtc.created[0]!.channels;
    expect(reliable!.init).toEqual({ ordered: true });
    expect(unreliable!.init).toEqual({ ordered: false, maxRetransmits: 0 });
    expect(offererRtc.created[0]!.config.iceServers).toEqual([{ urls: 'stun:example.org' }]);
    expect(signals.map((s) => `${s.from}:${s.payload.type}`)).toContain('answerer:description');

    const big: PeerMessage = { t: 'commit', ops: [] };
    const huge = { ...big, padding: 'x'.repeat(100_000) } as PeerMessage;
    offerer.send({ t: 'ping', nonce: 1, sentAt: 1 }, false);
    offerer.send(huge, true);
    answerer.send({ t: 'pong', nonce: 1, sentAt: 1 }, false);
    await waitFor(() => b.messages.length === 2 && a.messages.length === 1);
    expect(b.messages[0]).toEqual({ t: 'ping', nonce: 1, sentAt: 1 });
    expect(b.messages[1]).toEqual(huge);
    expect(reliable!.sent.length).toBeGreaterThan(6);
    expect(a.states).toEqual(['open']);
  });

  it('closes when the channel does not open in time (so the guest can fall back)', async () => {
    const { offerer } = pair({ connects: false, connectTimeoutMs: 50 });
    const a = collect(offerer);
    await waitFor(() => offerer.state === 'closed');
    expect(a.states).toEqual(['closed']);
  });

  it('restarts after ICE failure and recovers', async () => {
    const { offerer, answerer, offererRtc, signals } = pair();
    const a = collect(offerer);
    const b = collect(answerer);
    await waitFor(() => offerer.state === 'open' && answerer.state === 'open');
    offererRtc.created[0]!.failIce();
    expect(offerer.state).toBe('connecting');
    await waitFor(() => offerer.state === 'open' && answerer.state === 'open' && offererRtc.created.length === 2);
    expect(signals.filter((s) => s.payload.type === 'restart').map((s) => s.from)).toEqual(['offerer']);
    expect(offererRtc.created[0]!.closed).toBe(true);
    expect(a.states).toEqual(['open', 'connecting', 'open']);
    expect(b.states).toEqual(['open', 'connecting', 'open']);
    offerer.send({ t: 'ping', nonce: 2, sentAt: 2 }, true);
    await waitFor(() => b.messages.length === 1);
  });

  it('gives up after the restart budget is spent', async () => {
    const { offerer, answerer, offererRtc } = pair();
    await waitFor(() => offerer.state === 'open');
    for (let i = 0; i < 3; i++) {
      const pc = offererRtc.created.at(-1)!;
      pc.failIce();
      if (i < 2) await waitFor(() => offerer.state === 'open' && offererRtc.created.length === i + 2);
    }
    expect(offerer.state).toBe('closed');
    await waitFor(() => answerer.state !== 'open', 1500);
  });

  it('queues reliable frames above the buffer high-water mark and drains in order', async () => {
    const { offerer, answerer, offererRtc } = pair();
    const b = collect(answerer);
    await waitFor(() => offerer.state === 'open' && answerer.state === 'open');
    const reliable = offererRtc.created[0]!.channels[0]!;
    reliable.stalled = true;
    const count = 120;
    for (let i = 0; i < count; i++) offerer.send({ t: 'ping', nonce: i, sentAt: 0, pad: 'y'.repeat(15_000) } as PeerMessage, true);
    const sentWhileStalled = reliable.sent.length;
    expect(sentWhileStalled).toBeLessThan(count);
    expect(reliable.bufferedAmount).toBeGreaterThan(1024 * 1024);
    reliable.release();
    await waitFor(() => reliable.sent.length === count);
    await waitFor(() => b.messages.length === count);
    expect(b.messages.map((m) => (m as { nonce: number }).nonce)).toEqual(Array.from({ length: count }, (_, i) => i));
  });

  it('drops sends while not open and stops everything on close', async () => {
    const { offerer, answerer, offererRtc } = pair();
    offerer.send({ t: 'ping', nonce: 1, sentAt: 1 }, true);
    await waitFor(() => offerer.state === 'open');
    const b = collect(answerer);
    offerer.close();
    expect(offererRtc.created[0]!.closed).toBe(true);
    offerer.send({ t: 'ping', nonce: 2, sentAt: 2 }, true);
    await sleep(20);
    expect(b.messages).toEqual([]);
  });
});
