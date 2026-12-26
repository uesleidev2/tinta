import { browserSurfaces, getContext, type Overlay, type PaintDocument, type Surface } from '@tinta/drawing-engine';
import type { Rect } from '@tinta/shared';

interface Elements {
  scroller: HTMLElement;
  base: HTMLCanvasElement;
  overlay: HTMLCanvasElement;
}

interface ZoomAnchor {
  docX: number;
  docY: number;
  clientX: number;
  clientY: number;
}

/** Below this many layers the whole stack is composited every frame (cheap enough, and no cache memory). */
const SPLIT_MIN_LAYERS = 4;
/** Layers flattened together into one cached chunk, so a change re-flattens at most this many layers. */
const CHUNK = 8;

type Stack = PaintDocument['layerStack'];
type Ctx = ReturnType<typeof getContext>;

interface Cached {
  key: string;
  surface: Surface;
}

/**
 * Owns the two document-resolution canvases (committed bitmap + overlay) and paints them on animation frames.
 * Zoom is applied by CSS scaling, so drawing never depends on the zoom level.
 */
export class CanvasView {
  private elements: Elements | null = null;
  private frame = 0;
  private baseDirty = true;
  private anchor: ZoomAnchor | null = null;
  private scratch: Surface | null = null;
  private split: { lo: number; hi: number } | null = null;
  private below: Cached | null = null;
  private above: Cached | null = null;
  private chunks = new Map<number, Cached>();

  constructor(
    private readonly getDocument: () => PaintDocument,
    private readonly overlay: Overlay,
  ) {
    overlay.setDirtyListener(() => this.schedule());
  }

  attach(elements: Elements): void {
    this.elements = elements;
    this.syncSize();
    this.baseDirty = true;
    this.overlay.invalidate();
    this.schedule();
  }

  detach(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.elements = null;
  }

  get scroller(): HTMLElement | null {
    return this.elements?.scroller ?? null;
  }

  invalidateBase(): void {
    this.baseDirty = true;
    this.schedule();
  }

  syncSize(): void {
    const el = this.elements;
    if (!el) return;
    const doc = this.getDocument();
    for (const canvas of [el.base, el.overlay]) {
      if (canvas.width !== doc.width || canvas.height !== doc.height) {
        canvas.width = doc.width;
        canvas.height = doc.height;
      }
    }
    this.baseDirty = true;
    this.overlay.invalidate();
    this.schedule();
  }

  clientToDoc(clientX: number, clientY: number): { x: number; y: number } {
    const el = this.elements;
    if (!el) return { x: 0, y: 0 };
    const rect = el.base.getBoundingClientRect();
    const doc = this.getDocument();
    return {
      x: ((clientX - rect.left) / rect.width) * doc.width,
      y: ((clientY - rect.top) / rect.height) * doc.height,
    };
  }

  docToClient(x: number, y: number): { x: number; y: number } {
    const el = this.elements;
    if (!el) return { x: 0, y: 0 };
    const rect = el.base.getBoundingClientRect();
    const doc = this.getDocument();
    return { x: rect.left + (x / doc.width) * rect.width, y: rect.top + (y / doc.height) * rect.height };
  }

  /** Remember which document point should stay under the given client point after the next zoom layout. */
  anchorZoom(clientX: number, clientY: number): void {
    const doc = this.clientToDoc(clientX, clientY);
    this.anchor = { docX: doc.x, docY: doc.y, clientX, clientY };
  }

  /** Called after React lays out a new zoom level. */
  applyZoomAnchor(): void {
    const el = this.elements;
    const anchor = this.anchor;
    this.anchor = null;
    if (!el || !anchor) return;
    const now = this.docToClient(anchor.docX, anchor.docY);
    el.scroller.scrollLeft += now.x - anchor.clientX;
    el.scroller.scrollTop += now.y - anchor.clientY;
  }

  /** Reads one committed pixel as #rrggbb. */
  pickColor(x: number, y: number): string | null {
    const doc = this.getDocument();
    const px = Math.floor(x);
    const py = Math.floor(y);
    if (px < 0 || py < 0 || px >= doc.width || py >= doc.height) return null;
    const data = getContext(doc.surface).getImageData(px, py, 1, 1).data;
    const hex = (n: number) => n.toString(16).padStart(2, '0');
    return `#${hex(data[0]!)}${hex(data[1]!)}${hex(data[2]!)}`;
  }

  private schedule(): void {
    if (this.frame || !this.elements) return;
    this.frame = requestAnimationFrame(() => this.paint());
  }

  private paint(): void {
    this.frame = 0;
    const el = this.elements;
    if (!el) return;
    const doc = this.getDocument();
    const overlayDirty = this.overlay.isDirty;
    const layersDirty = this.overlay.takeLayersDirty();
    if (this.baseDirty || layersDirty) {
      const region = this.baseDirty || layersDirty === 'all' ? null : clipRect(layersDirty!, doc.width, doc.height);
      this.baseDirty = false;
      const ctx = el.base.getContext('2d');
      if (ctx && region !== undefined) this.paintLayers(ctx, doc, region);
    }
    if (overlayDirty) {
      const ctx = el.overlay.getContext('2d');
      if (ctx) this.overlay.render(ctx);
    }
  }

  /**
   * Composites the layers, drawing each layer's local pending work inside it (at its depth, with its opacity).
   * With a `region`, only that part of the canvas is recomposited (a live stroke touches a small area per frame).
   * The layers below and above the ones being drawn on come from cached composites, rebuilt only when one of their
   * own layers changes (and then from cached chunks of ${CHUNK} layers), so a frame costs a few draws however many
   * layers there are, and another person drawing on one layer re-flattens only that layer's chunk.
   */
  private paintLayers(ctx: CanvasRenderingContext2D, doc: PaintDocument, region: Rect | null): void {
    const r = region ?? { x: 0, y: 0, width: doc.width, height: doc.height };
    ctx.clearRect(r.x, r.y, r.width, r.height);
    const stack = doc.layerStack;
    let lo = -1;
    let hi = -1;
    stack.forEach((layer, i) => {
      if (this.overlay.itemsFor(layer.id).length === 0) return;
      if (lo < 0) lo = i;
      hi = i;
    });
    if (lo < 0 && this.split && this.split.hi < stack.length) ({ lo, hi } = this.split);
    if (lo < 0 || stack.length < SPLIT_MIN_LAYERS) {
      this.split = null;
      this.below = this.above = null;
      this.chunks.clear();
      this.paintRange(ctx, doc, 0, stack.length - 1, r);
      return;
    }
    this.split = { lo, hi };
    this.below = this.side(this.below, doc, 0, lo - 1);
    this.above = this.side(this.above, doc, hi + 1, stack.length - 1);
    blit(ctx, this.below.surface, r);
    this.paintRange(ctx, doc, lo, hi, r);
    blit(ctx, this.above.surface, r);
  }

  private layerKey(doc: PaintDocument, i: number): string {
    const l = doc.layerStack[i]!;
    return `${l.id}:${doc.layerRevision(l.id)}:${l.visible ? l.opacity : 0}`;
  }

  private rangeKey(doc: PaintDocument, from: number, to: number): string {
    let key = `${doc.width}x${doc.height}|${from}`;
    for (let i = from; i <= to; i++) key += '|' + this.layerKey(doc, i);
    return key;
  }

  private surfaceFor(cached: Cached | null, doc: PaintDocument): Surface {
    const s = cached?.surface;
    return s && s.width === doc.width && s.height === doc.height ? s : browserSurfaces.create(doc.width, doc.height);
  }

  /** Composite of layers [from, to], reused while none of them changed. */
  private side(cached: Cached | null, doc: PaintDocument, from: number, to: number): Cached {
    const key = this.rangeKey(doc, from, to);
    if (cached?.key === key) return cached;
    const surface = this.surfaceFor(cached, doc);
    const ctx = getContext(surface);
    ctx.clearRect(0, 0, surface.width, surface.height);
    for (let i = from; i <= to; i++) {
      if (i % CHUNK === 0 && i + CHUNK - 1 <= to) {
        ctx.drawImage(this.chunk(doc, i / CHUNK), 0, 0);
        i += CHUNK - 1;
      } else drawLayer(ctx, doc.layerStack, i);
    }
    ctx.globalAlpha = 1;
    return { key, surface };
  }

  private chunk(doc: PaintDocument, index: number): Surface {
    const from = index * CHUNK;
    const to = from + CHUNK - 1;
    const key = this.rangeKey(doc, from, to);
    const cached = this.chunks.get(index);
    if (cached?.key === key) return cached.surface;
    const surface = this.surfaceFor(cached ?? null, doc);
    const ctx = getContext(surface);
    ctx.clearRect(0, 0, surface.width, surface.height);
    for (let i = from; i <= to; i++) drawLayer(ctx, doc.layerStack, i);
    ctx.globalAlpha = 1;
    this.chunks.set(index, { key, surface });
    for (const k of this.chunks.keys()) if (k * CHUNK >= doc.layerStack.length) this.chunks.delete(k);
    return surface;
  }

  private paintRange(ctx: CanvasRenderingContext2D, doc: PaintDocument, from: number, to: number, r: Rect): void {
    const stack = doc.layerStack;
    for (let i = from; i <= to; i++) {
      const layer = stack[i]!;
      if (!layer.visible || layer.opacity <= 0) continue;
      const items = this.overlay.itemsFor(layer.id);
      let source = layer.surface;
      if (items.length > 0) {
        const scratch = this.scratchFor(doc.width, doc.height);
        const sctx = getContext(scratch);
        sctx.clearRect(r.x, r.y, r.width, r.height);
        blit(sctx, layer.surface, r);
        sctx.save();
        sctx.beginPath();
        sctx.rect(r.x, r.y, r.width, r.height);
        sctx.clip();
        for (const item of items) this.overlay.drawItem(sctx, item);
        sctx.restore();
        source = scratch;
      }
      ctx.globalAlpha = layer.opacity;
      blit(ctx, source, r);
    }
    ctx.globalAlpha = 1;
  }

  private scratchFor(width: number, height: number): Surface {
    if (!this.scratch || this.scratch.width !== width || this.scratch.height !== height) this.scratch = browserSurfaces.create(width, height);
    return this.scratch;
  }
}

/** Draws the `r` part of a canvas-sized surface at the same place. */
function blit(ctx: Ctx | CanvasRenderingContext2D, source: Surface, r: Rect): void {
  if (r.x === 0 && r.y === 0 && r.width === source.width && r.height === source.height) ctx.drawImage(source, 0, 0);
  else ctx.drawImage(source, r.x, r.y, r.width, r.height, r.x, r.y, r.width, r.height);
}

/** Integer rect covering `rect` inside the canvas, or undefined when nothing of it is visible. */
function clipRect(rect: Rect, width: number, height: number): Rect | undefined {
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(width, Math.ceil(rect.x + rect.width));
  const y1 = Math.min(height, Math.ceil(rect.y + rect.height));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : undefined;
}

function drawLayer(ctx: Ctx, stack: Stack, i: number): void {
  const layer = stack[i]!;
  if (!layer.visible || layer.opacity <= 0) return;
  ctx.globalAlpha = layer.opacity;
  ctx.drawImage(layer.surface, 0, 0);
}
