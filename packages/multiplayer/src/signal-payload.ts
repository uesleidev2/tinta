import type { SignalPayload } from '@tinta/shared';

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const SDP_TYPES = new Set(['offer', 'answer', 'pranswer', 'rollback']);
const isOptionalString = (v: unknown): boolean => v === undefined || v === null || typeof v === 'string';

/** Shape check for negotiation payloads relayed from another (untrusted) peer. */
export function isSignalPayload(v: unknown): v is SignalPayload {
  if (!isObj(v)) return false;
  switch (v.type) {
    case 'restart':
      return true;
    case 'description': {
      const d = v.description;
      return isObj(d) && typeof d.type === 'string' && SDP_TYPES.has(d.type) && (d.sdp === undefined || typeof d.sdp === 'string');
    }
    case 'candidate': {
      const c = v.candidate;
      if (c === null) return true;
      return (
        isObj(c) &&
        typeof c.candidate === 'string' &&
        isOptionalString(c.sdpMid) &&
        isOptionalString(c.usernameFragment) &&
        (c.sdpMLineIndex === undefined || c.sdpMLineIndex === null || Number.isInteger(c.sdpMLineIndex))
      );
    }
    default:
      return false;
  }
}
