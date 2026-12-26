import { HISTORY_LIMIT, isOpEnvelope, opAsset, type CommittedOp, type OpId, type PeerId } from '@tinta/shared';

export type SubmitResult =
  | { status: 'accepted'; op: CommittedOp }
  /** Already sequenced (a resubmission after reconnect); silently ignored. */
  | { status: 'duplicate'; opId: OpId }
  /** opId is null when the envelope is too malformed to identify. */
  | { status: 'rejected'; opId: OpId | null; reason: string };

export interface SequencerOptions {
  /** Seq of the last op already in the document; the next op gets startSeq + 1. */
  startSeq: number;
  /** Ops already in the document history, oldest first. */
  history: ReadonlyArray<{ id: OpId; author: PeerId }>;
  /** Receives every accepted op, batched per microtask, in seq order. */
  onCommit(ops: CommittedOp[]): void;
  /** When given, image ops must reference an asset this returns true for. */
  hasAsset?(id: string): boolean;
  now?(): number;
  /** How many recent op ids are remembered for dedupe and undo/redo ownership. */
  retain?: number;
}

/** Host-side total ordering of ops. */
export class Sequencer {
  private seqValue: number;
  private readonly authors = new Map<OpId, PeerId>();
  private readonly retain: number;
  private readonly now: () => number;
  private batch: CommittedOp[] = [];
  private flushScheduled = false;
  private disposed = false;

  constructor(private readonly options: SequencerOptions) {
    this.seqValue = options.startSeq;
    this.retain = options.retain ?? HISTORY_LIMIT;
    this.now = options.now ?? Date.now;
    for (const { id, author } of options.history) this.remember(id, author);
  }

  /** Seq of the last op sequenced (possibly not yet delivered to onCommit). */
  get seq(): number {
    return this.seqValue;
  }

  /** author always wins over envelope.author: a guest cannot author ops for someone else. */
  submit(envelope: unknown, author: PeerId): SubmitResult {
    const raw = typeof envelope === 'object' && envelope !== null ? (envelope as Record<string, unknown>) : null;
    const rawId = raw && typeof raw.id === 'string' ? raw.id : null;
    const candidate = raw ? { ...raw, author } : envelope;
    if (!isOpEnvelope(candidate)) return { status: 'rejected', opId: rawId, reason: 'invalid-op' };
    const { id, op } = candidate;
    if (this.authors.has(id)) return { status: 'duplicate', opId: id };

    if (op.kind === 'undo' || op.kind === 'redo') {
      const owner = this.authors.get(op.target);
      if (owner === undefined) return { status: 'rejected', opId: id, reason: 'unknown-target' };
      if (owner !== author) return { status: 'rejected', opId: id, reason: 'not-owner' };
    } else if (opAsset(op) !== null && this.options.hasAsset && !this.options.hasAsset(opAsset(op)!)) {
      return { status: 'rejected', opId: id, reason: 'unknown-asset' };
    }

    const committed: CommittedOp = { id, author, op, seq: ++this.seqValue, time: this.now() };
    this.remember(id, author);
    this.batch.push(committed);
    this.scheduleFlush();
    return { status: 'accepted', op: committed };
  }

  /** Stops delivering batches (pending ones are dropped). */
  dispose(): void {
    this.disposed = true;
    this.batch = [];
  }

  private remember(id: OpId, author: PeerId): void {
    this.authors.delete(id);
    this.authors.set(id, author);
    while (this.authors.size > this.retain) {
      const oldest = this.authors.keys().next().value;
      if (oldest === undefined) break;
      this.authors.delete(oldest);
    }
  }

  private scheduleFlush(): void {
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    queueMicrotask(() => {
      this.flushScheduled = false;
      if (this.disposed || this.batch.length === 0) return;
      const ops = this.batch;
      this.batch = [];
      this.options.onCommit(ops);
    });
  }
}
