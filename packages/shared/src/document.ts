import type { AssetId, CommittedOp, LayerId } from './ops.js';

export type AssetMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | 'image/bmp';

/** Binary image referenced by ImageOp. `data` is base64 (no data: prefix). */
export interface Asset {
  id: AssetId;
  mime: AssetMime;
  width: number;
  height: number;
  data: string;
}

/** One baked layer of the floor. */
export interface FloorLayer {
  id: LayerId;
  name: string;
  visible: boolean;
  /** 0..1 */
  opacity: number;
  /** Group label; absent or '' for none. */
  group?: string;
  /** base64 PNG (with alpha) */
  image: string;
}

/** Baked layer stack that every retained history op is replayed on top of. */
export interface DocumentFloor {
  /** Seq of the last op baked into this image (0 for a fresh document). */
  seq: number;
  width: number;
  height: number;
  /** Bottom to top; never empty. */
  layers: FloorLayer[];
}

/**
 * Everything a peer needs to reconstruct the document and its undo history exactly:
 * replay `history` (in seq order, honouring undo/redo) on top of `floor`.
 */
export interface DocumentSnapshot {
  docId: string;
  /** Seq of the last committed op. */
  seq: number;
  floor: DocumentFloor;
  history: CommittedOp[];
  assets: Asset[];
}

export type SyncPayload =
  | { type: 'full'; snapshot: DocumentSnapshot }
  | { type: 'incremental'; docId: string; ops: CommittedOp[]; assets: Asset[] };
