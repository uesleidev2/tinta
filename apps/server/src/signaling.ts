import {
  PROTOCOL_VERSION,
  normalizeRoomCode,
  type Ack,
  type ClientToServerEvents,
  type CreateRoomResponse,
  type JoinRoomResponse,
  type Logger,
  type PeekRoomResponse,
  type PeerId,
  type ResumeResponse,
  type ServerToClientEvents,
  type SignalingErrorCode,
} from '@tinta/shared';
import type { DefaultEventsMap, Server, Socket } from 'socket.io';
import type { ServerConfig } from './config.js';
import { buildIceServers } from './ice.js';
import { parseCreateRoom, parseJoinRoom, parseKick, parsePeek, parseRelay, parseResume, parseSignal } from './payloads.js';
import { TokenBucket } from './rate-limit.js';
import { RoomRegistry, type Membership, type RoomListener, type RoomNotice, type RoomResult, type Scheduler } from './rooms.js';

export interface Binding {
  roomCode: string;
  peerId: PeerId;
}

export interface SocketData {
  binding: Binding | null;
  forwardBucket: TokenBucket;
  requestBucket: TokenBucket;
  /** Set after a rate-limit drop is logged, so a flooding socket logs once per burst. */
  throttled: boolean;
}

export type TintaIo = Server<ClientToServerEvents, ServerToClientEvents, DefaultEventsMap, SocketData>;
type TintaSocket = Socket<ClientToServerEvents, ServerToClientEvents, DefaultEventsMap, SocketData>;

export interface SignalingOptions {
  config: ServerConfig;
  logger: Logger;
  scheduler: Scheduler;
}

export interface Signaling {
  registry: RoomRegistry;
  dispose(): void;
}

type Failure = { ok: false; error: SignalingErrorCode; message?: string };
type Outcome<R> = { response: R | Failure; after?: () => void };

const invalid: Failure = { ok: false, error: 'invalid-request' };
const protocolMismatch: Failure = { ok: false, error: 'protocol-mismatch', message: `server speaks protocol ${PROTOCOL_VERSION}` };

const keyOf = (roomCode: string, peerId: PeerId): string => `${roomCode}/${peerId}`;

export function attachSignaling(io: TintaIo, { config, logger, scheduler }: SignalingOptions): Signaling {
  const log = logger.child('signaling');
  const sockets = new Map<string, TintaSocket>();

  const listener: RoomListener = {
    deliver(roomCode, peerId, notice) {
      const socket = sockets.get(keyOf(roomCode, peerId));
      if (socket) emitNotice(socket, notice);
      else log.debug('no socket for notice', { roomCode, peerId, event: notice.event });
    },
    removed(roomCode, peerId) {
      const key = keyOf(roomCode, peerId);
      const socket = sockets.get(key);
      if (!socket) return;
      sockets.delete(key);
      socket.data.binding = null;
    },
  };

  const registry = new RoomRegistry({ listener, scheduler, ...config.rooms });

  const bind = (socket: TintaSocket, membership: Membership): void => {
    const key = keyOf(membership.roomCode, membership.peerId);
    const previous = sockets.get(key);
    if (previous && previous !== socket) {
      previous.data.binding = null;
      previous.disconnect(true);
      log.info('replaced stale socket', { roomCode: membership.roomCode, peerId: membership.peerId });
    }
    sockets.set(key, socket);
    socket.data.binding = { roomCode: membership.roomCode, peerId: membership.peerId };
  };

  const leaveCurrent = (socket: TintaSocket): void => {
    const binding = socket.data.binding;
    if (binding) registry.leave(binding.roomCode, binding.peerId);
  };

  const credentials = (membership: Membership) => ({
    roomCode: membership.roomCode,
    peerId: membership.peerId,
    resumeToken: membership.resumeToken,
    iceServers: buildIceServers(config.ice, membership.peerId, scheduler.now()),
  });

  const withHost = (membership: Membership) => ({
    ...credentials(membership),
    hostPeerId: membership.hostPeerId,
    hostName: membership.hostName,
  });

  const respond = <R extends Ack<object>>(socket: TintaSocket, event: string, ack: unknown, handle: () => Outcome<R>): void => {
    if (typeof ack !== 'function') {
      log.warn('request without ack dropped', { event, socket: socket.id });
      return;
    }
    const reply = (res: R | Failure): void => void ack(res);
    if (!socket.data.requestBucket.take()) {
      reply({ ok: false, error: 'rate-limited' });
      return;
    }
    let outcome: Outcome<R>;
    try {
      outcome = handle();
    } catch (err) {
      log.error(`${event} failed`, err);
      reply({ ok: false, error: 'invalid-request', message: 'internal error' });
      return;
    }
    reply(outcome.response);
    outcome.after?.();
  };

  const joined = <T extends object>(
    socket: TintaSocket,
    result: RoomResult<Membership>,
    toResponse: (m: Membership) => T,
  ): Outcome<Ack<T>> => {
    if (!result.ok) return { response: { ok: false, error: result.error, message: result.message } };
    const membership = result.value;
    bind(socket, membership);
    return {
      response: { ok: true, ...toResponse(membership) },
      after: () => membership.pending.forEach((notice) => emitNotice(socket, notice)),
    };
  };

  const logThrottled = (socket: TintaSocket, event: string): void => {
    if (socket.data.throttled) return;
    socket.data.throttled = true;
    log.warn('rate limit exceeded, dropping messages', { event, socket: socket.id, binding: socket.data.binding });
  };

  /** Returns the target socket when `from` may forward to `to`, logging why not otherwise. */
  const forwardTarget = (socket: TintaSocket, event: 'signal' | 'relay', to: PeerId): TintaSocket | null => {
    const binding = socket.data.binding;
    if (!binding) {
      log.warn(`${event} from socket outside a room dropped`, { socket: socket.id });
      return null;
    }
    if (!registry.canForward(binding.roomCode, binding.peerId, to)) {
      log.warn(`${event} to non-member dropped`, { roomCode: binding.roomCode, from: binding.peerId, to });
      return null;
    }
    const target = sockets.get(keyOf(binding.roomCode, to));
    if (!target) log.debug(`${event} target offline, dropped`, { roomCode: binding.roomCode, to });
    return target ?? null;
  };

  const takeForwardToken = (socket: TintaSocket, event: string): boolean => {
    if (socket.data.forwardBucket.take()) {
      socket.data.throttled = false;
      return true;
    }
    logThrottled(socket, event);
    return false;
  };

  const guard = (socket: TintaSocket, event: string, fn: () => void): void => {
    try {
      fn();
    } catch (err) {
      log.error(`${event} handler failed`, { socket: socket.id, err });
    }
  };

  io.on('connection', (socket: TintaSocket) => {
    socket.data = {
      binding: null,
      forwardBucket: new TokenBucket(config.limits.forwardRate, scheduler.now),
      requestBucket: new TokenBucket(config.limits.requestRate, scheduler.now),
      throttled: false,
    };
    log.debug('connected', { socket: socket.id });

    socket.on('room:create', (raw: unknown, ack: unknown) =>
      respond<CreateRoomResponse>(socket, 'room:create', ack, () => {
        const req = parseCreateRoom(raw);
        if (!req) return { response: invalid };
        if (req.protocol !== PROTOCOL_VERSION) return { response: protocolMismatch };
        leaveCurrent(socket);
        const membership = registry.create(req.peerId, req.name);
        bind(socket, membership);
        log.info('room created', { roomCode: membership.roomCode, host: req.peerId });
        return { response: { ok: true, ...credentials(membership) } };
      }),
    );

    socket.on('room:join', (raw: unknown, ack: unknown) =>
      respond<JoinRoomResponse>(socket, 'room:join', ack, () => {
        const req = parseJoinRoom(raw);
        if (!req) return { response: invalid };
        if (req.protocol !== PROTOCOL_VERSION) return { response: protocolMismatch };
        const roomCode = normalizeRoomCode(req.roomCode);
        if (!roomCode) return { response: { ok: false, error: 'not-found', message: 'malformed room code' } };
        const current = socket.data.binding;
        if (current && (current.roomCode !== roomCode || current.peerId !== req.peerId)) leaveCurrent(socket);
        const result = registry.join(roomCode, req.peerId, req.name);
        if (result.ok) log.info('peer joined', { roomCode, peerId: req.peerId });
        return joined(socket, result, withHost);
      }),
    );

    socket.on('room:resume', (raw: unknown, ack: unknown) =>
      respond<ResumeResponse>(socket, 'room:resume', ack, () => {
        const req = parseResume(raw);
        if (!req) return { response: invalid };
        if (req.protocol !== PROTOCOL_VERSION) return { response: protocolMismatch };
        const roomCode = normalizeRoomCode(req.roomCode);
        if (!roomCode) return { response: { ok: false, error: 'resume-failed', message: 'malformed room code' } };
        const current = socket.data.binding;
        if (current && (current.roomCode !== roomCode || current.peerId !== req.peerId)) leaveCurrent(socket);
        const result = registry.resume(roomCode, req.peerId, req.resumeToken);
        if (result.ok) log.info('peer resumed', { roomCode, peerId: req.peerId });
        else log.info('resume rejected', { roomCode, peerId: req.peerId });
        return joined(socket, result, withHost);
      }),
    );

    socket.on('room:peek', (raw: unknown, ack: unknown) =>
      respond<PeekRoomResponse>(socket, 'room:peek', ack, () => {
        const req = parsePeek(raw);
        if (!req) return { response: invalid };
        const roomCode = normalizeRoomCode(req.roomCode);
        if (!roomCode) return { response: { ok: false, error: 'not-found', message: 'malformed room code' } };
        const result = registry.peek(roomCode);
        return { response: result.ok ? { ok: true, ...result.value } : { ok: false, error: result.error, message: result.message } };
      }),
    );

    socket.on('room:leave', () =>
      guard(socket, 'room:leave', () => {
        const binding = socket.data.binding;
        if (!binding) return;
        log.info('peer left', binding);
        registry.leave(binding.roomCode, binding.peerId);
      }),
    );

    socket.on('room:kick', (raw: unknown) =>
      guard(socket, 'room:kick', () => {
        const binding = socket.data.binding;
        const req = parseKick(raw);
        if (!binding || !req) {
          log.warn('invalid room:kick dropped', { socket: socket.id, binding });
          return;
        }
        const result = registry.kick(binding.roomCode, binding.peerId, req.peerId);
        if (result.ok) log.info('peer kicked', { roomCode: binding.roomCode, peerId: req.peerId });
        else log.warn('room:kick rejected', { ...binding, target: req.peerId, error: result.error });
      }),
    );

    socket.on('signal', (raw: unknown) =>
      guard(socket, 'signal', () => {
        if (!takeForwardToken(socket, 'signal')) return;
        const msg = parseSignal(raw);
        if (!msg) {
          log.warn('malformed signal dropped', { socket: socket.id, binding: socket.data.binding });
          return;
        }
        const target = forwardTarget(socket, 'signal', msg.to);
        const from = socket.data.binding?.peerId;
        if (target && from) target.emit('signal', { from, payload: msg.payload });
      }),
    );

    socket.on('relay', (raw: unknown) =>
      guard(socket, 'relay', () => {
        if (!takeForwardToken(socket, 'relay')) return;
        const msg = parseRelay(raw, config.limits.maxRelayFrameBytes);
        if (!msg.ok) {
          log.warn(`relay frame dropped (${msg.reason})`, { socket: socket.id, binding: socket.data.binding });
          return;
        }
        const target = forwardTarget(socket, 'relay', msg.to);
        const from = socket.data.binding?.peerId;
        if (target && from) target.emit('relay', { from, data: msg.data });
      }),
    );

    socket.on('disconnect', (reason) =>
      guard(socket, 'disconnect', () => {
        const binding = socket.data.binding;
        log.debug('disconnected', { socket: socket.id, reason, binding });
        if (!binding) return;
        const key = keyOf(binding.roomCode, binding.peerId);
        if (sockets.get(key) !== socket) return;
        sockets.delete(key);
        socket.data.binding = null;
        registry.disconnect(binding.roomCode, binding.peerId);
      }),
    );
  });

  return {
    registry,
    dispose: () => {
      registry.dispose();
      sockets.clear();
    },
  };
}

function emitNotice(socket: TintaSocket, notice: RoomNotice): void {
  switch (notice.event) {
    case 'peer:joined':
      socket.emit('peer:joined', { peerId: notice.peerId, name: notice.name });
      return;
    case 'peer:left':
      socket.emit('peer:left', { peerId: notice.peerId, reason: notice.reason });
      return;
    case 'host:status':
      socket.emit('host:status', { online: notice.online });
      return;
    case 'room:closed':
      socket.emit('room:closed', { reason: notice.reason });
      return;
    case 'room:kicked':
      socket.emit('room:kicked');
      return;
  }
}
