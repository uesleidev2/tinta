import { create } from 'zustand';
import type { Rect } from '@tinta/shared';

/** Geometry the DOM layer draws on top of the canvas (marquees, handles, text editor). Document pixels. */
export interface SelectionView {
  rect: Rect;
  /** Free-form outline (document pixels, flat) when the selection is not rectangular. */
  outline: number[] | null;
  /** Separate outlines to draw instead of `outline` (magic wand regions, inverted selections). */
  contours?: number[][] | null;
  floating: boolean;
}

export interface ShapeHandlesView {
  /** Bounding box handles for box shapes, or endpoints for lines/curves. */
  kind: 'box' | 'line';
  rect: Rect;
  points: number[];
}

export interface TextBoxView {
  id: string;
  rect: Rect;
  value: string;
}

export interface CanvasResizeView {
  rect: Rect;
}

export interface InteractionState {
  selection: SelectionView | null;
  shapeHandles: ShapeHandlesView | null;
  textBox: TextBoxView | null;
  canvasResize: CanvasResizeView | null;
  remoteRegions: Array<{ author: string; rect: Rect }>;
  /** Live lasso while dragging a free-form selection. */
  lasso: number[] | null;
}

export const useInteraction = create<InteractionState>()(() => ({
  selection: null,
  shapeHandles: null,
  textBox: null,
  canvasResize: null,
  remoteRegions: [],
  lasso: null,
}));

export const setInteraction = useInteraction.setState;
export const getInteraction = useInteraction.getState;
