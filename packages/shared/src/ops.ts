export type PeerId = string;
export type OpId = string;
export type AssetId = string;
export type LayerId = string;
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

/** Paint's outline and fill styles; the textured ones use the brush of the same name. */
export const SHAPE_OUTLINES = ['none', 'solid', 'crayon', 'marker', 'oil', 'natural-pencil', 'watercolor'] as const;
export type ShapeOutline = (typeof SHAPE_OUTLINES)[number];
export const SHAPE_FILLS = ['none', 'solid', 'crayon', 'marker', 'oil', 'natural-pencil', 'watercolor'] as const;
export type ShapeFill = (typeof SHAPE_FILLS)[number];

export const CANVAS_TRANSFORMS = ['rotate-cw', 'rotate-ccw', 'rotate-180', 'flip-horizontal', 'flip-vertical'] as const;
export type CanvasTransform = (typeof CANVAS_TRANSFORMS)[number];

export type QuarterTurn = 0 | 90 | 180 | 270;

/** Paint.NET adjustments and effects, in menu order. */
export const ADJUST_EFFECTS = [
  'auto-level',
  'black-and-white',
  'brightness-contrast',
  'hue-saturation',
  'invert',
  'posterize',
  'sepia',
  'gaussian-blur',
  'sharpen',
  'noise',
  'pixelate',
  'emboss',
] as const;
export type AdjustEffect = (typeof ADJUST_EFFECTS)[number];

/** Integer parameters of each effect: [min, max, default]. Ops must carry exactly these keys. */
export const ADJUST_PARAMS: Record<AdjustEffect, Readonly<Record<string, readonly [number, number, number]>>> = {
  'auto-level': {},
  'black-and-white': {},
  'brightness-contrast': { brightness: [-100, 100, 0], contrast: [-100, 100, 0] },
  'hue-saturation': { hue: [-180, 180, 0], saturation: [0, 200, 100], lightness: [-100, 100, 0] },
  invert: {},
  posterize: { levels: [2, 64, 16] },
  sepia: {},
  'gaussian-blur': { radius: [0, 200, 2] },
  sharpen: { amount: [1, 20, 10] },
  noise: { intensity: [0, 100, 64], saturation: [0, 400, 100], coverage: [0, 100, 100] },
  pixelate: { size: [1, 100, 2] },
  emboss: { angle: [0, 360, 0] },
};

export const GRADIENT_TYPES = ['linear', 'reflected', 'diamond', 'radial'] as const;
export type GradientType = (typeof GRADIENT_TYPES)[number];
export const GRADIENT_MODES = ['color', 'transparency'] as const;
export type GradientMode = (typeof GRADIENT_MODES)[number];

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
  /** Eraser on an upper layer: clears to transparent instead of painting `color`. */
  erase?: boolean;
  /** Color eraser (eraser with the right button): only opaque pixels exactly this color become `color`. */
  replace?: Color;
  /** Layer painted on; absent means the bottom layer. Ops whose layer no longer exists paint nothing. */
  layer?: LayerId;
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
  /** Drives the textured outline and fill styles (crayon grain, oil bristles, ...). Absent means 0. */
  seed?: number;
  /** Layer painted on; absent means the bottom layer. Ops whose layer no longer exists paint nothing. */
  layer?: LayerId;
}

/** Flood fill starting at an integer pixel. `tolerance` is the max per-channel distance (0..255). */
export interface FillOp {
  kind: 'fill';
  x: number;
  y: number;
  color: Color;
  opacity: number;
  tolerance: number;
  /** Layer painted on; absent means the bottom layer. Ops whose layer no longer exists paint nothing. */
  layer?: LayerId;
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
  /** Layer painted on; absent means the bottom layer. Ops whose layer no longer exists paint nothing. */
  layer?: LayerId;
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
  /** Layer painted on; absent means the bottom layer. Ops whose layer no longer exists paint nothing. */
  layer?: LayerId;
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
  /** Upper layers: the vacated area becomes transparent (vacateColor is ignored). */
  clearSource?: boolean;
  /** Layer painted on; absent means the bottom layer. Ops whose layer no longer exists paint nothing. */
  layer?: LayerId;
}

/** Paints a region (rect, optionally clipped by polygon mask) with a solid color. Used for "Delete selection". */
export interface EraseRegionOp {
  kind: 'erase-region';
  rect: Rect;
  mask: number[] | null;
  color: Color;
  /** Upper layers: make the region transparent instead of painting `color`. */
  clear?: boolean;
  /** Layer painted on; absent means the bottom layer. Ops whose layer no longer exists paint nothing. */
  layer?: LayerId;
}

/**
 * Multiplies the layer's alpha inside `rect` by the alpha of `asset` scaled to `rect` ("Remove background").
 * The mask is computed once by the submitting peer, so every peer applies identical pixels.
 */
export interface AlphaMaskOp {
  kind: 'alpha-mask';
  asset: AssetId;
  rect: Rect;
  /** Layer painted on; absent means the bottom layer. Ops whose layer no longer exists paint nothing. */
  layer?: LayerId;
}

/**
 * Adjustment or effect computed in plain TypeScript on the layer's pixels inside `rect` (optionally clipped to
 * polygon `mask`, even-odd, pixel centers), so every peer gets identical pixels. Neighborhood effects read pixels
 * around `rect` but only write inside it. `params` has exactly the keys of ADJUST_PARAMS[effect]; `seed` drives noise.
 */
export interface AdjustOp {
  kind: 'adjust';
  effect: AdjustEffect;
  rect: Rect;
  mask: number[] | null;
  params: Record<string, number>;
  seed: number;
  /** Layer painted on; absent means the bottom layer. Ops whose layer no longer exists paint nothing. */
  layer?: LayerId;
}

/**
 * Paint.NET gradient from (x1, y1) (`color1`) to (x2, y2) (`color2`), inside `rect` (optionally clipped to polygon
 * `mask`). Color mode blends the gradient over the pixels with `opacity`; transparency mode fades the existing
 * pixels' alpha from opaque at the start to transparent at the end (scaled by `opacity`), ignoring the colors.
 */
export interface GradientOp {
  kind: 'gradient';
  gradient: GradientType;
  mode: GradientMode;
  /** [x1, y1, x2, y2] in document pixels. */
  points: number[];
  color1: Color;
  color2: Color;
  /** 0..1 */
  opacity: number;
  /** Transparency mode: transparent at the start and opaque at the end instead (right-drag). */
  reverse?: boolean;
  rect: Rect;
  mask: number[] | null;
  /** Layer painted on; absent means the bottom layer. Ops whose layer no longer exists paint nothing. */
  layer?: LayerId;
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

/** Inserts an empty (transparent) layer at `index` (0 = bottom). */
export interface AddLayerOp {
  kind: 'add-layer';
  layer: LayerId;
  index: number;
  name: string;
  /** Group the new layer joins; absent or '' for none. */
  group?: string;
}

export interface DeleteLayerOp {
  kind: 'delete-layer';
  layer: LayerId;
}

/** Copies `source` (pixels and properties) into a new layer right above it. */
export interface DuplicateLayerOp {
  kind: 'duplicate-layer';
  source: LayerId;
  layer: LayerId;
  name: string;
}

/** Moves a layer to `index` in the stack (0 = bottom). */
export interface MoveLayerOp {
  kind: 'move-layer';
  layer: LayerId;
  index: number;
}

export interface SetLayerOp {
  kind: 'set-layer';
  layer: LayerId;
  name?: string;
  /** Group label shown in the layers panel; '' removes the layer from its group. */
  group?: string;
  visible?: boolean;
  /** 0..1 */
  opacity?: number;
}

/** Composites a layer (with its opacity, if visible) onto the layer below it and removes it. */
export interface MergeDownOp {
  kind: 'merge-down';
  layer: LayerId;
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
export type DrawOp = StrokeOp | ShapeOp | FillOp | TextOp | ImageOp | SelectionOp | EraseRegionOp | AlphaMaskOp | AdjustOp | GradientOp;
/** Ops that replace the canvas bitmap (size or orientation). */
export type CanvasOp = ResizeCanvasOp | ScaleCanvasOp | TransformCanvasOp | NewDocumentOp;
/** Ops that change the layer stack (not pixels inside a layer). */
export type LayerOp = AddLayerOp | DeleteLayerOp | DuplicateLayerOp | MoveLayerOp | SetLayerOp | MergeDownOp;
export type HistoryOp = UndoOp | RedoOp;
export type DocumentOp = DrawOp | CanvasOp | LayerOp | HistoryOp;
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

/** The shared asset an op draws from (images and remove-background masks), or null. */
export function opAsset(op: DocumentOp): AssetId | null {
  return op.kind === 'image' || op.kind === 'alpha-mask' ? op.asset : null;
}

export function isLayerOp(op: DocumentOp): op is LayerOp {
  return (
    op.kind === 'add-layer' ||
    op.kind === 'delete-layer' ||
    op.kind === 'duplicate-layer' ||
    op.kind === 'move-layer' ||
    op.kind === 'set-layer' ||
    op.kind === 'merge-down'
  );
}

export function isDrawOp(op: DocumentOp): op is DrawOp {
  return !isHistoryOp(op) && !isCanvasOp(op) && !isLayerOp(op);
}
