import { createLogger, type PeerMessage } from '@tinta/shared';
import { FrameDecoder, FrameEncoder } from '../../src/framing.js';
import { LinkEmitter, type LinkState, type PeerLink, type PeerLinkKind } from '../../src/link.js';

const log = createLogger('test:memory-link');

/** In-memory PeerLink end. Frames go through the real framing and are delivered asynchronously, in order. */
export class MemoryLink implements PeerLink {
  peer!: MemoryLink;
  private current: LinkState = 'open';
  private readonly events = new LinkEmitter(log);
  private readonly encoder: FrameEncoder;
  private readonly decoder = new FrameDecoder();
  private held: string[] | null = null;
  readonly sent: PeerMessage[] = [];

  constructor(
    readonly kind: PeerLinkKind,
    maxFrameBytes?: number,
  ) {
    this.encoder = new FrameEncoder(maxFrameBytes);
  }

  get state(): LinkState {
    return this.current;
  }

  send(message: PeerMessage): void {
    if (this.current !== 'open') return;
    this.sent.push(message);
    const frames = this.encoder.encode(JSON.stringify(message));
    const peer = this.peer;
    queueMicrotask(() => {
      for (const frame of frames) peer.receiveFrame(frame);
    });
  }

  /** Holds incoming frames until resume() (or drops them if the link closes first). */
  pauseIncoming(): void {
    this.held ??= [];
  }

  resumeIncoming(): void {
    const held = this.held ?? [];
    this.held = null;
    for (const frame of held) this.receiveFrame(frame);
  }

  onMessage(listener: (message: unknown) => void): () => void {
    return this.events.onMessage(listener);
  }

  onState(listener: (state: LinkState) => void): () => void {
    return this.events.onState(listener);
  }

  close(): void {
    if (this.current === 'closed') return;
    this.current = 'closed';
    this.held = null;
    this.events.state('closed');
    this.events.clear();
    const peer = this.peer;
    queueMicrotask(() => peer.close());
  }

  private receiveFrame(frame: string): void {
    if (this.current !== 'open') return;
    if (this.held) {
      this.held.push(frame);
      return;
    }
    const json = this.decoder.push(frame);
    if (json !== null) this.events.deliver(json);
  }
}

export function createLinkPair(kind: PeerLinkKind = 'direct', maxFrameBytes?: number): { guest: MemoryLink; host: MemoryLink } {
  const guest = new MemoryLink(kind, maxFrameBytes);
  const host = new MemoryLink(kind, maxFrameBytes);
  guest.peer = host;
  host.peer = guest;
  return { guest, host };
}
