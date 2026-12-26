import { MAX_PARTICIPANTS, createLogger, type PeerId, type SignalPayload } from '@tinta/shared';
import { Emitter } from '../../src/emitter.js';
import { SessionError } from '../../src/errors.js';
import type { RoomInfo, RoomMembership, SignalingClient, SignalingEvents } from '../../src/signaling-client.js';

const log = createLogger('test:signaling');

interface Room {
  code: string;
  host: FakeSignalingClient;
  hostName: string;
  members: Map<PeerId, FakeSignalingClient>;
}

/** Minimal in-process stand-in for the signaling server (rooms, membership, lifecycle events). */
export class FakeSignalingServer {
  readonly rooms = new Map<string, Room>();
  private counter = 0;
  unreachable = false;

  client(): FakeSignalingClient {
    return new FakeSignalingClient(this);
  }

  nextCode(): string {
    this.counter++;
    return ('ROOM' + this.counter.toString().padStart(2, '2')).slice(0, 6).toUpperCase();
  }
}

export class FakeSignalingClient implements SignalingClient {
  private readonly events = new Emitter<SignalingEvents>(log);
  private membership: RoomMembership | null = null;
  closed = false;

  constructor(private readonly server: FakeSignalingServer) {}

  get ready(): boolean {
    return !this.closed;
  }

  async connect(): Promise<void> {
    if (this.server.unreachable) throw new SessionError('connection-failed', 'unreachable');
  }

  async createRoom(request: { name: string; peerId: PeerId }): Promise<RoomMembership> {
    const code = this.server.nextCode();
    const room: Room = { code, host: this, hostName: request.name, members: new Map() };
    this.server.rooms.set(code, room);
    this.membership = { roomCode: code, peerId: request.peerId, resumeToken: 'token', iceServers: [], hostPeerId: request.peerId, hostName: request.name };
    return this.membership;
  }

  async joinRoom(request: { roomCode: string; name: string; peerId: PeerId }): Promise<RoomMembership> {
    const room = this.server.rooms.get(request.roomCode);
    if (!room) throw new SessionError('not-found');
    if (room.members.size + 1 >= MAX_PARTICIPANTS) throw new SessionError('full');
    room.members.set(request.peerId, this);
    this.membership = {
      roomCode: room.code,
      peerId: request.peerId,
      resumeToken: 'token',
      iceServers: [],
      hostPeerId: room.host.membership!.peerId,
      hostName: room.hostName,
    };
    room.host.deliver('peer:joined', { peerId: request.peerId, name: request.name });
    return this.membership;
  }

  async peekRoom(roomCode: string): Promise<RoomInfo> {
    const room = this.server.rooms.get(roomCode);
    if (!room) throw new SessionError('not-found');
    return { hostName: room.hostName, participantCount: room.members.size + 1, capacity: MAX_PARTICIPANTS };
  }

  leaveRoom(): void {
    const membership = this.membership;
    this.membership = null;
    if (!membership) return;
    const room = this.server.rooms.get(membership.roomCode);
    if (!room) return;
    if (room.host === this) {
      this.server.rooms.delete(room.code);
      for (const member of room.members.values()) member.deliver('room:closed', { reason: 'host-left' });
    } else {
      room.members.delete(membership.peerId);
      room.host.deliver('peer:left', { peerId: membership.peerId, reason: 'left' });
    }
  }

  kick(peerId: PeerId): void {
    const room = this.membership ? this.server.rooms.get(this.membership.roomCode) : undefined;
    const member = room?.members.get(peerId);
    if (!room || !member || room.host !== this) return;
    room.members.delete(peerId);
    member.deliver('room:kicked');
    this.deliver('peer:left', { peerId, reason: 'kicked' });
  }

  signal(_to: PeerId, _payload: SignalPayload): void {}

  relay(_to: PeerId, _data: string): void {}

  on<K extends keyof SignalingEvents>(event: K, listener: SignalingEvents[K]): () => void {
    return this.events.on(event, listener);
  }

  close(): void {
    this.closed = true;
    this.events.clear();
  }

  /** Simulates a server-pushed event (async, like the network). */
  deliver<K extends keyof SignalingEvents>(event: K, ...args: Parameters<SignalingEvents[K]>): void {
    queueMicrotask(() => {
      if (!this.closed) this.events.emit(event, ...args);
    });
  }
}
