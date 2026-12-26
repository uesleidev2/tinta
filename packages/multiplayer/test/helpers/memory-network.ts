import type { IceServerConfig, PeerId } from '@tinta/shared';
import { SessionError } from '../../src/errors.js';
import type { PeerLink } from '../../src/link.js';
import type { GuestTransport, HostTransport } from '../../src/transport.js';
import { createLinkPair, type MemoryLink } from './memory-link.js';

type LinkListener = (peerId: PeerId, link: PeerLink) => void;

/** Wires guest transports to host transports with in-memory link pairs. */
export class MemoryNetwork {
  private readonly hosts = new Map<PeerId, Set<LinkListener>>();
  private readonly links = new Map<PeerId, { guest: MemoryLink; host: MemoryLink }>();
  private readonly blocked = new Set<PeerId>();
  /** Small frames force chunking on every non-trivial message. */
  constructor(private readonly maxFrameBytes = 512) {}

  hostTransport(hostPeerId: PeerId): HostTransport {
    const listeners = new Set<LinkListener>();
    this.hosts.set(hostPeerId, listeners);
    return {
      onLink(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      setIceServers(_servers: IceServerConfig[]) {},
      close: () => {
        listeners.clear();
        this.hosts.delete(hostPeerId);
      },
    };
  }

  guestTransport(guestId: PeerId, hostPeerId: PeerId): GuestTransport {
    let closed = false;
    return {
      connect: async () => {
        if (closed) throw new SessionError('connection-failed', 'closed');
        this.links.get(guestId)?.guest.close();
        const listeners = this.hosts.get(hostPeerId);
        if (this.blocked.has(guestId) || !listeners) throw new SessionError('connection-failed', 'unreachable');
        const pair = createLinkPair('direct', this.maxFrameBytes);
        this.links.set(guestId, pair);
        for (const listener of [...listeners]) listener(guestId, pair.host);
        return pair.guest;
      },
      setIceServers() {},
      close: () => {
        closed = true;
        this.links.get(guestId)?.guest.close();
      },
    };
  }

  link(guestId: PeerId): { guest: MemoryLink; host: MemoryLink } {
    const pair = this.links.get(guestId);
    if (!pair) throw new Error(`no link for ${guestId}`);
    return pair;
  }

  drop(guestId: PeerId): void {
    this.links.get(guestId)?.guest.close();
  }

  block(guestId: PeerId, blocked = true): void {
    if (blocked) this.blocked.add(guestId);
    else this.blocked.delete(guestId);
  }
}
