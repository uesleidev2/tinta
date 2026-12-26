import { browserSurfaces, getContext, type Overlay, type PaintDocument, type Surface } from '@tinta/drawing-engine';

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

/**
 * Owns the two document-resolution canvases (committed bitmap + overlay) and paints them on animation frames.
 * Zoom is applied by CSS scaling, so drawing never depends on the zoom level.
 */
/** Below this many layers the whole stack is composited every frame (cheap enough, and no cache memory). */
const SPLIT_MIN_LAYERS = 4;

function flattenInto(ctx: ReturnType<typeof getContext>, stack: PaintDocument['layerStack'], from: number, to: number): void {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (let i = from; i <= to; i++) {
    const layer = stack[i]!;
    if (!layer.visible || layer.opacity <= 0) continue;
    ctx.globalAlpha = layer.opacity;
    ctx.drawImage(layer.surface, 0, 0);
  }
  ctx.globalAlpha = 1;
}

export class CanvasView {
  private elements: Elements | null = null;
  private frame = 0;
  private baseDirty = true;
  private anchor: ZoomAnchor | null = null;
  private scratch: Surface | null = null;
  private version = 0;
  private split: { lo: number; hi: number; key: string; below: Surface; above: Surface } | null = null;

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
    this.version++;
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
    if (this.baseDirty || overlayDirty) {
      this.baseDirty = false;
      const ctx = el.base.getContext('2d');
      if (ctx) this.paintLayers(ctx, doc);
    }
    if (overlayDirty) {
      const ctx = el.overlay.getContext('2d');
      if (ctx) this.overlay.render(ctx);
    }
  }

  /**
   * Composites the layers, drawing each layer's local pending work inside it (at its depth, with its opacity).
   * Layers below and above the ones being drawn on are flattened once per document change and reused on every
   * frame, so a frame costs a few draws however many layers there are.
   */
  private paintLayers(ctx: CanvasRenderingContext2D, doc: PaintDocument): void {
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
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
      this.paintRange(ctx, doc, 0, stack.length - 1);
      return;
    }
    const key = `${this.version}|${lo}|${hi}|${stack.length}|${doc.width}x${doc.height}`;
    if (this.split?.key !== key) {
      const below = this.split?.below.width === doc.width && this.split.below.height === doc.height ? this.split.below : browserSurfaces.create(doc.width, doc.height);
      const above = this.split?.above.width === doc.width && this.split.above.height === doc.height ? this.split.above : browserSurfaces.create(doc.width, doc.height);
      flattenInto(getContext(below), stack, 0, lo - 1);
      flattenInto(getContext(above), stack, hi + 1, stack.length - 1);
      this.split = { lo, hi, key, below, above };
    }
    ctx.drawImage(this.split.below, 0, 0);
    this.paintRange(ctx, doc, lo, hi);
    ctx.drawImage(this.split.above, 0, 0);
  }

  private paintRange(ctx: CanvasRenderingContext2D, doc: PaintDocument, from: number, to: number): void {
    const stack = doc.layerStack;
    for (let i = from; i <= to; i++) {
      const layer = stack[i]!;
      if (!layer.visible || layer.opacity <= 0) continue;
      const items = this.overlay.itemsFor(layer.id);
      let source = layer.surface;
      if (items.length > 0) {
        const scratch = this.scratchFor(doc.width, doc.height);
        const sctx = getContext(scratch);
        sctx.clearRect(0, 0, scratch.width, scratch.height);
        sctx.drawImage(layer.surface, 0, 0);
        for (const item of items) this.overlay.drawItem(sctx, item);
        source = scratch;
      }
      ctx.globalAlpha = layer.opacity;
      ctx.drawImage(source, 0, 0);
    }
    ctx.globalAlpha = 1;
  }

  private scratchFor(width: number, height: number): Surface {
    if (!this.scratch || this.scratch.width !== width || this.scratch.height !== height) this.scratch = browserSurfaces.create(width, height);
    return this.scratch;
  }
}
