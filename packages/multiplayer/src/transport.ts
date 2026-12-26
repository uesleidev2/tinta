import type { IceServerConfig, Logger, PeerId } from '@tinta/shared';
import { SessionError } from './errors.js';
import type { PeerLink } from './link.js';
import { createRelayLink, type RelayLink } from './relay-link.js';
import type { SignalingClient } from './signaling-client.js';
import { createWebRtcLink, type RtcPeerConnectionFactory, type WebRtcLink } from './webrtc-link.js';

/** Host side: produces one link per guest as guests connect. A newer link for a peer replaces (closes) the older one. */
export interface HostTransport {
  onLink(listener: (peerId: PeerId, link: PeerLink) => void): () => void;
  setIceServers(servers: IceServerConfig[]): void;
  close(): void;
}

/** Guest side: opens a link to the host, direct first and relay as fallback. */
export interface GuestTransport {
  /** Resolves with an open link, rejects with SessionError("connection-failed") when no link could be opened. */
  connect(): Promise<PeerLink>;
  setIceServers(servers: IceServerConfig[]): void;
  close(): void;
}

export interface TransportOptions {
  signaling: SignalingClient;
  iceServers: IceServerConfig[];
  createPeerConnection: RtcPeerConnectionFactory | null;
  connectTimeoutMs: number;
  log: Logger;
}

type RoutedLink = WebRtcLink | RelayLink;

export function createHostTransport(options: TransportOptions): HostTransport {
  const { signaling, log } = options;
  let iceServers = options.iceServers;
  const links = new Map<PeerId, RoutedLink>();
  const listeners = new Set<(peerId: PeerId, link: PeerLink) => void>();

  const adopt = (peerId: PeerId, link: RoutedLink): void => {
    const previous = links.get(peerId);
    links.set(peerId, link);
    link.onState((state) => {
      if (state === 'closed' && links.get(peerId) === link) links.delete(peerId);
    });
    previous?.close();
    for (const listener of [...listeners]) {
      try {
        listener(peerId, link);
      } catch (error) {
        log.error('link listener threw', error);
      }
    }
  };

  const unsubscribers = [
    signaling.on('signal', ({ from, payload }) => {
      const existing = links.get(from);
      if (payload.type === 'description' && payload.description.type === 'offer') {
        if (existing?.kind === 'direct' && existing.awaitingOffer) {
          existing.handleSignal(payload);
          return;
        }
        if (!options.createPeerConnection) {
          log.warn('ignoring WebRTC offer: RTCPeerConnection unavailable');
          return;
        }
        let link: WebRtcLink;
        try {
          link = createWebRtcLink({
            role: 'answerer',
            iceServers,
            createPeerConnection: options.createPeerConnection,
            sendSignal: (p) => signaling.signal(from, p),
            connectTimeoutMs: options.connectTimeoutMs,
            log: log.child(`direct:${from}`),
          });
          adopt(from, link);
          link.handleSignal(payload);
        } catch (error) {
          log.warn('ignoring WebRTC offer: cannot create a peer connection', error);
        }
        return;
      }
      if (existing?.kind === 'direct') existing.handleSignal(payload);
    }),
    signaling.on('relay', ({ from, data }) => {
      let link = links.get(from);
      if (link?.kind !== 'relay') {
        const relay = createRelayLink({ sendFrame: (frame) => signaling.relay(from, frame), log: log.child(`relay:${from}`) });
        adopt(from, relay);
        link = relay;
      }
      link.handleFrame(data);
    }),
    signaling.on('disconnected', () => {
      for (const link of [...links.values()]) if (link.kind === 'relay') link.close();
    }),
  ];

  return {
    onLink(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setIceServers(servers) {
      iceServers = servers;
    },
    close() {
      for (const unsubscribe of unsubscribers) unsubscribe();
      listeners.clear();
      for (const link of [...links.values()]) link.close();
      links.clear();
    },
  };
}

export interface GuestTransportOptions extends TransportOptions {
  hostPeerId: PeerId;
}

export function createGuestTransport(options: GuestTransportOptions): GuestTransport {
  const { signaling, hostPeerId, log } = options;
  let iceServers = options.iceServers;
  let current: RoutedLink | null = null;
  let closed = false;

  const unsubscribers = [
    signaling.on('signal', ({ from, payload }) => {
      if (from === hostPeerId && current?.kind === 'direct') current.handleSignal(payload);
    }),
    signaling.on('relay', ({ from, data }) => {
      if (from === hostPeerId && current?.kind === 'relay') current.handleFrame(data);
    }),
    signaling.on('disconnected', () => {
      if (current?.kind === 'relay') current.close();
    }),
  ];

  const openDirect = (factory: RtcPeerConnectionFactory): Promise<WebRtcLink | null> =>
    new Promise((resolve) => {
      let link: WebRtcLink;
      try {
        link = createWebRtcLink({
          role: 'offerer',
          iceServers,
          createPeerConnection: factory,
          sendSignal: (p) => signaling.signal(hostPeerId, p),
          connectTimeoutMs: options.connectTimeoutMs,
          log: log.child('direct'),
        });
      } catch (error) {
        // Browsers can expose RTCPeerConnection yet refuse to build one (policies, extensions): use the relay.
        log.warn('direct link unavailable, using relay', error);
        resolve(null);
        return;
      }
      current = link;
      const off = link.onState((state) => {
        if (state === 'open') {
          off();
          resolve(link);
        } else if (state === 'closed') {
          off();
          resolve(null);
        }
      });
    });

  return {
    async connect() {
      if (closed) throw new SessionError('connection-failed', 'transport closed');
      current?.close();
      current = null;
      if (!signaling.ready) throw new SessionError('connection-failed', 'signaling not connected');
      if (options.createPeerConnection) {
        const direct = await openDirect(options.createPeerConnection);
        if (closed) {
          direct?.close();
          throw new SessionError('connection-failed', 'transport closed');
        }
        if (direct) return direct;
        log.info('direct connection failed, falling back to relay');
        if (!signaling.ready) throw new SessionError('connection-failed', 'signaling not connected');
      }
      const relay = createRelayLink({ sendFrame: (frame) => signaling.relay(hostPeerId, frame), log: log.child('relay') });
      current = relay;
      return relay;
    },
    setIceServers(servers) {
      iceServers = servers;
    },
    close() {
      closed = true;
      for (const unsubscribe of unsubscribers) unsubscribe();
      current?.close();
      current = null;
    },
  };
}
