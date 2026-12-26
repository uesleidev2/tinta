import type { Logger } from '@tinta/shared';
import { DISCONNECT, MqttProtocolError, PacketReader, PINGREQ, type Bytes, encodeConnect, encodePublish, encodeSubscribe, encodeUnsubscribe } from './packets.js';

/** One broker as the pool sees it. Implemented over MQTT-over-WebSocket; faked in tests. */
export interface BrokerTransport {
  readonly url: string;
  /** CONNACK received and the socket is usable. */
  readonly open: boolean;
  /** Bytes handed to the socket but not yet on the wire. */
  readonly bufferedAmount: number;
  /** Starts connecting; reconnects on its own until closed. */
  start(): void;
  /** Kept across reconnects. */
  subscribe(topic: string): void;
  unsubscribe(topic: string): void;
  /** False when not open (the message is dropped). */
  publish(topic: string, payload: Bytes): boolean;
  onMessage(listener: (topic: string, payload: Bytes) => void): () => void;
  onState(listener: (open: boolean) => void): () => void;
  close(): void;
}

export interface MqttConnectionOptions {
  url: string;
  log: Logger;
  keepAliveSeconds?: number;
  connectTimeoutMs?: number;
  reconnectBaseMs?: number;
  reconnectMaxMs?: number;
  /** Incoming packets above this are a protocol error (the connection is dropped and re-established). */
  maxPacketBytes?: number;
  createSocket?: (url: string) => WebSocket;
}

type Timer = ReturnType<typeof setTimeout>;

const DEFAULTS = {
  keepAliveSeconds: 60,
  connectTimeoutMs: 8_000,
  reconnectBaseMs: 1_000,
  reconnectMaxMs: 30_000,
  maxPacketBytes: 1024 * 1024,
};

function randomClientId(): string {
  const bytes = new Uint8Array(9);
  globalThis.crypto.getRandomValues(bytes);
  return 'tinta-' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** A single MQTT 3.1.1 connection over WebSocket ("mqtt" subprotocol), QoS 0 only, with keepalive and reconnects. */
export class MqttConnection implements BrokerTransport {
  readonly url: string;
  private readonly log: Logger;
  private readonly settings: typeof DEFAULTS;
  private readonly createSocket: (url: string) => WebSocket;
  private readonly topics = new Set<string>();
  private readonly messageListeners = new Set<(topic: string, payload: Bytes) => void>();
  private readonly stateListeners = new Set<(open: boolean) => void>();
  private readonly reader: PacketReader;
  private socket: WebSocket | null = null;
  private connected = false;
  private closed = false;
  private started = false;
  private attempt = 0;
  private packetId = 0;
  private lastReceived = 0;
  private connectTimer: Timer | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: Timer | null = null;

  constructor(options: MqttConnectionOptions) {
    this.url = options.url;
    this.log = options.log;
    this.settings = {
      keepAliveSeconds: options.keepAliveSeconds ?? DEFAULTS.keepAliveSeconds,
      connectTimeoutMs: options.connectTimeoutMs ?? DEFAULTS.connectTimeoutMs,
      reconnectBaseMs: options.reconnectBaseMs ?? DEFAULTS.reconnectBaseMs,
      reconnectMaxMs: options.reconnectMaxMs ?? DEFAULTS.reconnectMaxMs,
      maxPacketBytes: options.maxPacketBytes ?? DEFAULTS.maxPacketBytes,
    };
    this.createSocket = options.createSocket ?? ((url) => new WebSocket(url, ['mqtt']));
    this.reader = new PacketReader(this.settings.maxPacketBytes);
  }

  get open(): boolean {
    return this.connected;
  }

  get bufferedAmount(): number {
    return this.socket?.bufferedAmount ?? 0;
  }

  start(): void {
    if (this.started || this.closed) return;
    this.started = true;
    this.dial();
  }

  subscribe(topic: string): void {
    if (this.topics.has(topic)) return;
    this.topics.add(topic);
    if (this.connected) this.send(encodeSubscribe(this.nextPacketId(), [topic]));
  }

  unsubscribe(topic: string): void {
    if (!this.topics.delete(topic)) return;
    if (this.connected) this.send(encodeUnsubscribe(this.nextPacketId(), [topic]));
  }

  publish(topic: string, payload: Bytes): boolean {
    if (!this.connected) return false;
    return this.send(encodePublish(topic, payload));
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
    if (this.closed) return;
    this.closed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const socket = this.socket;
    if (socket && this.connected) this.send(DISCONNECT);
    this.teardown();
    try {
      socket?.close(1000);
    } catch {
      /* already closing */
    }
    this.messageListeners.clear();
    this.stateListeners.clear();
  }

  private dial(): void {
    if (this.closed) return;
    let socket: WebSocket;
    try {
      socket = this.createSocket(this.url);
    } catch (error) {
      this.log.warn('could not open broker socket', error);
      this.scheduleRetry();
      return;
    }
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    this.reader.reset();
    this.connectTimer = setTimeout(() => {
      this.log.debug('broker connect timed out', this.url);
      this.drop(socket);
    }, this.settings.connectTimeoutMs);
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.send(encodeConnect(randomClientId(), this.settings.keepAliveSeconds));
    };
    socket.onmessage = (event: MessageEvent) => {
      if (this.socket !== socket) return;
      const data = event.data;
      if (!(data instanceof ArrayBuffer)) return;
      this.receive(socket, new Uint8Array(data));
    };
    socket.onerror = () => this.log.debug('broker socket error', this.url);
    socket.onclose = () => {
      if (this.socket === socket) this.drop(socket);
    };
  }

  private receive(socket: WebSocket, bytes: Bytes): void {
    this.lastReceived = Date.now();
    let packets;
    try {
      packets = this.reader.push(bytes);
    } catch (error) {
      this.log.warn('broker protocol error', error instanceof MqttProtocolError ? error.message : error);
      this.drop(socket);
      return;
    }
    for (const packet of packets) {
      if (this.socket !== socket) return;
      switch (packet.type) {
        case 'connack':
          if (packet.returnCode !== 0) {
            this.log.warn(`broker refused the connection (${packet.returnCode})`, this.url);
            this.drop(socket);
            return;
          }
          this.onConnected();
          break;
        case 'publish':
          for (const listener of [...this.messageListeners]) {
            try {
              listener(packet.topic, packet.payload);
            } catch (error) {
              this.log.error('broker message listener threw', error);
            }
          }
          break;
        case 'suback':
          if (packet.granted.some((code) => code === 0x80)) this.log.warn('broker refused a subscription', this.url);
          break;
        default:
          break;
      }
    }
  }

  private onConnected(): void {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.connectTimer = null;
    this.connected = true;
    this.attempt = 0;
    if (this.topics.size > 0) this.send(encodeSubscribe(this.nextPacketId(), [...this.topics]));
    const keepAliveMs = this.settings.keepAliveSeconds * 1000;
    this.pingTimer = setInterval(() => {
      const socket = this.socket;
      if (!socket) return;
      if (Date.now() - this.lastReceived > keepAliveMs * 1.5) {
        this.log.info('broker stopped answering', this.url);
        this.drop(socket);
        return;
      }
      this.send(PINGREQ);
    }, keepAliveMs / 3);
    this.log.debug('broker connected', this.url);
    this.emitState(true);
  }

  private send(bytes: Bytes): boolean {
    const socket = this.socket;
    if (!socket || socket.readyState !== 1) return false;
    try {
      socket.send(bytes);
      return true;
    } catch (error) {
      this.log.warn('broker send failed', error);
      return false;
    }
  }

  /** Abandons a socket (failed, timed out or closed by the broker) and schedules a reconnect. */
  private drop(socket: WebSocket): void {
    if (this.socket !== socket) return;
    const wasConnected = this.connected;
    this.teardown();
    try {
      socket.close();
    } catch {
      /* already closing */
    }
    if (wasConnected) this.emitState(false);
    this.scheduleRetry();
  }

  private teardown(): void {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.connectTimer = null;
    this.pingTimer = null;
    const socket = this.socket;
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
    }
    this.socket = null;
    this.connected = false;
  }

  private scheduleRetry(): void {
    if (this.closed || this.retryTimer) return;
    const base = Math.min(this.settings.reconnectMaxMs, this.settings.reconnectBaseMs * 2 ** this.attempt);
    this.attempt = Math.min(this.attempt + 1, 10);
    const delay = base / 2 + Math.random() * (base / 2);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.dial();
    }, delay);
  }

  private emitState(open: boolean): void {
    for (const listener of [...this.stateListeners]) {
      try {
        listener(open);
      } catch (error) {
        this.log.error('broker state listener threw', error);
      }
    }
  }

  private nextPacketId(): number {
    this.packetId = (this.packetId % 0xffff) + 1;
    return this.packetId;
  }
}
