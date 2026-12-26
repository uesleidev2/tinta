import { createLogger, type DrawOp, type LayerId, type OpId, type PeerId, type Preview, type Rect, type StrokeOp } from '@tinta/shared';
import type { Rasterizer } from './document/document.js';
import { IncrementalStroke } from './render/stroke-preview.js';
import type { Context2D, RenderEnv } from './render/types.js';

const log = createLogger('engine:overlay');

export type OverlayDrawer = (ctx: Context2D) => void;

type RemoteItem =
  /** `inc` caches a remote stroke's rasterized pixels so each new point paints only what changed (null: unsupported). */
  | { type: 'op'; op: DrawOp; inc?: IncrementalStroke | null }
  | { type: 'region'; rect: Rect };

export type OverlayItem = DrawOp | OverlayDrawer;

/**
 * Uncommitted work drawn above the document bitmap: the local user's pending ops (awaiting host commit),
 * other participants' live previews, and the active tool's own preview.
 * Local and pending items can belong to a layer; the view then draws them inside that layer, so they sit at
 * the right depth and erasing previews as transparency. Untagged items and remote previews go on top.
 */
export class Overlay {
  private readonly pending = new Map<OpId, { item: OverlayItem; layer: LayerId | undefined }>();
  private readonly remote = new Map<PeerId, Map<OpId, RemoteItem>>();
  private local: OverlayDrawer | null = null;
  private localLayer: () => LayerId | undefined = () => undefined;
  private dirty = true;
  /**
   * Local or pending items changed: they are drawn inside layers, so the view must recomposite the base, either
   * everywhere ('all') or only inside a document-space rect.
   */
  private layersDirty: Rect | 'all' | null = 'all';
  private onDirty: (() => void) | null = null;

  constructor(
    private readonly rasterizer: Pick<Rasterizer, 'renderOp'>,
    private readonly env: () => RenderEnv,
  ) {}

  setDirtyListener(listener: (() => void) | null): void {
    this.onDirty = listener;
  }

  get isDirty(): boolean {
    return this.dirty;
  }

  /** Where local or pending items (drawn inside layers) changed since the last call; remote previews only touch the overlay. */
  takeLayersDirty(): Rect | 'all' | null {
    const dirty = this.layersDirty;
    this.layersDirty = null;
    return dirty;
  }

  /** Something drawn inside layers changed, everywhere or only inside `rect` (document space, for layer previews). */
  invalidate(rect?: Rect): void {
    const cur = this.layersDirty;
    if (!rect || cur === 'all') this.layersDirty = 'all';
    else if (!cur) this.layersDirty = rect;
    else {
      const x = Math.min(cur.x, rect.x);
      const y = Math.min(cur.y, rect.y);
      this.layersDirty = { x, y, width: Math.max(cur.x + cur.width, rect.x + rect.width) - x, height: Math.max(cur.y + cur.height, rect.y + rect.height) - y };
    }
    // A rect only comes from previews drawn inside a layer, which leave the overlay canvas as it is.
    if (rect) this.onDirty?.();
    else this.invalidateOverlay();
  }

  private invalidateLayers(): void {
    this.invalidate();
  }

  /** Only the overlay canvas (remote previews, untagged items) needs repainting. */
  private invalidateOverlay(): void {
    if (this.dirty) return;
    this.dirty = true;
    this.onDirty?.();
  }

  /** Pending draw ops are drawn inside `op.layer`; drawers inside `layer` when given. */
  addPending(id: OpId, item: OverlayItem, layer?: LayerId): void {
    this.pending.set(id, { item, layer: layer ?? (typeof item === 'function' ? undefined : item.layer) });
    this.invalidateLayers();
  }

  /** Which layer the local tool preview belongs to (the active layer). */
  setLocalLayerResolver(resolve: () => LayerId | undefined): void {
    this.localLayer = resolve;
  }

  /** Local items to draw inside `layer`, in order. */
  itemsFor(layer: LayerId): OverlayItem[] {
    const out: OverlayItem[] = [];
    for (const p of this.pending.values()) if (p.layer === layer) out.push(p.item);
    if (this.local && this.localLayer() === layer) out.push(this.local);
    return out;
  }

  drawItem(ctx: Context2D, item: OverlayItem): void {
    this.draw(ctx, item, this.env());
  }

  removePending(id: OpId): void {
    if (this.pending.delete(id)) this.invalidateLayers();
  }

  hasPending(id: OpId): boolean {
    return this.pending.has(id);
  }

  setLocal(drawer: OverlayDrawer | null): void {
    this.local = drawer;
    this.invalidateLayers();
  }

  applyPreview(author: PeerId, preview: Preview): void {
    let items = this.remote.get(author);
    if (!items) {
      items = new Map();
      this.remote.set(author, items);
    }
    switch (preview.type) {
      case 'stroke': {
        const existing = items.get(preview.id);
        if (preview.append && existing?.type === 'op' && existing.op.kind === 'stroke') {
          for (const n of preview.points) existing.op.points.push(n);
        } else {
          const op: StrokeOp = { kind: 'stroke', ...preview.style, points: [...preview.points] };
          items.set(preview.id, { type: 'op', op });
        }
        break;
      }
      case 'shape':
      case 'text':
        items.set(preview.id, { type: 'op', op: preview.op });
        break;
      case 'region':
        items.set(preview.id, { type: 'region', rect: preview.rect });
        break;
      case 'end':
        items.delete(preview.id);
        break;
    }
    this.invalidateOverlay();
  }

  /** Drops pending ops and previews that have now been committed (or rejected). */
  settle(ids: Iterable<OpId>): void {
    let changed = false;
    let layers = false;
    for (const id of ids) {
      if (this.pending.delete(id)) layers = true;
      for (const items of this.remote.values()) if (items.delete(id)) changed = true;
    }
    if (layers) this.invalidateLayers();
    else if (changed) this.invalidateOverlay();
  }

  clearAuthor(author: PeerId): void {
    if (this.remote.delete(author)) this.invalidateOverlay();
  }

  clearRemote(): void {
    this.remote.clear();
    this.invalidateOverlay();
  }

  /** Selection marquees other participants are showing, for the UI layer to draw crisply. */
  remoteRegions(): Array<{ author: PeerId; rect: Rect }> {
    const out: Array<{ author: PeerId; rect: Rect }> = [];
    for (const [author, items] of this.remote) {
      for (const item of items.values()) if (item.type === 'region') out.push({ author, rect: item.rect });
    }
    return out;
  }

  render(ctx: Context2D): void {
    this.dirty = false;
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    const env = this.env();
    for (const items of this.remote.values()) {
      for (const item of items.values()) {
        if (item.type !== 'op') continue;
        const op = item.op;
        if (item.inc === undefined) {
          item.inc =
            op.kind === 'stroke' && !op.erase && !op.replace && IncrementalStroke.supports(op)
              ? new IncrementalStroke(op, ctx.canvas.width, ctx.canvas.height, env)
              : null;
        }
        if (item.inc) item.inc.draw(ctx);
        else this.draw(ctx, op, env);
      }
    }
    for (const p of this.pending.values()) if (p.layer === undefined) this.draw(ctx, p.item, env);
    if (this.local && this.localLayer() === undefined) this.draw(ctx, this.local, env);
  }

  private draw(ctx: Context2D, item: OverlayItem, env: RenderEnv): void {
    ctx.save();
    try {
      if (typeof item === 'function') item(ctx);
      else if (item.kind === 'stroke' && item.replace) return;
      else this.rasterizer.renderOp(ctx, item, env);
    } catch (error) {
      log.error('overlay draw failed', error);
    } finally {
      ctx.restore();
    }
  }
}
