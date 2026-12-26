import type { Logger, PeerMessage } from '@tinta/shared';
import { FrameDecoder, FrameEncoder, FramingError } from './framing.js';
import { LinkEmitter, type LinkState, type PeerLink } from './link.js';

export interface RelayLink extends PeerLink {
  readonly kind: 'relay';
  /** Feed a frame received through the signaling "relay" event from the remote peer. */
  handleFrame(data: string): void;
}

export interface RelayPacing {
  /** Frames that may be sent back to back. */
  burst: number;
  framesPerSecond: number;
}

export interface RelayLinkOptions {
  sendFrame(data: string): void;
  log: Logger;
  pacing?: RelayPacing;
}

/** Below the server's per-socket relay frame cap (64 KiB); relay frames are not bound by DataChannel limits. */
const RELAY_FRAME_BYTES = 48 * 1024;
/**
 * The server drops forwards beyond a per-socket token bucket (400 burst, 200/s, shared with signal), and a
 * dropped chunk loses the whole message, so frames are paced below that budget.
 */
const DEFAULT_PACING: RelayPacing = { burst: 300, framesPerSecond: 150 };

/** Peer link over the signaling server's relay event. Open from creation; closed by its owner. */
export function createRelayLink(options: RelayLinkOptions): RelayLink {
  const events = new LinkEmitter(options.log);
  const encoder = new FrameEncoder(RELAY_FRAME_BYTES);
  const decoder = new FrameDecoder();
  const pacing = options.pacing ?? DEFAULT_PACING;
  let state: LinkState = 'open';
  let queue: string[] = [];
  let head = 0;
  let tokens = pacing.burst;
  let refilledAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const refill = (): void => {
    const now = Date.now();
    tokens = Math.min(pacing.burst, tokens + ((now - refilledAt) / 1000) * pacing.framesPerSecond);
    refilledAt = now;
  };

  const drain = (): void => {
    timer = null;
    if (state !== 'open') return;
    refill();
    while (head < queue.length && tokens >= 1) {
      tokens--;
      options.sendFrame(queue[head]!);
      head++;
    }
    if (head === queue.length) {
      queue = [];
      head = 0;
      return;
    }
    timer = setTimeout(drain, Math.ceil(((1 - tokens) * 1000) / pacing.framesPerSecond));
  };

  return {
    kind: 'relay',
    get state() {
      return state;
    },
    send(message: PeerMessage, reliable: boolean) {
      if (state !== 'open') return;
      // Unreliable traffic (cursors, pings) is not worth delaying behind a backlog.
      if (!reliable && head < queue.length) return;
      for (const frame of encoder.encode(JSON.stringify(message))) queue.push(frame);
      if (!timer) drain();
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
      if (timer) clearTimeout(timer);
      timer = null;
      queue = [];
      head = 0;
      decoder.reset();
      events.state('closed');
      events.clear();
    },
  };
}
