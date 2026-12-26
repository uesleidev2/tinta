import { describe, expect, it } from 'vitest';
import { parseCreateRoom, parseJoinRoom, parseRelay, parseResume, parseSignal } from '../src/payloads.js';

describe('payload parsers', () => {
  it('sanitizes names and rejects malformed room requests', () => {
    expect(parseCreateRoom({ protocol: 1, name: '  Ana\u0007 ', peerId: 'abc123def456' })).toEqual({ protocol: 1, name: 'Ana', peerId: 'abc123def456' });
    expect(parseCreateRoom({ protocol: 1, name: '   ', peerId: 'abc123def456' })).toBeNull();
    expect(parseCreateRoom({ protocol: '1', name: 'Ana', peerId: 'abc123def456' })).toBeNull();
    expect(parseCreateRoom({ protocol: 1, name: 'Ana', peerId: 'NOT VALID' })).toBeNull();
    expect(parseCreateRoom(null)).toBeNull();
    expect(parseJoinRoom({ protocol: 1, name: 'Ana', peerId: 'abc123def456', roomCode: 42 })).toBeNull();
    expect(parseResume({ protocol: 1, roomCode: 'K7P4QX', peerId: 'abc123def456', resumeToken: '' })).toBeNull();
  });

  it('rebuilds signal payloads and drops unknown fields', () => {
    expect(
      parseSignal({ to: 'abc123def456', evil: true, payload: { type: 'description', description: { type: 'offer', sdp: 'v=0', x: 1 } } }),
    ).toEqual({ to: 'abc123def456', payload: { type: 'description', description: { type: 'offer', sdp: 'v=0' } } });
    expect(
      parseSignal({ to: 'abc123def456', payload: { type: 'candidate', candidate: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0, junk: 1 } } }),
    ).toEqual({ to: 'abc123def456', payload: { type: 'candidate', candidate: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 } } });
    expect(parseSignal({ to: 'abc123def456', payload: { type: 'candidate', candidate: null } })?.payload).toEqual({ type: 'candidate', candidate: null });
    expect(parseSignal({ to: 'abc123def456', payload: { type: 'restart', extra: 1 } })?.payload).toEqual({ type: 'restart' });
    expect(parseSignal({ to: 'abc123def456', payload: { type: 'description', description: { type: 'bogus' } } })).toBeNull();
    expect(parseSignal({ to: 'abc123def456', payload: { type: 'candidate', candidate: { candidate: 'c', sdpMLineIndex: -1 } } })).toBeNull();
    expect(parseSignal({ to: 'x', payload: { type: 'restart' } })).toBeNull();
  });

  it('caps relay frame size in bytes', () => {
    expect(parseRelay({ to: 'abc123def456', data: 'abcd' }, 4)).toEqual({ ok: true, to: 'abc123def456', data: 'abcd' });
    expect(parseRelay({ to: 'abc123def456', data: 'abcde' }, 4)).toEqual({ ok: false, reason: 'too-large' });
    expect(parseRelay({ to: 'abc123def456', data: 'ééé' }, 4)).toEqual({ ok: false, reason: 'too-large' });
    expect(parseRelay({ to: 'abc123def456', data: 7 }, 4)).toEqual({ ok: false, reason: 'invalid' });
  });
});
