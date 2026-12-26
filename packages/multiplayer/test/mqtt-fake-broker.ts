import type { BrokerTransport } from '../src/mqtt/connection.js';
import type { Bytes } from '../src/mqtt/packets.js';

export interface FakeBrokerOptions {
  /** Random delivery delay range in ms (messages may overtake each other across brokers). */
  delay?: [number, number];
}

/** In-memory MQTT broker: exact-topic routing, QoS 0, optional random latency, can be taken down. */
export class FakeBroker {
  readonly transports = new Set<FakeTransport>();
  readonly published: Array<{ topic: string; payload: Bytes }> = [];
  up = true;

  constructor(
    readonly url: string,
    private readonly options: FakeBrokerOptions = {},
  ) {}

  transport(): FakeTransport {
    const transport = new FakeTransport(this);
    this.transports.add(transport);
    return transport;
  }

  route(topic: string, payload: Bytes): void {
    this.published.push({ topic, payload });
    const [min, max] = this.options.delay ?? [0, 0];
    for (const transport of this.transports) {
      if (!transport.subscribed(topic)) continue;
      setTimeout(() => transport.deliver(topic, payload), min + Math.random() * (max - min));
    }
  }

  /** Drops every connection; they come back when the broker is up again. */
  setUp(up: boolean): void {
    this.up = up;
    for (const transport of this.transports) transport.setReachable(up);
  }
}

export class FakeTransport implements BrokerTransport {
  readonly url: string;
  readonly bufferedAmount = 0;
  private readonly topics = new Set<string>();
  private readonly messageListeners = new Set<(topic: string, payload: Bytes) => void>();
  private readonly stateListeners = new Set<(open: boolean) => void>();
  private isOpen = false;
  private started = false;
  private closed = false;
  /** Cut this client off (as if its network dropped) independently of the broker. */
  cut = false;

  constructor(private readonly broker: FakeBroker) {
    this.url = broker.url;
  }

  get open(): boolean {
    return this.isOpen;
  }

  start(): void {
    this.started = true;
    this.setReachable(this.broker.up);
  }

  setReachable(up: boolean): void {
    if (!this.started || this.closed) return;
    const open = up && !this.cut;
    if (open === this.isOpen) return;
    setTimeout(() => {
      if (this.closed || (this.broker.up && !this.cut) !== open || this.isOpen === open) return;
      this.isOpen = open;
      for (const listener of [...this.stateListeners]) listener(open);
    }, 1);
  }

  setCut(cut: boolean): void {
    this.cut = cut;
    this.setReachable(this.broker.up);
  }

  subscribed(topic: string): boolean {
    return this.isOpen && this.topics.has(topic);
  }

  subscribe(topic: string): void {
    this.topics.add(topic);
  }

  unsubscribe(topic: string): void {
    this.topics.delete(topic);
  }

  publish(topic: string, payload: Bytes): boolean {
    if (!this.isOpen) return false;
    this.broker.route(topic, payload);
    return true;
  }

  deliver(topic: string, payload: Bytes): void {
    if (!this.isOpen || !this.topics.has(topic)) return;
    for (const listener of [...this.messageListeners]) listener(topic, payload);
  }

  onMessage(listener: (topic: string, payload: Bytes) => void): () => void {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  onState(listener: (open: boolean) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  close(): void {
    this.closed = true;
    this.isOpen = false;
    this.broker.transports.delete(this);
  }
}
