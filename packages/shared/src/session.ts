import type { BrushKind, Color, OpId, PeerId, Rect, ShapeOp, StrokeTool, TextOp } from './ops.js';

export type ParticipantRole = 'host' | 'guest';
export type LinkKind = 'local' | 'direct' | 'relay';

export interface Participant {
  peerId: PeerId;
  name: string;
  color: Color;
  role: ParticipantRole;
  /** How this participant reaches the host. The host itself is "local". */
  link: LinkKind;
  /** Round-trip time to the host in ms, when known. */
  rttMs: number | null;
}

export interface StrokeStyle {
  tool: StrokeTool;
  brush: BrushKind;
  color: Color;
  size: number;
  opacity: number;
  seed: number;
}

/**
 * Live, uncommitted work shown to other participants. `id` equals the OpId the work commits under,
 * so receivers drop the preview as soon as that op is committed.
 */
export type Preview =
  /** Stroke in progress. append=true adds points to the stroke with this id; false replaces them. */
  | { type: 'stroke'; id: OpId; style: StrokeStyle; points: number[]; append: boolean }
  /** Shape being dragged or edited before commit. */
  | { type: 'shape'; id: OpId; op: ShapeOp }
  /** Text box being edited before commit. */
  | { type: 'text'; id: OpId; op: TextOp }
  /** Selection marquee or floating selection bounds. */
  | { type: 'region'; id: OpId; rect: Rect }
  /** Discard the preview (cancelled tool, or work finished). */
  | { type: 'end'; id: OpId };

export interface CursorState {
  x: number;
  y: number;
  /** false when the pointer left the canvas. */
  visible: boolean;
  /** Per-sender counter stamped by the session, so receivers drop updates the unordered channel delivered late. */
  seq?: number;
  /** Sender's clock (ms) when the position was sampled, so receivers replay movement with its original timing. */
  t?: number;
}

/** A room chat line. The host stamps author, name, color and time; `id` is chosen by the sender. */
export interface ChatMessage {
  id: string;
  author: PeerId;
  name: string;
  color: Color;
  text: string;
  at: number;
}
