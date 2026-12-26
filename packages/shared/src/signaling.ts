import type { PeerId } from './ops.js';

/** Subset of RTCIceServer that is safe to serialize from the server. */
export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export type SignalingErrorCode =
  | 'invalid-request'
  | 'protocol-mismatch'
  | 'not-found'
  | 'full'
  | 'closed'
  | 'not-in-room'
  | 'rate-limited'
  | 'resume-failed';

export type Ack<T> = ({ ok: true } & T) | { ok: false; error: SignalingErrorCode; message?: string };

export interface RoomCredentials {
  roomCode: string;
  peerId: PeerId;
  /** Secret used to reclaim the same peerId after a signaling reconnect. */
  resumeToken: string;
  iceServers: IceServerConfig[];
}

export interface CreateRoomRequest {
  protocol: number;
  name: string;
  /** Client-generated id (createId()). Reusing the solo id keeps the author's existing ops undoable. */
  peerId: PeerId;
}
export type CreateRoomResponse = Ack<RoomCredentials>;

export interface JoinRoomRequest {
  protocol: number;
  roomCode: string;
  name: string;
  /** Client-generated id. The server answers "invalid-request" if another member already uses it. */
  peerId: PeerId;
}
export type JoinRoomResponse = Ack<RoomCredentials & { hostPeerId: PeerId; hostName: string }>;

export interface ResumeRequest {
  protocol: number;
  roomCode: string;
  peerId: PeerId;
  resumeToken: string;
}
export type ResumeResponse = Ack<RoomCredentials & { hostPeerId: PeerId; hostName: string }>;

export interface PeekRoomRequest {
  roomCode: string;
}
export type PeekRoomResponse = Ack<{ hostName: string; participantCount: number; capacity: number }>;

/** WebRTC negotiation payloads relayed verbatim between two peers. */
export type SignalPayload =
  | { type: 'description'; description: { type: 'offer' | 'answer' | 'pranswer' | 'rollback'; sdp?: string } }
  | { type: 'candidate'; candidate: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null; usernameFragment?: string | null } | null }
  /** Ask the other side to tear down and renegotiate the peer connection. */
  | { type: 'restart' };

export type RoomClosedReason = 'host-left' | 'host-timeout' | 'expired';

export interface ClientToServerEvents {
  'room:create': (req: CreateRoomRequest, ack: (res: CreateRoomResponse) => void) => void;
  'room:join': (req: JoinRoomRequest, ack: (res: JoinRoomResponse) => void) => void;
  'room:resume': (req: ResumeRequest, ack: (res: ResumeResponse) => void) => void;
  'room:peek': (req: PeekRoomRequest, ack: (res: PeekRoomResponse) => void) => void;
  'room:leave': () => void;
  /** Host only: remove a guest from the room. */
  'room:kick': (req: { peerId: PeerId }) => void;
  signal: (msg: { to: PeerId; payload: SignalPayload }) => void;
  /** Fallback transport when WebRTC cannot connect: opaque peer frames relayed through the server. */
  relay: (msg: { to: PeerId; data: string }) => void;
}

export interface ServerToClientEvents {
  /** Sent to the host when a guest enters signaling (WebRTC not connected yet). */
  'peer:joined': (msg: { peerId: PeerId; name: string }) => void;
  /** Sent to the host and remaining guests when a peer leaves or times out. */
  'peer:left': (msg: { peerId: PeerId; reason: 'left' | 'timeout' | 'kicked' }) => void;
  /** Sent to guests when the host's signaling connection drops or recovers (room survives a grace period). */
  'host:status': (msg: { online: boolean }) => void;
  'room:closed': (msg: { reason: RoomClosedReason }) => void;
  /** Sent to a guest the host removed. */
  'room:kicked': () => void;
  signal: (msg: { from: PeerId; payload: SignalPayload }) => void;
  relay: (msg: { from: PeerId; data: string }) => void;
}
