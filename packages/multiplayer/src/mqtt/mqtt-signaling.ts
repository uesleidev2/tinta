import {
  MAX_PARTICIPANTS,
  PROTOCOL_VERSION,
  createId,
  createLogger,
  createRoomCode,
  normalizeRoomCode,
  type CreateRoomRequest,
  type IceServerConfig,
  type JoinRoomRequest,
  type Logger,
  type PeerId,
  type RoomClosedReason,
  type SignalPayload,
  type SignalingErrorCode,
} from '@tinta/shared';
import { Emitter } from '../emitter.js';
import { SessionError } from '../errors.js';
import { utf8Length } from '../framing.js';
import { isSignalPayload } from '../signal-payload.js';
import type { RoomInfo, RoomMembership, SignalingClient, SignalingEvents } from '../signaling-client.js';
import { BatchError, decodeBatch, encodeRecord, type WireHeader, type WireKind, type WireRecord } from './batch.js';
import { MqttConnection, type BrokerTransport } from './connection.js';
import { CryptoUnavailableError, deriveRoomSecrets, KDF_ITERATIONS, open, randomHex, seal, type RoomSecrets } from './crypto.js';
import { OrderedInbox } from './inbox.js';
import type { Bytes } from './packets.js';
import { BrokerPool } from './pool.js';

export interface MqttBrokerConfig {
  /** MQTT-over-WebSocket URL, e.g. "wss://broker.hivemq.com:8884/mqtt". */
  url: string;
  /** Publishes per second the broker tolerates (public brokers drop above their limit). */
  messagesPerSecond?: number;
  burst?: number;
}

/** Free public brokers, used together; any of them may be down. */
export const DEFAULT_MQTT_BROKERS: MqttBrokerConfig[] = [
  { url: 'wss://broker.emqx.io:8084/mqtt', messagesPerSecond: 8, burst: 8 },
  { url: 'wss://broker.hivemq.com:8884/mqtt', messagesPerSecond: 50, burst: 50 },
  { url: 'wss://test.mosquitto.org:8081/mqtt', messagesPerSecond: 20, burst: 20 },
];

export const PUBLIC_STUN_SERVERS: IceServerConfig[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];

export interface MqttTiming {
  /** Until the first broker connects. */
  connectTimeoutMs: number;
  /** After the first broker connects, how long to wait for the others before going ahead. */
  settleMs: number;
  /** A peek/join without any host answer within this means the room does not exist. */
  requestTimeoutMs: number;
  /** Unanswered requests are sent again at this interval (QoS 0 may lose them). */
  requestRetryMs: number;
  resumeTimeoutMs: number;
  /** Host presence and guest pings. */
  heartbeatMs: number;
  /** Guest: host silent this long is reported offline. */
  hostOfflineMs: number;
  /** Guest: host silent this long closes the room ("host-timeout"). */
  hostGraceMs: number;
  /** Host: guest silent this long has left ("timeout"). */
  guestGraceMs: number;
  /** Messages to one topic sent within this window share a publish. */
  flushDelayMs: number;
  gapTimeoutMs: number;
  /** close() keeps the sockets this long so final notices reach the brokers. */
  closeFlushMs: number;
}

export const DEFAULT_MQTT_TIMING: MqttTiming = {
  connectTimeoutMs: 10_000,
  settleMs: 1_500,
  requestTimeoutMs: 7_000,
  requestRetryMs: 1_500,
  resumeTimeoutMs: 10_000,
  heartbeatMs: 4_000,
  hostOfflineMs: 15_000,
  hostGraceMs: 60_000,
  guestGraceMs: 60_000,
  flushDelayMs: 20,
  gapTimeoutMs: 2_000,
  closeFlushMs: 250,
};

export interface MqttSignalingOptions {
  brokers?: MqttBrokerConfig[];
  /** Builds the transport of one broker; MQTT over WebSocket by default (tests pass an in-memory broker). */
  createTransport?: (broker: MqttBrokerConfig, log: Logger) => BrokerTransport;
  iceServers?: IceServerConfig[];
  timing?: Partial<MqttTiming>;
  kdfIterations?: number;
  topicPrefix?: string;
  capacity?: number;
}

/** Plaintext budget of one publish. Relay frames (48 KiB) always fit; brokers accept far larger messages. */
const MAX_BATCH_BYTES = 64 * 1024;
/** New batches wait while even the fastest broker still has this much queued, so control traffic stays snappy. */
const MAX_BACKLOG_BYTES = 192 * 1024;
const BACKLOG_POLL_MS = 30;
/** A heartbeat is answered right away (not on a throttled background timer) unless one went out this recently. */
const ANSWER_GAP_MS = 1_500;
const RESPONSE_CACHE_MS = 60_000;
const DEFAULT_PREFIX = 'tinta/1';
const TAG_RE = /^[0-9a-f]{16}$/;

interface Outgoing {
  key: CryptoKey;
  records: Array<{ k: WireKind; fields: Record<string, unknown>; body: string }>;
  urgent: boolean;
}

interface Member {
  peerId: PeerId;
  name: string;
  inbox: string;
  resumeToken: string;
  lastSeen: number;
  lastPresence: number;
}

interface HostRole {
  kind: 'host';
  secrets: RoomSecrets;
  topic: string;
  members: Map<PeerId, Member>;
  responses: Map<string, { at: number; topic: string; kind: WireKind; fields: Record<string, unknown> }>;
}

interface GuestRole {
  kind: 'guest';
  secrets: RoomSecrets;
  hostTopic: string;
  inbox: string;
  tag: string;
  hostLastSeen: number;
  hostOffline: boolean;
  lastPing: number;
}

interface PendingRequest {
  resolve: (record: WireRecord) => void;
  reject: (error: SessionError) => void;
  timers: Array<ReturnType<typeof setTimeout>>;
}

const CLOSE_REASONS: RoomClosedReason[] = ['host-left', 'host-timeout', 'expired'];
const ERROR_CODES: SignalingErrorCode[] = ['invalid-request', 'protocol-mismatch', 'not-found', 'full', 'closed', 'not-in-room', 'rate-limited', 'resume-failed'];

function str(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;
}

export function createMqttSignaling(options: MqttSignalingOptions = {}): SignalingClient {
  return new MqttSignaling(options);
}

/**
 * Signaling over public MQTT brokers, with no server of ours. The host's client is the room authority: it
 * answers peeks and joins on the room's host topic (no answer means no such room), enforces capacity and
 * kicks, and sends presence to each guest; guests ping it. Topics and the AES-GCM key derive from the room
 * code, so brokers only see an opaque topic id and ciphertext.
 */
class MqttSignaling implements SignalingClient {
  private readonly log = createLogger('multiplayer:mqtt');
  private readonly events = new Emitter<SignalingEvents>(this.log);
  private readonly timing: MqttTiming;
  private readonly pool: BrokerPool;
  private readonly inbox: OrderedInbox;
  private readonly stream = randomHex(8);
  private readonly prefix: string;
  private readonly capacity: number;
  private readonly iceServers: IceServerConfig[];
  private readonly kdfIterations: number;
  private readonly secrets = new Map<string, Promise<RoomSecrets>>();
  private readonly keys = new Map<string, CryptoKey>();
  private readonly outgoing = new Map<string, Outgoing>();
  private readonly seqs = new Map<string, number>();
  private readonly pending = new Map<string, PendingRequest>();
  private role: HostRole | GuestRole | null = null;
  private membership: RoomMembership | null = null;
  private suspended = false;
  private resuming = false;
  private started = false;
  private closed = false;
  private flushing = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;

  constructor(options: MqttSignalingOptions) {
    this.timing = { ...DEFAULT_MQTT_TIMING, ...options.timing };
    this.prefix = options.topicPrefix ?? DEFAULT_PREFIX;
    this.capacity = options.capacity ?? MAX_PARTICIPANTS;
    this.iceServers = options.iceServers ?? PUBLIC_STUN_SERVERS;
    this.kdfIterations = options.kdfIterations ?? KDF_ITERATIONS;
    const brokers = options.brokers && options.brokers.length > 0 ? options.brokers : DEFAULT_MQTT_BROKERS;
    const build = options.createTransport ?? ((broker: MqttBrokerConfig, log: Logger) => new MqttConnection({ url: broker.url, log }));
    this.pool = new BrokerPool({
      log: this.log.child('pool'),
      transports: brokers.map((broker) => ({
        transport: build(broker, this.log.child('broker')),
        limits: { messagesPerSecond: broker.messagesPerSecond ?? 20, burst: broker.burst ?? broker.messagesPerSecond ?? 20 },
      })),
    });
    this.inbox = new OrderedInbox({ gapTimeoutMs: this.timing.gapTimeoutMs }, (topic, record) => this.dispatch(topic, record));
    this.pool.onMessage((topic, payload) => void this.receive(topic, payload));
    this.pool.onState((up) => this.onPoolState(up));
  }

  get ready(): boolean {
    return !this.closed && this.pool.open && !this.resuming;
  }

  async connect(): Promise<void> {
    if (this.closed) throw new SessionError('connection-failed', 'signaling closed');
    if (!globalThis.crypto?.subtle) throw new SessionError('connection-failed', 'end-to-end encryption needs an https:// or localhost page');
    if (!this.started) {
      this.started = true;
      this.pool.start();
    }
    if (!this.pool.open) {
      const up = await this.waitFor(() => this.pool.open, this.timing.connectTimeoutMs);
      if (!up) throw new SessionError('connection-failed', 'no MQTT broker reachable');
    }
    await this.waitFor(() => this.pool.openCount === this.pool.size, this.timing.settleMs);
  }

  async createRoom(request: Omit<CreateRoomRequest, 'protocol'>): Promise<RoomMembership> {
    this.leaveRoom();
    const roomCode = createRoomCode();
    const secrets = await this.roomSecrets(roomCode);
    const topic = `${this.prefix}/${secrets.topicId}/h`;
    this.listen(topic, secrets.key);
    this.role = { kind: 'host', secrets, topic, members: new Map(), responses: new Map() };
    this.membership = {
      roomCode,
      peerId: request.peerId,
      resumeToken: createId(32),
      iceServers: this.iceServers,
      hostPeerId: request.peerId,
      hostName: request.name,
    };
    this.startHeartbeat();
    this.log.info('room created', roomCode);
    return this.membership;
  }

  async joinRoom(request: Omit<JoinRoomRequest, 'protocol'>): Promise<RoomMembership> {
    const roomCode = normalizeRoomCode(request.roomCode);
    if (!roomCode) throw new SessionError('not-found', 'malformed room code');
    this.leaveRoom();
    const secrets = await this.roomSecrets(roomCode);
    const hostTopic = `${this.prefix}/${secrets.topicId}/h`;
    const tag = randomHex(8);
    const inbox = `${this.prefix}/${secrets.topicId}/${tag}`;
    this.listen(inbox, secrets.key);
    let answer: WireRecord;
    try {
      answer = await this.request(hostTopic, secrets.key, 'join', request.peerId, { r: tag, protocol: PROTOCOL_VERSION, name: request.name }, this.timing.requestTimeoutMs, 'not-found');
    } catch (error) {
      this.unlisten(inbox);
      throw error;
    }
    const h = answer.header;
    const hostPeerId = str(h.f, 64);
    const resumeToken = str(h.token, 128);
    if (!hostPeerId || !resumeToken) {
      this.unlisten(inbox);
      throw new SessionError('invalid-request', 'malformed join answer');
    }
    this.role = { kind: 'guest', secrets, hostTopic, inbox, tag, hostLastSeen: Date.now(), hostOffline: false, lastPing: Date.now() };
    this.membership = {
      roomCode,
      peerId: request.peerId,
      resumeToken,
      iceServers: this.iceServers,
      hostPeerId,
      hostName: str(h.hostName, 128) ?? 'Host',
    };
    this.startHeartbeat();
    this.log.info('joined room', roomCode);
    return this.membership;
  }

  async peekRoom(roomCode: string): Promise<RoomInfo> {
    const code = normalizeRoomCode(roomCode);
    if (!code) throw new SessionError('not-found', 'malformed room code');
    const secrets = await this.roomSecrets(code);
    const tag = randomHex(8);
    const inbox = `${this.prefix}/${secrets.topicId}/${tag}`;
    this.listen(inbox, secrets.key);
    try {
      const answer = await this.request(`${this.prefix}/${secrets.topicId}/h`, secrets.key, 'peek', `peek-${tag}`, { r: tag }, this.timing.requestTimeoutMs, 'not-found');
      const h = answer.header;
      return {
        hostName: str(h.hostName, 128) ?? 'Host',
        participantCount: typeof h.count === 'number' ? h.count : 1,
        capacity: typeof h.capacity === 'number' ? h.capacity : this.capacity,
      };
    } finally {
      this.unlisten(inbox);
    }
  }

  leaveRoom(): void {
    const role = this.role;
    const membership = this.membership;
    this.stopHeartbeat();
    this.role = null;
    this.membership = null;
    this.suspended = false;
    this.resuming = false;
    if (!role || !membership) return;
    if (role.kind === 'host') {
      for (const member of role.members.values()) this.send(member.inbox, role.secrets.key, 'closed', membership.peerId, { reason: 'host-left' }, '', true);
      this.unlisten(role.topic);
    } else {
      this.send(role.hostTopic, role.secrets.key, 'leave', membership.peerId, {}, '', true);
      this.unlisten(role.inbox);
    }
  }

  kick(peerId: PeerId): void {
    const role = this.role;
    if (!this.ready || role?.kind !== 'host' || !this.membership) return;
    const member = role.members.get(peerId);
    if (!member) return;
    this.send(member.inbox, role.secrets.key, 'kicked', this.membership.peerId, {});
    role.members.delete(peerId);
    this.events.emit('peer:left', { peerId, reason: 'kicked' });
  }

  signal(to: PeerId, payload: SignalPayload): void {
    const target = this.ready ? this.route(to) : null;
    if (target) this.send(target.topic, target.key, 'signal', this.membership!.peerId, { payload });
    else this.log.debug('signal dropped while not ready');
  }

  relay(to: PeerId, data: string): void {
    const target = this.ready ? this.route(to) : null;
    if (target) this.send(target.topic, target.key, 'relay', this.membership!.peerId, {}, data);
  }

  on<K extends keyof SignalingEvents>(event: K, listener: SignalingEvents[K]): () => void {
    return this.events.on(event, listener);
  }

  close(): void {
    if (this.closed) return;
    this.leaveRoom();
    this.closed = true;
    this.events.clear();
    for (const request of this.pending.values()) request.timers.forEach(clearTimeout);
    this.pending.clear();
    this.inbox.close();
    const finish = (): void => {
      if (this.flushTimer) clearTimeout(this.flushTimer);
      this.flushTimer = null;
      this.pool.close();
    };
    if (this.outgoing.size > 0 || this.flushing) setTimeout(finish, this.timing.closeFlushMs);
    else finish();
  }

  private route(to: PeerId): { topic: string; key: CryptoKey } | null {
    const role = this.role;
    if (!role || !this.membership) return null;
    if (role.kind === 'guest') return to === this.membership.hostPeerId ? { topic: role.hostTopic, key: role.secrets.key } : null;
    const member = role.members.get(to);
    return member ? { topic: member.inbox, key: role.secrets.key } : null;
  }

  private roomSecrets(roomCode: string): Promise<RoomSecrets> {
    let secrets = this.secrets.get(roomCode);
    if (!secrets) {
      secrets = deriveRoomSecrets(roomCode, this.kdfIterations).catch((error: unknown) => {
        this.secrets.delete(roomCode);
        if (error instanceof CryptoUnavailableError) throw new SessionError('connection-failed', error.message);
        throw error;
      });
      this.secrets.set(roomCode, secrets);
    }
    return secrets;
  }

  private listen(topic: string, key: CryptoKey): void {
    this.keys.set(topic, key);
    this.pool.subscribe(topic);
  }

  private unlisten(topic: string): void {
    this.keys.delete(topic);
    this.inbox.forget(topic);
    if (!this.closed) this.pool.unsubscribe(topic);
  }

  // ---- outgoing ----

  private send(topic: string, key: CryptoKey, kind: WireKind, from: string, fields: Record<string, unknown>, body = '', urgent = false): void {
    if (this.closed) return;
    let out = this.outgoing.get(topic);
    if (!out) {
      out = { key, records: [], urgent: false };
      this.outgoing.set(topic, out);
    }
    out.records.push({ k: kind, fields: { ...fields, f: from }, body });
    if (urgent) {
      out.urgent = true;
      if (this.flushTimer) clearTimeout(this.flushTimer);
      this.flushTimer = null;
      void this.flush();
    } else this.scheduleFlush(this.timing.flushDelayMs);
  }

  private scheduleFlush(delay: number): void {
    if (this.flushTimer || this.flushing) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, delay);
  }

  /** Seals and publishes queued records, one topic batch at a time so sequence numbers go out in order. */
  private async flush(): Promise<void> {
    if (this.flushing) return;
    this.flushing = true;
    let deferred = false;
    try {
      for (;;) {
        let progressed = false;
        for (const [topic, out] of [...this.outgoing]) {
          if (out.records.length === 0) {
            this.outgoing.delete(topic);
            continue;
          }
          if (!this.pool.open) {
            this.log.debug('no broker connected, dropping outgoing messages', out.records.length);
            this.outgoing.delete(topic);
            continue;
          }
          if (!out.urgent && this.pool.backlog > MAX_BACKLOG_BYTES) {
            deferred = true;
            continue;
          }
          const urgent = out.urgent;
          let text = '';
          let bytes = 0;
          let count = 0;
          let seq = this.seqs.get(topic) ?? 0;
          for (const record of out.records) {
            const header: WireHeader = { ...record.fields, k: record.k, f: record.fields.f as string, s: this.stream, q: seq + 1 };
            const encoded = encodeRecord({ header, body: record.body });
            const size = utf8Length(encoded);
            if (count > 0 && bytes + size > MAX_BATCH_BYTES) break;
            text += encoded;
            bytes += size;
            count++;
            seq++;
          }
          out.records.splice(0, count);
          if (out.records.length === 0) {
            this.outgoing.delete(topic);
            out.urgent = false;
          }
          this.seqs.set(topic, seq);
          const payload = await seal(out.key, topic, text);
          this.pool.publish(topic, payload, urgent);
          progressed = true;
        }
        if (!progressed || this.outgoing.size === 0) break;
        if (deferred) break;
      }
    } catch (error) {
      this.log.error('could not send signaling messages', error);
    } finally {
      this.flushing = false;
    }
    if (this.outgoing.size > 0 && !this.closed) this.scheduleFlush(deferred ? BACKLOG_POLL_MS : this.timing.flushDelayMs);
  }

  private request(
    topic: string,
    key: CryptoKey,
    kind: WireKind,
    from: string,
    fields: Record<string, unknown>,
    timeoutMs: number,
    timeoutCode: 'not-found' | 'resume-failed',
  ): Promise<WireRecord> {
    const id = randomHex(6);
    return new Promise((resolve, reject) => {
      const finish = (): void => {
        const entry = this.pending.get(id);
        entry?.timers.forEach(clearTimeout);
        this.pending.delete(id);
      };
      const entry: PendingRequest = {
        resolve: (record) => {
          finish();
          resolve(record);
        },
        reject: (error) => {
          finish();
          reject(error);
        },
        timers: [],
      };
      this.pending.set(id, entry);
      const sendOnce = (): void => this.send(topic, key, kind, from, { ...fields, id });
      sendOnce();
      for (let at = this.timing.requestRetryMs; at < timeoutMs; at += this.timing.requestRetryMs) entry.timers.push(setTimeout(sendOnce, at));
      entry.timers.push(
        setTimeout(() => {
          this.log.info(`no answer to ${kind}`);
          entry.reject(new SessionError(timeoutCode, timeoutCode === 'not-found' ? 'no host answered' : 'host did not answer'));
        }, timeoutMs),
      );
    });
  }

  // ---- incoming ----

  private async receive(topic: string, payload: Bytes): Promise<void> {
    const key = this.keys.get(topic);
    if (!key || this.closed) return;
    const text = await open(key, topic, payload);
    if (text === null) {
      this.log.debug('dropping a message that does not decrypt with the room key');
      return;
    }
    if (!this.keys.has(topic)) return;
    let records: WireRecord[];
    try {
      records = decodeBatch(text);
    } catch (error) {
      this.log.warn('dropping malformed batch', error instanceof BatchError ? error.message : error);
      return;
    }
    records = records.filter((record) => record.header.s !== this.stream);
    this.noteAlive(topic, records);
    this.inbox.push(topic, records);
  }

  /** Liveness counts on arrival, even for records the inbox holds back until a gap is filled. */
  private noteAlive(topic: string, records: WireRecord[]): void {
    const role = this.role;
    if (!role || records.length === 0) return;
    const now = Date.now();
    if (role.kind === 'guest') {
      if (topic === role.inbox && records.some((record) => record.header.f === this.membership?.hostPeerId)) role.hostLastSeen = now;
      return;
    }
    if (topic !== role.topic) return;
    for (const record of records) {
      const member = role.members.get(record.header.f);
      if (member) member.lastSeen = now;
    }
  }

  private dispatch(topic: string, record: WireRecord): void {
    if (this.closed) return;
    const reply = typeof record.header.re === 'string' ? this.pending.get(record.header.re) : undefined;
    if (reply && (record.header.k === 'info' || record.header.k === 'joined' || record.header.k === 'refused')) {
      if (record.header.k === 'refused') {
        const code = ERROR_CODES.find((c) => c === record.header.error) ?? 'invalid-request';
        reply.reject(new SessionError(code, str(record.header.message, 200) ?? undefined));
      } else reply.resolve(record);
      return;
    }
    const role = this.role;
    if (role?.kind === 'host' && topic === role.topic) this.onHostTopic(role, record);
    else if (role?.kind === 'guest' && topic === role.inbox) this.onGuestInbox(role, record);
  }

  private onHostTopic(role: HostRole, record: WireRecord): void {
    const membership = this.membership;
    if (!membership) return;
    const h = record.header;
    const from = h.f;
    const member = role.members.get(from);
    if (member) member.lastSeen = Date.now();
    switch (h.k) {
      case 'peek':
      case 'join':
      case 'resume':
        this.answerRequest(role, membership, record);
        return;
      case 'leave':
        if (!member) return;
        role.members.delete(from);
        this.log.info('peer left', from);
        this.events.emit('peer:left', { peerId: from, reason: 'left' });
        return;
      case 'ping':
        if (member && Date.now() - member.lastPresence > ANSWER_GAP_MS) this.sendPresence(role, member);
        return;
      case 'signal':
        if (!member) return;
        if (!isSignalPayload(h.payload)) {
          this.log.warn('dropping malformed signal');
          return;
        }
        this.events.emit('signal', { from, payload: h.payload });
        return;
      case 'relay':
        if (member) this.events.emit('relay', { from, data: record.body });
        return;
      default:
        return;
    }
  }

  private answerRequest(role: HostRole, membership: RoomMembership, record: WireRecord): void {
    const h = record.header;
    const id = str(h.id, 32);
    const tag = typeof h.r === 'string' && TAG_RE.test(h.r) ? h.r : null;
    if (!id || !tag) return;
    const replyTopic = `${this.prefix}/${role.secrets.topicId}/${tag}`;
    const now = Date.now();
    for (const [key, cached] of role.responses) if (now - cached.at > RESPONSE_CACHE_MS) role.responses.delete(key);
    const cached = role.responses.get(id);
    if (cached) {
      this.send(cached.topic, role.secrets.key, cached.kind, membership.peerId, cached.fields);
      return;
    }
    const respond = (kind: WireKind, fields: Record<string, unknown>): void => {
      const full = { ...fields, re: id };
      if (h.k !== 'peek') role.responses.set(id, { at: now, topic: replyTopic, kind, fields: full });
      this.send(replyTopic, role.secrets.key, kind, membership.peerId, full);
    };
    const refuse = (error: SignalingErrorCode, message: string): void => respond('refused', { error, message });
    if (h.k === 'peek') {
      respond('info', { hostName: membership.hostName, count: role.members.size + 1, capacity: this.capacity });
      return;
    }
    if (h.protocol !== PROTOCOL_VERSION) {
      refuse('protocol-mismatch', `host speaks protocol ${PROTOCOL_VERSION}`);
      return;
    }
    const peerId = h.f;
    if (h.k === 'resume') {
      const member = role.members.get(peerId);
      if (!member || member.resumeToken !== h.token) {
        refuse('resume-failed', 'membership expired or token invalid');
        return;
      }
      member.inbox = replyTopic;
      member.lastSeen = now;
      respond('joined', { token: member.resumeToken, hostName: membership.hostName });
      this.log.info('peer resumed', peerId);
      return;
    }
    const name = str(h.name, 128);
    if (!name || peerId === membership.peerId) {
      refuse('invalid-request', 'bad join request');
      return;
    }
    const existing = role.members.get(peerId);
    if (!existing && role.members.size + 1 >= this.capacity) {
      refuse('full', 'room is full');
      return;
    }
    const member: Member = { peerId, name, inbox: replyTopic, resumeToken: createId(32), lastSeen: now, lastPresence: now };
    role.members.set(peerId, member);
    respond('joined', { token: member.resumeToken, hostName: membership.hostName });
    this.log.info(existing ? 'peer rejoined' : 'peer joined', peerId);
    this.events.emit('peer:joined', { peerId, name });
  }

  private onGuestInbox(role: GuestRole, record: WireRecord): void {
    const membership = this.membership;
    const h = record.header;
    if (!membership || h.f !== membership.hostPeerId) return;
    role.hostLastSeen = Date.now();
    if (role.hostOffline) {
      role.hostOffline = false;
      this.events.emit('host:status', { online: true });
    }
    switch (h.k) {
      case 'presence':
        if (Date.now() - role.lastPing > ANSWER_GAP_MS) this.sendPing(role, membership);
        return;
      case 'kicked':
        this.endMembership(role);
        this.events.emit('room:kicked');
        return;
      case 'closed': {
        const reason = CLOSE_REASONS.find((r) => r === h.reason) ?? 'host-left';
        this.endMembership(role);
        this.events.emit('room:closed', { reason });
        return;
      }
      case 'signal':
        if (!isSignalPayload(h.payload)) {
          this.log.warn('dropping malformed signal');
          return;
        }
        this.events.emit('signal', { from: h.f, payload: h.payload });
        return;
      case 'relay':
        this.events.emit('relay', { from: h.f, data: record.body });
        return;
      default:
        return;
    }
  }

  private endMembership(role: GuestRole): void {
    this.stopHeartbeat();
    this.role = null;
    this.membership = null;
    this.unlisten(role.inbox);
  }

  // ---- liveness ----

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeat = setInterval(() => this.beat(), this.timing.heartbeatMs);
  }

  private stopHeartbeat(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
  }

  private beat(): void {
    const role = this.role;
    const membership = this.membership;
    if (!role || !membership || this.suspended || !this.pool.open) return;
    const now = Date.now();
    if (role.kind === 'host') {
      for (const member of [...role.members.values()]) {
        if (now - member.lastSeen > this.timing.guestGraceMs) {
          role.members.delete(member.peerId);
          this.log.info('peer timed out', member.peerId);
          this.events.emit('peer:left', { peerId: member.peerId, reason: 'timeout' });
        } else this.sendPresence(role, member);
      }
      return;
    }
    if (this.resuming) return;
    const silent = now - role.hostLastSeen;
    if (silent > this.timing.hostGraceMs) {
      this.log.info('host timed out');
      this.endMembership(role);
      this.events.emit('room:closed', { reason: 'host-timeout' });
      return;
    }
    if (silent > this.timing.hostOfflineMs && !role.hostOffline) {
      role.hostOffline = true;
      this.events.emit('host:status', { online: false });
    }
    this.sendPing(role, membership);
  }

  private sendPresence(role: HostRole, member: Member): void {
    member.lastPresence = Date.now();
    this.send(member.inbox, role.secrets.key, 'presence', this.membership!.peerId, {});
  }

  private sendPing(role: GuestRole, membership: RoomMembership): void {
    role.lastPing = Date.now();
    this.send(role.hostTopic, role.secrets.key, 'ping', membership.peerId, {});
  }

  private onPoolState(up: boolean): void {
    if (this.closed) return;
    const membership = this.membership;
    const role = this.role;
    if (!membership || !role) return;
    if (!up) {
      if (this.suspended) return;
      this.suspended = true;
      this.log.info('all brokers disconnected');
      this.events.emit('disconnected');
      return;
    }
    if (!this.suspended) return;
    if (role.kind === 'host') {
      this.suspended = false;
      const now = Date.now();
      for (const member of role.members.values()) member.lastSeen = now;
      this.events.emit('resumed', membership);
      return;
    }
    this.resuming = true;
    void this.waitFor(() => this.pool.openCount === this.pool.size, this.timing.settleMs)
      .then(() =>
        this.request(role.hostTopic, role.secrets.key, 'resume', membership.peerId, { r: role.tag, protocol: PROTOCOL_VERSION, token: membership.resumeToken }, this.timing.resumeTimeoutMs, 'resume-failed'),
      )
      .then(() => {
        if (this.role !== role) return;
        this.resuming = false;
        this.suspended = false;
        role.hostLastSeen = Date.now();
        this.log.info('room resumed', membership.roomCode);
        this.events.emit('resumed', membership);
      })
      .catch((error: unknown) => {
        if (this.role !== role) return;
        this.resuming = false;
        this.suspended = false;
        this.endMembership(role);
        const sessionError = error instanceof SessionError ? error : new SessionError('resume-failed', String(error));
        this.log.warn('room resume failed', sessionError.code);
        this.events.emit('resume-failed', sessionError.code === 'resume-failed' ? sessionError : new SessionError('resume-failed', sessionError.message));
      });
  }

  private waitFor(condition: () => boolean, timeoutMs: number): Promise<boolean> {
    if (condition()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const started = Date.now();
      const timer = setInterval(() => {
        if (condition()) {
          clearInterval(timer);
          resolve(true);
        } else if (this.closed || Date.now() - started >= timeoutMs) {
          clearInterval(timer);
          resolve(condition());
        }
      }, 25);
    });
  }
}
