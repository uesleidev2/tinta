import { describe, expect, it } from 'vitest';
import { BatchError, decodeBatch, encodeRecord } from '../src/mqtt/batch.js';
import { OrderedInbox } from '../src/mqtt/inbox.js';
import { PacketReader, encodeConnect, encodePublish, encodeSubscribe, publishSize, type MqttPacket } from '../src/mqtt/packets.js';
import type { WireRecord } from '../src/mqtt/batch.js';

/** Turns an outgoing PUBLISH into the incoming packet a broker would send back. */
function readAll(bytes: Uint8Array<ArrayBuffer>, chunk: number): MqttPacket[] {
  const reader = new PacketReader(1024 * 1024);
  const out: MqttPacket[] = [];
  for (let i = 0; i < bytes.length; i += chunk) out.push(...reader.push(bytes.slice(i, i + chunk)));
  return out;
}

describe('MQTT packets', () => {
  it('encodes CONNECT and SUBSCRIBE like MQTT 3.1.1', () => {
    const connect = encodeConnect('abc', 60);
    expect([...connect]).toEqual([0x10, 15, 0, 4, 0x4d, 0x51, 0x54, 0x54, 4, 0x02, 0, 60, 0, 3, 0x61, 0x62, 0x63]);
    const subscribe = encodeSubscribe(7, ['a/b']);
    expect([...subscribe]).toEqual([0x82, 8, 0, 7, 0, 3, 0x61, 0x2f, 0x62, 0]);
  });

  it('round-trips PUBLISH of any size through a byte stream split anywhere', () => {
    for (const size of [0, 1, 126, 127, 16_383, 16_384, 70_000]) {
      const payload = new Uint8Array(size).map((_, i) => i % 251);
      const packet = encodePublish('tinta/1/x', payload);
      expect(packet.length).toBe(publishSize('tinta/1/x', size));
      for (const chunk of [1, 7, packet.length]) {
        const packets = readAll(packet, chunk);
        expect(packets).toHaveLength(1);
        expect(packets[0]).toEqual({ type: 'publish', topic: 'tinta/1/x', payload });
      }
    }
  });

  it('reads several packets from one chunk and rejects oversized ones', () => {
    const both = new Uint8Array([...encodePublish('a', Uint8Array.of(1)), 0xd0, 0, 0x20, 2, 0, 0]);
    expect(readAll(both, both.length).map((p) => p.type)).toEqual(['publish', 'pingresp', 'connack']);
    const reader = new PacketReader(100);
    expect(() => reader.push(encodePublish('a', new Uint8Array(200)))).toThrow();
  });
});

describe('MQTT batches', () => {
  it('carries bodies verbatim, newlines and all', () => {
    const records: WireRecord[] = [
      { header: { k: 'relay', f: 'p1', s: 's1', q: 1 }, body: '{"a":"line\nbreak ✓"}' },
      { header: { k: 'ping', f: 'p1', s: 's1', q: 2 }, body: '' },
    ];
    expect(decodeBatch(records.map(encodeRecord).join(''))).toEqual(records);
    expect(() => decodeBatch('{"k":"ping"}\n0\n')).toThrow(BatchError);
    expect(() => decodeBatch('{"k":"ping","f":"a","s":"b","q":1}\n9\nshort')).toThrow(BatchError);
  });
});

describe('ordered inbox', () => {
  const rec = (s: string, q: number): WireRecord => ({ header: { k: 'relay', f: 'p', s, q }, body: `${s}${q}` });

  it('restores order per stream and drops repeats', () => {
    const got: string[] = [];
    const inbox = new OrderedInbox({ gapTimeoutMs: 1000 }, (_topic, r) => got.push(r.body));
    inbox.push('t', [rec('a', 2), rec('b', 1), rec('a', 3)]);
    expect(got).toEqual(['b1']);
    inbox.push('t', [rec('a', 1), rec('a', 2), rec('b', 1)]);
    expect(got).toEqual(['b1', 'a1', 'a2', 'a3']);
    inbox.close();
  });

  it('skips a sequence number lost on every broker after the gap timeout', async () => {
    const got: string[] = [];
    const inbox = new OrderedInbox({ gapTimeoutMs: 30 }, (_topic, r) => got.push(r.body));
    inbox.push('t', [rec('a', 1), rec('a', 3), rec('a', 4)]);
    expect(got).toEqual(['a1']);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(got).toEqual(['a1', 'a3', 'a4']);
    inbox.push('t', [rec('a', 2)]);
    expect(got).toEqual(['a1', 'a3', 'a4']);
    inbox.close();
  });
});
