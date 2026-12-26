import {
  PROTOCOL_VERSION,
  createId,
  createLogger,
  opAsset,
  parseHostMessage,
  sanitizeChatText,
  sanitizeName,
  type Asset,
  type AssetId,
  type ChatMessage,
  type CommittedOp,
  type CursorState,
  type HostMessage,
  type IceServerConfig,
  type OpEnvelope,
  type OpId,
  type Participant,
  type PeerId,
  type Preview,
  type SyncPayload,
} from '@tinta/shared';
import { Emitter } from './emitter.js';
import { SessionError, type SessionErrorCode } from './errors.js';
import type { LinkState, PeerLink } from './link.js';
import type { PingMessage } from './ping.js';
import type { SignalingClient } from './signaling-client.js';
import { createThrottle, type Throttle } from './throttle.js';
import { resolveTiming, type Timing } from './timing.js';
import type { GuestTransport } from './transport.js';
import type { GuestSession, GuestSessionOptions, SessionCloseReason, SessionEvents, SessionState } from './types.js';

export interface GuestSessionDeps {
  signaling: SignalingClient;
  createTransport(context: { hostPeerId: PeerId; iceServers: IceServerConfig[] }): GuestTransport;
  timing?: Partial<Timing>;
}

type Phase = 'joining' | 'connected' | 'reconnecting' | 'closed';
type Timer = ReturnType<typeof setTimeout>;

function asSessionError(error: unknown): SessionError {
  if (error instanceof SessionError) return error;
  return new SessionError('connection-failed', error instanceof Error ? error.message : String(error));
}

function joinErrorCode(reason: SessionCloseReason): SessionErrorCode {
  switch (reason) {
    case 'connection-lost':
      return 'connection-failed';
    case 'not-found':
    case 'full':
    case 'protocol-mismatch':
      return reason;
    default:
      return 'closed';
  }
}

export async function startGuestSession(options: GuestSessionOptions, deps: GuestSessionDeps): Promise<GuestSession> {
  const name = sanitizeName(options.name) ?? 'Guest';
  const { signaling } = deps;
  let membership;
  try {
    await signaling.connect();
    membership = await signaling.joinRoom({ roomCode: options.roomCode, name, peerId: options.selfId });
  } catch (error) {
    signaling.close();
    throw asSessionError(error);
  }
  return new GuestSessionImpl(options, name, deps, resolveTiming(deps.timing)).start(membership.roomCode, membership.hostPeerId, membership.iceServers);
}

class GuestSessionImpl implements GuestSession {
  readonly role = 'guest';
  private readonly log = createLogger('multiplayer:guest');
  private readonly events = new Emitter<SessionEvents>(this.log);
  private readonly state: SessionState;
  private readonly outbox = new Map<OpId, OpEnvelope>();
  private readonly sharedAssets = new Map<AssetId, Asset>();
  private readonly cursor: Throttle<CursorState>;
  private readonly chatSeen = new Set<string>();
  private cursorSeq = 0;
  private readonly signalingOffs: Array<() => void> = [];
  private phase: Phase = 'joining';
  private initial: SyncPayload | null = null;
  private participants: Participant[] = [];
  private gate: 'joining' | 'flushing' | 'open' = 'joining';
  private buffered: Array<() => void> = [];
  private join: { resolve: (session: GuestSession) => void; reject: (error: SessionError) => void } | null = null;
  private transport: GuestTransport | null = null;
  private link: PeerLink | null = null;
  private linkOffs: Array<() => void> = [];
  private awaitingWelcome = false;
  private resyncing = false;
  private docId: string | null = null;
  private lastSeq: number | null = null;
  private attempt = 0;
  private attemptToken = 0;
  private deadline = 0;
  private welcomeTimer: Timer | null = null;
  private retryTimer: Timer | null = null;
  private deadlineTimer: Timer | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pingNonce = 0;

  constructor(
    private readonly options: GuestSessionOptions,
    private readonly name: string,
    private readonly deps: GuestSessionDeps,
    private readonly timing: Timing,
  ) {
    this.state = {
      role: 'guest',
      status: 'connecting',
      roomCode: options.roomCode,
      selfId: options.selfId,
      link: 'relay',
      hostOnline: true,
      rttMs: null,
    };
    this.cursor = createThrottle((cursor) => {
      if (this.canSend()) this.link!.send({ t: 'cursor', cursor }, false);
    }, timing.cursorIntervalMs);
  }

  get initialSync(): SyncPayload {
    if (!this.initial) throw new Error('initialSync read before the session was welcomed');
    return this.initial;
  }

  start(roomCode: string, hostPeerId: PeerId, iceServers: IceServerConfig[]): Promise<GuestSession> {
    this.state.roomCode = roomCode;
    const { signaling } = this.deps;
    this.signalingOffs.push(
      signaling.on('host:status', ({ online }) => this.onHostStatus(online)),
      signaling.on('room:closed', ({ reason }) => this.close(reason)),
      signaling.on('room:kicked', () => this.close('kicked')),
      signaling.on('resumed', (membership) => this.transport?.setIceServers(membership.iceServers)),
      signaling.on('resume-failed', (error) => {
        this.log.warn('could not resume room membership', error.code);
        this.close('connection-lost');
      }),
      signaling.on('disconnected', () => this.log.info('signaling disconnected')),
    );
    this.transport = this.deps.createTransport({ hostPeerId, iceServers });
    return new Promise((resolve, reject) => {
      this.join = { resolve, reject };
      this.startDeadline(this.timing.joinTimeoutMs);
      this.tryConnect();
    });
  }

  getState(): SessionState {
    return { ...this.state };
  }

  getParticipants(): Participant[] {
    return this.participants.map((p) => ({ ...p }));
  }

  on<E extends keyof SessionEvents>(event: E, listener: SessionEvents[E]): () => void {
    return this.events.on(event, listener);
  }

  submit(envelope: OpEnvelope): void {
    if (this.phase === 'closed') return;
    const own: OpEnvelope = { ...envelope, author: this.options.selfId };
    this.outbox.set(own.id, own);
    if (this.canSend()) this.link!.send({ t: 'submit', envelope: own }, true);
  }

  shareAsset(asset: Asset): void {
    if (this.phase === 'closed') return;
    this.sharedAssets.set(asset.id, asset);
    if (this.canSend()) this.link!.send({ t: 'asset', asset }, true);
  }

  sendPreview(preview: Preview): void {
    if (this.canSend()) this.link!.send({ t: 'preview', preview }, true);
  }

  sendCursor(cursor: CursorState): void {
    if (this.phase !== 'closed') this.cursor.push({ ...cursor, seq: ++this.cursorSeq, t: Math.round(performance.now()) });
  }

  sendChat(raw: string): ChatMessage | null {
    const text = sanitizeChatText(raw);
    if (!text || !this.canSend()) return null;
    const id = createId();
    const self = this.participants.find((p) => p.peerId === this.options.selfId);
    const message: ChatMessage = { id, author: this.options.selfId, name: self?.name ?? this.name, color: self?.color ?? '#666666', text, at: Date.now() };
    this.chatSeen.add(id);
    this.link!.send({ t: 'chat', id, text }, true);
    this.emit('chat', message, false);
    return message;
  }

  private receiveChat(message: ChatMessage, replay: boolean): void {
    if (this.chatSeen.has(message.id)) return;
    this.chatSeen.add(message.id);
    this.emit('chat', message, replay);
  }

  kick(): void {
    this.log.warn('kick is host only');
  }

  leave(): void {
    if (this.phase === 'closed') return;
    this.deps.signaling.leaveRoom();
    this.close('left');
  }

  private canSend(): boolean {
    return this.phase === 'connected' && this.link?.state === 'open' && !this.awaitingWelcome && !this.resyncing;
  }

  private emit<K extends keyof SessionEvents>(event: K, ...args: Parameters<SessionEvents[K]>): void {
    if (this.gate === 'open') {
      this.events.emit(event, ...args);
      return;
    }
    // Before resolution, state/participants/sync are visible through getState(), getParticipants() and initialSync.
    if (this.gate === 'joining' && (event === 'state' || event === 'participants' || event === 'sync')) return;
    this.buffered.push(() => this.events.emit(event, ...args));
  }

  /** Delivers events that arrived with or right after the welcome once the app attached its listeners. */
  private openGate(): void {
    this.gate = 'flushing';
    setTimeout(() => {
      while (this.buffered.length > 0) this.buffered.shift()!();
      this.gate = 'open';
      if (this.phase === 'closed') this.events.clear();
    }, 0);
  }

  private emitState(): void {
    this.emit('state', { ...this.state });
  }

  private startDeadline(ms: number): void {
    this.clearDeadline();
    this.deadline = Date.now() + ms;
    this.attempt = 0;
    this.deadlineTimer = setTimeout(() => {
      this.deadlineTimer = null;
      this.log.warn(this.phase === 'joining' ? 'join timed out' : 'could not reconnect to the host');
      this.close('connection-lost');
    }, ms);
  }

  private clearDeadline(): void {
    if (this.deadlineTimer) clearTimeout(this.deadlineTimer);
    this.deadlineTimer = null;
  }

  private tryConnect(): void {
    const token = ++this.attemptToken;
    const transport = this.transport;
    if (!transport) return;
    transport.connect().then(
      (link) => {
        if (token !== this.attemptToken || this.phase === 'closed') {
          link.close();
          return;
        }
        this.attachLink(link);
      },
      (error: unknown) => {
        if (token !== this.attemptToken || this.phase === 'closed') return;
        this.log.info('link attempt failed', asSessionError(error).message);
        this.scheduleRetry();
      },
    );
  }

  private scheduleRetry(): void {
    if (this.phase === 'closed') return;
    const remaining = this.deadline - Date.now();
    if (remaining <= 0) {
      this.close('connection-lost');
      return;
    }
    const delay = Math.min(this.timing.reconnectBaseDelayMs * 2 ** this.attempt, this.timing.reconnectMaxDelayMs, remaining);
    this.attempt++;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.tryConnect();
    }, delay);
  }

  private attachLink(link: PeerLink): void {
    this.link = link;
    this.linkOffs = [link.onMessage((message) => this.onMessage(link, message)), link.onState((state) => this.onLinkState(link, state))];
    this.state.link = link.kind;
    this.sendHello();
  }

  private detachLink(): void {
    for (const off of this.linkOffs) off();
    this.linkOffs = [];
    this.clearWelcomeTimer();
    this.awaitingWelcome = false;
    const link = this.link;
    this.link = null;
    link?.close();
  }

  private sendHello(): void {
    const link = this.link;
    if (!link) return;
    link.send({ t: 'hello', protocol: PROTOCOL_VERSION, name: this.name, docId: this.docId, lastSeq: this.lastSeq }, true);
    this.awaitingWelcome = true;
    this.clearWelcomeTimer();
    this.welcomeTimer = setTimeout(() => {
      this.welcomeTimer = null;
      if (this.link !== link) return;
      this.log.warn('no welcome from host');
      link.close();
    }, this.timing.welcomeTimeoutMs);
  }

  private clearWelcomeTimer(): void {
    if (this.welcomeTimer) clearTimeout(this.welcomeTimer);
    this.welcomeTimer = null;
  }

  private onLinkState(link: PeerLink, state: LinkState): void {
    if (link !== this.link || this.phase === 'closed') return;
    if (state === 'connecting') {
      if (this.phase === 'connected') this.enterReconnecting();
    } else if (state === 'open') {
      this.sendHello();
    } else {
      this.detachLink();
      if (this.phase === 'connected') this.enterReconnecting();
      this.scheduleRetry();
    }
  }

  private enterReconnecting(): void {
    this.phase = 'reconnecting';
    this.resyncing = false;
    this.startDeadline(this.timing.reconnectWindowMs);
    this.state.status = 'reconnecting';
    this.emitState();
  }

  private onHostStatus(online: boolean): void {
    if (this.state.hostOnline !== online) {
      this.state.hostOnline = online;
      this.emitState();
    }
    // A relay link cannot work while the host is off signaling; a direct link keeps going on its own.
    if (!online && this.link?.kind === 'relay') this.link.close();
  }

  private onMessage(link: PeerLink, raw: unknown): void {
    if (link !== this.link || this.phase === 'closed') return;
    const message = parseHostMessage(raw);
    if (!message) {
      this.log.warn('dropping invalid host message');
      return;
    }
    this.handle(link, message);
  }

  private handle(link: PeerLink, message: HostMessage): void {
    switch (message.t) {
      case 'welcome':
        this.onWelcome(link, message);
        return;
      case 'commit':
        this.onCommit(message.ops);
        return;
      case 'reject':
        this.outbox.delete(message.opId);
        this.pruneAssets();
        this.emit('reject', message.opId, message.reason);
        return;
      case 'asset':
        this.emit('asset', message.asset);
        return;
      case 'preview':
        this.emit('preview', message.author, message.preview);
        return;
      case 'cursor':
        this.emit('cursor', message.author, message.cursor);
        return;
      case 'chat':
        this.receiveChat(message.message, false);
        return;
      case 'participants':
        this.participants = message.participants;
        this.emit('participants', this.getParticipants());
        return;
      case 'pong': {
        const rtt = Math.max(0, Math.round(performance.now() - message.sentAt));
        if (this.state.rttMs !== rtt) {
          this.state.rttMs = rtt;
          this.emitState();
        }
        return;
      }
      case 'closing':
        this.close(message.reason === 'kicked' ? 'kicked' : 'host-left');
        return;
    }
  }

  private onWelcome(link: PeerLink, welcome: Extract<HostMessage, { t: 'welcome' }>): void {
    this.clearWelcomeTimer();
    this.awaitingWelcome = false;
    this.resyncing = false;
    this.participants = welcome.participants;
    this.applySync(welcome.sync);
    for (const message of welcome.chat ?? []) this.receiveChat(message, true);
    this.state.link = link.kind;
    this.state.status = 'connected';
    this.clearDeadline();
    if (this.phase === 'joining') {
      this.phase = 'connected';
      this.initial = welcome.sync;
      this.startPing();
      const join = this.join;
      this.join = null;
      join?.resolve(this);
      this.openGate();
      return;
    }
    this.phase = 'connected';
    this.emit('sync', welcome.sync);
    this.emit('participants', this.getParticipants());
    this.emitState();
    this.resubmitOutbox();
  }

  /** Tracks the document position and drops outbox entries the sync shows as committed. */
  private applySync(sync: SyncPayload): void {
    const committed = sync.type === 'full' ? sync.snapshot.history : sync.ops;
    if (sync.type === 'full') {
      this.docId = sync.snapshot.docId;
      this.lastSeq = sync.snapshot.seq;
    } else {
      this.docId = sync.docId;
      const last = sync.ops[sync.ops.length - 1];
      if (last) this.lastSeq = Math.max(this.lastSeq ?? 0, last.seq);
    }
    for (const op of committed) this.outbox.delete(op.id);
    this.pruneAssets();
  }

  private resubmitOutbox(): void {
    const link = this.link;
    if (!link || this.outbox.size === 0) return;
    this.log.info(`resubmitting ${this.outbox.size} unacknowledged op(s)`);
    for (const envelope of this.outbox.values()) {
      const assetId = opAsset(envelope.op);
      if (assetId) {
        const asset = this.sharedAssets.get(assetId);
        if (asset) link.send({ t: 'asset', asset }, true);
      }
      link.send({ t: 'submit', envelope }, true);
    }
  }

  private onCommit(ops: CommittedOp[]): void {
    if (this.awaitingWelcome || this.resyncing || this.lastSeq === null) return;
    const accepted: CommittedOp[] = [];
    let gap = false;
    for (const op of ops) {
      if (op.seq <= this.lastSeq) continue;
      if (op.seq !== this.lastSeq + 1) {
        this.log.warn(`commit gap: expected seq ${this.lastSeq + 1}, got ${op.seq}; resyncing`);
        gap = true;
        break;
      }
      accepted.push(op);
      this.lastSeq = op.seq;
      if (op.author === this.options.selfId) this.outbox.delete(op.id);
    }
    if (accepted.length > 0) {
      this.pruneAssets();
      this.emit('commit', accepted);
    }
    if (gap) {
      this.resyncing = true;
      this.sendHello();
    }
  }

  private pruneAssets(): void {
    if (this.sharedAssets.size === 0) return;
    const referenced = new Set<string>();
    for (const { op } of this.outbox.values()) {
      const asset = opAsset(op);
      if (asset) referenced.add(asset);
    }
    for (const id of [...this.sharedAssets.keys()]) if (!referenced.has(id)) this.sharedAssets.delete(id);
  }

  private startPing(): void {
    this.pingTimer = setInterval(() => {
      if (!this.canSend()) return;
      const ping: PingMessage = { t: 'ping', nonce: ++this.pingNonce, sentAt: performance.now(), rttMs: this.state.rttMs };
      this.link!.send(ping, false);
    }, this.timing.pingIntervalMs);
  }

  private close(reason: SessionCloseReason): void {
    if (this.phase === 'closed') return;
    const wasJoining = this.phase === 'joining';
    this.phase = 'closed';
    this.attemptToken++;
    this.clearDeadline();
    this.clearWelcomeTimer();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    this.cursor.cancel();
    this.detachLink();
    this.transport?.close();
    for (const off of this.signalingOffs) off();
    this.deps.signaling.close();
    this.state.status = 'closed';
    if (wasJoining) {
      this.log.warn(`join failed: ${reason}`);
      const join = this.join;
      this.join = null;
      this.buffered = [];
      this.events.clear();
      join?.reject(new SessionError(joinErrorCode(reason), reason));
      return;
    }
    this.log.info(`session closed: ${reason}`);
    this.emitState();
    this.emit('closed', reason);
    if (this.gate === 'open') this.events.clear();
  }
}
