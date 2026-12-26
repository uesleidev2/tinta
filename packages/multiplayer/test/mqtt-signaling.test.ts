import { PROTOCOL_VERSION, setLogLevel } from '@tinta/shared';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { SessionError } from '../src/errors.js';
import { createAutoSignaling, createMqttSignaling, isMqttSignalingUrl, parseMqttSignalingUrl, DEFAULT_MQTT_BROKERS } from '../src/mqtt/index.js';
import { deriveRoomSecrets, open, seal } from '../src/mqtt/crypto.js';
import type { SignalingClient, SignalingEvents } from '../src/signaling-client.js';
import { FakeBroker, type FakeTransport } from './mqtt-fake-broker.js';

const TIMING = {
  connectTimeoutMs: 500,
  settleMs: 30,
  requestTimeoutMs: 400,
  requestRetryMs: 120,
  resumeTimeoutMs: 400,
  heartbeatMs: 40,
  hostOfflineMs: 150,
  hostGraceMs: 400,
  guestGraceMs: 400,
  flushDelayMs: 1,
  gapTimeoutMs: 150,
  closeFlushMs: 5,
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function until(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > timeoutMs) throw new Error('condition not met in time');
    await sleep(5);
  }
}

interface Client {
  signaling: SignalingClient;
  transports: FakeTransport[];
  events: Array<{ event: keyof SignalingEvents; args: unknown[] }>;
}

let brokers: FakeBroker[] = [];
const clients: Client[] = [];

function makeBrokers(count: number, delay?: [number, number]): FakeBroker[] {
  brokers = Array.from({ length: count }, (_, i) => new FakeBroker(`wss://fake-${i}/mqtt`, { delay }));
  return brokers;
}

function client(capacity?: number): Client {
  const transports: FakeTransport[] = [];
  const signaling = createMqttSignaling({
    brokers: brokers.map((b) => ({ url: b.url, messagesPerSecond: 1000, burst: 1000 })),
    createTransport: (config) => {
      const transport = brokers.find((b) => b.url === config.url)!.transport();
      transports.push(transport);
      return transport;
    },
    timing: TIMING,
    kdfIterations: 1000,
    capacity,
  });
  const events: Client['events'] = [];
  for (const event of ['peer:joined', 'peer:left', 'host:status', 'room:closed', 'room:kicked', 'signal', 'relay', 'disconnected', 'resumed', 'resume-failed'] as const) {
    signaling.on(event, ((...args: unknown[]) => events.push({ event, args })) as never);
  }
  const c = { signaling, transports, events };
  clients.push(c);
  return c;
}

const seen = (c: Client, event: keyof SignalingEvents) => c.events.filter((e) => e.event === event).map((e) => e.args[0]);

async function hostRoom(name = 'Ana') {
  const host = client();
  await host.signaling.connect();
  const membership = await host.signaling.createRoom({ name, peerId: 'host-1' });
  return { host, membership };
}

async function joined(roomCode: string, peerId: string) {
  const guest = client();
  await guest.signaling.connect();
  const membership = await guest.signaling.joinRoom({ roomCode, name: peerId, peerId });
  return { guest, membership };
}

beforeAll(() => setLogLevel('error'));

afterEach(() => {
  for (const c of clients.splice(0)) c.signaling.close();
});

describe('MQTT signaling', () => {
  it('creates, peeks and joins a room through the host', async () => {
    makeBrokers(2);
    const { host, membership } = await hostRoom();
    expect(membership.roomCode).toMatch(/^[A-Z2-9]{6}$/);
    expect(membership.hostPeerId).toBe('host-1');
    expect(membership.iceServers.length).toBeGreaterThan(0);
    const peeker = client();
    await peeker.signaling.connect();
    expect(await peeker.signaling.peekRoom(membership.roomCode.toLowerCase())).toEqual({ hostName: 'Ana', participantCount: 1, capacity: 8 });
    const { membership: guestMembership } = await joined(membership.roomCode, 'guest-1');
    expect(guestMembership).toMatchObject({ roomCode: membership.roomCode, peerId: 'guest-1', hostPeerId: 'host-1', hostName: 'Ana' });
    expect(guestMembership.resumeToken.length).toBeGreaterThan(16);
    await until(() => seen(host, 'peer:joined').length === 1);
    expect(seen(host, 'peer:joined')[0]).toEqual({ peerId: 'guest-1', name: 'guest-1' });
    expect(await peeker.signaling.peekRoom(membership.roomCode)).toMatchObject({ participantCount: 2 });
  });

  it('reports not-found when no host answers', async () => {
    makeBrokers(1);
    const guest = client();
    await guest.signaling.connect();
    await expect(guest.signaling.peekRoom('ZZZZZZ')).rejects.toMatchObject({ code: 'not-found' });
    await expect(guest.signaling.joinRoom({ roomCode: 'ZZZZZZ', name: 'g', peerId: 'g' })).rejects.toBeInstanceOf(SessionError);
    await expect(guest.signaling.joinRoom({ roomCode: 'nope', name: 'g', peerId: 'g' })).rejects.toMatchObject({ code: 'not-found' });
  });

  it('fails to connect when no broker is reachable', async () => {
    makeBrokers(2).forEach((b) => b.setUp(false));
    await expect(client().signaling.connect()).rejects.toMatchObject({ code: 'connection-failed' });
  });

  it('refuses guests beyond capacity', async () => {
    makeBrokers(1);
    const host = client(2);
    await host.signaling.connect();
    const { roomCode } = await host.signaling.createRoom({ name: 'Ana', peerId: 'host-1' });
    await joined(roomCode, 'guest-1');
    await expect(joined(roomCode, 'guest-2')).rejects.toMatchObject({ code: 'full' });
  });

  it('relays signals and frames both ways, in order, once each, across racing brokers', async () => {
    makeBrokers(3, [0, 25]);
    const { host, membership } = await hostRoom();
    const { guest } = await joined(membership.roomCode, 'guest-1');
    const frames = Array.from({ length: 60 }, (_, i) => `{"n":${i},"pad":"${'x'.repeat(i * 300)}"}`);
    for (const frame of frames) guest.signaling.relay('host-1', frame);
    guest.signaling.signal('host-1', { type: 'restart' });
    host.signaling.signal('guest-1', { type: 'candidate', candidate: null });
    host.signaling.relay('guest-1', 'hello guest');
    await until(() => seen(host, 'relay').length === 60 && seen(host, 'signal').length === 1 && seen(guest, 'relay').length === 1);
    await sleep(80);
    expect(seen(host, 'relay')).toEqual(frames.map((data) => ({ from: 'guest-1', data })));
    expect(seen(host, 'signal')).toEqual([{ from: 'guest-1', payload: { type: 'restart' } }]);
    expect(seen(guest, 'signal')).toEqual([{ from: 'host-1', payload: { type: 'candidate', candidate: null } }]);
    expect(seen(guest, 'relay')).toEqual([{ from: 'host-1', data: 'hello guest' }]);
  });

  it('keeps working while one broker is down', async () => {
    const [a] = makeBrokers(2);
    a!.setUp(false);
    const { host, membership } = await hostRoom();
    const { guest } = await joined(membership.roomCode, 'guest-1');
    guest.signaling.relay('host-1', 'via the other broker');
    await until(() => seen(host, 'relay').length === 1);
    a!.setUp(true);
    await sleep(20);
    guest.signaling.relay('host-1', 'via both');
    await until(() => seen(host, 'relay').length === 2);
    await sleep(50);
    expect(seen(host, 'relay')).toHaveLength(2);
  });

  it('only lets the host kick, and tells the guest', async () => {
    makeBrokers(1);
    const { host, membership } = await hostRoom();
    const { guest } = await joined(membership.roomCode, 'guest-1');
    const { guest: other } = await joined(membership.roomCode, 'guest-2');
    other.signaling.kick('guest-1');
    host.signaling.kick('guest-1');
    await until(() => seen(guest, 'room:kicked').length === 1);
    expect(seen(host, 'peer:left')).toEqual([{ peerId: 'guest-1', reason: 'kicked' }]);
    guest.signaling.relay('host-1', 'ignored');
    other.signaling.relay('host-1', 'still here');
    await until(() => seen(host, 'relay').length === 1);
    expect(seen(host, 'relay')).toEqual([{ from: 'guest-2', data: 'still here' }]);
    expect(seen(other, 'room:kicked')).toHaveLength(0);
  });

  it('closes the room for guests when the host leaves', async () => {
    makeBrokers(2);
    const { host, membership } = await hostRoom();
    const { guest } = await joined(membership.roomCode, 'guest-1');
    host.signaling.leaveRoom();
    await until(() => seen(guest, 'room:closed').length === 1);
    expect(seen(guest, 'room:closed')[0]).toEqual({ reason: 'host-left' });
    const late = client();
    await late.signaling.connect();
    await expect(late.signaling.peekRoom(membership.roomCode)).rejects.toMatchObject({ code: 'not-found' });
  });

  it('tells guests the host went offline, then times the room out', async () => {
    makeBrokers(1);
    const { host, membership } = await hostRoom();
    const { guest } = await joined(membership.roomCode, 'guest-1');
    host.transports.forEach((t) => t.setCut(true));
    await until(() => seen(guest, 'host:status').length === 1);
    expect(seen(guest, 'host:status')[0]).toEqual({ online: false });
    expect(seen(host, 'disconnected')).toHaveLength(1);
    await until(() => seen(guest, 'room:closed').length === 1, 3000);
    expect(seen(guest, 'room:closed')[0]).toEqual({ reason: 'host-timeout' });
  });

  it('reports host recovery and resumes the host', async () => {
    makeBrokers(1);
    const { host, membership } = await hostRoom();
    const { guest } = await joined(membership.roomCode, 'guest-1');
    host.transports.forEach((t) => t.setCut(true));
    await until(() => seen(guest, 'host:status').length === 1);
    host.transports.forEach((t) => t.setCut(false));
    await until(() => seen(host, 'resumed').length === 1 && seen(guest, 'host:status').length === 2);
    expect(seen(guest, 'host:status')[1]).toEqual({ online: true });
    expect(seen(guest, 'room:closed')).toHaveLength(0);
  });

  it('removes guests that leave or go silent', async () => {
    makeBrokers(1);
    const { host, membership } = await hostRoom();
    const { guest } = await joined(membership.roomCode, 'guest-1');
    const { guest: quiet } = await joined(membership.roomCode, 'guest-2');
    guest.signaling.leaveRoom();
    await until(() => seen(host, 'peer:left').length === 1);
    expect(seen(host, 'peer:left')[0]).toEqual({ peerId: 'guest-1', reason: 'left' });
    quiet.transports.forEach((t) => t.setCut(true));
    await until(() => seen(host, 'peer:left').length === 2, 3000);
    expect(seen(host, 'peer:left')[1]).toEqual({ peerId: 'guest-2', reason: 'timeout' });
  });

  it('resumes a guest after its brokers come back, and fails once the host forgot it', async () => {
    makeBrokers(1);
    const { host, membership } = await hostRoom();
    const { guest } = await joined(membership.roomCode, 'guest-1');
    guest.transports.forEach((t) => t.setCut(true));
    await until(() => seen(guest, 'disconnected').length === 1);
    expect(guest.signaling.ready).toBe(false);
    guest.transports.forEach((t) => t.setCut(false));
    await until(() => seen(guest, 'resumed').length === 1);
    expect(guest.signaling.ready).toBe(true);
    guest.signaling.relay('host-1', 'back');
    await until(() => seen(host, 'relay').length === 1);

    guest.transports.forEach((t) => t.setCut(true));
    await until(() => seen(host, 'peer:left').length === 1, 3000);
    guest.transports.forEach((t) => t.setCut(false));
    await until(() => seen(guest, 'resume-failed').length === 1, 3000);
    expect(seen(guest, 'resume-failed')[0]).toMatchObject({ code: 'resume-failed' });
  });

  it('puts only ciphertext and hashed topics on the brokers', async () => {
    const [broker] = makeBrokers(1);
    const { membership } = await hostRoom('Secret Host');
    const { guest } = await joined(membership.roomCode, 'guest-1');
    guest.signaling.relay('host-1', 'PRIVATE-DRAWING-DATA');
    await sleep(50);
    const decoder = new TextDecoder('latin1');
    expect(broker!.published.length).toBeGreaterThan(2);
    for (const { topic, payload } of broker!.published) {
      expect(topic).not.toContain(membership.roomCode);
      expect(topic).toMatch(/^tinta\/1\/[0-9a-f]{32}\/(h|[0-9a-f]{16})$/);
      const text = decoder.decode(payload);
      for (const secret of ['PRIVATE-DRAWING-DATA', 'Secret Host', 'guest-1', 'host-1', 'join']) expect(text).not.toContain(secret);
    }
  });
});

describe('MQTT crypto', () => {
  it('derives stable, code-specific secrets and authenticates payloads', async () => {
    const a = await deriveRoomSecrets('K7P4QX', 1000);
    const again = await deriveRoomSecrets('K7P4QX', 1000);
    const b = await deriveRoomSecrets('K7P4QY', 1000);
    expect(a.topicId).toBe(again.topicId);
    expect(a.topicId).not.toBe(b.topicId);
    expect(a.topicId).toMatch(/^[0-9a-f]{32}$/);
    const sealed = await seal(a.key, 'topic/x', 'héllo ✓');
    expect(await open(again.key, 'topic/x', sealed)).toBe('héllo ✓');
    expect(await open(b.key, 'topic/x', sealed)).toBeNull();
    expect(await open(a.key, 'topic/y', sealed)).toBeNull();
    const tampered = sealed.slice();
    tampered[tampered.length - 1]! ^= 1;
    expect(await open(a.key, 'topic/x', tampered)).toBeNull();
    const twice = await seal(a.key, 'topic/x', 'héllo ✓');
    expect(twice).not.toEqual(sealed);
  });
});

describe('MQTT signaling URLs', () => {
  it('parses the mqtt: scheme', () => {
    expect(isMqttSignalingUrl('mqtt:')).toBe(true);
    expect(isMqttSignalingUrl('http://localhost:5174')).toBe(false);
    expect(parseMqttSignalingUrl('mqtt:')).toBe(DEFAULT_MQTT_BROKERS);
    expect(parseMqttSignalingUrl('mqtt:wss://a.example/mqtt, wss://b.example:8884/mqtt')).toEqual([{ url: 'wss://a.example/mqtt' }, { url: 'wss://b.example:8884/mqtt' }]);
    expect(parseMqttSignalingUrl('mqtt:wss://broker.hivemq.com:8884/mqtt')[0]).toMatchObject({ messagesPerSecond: 50 });
  });

  it('speaks the current protocol', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(2);
  });
});

describe('auto signaling', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  async function pick(origin: string, respond: () => Promise<Response>): Promise<string> {
    globalThis.fetch = (() => respond()) as typeof fetch;
    let chosen = '';
    const stub = (name: string): SignalingClient => {
      chosen = name;
      return { connect: async () => {}, on: () => () => {}, close: () => {} } as unknown as SignalingClient;
    };
    const auto = createAutoSignaling(origin, { server: () => stub('server'), mqtt: () => stub('mqtt') });
    await auto.connect();
    auto.close();
    return chosen;
  }

  it('uses the Tinta server when its health check answers, MQTT otherwise', async () => {
    expect(await pick('http://a.test', async () => new Response('{"ok":true,"rooms":0}', { status: 200 }))).toBe('server');
    expect(await pick('http://b.test', async () => new Response('<!doctype html>', { status: 200 }))).toBe('mqtt');
    expect(await pick('http://c.test', async () => new Response('missing', { status: 404 }))).toBe('mqtt');
    expect(await pick('http://d.test', () => Promise.reject(new TypeError('offline')))).toBe('mqtt');
  });
});
