import { describe, expect, it } from 'vitest';
import { FrameDecoder, FrameEncoder, FramingError, MAX_FRAME_BYTES, encodeFrames, utf8Length } from '../src/framing.js';

const big = (chars: number, unit = 'x'): string => JSON.stringify({ t: 'asset', data: unit.repeat(chars) });

describe('framing', () => {
  it('sends small messages as a single plain JSON frame', () => {
    const json = JSON.stringify({ t: 'ping', nonce: 1, sentAt: 2 });
    expect(encodeFrames(json, '0')).toEqual([json]);
    expect(new FrameDecoder().push(json)).toBe(json);
  });

  it('chunks large messages under the frame limit and reassembles them', () => {
    const json = big(100_000);
    const frames = encodeFrames(json, 'a');
    expect(frames.length).toBeGreaterThan(6);
    for (const frame of frames) expect(utf8Length(frame)).toBeLessThanOrEqual(MAX_FRAME_BYTES);
    const decoder = new FrameDecoder();
    const out = frames.map((f) => decoder.push(f));
    expect(out.slice(0, -1).every((v) => v === null)).toBe(true);
    expect(out.at(-1)).toBe(json);
    expect(decoder.pendingMessages).toBe(0);
  });

  it('respects UTF-8 byte size and never splits surrogate pairs', () => {
    const json = big(30_000, 'é😀ç');
    const frames = encodeFrames(json, 'b', 1024);
    for (const frame of frames) {
      expect(utf8Length(frame)).toBeLessThanOrEqual(1024);
      const last = frame.charCodeAt(frame.length - 1);
      expect(last >= 0xd800 && last <= 0xdbff).toBe(false);
    }
    const decoder = new FrameDecoder();
    let result: string | null = null;
    for (const frame of frames) result = decoder.push(frame) ?? result;
    expect(result).toBe(json);
    expect(utf8Length(json)).toBe(new TextEncoder().encode(json).length);
  });

  it('reassembles messages whose chunks interleave', () => {
    const encoder = new FrameEncoder(256);
    const a = big(2000, 'a');
    const b = big(1500, 'b');
    const fa = encoder.encode(a);
    const fb = encoder.encode(b);
    const decoder = new FrameDecoder();
    const done: string[] = [];
    const max = Math.max(fa.length, fb.length);
    for (let i = 0; i < max; i++) {
      for (const frame of [fb[i], fa[i]]) {
        if (frame === undefined) continue;
        const json = decoder.push(frame);
        if (json !== null) done.push(json);
      }
    }
    expect(done).toEqual([b, a]);
  });

  it('accepts chunks of one message out of order', () => {
    const json = big(3000);
    const frames = encodeFrames(json, 'c', 512).reverse();
    const decoder = new FrameDecoder();
    let result: string | null = null;
    for (const frame of frames) result = decoder.push(frame) ?? result;
    expect(result).toBe(json);
  });

  it('drops oversize messages and recovers for later ones', () => {
    const decoder = new FrameDecoder({ maxMessageChars: 2000 });
    const frames = encodeFrames(big(5000), 'd', 512);
    expect(() => {
      for (const frame of frames) decoder.push(frame);
    }).toThrow(FramingError);
    expect(decoder.pendingMessages).toBe(0);
    const ok = big(1000);
    let result: string | null = null;
    for (const frame of encodeFrames(ok, 'e', 512)) result = decoder.push(frame) ?? result;
    expect(result).toBe(ok);
  });

  it('caps the total size of partial messages', () => {
    const decoder = new FrameDecoder({ maxMessageChars: 3000 });
    const first = encodeFrames(big(2500, 'a'), 'f', 512);
    const second = encodeFrames(big(2500, 'b'), 'g', 512);
    for (const frame of first.slice(0, -1)) decoder.push(frame);
    expect(() => {
      for (const frame of second.slice(0, -1)) decoder.push(frame);
    }).toThrow(/too large/);
  });

  it('limits the number of concurrent partial messages', () => {
    const decoder = new FrameDecoder({ maxPartials: 2 });
    decoder.push('~a:0:2:x');
    decoder.push('~b:0:2:x');
    expect(() => decoder.push('~c:0:2:x')).toThrow(/too many/);
  });

  it('rejects malformed and inconsistent frames', () => {
    const decoder = new FrameDecoder();
    expect(() => decoder.push('garbage')).toThrow(FramingError);
    expect(() => decoder.push('~a:3:2:x')).toThrow(FramingError);
    decoder.push('~a:0:3:x');
    expect(() => decoder.push('~a:0:3:x')).toThrow(/inconsistent/);
    expect(decoder.pendingMessages).toBe(0);
  });

  it('drops incomplete messages on reset', () => {
    const json = big(3000);
    const frames = encodeFrames(json, 'h', 512);
    const decoder = new FrameDecoder();
    decoder.push(frames[0]!);
    decoder.reset();
    expect(decoder.pendingMessages).toBe(0);
    expect(() => {
      for (const frame of frames.slice(1)) decoder.push(frame);
    }).not.toThrow();
    expect(decoder.pendingMessages).toBe(1);
  });
});
