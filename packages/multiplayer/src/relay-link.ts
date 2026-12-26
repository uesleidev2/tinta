import type { Logger, PeerMessage } from '@tinta/shared';
import { FrameDecoder, FrameEncoder, FramingError } from './framing.js';
import { LinkEmitter, type LinkState, type PeerLink } from './link.js';

export interface RelayLink extends PeerLink {
  readonly kind: 'relay';
  /** Feed a frame received through the signaling "relay" event from the remote peer. */
  handleFrame(data: string): void;
}

export interface RelayLinkOptions {
  sendFrame(data: string): void;
  log: Logger;
}

/** Peer link over the signaling server's relay event. Open from creation; closed by its owner. */
export function createRelayLink(options: RelayLinkOptions): RelayLink {
  const events = new LinkEmitter(options.log);
  const encoder = new FrameEncoder();
  const decoder = new FrameDecoder();
  let state: LinkState = 'open';

  return {
    kind: 'relay',
    get state() {
      return state;
    },
    send(message: PeerMessage) {
      if (state !== 'open') return;
      for (const frame of encoder.encode(JSON.stringify(message))) options.sendFrame(frame);
    },
    handleFrame(data) {
      if (state !== 'open') return;
      let json: string | null;
      try {
        json = decoder.push(data);
      } catch (error) {
        if (!(error instanceof FramingError)) throw error;
        options.log.warn('dropping bad relay frame', error.message);
        return;
      }
      if (json !== null) events.deliver(json);
    },
    onMessage: (listener) => events.onMessage(listener),
    onState: (listener) => events.onState(listener),
    close() {
      if (state === 'closed') return;
      state = 'closed';
      decoder.reset();
      events.state('closed');
      events.clear();
    },
  };
}
