import type { Asset, SyncPayload } from './document.js';
import type { CommittedOp, OpEnvelope, OpId, PeerId } from './ops.js';
import type { CursorState, Participant, Preview } from './session.js';

/**
 * Messages exchanged over a peer link (WebRTC DataChannel or server relay).
 * Topology is a star: guests talk only to the host, the host fans out.
 * Channel: "reliable" (ordered) unless marked "unreliable" (unordered, no retransmits).
 */
export type GuestMessage =
  | { t: 'hello'; protocol: number; name: string; docId: string | null; lastSeq: number | null }
  /** Host ignores `envelope.author` and uses the link's peerId. */
  | { t: 'submit'; envelope: OpEnvelope }
  /** Must arrive before the submit of any op that references it. */
  | { t: 'asset'; asset: Asset }
  | { t: 'preview'; preview: Preview }
  /** unreliable */
  | { t: 'cursor'; cursor: CursorState }
  /** unreliable. `rttMs` reports the guest's last measured round trip so the host can publish it. */
  | { t: 'ping'; nonce: number; sentAt: number; rttMs?: number | null };

export type HostMessage =
  | { t: 'welcome'; you: Participant; participants: Participant[]; sync: SyncPayload }
  | { t: 'commit'; ops: CommittedOp[] }
  | { t: 'reject'; opId: OpId; reason: string }
  | { t: 'asset'; asset: Asset }
  | { t: 'preview'; author: PeerId; preview: Preview }
  /** unreliable */
  | { t: 'cursor'; author: PeerId; cursor: CursorState }
  | { t: 'participants'; participants: Participant[] }
  /** unreliable */
  | { t: 'pong'; nonce: number; sentAt: number }
  | { t: 'closing'; reason: 'host-left' | 'kicked' };

export type PeerMessage = GuestMessage | HostMessage;

const UNRELIABLE = new Set<PeerMessage['t']>(['cursor', 'ping', 'pong']);

export function isUnreliableMessage(msg: PeerMessage): boolean {
  return UNRELIABLE.has(msg.t);
}
