import {
  createId,
  createLogger,
  isCanvasOp,
  isHistoryOp,
  type Asset,
  type AssetId,
  type CanvasOp,
  type CommittedOp,
  type DocumentSnapshot,
  type DrawOp,
  type OpEnvelope,
  type OpId,
  type PeerId,
  type SyncPayload,
} from '@tinta/shared';
import type { Context2D, RenderEnv, Surface } from '../render/types.js';
import { AssetStore } from './assets.js';
import { History } from './history.js';

const log = createLogger('engine:document');

const CHECKPOINT_INTERVAL = 20;
const MAX_CHECKPOINTS = 10;

export interface Rasterizer {
  renderOp(ctx: Context2D, op: DrawOp, env: RenderEnv): void;
  renderCanvasOp(source: Surface, op: CanvasOp, env: RenderEnv): Surface;
}

export interface SurfaceProvider {
  create(width: number, height: number): Surface;
  copy(source: Surface): Surface;
  fill(surface: Surface, color: string): void;
}

export interface ImageCodec {
  /** base64 PNG of the surface (no data: prefix). */
  encodePng(surface: Surface): Promise<string>;
  /** Decodes a base64 PNG into a new surface. */
  decodePng(base64: string): Promise<Surface>;
}

export interface DocumentDeps {
  rasterizer: Rasterizer;
  surfaces: SurfaceProvider;
  codec: ImageCodec;
  assets: AssetStore;
}

export type DocumentChange = { type: 'pixels' } | { type: 'size'; width: number; height: number } | { type: 'reset' };

interface Checkpoint {
  /** State after applying the first `count` history entries. */
  count: number;
  surface: Surface;
}

export function getContext(surface: Surface): Context2D {
  const ctx = surface.getContext('2d') as Context2D | null;
  if (!ctx) throw new Error('2D canvas context unavailable');
  return ctx;
}

function referencedAssets(ops: readonly CommittedOp[]): Set<AssetId> {
  const ids = new Set<AssetId>();
  for (const entry of ops) if (entry.op.kind === 'image') ids.add(entry.op.asset);
  return ids;
}

/**
 * The shared raster document: a floor bitmap plus a replayable, undoable op timeline.
 * All mutations are serialized through an internal queue because ops may wait for assets to decode.
 */
export class PaintDocument {
  docId: string;
  private history: History;
  private floor: { seq: number; surface: Surface; png: string | null };
  private base: Surface;
  private checkpoints: Checkpoint[] = [];
  private queue: Promise<void> = Promise.resolve();
  private readonly listeners = new Set<(change: DocumentChange) => void>();
  private readonly env: RenderEnv;

  private constructor(
    private readonly deps: DocumentDeps,
    docId: string,
    floor: Surface,
    floorSeq: number,
  ) {
    this.docId = docId;
    this.floor = { seq: floorSeq, surface: floor, png: null };
    this.base = deps.surfaces.copy(floor);
    this.history = new History(floorSeq);
    this.env = {
      getAsset: (id) => deps.assets.image(id),
      createSurface: (width, height) => deps.surfaces.create(width, height),
    };
  }

  static blank(deps: DocumentDeps, width: number, height: number, background = '#ffffff'): PaintDocument {
    const floor = deps.surfaces.create(width, height);
    deps.surfaces.fill(floor, background);
    return new PaintDocument(deps, createId(), floor, 0);
  }

  get width(): number {
    return this.base.width;
  }

  get height(): number {
    return this.base.height;
  }

  get seq(): number {
    return this.history.seq;
  }

  get assets(): AssetStore {
    return this.deps.assets;
  }

  get renderEnv(): RenderEnv {
    return this.env;
  }

  /** The current composited document bitmap. Treat as read-only; it may be replaced after any change. */
  get surface(): Surface {
    return this.base;
  }

  on(listener: (change: DocumentChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Resolves once every queued mutation has been applied. */
  idle(): Promise<void> {
    return this.queue;
  }

  commit(ops: readonly CommittedOp[]): Promise<void> {
    return this.enqueue(() => this.applyCommitted(ops));
  }

  addAsset(asset: Asset): Promise<void> {
    return this.deps.assets.add(asset);
  }

  /** Replaces the whole document (guest joining, or full resync). */
  load(snapshot: DocumentSnapshot): Promise<void> {
    return this.enqueue(async () => {
      const floor = await this.deps.codec.decodePng(snapshot.floor.image);
      await Promise.all(snapshot.assets.map((asset) => this.deps.assets.add(asset)));
      this.docId = snapshot.docId;
      this.floor = { seq: snapshot.floor.seq, surface: floor, png: snapshot.floor.image };
      this.history = new History(snapshot.floor.seq);
      this.checkpoints = [];
      for (const entry of snapshot.history) this.history.apply(entry);
      this.rebuildFrom(0);
      this.emit({ type: 'reset' });
    });
  }

  /** Applies a host sync payload (full snapshot or incremental catch-up). */
  sync(payload: SyncPayload): Promise<void> {
    if (payload.type === 'full') return this.load(payload.snapshot);
    if (payload.docId !== this.docId) {
      return Promise.reject(new Error('incremental sync for a different document'));
    }
    for (const asset of payload.assets) void this.deps.assets.add(asset);
    return this.commit(payload.ops.filter((entry) => entry.seq > this.history.seq));
  }

  /** Builds the payload a joining or reconnecting peer needs. */
  async getSync(request: { docId: string | null; lastSeq: number | null }): Promise<SyncPayload> {
    await this.queue;
    const { docId, lastSeq } = request;
    if (docId === this.docId && lastSeq !== null && lastSeq >= this.floor.seq && lastSeq <= this.history.seq) {
      const ops = this.history.list().filter((entry) => entry.seq > lastSeq);
      return { type: 'incremental', docId: this.docId, ops, assets: this.collectAssets(ops) };
    }
    return { type: 'full', snapshot: await this.snapshot() };
  }

  async snapshot(): Promise<DocumentSnapshot> {
    await this.queue;
    const floor = this.floor;
    if (floor.png === null) floor.png = await this.deps.codec.encodePng(floor.surface);
    const history = [...this.history.list()];
    return {
      docId: this.docId,
      seq: this.history.seq,
      floor: { seq: floor.seq, width: floor.surface.width, height: floor.surface.height, image: floor.png },
      history,
      assets: this.collectAssets(history),
    };
  }

  undoTarget(author: PeerId, pending: readonly OpEnvelope[] = []): OpId | null {
    return this.history.undoTarget(author, pending);
  }

  redoTarget(author: PeerId, pending: readonly OpEnvelope[] = []): OpId | null {
    return this.history.redoTarget(author, pending);
  }

  /** Ids and authors of every retained op, for host-side undo validation. */
  historyIndex(): Array<{ id: OpId; author: PeerId }> {
    return this.history.list().map((entry) => ({ id: entry.id, author: entry.author }));
  }

  hasOp(id: OpId): boolean {
    return this.history.has(id);
  }

  private enqueue(task: () => Promise<void> | void): Promise<void> {
    const run = this.queue.then(task);
    this.queue = run.catch((error: unknown) => {
      log.error('document mutation failed', error);
    });
    return run;
  }

  private async applyCommitted(ops: readonly CommittedOp[]): Promise<void> {
    if (ops.length === 0) return;
    const before = { width: this.width, height: this.height };
    for (const entry of ops) {
      if (entry.seq <= this.history.seq) {
        log.warn(`ignoring stale op seq ${entry.seq} (document at ${this.history.seq})`);
        continue;
      }
      if (entry.op.kind === 'image') await this.deps.assets.whenReady(entry.op.asset);
      const result = this.history.apply(entry);
      if (result.type === 'append') {
        this.base = this.paintEntry(this.base, result.index);
        this.maybeCheckpoint(result.index + 1);
      } else if (result.type === 'rebuild') {
        this.rebuildFrom(result.index);
      }
      const compact = this.history.takeCompaction();
      if (compact > 0) this.compact(compact);
    }
    if (this.width !== before.width || this.height !== before.height) {
      this.emit({ type: 'size', width: this.width, height: this.height });
    }
    this.emit({ type: 'pixels' });
  }

  /** Paints history entry `index` onto `surface`. Returns the surface to keep using (canvas ops replace it). */
  private paintEntry(surface: Surface, index: number): Surface {
    if (!this.history.isActiveAt(index)) return surface;
    const { op } = this.history.at(index)!;
    if (isHistoryOp(op)) return surface;
    try {
      if (isCanvasOp(op)) return this.deps.rasterizer.renderCanvasOp(surface, op, this.env);
      this.deps.rasterizer.renderOp(getContext(surface), op, this.env);
    } catch (error) {
      log.error(`failed to render ${op.kind} op`, error);
    }
    return surface;
  }

  private rebuildFrom(index: number): void {
    this.checkpoints = this.checkpoints.filter((cp) => cp.count <= index);
    const start = this.checkpoints[this.checkpoints.length - 1] ?? { count: 0, surface: this.floor.surface };
    let surface = this.deps.surfaces.copy(start.surface);
    for (let i = start.count; i < this.history.length; i++) {
      surface = this.paintEntry(surface, i);
      this.maybeCheckpoint(i + 1, surface);
    }
    this.base = surface;
  }

  private maybeCheckpoint(count: number, surface: Surface = this.base): void {
    if (count % CHECKPOINT_INTERVAL !== 0) return;
    if (this.checkpoints.some((cp) => cp.count === count)) return;
    this.checkpoints.push({ count, surface: this.deps.surfaces.copy(surface) });
    if (this.checkpoints.length > MAX_CHECKPOINTS) {
      // Thin out older checkpoints, always keeping the newest one.
      const newest = this.checkpoints[this.checkpoints.length - 1]!;
      this.checkpoints = this.checkpoints.filter((_, i) => i % 2 === 1 && i !== this.checkpoints.length - 1);
      this.checkpoints.push(newest);
    }
  }

  private compact(count: number): void {
    const checkpoint = this.checkpoints.find((cp) => cp.count === count);
    let floor: Surface;
    if (checkpoint) {
      floor = checkpoint.surface;
    } else {
      floor = this.deps.surfaces.copy(this.floor.surface);
      for (let i = 0; i < count; i++) floor = this.paintEntry(floor, i);
    }
    const lastBaked = this.history.at(count - 1)!;
    const dropped = this.history.dropOldest(count);
    this.floor = { seq: lastBaked.seq, surface: floor, png: null };
    this.checkpoints = this.checkpoints
      .filter((cp) => cp.count > count)
      .map((cp) => ({ count: cp.count - count, surface: cp.surface }));
    const stillUsed = referencedAssets(this.history.list());
    const unused = [...referencedAssets(dropped)].filter((id) => !stillUsed.has(id));
    this.deps.assets.delete(unused);
  }

  private collectAssets(ops: readonly CommittedOp[]): Asset[] {
    const out: Asset[] = [];
    for (const id of referencedAssets(ops)) {
      const asset = this.deps.assets.get(id);
      if (asset) out.push(asset);
      else log.warn(`asset ${id} referenced by history is missing`);
    }
    return out;
  }

  private emit(change: DocumentChange): void {
    for (const listener of this.listeners) {
      try {
        listener(change);
      } catch (error) {
        log.error('document listener failed', error);
      }
    }
  }
}
