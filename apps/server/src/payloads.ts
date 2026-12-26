import { isId, sanitizeName, type PeerId, type SignalPayload } from '@tinta/shared';

/* Runtime parsers for client payloads. They rebuild values from known fields so nothing unexpected is forwarded. */

type Obj = Record<string, unknown>;

const MAX_ROOM_CODE_INPUT = 32;
const MAX_RESUME_TOKEN = 128;
const MAX_SDP_LENGTH = 64 * 1024;
const MAX_CANDIDATE_LENGTH = 2048;
const MAX_SDP_MID_LENGTH = 256;
const DESCRIPTION_TYPES = ['offer', 'answer', 'pranswer', 'rollback'] as const;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isShortString = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

export interface CreateRoomInput {
  protocol: number;
  name: string;
  peerId: PeerId;
}

export interface JoinRoomInput extends CreateRoomInput {
  roomCode: string;
}

export interface ResumeInput {
  protocol: number;
  roomCode: string;
  peerId: PeerId;
  resumeToken: string;
}

export function parseCreateRoom(raw: unknown): CreateRoomInput | null {
  if (!isObj(raw) || !Number.isInteger(raw.protocol) || !isId(raw.peerId)) return null;
  const name = sanitizeName(raw.name);
  return name === null ? null : { protocol: raw.protocol as number, name, peerId: raw.peerId };
}

export function parseJoinRoom(raw: unknown): JoinRoomInput | null {
  const base = parseCreateRoom(raw);
  if (!base || !isObj(raw) || !isShortString(raw.roomCode, MAX_ROOM_CODE_INPUT)) return null;
  return { ...base, roomCode: raw.roomCode };
}

export function parseResume(raw: unknown): ResumeInput | null {
  if (
    !isObj(raw) ||
    !Number.isInteger(raw.protocol) ||
    !isShortString(raw.roomCode, MAX_ROOM_CODE_INPUT) ||
    !isId(raw.peerId) ||
    typeof raw.resumeToken !== 'string' ||
    raw.resumeToken.length === 0 ||
    raw.resumeToken.length > MAX_RESUME_TOKEN
  ) {
    return null;
  }
  return { protocol: raw.protocol as number, roomCode: raw.roomCode, peerId: raw.peerId, resumeToken: raw.resumeToken };
}

export function parsePeek(raw: unknown): { roomCode: string } | null {
  return isObj(raw) && isShortString(raw.roomCode, MAX_ROOM_CODE_INPUT) ? { roomCode: raw.roomCode } : null;
}

export function parseKick(raw: unknown): { peerId: PeerId } | null {
  return isObj(raw) && isId(raw.peerId) ? { peerId: raw.peerId } : null;
}

export function parseSignal(raw: unknown): { to: PeerId; payload: SignalPayload } | null {
  if (!isObj(raw) || !isId(raw.to)) return null;
  const payload = parseSignalPayload(raw.payload);
  return payload ? { to: raw.to, payload } : null;
}

export type RelayParse = { ok: true; to: PeerId; data: string } | { ok: false; reason: 'invalid' | 'too-large' };

export function parseRelay(raw: unknown, maxBytes: number): RelayParse {
  if (!isObj(raw) || !isId(raw.to) || typeof raw.data !== 'string') return { ok: false, reason: 'invalid' };
  const data = raw.data;
  if (data.length > maxBytes || Buffer.byteLength(data, 'utf8') > maxBytes) return { ok: false, reason: 'too-large' };
  return { ok: true, to: raw.to, data };
}

function parseSignalPayload(raw: unknown): SignalPayload | null {
  if (!isObj(raw)) return null;
  switch (raw.type) {
    case 'description': {
      const d = raw.description;
      if (!isObj(d)) return null;
      const type = DESCRIPTION_TYPES.find((t) => t === d.type);
      if (!type) return null;
      if (d.sdp === undefined) return { type: 'description', description: { type } };
      return isShortString(d.sdp, MAX_SDP_LENGTH) ? { type: 'description', description: { type, sdp: d.sdp } } : null;
    }
    case 'candidate': {
      const c = raw.candidate;
      if (c === null) return { type: 'candidate', candidate: null };
      if (!isObj(c) || !isShortString(c.candidate, MAX_CANDIDATE_LENGTH)) return null;
      const candidate: NonNullable<Extract<SignalPayload, { type: 'candidate' }>['candidate']> = { candidate: c.candidate };
      if (!optionalNullable(c.sdpMid, (v) => isShortString(v, MAX_SDP_MID_LENGTH))) return null;
      if (!optionalNullable(c.sdpMLineIndex, (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 0xffff)) return null;
      if (!optionalNullable(c.usernameFragment, (v) => isShortString(v, MAX_SDP_MID_LENGTH))) return null;
      if (c.sdpMid !== undefined) candidate.sdpMid = c.sdpMid as string | null;
      if (c.sdpMLineIndex !== undefined) candidate.sdpMLineIndex = c.sdpMLineIndex as number | null;
      if (c.usernameFragment !== undefined) candidate.usernameFragment = c.usernameFragment as string | null;
      return { type: 'candidate', candidate };
    }
    case 'restart':
      return { type: 'restart' };
    default:
      return null;
  }
}

function optionalNullable(v: unknown, check: (v: unknown) => boolean): boolean {
  return v === undefined || v === null || check(v);
}
