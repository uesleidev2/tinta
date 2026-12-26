import type { Rect, ShapeKind, ShapeOp } from '@tinta/shared';
import { inflateRect, pixelRect, pointsBounds, rectFromCorners } from './rect.js';
import { isTexturedStyle, texturedOutlineReach } from './shape-styles.js';

export type PathCommand =
  | { type: 'move'; x: number; y: number }
  | { type: 'line'; x: number; y: number }
  | { type: 'cubic'; c1x: number; c1y: number; c2x: number; c2y: number; x: number; y: number }
  | { type: 'close' };

export interface ShapeGeometry {
  commands: PathCommand[];
  /** Closed shapes can be filled; line and curve are open. */
  closed: boolean;
  /** Straight-edged polygons use miter joins, curved outlines round joins. */
  join: 'miter' | 'round';
}

/** Canvas miter limit used for shape outlines; bounds account for it. */
export const SHAPE_MITER_LIMIT = 4;

/** Subset of CanvasPath that shape tracing needs, so geometry can be recorded in tests. */
export type PathSink = Pick<CanvasPath, 'moveTo' | 'lineTo' | 'bezierCurveTo' | 'closePath'>;

const KAPPA = 0.5522847498307936;
const BOXED_POLYGONS = new Set<ShapeKind>([
  'rectangle',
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
  'lightning',
]);

const EMPTY: ShapeGeometry = { commands: [], closed: true, join: 'miter' };

type Polyline = number[];

/** Maps normalized (0..1) coordinates into the rect. */
function normalized(rect: Rect, coords: readonly number[]): Polyline {
  const out: Polyline = [];
  for (let i = 0; i < coords.length; i += 2) {
    out.push(rect.x + (coords[i] as number) * rect.width, rect.y + (coords[i + 1] as number) * rect.height);
  }
  return out;
}

/** Scales polylines (jointly) so their bounding box fills the rect. */
function fitTo(polylines: Polyline[], rect: Rect): Polyline[] {
  const all = polylines.flat();
  const bounds = pointsBounds(all);
  if (!bounds) return polylines;
  const sx = bounds.width > 0 ? rect.width / bounds.width : 0;
  const sy = bounds.height > 0 ? rect.height / bounds.height : 0;
  return polylines.map((poly) => {
    const out: Polyline = [];
    for (let i = 0; i < poly.length; i += 2) {
      out.push(rect.x + ((poly[i] as number) - bounds.x) * sx, rect.y + ((poly[i + 1] as number) - bounds.y) * sy);
    }
    return out;
  });
}

function regular(sides: number, startDegrees: number): Polyline {
  const out: Polyline = [];
  for (let i = 0; i < sides; i++) {
    const a = ((startDegrees + (i * 360) / sides) * Math.PI) / 180;
    out.push(Math.cos(a), Math.sin(a));
  }
  return out;
}

function star(points: number, inner: number): Polyline {
  const out: Polyline = [];
  for (let i = 0; i < points * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    const k = i % 2 === 0 ? 1 : inner;
    out.push(Math.cos(a) * k, Math.sin(a) * k);
  }
  return out;
}

function ellipsePolyline(cx: number, cy: number, rx: number, ry: number, segments: number): Polyline {
  const out: Polyline = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    out.push(cx + rx * Math.cos(a), cy + ry * Math.sin(a));
  }
  return out;
}

/** Polyline segment count for curved outlines; a multiple of 4 so the axis extremes are vertices. */
function segmentsFor(rect: Rect): number {
  return Math.ceil(Math.min(360, Math.max(32, (rect.width + rect.height) / 2)) / 4) * 4;
}

/**
 * Vertices (flat, closed implicitly) of the straight-edged shapes inside a normalized bbox, or null for shapes
 * that are curved or not bbox-based.
 */
export function shapeVertices(shape: ShapeKind, rect: Rect): number[] | null {
  switch (shape) {
    case 'rectangle':
      return normalized(rect, [0, 0, 1, 0, 1, 1, 0, 1]);
    case 'triangle':
      return normalized(rect, [0.5, 0, 1, 1, 0, 1]);
    case 'right-triangle':
      return normalized(rect, [0, 0, 1, 1, 0, 1]);
    case 'diamond':
      return normalized(rect, [0.5, 0, 1, 0.5, 0.5, 1, 0, 0.5]);
    case 'pentagon':
      return fitTo([regular(5, -90)], rect)[0] ?? null;
    case 'hexagon':
      return normalized(rect, [0.25, 0, 0.75, 0, 1, 0.5, 0.75, 1, 0.25, 1, 0, 0.5]);
    case 'arrow-right':
      return normalized(rect, [0, 0.25, 0.5, 0.25, 0.5, 0, 1, 0.5, 0.5, 1, 0.5, 0.75, 0, 0.75]);
    case 'arrow-left':
      return normalized(rect, [1, 0.25, 0.5, 0.25, 0.5, 0, 0, 0.5, 0.5, 1, 0.5, 0.75, 1, 0.75]);
    case 'arrow-up':
      return normalized(rect, [0.25, 1, 0.25, 0.5, 0, 0.5, 0.5, 0, 1, 0.5, 0.75, 0.5, 0.75, 1]);
    case 'arrow-down':
      return normalized(rect, [0.25, 0, 0.25, 0.5, 0, 0.5, 0.5, 1, 1, 0.5, 0.75, 0.5, 0.75, 0]);
    case 'star-4':
      return fitTo([star(4, 0.38)], rect)[0] ?? null;
    case 'star-5':
      return fitTo([star(5, 0.4)], rect)[0] ?? null;
    case 'star-6':
      return fitTo([star(6, 0.5)], rect)[0] ?? null;
    case 'lightning':
      return normalized(
        rect,
        [0.38, 0, 0.62, 0.3, 0.53, 0.35, 0.8, 0.6, 0.7, 0.65, 1, 1, 0.5, 0.72, 0.6, 0.67, 0.22, 0.45, 0.34, 0.39, 0, 0.17],
      );
    default:
      return null;
  }
}

function polygonCommands(out: PathCommand[], poly: Polyline, close: boolean): void {
  if (poly.length < 2) return;
  out.push({ type: 'move', x: poly[0] as number, y: poly[1] as number });
  for (let i = 2; i < poly.length; i += 2) out.push({ type: 'line', x: poly[i] as number, y: poly[i + 1] as number });
  if (close) out.push({ type: 'close' });
}

function ellipseCommands(out: PathCommand[], rect: Rect): void {
  const rx = rect.width / 2;
  const ry = rect.height / 2;
  const cx = rect.x + rx;
  const cy = rect.y + ry;
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  out.push({ type: 'move', x: cx + rx, y: cy });
  out.push({ type: 'cubic', c1x: cx + rx, c1y: cy + ky, c2x: cx + kx, c2y: cy + ry, x: cx, y: cy + ry });
  out.push({ type: 'cubic', c1x: cx - kx, c1y: cy + ry, c2x: cx - rx, c2y: cy + ky, x: cx - rx, y: cy });
  out.push({ type: 'cubic', c1x: cx - rx, c1y: cy - ky, c2x: cx - kx, c2y: cy - ry, x: cx, y: cy - ry });
  out.push({ type: 'cubic', c1x: cx + kx, c1y: cy - ry, c2x: cx + rx, c2y: cy - ky, x: cx + rx, y: cy });
  out.push({ type: 'close' });
}

/** Quarter-circle corner from (x0, y0) to (x1, y1) bulging toward (cornerX, cornerY). */
function corner(out: PathCommand[], x0: number, y0: number, cornerX: number, cornerY: number, x1: number, y1: number): void {
  out.push({
    type: 'cubic',
    c1x: x0 + (cornerX - x0) * KAPPA,
    c1y: y0 + (cornerY - y0) * KAPPA,
    c2x: x1 + (cornerX - x1) * KAPPA,
    c2y: y1 + (cornerY - y1) * KAPPA,
    x: x1,
    y: y1,
  });
}

/** Rounded rect, clockwise from the top edge; `bottomDetour` points are inserted on the bottom edge (right to left). */
function roundedRectCommands(out: PathCommand[], rect: Rect, radius: number, bottomDetour: Polyline = []): void {
  const { x, y, width, height } = rect;
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const right = x + width;
  const bottom = y + height;
  out.push({ type: 'move', x: x + r, y });
  out.push({ type: 'line', x: right - r, y });
  corner(out, right - r, y, right, y, right, y + r);
  out.push({ type: 'line', x: right, y: bottom - r });
  corner(out, right, bottom - r, right, bottom, right - r, bottom);
  for (let i = 0; i < bottomDetour.length; i += 2) {
    out.push({ type: 'line', x: bottomDetour[i] as number, y: bottomDetour[i + 1] as number });
  }
  out.push({ type: 'line', x: x + r, y: bottom });
  corner(out, x + r, bottom, x, bottom, x, bottom - r);
  out.push({ type: 'line', x, y: y + r });
  corner(out, x, y + r, x, y, x + r, y);
  out.push({ type: 'close' });
}

function ovalCallout(rect: Rect): Polyline {
  const body = { x: rect.x, y: rect.y, width: rect.width, height: rect.height * 0.8 };
  const cx = body.x + body.width / 2;
  const cy = body.y + body.height / 2;
  const n = segmentsFor(body);
  const start = 0.58 * Math.PI;
  const end = 0.72 * Math.PI;
  const out: Polyline = [];
  let tipDone = false;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    if (a > start && a < end) {
      if (!tipDone) {
        out.push(rect.x + rect.width * 0.15, rect.y + rect.height);
        tipDone = true;
      }
      continue;
    }
    out.push(cx + (body.width / 2) * Math.cos(a), cy + (body.height / 2) * Math.sin(a));
  }
  return out;
}

function cloudCallout(rect: Rect): Polyline[] {
  const bodyHeight = rect.height * 0.78;
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + bodyHeight / 2;
  const rx = (rect.width / 2) * 0.86;
  const ry = (bodyHeight / 2) * 0.8;
  const bumps = 9;
  const perBump = 14;
  const cloud: Polyline = [];
  for (let b = 0; b < bumps; b++) {
    const a0 = (b / bumps) * Math.PI * 2;
    const a1 = ((b + 1) / bumps) * Math.PI * 2;
    const p0x = cx + rx * Math.cos(a0);
    const p0y = cy + ry * Math.sin(a0);
    const p1x = cx + rx * Math.cos(a1);
    const p1y = cy + ry * Math.sin(a1);
    const mx = (p0x + p1x) / 2;
    const my = (p0y + p1y) / 2;
    const radius = Math.hypot(p1x - p0x, p1y - p0y) / 2;
    const base = Math.atan2(p1y - p0y, p1x - p0x);
    for (let i = 0; i < perBump; i++) {
      const t = base + Math.PI + (i / perBump) * Math.PI;
      cloud.push(mx + radius * Math.cos(t), my + radius * Math.sin(t));
    }
  }
  const bubble1 = ellipsePolyline(rect.x + rect.width * 0.24, rect.y + rect.height * 0.85, rect.width * 0.05, rect.height * 0.04, 24);
  const bubble2 = ellipsePolyline(rect.x + rect.width * 0.12, rect.y + rect.height * 0.96, rect.width * 0.03, rect.height * 0.025, 16);
  return fitTo([cloud, bubble1, bubble2], rect);
}

function heart(rect: Rect): Polyline {
  const n = Math.max(64, segmentsFor(rect));
  const raw: Polyline = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    raw.push(16 * Math.sin(t) ** 3, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)));
  }
  return fitTo([raw], rect)[0] ?? [];
}

function roundedPoints(points: readonly number[]): number[] {
  return points.map((v) => Math.round(v));
}

/** Normalized integer bbox of a boxed shape (two opposite corners, possibly inverted). */
export function shapeBox(points: readonly number[]): Rect | null {
  if (points.length < 4) return null;
  const [x1, y1, x2, y2] = roundedPoints(points.slice(0, 4)) as [number, number, number, number];
  return rectFromCorners(x1, y1, x2, y2);
}

/**
 * Path geometry for a shape in document space. Coordinates are rounded to whole pixels so straight edges land
 * on pixel boundaries. A boxed shape with a zero-size box has no geometry.
 */
export function shapeGeometry(shape: ShapeKind, points: readonly number[]): ShapeGeometry {
  const commands: PathCommand[] = [];
  if (shape === 'line') {
    if (points.length < 4) return EMPTY;
    const [x1, y1, x2, y2] = roundedPoints(points.slice(0, 4)) as [number, number, number, number];
    if (x1 === x2 && y1 === y2) return EMPTY;
    polygonCommands(commands, [x1, y1, x2, y2], false);
    return { commands, closed: false, join: 'round' };
  }
  if (shape === 'curve') {
    if (points.length < 8) return EMPTY;
    const [x1, y1, c1x, c1y, c2x, c2y, x2, y2] = roundedPoints(points.slice(0, 8)) as [
      number, number, number, number, number, number, number, number,
    ];
    if (x1 === x2 && y1 === y2 && c1x === x1 && c1y === y1 && c2x === x1 && c2y === y1) return EMPTY;
    commands.push({ type: 'move', x: x1, y: y1 }, { type: 'cubic', c1x, c1y, c2x, c2y, x: x2, y: y2 });
    return { commands, closed: false, join: 'round' };
  }
  if (shape === 'polygon') {
    if (points.length < 4) return EMPTY;
    polygonCommands(commands, roundedPoints(points.slice(0, points.length - (points.length % 2))), true);
    return { commands, closed: true, join: 'miter' };
  }
  const rect = shapeBox(points);
  if (!rect || (rect.width === 0 && rect.height === 0)) return EMPTY;
  if (BOXED_POLYGONS.has(shape)) {
    polygonCommands(commands, shapeVertices(shape, rect) ?? [], true);
    return { commands, closed: true, join: 'miter' };
  }
  switch (shape) {
    case 'oval':
      ellipseCommands(commands, rect);
      break;
    case 'rounded-rectangle':
      roundedRectCommands(commands, rect, Math.min(rect.width, rect.height) * 0.15);
      break;
    case 'callout-rounded': {
      const body = { x: rect.x, y: rect.y, width: rect.width, height: rect.height * 0.72 };
      const bottom = body.y + body.height;
      const tail = [
        rect.x + rect.width * 0.32, bottom,
        rect.x + rect.width * 0.12, rect.y + rect.height,
        rect.x + rect.width * 0.2, bottom,
      ];
      roundedRectCommands(commands, body, Math.min(body.width, body.height) * 0.15, tail);
      break;
    }
    case 'callout-oval':
      polygonCommands(commands, ovalCallout(rect), true);
      break;
    case 'callout-cloud':
      for (const poly of cloudCallout(rect)) polygonCommands(commands, poly, true);
      break;
    case 'heart':
      polygonCommands(commands, heart(rect), true);
      break;
    default:
      return EMPTY;
  }
  return { commands, closed: true, join: 'round' };
}

export function tracePath(sink: PathSink, commands: readonly PathCommand[]): void {
  for (const c of commands) {
    switch (c.type) {
      case 'move':
        sink.moveTo(c.x, c.y);
        break;
      case 'line':
        sink.lineTo(c.x, c.y);
        break;
      case 'cubic':
        sink.bezierCurveTo(c.c1x, c.c1y, c.c2x, c.c2y, c.x, c.y);
        break;
      case 'close':
        sink.closePath();
        break;
    }
  }
}

/** Issues the shape's path commands on `sink` (does not call beginPath). */
export function buildShapePath(sink: PathSink, shape: ShapeKind, points: readonly number[]): void {
  tracePath(sink, shapeGeometry(shape, points).commands);
}

/** Outline width actually stroked: whole pixels, at least 1. */
export function shapeLineWidth(size: number): number {
  return Math.max(1, Math.round(size));
}

/** Conservative integer rect the shape may paint, including outline width, miter spikes and antialiasing. */
export function getShapeBounds(op: ShapeOp): Rect {
  const geometry = shapeGeometry(op.shape, op.points);
  const base =
    op.shape === 'line' || op.shape === 'curve' || op.shape === 'polygon'
      ? pointsBounds(roundedPoints(op.points))
      : shapeBox(op.points);
  if (!base) return { x: 0, y: 0, width: 0, height: 0 };
  const width = shapeLineWidth(op.size);
  const stroke =
    op.outline === 'solid'
      ? geometry.join === 'miter'
        ? (width * SHAPE_MITER_LIMIT) / 2
        : width / 2
      : isTexturedStyle(op.outline)
        ? texturedOutlineReach(op.outline, op.size)
        : 0;
  return pixelRect(inflateRect(base, Math.ceil(stroke) + 2));
}
