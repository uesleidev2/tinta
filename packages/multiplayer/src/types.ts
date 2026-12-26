import type {
  Asset,
  ChatMessage,
  CommittedOp,
  CursorState,
  LinkKind,
  OpEnvelope,
  OpId,
  Participant,
  PeerId,
  Preview,
  RoomClosedReason,
  SyncPayload,
} from '@tinta/shared';

export type SessionRole = 'solo' | 'host' | 'guest';

export type SessionStatus =
  /** Solo session, or host/guest while still talking to the signaling server. */
  | 'idle'
  | 'connecting'
  | 'connected'
  /** Link to the host (guest) or to the signaling server (host) dropped; retrying. */
  | 'reconnecting'
  | 'closed';

export interface SessionState {
  role: SessionRole;
  status: SessionStatus;
  roomCode: string | null;
  selfId: PeerId;
  /** Guest: how this client reaches the host. Host/solo: "local". */
  link: LinkKind;
  /** Guest: whether the host is currently reachable via signaling. */
  hostOnline: boolean;
  rttMs: number | null;
}

export type SessionCloseReason =
  | RoomClosedReason
  | 'left'
  | 'kicked'
  | 'connection-lost'
  | 'protocol-mismatch'
  | 'not-found'
  | 'full';

/** Supplied by the app (backed by the drawing engine) so the host can bring joining guests up to date. */
export interface DocumentProvider {
  /**
   * Called on the host when a guest says hello. Return an incremental sync when `docId` matches and
   * every op after `lastSeq` is still retained, otherwise a full snapshot.
   */
  getSync(request: { docId: string | null; lastSeq: number | null }): Promise<SyncPayload>;
  /** Returns the decoded-on-demand asset for forwarding, or null if unknown. */
  getAsset(id: string): Asset | null;
}

export interface SessionEvents {
  state: (state: SessionState) => void;
  participants: (participants: Participant[]) => void;
  /** Guest only: the document must be replaced (full) or caught up (incremental). Emitted before any commit. */
  sync: (payload: SyncPayload) => void;
  /** Ops in strictly increasing seq order, for every role (including the author's own ops). */
  commit: (ops: CommittedOp[]) => void;
  /** The host refused one of this client's ops. The app must drop its pending local copy. */
  reject: (opId: OpId, reason: string) => void;
  asset: (asset: Asset) => void;
  preview: (author: PeerId, preview: Preview) => void;
  cursor: (author: PeerId, cursor: CursorState) => void;
  /**
   * Every chat line in the room, including this client's own (emitted locally right away).
   * `replay` marks lines from before this guest (re)connected, delivered with the welcome.
   */
  chat: (message: ChatMessage, replay: boolean) => void;
  closed: (reason: SessionCloseReason) => void;
}

export interface Session {
  readonly role: SessionRole;
  getState(): SessionState;
  getParticipants(): Participant[];
  on<E extends keyof SessionEvents>(event: E, listener: SessionEvents[E]): () => void;
  /** Queue an op for sequencing. The op comes back through the "commit" event (or "reject"). */
  submit(envelope: OpEnvelope): void;
  /** Must be called before submitting an op that references the asset. */
  shareAsset(asset: Asset): void;
  sendPreview(preview: Preview): void;
  /** Throttled internally to ~30 Hz; latest value wins. */
  sendCursor(cursor: CursorState): void;
  /** Sends a chat line. Returns the message as emitted locally, or null when it is empty or cannot be sent. */
  sendChat(text: string): ChatMessage | null;
  /** Host only. */
  kick(peerId: PeerId): void;
  /** Leave (guest) or close (host) the room. Solo: no-op. Emits "closed" with reason "left". */
  leave(): void;
}

/** Resolved by createHostSession once the room exists. */
export interface HostSession extends Session {
  readonly role: 'host';
  /** Normalized room code ("K7P4QX"); format with formatRoomCode for display. */
  readonly inviteCode: string;
}

/**
 * Resolved by createGuestSession after the host's welcome. The welcome's sync is exposed here and is not
 * emitted as a "sync" event; "sync" fires only for later resyncs. getState()/getParticipants() are current at
 * resolution, and no event fires before the app had a chance to attach listeners.
 */
export interface GuestSession extends Session {
  readonly role: 'guest';
  readonly initialSync: SyncPayload;
}

export interface SoloSessionOptions {
  selfId: PeerId;
  startSeq: number;
  history: Array<{ id: OpId; author: PeerId }>;
}

export interface SessionOptions {
  /** Base URL of the signaling server, e.g. "" for same-origin or "http://192.168.0.10:5174". */
  signalingUrl: string;
  name: string;
  /** This client's peer id (createId()), stable for the lifetime of the tab. Used as op author. */
  selfId: PeerId;
}

export interface HostSessionOptions extends SessionOptions {
  documentProvider: DocumentProvider;
  /** Seq of the last op already in the document, so numbering continues across solo -> host. */
  startSeq: number;
  /** Ids of ops already in the document history with their authors (to validate undo/redo targets). */
  history: Array<{ id: OpId; author: PeerId }>;
}

export interface GuestSessionOptions extends SessionOptions {
  roomCode: string;
}
