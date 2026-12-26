/*
 * The slice of MQTT 3.1.1 Tinta needs: CONNECT, SUBSCRIBE, UNSUBSCRIBE, PUBLISH at QoS 0, PINGREQ and DISCONNECT
 * going out; CONNACK, SUBACK, UNSUBACK, PUBLISH and PINGRESP coming in. Brokers are spoken to over WebSocket.
 */

/** Bytes backed by a plain ArrayBuffer (what WebSocket.send and WebCrypto accept). */
export type Bytes = Uint8Array<ArrayBuffer>;

const TYPE_CONNECT = 1;
const TYPE_CONNACK = 2;
const TYPE_PUBLISH = 3;
const TYPE_SUBSCRIBE = 8;
const TYPE_SUBACK = 9;
const TYPE_UNSUBSCRIBE = 10;
const TYPE_UNSUBACK = 11;
const TYPE_PINGRESP = 13;

/** Largest remaining length MQTT can express (4 length bytes). */
const MAX_REMAINING = 268_435_455;

export type MqttPacket =
  | { type: 'connack'; returnCode: number }
  | { type: 'publish'; topic: string; payload: Bytes }
  | { type: 'suback'; packetId: number; granted: number[] }
  | { type: 'unsuback'; packetId: number }
  | { type: 'pingresp' }
  | { type: 'other'; code: number };

export class MqttProtocolError extends Error {
  override readonly name = 'MqttProtocolError';
}

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

function lengthBytes(length: number): number[] {
  if (length > MAX_REMAINING) throw new MqttProtocolError('packet too large');
  const out: number[] = [];
  do {
    let byte = length % 128;
    length = Math.floor(length / 128);
    if (length > 0) byte |= 0x80;
    out.push(byte);
  } while (length > 0);
  return out;
}

function utf8Field(text: string): Bytes {
  const bytes = encoder.encode(text);
  if (bytes.length > 0xffff) throw new MqttProtocolError('string field too long');
  const out = new Uint8Array(bytes.length + 2);
  out[0] = bytes.length >> 8;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

function packet(header: number, parts: Bytes[]): Bytes {
  const body = parts.reduce((sum, part) => sum + part.length, 0);
  const prefix = [header, ...lengthBytes(body)];
  const out = new Uint8Array(prefix.length + body);
  out.set(prefix, 0);
  let offset = prefix.length;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function u16(value: number): Bytes {
  return Uint8Array.of(value >> 8, value & 0xff);
}

/** CONNECT with a clean session and no credentials or will. */
export function encodeConnect(clientId: string, keepAliveSeconds: number): Bytes {
  const variable = Uint8Array.of(0, 4, 0x4d, 0x51, 0x54, 0x54, 4, 0x02, keepAliveSeconds >> 8, keepAliveSeconds & 0xff);
  return packet(TYPE_CONNECT << 4, [variable, utf8Field(clientId)]);
}

/** SUBSCRIBE at QoS 0. */
export function encodeSubscribe(packetId: number, topics: string[]): Bytes {
  const parts: Bytes[] = [u16(packetId)];
  for (const topic of topics) parts.push(utf8Field(topic), Uint8Array.of(0));
  return packet((TYPE_SUBSCRIBE << 4) | 0x02, parts);
}

export function encodeUnsubscribe(packetId: number, topics: string[]): Bytes {
  return packet((TYPE_UNSUBSCRIBE << 4) | 0x02, [u16(packetId), ...topics.map(utf8Field)]);
}

/** PUBLISH at QoS 0, not retained. */
export function encodePublish(topic: string, payload: Bytes): Bytes {
  return packet(TYPE_PUBLISH << 4, [utf8Field(topic), payload]);
}

export const PINGREQ: Bytes = Uint8Array.of(0xc0, 0);
export const DISCONNECT: Bytes = Uint8Array.of(0xe0, 0);

/** Size of a PUBLISH packet for a topic and payload, header included. */
export function publishSize(topic: string, payloadBytes: number): number {
  const body = 2 + encoder.encode(topic).length + payloadBytes;
  return 1 + lengthBytes(body).length + body;
}

function parse(header: number, body: Bytes): MqttPacket {
  const code = header >> 4;
  switch (code) {
    case TYPE_CONNACK:
      if (body.length < 2) throw new MqttProtocolError('short CONNACK');
      return { type: 'connack', returnCode: body[1]! };
    case TYPE_PUBLISH: {
      if (body.length < 2) throw new MqttProtocolError('short PUBLISH');
      const topicLength = (body[0]! << 8) | body[1]!;
      let offset = 2 + topicLength;
      if (offset > body.length) throw new MqttProtocolError('bad PUBLISH topic length');
      const topic = decoder.decode(body.subarray(2, offset));
      if (((header >> 1) & 0x03) > 0) offset += 2;
      if (offset > body.length) throw new MqttProtocolError('short PUBLISH');
      return { type: 'publish', topic, payload: body.slice(offset) };
    }
    case TYPE_SUBACK:
      if (body.length < 3) throw new MqttProtocolError('short SUBACK');
      return { type: 'suback', packetId: (body[0]! << 8) | body[1]!, granted: [...body.subarray(2)] };
    case TYPE_UNSUBACK:
      if (body.length < 2) throw new MqttProtocolError('short UNSUBACK');
      return { type: 'unsuback', packetId: (body[0]! << 8) | body[1]! };
    case TYPE_PINGRESP:
      return { type: 'pingresp' };
    default:
      return { type: 'other', code };
  }
}

/** Splits the incoming byte stream into packets; WebSocket messages may carry partial or several packets. */
export class PacketReader {
  /** Received bytes not yet parsed live in data[start, end); appends grow it geometrically so reading is linear. */
  private data = new Uint8Array(0);
  private start = 0;
  private end = 0;

  constructor(private readonly maxPacketBytes: number) {}

  push(chunk: Bytes): MqttPacket[] {
    this.append(chunk);
    const packets: MqttPacket[] = [];
    const data = this.data;
    for (;;) {
      if (this.end - this.start < 2) break;
      let length = 0;
      let multiplier = 1;
      let index = this.start + 1;
      let complete = false;
      for (let i = 0; i < 4 && index < this.end; i++) {
        const byte = data[index++]!;
        length += (byte & 0x7f) * multiplier;
        multiplier *= 128;
        if ((byte & 0x80) === 0) {
          complete = true;
          break;
        }
        if (i === 3) throw new MqttProtocolError('malformed remaining length');
      }
      if (!complete) break;
      if (length > this.maxPacketBytes) throw new MqttProtocolError(`packet of ${length} bytes exceeds the limit`);
      if (this.end - index < length) break;
      packets.push(parse(data[this.start]!, data.slice(index, index + length)));
      this.start = index + length;
    }
    if (this.start === this.end) this.start = this.end = 0;
    return packets;
  }

  reset(): void {
    this.data = new Uint8Array(0);
    this.start = this.end = 0;
  }

  private append(chunk: Bytes): void {
    const pending = this.end - this.start;
    if (this.end + chunk.length > this.data.length) {
      const needed = pending + chunk.length;
      const next = needed <= this.data.length / 2 ? this.data : new Uint8Array(Math.max(needed * 2, 1024));
      if (next === this.data) this.data.copyWithin(0, this.start, this.end);
      else next.set(this.data.subarray(this.start, this.end), 0);
      this.data = next;
      this.start = 0;
      this.end = pending;
    }
    this.data.set(chunk, this.end);
    this.end += chunk.length;
  }
}
