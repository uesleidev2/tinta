import type { Logger, PeerMessage } from '@tinta/shared';
import { Emitter } from './emitter.js';

export type LinkState = 'connecting' | 'open' | 'closed';
export type PeerLinkKind = 'direct' | 'relay';

/**
 * One bidirectional message pipe between a guest and the host. Messages are delivered as parsed JSON
 * (unknown); the session validates them. Messages sent while the link is not open are dropped: sessions
 * recover through resync rather than link-level replay.
 */
export interface PeerLink {
  readonly kind: PeerLinkKind;
  readonly state: LinkState;
  send(message: PeerMessage, reliable: boolean): void;
  onMessage(listener: (message: unknown) => void): () => void;
  /** "connecting" after "open" means the link is renegotiating; "closed" is final. */
  onState(listener: (state: LinkState) => void): () => void;
  close(): void;
}

interface LinkEvents {
  message: (message: unknown) => void;
  state: (state: LinkState) => void;
}

/** Listener bookkeeping shared by link implementations. */
export class LinkEmitter {
  private readonly emitter: Emitter<LinkEvents>;

  constructor(private readonly log: Logger) {
    this.emitter = new Emitter<LinkEvents>(log);
  }

  onMessage(listener: (message: unknown) => void): () => void {
    return this.emitter.on('message', listener);
  }

  onState(listener: (state: LinkState) => void): () => void {
    return this.emitter.on('state', listener);
  }

  state(state: LinkState): void {
    this.emitter.emit('state', state);
  }

  /** Parses one complete JSON message and delivers it. */
  deliver(json: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch (error) {
      this.log.warn('dropping unparsable peer message', error);
      return;
    }
    this.emitter.emit('message', parsed);
  }

  clear(): void {
    this.emitter.clear();
  }
}
