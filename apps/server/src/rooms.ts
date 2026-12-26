import { timingSafeEqual } from 'node:crypto';
import { createId, createRoomCode, MAX_PARTICIPANTS, type PeerId, type RoomClosedReason, type SignalingErrorCode } from '@tinta/shared';

export interface Scheduler {
  now(): number;
  /** Runs `task` after `ms`; returns a function that cancels it. */
  schedule(ms: number, task: () => void): () => void;
}

export const systemScheduler: Scheduler = {
  now: () => Date.now(),
  schedule(ms, task) {
    const timer = setTimeout(task, ms);
    timer.unref();
    return () => clearTimeout(timer);
  },
};

export type PeerLeftReason = 'left' | 'timeout' | 'kicked';

export type RoomNotice =
  | { event: 'peer:joined'; peerId: PeerId; name: string }
  | { event: 'peer:left'; peerId: PeerId; reason: PeerLeftReason }
  | { event: 'host:status'; online: boolean }
  | { event: 'room:closed'; reason: RoomClosedReason }
  | { event: 'room:kicked' };

export interface RoomListener {
  /** Deliver a notice to a connected member. */
  deliver(roomCode: string, peerId: PeerId, notice: RoomNotice): void;
  /** A member no longer belongs to the room (left, kicked, timed out, or the room closed). */
  removed(roomCode: string, peerId: PeerId): void;
}

export interface RoomRegistryOptions {
  listener: RoomListener;
  graceMs: number;
  idleTimeoutMs: number;
  sweepIntervalMs: number;
  capacity?: number;
  scheduler?: Scheduler;
}

export type RoomResult<T> = { ok: true; value: T } | { ok: false; error: SignalingErrorCode; message: string };

export interface Membership {
  roomCode: string;
  peerId: PeerId;
  resumeToken: string;
  hostPeerId: PeerId;
  hostName: string;
  /** Notices the caller should send to this member right after acknowledging its request. */
  pending: RoomNotice[];
}

export interface RoomSummary {
  hostName: string;
  participantCount: number;
  capacity: number;
}

interface Member {
  peerId: PeerId;
  name: string;
  resumeToken: string;
  connected: boolean;
  cancelGrace: (() => void) | null;
}

interface Room {
  code: string;
  hostPeerId: PeerId;
  members: Map<PeerId, Member>;
  lastActivity: number;
  /** peer:joined / peer:left notices the host missed while away, replayed on resume. */
  hostBacklog: RoomNotice[];
}

const MAX_CODE_ATTEMPTS = 1000;

const fail = <T>(error: SignalingErrorCode, message: string): RoomResult<T> => ({ ok: false, error, message });

function tokensEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Room membership state machine. Knows nothing about sockets; reports changes through a RoomListener. */
export class RoomRegistry {
  private readonly rooms = new Map<string, Room>();
  private readonly listener: RoomListener;
  private readonly scheduler: Scheduler;
  private readonly capacity: number;
  private cancelSweep: () => void;

  constructor(private readonly options: RoomRegistryOptions) {
    this.listener = options.listener;
    this.scheduler = options.scheduler ?? systemScheduler;
    this.capacity = options.capacity ?? MAX_PARTICIPANTS;
    this.cancelSweep = this.scheduleSweep();
  }

  get size(): number {
    return this.rooms.size;
  }

  create(peerId: PeerId, name: string): Membership {
    const code = this.uniqueCode();
    const host = this.newMember(peerId, name);
    const room: Room = {
      code,
      hostPeerId: peerId,
      members: new Map([[peerId, host]]),
      lastActivity: this.scheduler.now(),
      hostBacklog: [],
    };
    this.rooms.set(code, room);
    return this.membership(room, host, []);
  }

  join(roomCode: string, peerId: PeerId, name: string): RoomResult<Membership> {
    const room = this.rooms.get(roomCode);
    if (!room) return fail('not-found', 'room does not exist');
    if (room.members.has(peerId)) return fail('invalid-request', 'peerId already in use in this room');
    if (room.members.size >= this.capacity) return fail('full', 'room is full');
    const member = this.newMember(peerId, name);
    room.members.set(peerId, member);
    this.touch(room);
    this.send(room, room.hostPeerId, { event: 'peer:joined', peerId, name });
    return { ok: true, value: this.membership(room, member, this.hostStatusFor(room)) };
  }

  resume(roomCode: string, peerId: PeerId, resumeToken: string): RoomResult<Membership> {
    const room = this.rooms.get(roomCode);
    const member = room?.members.get(peerId);
    if (!room || !member || !tokensEqual(member.resumeToken, resumeToken)) {
      return fail('resume-failed', 'membership expired or token invalid');
    }
    const wasConnected = member.connected;
    member.cancelGrace?.();
    member.cancelGrace = null;
    member.connected = true;
    this.touch(room);
    if (peerId !== room.hostPeerId) return { ok: true, value: this.membership(room, member, this.hostStatusFor(room)) };
    const backlog = room.hostBacklog;
    room.hostBacklog = [];
    if (!wasConnected) this.broadcastToGuests(room, { event: 'host:status', online: true });
    return { ok: true, value: this.membership(room, member, backlog) };
  }

  peek(roomCode: string): RoomResult<RoomSummary> {
    const room = this.rooms.get(roomCode);
    if (!room) return fail('not-found', 'room does not exist');
    return {
      ok: true,
      value: { hostName: this.host(room).name, participantCount: room.members.size, capacity: this.capacity },
    };
  }

  leave(roomCode: string, peerId: PeerId): void {
    const room = this.rooms.get(roomCode);
    if (!room?.members.has(peerId)) return;
    if (peerId === room.hostPeerId) this.close(room, 'host-left');
    else this.removeGuest(room, peerId, 'left');
  }

  kick(roomCode: string, byPeerId: PeerId, targetPeerId: PeerId): RoomResult<void> {
    const room = this.rooms.get(roomCode);
    if (!room) return fail('not-found', 'room does not exist');
    if (room.hostPeerId !== byPeerId) return fail('invalid-request', 'only the host can kick');
    if (targetPeerId === byPeerId) return fail('invalid-request', 'host cannot kick itself');
    if (!room.members.has(targetPeerId)) return fail('not-in-room', 'target is not a member');
    this.send(room, targetPeerId, { event: 'room:kicked' });
    this.removeGuest(room, targetPeerId, 'kicked');
    return { ok: true, value: undefined };
  }

  /** A member's signaling connection dropped: hold its seat for the grace period. */
  disconnect(roomCode: string, peerId: PeerId): void {
    const room = this.rooms.get(roomCode);
    const member = room?.members.get(peerId);
    if (!room || !member || !member.connected) return;
    member.connected = false;
    this.touch(room);
    const isHost = peerId === room.hostPeerId;
    member.cancelGrace = this.scheduler.schedule(this.options.graceMs, () => {
      member.cancelGrace = null;
      if (this.rooms.get(roomCode) !== room || room.members.get(peerId) !== member) return;
      if (isHost) this.close(room, 'host-timeout');
      else this.removeGuest(room, peerId, 'timeout');
    });
    if (isHost) this.broadcastToGuests(room, { event: 'host:status', online: false });
  }

  /** True when both peers belong to the room; counts as room activity. */
  canForward(roomCode: string, from: PeerId, to: PeerId): boolean {
    const room = this.rooms.get(roomCode);
    if (!room || from === to || !room.members.has(from) || !room.members.has(to)) return false;
    this.touch(room);
    return true;
  }

  isConnected(roomCode: string, peerId: PeerId): boolean {
    return this.rooms.get(roomCode)?.members.get(peerId)?.connected === true;
  }

  /** Closes rooms idle for longer than idleTimeoutMs. Runs periodically; exposed for tests. */
  sweep(): void {
    const now = this.scheduler.now();
    for (const room of [...this.rooms.values()]) {
      if (now - room.lastActivity >= this.options.idleTimeoutMs) this.close(room, 'expired');
    }
  }

  dispose(): void {
    this.cancelSweep();
    this.cancelSweep = () => {};
    for (const room of this.rooms.values()) {
      for (const member of room.members.values()) member.cancelGrace?.();
    }
    this.rooms.clear();
  }

  private scheduleSweep(): () => void {
    let cancel = this.scheduler.schedule(this.options.sweepIntervalMs, () => {
      this.sweep();
      cancel = this.scheduleSweep();
    });
    return () => cancel();
  }

  private close(room: Room, reason: RoomClosedReason): void {
    this.rooms.delete(room.code);
    for (const member of room.members.values()) {
      member.cancelGrace?.();
      member.cancelGrace = null;
      if (reason === 'expired' || member.peerId !== room.hostPeerId) {
        this.send(room, member.peerId, { event: 'room:closed', reason });
      }
    }
    for (const peerId of room.members.keys()) this.listener.removed(room.code, peerId);
  }

  private removeGuest(room: Room, peerId: PeerId, reason: PeerLeftReason): void {
    const member = room.members.get(peerId);
    if (!member) return;
    member.cancelGrace?.();
    room.members.delete(peerId);
    this.touch(room);
    this.listener.removed(room.code, peerId);
    for (const other of room.members.keys()) this.send(room, other, { event: 'peer:left', peerId, reason });
  }

  private send(room: Room, peerId: PeerId, notice: RoomNotice): void {
    const member = room.members.get(peerId);
    if (!member) return;
    if (member.connected) this.listener.deliver(room.code, peerId, notice);
    else if (peerId === room.hostPeerId) queueForHost(room, notice);
  }

  private broadcastToGuests(room: Room, notice: RoomNotice): void {
    for (const peerId of room.members.keys()) {
      if (peerId !== room.hostPeerId) this.send(room, peerId, notice);
    }
  }

  private hostStatusFor(room: Room): RoomNotice[] {
    return this.host(room).connected ? [] : [{ event: 'host:status', online: false }];
  }

  private host(room: Room): Member {
    const host = room.members.get(room.hostPeerId);
    if (!host) throw new Error(`room ${room.code} has no host`);
    return host;
  }

  private membership(room: Room, member: Member, pending: RoomNotice[]): Membership {
    const host = this.host(room);
    return {
      roomCode: room.code,
      peerId: member.peerId,
      resumeToken: member.resumeToken,
      hostPeerId: host.peerId,
      hostName: host.name,
      pending,
    };
  }

  private newMember(peerId: PeerId, name: string): Member {
    return { peerId, name, resumeToken: createId(32), connected: true, cancelGrace: null };
  }

  private touch(room: Room): void {
    room.lastActivity = this.scheduler.now();
  }

  private uniqueCode(): string {
    for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) {
      const code = createRoomCode();
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('could not allocate a unique room code');
  }
}

/** Keeps the backlog minimal: a guest that joined and left while the host was away cancels out. */
function queueForHost(room: Room, notice: RoomNotice): void {
  if (notice.event === 'peer:left') {
    const joined = room.hostBacklog.findIndex((n) => n.event === 'peer:joined' && n.peerId === notice.peerId);
    if (joined !== -1) {
      room.hostBacklog.splice(joined, 1);
      return;
    }
  }
  if (notice.event === 'peer:joined' || notice.event === 'peer:left') room.hostBacklog.push(notice);
}
