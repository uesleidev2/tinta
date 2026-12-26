import { createLogger } from '@tinta/shared';
import { startGuestSession } from './guest-session.js';
import { startHostSession } from './host-session.js';
import { createSocketSignaling, type RoomInfo, type SignalingClient } from './signaling-client.js';
import { DEFAULT_TIMING } from './timing.js';
import { AUTO_SIGNALING, createAutoSignaling, createMqttSignaling, isAutoSignalingUrl, isMqttSignalingUrl, parseMqttSignalingUrl } from './mqtt/index.js';
import { createGuestTransport, createHostTransport } from './transport.js';
import type { GuestSession, GuestSessionOptions, HostSession, HostSessionOptions } from './types.js';
import { defaultRtcFactory } from './webrtc-link.js';

export type * from './types.js';
export { createSoloSession } from './solo-session.js';
export { SessionError, type SessionErrorCode } from './errors.js';
export type { RoomInfo } from './signaling-client.js';
export {
  AUTO_SIGNALING,
  DEFAULT_MQTT_BROKERS,
  MQTT_SIGNALING,
  isAutoSignalingUrl,
  isMqttSignalingUrl,
  parseMqttSignalingUrl,
  probeSignalingServer,
  type MqttBrokerConfig,
} from './mqtt/index.js';

const log = createLogger('multiplayer');

function socketSignaling(url: string): SignalingClient {
  return createSocketSignaling({
    url,
    ackTimeoutMs: DEFAULT_TIMING.ackTimeoutMs,
    connectTimeoutMs: DEFAULT_TIMING.signalingConnectTimeoutMs,
  });
}

/**
 * "mqtt:" URLs (see parseMqttSignalingUrl) use public MQTT brokers, "auto:<origin>" the server at that origin
 * when it answers and MQTT otherwise; anything else is a Socket.IO server.
 */
function connectSignaling(url: string): SignalingClient {
  if (isMqttSignalingUrl(url)) return createMqttSignaling({ brokers: parseMqttSignalingUrl(url) });
  if (isAutoSignalingUrl(url)) {
    return createAutoSignaling(url.trim().slice(AUTO_SIGNALING.length), { server: socketSignaling, mqtt: () => createMqttSignaling() });
  }
  return socketSignaling(url);
}

/** Opens a room hosted by this client. Resolves once the room exists; rejects with SessionError. */
export function createHostSession(options: HostSessionOptions): Promise<HostSession> {
  const signaling = connectSignaling(options.signalingUrl);
  return startHostSession(options, {
    signaling,
    createTransport: ({ iceServers }) =>
      createHostTransport({
        signaling,
        iceServers,
        createPeerConnection: defaultRtcFactory(),
        connectTimeoutMs: DEFAULT_TIMING.linkConnectTimeoutMs,
        log: log.child('host-transport'),
      }),
  });
}

/**
 * Joins a room. Resolves after the host's welcome (see GuestSession for the initial sync contract).
 * Rejects with SessionError: not-found, full, protocol-mismatch, connection-failed, timeout, or another
 * signaling error code.
 */
export function createGuestSession(options: GuestSessionOptions): Promise<GuestSession> {
  const signaling = connectSignaling(options.signalingUrl);
  return startGuestSession(options, {
    signaling,
    createTransport: ({ hostPeerId, iceServers }) =>
      createGuestTransport({
        signaling,
        hostPeerId,
        iceServers,
        createPeerConnection: defaultRtcFactory(),
        connectTimeoutMs: DEFAULT_TIMING.linkConnectTimeoutMs,
        log: log.child('guest-transport'),
      }),
  });
}

/** Looks up a room without joining it. Rejects with SessionError (e.g. "not-found"). */
export async function peekRoom(signalingUrl: string, roomCode: string): Promise<RoomInfo> {
  const signaling = connectSignaling(signalingUrl);
  try {
    await signaling.connect();
    return await signaling.peekRoom(roomCode);
  } finally {
    signaling.close();
  }
}
