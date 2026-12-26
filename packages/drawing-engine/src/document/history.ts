import {
  HISTORY_COMPACT_BATCH,
  HISTORY_LIMIT,
  isHistoryOp,
  type CommittedOp,
  type OpEnvelope,
  type OpId,
  type PeerId,
} from '@tinta/shared';

export type ApplyResult =
  /** A new paint/canvas op was appended at the end. */
  | { type: 'append'; index: number }
  /** An undo/redo flipped an earlier op; the bitmap must be rebuilt from `index`. */
  | { type: 'rebuild'; index: number }
  /** Recorded (for replay fidelity) but changes nothing visible. */
  | { type: 'noop' };

/**
 * Pure timeline bookkeeping: ordered committed ops, which paint ops are active (not undone),
 * per-author undo/redo targets, and deterministic compaction. Knows nothing about pixels.
 */
export class History {
  private entries: CommittedOp[] = [];
  private readonly active = new Map<OpId, boolean>();
  private readonly positions = new Map<OpId, number>();
  /** Number of entries removed by compaction; absolute index = removed + local index. */
  private removed = 0;
  private lastSeq: number;

  constructor(
    startSeq = 0,
    private readonly limit = HISTORY_LIMIT,
    private readonly batch = HISTORY_COMPACT_BATCH,
  ) {
    this.lastSeq = startSeq;
  }

  get seq(): number {
    return this.lastSeq;
  }

  get length(): number {
    return this.entries.length;
  }

  list(): readonly CommittedOp[] {
    return this.entries;
  }

  at(index: number): CommittedOp | undefined {
    return this.entries[index];
  }

  has(id: OpId): boolean {
    return this.positions.has(id);
  }

  /** True when the entry at `index` paints (a non-history op that is not undone). */
  isActiveAt(index: number): boolean {
    const entry = this.entries[index];
    if (!entry || isHistoryOp(entry.op)) return false;
    return this.active.get(entry.id) === true;
  }

  apply(entry: CommittedOp): ApplyResult {
    if (entry.seq <= this.lastSeq) {
      throw new Error(`History: out-of-order op seq ${entry.seq} after ${this.lastSeq}`);
    }
    this.lastSeq = entry.seq;
    const index = this.entries.length;
    this.entries.push(entry);
    this.positions.set(entry.id, this.removed + index);

    if (!isHistoryOp(entry.op)) {
      this.active.set(entry.id, true);
      return { type: 'append', index };
    }

    const targetIndex = this.indexOf(entry.op.target);
    if (targetIndex === null) return { type: 'noop' };
    const target = this.entries[targetIndex]!;
    if (target.author !== entry.author || isHistoryOp(target.op)) return { type: 'noop' };
    const nextActive = entry.op.kind === 'redo';
    if (this.active.get(target.id) === nextActive) return { type: 'noop' };
    this.active.set(target.id, nextActive);
    return { type: 'rebuild', index: targetIndex };
  }

  /**
   * Bakes the oldest batch when over the limit. Returns how many entries were removed (0 if none).
   * Called after every single op so every peer compacts at the same seq.
   */
  takeCompaction(): number {
    if (this.entries.length <= this.limit) return 0;
    return Math.min(this.batch, this.entries.length);
  }

  /** Drops the first `count` entries (after the caller baked them into the floor). */
  dropOldest(count: number): CommittedOp[] {
    const dropped = this.entries.splice(0, count);
    for (const entry of dropped) {
      this.positions.delete(entry.id);
      this.active.delete(entry.id);
    }
    this.removed += count;
    return dropped;
  }

  /** Newest active op by `author`, considering their not-yet-committed ops in order. */
  undoTarget(author: PeerId, pending: readonly OpEnvelope[] = []): OpId | null {
    const view = this.authorView(author, pending);
    for (let i = view.ops.length - 1; i >= 0; i--) {
      const id = view.ops[i]!;
      if (view.active.get(id)) return id;
    }
    return null;
  }

  redoTarget(author: PeerId, pending: readonly OpEnvelope[] = []): OpId | null {
    const view = this.authorView(author, pending);
    return view.redo.length > 0 ? view.redo[view.redo.length - 1]! : null;
  }

  private indexOf(id: OpId): number | null {
    const abs = this.positions.get(id);
    return abs === undefined ? null : abs - this.removed;
  }

  private authorView(author: PeerId, pending: readonly OpEnvelope[]) {
    const ops: OpId[] = [];
    const active = new Map<OpId, boolean>();
    let redo: OpId[] = [];
    const visit = (envelope: OpEnvelope): void => {
      if (envelope.author !== author) return;
      const op = envelope.op;
      if (!isHistoryOp(op)) {
        ops.push(envelope.id);
        active.set(envelope.id, true);
        redo = [];
        return;
      }
      if (!active.has(op.target)) return;
      if (op.kind === 'undo') {
        if (active.get(op.target)) {
          active.set(op.target, false);
          redo.push(op.target);
        }
      } else if (!active.get(op.target)) {
        active.set(op.target, true);
        if (redo[redo.length - 1] === op.target) redo.pop();
        else redo = redo.filter((id) => id !== op.target);
      }
    };
    for (const entry of this.entries) visit(entry);
    for (const envelope of pending) visit(envelope);
    return { ops, active, redo };
  }
}
