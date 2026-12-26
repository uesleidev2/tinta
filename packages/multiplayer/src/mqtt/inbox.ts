import type { WireRecord } from './batch.js';

export interface InboxOptions {
  /** How long a missing sequence number is waited for before the stream skips past it. */
  gapTimeoutMs: number;
  /** Out-of-order records held per stream; beyond this the stream skips ahead. */
  maxHeld?: number;
  /** Streams silent for this long are forgotten. */
  idleMs?: number;
}

interface Stream {
  next: number;
  held: Map<number, WireRecord>;
  timer: ReturnType<typeof setTimeout> | null;
  lastSeen: number;
}

const DEFAULT_MAX_HELD = 512;
const DEFAULT_IDLE_MS = 10 * 60_000;

/**
 * Restores each sender's order. Brokers race each other, so a later batch can arrive (through a faster broker)
 * before an earlier one; records are delivered strictly by sequence number per (topic, sender stream), and
 * repeats are dropped. A record lost on every broker is skipped after a short wait.
 */
export class OrderedInbox {
  private readonly streams = new Map<string, Stream>();
  private readonly maxHeld: number;
  private readonly idleMs: number;
  private lastPrune = Date.now();

  constructor(
    private readonly options: InboxOptions,
    private readonly deliver: (topic: string, record: WireRecord) => void,
  ) {
    this.maxHeld = options.maxHeld ?? DEFAULT_MAX_HELD;
    this.idleMs = options.idleMs ?? DEFAULT_IDLE_MS;
  }

  push(topic: string, records: WireRecord[]): void {
    const now = Date.now();
    if (now - this.lastPrune > this.idleMs / 4) this.prune(now);
    for (const record of records) {
      const key = `${topic}|${record.header.s}`;
      let stream = this.streams.get(key);
      if (!stream) {
        stream = { next: 1, held: new Map(), timer: null, lastSeen: now };
        this.streams.set(key, stream);
      }
      stream.lastSeen = now;
      const seq = record.header.q;
      if (seq < stream.next || stream.held.has(seq)) continue;
      if (seq === stream.next) {
        stream.next++;
        this.deliver(topic, record);
        this.release(topic, stream);
        continue;
      }
      stream.held.set(seq, record);
      if (stream.held.size > this.maxHeld) this.skip(topic, stream);
      else if (!stream.timer) stream.timer = setTimeout(() => this.skip(topic, stream), this.options.gapTimeoutMs);
    }
  }

  /** Forgets every stream of a topic (unsubscribed). */
  forget(topic: string): void {
    for (const [key, stream] of this.streams) {
      if (!key.startsWith(`${topic}|`)) continue;
      if (stream.timer) clearTimeout(stream.timer);
      this.streams.delete(key);
    }
  }

  close(): void {
    for (const stream of this.streams.values()) if (stream.timer) clearTimeout(stream.timer);
    this.streams.clear();
  }

  private release(topic: string, stream: Stream): void {
    for (let record = stream.held.get(stream.next); record; record = stream.held.get(stream.next)) {
      stream.held.delete(stream.next);
      stream.next++;
      this.deliver(topic, record);
    }
    if (stream.timer) clearTimeout(stream.timer);
    stream.timer = null;
    if (stream.held.size > 0) stream.timer = setTimeout(() => this.skip(topic, stream), this.options.gapTimeoutMs);
  }

  private skip(topic: string, stream: Stream): void {
    stream.timer = null;
    if (stream.held.size === 0) return;
    stream.next = Math.min(...stream.held.keys());
    this.release(topic, stream);
  }

  private prune(now: number): void {
    this.lastPrune = now;
    for (const [key, stream] of this.streams) {
      if (now - stream.lastSeen < this.idleMs) continue;
      if (stream.timer) clearTimeout(stream.timer);
      this.streams.delete(key);
    }
  }
}
