import {
  createId,
  createLogger,
  isCanvasOp,
  isHistoryOp,
  isLayerOp,
  opAsset,
  MAX_LAYERS,
  type Asset,
  type AssetId,
  type CanvasOp,
  type CommittedOp,
  type DocumentSnapshot,
  type DrawOp,
  type FloorLayer,
  type LayerId,
  type LayerOp,
  type OpEnvelope,
  type OpId,
  type PeerId,
  type Rect,
  type SyncPayload,
} from '@tinta/shared';
import { getOpBounds } from '../render/bounds.js';
import { intersectRect, isEmptyRect } from '../render/rect.js';
import type { Context2D, RenderEnv, Surface } from '../render/types.js';
import { AssetStore } from './assets.js';
import { History } from './history.js';

const log = createLogger('engine:document');

const CHECKPOINT_INTERVAL = 20;
const MAX_CHECKPOINTS = 10;
/** Recent ops whose "before" pixels are kept so undoing or redoing them needs no replay. */
const MAX_PATCHES = 64;
/** Pixel budget of those kept patches, in canvases' worth. */
const PATCH_BUDGET_CANVASES = 2;

export interface Rasterizer {
  renderOp(ctx: Context2D, op: DrawOp, env: RenderEnv): void;
  /** `fillBackground` is false for upper layers, whose new area stays transparent. */
  renderCanvasOp(source: Surface, op: CanvasOp, env: RenderEnv, fillBackground?: boolean): Surface;
}

/** Layer properties, as shown in the layers panel. */
export interface LayerInfo {
  id: LayerId;
  name: string;
  visible: boolean;
  /** 0..1 */
  opacity: number;
  /** Group label in the layers panel; '' for none. Metadata only: it never changes how layers composite. */
  group: string;
}

export interface Layer extends LayerInfo {
  surface: Surface;
}

export interface SurfaceProvider {
  create(width: number, height: number): Surface;
  copy(source: Surface): Surface;
  fill(surface: Surface, color: string): void;
  /** A new surface holding `rect` of `source`. Optional: without it every undo replays from a checkpoint. */
  copyRect?(source: Surface, rect: Rect): Surface;
  /** Puts back pixels saved with copyRect at `rect`, replacing what is there. */
  restoreRect?(target: Surface, saved: Surface, rect: Rect): void;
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

export type DocumentChange =
  | { type: 'pixels' }
  | { type: 'size'; width: number; height: number }
  | { type: 'layers' }
  | { type: 'reset' };

/** The pixels a draw op covered on its layer before it painted, for undo/redo without replay. */
interface UndoPatch {
  layer: LayerId;
  rect: Rect;
  before: Surface | null;
  /** Layer pixel state (see `states`) before the op painted: redo can repaint while the layer is in it. */
  from: number;
  /** Layer pixel state right after the op painted: undo can restore while the layer is in it. */
  to: number;
}

interface Checkpoint {
  /** State after applying the first `count` history entries. */
  count: number;
  layers: Layer[];
}

function layersSignature(layers: readonly Layer[]): string {
  return layers.map((l) => `${l.id}|${l.name}|${l.visible ? 1 : 0}|${l.opacity}|${l.group}`).join(';');
}

export function getContext(surface: Surface): Context2D {
  const ctx = surface.getContext('2d') as Context2D | null;
  if (!ctx) throw new Error('2D canvas context unavailable');
  return ctx;
}

function referencedAssets(ops: readonly CommittedOp[]): Set<AssetId> {
  const ids = new Set<AssetId>();
  for (const entry of ops) {
    const asset = opAsset(entry.op);
    if (asset) ids.add(asset);
  }
  return ids;
}

/**
 * The shared raster document: a floor layer stack plus a replayable, undoable op timeline.
 * Draw ops paint into one layer; canvas ops apply to every layer; layer ops change the stack.
 * All mutations are serialized through an internal queue because ops may wait for assets to decode.
 */
export class PaintDocument {
  docId: string;
  private history: History;
  private floor: { seq: number; layers: Layer[]; pngs: string[] | null };
  private stack: Layer[];
  private composite: Surface | null = null;
  private checkpoints: Checkpoint[] = [];
  private patches = new Map<OpId, UndoPatch>();
  private patchPixels = 0;
  /**
   * Token per layer naming its current pixels: a new one on every change, and the earlier one again when undo or
   * redo in place brings back pixels it had (so several undos in a row each find their patch still valid).
   */
  private readonly states = new Map<LayerId, number>();
  private stateCounter = 0;
  /**
   * Surfaces also held by the floor, a checkpoint or another layer. Stacks share surfaces (copy-on-write), so a
   * frozen surface is copied the first time an op paints on it; untouched layers cost nothing per checkpoint.
   */
  private readonly frozen = new WeakSet<Surface>();
  /** Bumped when a layer's pixels change; `epoch` when every layer may have changed (rebuild, load, canvas ops). */
  private readonly revisions = new Map<LayerId, number>();
  private epoch = 0;
  private queue: Promise<void> = Promise.resolve();
  private readonly listeners = new Set<(change: DocumentChange) => void>();
  private readonly env: RenderEnv;

  private constructor(
    private readonly deps: DocumentDeps,
    docId: string,
    floor: Layer[],
    floorSeq: number,
  ) {
    this.docId = docId;
    this.floor = { seq: floorSeq, layers: this.freeze(floor), pngs: null };
    this.stack = this.copyStack(floor);
    this.history = new History(floorSeq);
    this.env = {
      getAsset: (id) => deps.assets.image(id),
      createSurface: (width, height) => deps.surfaces.create(width, height),
    };
  }

  static blank(deps: DocumentDeps, width: number, height: number, background = '#ffffff'): PaintDocument {
    const surface = deps.surfaces.create(width, height);
    deps.surfaces.fill(surface, background);
    return new PaintDocument(deps, createId(), [{ id: createId(), name: '', visible: true, opacity: 1, group: '', surface }], 0);
  }

  get width(): number {
    return this.stack[0]!.surface.width;
  }

  get height(): number {
    return this.stack[0]!.surface.height;
  }

  /** Bottom to top. */
  get layers(): LayerInfo[] {
    return this.stack.map(({ id, name, visible, opacity, group }) => ({ id, name, visible, opacity, group }));
  }

  /** Changes whenever the pixels of layer `id` may have changed (for thumbnails). */
  layerRevision(id: LayerId): string {
    return `${this.epoch}:${this.revisions.get(id) ?? 0}`;
  }

  private touch(id: LayerId): void {
    this.revisions.set(id, (this.revisions.get(id) ?? 0) + 1);
    this.states.set(id, ++this.stateCounter);
  }

  private stateOf(id: LayerId): number {
    return this.states.get(id) ?? 0;
  }

  /** Live layer surfaces (bottom to top). Treat as read-only; they change after any commit. */
  get layerStack(): readonly Layer[] {
    return this.stack;
  }

  layerSurface(id: LayerId): Surface | null {
    return this.stack.find((l) => l.id === id)?.surface ?? null;
  }

  layerIndex(id: LayerId): number {
    return this.stack.findIndex((l) => l.id === id);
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

  /** The visible layers composited (with their opacity). Treat as read-only; it may be replaced after any change. */
  get surface(): Surface {
    if (!this.composite) this.composite = this.flatten(this.stack);
    return this.composite;
  }

  /** Composites visible layers bottom to top onto a new transparent surface. */
  flatten(layers: readonly Layer[], background: string | null = null): Surface {
    const out = this.deps.surfaces.create(this.width, this.height);
    if (background) this.deps.surfaces.fill(out, background);
    const ctx = getContext(out);
    for (const layer of layers) {
      if (!layer.visible || layer.opacity <= 0) continue;
      ctx.globalAlpha = layer.opacity;
      ctx.drawImage(layer.surface, 0, 0);
    }
    ctx.globalAlpha = 1;
    return out;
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
      const layers = await Promise.all(
        snapshot.floor.layers.map(async (l): Promise<Layer> => ({
          id: l.id,
          name: l.name,
          visible: l.visible,
          opacity: l.opacity,
          group: l.group ?? '',
          surface: await this.deps.codec.decodePng(l.image),
        })),
      );
      if (layers.length === 0) throw new Error('snapshot has no layers');
      await Promise.all(snapshot.assets.map((asset) => this.deps.assets.add(asset)));
      this.docId = snapshot.docId;
      this.floor = { seq: snapshot.floor.seq, layers: this.freeze(layers), pngs: snapshot.floor.layers.map((l) => l.image) };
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
    if (floor.pngs === null) floor.pngs = await Promise.all(floor.layers.map((l) => this.deps.codec.encodePng(l.surface)));
    const pngs = floor.pngs;
    const layers: FloorLayer[] = floor.layers.map((l, i) => ({ id: l.id, name: l.name, visible: l.visible, opacity: l.opacity, ...(l.group ? { group: l.group } : {}), image: pngs[i]! }));
    const history = [...this.history.list()];
    const bottom = floor.layers[0]!.surface;
    return {
      docId: this.docId,
      seq: this.history.seq,
      floor: { seq: floor.seq, width: bottom.width, height: bottom.height, layers },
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
    const before = { width: this.width, height: this.height, layers: layersSignature(this.stack) };
    for (const entry of ops) {
      if (entry.seq <= this.history.seq) {
        log.warn(`ignoring stale op seq ${entry.seq} (document at ${this.history.seq})`);
        continue;
      }
      const asset = opAsset(entry.op);
      if (asset) await this.deps.assets.whenReady(asset);
      const result = this.history.apply(entry);
      if (result.type === 'append') {
        this.stack = this.paintEntry(this.stack, result.index);
        this.composite = null;
        this.maybeCheckpoint(result.index + 1);
      } else if (result.type === 'rebuild') {
        if (!this.toggleInPlace(result.index)) this.rebuildFrom(result.index);
      }
      const compact = this.history.takeCompaction();
      if (compact > 0) this.compact(compact);
    }
    if (this.width !== before.width || this.height !== before.height) {
      this.emit({ type: 'size', width: this.width, height: this.height });
    }
    if (layersSignature(this.stack) !== before.layers) this.emit({ type: 'layers' });
    this.emit({ type: 'pixels' });
  }

  /**
   * Applies history entry `index` to `layers` (an owned stack: draw ops mutate its surfaces in place).
   * Returns the stack to keep using; canvas and layer ops return a new array.
   */
  private paintEntry(layers: Layer[], index: number, record = true): Layer[] {
    if (!this.history.isActiveAt(index)) return layers;
    const entry = this.history.at(index)!;
    const op = entry.op;
    if (isHistoryOp(op)) return layers;
    try {
      if (isCanvasOp(op)) {
        this.epoch++;
        if (op.kind === 'new-document') {
          const surface = this.deps.rasterizer.renderCanvasOp(layers[0]!.surface, op, this.env);
          return [{ id: entry.id, name: '', visible: true, opacity: 1, group: '', surface }];
        }
        return layers.map((l, i) => ({ ...l, surface: this.deps.rasterizer.renderCanvasOp(l.surface, op, this.env, i === 0) }));
      }
      if (isLayerOp(op)) return this.applyLayerOp(layers, op);
      const index = op.layer === undefined ? 0 : layers.findIndex((l) => l.id === op.layer);
      if (index >= 0) {
        const id = layers[index]!.id;
        const saved = record && op.layer !== undefined ? this.capture(layers[index]!.surface, op) : null;
        const from = this.stateOf(id);
        this.deps.rasterizer.renderOp(getContext(this.own(layers, index)), op, this.env);
        this.touch(id);
        if (saved) this.keepPatch(entry.id, { layer: id, ...saved, from, to: this.stateOf(id) });
      }
    } catch (error) {
      log.error(`failed to render ${op.kind} op`, error);
    }
    return layers;
  }

  private applyLayerOp(layers: Layer[], op: LayerOp): Layer[] {
    const at = (id: LayerId) => layers.findIndex((l) => l.id === id);
    const exists = (id: LayerId) => at(id) >= 0;
    const clamp = (index: number, length: number) => Math.max(0, Math.min(length, Math.floor(index)));
    switch (op.kind) {
      case 'add-layer': {
        if (layers.length >= MAX_LAYERS || exists(op.layer)) return layers;
        const next = [...layers];
        const surface = this.deps.surfaces.create(this.width, this.height);
        next.splice(clamp(op.index, layers.length), 0, { id: op.layer, name: op.name, visible: true, opacity: 1, group: op.group ?? '', surface });
        return next;
      }
      case 'delete-layer': {
        const i = at(op.layer);
        if (i < 0 || layers.length <= 1) return layers;
        return layers.filter((_, j) => j !== i);
      }
      case 'duplicate-layer': {
        const i = at(op.source);
        if (i < 0 || layers.length >= MAX_LAYERS || exists(op.layer)) return layers;
        const source = layers[i]!;
        const next = [...layers];
        this.frozen.add(source.surface);
        next.splice(i + 1, 0, { ...source, id: op.layer, name: op.name });
        return next;
      }
      case 'move-layer': {
        const i = at(op.layer);
        if (i < 0) return layers;
        const next = [...layers];
        const [layer] = next.splice(i, 1);
        next.splice(clamp(op.index, next.length), 0, layer!);
        return next;
      }
      case 'set-layer': {
        const i = at(op.layer);
        if (i < 0) return layers;
        const next = [...layers];
        const cur = next[i]!;
        next[i] = {
          ...cur,
          name: op.name ?? cur.name,
          group: op.group ?? cur.group,
          visible: op.visible ?? cur.visible,
          opacity: op.opacity === undefined ? cur.opacity : Math.max(0, Math.min(1, op.opacity)),
        };
        return next;
      }
      case 'merge-down': {
        const i = at(op.layer);
        if (i <= 0) return layers;
        const next = [...layers];
        const upper = next[i]!;
        if (upper.visible && upper.opacity > 0) {
          this.touch(next[i - 1]!.id);
          const ctx = getContext(this.own(next, i - 1));
          ctx.save();
          ctx.globalAlpha = upper.opacity;
          ctx.globalCompositeOperation = 'source-over';
          ctx.drawImage(upper.surface, 0, 0);
          ctx.restore();
        }
        return next.filter((_, j) => j !== i);
      }
    }
  }

  /** A new stack sharing the surfaces of `layers`; painting goes through `own`, which copies frozen ones first. */
  private copyStack(layers: readonly Layer[]): Layer[] {
    return layers.map((l) => ({ ...l }));
  }

  private freeze(layers: Layer[]): Layer[] {
    for (const l of layers) this.frozen.add(l.surface);
    return layers;
  }

  /** The surface of `layers[index]`, made private to this stack so it can be painted in place. */
  private own(layers: Layer[], index: number): Surface {
    const layer = layers[index]!;
    if (!this.frozen.has(layer.surface)) return layer.surface;
    const surface = this.deps.surfaces.copy(layer.surface);
    layers[index] = { ...layer, surface };
    return surface;
  }

  /** Saves the part of `surface` that `op` may paint, or null when patches are unsupported or too big. */
  private capture(surface: Surface, op: DrawOp): { rect: Rect; before: Surface | null } | null {
    const { copyRect, restoreRect } = this.deps.surfaces;
    if (!copyRect || !restoreRect) return null;
    const canvas = { x: 0, y: 0, width: surface.width, height: surface.height };
    const rect = intersectRect(getOpBounds(op) ?? canvas, canvas);
    if (isEmptyRect(rect)) return { rect, before: null };
    if (rect.width * rect.height > this.patchBudget()) return null;
    return { rect, before: copyRect(surface, rect) };
  }

  private patchBudget(): number {
    return Math.max(8_000_000, this.width * this.height * PATCH_BUDGET_CANVASES);
  }

  private keepPatch(id: OpId, patch: UndoPatch): void {
    this.dropPatch(id);
    this.patches.set(id, patch);
    this.patchPixels += patch.rect.width * patch.rect.height;
    const budget = this.patchBudget();
    for (const oldest of this.patches.keys()) {
      if (this.patches.size <= MAX_PATCHES && this.patchPixels <= budget) break;
      this.dropPatch(oldest);
    }
  }

  private dropPatch(id: OpId): void {
    const patch = this.patches.get(id);
    if (!patch) return;
    this.patches.delete(id);
    this.patchPixels -= patch.rect.width * patch.rect.height;
  }

  private clearPatches(): void {
    this.patches.clear();
    this.patchPixels = 0;
  }

  /**
   * Undo/redo of history entry `index` without replaying, when nothing active after it touches its layer or the
   * layer stack: undo puts back the pixels the op covered, redo paints it again on top. Both give exactly the
   * replayed result. Returns false (caller replays) when that does not apply.
   */
  private toggleInPlace(index: number): boolean {
    const restoreRect = this.deps.surfaces.restoreRect;
    const entry = this.history.at(index);
    if (!entry || !restoreRect) return false;
    const op = entry.op;
    if (isHistoryOp(op) || isCanvasOp(op) || isLayerOp(op) || op.layer === undefined) return false;
    const layerId = op.layer;
    for (let i = index + 1; i < this.history.length; i++) {
      const later = this.history.at(i)!.op;
      if (isHistoryOp(later) || !this.history.isActiveAt(i)) continue;
      if (isCanvasOp(later) || isLayerOp(later) || later.layer === undefined || later.layer === layerId) return false;
    }
    const patch = this.patches.get(entry.id);
    const at = this.stack.findIndex((l) => l.id === layerId);
    if (!patch || at < 0) return false;
    const state = this.stateOf(layerId);
    if (this.history.isActiveAt(index)) {
      if (state !== patch.from) return false;
      this.stack = this.paintEntry(this.stack, index, false);
      this.states.set(layerId, patch.to);
    } else {
      if (state !== patch.to) return false;
      if (patch.before) restoreRect(this.own(this.stack, at), patch.before, patch.rect);
      this.touch(layerId);
      this.states.set(layerId, patch.from);
    }
    this.checkpoints = this.checkpoints.filter((cp) => cp.count <= index);
    this.composite = null;
    return true;
  }

  private rebuildFrom(index: number): void {
    this.epoch++;
    this.clearPatches();
    this.checkpoints = this.checkpoints.filter((cp) => cp.count <= index);
    const start = this.checkpoints[this.checkpoints.length - 1] ?? { count: 0, layers: this.floor.layers };
    let layers = this.copyStack(start.layers);
    for (let i = start.count; i < this.history.length; i++) {
      layers = this.paintEntry(layers, i);
      this.maybeCheckpoint(i + 1, layers);
    }
    this.stack = layers;
    this.composite = null;
  }

  private maybeCheckpoint(count: number, layers: Layer[] = this.stack): void {
    if (count % CHECKPOINT_INTERVAL !== 0) return;
    if (this.checkpoints.some((cp) => cp.count === count)) return;
    this.checkpoints.push({ count, layers: this.freeze(this.copyStack(layers)) });
    if (this.checkpoints.length > MAX_CHECKPOINTS) {
      // Thin out older checkpoints, always keeping the newest one.
      const newest = this.checkpoints[this.checkpoints.length - 1]!;
      this.checkpoints = this.checkpoints.filter((_, i) => i % 2 === 1 && i !== this.checkpoints.length - 1);
      this.checkpoints.push(newest);
    }
  }

  private compact(count: number): void {
    const checkpoint = this.checkpoints.find((cp) => cp.count === count);
    let floor: Layer[];
    if (checkpoint) {
      floor = checkpoint.layers;
    } else {
      floor = this.copyStack(this.floor.layers);
      for (let i = 0; i < count; i++) floor = this.paintEntry(floor, i, false);
    }
    const lastBaked = this.history.at(count - 1)!;
    const dropped = this.history.dropOldest(count);
    for (const entry of dropped) this.dropPatch(entry.id);
    this.floor = { seq: lastBaked.seq, layers: this.freeze(floor), pngs: null };
    this.checkpoints = this.checkpoints
      .filter((cp) => cp.count > count)
      .map((cp) => ({ count: cp.count - count, layers: cp.layers }));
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
