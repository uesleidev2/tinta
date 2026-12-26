import type { Color, Rect, ShapeFill, ShapeOutline } from '@tinta/shared';
import { BRUSHES } from './brushes/index.js';
import { parseColor, type Rgb } from './color.js';
import { surfaceContext } from './context.js';
import { CoverageMask } from './mask.js';
import { hashNoise } from './prng.js';
import { capsuleProximity } from './raster.js';
import { inflateRect, intersectRect, isEmptyRect, pixelRect, pointsBounds } from './rect.js';
import type { PathCommand } from './shapes.js';
import type { Context2D, RenderEnv } from './types.js';

/** Outline and fill styles drawn with a brush texture instead of a canvas path. */
export type TexturedStyle = Exclude<ShapeOutline | ShapeFill, 'none' | 'solid'>;

export function isTexturedStyle(style: ShapeOutline | ShapeFill): style is TexturedStyle {
  return style !== 'none' && style !== 'solid';
}

/** Max distance from the path at which a textured outline may paint. */
export function texturedOutlineReach(style: TexturedStyle, size: number): number {
  return BRUSHES[style].reach(size);
}

export interface Subpath {
  /** Flat [x, y, ...]; closed subpaths do not repeat their first point. */
  points: number[];
  closed: boolean;
}

function pushPoint(out: number[], x: number, y: number): void {
  const n = out.length;
  if (n >= 2 && out[n - 2] === x && out[n - 1] === y) return;
  out.push(x, y);
}

/** Flattens path commands into polylines (cubics into chords of about 4 px). */
export function flattenPath(commands: readonly PathCommand[]): Subpath[] {
  const out: Subpath[] = [];
  let current: Subpath | null = null;
  let x = 0;
  let y = 0;
  const finish = () => {
    if (current && current.points.length >= 2) {
      const p = current.points;
      const n = p.length;
      if (current.closed && n >= 4 && p[0] === p[n - 2] && p[1] === p[n - 1]) p.length = n - 2;
      out.push(current);
    }
    current = null;
  };
  for (const c of commands) {
    switch (c.type) {
      case 'move':
        finish();
        current = { points: [c.x, c.y], closed: false };
        x = c.x;
        y = c.y;
        break;
      case 'line':
        if (!current) current = { points: [x, y], closed: false };
        pushPoint(current.points, c.x, c.y);
        x = c.x;
        y = c.y;
        break;
      case 'cubic': {
        if (!current) current = { points: [x, y], closed: false };
        const length = Math.hypot(c.c1x - x, c.c1y - y) + Math.hypot(c.c2x - c.c1x, c.c2y - c.c1y) + Math.hypot(c.x - c.c2x, c.y - c.c2y);
        const steps = Math.max(4, Math.min(256, Math.ceil(length / 4)));
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const u = 1 - t;
          const a = u * u * u;
          const b = 3 * u * u * t;
          const d = 3 * u * t * t;
          const e = t * t * t;
          pushPoint(current.points, a * x + b * c.c1x + d * c.c2x + e * c.x, a * y + b * c.c1y + d * c.c2y + e * c.y);
        }
        x = c.x;
        y = c.y;
        break;
      }
      case 'close':
        if (current) {
          current.closed = true;
          x = current.points[0] as number;
          y = current.points[1] as number;
        }
        finish();
        break;
    }
  }
  finish();
  return out;
}

/**
 * Brush polyline for a subpath: segments no longer than `step`; a closed subpath starts and ends in the middle
 * of its first edge so the brush's caps meet inside a straight run instead of at a corner.
 */
export function brushPolyline(sub: Subpath, step: number): Float64Array {
  const src = sub.points;
  const n = src.length >> 1;
  const pts: number[] = [];
  if (sub.closed && n >= 2) {
    const mx = ((src[0] as number) + (src[2] as number)) / 2;
    const my = ((src[1] as number) + (src[3] as number)) / 2;
    pts.push(mx, my);
    for (let i = 1; i <= n; i++) pts.push(src[(i % n) * 2] as number, src[(i % n) * 2 + 1] as number);
    pts.push(mx, my);
  } else {
    for (let i = 0; i < n * 2; i++) pts.push(src[i] as number);
  }
  const out: number[] = [pts[0] as number, pts[1] as number];
  for (let i = 2; i < pts.length; i += 2) {
    const ax = pts[i - 2] as number;
    const ay = pts[i - 1] as number;
    const bx = pts[i] as number;
    const by = pts[i + 1] as number;
    const length = Math.hypot(bx - ax, by - ay);
    if (length === 0) continue;
    const pieces = Math.ceil(length / step);
    for (let s = 1; s <= pieces; s++) out.push(ax + ((bx - ax) * s) / pieces, ay + ((by - ay) * s) / pieces);
  }
  return Float64Array.from(out);
}

/** Strokes every subpath with the style's brush at `size` into `mask` (max-combined between subpaths). */
export function rasterizeTexturedOutline(mask: CoverageMask, subpaths: readonly Subpath[], style: TexturedStyle, size: number, seed: number): void {
  const brush = BRUSHES[style];
  const step = Math.max(2, size / 4);
  const reach = Math.ceil(brush.reach(size)) + 1;
  subpaths.forEach((sub, index) => {
    const points = brushPolyline(sub, step);
    const input = { points, count: points.length >> 1, size, seed: (seed + Math.imul(index, 0x9e3779b1)) >>> 0 };
    if (subpaths.length === 1) {
      brush.paint(mask, input);
      return;
    }
    const bounds = pointsBounds(points);
    if (!bounds) return;
    const own = intersectRect(pixelRect(inflateRect(bounds, reach)), { x: mask.x, y: mask.y, width: mask.width, height: mask.height });
    if (isEmptyRect(own)) return;
    const part = new CoverageMask(own);
    brush.paint(part, input);
    for (let y = 0; y < part.height; y++) {
      const src = y * part.width;
      const dst = (part.y - mask.y + y) * mask.width + (part.x - mask.x);
      for (let x = 0; x < part.width; x++) {
        const v = part.data[src + x] as number;
        if (v > (mask.data[dst + x] as number)) mask.data[dst + x] = v;
      }
    }
  });
}

const SUBSAMPLES = 4;
let cover = new Float32Array(0);
let delta = new Float32Array(0);
let edgeData = new Float64Array(0);
let crossX = new Float64Array(16);
let crossW = new Int8Array(16);

/**
 * Antialiased nonzero interior of the closed subpaths written into `mask`: four sample rows per pixel,
 * each with exact horizontal span coverage. Pixels entirely outside the outline stay 0.
 */
export function rasterizeInterior(mask: CoverageMask, subpaths: readonly Subpath[]): void {
  const { width, height } = mask;
  if (width <= 0 || height <= 0) return;
  let edgeCount = 0;
  for (const sub of subpaths) edgeCount += sub.points.length >> 1;
  if (edgeData.length < edgeCount * 5) edgeData = new Float64Array(edgeCount * 10);
  // Edges as (yTop, yBottom, xAtTop, dx/dy, winding), sorted by yTop.
  let m = 0;
  for (const sub of subpaths) {
    const p = sub.points;
    const n = p.length >> 1;
    if (n < 2) continue;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const x0 = p[i * 2] as number;
      const y0 = p[i * 2 + 1] as number;
      const x1 = p[j * 2] as number;
      const y1 = p[j * 2 + 1] as number;
      if (y0 === y1) continue;
      const down = y1 > y0;
      const k = m * 5;
      edgeData[k] = down ? y0 : y1;
      edgeData[k + 1] = down ? y1 : y0;
      edgeData[k + 2] = down ? x0 : x1;
      edgeData[k + 3] = (x1 - x0) / (y1 - y0);
      edgeData[k + 4] = down ? 1 : -1;
      m++;
    }
  }
  if (m === 0) return;
  const order = Array.from({ length: m }, (_, i) => i).sort((a, b) => (edgeData[a * 5] as number) - (edgeData[b * 5] as number) || a - b);
  if (cover.length < width + 2) {
    cover = new Float32Array(width + 2);
    delta = new Float32Array(width + 2);
  }
  const active: number[] = [];
  let next = 0;
  const share = 1 / SUBSAMPLES;
  const data = mask.data;
  for (let y = 0; y < height; y++) {
    const gy = mask.y + y;
    let touched = false;
    for (let s = 0; s < SUBSAMPLES; s++) {
      const sy = gy + (s + 0.5) * share;
      while (next < m && (edgeData[(order[next] as number) * 5] as number) <= sy) active.push(order[next++] as number);
      let count = 0;
      for (let a = active.length - 1; a >= 0; a--) {
        const k = (active[a] as number) * 5;
        if ((edgeData[k + 1] as number) <= sy) {
          active[a] = active[active.length - 1] as number;
          active.pop();
          continue;
        }
        if ((edgeData[k] as number) > sy) continue;
        if (count >= crossX.length) {
          const nx = new Float64Array(count * 2);
          nx.set(crossX);
          crossX = nx;
          const nw = new Int8Array(count * 2);
          nw.set(crossW);
          crossW = nw;
        }
        crossX[count] = (edgeData[k + 2] as number) + (sy - (edgeData[k] as number)) * (edgeData[k + 3] as number);
        crossW[count] = edgeData[k + 4] as number;
        count++;
      }
      if (count < 2) continue;
      for (let i = 1; i < count; i++) {
        const cx = crossX[i] as number;
        const cw = crossW[i] as number;
        let j = i - 1;
        while (j >= 0 && (crossX[j] as number) > cx) {
          crossX[j + 1] = crossX[j] as number;
          crossW[j + 1] = crossW[j] as number;
          j--;
        }
        crossX[j + 1] = cx;
        crossW[j + 1] = cw;
      }
      let winding = 0;
      for (let i = 0; i + 1 < count; i++) {
        winding += crossW[i] as number;
        if (winding === 0) continue;
        const a = Math.max(0, (crossX[i] as number) - mask.x);
        const b = Math.min(width, (crossX[i + 1] as number) - mask.x);
        if (b <= a) continue;
        touched = true;
        const ia = Math.floor(a);
        const ib = Math.floor(b);
        if (ia === ib) {
          cover[ia] = (cover[ia] as number) + (b - a) * share;
        } else {
          cover[ia] = (cover[ia] as number) + (ia + 1 - a) * share;
          if (ib < width) cover[ib] = (cover[ib] as number) + (b - ib) * share;
          delta[ia + 1] = (delta[ia + 1] as number) + share;
          delta[ib] = (delta[ib] as number) - share;
        }
      }
    }
    if (!touched) continue;
    const row = y * width;
    let run = 0;
    for (let x = 0; x < width; x++) {
      run += delta[x] as number;
      const v = run + (cover[x] as number);
      data[row + x] = v <= 1e-6 ? 0 : v >= 1 ? 1 : v;
    }
    cover.fill(0, 0, width + 1);
    delta.fill(0, 0, width + 1);
  }
}

const TILE = 256;
const tiles = new Map<string, Float32Array>();

/**
 * A 256x256 texture tile built from hashNoise, cached per kind and seed. Fills read it as
 * tile[(y & 255) * 256 + (x & 255)]: the period is far larger than the grain, so the repeat is invisible and no
 * pixel needs its own hash.
 */
function tile(kind: string, seed: number, build: (x: number, y: number) => number): Float32Array {
  const key = kind + ':' + seed;
  let out = tiles.get(key);
  if (!out) {
    out = new Float32Array(TILE * TILE);
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) out[y * TILE + x] = build(x, y);
    if (tiles.size >= 32) tiles.delete(tiles.keys().next().value as string);
    tiles.set(key, out);
  }
  return out;
}

let rowBuf = new Float32Array(0);
let rowBuf2 = new Float32Array(0);
let rimBuf = new Float32Array(0);

function ensureRows(width: number): [Float32Array, Float32Array] {
  if (rowBuf.length < width + 1) {
    rowBuf = new Float32Array(width + 1);
    rowBuf2 = new Float32Array(width + 1);
  }
  return [rowBuf, rowBuf2];
}

/** Smooth value noise along a row (gy fixed), lattice every `cell` px, written for x in [x0, x0 + width). */
function noiseRow(out: Float32Array, x0: number, width: number, gy: number, cell: number, seed: number): void {
  const fy = gy / cell;
  const iy = Math.floor(fy);
  let ty = fy - iy;
  ty = ty * ty * (3 - 2 * ty);
  const firstCell = Math.floor(x0 / cell);
  const lastCell = Math.floor((x0 + width) / cell) + 1;
  let prev = 0;
  for (let c = firstCell; c <= lastCell; c++) {
    const top = hashNoise(c, iy, seed);
    const value = top + (hashNoise(c, iy + 1, seed) - top) * ty;
    if (c > firstCell) {
      const start = Math.max(x0, (c - 1) * cell);
      const end = Math.min(x0 + width, c * cell);
      for (let x = start; x < end; x++) {
        let tx = (x - (c - 1) * cell) / cell;
        tx = tx * tx * (3 - 2 * tx);
        out[x - x0] = prev + (value - prev) * tx;
      }
    }
    prev = value;
  }
}

/** Waxy two-scale paper grain like the crayon brush (pigment skips the valleys), in strokes of varying pressure. */
function crayonTexture(mask: CoverageMask, _subpaths: readonly Subpath[], size: number, seed: number): void {
  const band = Math.max(8, Math.round(size * 2.5));
  const coarseSeed = seed ^ 0x9e3779b9;
  // Valleys hold their partial coverage; peaks are marked -1 and take the stroke's pressure.
  const grain = tile('crayon', seed, (x, y) => {
    const g = 0.55 * hashNoise(x, y, seed) + 0.45 * hashNoise(x >> 1, y >> 1, coarseSeed);
    return g > 0.42 ? -1 : g * 0.6;
  });
  const bandSeed = seed ^ 0x51ed270b;
  const data = mask.data;
  for (let y = 0; y < mask.height; y++) {
    const gy = mask.y + y;
    const pressure = 0.92 * (0.8 + 0.2 * hashNoise(Math.floor(gy / band), 0, bandSeed));
    const row = y * mask.width;
    const tileRow = (gy & 255) * TILE;
    for (let x = 0; x < mask.width; x++) {
      const v = data[row + x] as number;
      if (v === 0) continue;
      const g = grain[tileRow + ((mask.x + x) & 255)] as number;
      data[row + x] = v * (g < 0 ? pressure : g);
    }
  }
}

const MARKER_ALPHA = 0.5;

/** Flat translucent ink in horizontal strokes; where two strokes overlap the ink doubles up. */
function markerTexture(mask: CoverageMask, _subpaths: readonly Subpath[], size: number, seed: number): void {
  const pitch = Math.max(10, Math.round(size * 3));
  const thickness = pitch * 1.3;
  const data = mask.data;
  for (let y = 0; y < mask.height; y++) {
    const gy = mask.y + y;
    let clear = 1;
    const first = Math.floor((gy - thickness) / pitch) - 1;
    const last = Math.floor(gy / pitch) + 1;
    for (let k = first; k <= last; k++) {
      const top = k * pitch + hashNoise(k, 1, seed) * pitch * 0.2;
      const overlap = Math.min(gy + 1, top + thickness) - Math.max(gy, top);
      if (overlap > 0) clear *= 1 - MARKER_ALPHA * Math.min(1, overlap);
    }
    const ink = 1 - clear;
    const row = y * mask.width;
    for (let x = 0; x < mask.width; x++) {
      const v = data[row + x] as number;
      if (v !== 0) data[row + x] = v * ink;
    }
  }
}

/** Horizontal strokes made of bristle streaks; paint thins toward each stroke's edges and along its length. */
function oilTexture(mask: CoverageMask, _subpaths: readonly Subpath[], size: number, seed: number): void {
  const stroke = Math.max(10, Math.round(size * 3));
  const [along, load] = ensureRows(mask.width);
  const data = mask.data;
  const streakSeed = seed ^ 0x2545f491;
  let loaded = NaN;
  for (let y = 0; y < mask.height; y++) {
    const gy = mask.y + y;
    const k = Math.floor(gy / stroke);
    if (k !== loaded) {
      noiseRow(along, mask.x, mask.width, k * 7, 48, seed);
      for (let x = 0; x < mask.width; x++) load[x] = 0.8 + 0.2 * (along[x] as number);
      loaded = k;
    }
    const f = ((gy - k * stroke + 0.5) / stroke) * 2 - 1;
    const paint = 0.65 * (0.6 + 0.4 * hashNoise(gy, k, streakSeed)) * (1 - 0.35 * f * f);
    const row = y * mask.width;
    for (let x = 0; x < mask.width; x++) {
      const v = data[row + x] as number;
      if (v !== 0) data[row + x] = v * (0.35 + paint * (load[x] as number));
    }
  }
}

/** Diagonal graphite hatching with the natural pencil's grain; each line has its own pressure and breaks. */
function pencilTexture(mask: CoverageMask, _subpaths: readonly Subpath[], size: number, seed: number): void {
  const spacing = Math.max(4, Math.round(size * 1.5));
  const reach = Math.max(0.6, size / 4) + 0.5;
  const dash = spacing * 12;
  const lineSeed = seed ^ 0x68e31da4;
  const grain = tile('pencil', seed, (x, y) => 0.9 * (0.35 + 0.65 * hashNoise(x, y, seed)));
  const breaks = tile('pencil-breaks', lineSeed, (x, y) => (hashNoise(x, y, lineSeed) < 0.15 ? 0.35 : 1));
  const firstLine = Math.floor((mask.x + mask.y) / spacing) - 1;
  const lines = Math.floor((mask.width + mask.height) / spacing) + 4;
  const centers = new Float64Array(lines);
  const pressures = new Float64Array(lines);
  const offsets = new Float64Array(lines);
  for (let i = 0; i < lines; i++) {
    const line = firstLine + i;
    centers[i] = line * spacing + spacing * (0.35 + 0.3 * hashNoise(line, 0, lineSeed));
    offsets[i] = hashNoise(line, 1, lineSeed) * dash;
    pressures[i] = 0.6 + 0.4 * hashNoise(line, 2, lineSeed);
  }
  // Along a row u = x + y + 0.5 grows by one per pixel, so each line covers a short run of pixels.
  const halfRun = reach * Math.SQRT2;
  const [hatch] = ensureRows(mask.width);
  const data = mask.data;
  for (let y = 0; y < mask.height; y++) {
    const gy = mask.y + y;
    const row = y * mask.width;
    hatch.fill(0, 0, mask.width);
    const uStart = mask.x + gy + 0.5;
    const iFrom = Math.max(0, Math.floor((uStart - halfRun) / spacing) - firstLine - 1);
    const iTo = Math.min(lines - 1, Math.floor((uStart + mask.width + halfRun) / spacing) - firstLine + 1);
    for (let i = iFrom; i <= iTo; i++) {
      const center = centers[i] as number;
      const x0 = Math.max(0, Math.ceil(center - halfRun - uStart));
      const x1 = Math.min(mask.width - 1, Math.floor(center + halfRun - uStart));
      const line = firstLine + i;
      const pressure = pressures[i] as number;
      const offset = (offsets[i] as number) - 2 * gy;
      for (let x = x0; x <= x1; x++) {
        const c = reach - Math.abs(uStart + x - center) * Math.SQRT1_2;
        if (c <= 0) continue;
        const piece = Math.floor((mask.x + x + offset) / dash);
        const value = Math.min(1, c) * pressure * (breaks[(piece & 255) * TILE + (line & 255)] as number);
        if (value > (hatch[x] as number)) hatch[x] = value;
      }
    }
    const tileRow = (gy & 255) * TILE;
    for (let x = 0; x < mask.width; x++) {
      const v = data[row + x] as number;
      if (v !== 0) data[row + x] = v * (hatch[x] as number) * (grain[tileRow + ((mask.x + x) & 255)] as number);
    }
  }
}

/** Width of the darker rim where watercolor pigment pools along the shape's edge. */
export function watercolorRim(size: number): number {
  return Math.max(8, Math.round(size * 2.5));
}

/**
 * Soft translucent wash, darker where pigment pools along the edge, with faint blotches. Closeness to the edge
 * comes from the outline itself (as the watercolor brush measures closeness to its centerline), so it costs
 * perimeter x rim instead of a distance transform over the whole area.
 */
function watercolorTexture(mask: CoverageMask, subpaths: readonly Subpath[], size: number, seed: number): void {
  const { width, height } = mask;
  const rim = watercolorRim(size);
  const n = width * height;
  if (rimBuf.length < n) rimBuf = new Float32Array(Math.max(n, rimBuf.length * 2));
  const edge = new CoverageMask(mask, rimBuf);
  edge.data.fill(0);
  for (const sub of subpaths) {
    const p = sub.points;
    const count = p.length >> 1;
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      capsuleProximity(edge, p[i * 2] as number, p[i * 2 + 1] as number, p[j * 2] as number, p[j * 2 + 1] as number, rim - 0.5);
    }
  }
  const [blotch] = ensureRows(width);
  const blotchSeed = seed ^ 0x3c6ef372;
  const grain = tile('watercolor', seed, (x, y) => 0.85 + 0.15 * hashNoise(x >> 1, y >> 1, seed));
  const data = mask.data;
  for (let y = 0; y < height; y++) {
    const gy = mask.y + y;
    noiseRow(blotch, mask.x, width, gy, 24, blotchSeed);
    const row = y * width;
    const tileRow = (gy & 255) * TILE;
    for (let x = 0; x < width; x++) {
      const i = row + x;
      const v = data[i] as number;
      if (v === 0) continue;
      const e = edge.data[i] as number;
      const pooled = 0.28 + 0.4 * e * e;
      data[i] = v * pooled * (grain[tileRow + ((mask.x + x) & 255)] as number) * (0.85 + 0.15 * (blotch[x] as number));
    }
  }
}

const TEXTURES: Readonly<Record<TexturedStyle, (mask: CoverageMask, subpaths: readonly Subpath[], size: number, seed: number) => void>> = {
  crayon: crayonTexture,
  marker: markerTexture,
  oil: oilTexture,
  'natural-pencil': pencilTexture,
  watercolor: watercolorTexture,
};

/** Textured fill coverage: the shape's interior times the style's texture (never outside the interior). */
export function rasterizeTexturedFill(mask: CoverageMask, subpaths: readonly Subpath[], style: TexturedStyle, size: number, seed: number): void {
  const closed = subpaths.filter((s) => s.closed);
  rasterizeInterior(mask, closed);
  TEXTURES[style](mask, closed, size, seed);
}

/** Seed of the fill texture, decorrelated from the outline's. */
export function fillSeed(seed: number): number {
  return (seed ^ 0x85ebca6b) >>> 0;
}

/**
 * Composites a textured fill or outline in `color` onto ctx. `bounds` is the shape's paint rect and `clip` the
 * document canvas rect (ctx may be a translated scratch surface).
 */
export function renderTexturedPart(
  ctx: Context2D,
  env: RenderEnv,
  part: 'fill' | 'outline',
  subpaths: readonly Subpath[],
  style: TexturedStyle,
  size: number,
  seed: number,
  color: Color,
  bounds: Rect,
  clip: Rect,
): void {
  const region = intersectRect(bounds, clip);
  if (isEmptyRect(region)) return;
  const mask = CoverageMask.acquire(region);
  if (part === 'fill') rasterizeTexturedFill(mask, subpaths, style, size, fillSeed(seed));
  else rasterizeTexturedOutline(mask, subpaths, style, size, seed);
  compositeCoverage(ctx, mask, parseColor(color), env);
}

const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

/**
 * compositeMask at full opacity, writing whole pixels through a 32-bit view and skipping empty ones: the same
 * pixels several times faster, which matters for full-canvas fills.
 */
function compositeCoverage(ctx: Context2D, mask: CoverageMask, color: Rgb, env: RenderEnv): void {
  if (mask.width <= 0 || mask.height <= 0) return;
  const scratch = env.createSurface(mask.width, mask.height);
  const sctx = surfaceContext(scratch);
  const image = sctx.createImageData(mask.width, mask.height);
  const pixels = new Uint32Array(image.data.buffer, image.data.byteOffset, mask.width * mask.height);
  const [r, g, b] = color;
  const rgb = LITTLE_ENDIAN ? (b << 16) | (g << 8) | r : ((r << 24) | (g << 16) | (b << 8)) >>> 0;
  const data = mask.data;
  for (let i = 0; i < data.length; i++) {
    const v = data[i] as number;
    if (v === 0) continue;
    const a = (v * 255 + 0.5) | 0;
    pixels[i] = LITTLE_ENDIAN ? (rgb | (a << 24)) >>> 0 : rgb | a;
  }
  sctx.putImageData(image, 0, 0);
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(scratch, mask.x, mask.y);
  ctx.restore();
}
