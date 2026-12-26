import { renderOp } from '@tinta/drawing-engine';
import { ADJUST_PARAMS, type AdjustEffect, type AdjustOp, type Rect } from '@tinta/shared';
import { getApp, setApp } from '../state/store.js';
import type { Editor } from './editor.js';

/*
 * Paint.NET Adjustments and Effects. Every one is an `adjust` op computed by the engine in plain TypeScript, so
 * the room converges; the submitting person sees the result right away through a pending drawer (the same
 * rasterizer over their current pixels) until the host commits it.
 */

export interface AdjustTarget {
  rect: Rect;
  mask: number[] | null;
}

/** Effects with parameters open a dialog; the rest (Auto-level, Black and white, Invert colors, Sepia) apply at once. */
export function hasAdjustDialog(effect: AdjustEffect): boolean {
  return Object.keys(ADJUST_PARAMS[effect]).length > 0;
}

export function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

/**
 * What an adjustment applies to: the selection (inside its outline) when the select tool (or the gradient tool,
 * which keeps the selection) holds one, otherwise the whole active layer. Commits pending tool work first.
 */
export function adjustTarget(editor: Editor): AdjustTarget {
  const tool = getApp().tool;
  const region = tool === 'select' ? editor.tools.select.settle() : tool === 'gradient' ? editor.tools.gradient.region() : null;
  if (region) return { rect: region.rect, mask: region.mask };
  editor.finishTool();
  return { rect: { x: 0, y: 0, width: editor.doc.width, height: editor.doc.height }, mask: null };
}

export function adjustOp(target: AdjustTarget, effect: AdjustEffect, params: Record<string, number>, seed: number): AdjustOp {
  return { kind: 'adjust', effect, rect: target.rect, mask: target.mask, params: { ...params }, seed };
}

function submitOp(editor: Editor, op: AdjustOp): void {
  editor.submit(op, { pending: (ctx) => renderOp(ctx, op, editor.doc.renderEnv) });
}

/** Applies an effect to the current target right away. */
export function submitAdjust(editor: Editor, effect: AdjustEffect, params: Record<string, number>, seed = randomSeed()): void {
  submitOp(editor, adjustOp(adjustTarget(editor), effect, params, seed));
}

/** Menu entry point: opens the effect's dialog, or applies it at once when it has no parameters. */
export function openAdjust(editor: Editor, effect: AdjustEffect): void {
  if (hasAdjustDialog(effect)) setApp({ dialog: { type: 'adjust', effect } });
  else submitAdjust(editor, effect, {});
}

/**
 * Live preview behind an effect dialog: the target is fixed when the dialog opens, every parameter change redraws
 * the active layer locally (nothing is sent), OK submits the op and Cancel drops the preview.
 */
export class AdjustPreview {
  private readonly target: AdjustTarget;
  private done = false;

  constructor(
    private readonly editor: Editor,
    readonly effect: AdjustEffect,
  ) {
    this.target = adjustTarget(editor);
  }

  show(params: Record<string, number>, seed: number): void {
    if (this.done) return;
    const op = adjustOp(this.target, this.effect, params, seed);
    this.editor.overlay.setLocal((ctx) => renderOp(ctx, op, this.editor.doc.renderEnv));
  }

  apply(params: Record<string, number>, seed: number): void {
    if (this.done) return;
    this.done = true;
    this.editor.overlay.setLocal(null);
    submitOp(this.editor, adjustOp(this.target, this.effect, params, seed));
  }

  /** Drops the preview (a later show() brings it back, so remounting dialogs keep working). */
  cancel(): void {
    if (!this.done) this.editor.overlay.setLocal(null);
  }
}
