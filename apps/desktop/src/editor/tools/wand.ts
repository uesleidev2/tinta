import { contoursToPolygon, getContext, limitContours, magicWandMask, polygonMask, traceMaskContours } from '@tinta/drawing-engine';
import { MAX_STROKE_POINTS, type Rect } from '@tinta/shared';
import { getApp } from '../../state/store.js';
import type { Editor } from '../editor.js';
import { boundsOf } from '../geometry.js';

/** How a magic wand click combines with the current selection (Shift adds, Alt subtracts). */
export type WandCombine = 'replace' | 'add' | 'subtract';

export interface WandRegion {
  rect: Rect;
  /** One even-odd polygon (what selection ops carry). */
  mask: number[];
  /** The same region as separate outlines, for drawing the marquee. */
  contours: number[][];
}

/**
 * Paint.NET's magic wand on the active layer: the pixels similar to the clicked one (connected or global, with the
 * tolerance from the store), optionally combined with the current selection polygon, traced along pixel edges
 * into an exact polygon. Returns null when nothing ends up selected.
 */
export function wandRegion(editor: Editor, x: number, y: number, combine: WandCombine, current: number[] | null): WandRegion | null {
  const { width, height } = editor.doc;
  const image = getContext(editor.activeLayerSurface).getImageData(0, 0, width, height);
  const state = getApp();
  const picked = magicWandMask(image, x, y, { tolerance: state.wandTolerance, global: state.wandGlobal });
  if (!picked) return null;
  let mask = picked;
  if (combine !== 'replace' && current) {
    mask = polygonMask(current, { x: 0, y: 0, width, height });
    for (let p = 0; p < mask.length; p++) {
      if (picked[p]) mask[p] = combine === 'add' ? 1 : 0;
    }
  }
  const contours = limitContours(traceMaskContours(mask, width, height), MAX_STROKE_POINTS);
  if (contours.length === 0) return null;
  const polygon = contoursToPolygon(contours);
  return { rect: boundsOf(polygon), mask: polygon, contours };
}
