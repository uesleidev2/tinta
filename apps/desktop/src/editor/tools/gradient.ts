import { renderOp } from '@tinta/drawing-engine';
import type { GradientOp, Rect } from '@tinta/shared';
import { getApp } from '../../state/store.js';
import type { Editor } from '../editor.js';
import { setInteraction } from '../interaction.js';
import { cursors } from './cursors.js';
import type { Tool, ToolPointer } from './tool.js';

const SNAP = Math.PI / 12;

export interface GradientClip {
  rect: Rect;
  mask: number[] | null;
  contours: number[][] | null;
}

interface Drag {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  reverse: boolean;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Paint.NET gradient: drag from Color 1 to Color 2 (right-drag swaps them, or fades the other way in transparency
 * mode), Shift snaps the angle to 15° steps. Fills the selection the person had when picking the tool, otherwise
 * the whole active layer. Live preview while dragging; one gradient op on release.
 */
export class GradientTool implements Tool {
  readonly id = 'gradient' as const;
  private clip: GradientClip | null = null;
  private drag: Drag | null = null;

  constructor(private readonly editor: Editor) {}

  cursor(): string {
    return cursors.crosshair;
  }

  /** Keeps the selection made with the select tool (shown as a marquee) so gradients stay inside it. */
  adoptSelection(clip: GradientClip | null): void {
    this.clip = clip;
    setInteraction({ selection: clip ? { rect: clip.rect, outline: clip.mask, contours: clip.contours, floating: false } : null });
  }

  /** The kept selection, or null when gradients fill the whole layer. */
  region(): GradientClip | null {
    return this.clip;
  }

  down(p: ToolPointer): void {
    if (p.button !== 0 && p.button !== 2) return;
    this.drag = { x1: p.x, y1: p.y, x2: p.x, y2: p.y, reverse: p.button === 2 };
    this.preview();
  }

  move(p: ToolPointer): void {
    const drag = this.drag;
    if (!drag) return;
    let x = p.x;
    let y = p.y;
    if (p.shift) {
      const length = Math.hypot(x - drag.x1, y - drag.y1);
      const angle = Math.round(Math.atan2(y - drag.y1, x - drag.x1) / SNAP) * SNAP;
      x = drag.x1 + Math.cos(angle) * length;
      y = drag.y1 + Math.sin(angle) * length;
    }
    drag.x2 = x;
    drag.y2 = y;
    this.preview();
  }

  up(): void {
    const op = this.op();
    this.drag = null;
    this.editor.overlay.setLocal(null);
    if (!op) return;
    // Transparency mode depends on the pixels underneath, so it is drawn by the tool until the host commits it.
    this.editor.submit(op, op.mode === 'transparency' ? { pending: (ctx) => renderOp(ctx, op, this.editor.doc.renderEnv) } : {});
  }

  key(e: KeyboardEvent): boolean {
    if (e.key !== 'Escape') return false;
    if (this.cancel()) return true;
    if (!this.clip) return false;
    this.adoptSelection(null);
    return true;
  }

  settingsChanged(): void {
    if (this.drag) this.preview();
  }

  finish(): void {
    if (this.drag) this.up();
    this.adoptSelection(null);
  }

  cancel(): boolean {
    if (!this.drag) return false;
    this.drag = null;
    this.editor.overlay.setLocal(null);
    return true;
  }

  hasPendingWork(): boolean {
    return this.drag !== null;
  }

  private op(): GradientOp | null {
    const drag = this.drag;
    if (!drag || Math.hypot(drag.x2 - drag.x1, drag.y2 - drag.y1) < 1) return null;
    const state = getApp();
    const doc = this.editor.doc;
    const swap = drag.reverse && state.gradientMode === 'color';
    return {
      kind: 'gradient',
      gradient: state.gradientType,
      mode: state.gradientMode,
      points: [round2(drag.x1), round2(drag.y1), round2(drag.x2), round2(drag.y2)],
      color1: swap ? state.secondary : state.primary,
      color2: swap ? state.primary : state.secondary,
      opacity: state.opacity / 100,
      ...(drag.reverse && state.gradientMode === 'transparency' ? { reverse: true } : {}),
      rect: this.clip?.rect ?? { x: 0, y: 0, width: doc.width, height: doc.height },
      mask: this.clip?.mask ?? null,
    };
  }

  private preview(): void {
    const op = this.op();
    this.editor.overlay.setLocal(op ? (ctx) => renderOp(ctx, op, this.editor.doc.renderEnv) : null);
  }
}
