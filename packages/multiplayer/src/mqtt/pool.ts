import type { Logger } from '@tinta/shared';
import type { BrokerTransport } from './connection.js';
import { IV_BYTES } from './crypto.js';
import type { Bytes } from './packets.js';

export interface LaneLimits {
  /** Publishes per second this broker accepts before it starts dropping. */
  messagesPerSecond: number;
  burst: number;
}

export interface BrokerPoolOptions {
  transports: Array<{ transport: BrokerTransport; limits: LaneLimits }>;
  log: Logger;
  /** Queued bytes per broker before its oldest messages are dropped (other brokers still carry them). */
  maxQueuedBytes?: number;
  /** Socket send buffer above which a broker gets nothing more until it drains. */
  maxBufferedBytes?: number;
  /** Messages that waited longer than this for a slow broker are dropped from its queue. */
  maxQueueAgeMs?: number;
  /** Remembered message ids for duplicate suppression. */
  dedupeWindow?: number;
}

interface Pending {
  topic: string;
  payload: Bytes;
  at: number;
}

interface Lane {
  transport: BrokerTransport;
  limits: LaneLimits;
  queue: Pending[];
  head: number;
  queuedBytes: number;
  tokens: number;
  refilledAt: number;
  timer: ReturnType<typeof setTimeout> | null;
  dropping: boolean;
}

type Listener<T extends unknown[]> = (...args: T) => void;

const DEFAULT_MAX_QUEUED = 4 * 1024 * 1024;
const DEFAULT_MAX_BUFFERED = 512 * 1024;
const DEFAULT_MAX_AGE_MS = 4_000;
const DEFAULT_DEDUPE = 4096;
const DRAIN_POLL_MS = 40;

/**
 * Several brokers used as one: every publish goes to every connected broker, each paced under its own rate
 * limit, and a message arriving through more than one broker is delivered once (keyed by its random IV).
 */
export class BrokerPool {
  private readonly lanes: Lane[];
  private readonly log: Logger;
  private readonly maxQueued: number;
  private readonly maxBuffered: number;
  private readonly maxAgeMs: number;
  private readonly dedupeWindow: number;
  private readonly seen = new Set<string>();
  private readonly topics = new Set<string>();
  private readonly messageListeners = new Set<Listener<[string, Bytes]>>();
  private readonly stateListeners = new Set<Listener<[boolean]>>();
  private readonly offs: Array<() => void> = [];
  private wasOpen = false;
  private closed = false;

  constructor(options: BrokerPoolOptions) {
    this.log = options.log;
    this.maxQueued = options.maxQueuedBytes ?? DEFAULT_MAX_QUEUED;
    this.maxBuffered = options.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED;
    this.maxAgeMs = options.maxQueueAgeMs ?? DEFAULT_MAX_AGE_MS;
    this.dedupeWindow = options.dedupeWindow ?? DEFAULT_DEDUPE;
    this.lanes = options.transports.map(({ transport, limits }) => ({
      transport,
      limits,
      queue: [],
      head: 0,
      queuedBytes: 0,
      tokens: limits.burst,
      refilledAt: Date.now(),
      timer: null,
      dropping: false,
    }));
    for (const lane of this.lanes) {
      this.offs.push(
        lane.transport.onMessage((topic, payload) => this.receive(topic, payload)),
        lane.transport.onState((open) => {
          if (open) this.pump(lane);
          else this.clearLane(lane);
          this.updateState();
        }),
      );
    }
  }

  /** At least one broker is connected. */
  get open(): boolean {
    return this.lanes.some((lane) => lane.transport.open);
  }

  get openCount(): number {
    return this.lanes.filter((lane) => lane.transport.open).length;
  }

  get size(): number {
    return this.lanes.length;
  }

  /** Bytes still waiting on the least loaded connected broker; Infinity when none is connected. */
  get backlog(): number {
    let best = Infinity;
    for (const lane of this.lanes) {
      if (!lane.transport.open) continue;
      best = Math.min(best, lane.queuedBytes + lane.transport.bufferedAmount);
    }
    return best;
  }

  start(): void {
    for (const lane of this.lanes) lane.transport.start();
  }

  subscribe(topic: string): void {
    this.topics.add(topic);
    for (const lane of this.lanes) lane.transport.subscribe(topic);
  }

  unsubscribe(topic: string): void {
    this.topics.delete(topic);
    for (const lane of this.lanes) lane.transport.unsubscribe(topic);
  }

  /**
   * Queues the message on every connected broker. Urgent messages skip the queues and rate limits (final
   * notices sent right before closing). Returns false when no broker is connected.
   */
  publish(topic: string, payload: Bytes, urgent = false): boolean {
    if (this.closed) return false;
    let queued = false;
    for (const lane of this.lanes) {
      if (!lane.transport.open) continue;
      queued = true;
      if (urgent) {
        lane.transport.publish(topic, payload);
        continue;
      }
      lane.queue.push({ topic, payload, at: Date.now() });
      lane.queuedBytes += payload.length;
      this.trim(lane);
      this.pump(lane);
    }
    return queued;
  }

  onMessage(listener: (topic: string, payload: Bytes) => void): () => void {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  /** Fires when the pool goes from no broker connected to at least one, and back. */
  onState(listener: (open: boolean) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const off of this.offs) off();
    for (const lane of this.lanes) {
      this.clearLane(lane);
      lane.transport.close();
    }
    this.messageListeners.clear();
    this.stateListeners.clear();
  }

  private receive(topic: string, payload: Bytes): void {
    if (this.closed || !this.topics.has(topic) || payload.length <= IV_BYTES) return;
    let id = topic.length.toString(36) + ':';
    for (let i = 0; i < IV_BYTES; i++) id += payload[i]!.toString(16).padStart(2, '0');
    if (this.seen.has(id)) return;
    this.seen.add(id);
    if (this.seen.size > this.dedupeWindow) {
      const oldest = this.seen.values().next().value;
      if (oldest !== undefined) this.seen.delete(oldest);
    }
    for (const listener of [...this.messageListeners]) {
      try {
        listener(topic, payload);
      } catch (error) {
        this.log.error('pool message listener threw', error);
      }
    }
  }

  private pump(lane: Lane): void {
    if (lane.timer || this.closed) return;
    const now = Date.now();
    lane.tokens = Math.min(lane.limits.burst, lane.tokens + ((now - lane.refilledAt) / 1000) * lane.limits.messagesPerSecond);
    lane.refilledAt = now;
    while (lane.head < lane.queue.length && lane.transport.open) {
      if (lane.tokens < 1 || lane.transport.bufferedAmount > this.maxBuffered) break;
      const next = lane.queue[lane.head]!;
      if (now - next.at > this.maxAgeMs) {
        this.dropHead(lane);
        continue;
      }
      lane.queue[lane.head] = undefined as unknown as Pending;
      lane.head++;
      lane.queuedBytes -= next.payload.length;
      lane.tokens--;
      lane.transport.publish(next.topic, next.payload);
    }
    if (lane.head >= lane.queue.length) {
      lane.queue = [];
      lane.head = 0;
      lane.dropping = false;
      return;
    }
    if (lane.head > 1024) {
      lane.queue = lane.queue.slice(lane.head);
      lane.head = 0;
    }
    const wait = lane.tokens < 1 ? Math.ceil(((1 - lane.tokens) * 1000) / lane.limits.messagesPerSecond) : DRAIN_POLL_MS;
    lane.timer = setTimeout(() => {
      lane.timer = null;
      this.pump(lane);
    }, wait);
  }

  private trim(lane: Lane): void {
    while (lane.queuedBytes > this.maxQueued && lane.head < lane.queue.length - 1) this.dropHead(lane);
  }

  private dropHead(lane: Lane): void {
    const dropped = lane.queue[lane.head]!;
    lane.queue[lane.head] = undefined as unknown as Pending;
    lane.head++;
    lane.queuedBytes -= dropped.payload.length;
    if (!lane.dropping) {
      lane.dropping = true;
      this.log.debug('broker is behind, dropping its oldest queued messages', lane.transport.url);
    }
  }

  private clearLane(lane: Lane): void {
    if (lane.timer) clearTimeout(lane.timer);
    lane.timer = null;
    lane.queue = [];
    lane.head = 0;
    lane.queuedBytes = 0;
  }

  private updateState(): void {
    const open = this.open;
    if (open === this.wasOpen) return;
    this.wasOpen = open;
    for (const listener of [...this.stateListeners]) {
      try {
        listener(open);
      } catch (error) {
        this.log.error('pool state listener threw', error);
      }
    }
  }
}
