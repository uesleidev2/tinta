import {
  CHAT_HISTORY_LIMIT,
  PARTICIPANT_COLORS,
  PROTOCOL_VERSION,
  createId,
  createLogger,
  isUnreliableMessage,
  parseGuestMessage,
  sanitizeChatText,
  sanitizeName,
  type Asset,
  type ChatMessage,
  type CommittedOp,
  type CursorState,
  type GuestMessage,
  type HostMessage,
  type IceServerConfig,
  type OpEnvelope,
  type Participant,
  type PeerId,
  type Preview,
  type RoomClosedReason,
} from '@tinta/shared';
import { Emitter } from './emitter.js';
import { SessionError } from './errors.js';
import type { LinkState, PeerLink } from './link.js';
import { reportedRtt, type PingMessage } from './ping.js';
import { Sequencer } from './sequencer.js';
import type { RoomMembership, SignalingClient } from './signaling-client.js';
import { createThrottle, type Throttle } from './throttle.js';
import { resolveTiming, type Timing } from './timing.js';
import type { HostTransport } from './transport.js';
import type { HostSession, HostSessionOptions, SessionCloseReason, SessionEvents, SessionState } from './types.js';

export interface HostSessionDeps {
  signaling: SignalingClient;
  createTransport(context: { iceServers: IceServerConfig[] }): HostTransport;
  timing?: Partial<Timing>;
}

/** Links are closed a moment after a final "closing" message so it can still be delivered. */
const LINGER_MS = 500;

interface GuestPeer {
  peerId: PeerId;
  link: PeerLink | null;
  linkOffs: Array<() => void>;
  /** pending: no hello on the current link; syncing: waiting for getSync; ready: welcomed. */
  phase: 'pending' | 'syncing' | 'ready';
  /** Reliable messages held while the guest's sync is being prepared, sent right after the welcome. */
  backlog: HostMessage[];
  syncToken: number;
  /** Set once the guest was first welcomed; kept across reconnects. */
  participant: Participant | null;
  graceTimer: ReturnType<typeof setTimeout> | null;
}

export async function startHostSession(options: HostSessionOptions, deps: HostSessionDeps): Promise<HostSession> {
  const name = sanitizeName(options.name) ?? 'Host';
  try {
    await deps.signaling.connect();
    const membership = await deps.signaling.createRoom({ name, peerId: options.selfId });
    return new HostSessionImpl(options, name, deps, membership, resolveTiming(deps.timing));
  } catch (error) {
    deps.signaling.close();
    if (error instanceof SessionError) throw error;
    throw new SessionError('connection-failed', error instanceof Error ? error.message : String(error));
  }
}

class HostSessionImpl implements HostSession {
  readonly role = 'host';
  readonly inviteCode: string;
  private readonly log = createLogger('multiplayer:host');
  private readonly events = new Emitter<SessionEvents>(this.log);
  private readonly state: SessionState;
  private readonly self: Participant;
  private readonly guests = new Map<PeerId, GuestPeer>();
  private readonly knownAssets = new Set<string>();
  private readonly sequencer: Sequencer;
  private readonly transport: HostTransport;
  private readonly cursor: Throttle<CursorState>;
  private readonly chat: ChatMessage[] = [];
  private cursorSeq = 0;
  private readonly offs: Array<() => void> = [];
  private readonly rttTimer: ReturnType<typeof setInterval>;
  private rttDirty = false;
  private closed = false;

  constructor(
    private readonly options: HostSessionOptions,
    name: string,
    private readonly deps: HostSessionDeps,
    membership: RoomMembership,
    private readonly timing: Timing,
  ) {
    this.inviteCode = membership.roomCode;
    this.self = { peerId: options.selfId, name, color: PARTICIPANT_COLORS[0], role: 'host', link: 'local', rttMs: null };
    this.state = {
      role: 'host',
      status: 'connected',
      roomCode: membership.roomCode,
      selfId: options.selfId,
      link: 'local',
      hostOnline: true,
      rttMs: null,
    };
    this.sequencer = new Sequencer({
      startSeq: options.startSeq,
      history: options.history,
      onCommit: (ops) => this.onCommit(ops),
      hasAsset: (id) => this.knownAssets.has(id) || options.documentProvider.getAsset(id) !== null,
    });
    this.cursor = createThrottle((cursor) => this.broadcast({ t: 'cursor', author: this.self.peerId, cursor }), timing.cursorIntervalMs);
    this.transport = deps.createTransport({ iceServers: membership.iceServers });
    const { signaling } = deps;
    this.offs.push(
      this.transport.onLink((peerId, link) => this.attachLink(peerId, link)),
      signaling.on('peer:joined', ({ peerId }) => this.log.debug('peer joined signaling', peerId)),
      signaling.on('peer:left', ({ peerId, reason }) => {
        this.log.info(`peer left (${reason})`, peerId);
        this.removeGuest(peerId);
      }),
      signaling.on('disconnected', () => this.setStatus('reconnecting')),
      signaling.on('resumed', (resumed) => {
        this.transport.setIceServers(resumed.iceServers);
        this.setStatus('connected');
      }),
      signaling.on('resume-failed', (error) => {
        this.log.warn('room lost on the signaling server', error.code);
        this.shutdown('connection-lost');
      }),
      signaling.on('room:closed', ({ reason }) => this.shutdown(reason)),
    );
    this.rttTimer = setInterval(() => {
      if (!this.rttDirty) return;
      this.rttDirty = false;
      this.publishParticipants();
    }, timing.rttBroadcastIntervalMs);
  }

  getState(): SessionState {
    return { ...this.state };
  }

  getParticipants(): Participant[] {
    return this.participantList();
  }

  on<E extends keyof SessionEvents>(event: E, listener: SessionEvents[E]): () => void {
    return this.events.on(event, listener);
  }

  submit(envelope: OpEnvelope): void {
    if (this.closed) return;
    const result = this.sequencer.submit(envelope, this.self.peerId);
    if (result.status === 'rejected') {
      this.log.warn('own op rejected', result.reason);
      if (result.opId) this.events.emit('reject', result.opId, result.reason);
    }
  }

  shareAsset(asset: Asset): void {
    if (this.closed) return;
    this.knownAssets.add(asset.id);
    this.broadcast({ t: 'asset', asset });
  }

  sendPreview(preview: Preview): void {
    if (this.closed) return;
    this.broadcast({ t: 'preview', author: this.self.peerId, preview });
  }

  sendCursor(cursor: CursorState): void {
    if (!this.closed) this.cursor.push({ ...cursor, seq: ++this.cursorSeq, t: Math.round(performance.now()) });
  }

  sendChat(text: string): ChatMessage | null {
    if (this.closed) return null;
    return this.postChat(this.self, createId(), text);
  }

  kick(peerId: PeerId): void {
    if (this.closed) return;
    const guest = this.guests.get(peerId);
    if (!guest) {
      this.log.warn('kick: unknown peer', peerId);
      return;
    }
    guest.link?.send({ t: 'closing', reason: 'kicked' }, true);
    this.deps.signaling.kick(peerId);
    this.removeGuest(peerId, true);
  }

  leave(): void {
    if (this.closed) return;
    for (const guest of this.guests.values()) guest.link?.send({ t: 'closing', reason: 'host-left' }, true);
    this.deps.signaling.leaveRoom();
    this.shutdown('left');
  }

  private onCommit(ops: CommittedOp[]): void {
    this.broadcast({ t: 'commit', ops });
    this.events.emit('commit', ops);
  }

  private attachLink(peerId: PeerId, link: PeerLink): void {
    if (this.closed) {
      link.close();
      return;
    }
    let guest = this.guests.get(peerId);
    if (!guest) {
      guest = { peerId, link: null, linkOffs: [], phase: 'pending', backlog: [], syncToken: 0, participant: null, graceTimer: null };
      this.guests.set(peerId, guest);
    }
    this.detachLink(guest);
    if (guest.graceTimer) clearTimeout(guest.graceTimer);
    guest.graceTimer = null;
    guest.link = link;
    const target = guest;
    guest.linkOffs = [
      link.onMessage((message) => this.onGuestMessage(target, link, message)),
      link.onState((state) => this.onLinkState(target, link, state)),
    ];
    this.log.info(`${link.kind} link from guest`, peerId);
  }

  private detachLink(guest: GuestPeer, linger = false): void {
    for (const off of guest.linkOffs) off();
    guest.linkOffs = [];
    const link = guest.link;
    guest.link = null;
    guest.phase = 'pending';
    guest.backlog = [];
    guest.syncToken++;
    if (!link) return;
    if (linger) setTimeout(() => link.close(), LINGER_MS);
    else link.close();
  }

  private onLinkState(guest: GuestPeer, link: PeerLink, state: LinkState): void {
    if (guest.link !== link) return;
    if (state === 'connecting') {
      guest.phase = 'pending';
      guest.backlog = [];
      guest.syncToken++;
    } else if (state === 'closed') {
      this.detachLink(guest);
      if (!guest.participant) {
        this.guests.delete(guest.peerId);
        return;
      }
      guest.graceTimer = setTimeout(() => {
        this.log.info('guest did not reconnect in time', guest.peerId);
        this.removeGuest(guest.peerId);
      }, this.timing.guestGraceMs);
    }
  }

  private onGuestMessage(guest: GuestPeer, link: PeerLink, raw: unknown): void {
    if (this.closed || guest.link !== link) return;
    const message = parseGuestMessage(raw);
    if (!message) {
      this.log.warn('dropping invalid guest message', guest.peerId);
      return;
    }
    if (message.t === 'hello') {
      void this.onHello(guest, link, message);
      return;
    }
    if (!guest.participant) {
      this.log.warn(`dropping "${message.t}" before hello`, guest.peerId);
      return;
    }
    switch (message.t) {
      case 'submit': {
        const result = this.sequencer.submit(message.envelope, guest.peerId);
        if (result.status === 'rejected') {
          this.log.warn(`rejected op from ${guest.peerId}`, result.reason);
          if (result.opId) this.sendTo(guest, { t: 'reject', opId: result.opId, reason: result.reason });
        } else if (result.status === 'duplicate') {
          this.log.debug('ignoring duplicate op', result.opId);
        }
        return;
      }
      case 'asset':
        this.knownAssets.add(message.asset.id);
        this.events.emit('asset', message.asset);
        this.broadcast({ t: 'asset', asset: message.asset }, guest.peerId);
        return;
      case 'preview':
        this.events.emit('preview', guest.peerId, message.preview);
        this.broadcast({ t: 'preview', author: guest.peerId, preview: message.preview }, guest.peerId);
        return;
      case 'cursor':
        this.events.emit('cursor', guest.peerId, message.cursor);
        this.broadcast({ t: 'cursor', author: guest.peerId, cursor: message.cursor }, guest.peerId);
        return;
      case 'chat':
        this.postChat(guest.participant, message.id, message.text, guest.peerId);
        return;
      case 'ping': {
        link.send({ t: 'pong', nonce: message.nonce, sentAt: message.sentAt }, false);
        const rtt = reportedRtt(message as PingMessage);
        if (rtt !== null && guest.participant.rttMs !== rtt) {
          guest.participant = { ...guest.participant, rttMs: rtt };
          this.rttDirty = true;
        }
        return;
      }
    }
  }

  private async onHello(guest: GuestPeer, link: PeerLink, hello: Extract<GuestMessage, { t: 'hello' }>): Promise<void> {
    if (hello.protocol !== PROTOCOL_VERSION) {
      this.log.warn(`guest speaks protocol ${hello.protocol}, closing link`, guest.peerId);
      link.close();
      return;
    }
    const token = ++guest.syncToken;
    guest.phase = 'syncing';
    guest.backlog = [];
    let sync;
    try {
      sync = await this.options.documentProvider.getSync({ docId: hello.docId, lastSeq: hello.lastSeq });
    } catch (error) {
      this.log.error('document provider failed to produce a sync', error);
      if (guest.link === link && guest.syncToken === token) link.close();
      return;
    }
    if (this.closed || guest.link !== link || guest.syncToken !== token || this.guests.get(guest.peerId) !== guest) return;

    const name = sanitizeName(hello.name) ?? 'Guest';
    guest.participant = guest.participant
      ? { ...guest.participant, name, link: link.kind }
      : { peerId: guest.peerId, name, color: this.pickColor(), role: 'guest', link: link.kind, rttMs: null };
    link.send({ t: 'welcome', you: { ...guest.participant }, participants: this.participantList(), sync, chat: [...this.chat] }, true);
    guest.phase = 'ready';
    const backlog = guest.backlog;
    guest.backlog = [];
    for (const message of backlog) link.send(message, true);
    this.publishParticipants();
  }

  /** Stamps, records and fans out a chat line. The sender (`except`) already shows its own copy. */
  private postChat(from: Participant, id: string, raw: string, except?: PeerId): ChatMessage | null {
    const text = sanitizeChatText(raw);
    if (!text || this.chat.some((m) => m.id === id)) return null;
    const message: ChatMessage = { id, author: from.peerId, name: from.name, color: from.color, text, at: Date.now() };
    this.chat.push(message);
    if (this.chat.length > CHAT_HISTORY_LIMIT) this.chat.splice(0, this.chat.length - CHAT_HISTORY_LIMIT);
    this.events.emit('chat', message, false);
    this.broadcast({ t: 'chat', message }, except);
    return message;
  }

  private sendTo(guest: GuestPeer, message: HostMessage): void {
    const link = guest.link;
    if (!link) return;
    const unreliable = isUnreliableMessage(message);
    if (guest.phase === 'ready') link.send(message, !unreliable);
    else if (guest.phase === 'syncing' && !unreliable) guest.backlog.push(message);
  }

  private broadcast(message: HostMessage, except?: PeerId): void {
    for (const guest of this.guests.values()) {
      if (guest.peerId !== except) this.sendTo(guest, message);
    }
  }

  private removeGuest(peerId: PeerId, linger = false): void {
    const guest = this.guests.get(peerId);
    if (!guest) return;
    if (guest.graceTimer) clearTimeout(guest.graceTimer);
    guest.graceTimer = null;
    this.detachLink(guest, linger);
    this.guests.delete(peerId);
    if (guest.participant) this.publishParticipants();
  }

  private pickColor(): string {
    const used = new Set<string>([this.self.color]);
    for (const guest of this.guests.values()) if (guest.participant) used.add(guest.participant.color);
    const free = PARTICIPANT_COLORS.find((color) => !used.has(color));
    return free ?? PARTICIPANT_COLORS[used.size % PARTICIPANT_COLORS.length]!;
  }

  private participantList(): Participant[] {
    const list: Participant[] = [{ ...this.self }];
    for (const guest of this.guests.values()) if (guest.participant) list.push({ ...guest.participant });
    return list;
  }

  private publishParticipants(): void {
    if (this.closed) return;
    const participants = this.participantList();
    this.broadcast({ t: 'participants', participants });
    this.events.emit('participants', participants);
  }

  private setStatus(status: SessionState['status']): void {
    if (this.closed || this.state.status === status) return;
    this.state.status = status;
    this.events.emit('state', { ...this.state });
  }

  private shutdown(reason: SessionCloseReason | RoomClosedReason): void {
    if (this.closed) return;
    if (reason !== 'left') {
      for (const guest of this.guests.values()) guest.link?.send({ t: 'closing', reason: 'host-left' }, true);
    }
    this.closed = true;
    this.sequencer.dispose();
    clearInterval(this.rttTimer);
    this.cursor.cancel();
    for (const off of this.offs) off();
    for (const guest of this.guests.values()) {
      if (guest.graceTimer) clearTimeout(guest.graceTimer);
      this.detachLink(guest, true);
    }
    this.guests.clear();
    const transport = this.transport;
    setTimeout(() => transport.close(), LINGER_MS);
    this.deps.signaling.close();
    this.state.status = 'closed';
    this.events.emit('state', { ...this.state });
    this.events.emit('closed', reason);
    this.events.clear();
  }
}
