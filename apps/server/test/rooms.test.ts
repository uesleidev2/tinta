import { MAX_PARTICIPANTS, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@tinta/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { RoomRegistry, type Membership, type RoomListener, type RoomNotice, type RoomResult } from '../src/rooms.js';
import { FakeScheduler } from './helpers/fake-scheduler.js';

const GRACE = 30_000;
const IDLE = 12 * 60 * 60 * 1000;
const SWEEP = 60_000;

type Delivered = { roomCode: string; peerId: string; notice: RoomNotice };

class RecordingListener implements RoomListener {
  delivered: Delivered[] = [];
  removedPeers: { roomCode: string; peerId: string }[] = [];
  deliver(roomCode: string, peerId: string, notice: RoomNotice): void {
    this.delivered.push({ roomCode, peerId, notice });
  }
  removed(roomCode: string, peerId: string): void {
    this.removedPeers.push({ roomCode, peerId });
  }
  to(peerId: string): RoomNotice[] {
    return this.delivered.filter((d) => d.peerId === peerId).map((d) => d.notice);
  }
  clear(): void {
    this.delivered = [];
    this.removedPeers = [];
  }
}

function ok<T>(result: RoomResult<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error}`);
  return result.value;
}

const peer = (n: number): string => `peer${String(n).padStart(4, '0')}`;

describe('RoomRegistry', () => {
  let clock: FakeScheduler;
  let listener: RecordingListener;
  let rooms: RoomRegistry;

  beforeEach(() => {
    clock = new FakeScheduler();
    listener = new RecordingListener();
    rooms = new RoomRegistry({ listener, scheduler: clock, graceMs: GRACE, idleTimeoutMs: IDLE, sweepIntervalMs: SWEEP });
  });

  const createRoom = (): Membership => rooms.create('host0001', 'Ana');

  it('creates rooms with unique well-formed codes and secret resume tokens', () => {
    const codes = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const m = rooms.create(peer(i), 'Host');
      expect(m.roomCode).toHaveLength(ROOM_CODE_LENGTH);
      expect([...m.roomCode].every((ch) => ROOM_CODE_ALPHABET.includes(ch))).toBe(true);
      expect(m.resumeToken).toMatch(/^[a-z0-9]{32}$/);
      expect(m.hostPeerId).toBe(peer(i));
      codes.add(m.roomCode);
    }
    expect(codes.size).toBe(50);
    expect(rooms.size).toBe(50);
  });

  it('joins a guest and notifies only the host', () => {
    const host = createRoom();
    const guest = ok(rooms.join(host.roomCode, 'guest001', 'Bia'));
    expect(guest).toMatchObject({ roomCode: host.roomCode, peerId: 'guest001', hostPeerId: 'host0001', hostName: 'Ana', pending: [] });
    expect(guest.resumeToken).not.toBe(host.resumeToken);
    expect(listener.delivered).toEqual([
      { roomCode: host.roomCode, peerId: 'host0001', notice: { event: 'peer:joined', peerId: 'guest001', name: 'Bia' } },
    ]);
    expect(ok(rooms.peek(host.roomCode))).toEqual({ hostName: 'Ana', participantCount: 2, capacity: MAX_PARTICIPANTS });
  });

  it('rejects unknown rooms, duplicate peer ids and full rooms', () => {
    const host = createRoom();
    expect(rooms.join('ZZZZZZ', 'guest001', 'Bia')).toMatchObject({ ok: false, error: 'not-found' });
    expect(rooms.join(host.roomCode, 'host0001', 'Impostor')).toMatchObject({ ok: false, error: 'invalid-request' });
    for (let i = 1; i < MAX_PARTICIPANTS; i++) ok(rooms.join(host.roomCode, peer(i), `Guest ${i}`));
    expect(ok(rooms.peek(host.roomCode)).participantCount).toBe(MAX_PARTICIPANTS);
    expect(rooms.join(host.roomCode, 'late0001', 'Late')).toMatchObject({ ok: false, error: 'full' });
    expect(rooms.peek('ZZZZZZ')).toMatchObject({ ok: false, error: 'not-found' });
  });

  it('guest leave notifies remaining members; host leave closes the room', () => {
    const host = createRoom();
    ok(rooms.join(host.roomCode, 'guest001', 'Bia'));
    ok(rooms.join(host.roomCode, 'guest002', 'Caio'));
    listener.clear();

    rooms.leave(host.roomCode, 'guest001');
    expect(listener.removedPeers).toEqual([{ roomCode: host.roomCode, peerId: 'guest001' }]);
    expect(listener.to('host0001')).toEqual([{ event: 'peer:left', peerId: 'guest001', reason: 'left' }]);
    expect(listener.to('guest002')).toEqual([{ event: 'peer:left', peerId: 'guest001', reason: 'left' }]);
    listener.clear();

    rooms.leave(host.roomCode, 'host0001');
    expect(listener.to('guest002')).toEqual([{ event: 'room:closed', reason: 'host-left' }]);
    expect(listener.to('host0001')).toEqual([]);
    expect(listener.removedPeers.map((r) => r.peerId).sort()).toEqual(['guest002', 'host0001']);
    expect(rooms.size).toBe(0);
  });

  it('keeps a room with a connected host and no guests', () => {
    const host = createRoom();
    ok(rooms.join(host.roomCode, 'guest001', 'Bia'));
    rooms.leave(host.roomCode, 'guest001');
    clock.advance(GRACE * 10);
    expect(rooms.size).toBe(1);
  });

  it('only the host can kick, and the kicked guest is told', () => {
    const host = createRoom();
    ok(rooms.join(host.roomCode, 'guest001', 'Bia'));
    ok(rooms.join(host.roomCode, 'guest002', 'Caio'));
    listener.clear();

    expect(rooms.kick(host.roomCode, 'guest002', 'guest001')).toMatchObject({ ok: false, error: 'invalid-request' });
    expect(rooms.kick(host.roomCode, 'host0001', 'host0001')).toMatchObject({ ok: false, error: 'invalid-request' });
    expect(rooms.kick(host.roomCode, 'host0001', 'nobody01')).toMatchObject({ ok: false, error: 'not-in-room' });
    expect(listener.delivered).toEqual([]);

    ok(rooms.kick(host.roomCode, 'host0001', 'guest001'));
    expect(listener.to('guest001')).toEqual([{ event: 'room:kicked' }]);
    expect(listener.to('host0001')).toEqual([{ event: 'peer:left', peerId: 'guest001', reason: 'kicked' }]);
    expect(listener.to('guest002')).toEqual([{ event: 'peer:left', peerId: 'guest001', reason: 'kicked' }]);
    expect(listener.removedPeers).toEqual([{ roomCode: host.roomCode, peerId: 'guest001' }]);
    expect(ok(rooms.peek(host.roomCode)).participantCount).toBe(2);
  });

  it('lets a disconnected guest resume within the grace period', () => {
    const host = createRoom();
    const guest = ok(rooms.join(host.roomCode, 'guest001', 'Bia'));
    listener.clear();

    rooms.disconnect(host.roomCode, 'guest001');
    expect(rooms.isConnected(host.roomCode, 'guest001')).toBe(false);
    expect(listener.delivered).toEqual([]);
    clock.advance(GRACE - 1);

    expect(rooms.resume(host.roomCode, 'guest001', 'wrong-token')).toMatchObject({ ok: false, error: 'resume-failed' });
    const resumed = ok(rooms.resume(host.roomCode, 'guest001', guest.resumeToken));
    expect(resumed).toMatchObject({ peerId: 'guest001', hostPeerId: 'host0001', resumeToken: guest.resumeToken, pending: [] });
    expect(rooms.isConnected(host.roomCode, 'guest001')).toBe(true);

    clock.advance(GRACE * 2);
    expect(listener.delivered).toEqual([]);
    expect(ok(rooms.peek(host.roomCode)).participantCount).toBe(2);
  });

  it('times out a disconnected guest after the grace period', () => {
    const host = createRoom();
    const guest = ok(rooms.join(host.roomCode, 'guest001', 'Bia'));
    ok(rooms.join(host.roomCode, 'guest002', 'Caio'));
    listener.clear();

    rooms.disconnect(host.roomCode, 'guest001');
    clock.advance(GRACE);
    expect(listener.to('host0001')).toEqual([{ event: 'peer:left', peerId: 'guest001', reason: 'timeout' }]);
    expect(listener.to('guest002')).toEqual([{ event: 'peer:left', peerId: 'guest001', reason: 'timeout' }]);
    expect(listener.removedPeers).toEqual([{ roomCode: host.roomCode, peerId: 'guest001' }]);
    expect(rooms.resume(host.roomCode, 'guest001', guest.resumeToken)).toMatchObject({ ok: false, error: 'resume-failed' });
  });

  it('puts the room in host-away and restores it when the host resumes', () => {
    const host = createRoom();
    ok(rooms.join(host.roomCode, 'guest001', 'Bia'));
    listener.clear();

    rooms.disconnect(host.roomCode, 'host0001');
    expect(listener.to('guest001')).toEqual([{ event: 'host:status', online: false }]);
    listener.clear();

    const late = ok(rooms.join(host.roomCode, 'guest002', 'Caio'));
    expect(late.pending).toEqual([{ event: 'host:status', online: false }]);
    ok(rooms.join(host.roomCode, 'guest003', 'Duda'));
    rooms.leave(host.roomCode, 'guest003');
    rooms.leave(host.roomCode, 'guest001');
    expect(listener.to('host0001')).toEqual([]);

    clock.advance(GRACE - 1);
    listener.clear();
    const resumed = ok(rooms.resume(host.roomCode, 'host0001', host.resumeToken));
    expect(resumed.pending).toEqual([
      { event: 'peer:joined', peerId: 'guest002', name: 'Caio' },
      { event: 'peer:left', peerId: 'guest001', reason: 'left' },
    ]);
    expect(listener.to('guest002')).toEqual([{ event: 'host:status', online: true }]);

    clock.advance(GRACE * 2);
    expect(rooms.size).toBe(1);
  });

  it('closes the room with host-timeout when the host does not come back', () => {
    const host = createRoom();
    const guest = ok(rooms.join(host.roomCode, 'guest001', 'Bia'));
    rooms.disconnect(host.roomCode, 'host0001');
    listener.clear();

    clock.advance(GRACE);
    expect(listener.to('guest001')).toEqual([{ event: 'room:closed', reason: 'host-timeout' }]);
    expect(rooms.size).toBe(0);
    expect(rooms.resume(host.roomCode, 'host0001', host.resumeToken)).toMatchObject({ ok: false, error: 'resume-failed' });
    expect(rooms.resume(host.roomCode, 'guest001', guest.resumeToken)).toMatchObject({ ok: false, error: 'resume-failed' });
  });

  it('a disconnected guest does not block or receive room:closed', () => {
    const host = createRoom();
    ok(rooms.join(host.roomCode, 'guest001', 'Bia'));
    rooms.disconnect(host.roomCode, 'guest001');
    listener.clear();
    rooms.leave(host.roomCode, 'host0001');
    expect(listener.delivered).toEqual([]);
    expect(listener.removedPeers.map((r) => r.peerId).sort()).toEqual(['guest001', 'host0001']);
    expect(clock.pending).toBe(1);
  });

  it('allows resuming a seat whose previous connection was not yet noticed as dropped', () => {
    const host = createRoom();
    const guest = ok(rooms.join(host.roomCode, 'guest001', 'Bia'));
    listener.clear();
    ok(rooms.resume(host.roomCode, 'guest001', guest.resumeToken));
    ok(rooms.resume(host.roomCode, 'host0001', host.resumeToken));
    expect(listener.delivered).toEqual([]);
  });

  it('only forwards between distinct members of the same room', () => {
    const a = createRoom();
    ok(rooms.join(a.roomCode, 'guest001', 'Bia'));
    const b = rooms.create('host0002', 'Other');
    expect(rooms.canForward(a.roomCode, 'guest001', 'host0001')).toBe(true);
    expect(rooms.canForward(a.roomCode, 'host0001', 'guest001')).toBe(true);
    expect(rooms.canForward(a.roomCode, 'host0001', 'host0001')).toBe(false);
    expect(rooms.canForward(a.roomCode, 'host0002', 'guest001')).toBe(false);
    expect(rooms.canForward(b.roomCode, 'host0002', 'guest001')).toBe(false);
    expect(rooms.canForward('ZZZZZZ', 'guest001', 'host0001')).toBe(false);
  });

  it('expires rooms idle for the idle timeout, and activity postpones it', () => {
    const idle = createRoom();
    ok(rooms.join(idle.roomCode, 'guest001', 'Bia'));
    const busy = rooms.create('host0002', 'Busy');
    ok(rooms.join(busy.roomCode, 'guest002', 'Caio'));
    listener.clear();

    clock.advance(IDLE / 2);
    expect(rooms.canForward(busy.roomCode, 'guest002', 'host0002')).toBe(true);
    clock.advance(IDLE / 2 + SWEEP);

    expect(listener.to('host0001')).toEqual([{ event: 'room:closed', reason: 'expired' }]);
    expect(listener.to('guest001')).toEqual([{ event: 'room:closed', reason: 'expired' }]);
    expect(rooms.size).toBe(1);
    expect(rooms.peek(busy.roomCode).ok).toBe(true);

    clock.advance(IDLE / 2);
    expect(rooms.size).toBe(0);
  });

  it('dispose cancels all timers', () => {
    const host = createRoom();
    ok(rooms.join(host.roomCode, 'guest001', 'Bia'));
    rooms.disconnect(host.roomCode, 'guest001');
    rooms.dispose();
    expect(clock.pending).toBe(0);
    expect(rooms.size).toBe(0);
  });
});
