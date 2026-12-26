export type PeerId = string;
export type OpId = string;
export type AssetId = string;
/** Opaque CSS hex color, always "#rrggbb". */
export type Color = string;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const BRUSH_KINDS = [
  'brush',
  'calligraphy-brush',
  'calligraphy-pen',
  'airbrush',
  'oil',
  'crayon',
  'marker',
  'natural-pencil',
  'watercolor',
] as const;
export type BrushKind = (typeof BRUSH_KINDS)[number];

export const STROKE_TOOLS = ['pencil', 'brush', 'eraser'] as const;
export type StrokeTool = (typeof STROKE_TOOLS)[number];

export const SHAPE_KINDS = [
  'line',
  'curve',
  'oval',
  'rectangle',
  'rounded-rectangle',
  'polygon',
  'triangle',
  'right-triangle',
  'diamond',
  'pentagon',
  'hexagon',
  'arrow-right',
  'arrow-left',
  'arrow-up',
  'arrow-down',
  'star-4',
  'star-5',
  'star-6',
  'callout-rounded',
  'callout-oval',
  'callout-cloud',
  'heart',
  'lightning',
] as const;
export type ShapeKind = (typeof SHAPE_KINDS)[number];

export const SHAPE_OUTLINES = ['none', 'solid'] as const;
export type ShapeOutline = (typeof SHAPE_OUTLINES)[number];
export const SHAPE_FILLS = ['none', 'solid'] as const;
export type ShapeFill = (typeof SHAPE_FILLS)[number];

export const CANVAS_TRANSFORMS = ['rotate-cw', 'rotate-ccw', 'rotate-180', 'flip-horizontal', 'flip-vertical'] as const;
export type CanvasTransform = (typeof CANVAS_TRANSFORMS)[number];

export type QuarterTurn = 0 | 90 | 180 | 270;

/**
 * Freehand stroke. Points are a flat [x0, y0, x1, y1, ...] list in document pixel space.
 * - pencil: 1px-grid aliased line of width `size` (Bresenham squares), ignores `brush`.
 * - brush: rendered with `brush` style.
 * - eraser: square aliased stamp of side `size` painted with `color` (the secondary color).
 * `seed` drives every pseudo-random effect (airbrush, crayon texture) so all peers rasterize identically.
 */
export interface StrokeOp {
  kind: 'stroke';
  tool: StrokeTool;
  brush: BrushKind;
  color: Color;
  size: number;
  /** 0..1 */
  opacity: number;
  seed: number;
  points: number[];
}

/**
 * Vector shape rasterized once on commit.
 * points:
 * - line: [x1, y1, x2, y2]
 * - curve: [x1, y1, c1x, c1y, c2x, c2y, x2, y2] (cubic bezier)
 * - polygon: [x0, y0, x1, y1, ...] closed implicitly
 * - every other shape: [x1, y1, x2, y2], two opposite corners of the bounding box (may be inverted)
 */
export interface ShapeOp {
  kind: 'shape';
  shape: ShapeKind;
  points: number[];
  outline: ShapeOutline;
  fill: ShapeFill;
  outlineColor: Color;
  fillColor: Color;
  size: number;
  opacity: number;
}

/** Flood fill starting at an integer pixel. `tolerance` is the max per-channel distance (0..255). */
export interface FillOp {
  kind: 'fill';
  x: number;
  y: number;
  color: Color;
  opacity: number;
  tolerance: number;
}

export interface TextStyle {
  fontFamily: string;
  /** Font size in document pixels. */
  fontSize: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
}

/** Text wrapped inside the box (x, y, width, height). Lines are separated by "\n". */
export interface TextOp {
  kind: 'text';
  rect: Rect;
  text: string;
  style: TextStyle;
  color: Color;
  /** Opaque background fill of the whole box, or null for transparent. */
  background: Color | null;
  opacity: number;
}

/** Draws an asset (pasted or imported image) scaled into `rect`. */
export interface ImageOp {
  kind: 'image';
  asset: AssetId;
  rect: Rect;
  rotation: QuarterTurn;
  flipX: boolean;
  flipY: boolean;
  /** Pixels exactly matching this color are skipped ("transparent selection"). */
  transparentColor: Color | null;
}

/**
 * Lifts the pixels inside `source` (optionally clipped to polygon `mask`, flat points in document space),
 * fills the vacated area with `vacateColor` (null keeps the original pixels, used for duplicate-drag),
 * then draws the lifted pixels rotated/flipped and scaled into `target`.
 * Transform order: rotate (clockwise) -> flip -> scale to target.
 */
export interface SelectionOp {
  kind: 'selection';
  source: Rect;
  mask: number[] | null;
  target: Rect;
  rotation: QuarterTurn;
  flipX: boolean;
  flipY: boolean;
  vacateColor: Color | null;
  transparentColor: Color | null;
}

/** Paints a region (rect, optionally clipped by polygon mask) with a solid color. Used for "Delete selection". */
export interface EraseRegionOp {
  kind: 'erase-region';
  rect: Rect;
  mask: number[] | null;
  color: Color;
}

/** Changes the canvas size. Existing pixels move by (offsetX, offsetY); new area is filled with `background`. */
export interface ResizeCanvasOp {
  kind: 'resize-canvas';
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
  background: Color;
}

/** Resamples the whole image to a new size and optional skew (degrees). */
export interface ScaleCanvasOp {
  kind: 'scale-canvas';
  width: number;
  height: number;
  skewX: number;
  skewY: number;
  background: Color;
}

export interface TransformCanvasOp {
  kind: 'transform-canvas';
  transform: CanvasTransform;
}

/** Replaces the document with a blank canvas. Still undoable. */
export interface NewDocumentOp {
  kind: 'new-document';
  width: number;
  height: number;
  background: Color;
}

export interface UndoOp {
  kind: 'undo';
  target: OpId;
}

export interface RedoOp {
  kind: 'redo';
  target: OpId;
}

/** Ops that paint pixels inside the current canvas bounds. Rasterized by @tinta/drawing-engine renderOp. */
export type DrawOp = StrokeOp | ShapeOp | FillOp | TextOp | ImageOp | SelectionOp | EraseRegionOp;
/** Ops that replace the canvas bitmap (size or orientation). */
export type CanvasOp = ResizeCanvasOp | ScaleCanvasOp | TransformCanvasOp | NewDocumentOp;
export type HistoryOp = UndoOp | RedoOp;
export type DocumentOp = DrawOp | CanvasOp | HistoryOp;
export type DocumentOpKind = DocumentOp['kind'];

export interface OpEnvelope<T extends DocumentOp = DocumentOp> {
  id: OpId;
  author: PeerId;
  op: T;
}

/** An operation accepted by the host, with its global position in the document timeline. */
export interface CommittedOp<T extends DocumentOp = DocumentOp> extends OpEnvelope<T> {
  seq: number;
  /** Host wall-clock time (ms since epoch) when the op was sequenced. */
  time: number;
}

export function isHistoryOp(op: DocumentOp): op is HistoryOp {
  return op.kind === 'undo' || op.kind === 'redo';
}

export function isCanvasOp(op: DocumentOp): op is CanvasOp {
  return (
    op.kind === 'resize-canvas' ||
    op.kind === 'scale-canvas' ||
    op.kind === 'transform-canvas' ||
    op.kind === 'new-document'
  );
}

export function isDrawOp(op: DocumentOp): op is DrawOp {
  return !isHistoryOp(op) && !isCanvasOp(op);
}
