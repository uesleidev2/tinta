import { createLogger } from '@tinta/shared';
import { SessionError } from '../errors.js';
import type { RoomInfo, RoomMembership, SignalingClient, SignalingEvents } from '../signaling-client.js';

/** Signaling URL scheme "auto:<origin>": the Socket.IO server at that origin when it answers, MQTT otherwise. */
export const AUTO_SIGNALING = 'auto:';
const PROBE_TIMEOUT_MS = 2_500;

const log = createLogger('multiplayer:auto');
const probes = new Map<string, Promise<boolean>>();

export function isAutoSignalingUrl(url: string): boolean {
  return url.trim().toLowerCase().startsWith(AUTO_SIGNALING);
}

/** True when a Tinta signaling server answers its health check at serverUrl (cached per URL). */
export function probeSignalingServer(serverUrl: string): Promise<boolean> {
  let probe = probes.get(serverUrl);
  if (!probe) {
    probe = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
      try {
        const response = await fetch(new URL('/healthz', serverUrl), { signal: controller.signal, cache: 'no-store', credentials: 'omit' });
        if (!response.ok) return false;
        const body: unknown = await response.json();
        return typeof body === 'object' && body !== null && (body as { ok?: unknown }).ok === true;
      } catch {
        return false;
      } finally {
        clearTimeout(timer);
      }
    })();
    probes.set(serverUrl, probe);
  }
  return probe;
}

type Listener = { event: keyof SignalingEvents; listener: SignalingEvents[keyof SignalingEvents]; off: (() => void) | null };

/** Picks the backend on connect() and forwards everything to it. */
export function createAutoSignaling(
  serverUrl: string,
  backends: { server: (url: string) => SignalingClient; mqtt: () => SignalingClient },
): SignalingClient {
  let delegate: SignalingClient | null = null;
  let closed = false;
  const listeners = new Set<Listener>();
  const current = (): SignalingClient => {
    if (!delegate) throw new SessionError('connection-failed', 'signaling not connected');
    return delegate;
  };
  const attach = (entry: Listener): void => {
    entry.off = delegate ? delegate.on(entry.event, entry.listener as never) : null;
  };
  return {
    get ready() {
      return delegate?.ready ?? false;
    },
    async connect() {
      if (!delegate) {
        const useServer = await probeSignalingServer(serverUrl);
        if (closed) throw new SessionError('connection-failed', 'signaling closed');
        if (!delegate) {
          log.info(useServer ? 'using the signaling server' : 'no signaling server here, using public MQTT brokers');
          delegate = useServer ? backends.server(serverUrl) : backends.mqtt();
          listeners.forEach(attach);
        }
      }
      return delegate.connect();
    },
    createRoom: (request): Promise<RoomMembership> => current().createRoom(request),
    joinRoom: (request): Promise<RoomMembership> => current().joinRoom(request),
    peekRoom: (roomCode): Promise<RoomInfo> => current().peekRoom(roomCode),
    leaveRoom: () => delegate?.leaveRoom(),
    kick: (peerId) => delegate?.kick(peerId),
    signal: (to, payload) => delegate?.signal(to, payload),
    relay: (to, data) => delegate?.relay(to, data),
    on(event, listener) {
      const entry: Listener = { event, listener, off: null };
      listeners.add(entry);
      attach(entry);
      return () => {
        listeners.delete(entry);
        entry.off?.();
      };
    },
    close() {
      closed = true;
      listeners.clear();
      delegate?.close();
    },
  };
}
