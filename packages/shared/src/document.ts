import type { AssetId, CommittedOp } from './ops.js';

export type AssetMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | 'image/bmp';

/** Binary image referenced by ImageOp. `data` is base64 (no data: prefix). */
export interface Asset {
  id: AssetId;
  mime: AssetMime;
  width: number;
  height: number;
  data: string;
}

/** Baked bitmap that every retained history op is replayed on top of. */
export interface DocumentFloor {
  /** Seq of the last op baked into this image (0 for a fresh document). */
  seq: number;
  width: number;
  height: number;
  /** base64 PNG */
  image: string;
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
