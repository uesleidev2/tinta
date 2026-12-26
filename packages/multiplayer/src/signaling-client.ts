import {
  PROTOCOL_VERSION,
  createLogger,
  type Ack,
  type ClientToServerEvents,
  type CreateRoomRequest,
  type JoinRoomRequest,
  type PeerId,
  type RoomCredentials,
  type ServerToClientEvents,
  type SignalPayload,
} from '@tinta/shared';
import { io, type Socket } from 'socket.io-client';
import { Emitter } from './emitter.js';
import { SessionError } from './errors.js';
import { isSignalPayload } from './signal-payload.js';

/** Room membership of this client: its credentials plus who hosts the room (the host sees itself). */
export type RoomMembership = RoomCredentials & { hostPeerId: PeerId; hostName: string };

export interface RoomInfo {
  hostName: string;
  participantCount: number;
  capacity: number;
}

export interface SignalingEvents {
  'peer:joined': ServerToClientEvents['peer:joined'];
  'peer:left': ServerToClientEvents['peer:left'];
  'host:status': ServerToClientEvents['host:status'];
  'room:closed': ServerToClientEvents['room:closed'];
  'room:kicked': ServerToClientEvents['room:kicked'];
  signal: (msg: { from: PeerId; payload: SignalPayload }) => void;
  relay: (msg: { from: PeerId; data: string }) => void;
  /** The signaling connection dropped; room membership is suspended until "resumed". */
  disconnected: () => void;
  /** Reconnected and reclaimed the same peer id in the room. */
  resumed: (membership: RoomMembership) => void;
  /** Reconnected but the room could not be resumed (closed, expired, token rejected, or no answer). */
  'resume-failed': (error: SessionError) => void;
}

/** What sessions need from the signaling server. Implemented over Socket.IO; faked in tests. */
export interface SignalingClient {
  /** Connected, and (when in a room) membership is active, so signal/relay messages can flow. */
  readonly ready: boolean;
  connect(): Promise<void>;
  createRoom(request: Omit<CreateRoomRequest, 'protocol'>): Promise<RoomMembership>;
  joinRoom(request: Omit<JoinRoomRequest, 'protocol'>): Promise<RoomMembership>;
  peekRoom(roomCode: string): Promise<RoomInfo>;
  leaveRoom(): void;
  kick(peerId: PeerId): void;
  /** Dropped when not ready; the link layer recovers through timeouts. */
  signal(to: PeerId, payload: SignalPayload): void;
  relay(to: PeerId, data: string): void;
  on<K extends keyof SignalingEvents>(event: K, listener: SignalingEvents[K]): () => void;
  close(): void;
}

export interface SocketSignalingOptions {
  url: string;
  ackTimeoutMs: number;
  connectTimeoutMs: number;
}

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * The Socket.IO server dispatches events on a later tick and drops those still pending when a disconnect
 * packet lands, so a final room:leave or relay frame needs a moment on the wire before the socket closes.
 */
const CLOSE_FLUSH_MS = 100;

function unwrap<T>(response: Ack<T>): { ok: true } & T {
  if (!response.ok) throw new SessionError(response.error, response.message);
  return response;
}

function toSessionError(error: unknown): SessionError {
  if (error instanceof SessionError) return error;
  return new SessionError('timeout', error instanceof Error ? error.message : String(error));
}

export function createSocketSignaling(options: SocketSignalingOptions): SignalingClient {
  return new SocketSignaling(options);
}

class SocketSignaling implements SignalingClient {
  private readonly log = createLogger('multiplayer:signaling');
  private readonly socket: TypedSocket;
  private readonly events = new Emitter<SignalingEvents>(this.log);
  private membership: RoomMembership | null = null;
  private resuming = false;
  private everConnected = false;
  private closed = false;

  constructor(private readonly options: SocketSignalingOptions) {
    this.socket = io(options.url, { transports: ['websocket', 'polling'], autoConnect: false, reconnection: true });
    this.socket.on('connect', () => this.onConnect());
    this.socket.on('disconnect', (reason) => this.onDisconnect(reason));
    this.socket.on('peer:joined', (msg) => this.events.emit('peer:joined', msg));
    this.socket.on('peer:left', (msg) => this.events.emit('peer:left', msg));
    this.socket.on('host:status', (msg) => this.events.emit('host:status', msg));
    this.socket.on('room:closed', (msg) => {
      this.membership = null;
      this.events.emit('room:closed', msg);
    });
    this.socket.on('room:kicked', () => {
      this.membership = null;
      this.events.emit('room:kicked');
    });
    this.socket.on('signal', (msg) => {
      if (typeof msg?.from !== 'string' || !isSignalPayload(msg.payload)) {
        this.log.warn('dropping malformed signal');
        return;
      }
      this.events.emit('signal', { from: msg.from, payload: msg.payload });
    });
    this.socket.on('relay', (msg) => {
      if (typeof msg?.from !== 'string' || typeof msg.data !== 'string') {
        this.log.warn('dropping malformed relay frame');
        return;
      }
      this.events.emit('relay', { from: msg.from, data: msg.data });
    });
  }

  get ready(): boolean {
    return this.socket.connected && !this.resuming && !this.closed;
  }

  connect(): Promise<void> {
    if (this.socket.connected) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const cleanup = (): void => {
        clearTimeout(timer);
        this.socket.off('connect', onConnect);
        this.socket.off('connect_error', onError);
      };
      const onConnect = (): void => {
        cleanup();
        resolve();
      };
      const onError = (error: Error): void => {
        this.log.debug('connect error', error.message);
        if (this.socket.active) return;
        cleanup();
        reject(new SessionError('connection-failed', error.message));
      };
      const timer = setTimeout(() => {
        cleanup();
        this.socket.disconnect();
        reject(new SessionError('connection-failed', 'signaling server unreachable'));
      }, this.options.connectTimeoutMs);
      this.socket.on('connect', onConnect);
      this.socket.on('connect_error', onError);
      this.socket.connect();
    });
  }

  async createRoom(request: Omit<CreateRoomRequest, 'protocol'>): Promise<RoomMembership> {
    const response = await this.request(() =>
      this.socket.timeout(this.options.ackTimeoutMs).emitWithAck('room:create', { protocol: PROTOCOL_VERSION, ...request }),
    );
    const { ok: _ok, ...credentials } = unwrap(response);
    const membership: RoomMembership = { ...credentials, hostPeerId: credentials.peerId, hostName: request.name };
    this.membership = membership;
    return membership;
  }

  async joinRoom(request: Omit<JoinRoomRequest, 'protocol'>): Promise<RoomMembership> {
    const response = await this.request(() =>
      this.socket.timeout(this.options.ackTimeoutMs).emitWithAck('room:join', { protocol: PROTOCOL_VERSION, ...request }),
    );
    const { ok: _ok, ...membership } = unwrap(response);
    this.membership = membership;
    return membership;
  }

  async peekRoom(roomCode: string): Promise<RoomInfo> {
    const response = await this.request(() => this.socket.timeout(this.options.ackTimeoutMs).emitWithAck('room:peek', { roomCode }));
    const { hostName, participantCount, capacity } = unwrap(response);
    return { hostName, participantCount, capacity };
  }

  leaveRoom(): void {
    if (this.membership && this.socket.connected) this.socket.emit('room:leave');
    this.membership = null;
  }

  kick(peerId: PeerId): void {
    if (this.ready) this.socket.emit('room:kick', { peerId });
  }

  signal(to: PeerId, payload: SignalPayload): void {
    if (this.ready) this.socket.emit('signal', { to, payload });
    else this.log.debug('signal dropped while not ready');
  }

  relay(to: PeerId, data: string): void {
    if (this.ready) this.socket.emit('relay', { to, data });
  }

  on<K extends keyof SignalingEvents>(event: K, listener: SignalingEvents[K]): () => void {
    return this.events.on(event, listener);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.membership = null;
    this.events.clear();
    this.socket.removeAllListeners();
    if (!this.socket.connected) {
      this.socket.disconnect();
      return;
    }
    setTimeout(() => this.socket.disconnect(), CLOSE_FLUSH_MS);
  }

  private async request<T>(send: () => Promise<T>): Promise<T> {
    try {
      return await send();
    } catch (error) {
      throw toSessionError(error);
    }
  }

  private onConnect(): void {
    const reconnect = this.everConnected;
    this.everConnected = true;
    const membership = this.membership;
    if (!reconnect || !membership) return;
    this.resuming = true;
    this.request(() =>
      this.socket.timeout(this.options.ackTimeoutMs).emitWithAck('room:resume', {
        protocol: PROTOCOL_VERSION,
        roomCode: membership.roomCode,
        peerId: membership.peerId,
        resumeToken: membership.resumeToken,
      }),
    )
      .then((response) => {
        const { ok: _ok, ...resumed } = unwrap(response);
        this.membership = resumed;
        this.resuming = false;
        this.log.info('room resumed', resumed.roomCode);
        this.events.emit('resumed', resumed);
      })
      .catch((error: unknown) => {
        this.resuming = false;
        this.membership = null;
        const sessionError = toSessionError(error);
        this.log.warn('room resume failed', sessionError.code);
        this.events.emit('resume-failed', sessionError);
      });
  }

  private onDisconnect(reason: string): void {
    this.log.info('signaling disconnected', reason);
    if (this.membership) this.events.emit('disconnected');
  }
}
