import { renderOp } from '@tinta/drawing-engine';
import { createId, randomSeed, type ShapeKind, type ShapeOp } from '@tinta/shared';
import { getApp } from '../../state/store.js';
import type { Editor } from '../editor.js';
import { setInteraction } from '../interaction.js';
import { boundsOf, normalizeRect, rectContains, resizeRect, snapAngle, type HandleId } from '../geometry.js';
import { cursors } from './cursors.js';
import type { Tool, ToolPointer } from './tool.js';

const PREVIEW_INTERVAL_MS = 50;
const HANDLE_HIT_PX = 6;

type Mode =
  | { type: 'idle' }
  /** Initial drag creating the shape. */
  | { type: 'create'; startX: number; startY: number }
  /** Shape exists and can be adjusted until committed. */
  | { type: 'edit' }
  | { type: 'drag-handle'; handle: HandleId | 'p0' | 'p1'; lastX: number; lastY: number }
  | { type: 'drag-move'; lastX: number; lastY: number }
  /** Curve: waiting for/performing bend 1 or 2. */
  | { type: 'curve'; stage: 1 | 2; dragging: boolean }
  /** Polygon: collecting vertices. */
  | { type: 'polygon'; dragging: boolean };

const isLineLike = (shape: ShapeKind) => shape === 'line' || shape === 'curve';

/** Line, curve, polygon and box shapes with Paint's "adjust until you click away" behaviour. */
export class ShapeTool implements Tool {
  readonly id = 'shape' as const;
  private mode: Mode = { type: 'idle' };
  private shapeId = '';
  private seed = 0;
  private kind: ShapeKind = 'rectangle';
  private points: number[] = [];
  private swapColors = false;
  private previewTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly editor: Editor) {}

  cursor(): string {
    return cursors.crosshair;
  }

  hasPendingWork(): boolean {
    return this.mode.type !== 'idle';
  }

  down(p: ToolPointer): void {
    if (p.button !== 0 && p.button !== 2) return;
    const mode = this.mode;

    if (mode.type === 'curve') {
      this.mode = { type: 'curve', stage: mode.stage, dragging: true };
      this.bend(mode.stage, p.x, p.y);
      return;
    }

    if (mode.type === 'polygon') {
      const first = { x: this.points[0]!, y: this.points[1]! };
      const near = Math.hypot(p.x - first.x, p.y - first.y) <= HANDLE_HIT_PX / getApp().zoom;
      if (p.detail >= 2 || (near && this.points.length >= 6)) {
        if (near && this.points.length > 6) this.points.splice(-2, 2);
        this.commit();
        return;
      }
      this.points.push(Math.round(p.x), Math.round(p.y));
      this.mode = { type: 'polygon', dragging: true };
      this.update();
      return;
    }

    if (mode.type === 'edit') {
      const handle = this.hitHandle(p.x, p.y);
      if (handle) {
        this.mode = { type: 'drag-handle', handle, lastX: p.x, lastY: p.y };
        return;
      }
      if (this.hitBody(p.x, p.y)) {
        this.mode = { type: 'drag-move', lastX: p.x, lastY: p.y };
        return;
      }
      this.commit();
    }

    const state = getApp();
    this.kind = state.shape;
    this.shapeId = createId();
    this.seed = randomSeed();
    this.swapColors = p.button === 2;
    const x = Math.round(p.x);
    const y = Math.round(p.y);
    this.points = [x, y, x, y];
    this.mode = { type: 'create', startX: x, startY: y };
    this.update();
  }

  move(p: ToolPointer): void {
    const mode = this.mode;
    switch (mode.type) {
      case 'create': {
        let x = Math.round(p.x);
        let y = Math.round(p.y);
        if (p.shift) {
          const dx = x - mode.startX;
          const dy = y - mode.startY;
          if (isLineLike(this.kind) || this.kind === 'polygon') {
            const s = snapAngle(dx, dy);
            x = mode.startX + s.x;
            y = mode.startY + s.y;
          } else {
            const side = Math.max(Math.abs(dx), Math.abs(dy));
            x = mode.startX + Math.sign(dx || 1) * side;
            y = mode.startY + Math.sign(dy || 1) * side;
          }
        }
        this.points = [mode.startX, mode.startY, x, y];
        this.update();
        break;
      }
      case 'drag-handle': {
        const dx = p.x - mode.lastX;
        const dy = p.y - mode.lastY;
        this.mode = { ...mode, lastX: p.x, lastY: p.y };
        if (mode.handle === 'p0' || mode.handle === 'p1') {
          const i = mode.handle === 'p0' ? 0 : 2;
          this.points[i] = Math.round(p.x);
          this.points[i + 1] = Math.round(p.y);
        } else {
          const rect = normalizeRect(this.points[0]!, this.points[1]!, this.points[2]!, this.points[3]!);
          const next = resizeRect(rect, mode.handle, dx, dy, p.shift);
          this.points = [next.x, next.y, next.x + next.width, next.y + next.height];
        }
        this.update();
        break;
      }
      case 'drag-move': {
        const dx = Math.round(p.x - mode.lastX);
        const dy = Math.round(p.y - mode.lastY);
        if (dx === 0 && dy === 0) return;
        this.mode = { ...mode, lastX: mode.lastX + dx, lastY: mode.lastY + dy };
        for (let i = 0; i < this.points.length; i += 2) {
          this.points[i] = this.points[i]! + dx;
          this.points[i + 1] = this.points[i + 1]! + dy;
        }
        this.update();
        break;
      }
      case 'curve':
        if (mode.dragging) this.bend(mode.stage, p.x, p.y);
        break;
      case 'polygon':
        if (mode.dragging) {
          this.points[this.points.length - 2] = Math.round(p.x);
          this.points[this.points.length - 1] = Math.round(p.y);
          this.update();
        }
        break;
      default:
        break;
    }
  }

  up(): void {
    const mode = this.mode;
    switch (mode.type) {
      case 'create': {
        const [x1, y1, x2, y2] = this.points as [number, number, number, number];
        if (x1 === x2 && y1 === y2) {
          this.cancel();
          return;
        }
        if (this.kind === 'curve') {
          this.points = [x1, y1, x1, y1, x2, y2, x2, y2];
          this.mode = { type: 'curve', stage: 1, dragging: false };
          this.update();
        } else if (this.kind === 'polygon') {
          this.mode = { type: 'polygon', dragging: false };
        } else {
          this.mode = { type: 'edit' };
          this.update();
        }
        break;
      }
      case 'drag-handle':
      case 'drag-move':
        this.mode = { type: 'edit' };
        this.update();
        break;
      case 'curve':
        if (mode.stage === 1) this.mode = { type: 'curve', stage: 2, dragging: false };
        else this.commit();
        break;
      case 'polygon':
        this.mode = { type: 'polygon', dragging: false };
        break;
      default:
        break;
    }
  }

  key(e: KeyboardEvent): boolean {
    if (this.mode.type === 'idle') return false;
    if (e.key === 'Enter' || e.key === 'Escape') {
      this.commit();
      return true;
    }
    if (e.key === 'Delete') {
      this.cancel();
      return true;
    }
    return false;
  }

  finish(): void {
    if (this.mode.type !== 'idle') this.commit();
  }

  cancel(): boolean {
    if (this.mode.type === 'idle') return false;
    this.editor.session.sendPreview({ type: 'end', id: this.shapeId });
    this.reset();
    return true;
  }

  settingsChanged(): void {
    if (this.mode.type === 'idle') return;
    if (getApp().shape !== this.kind) {
      this.commit();
      return;
    }
    this.update();
  }

  private bend(stage: 1 | 2, x: number, y: number): void {
    const rx = Math.round(x);
    const ry = Math.round(y);
    if (stage === 1) {
      this.points[2] = rx;
      this.points[3] = ry;
      this.points[4] = rx;
      this.points[5] = ry;
    } else {
      this.points[4] = rx;
      this.points[5] = ry;
    }
    this.update();
  }

  private buildOp(): ShapeOp {
    const state = getApp();
    const [a, b] = this.swapColors ? [state.secondary, state.primary] : [state.primary, state.secondary];
    const lineLike = isLineLike(this.kind);
    const points =
      this.kind === 'curve' && this.points.length === 4
        ? [this.points[0]!, this.points[1]!, this.points[0]!, this.points[1]!, this.points[2]!, this.points[3]!, this.points[2]!, this.points[3]!]
        : [...this.points];
    return {
      kind: 'shape',
      shape: this.kind,
      points,
      outline: lineLike && state.shapeOutline === 'none' ? 'solid' : state.shapeOutline,
      fill: lineLike ? 'none' : state.shapeFill,
      outlineColor: a,
      fillColor: b,
      size: state.sizes.shape,
      opacity: state.opacity / 100,
      seed: this.seed,
    };
  }

  private update(): void {
    const op = this.buildOp();
    this.editor.overlay.setLocal((ctx) => renderOp(ctx, op, this.editor.doc.renderEnv));
    const showHandles = this.mode.type === 'edit' || this.mode.type === 'drag-handle' || this.mode.type === 'drag-move';
    if (showHandles && this.kind !== 'polygon') {
      const line = isLineLike(this.kind);
      setInteraction({
        shapeHandles: {
          kind: line ? 'line' : 'box',
          rect: line ? boundsOf(this.points) : normalizeRect(this.points[0]!, this.points[1]!, this.points[2]!, this.points[3]!),
          points: line ? [this.points[0]!, this.points[1]!, this.points[this.points.length - 2]!, this.points[this.points.length - 1]!] : [],
        },
      });
    } else {
      setInteraction({ shapeHandles: null });
    }
    this.schedulePreview();
    this.editor.notifyToolStateChanged();
  }

  private schedulePreview(): void {
    if (this.previewTimer !== null) return;
    this.previewTimer = setTimeout(() => {
      this.previewTimer = null;
      if (this.mode.type === 'idle') return;
      this.editor.session.sendPreview({ type: 'shape', id: this.shapeId, op: this.buildOp() });
    }, PREVIEW_INTERVAL_MS);
  }

  private hitHandle(x: number, y: number): HandleId | 'p0' | 'p1' | null {
    const r = HANDLE_HIT_PX / getApp().zoom;
    if (isLineLike(this.kind)) {
      const n = this.points.length;
      if (Math.hypot(x - this.points[0]!, y - this.points[1]!) <= r) return 'p0';
      if (Math.hypot(x - this.points[n - 2]!, y - this.points[n - 1]!) <= r) return 'p1';
      return null;
    }
    const rect = normalizeRect(this.points[0]!, this.points[1]!, this.points[2]!, this.points[3]!);
    const xs = { w: rect.x, c: rect.x + rect.width / 2, e: rect.x + rect.width };
    const ys = { n: rect.y, c: rect.y + rect.height / 2, s: rect.y + rect.height };
    const candidates: Array<[HandleId, number, number]> = [
      ['nw', xs.w, ys.n], ['n', xs.c, ys.n], ['ne', xs.e, ys.n], ['e', xs.e, ys.c],
      ['se', xs.e, ys.s], ['s', xs.c, ys.s], ['sw', xs.w, ys.s], ['w', xs.w, ys.c],
    ];
    for (const [id, hx, hy] of candidates) if (Math.abs(x - hx) <= r && Math.abs(y - hy) <= r) return id;
    return null;
  }

  private hitBody(x: number, y: number): boolean {
    const rect = boundsOf(this.points);
    const pad = Math.max(4 / getApp().zoom, getApp().sizes.shape / 2);
    return rectContains({ x: rect.x - pad, y: rect.y - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }, x, y);
  }

  private commit(): void {
    if (this.mode.type === 'idle') return;
    const enoughPoints = this.kind === 'polygon' ? this.points.length >= 6 : true;
    if (enoughPoints) {
      this.editor.submit(this.buildOp(), { id: this.shapeId });
    } else {
      this.editor.session.sendPreview({ type: 'end', id: this.shapeId });
    }
    this.reset();
  }

  private reset(): void {
    if (this.previewTimer !== null) clearTimeout(this.previewTimer);
    this.previewTimer = null;
    this.mode = { type: 'idle' };
    this.points = [];
    this.editor.overlay.setLocal(null);
    setInteraction({ shapeHandles: null });
    this.editor.notifyToolStateChanged();
  }
}
