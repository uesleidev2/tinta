import { PROTOCOL_VERSION, formatRoomCode, type CreateRoomResponse, type JoinRoomResponse, type SignalPayload } from '@tinta/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { next, record, sleep, startServer, type ClientSocket, type ConfigOverrides, type Harness } from './helpers/harness.js';

const offer: SignalPayload = { type: 'description', description: { type: 'offer', sdp: 'v=0 offer' } };
const answer: SignalPayload = { type: 'description', description: { type: 'answer', sdp: 'v=0 answer' } };

type Credentials = Extract<CreateRoomResponse, { ok: true }>;
type JoinCredentials = Extract<JoinRoomResponse, { ok: true }>;

let harness: Harness | null = null;

afterEach(async () => {
  await harness?.close();
  harness = null;
});

async function start(overrides?: ConfigOverrides): Promise<Harness> {
  harness = await startServer(overrides);
  return harness;
}

async function createRoom(socket: ClientSocket, peerId: string, name = 'Host'): Promise<Credentials> {
  const res = await socket.emitWithAck('room:create', { protocol: PROTOCOL_VERSION, name, peerId });
  if (!res.ok) throw new Error(`room:create failed: ${res.error}`);
  return res;
}

async function joinRoom(socket: ClientSocket, roomCode: string, peerId: string, name = 'Guest'): Promise<JoinCredentials> {
  const res = await socket.emitWithAck('room:join', { protocol: PROTOCOL_VERSION, roomCode, name, peerId });
  if (!res.ok) throw new Error(`room:join failed: ${res.error}`);
  return res;
}

async function healthRooms(h: Harness): Promise<number> {
  const body = (await (await fetch(`${h.url}/healthz`)).json()) as { ok: boolean; rooms: number; uptime: number };
  expect(body.ok).toBe(true);
  return body.rooms;
}

describe('signaling server', () => {
  it('runs create -> join -> signal -> relay -> leave -> room:closed', async () => {
    const h = await start({ limits: { maxRelayFrameBytes: 1024 } });
    const host = await h.connect();
    const guest = await h.connect();

    const room = await createRoom(host, 'host00000001', 'Ana');
    expect(room.peerId).toBe('host00000001');
    expect(room.resumeToken).toMatch(/^[a-z0-9]{32}$/);
    expect(room.iceServers).toEqual([{ urls: ['stun:stun.l.google.com:19302'] }]);
    expect(await healthRooms(h)).toBe(1);

    const peek = await guest.emitWithAck('room:peek', { roomCode: room.roomCode.toLowerCase() });
    expect(peek).toEqual({ ok: true, hostName: 'Ana', participantCount: 1, capacity: 8 });

    const joinedEvent = next(host, 'peer:joined');
    const joined = await joinRoom(guest, ` ${formatRoomCode(room.roomCode).toLowerCase()} `, 'guest0000001', 'Bia');
    expect(joined).toMatchObject({ ok: true, roomCode: room.roomCode, peerId: 'guest0000001', hostPeerId: 'host00000001', hostName: 'Ana' });
    expect(await joinedEvent).toEqual([{ peerId: 'guest0000001', name: 'Bia' }]);

    const offerAtHost = next(host, 'signal');
    guest.emit('signal', { to: 'host00000001', payload: offer });
    expect(await offerAtHost).toEqual([{ from: 'guest0000001', payload: offer }]);

    const answerAtGuest = next(guest, 'signal');
    host.emit('signal', { to: 'guest0000001', payload: answer });
    expect(await answerAtGuest).toEqual([{ from: 'host00000001', payload: answer }]);

    const frameAtHost = next(host, 'relay');
    guest.emit('relay', { to: 'host00000001', data: 'x'.repeat(1025) });
    guest.emit('relay', { to: 'host00000001', data: 'frame-1' });
    expect(await frameAtHost).toEqual([{ from: 'guest0000001', data: 'frame-1' }]);

    const frameAtGuest = next(guest, 'relay');
    host.emit('relay', { to: 'guest0000001', data: 'frame-2' });
    expect(await frameAtGuest).toEqual([{ from: 'host00000001', data: 'frame-2' }]);

    const leftEvent = next(host, 'peer:left');
    guest.emit('room:leave');
    expect(await leftEvent).toEqual([{ peerId: 'guest0000001', reason: 'left' }]);

    const second = await h.connect();
    await joinRoom(second, room.roomCode, 'guest0000002');
    const closed = next(second, 'room:closed');
    host.emit('room:leave');
    expect(await closed).toEqual([{ reason: 'host-left' }]);
    expect(await healthRooms(h)).toBe(0);
  });

  it('keeps the room while the host reconnects within the grace period', async () => {
    const h = await start({ rooms: { graceMs: 2000 } });
    const host = await h.connect();
    const guest = await h.connect();
    const room = await createRoom(host, 'host00000001');
    await joinRoom(guest, room.roomCode, 'guest0000001');

    const away = next(guest, 'host:status');
    host.disconnect();
    expect(await away).toEqual([{ online: false }]);

    const host2 = await h.connect();
    expect(await host2.emitWithAck('room:resume', { protocol: PROTOCOL_VERSION, roomCode: room.roomCode, peerId: 'host00000001', resumeToken: 'nope' })).toMatchObject({
      ok: false,
      error: 'resume-failed',
    });

    const back = next(guest, 'host:status');
    const resumed = await host2.emitWithAck('room:resume', {
      protocol: PROTOCOL_VERSION,
      roomCode: room.roomCode,
      peerId: 'host00000001',
      resumeToken: room.resumeToken,
    });
    expect(resumed).toMatchObject({ ok: true, roomCode: room.roomCode, peerId: 'host00000001', hostPeerId: 'host00000001', resumeToken: room.resumeToken });
    expect(await back).toEqual([{ online: true }]);

    const signalAtNewHost = next(host2, 'signal');
    guest.emit('signal', { to: 'host00000001', payload: { type: 'restart' } });
    expect(await signalAtNewHost).toEqual([{ from: 'guest0000001', payload: { type: 'restart' } }]);
  });

  it('closes the room with host-timeout when the host does not resume', async () => {
    const h = await start({ rooms: { graceMs: 200 } });
    const host = await h.connect();
    const guest = await h.connect();
    const room = await createRoom(host, 'host00000001');
    await joinRoom(guest, room.roomCode, 'guest0000001');

    const closed = next(guest, 'room:closed');
    host.disconnect();
    expect(await closed).toEqual([{ reason: 'host-timeout' }]);
    expect(await healthRooms(h)).toBe(0);
  });

  it('times out a disconnected guest and lets a quick one resume', async () => {
    const h = await start({ rooms: { graceMs: 300 } });
    const host = await h.connect();
    const room = await createRoom(host, 'host00000001');
    const guestA = await h.connect();
    const a = await joinRoom(guestA, room.roomCode, 'guest0000001');
    const guestB = await h.connect();
    await joinRoom(guestB, room.roomCode, 'guest0000002');
    const left = record(host, 'peer:left');

    guestA.disconnect();
    const guestA2 = await h.connect();
    const resumed = await guestA2.emitWithAck('room:resume', { protocol: PROTOCOL_VERSION, roomCode: room.roomCode, peerId: 'guest0000001', resumeToken: a.resumeToken });
    expect(resumed).toMatchObject({ ok: true, peerId: 'guest0000001' });

    const timedOut = next(host, 'peer:left');
    guestB.disconnect();
    expect(await timedOut).toEqual([{ peerId: 'guest0000002', reason: 'timeout' }]);
    await sleep(400);
    expect(left).toEqual([[{ peerId: 'guest0000002', reason: 'timeout' }]]);
  });

  it('drops signals addressed to peers in another room', async () => {
    const h = await start();
    const hostA = await h.connect();
    const guestA = await h.connect();
    const hostB = await h.connect();
    const guestB = await h.connect();
    const roomA = await createRoom(hostA, 'hosta0000001');
    await joinRoom(guestA, roomA.roomCode, 'guesta000001');
    const roomB = await createRoom(hostB, 'hostb0000001');
    await joinRoom(guestB, roomB.roomCode, 'guestb000001');
    const strayAtGuestA = record(guestA, 'signal');
    const strayRelayAtGuestA = record(guestA, 'relay');

    hostB.emit('signal', { to: 'guesta000001', payload: offer });
    hostB.emit('relay', { to: 'guesta000001', data: 'stray' });
    const outsider = await h.connect();
    outsider.emit('signal', { to: 'guesta000001', payload: offer });

    const marker = next(guestB, 'signal');
    hostB.emit('signal', { to: 'guestb000001', payload: answer });
    expect(await marker).toEqual([{ from: 'hostb0000001', payload: answer }]);
    await sleep(100);
    expect(strayAtGuestA).toEqual([]);
    expect(strayRelayAtGuestA).toEqual([]);
  });

  it('lets only the host kick, and the kicked guest is told', async () => {
    const h = await start();
    const host = await h.connect();
    const room = await createRoom(host, 'host00000001');
    const guestA = await h.connect();
    await joinRoom(guestA, room.roomCode, 'guest0000001');
    const guestB = await h.connect();
    await joinRoom(guestB, room.roomCode, 'guest0000002');
    const kickedB = record(guestB, 'room:kicked');

    guestA.emit('room:kick', { peerId: 'guest0000002' });
    const kicked = next(guestA, 'room:kicked');
    const leftAtB = next(guestB, 'peer:left');
    const leftAtHost = next(host, 'peer:left');
    host.emit('room:kick', { peerId: 'guest0000001' });
    expect(await kicked).toEqual([]);
    expect(await leftAtB).toEqual([{ peerId: 'guest0000001', reason: 'kicked' }]);
    expect(await leftAtHost).toEqual([{ peerId: 'guest0000001', reason: 'kicked' }]);
    expect(kickedB).toEqual([]);
    expect(await healthRooms(h)).toBe(1);
  });

  it('validates every request', async () => {
    const h = await start();
    const socket = await h.connect();
    const host = await h.connect();
    const room = await createRoom(host, 'host00000001');

    const malformed = await socket.emitWithAck('room:create', { protocol: PROTOCOL_VERSION, name: 42 } as never);
    expect(malformed).toMatchObject({ ok: false, error: 'invalid-request' });
    expect(await socket.emitWithAck('room:create', 'garbage' as never)).toMatchObject({ ok: false, error: 'invalid-request' });
    expect(await socket.emitWithAck('room:create', { protocol: PROTOCOL_VERSION + 1, name: 'A', peerId: 'abcdef123456' })).toMatchObject({
      ok: false,
      error: 'protocol-mismatch',
    });
    expect(await socket.emitWithAck('room:join', { protocol: PROTOCOL_VERSION, roomCode: 'ZZZZZZ', name: 'A', peerId: 'abcdef123456' })).toMatchObject({
      ok: false,
      error: 'not-found',
    });
    expect(await socket.emitWithAck('room:join', { protocol: PROTOCOL_VERSION, roomCode: room.roomCode, name: 'A', peerId: 'host00000001' })).toMatchObject({
      ok: false,
      error: 'invalid-request',
    });
    expect(await socket.emitWithAck('room:peek', { roomCode: '!!' })).toMatchObject({ ok: false, error: 'not-found' });
    expect(await socket.emitWithAck('room:peek', {} as never)).toMatchObject({ ok: false, error: 'invalid-request' });
    expect(await socket.emitWithAck('room:resume', { protocol: PROTOCOL_VERSION, roomCode: room.roomCode, peerId: 'abcdef123456', resumeToken: 'x' })).toMatchObject({
      ok: false,
      error: 'resume-failed',
    });
    socket.emit('signal', { to: 'host00000001', payload: offer });
    socket.emit('relay', 'garbage' as never);
    expect(await socket.emitWithAck('room:peek', { roomCode: room.roomCode })).toMatchObject({ ok: true, participantCount: 1 });
  });

  it('rate-limits requests per socket', async () => {
    const h = await start({ limits: { requestRate: { capacity: 2, refillPerSecond: 0.001 } } });
    const socket = await h.connect();
    const results = [];
    for (let i = 0; i < 3; i++) results.push(await socket.emitWithAck('room:peek', { roomCode: 'ZZZZZZ' }));
    expect(results.map((r) => (r.ok ? 'ok' : r.error))).toEqual(['not-found', 'not-found', 'rate-limited']);
  });

  it('rate-limits relay frames per socket', async () => {
    const h = await start({ limits: { forwardRate: { capacity: 5, refillPerSecond: 0.001 } } });
    const host = await h.connect();
    const guest = await h.connect();
    const room = await createRoom(host, 'host00000001');
    await joinRoom(guest, room.roomCode, 'guest0000001');
    const frames = record(host, 'relay');
    for (let i = 0; i < 10; i++) guest.emit('relay', { to: 'host00000001', data: `f${i}` });
    await sleep(200);
    expect(frames.map(([m]) => m.data)).toEqual(['f0', 'f1', 'f2', 'f3', 'f4']);
  });
});
