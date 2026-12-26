import { IncrementalStroke, renderColorErasePreview, renderOp } from '@tinta/drawing-engine';
import { createId, randomSeed, type StrokeOp, type StrokeTool } from '@tinta/shared';
import { getApp } from '../../state/store.js';
import type { Editor } from '../editor.js';
import { cursors } from './cursors.js';
import type { Tool, ToolPointer } from './tool.js';

const PREVIEW_INTERVAL_MS = 33;

const round = (n: number) => Math.round(n * 100) / 100;

interface ActiveStroke {
  id: string;
  op: StrokeOp;
  sent: number;
  /** Shift was held on press: a straight line from the start, snapped to 45° steps (Paint's Shift+pencil). */
  straight: boolean;
  /** Button that started the stroke (1 left, 2 right in `buttons` terms). */
  buttonMask: number;
}

/** Snaps (x, y) so the segment from (x0, y0) is horizontal, vertical or diagonal. */
function snap45(x0: number, y0: number, x: number, y: number): [number, number] {
  const dx = x - x0;
  const dy = y - y0;
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const length = Math.hypot(dx, dy);
  const ux = Math.round(Math.cos(angle) * 1e6) / 1e6;
  const uy = Math.round(Math.sin(angle) * 1e6) / 1e6;
  const diagonal = ux !== 0 && uy !== 0;
  const reach = diagonal ? Math.max(Math.abs(dx), Math.abs(dy)) : length;
  return [round(x0 + (diagonal ? Math.sign(ux) * reach : ux * reach)), round(y0 + (diagonal ? Math.sign(uy) * reach : uy * reach))];
}

/** Pencil, brushes and eraser: record pointer samples into a StrokeOp, stream previews, commit on release. */
export class FreehandTool implements Tool {
  private stroke: ActiveStroke | null = null;
  /** Incremental live preview of the stroke, when its brush supports one. */
  private preview: IncrementalStroke | null = null;
  private previewTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    readonly id: 'pencil' | 'brush' | 'eraser',
    private readonly editor: Editor,
  ) {}

  cursor(): string {
    if (this.id === 'pencil') return cursors.pencil;
    return 'none';
  }

  down(p: ToolPointer): void {
    if (p.button !== 0 && p.button !== 2) return;
    const state = getApp();
    const tool: StrokeTool = this.id;
    const color = tool === 'eraser' || p.button === 2 ? state.secondary : state.primary;
    const op: StrokeOp = {
      kind: 'stroke',
      tool,
      brush: state.brush,
      color,
      size: this.editor.activeSize,
      opacity: tool === 'eraser' ? 1 : state.opacity / 100,
      seed: randomSeed(),
      points: [round(p.x), round(p.y)],
      layer: state.activeLayer,
      ...(tool === 'eraser' && p.button === 2 ? { replace: state.primary } : tool === 'eraser' && this.editor.onUpperLayer ? { erase: true } : {}),
    };
    this.stroke = { id: createId(), op, sent: 0, straight: p.shift, buttonMask: p.button === 2 ? 2 : 1 };
    const doc = this.editor.doc;
    this.preview = null;
    if (op.replace) {
      this.editor.overlay.setLocal((ctx) => renderColorErasePreview(ctx, op, this.editor.activeLayerSurface, doc.renderEnv));
    } else if (!p.shift && IncrementalStroke.supports(op)) {
      const preview = new IncrementalStroke(op, doc.width, doc.height, doc.renderEnv);
      this.preview = preview;
      this.editor.overlay.setLocal((ctx) => preview.draw(ctx));
    } else {
      this.editor.overlay.setLocal((ctx) => renderOp(ctx, op, doc.renderEnv));
    }
    this.flushPreview();
  }

  move(p: ToolPointer): void {
    const stroke = this.stroke;
    if (!stroke) return;
    if ((p.buttons & 3) === 3 || (p.buttons & stroke.buttonMask) === 0 && p.buttons !== 0) {
      // Pressing the other mouse button mid-stroke cancels it, as in Paint.
      this.cancel();
      return;
    }
    const pts = stroke.op.points;
    if (stroke.straight) {
      const [x, y] = snap45(pts[0]!, pts[1]!, p.x, p.y);
      pts.length = 2;
      pts.push(x, y);
      stroke.sent = 0;
      this.editor.overlay.invalidate();
      this.schedulePreview();
      return;
    }
    const samples = p.coalesced.length > 0 ? p.coalesced : [p.x, p.y];
    const minStep = this.id === 'pencil' ? 0.5 : 0.75;
    for (let i = 0; i < samples.length; i += 2) {
      const x = round(samples[i]!);
      const y = round(samples[i + 1]!);
      const lx = pts[pts.length - 2]!;
      const ly = pts[pts.length - 1]!;
      if (Math.abs(x - lx) < minStep && Math.abs(y - ly) < minStep) continue;
      pts.push(x, y);
    }
    if (this.preview) {
      // Rasterize now and recomposite only the area that changed.
      this.preview.update();
      const dirty = this.preview.takeDirty();
      if (dirty) this.editor.overlay.invalidate(dirty);
    } else this.editor.overlay.invalidate();
    this.schedulePreview();
  }

  up(): void {
    const stroke = this.stroke;
    if (!stroke) return;
    this.stroke = null;
    this.preview = null;
    this.clearPreviewTimer();
    this.editor.overlay.setLocal(null);
    const op = stroke.op;
    const source = this.editor.activeLayerSurface;
    const env = this.editor.doc.renderEnv;
    this.editor.submit(op, op.replace ? { id: stroke.id, pending: (ctx) => renderColorErasePreview(ctx, op, source, env) } : { id: stroke.id });
  }

  finish(): void {
    if (this.stroke) this.up();
  }

  key(e: KeyboardEvent): boolean {
    return e.key === 'Escape' && this.cancel();
  }

  cancel(): boolean {
    const stroke = this.stroke;
    if (!stroke) return false;
    this.stroke = null;
    this.preview = null;
    this.clearPreviewTimer();
    this.editor.overlay.setLocal(null);
    this.editor.session.sendPreview({ type: 'end', id: stroke.id });
    return true;
  }

  hasPendingWork(): boolean {
    return this.stroke !== null;
  }

  private schedulePreview(): void {
    if (this.previewTimer !== null) return;
    this.previewTimer = setTimeout(() => {
      this.previewTimer = null;
      this.flushPreview();
    }, PREVIEW_INTERVAL_MS);
  }

  private clearPreviewTimer(): void {
    if (this.previewTimer !== null) clearTimeout(this.previewTimer);
    this.previewTimer = null;
  }

  private flushPreview(): void {
    const stroke = this.stroke;
    if (!stroke) return;
    const pts = stroke.op.points;
    if (stroke.sent >= pts.length) return;
    const { kind: _kind, points: _points, ...style } = stroke.op;
    this.editor.session.sendPreview({
      type: 'stroke',
      id: stroke.id,
      style,
      points: pts.slice(stroke.sent),
      append: stroke.sent > 0,
    });
    stroke.sent = pts.length;
  }
}
