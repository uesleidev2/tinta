import { getContext, type Overlay, type PaintDocument } from '@tinta/drawing-engine';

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
export class CanvasView {
  private elements: Elements | null = null;
  private frame = 0;
  private baseDirty = true;
  private anchor: ZoomAnchor | null = null;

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
    if (this.baseDirty) {
      this.baseDirty = false;
      const ctx = el.base.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, el.base.width, el.base.height);
        ctx.drawImage(doc.surface, 0, 0);
      }
    }
    if (this.overlay.isDirty) {
      const ctx = el.overlay.getContext('2d');
      if (ctx) this.overlay.render(ctx);
    }
  }
}
