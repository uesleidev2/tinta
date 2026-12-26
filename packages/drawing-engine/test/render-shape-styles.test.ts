import { describe, expect, it } from 'vitest';
import { SHAPE_KINDS, type ShapeKind, type ShapeOp } from '@tinta/shared';
import { CoverageMask, getShapeBounds, renderOp, shapeGeometry } from '../src/render/index.js';
import {
  flattenPath,
  isTexturedStyle,
  rasterizeInterior,
  rasterizeTexturedFill,
  rasterizeTexturedOutline,
  fillSeed,
  type TexturedStyle,
} from '../src/render/shape-styles.js';
import { writeMaskPixels } from '../src/render/composite.js';
import { fakeCanvas, fakeEnv, type FakeCanvas } from './render-fake-canvas.js';

const STYLES: readonly TexturedStyle[] = ['crayon', 'marker', 'oil', 'natural-pencil', 'watercolor'];

function shapeOp(shape: ShapeKind, overrides: Partial<ShapeOp> = {}): ShapeOp {
  const points =
    shape === 'curve' ? [10, 10, 40, -20, 80, 90, 120, 40] : shape === 'polygon' ? [10, 10, 100, 20, 60, 90, 5, 70] : [10, 20, 110, 80];
  return {
    kind: 'shape',
    shape,
    points,
    outline: 'none',
    fill: 'none',
    outlineColor: '#000000',
    fillColor: '#ff0000',
    size: 5,
    opacity: 1,
    seed: 1234,
    ...overrides,
  };
}

function subpathsOf(op: ShapeOp) {
  return flattenPath(shapeGeometry(op.shape, op.points).commands);
}

/** Mask over the op bounds plus a margin, so writes outside the bounds are detectable. */
function maskAround(op: ShapeOp, margin = 20): CoverageMask {
  const b = getShapeBounds(op);
  return new CoverageMask({ x: b.x - margin, y: b.y - margin, width: b.width + margin * 2, height: b.height + margin * 2 });
}

function fill(op: ShapeOp, style: TexturedStyle, seed = op.seed ?? 0, mask = maskAround(op)): CoverageMask {
  rasterizeTexturedFill(mask, subpathsOf(op), style, op.size, seed);
  return mask;
}

function outline(op: ShapeOp, style: TexturedStyle, seed = op.seed ?? 0, mask = maskAround(op)): CoverageMask {
  rasterizeTexturedOutline(mask, subpathsOf(op), style, op.size, seed);
  return mask;
}

function interior(op: ShapeOp, mask = maskAround(op)): CoverageMask {
  rasterizeInterior(mask, subpathsOf(op).filter((s) => s.closed));
  return mask;
}

function stats(mask: CoverageMask, inside?: CoverageMask) {
  let covered = 0;
  let total = 0;
  let pixels = 0;
  for (let i = 0; i < mask.data.length; i++) {
    if (inside && (inside.data[i] as number) < 1) continue;
    pixels++;
    const v = mask.data[i] as number;
    if (v > 0) covered++;
    total += v;
  }
  return { covered, pixels, mean: pixels > 0 ? total / pixels : 0 };
}

const CLOSED = SHAPE_KINDS.filter((s) => s !== 'line' && s !== 'curve');
const SQUARE = () => new CoverageMask({ x: 0, y: 0, width: 200, height: 200 });

describe('isTexturedStyle', () => {
  it('only the brush styles are textured', () => {
    expect(isTexturedStyle('none')).toBe(false);
    expect(isTexturedStyle('solid')).toBe(false);
    for (const style of STYLES) expect(isTexturedStyle(style)).toBe(true);
  });
});

describe('rasterizeInterior', () => {
  it('covers a pixel-aligned rectangle exactly', () => {
    const op = shapeOp('rectangle');
    const mask = interior(op);
    for (let y = mask.y; y < mask.y + mask.height; y++) {
      for (let x = mask.x; x < mask.x + mask.width; x++) {
        const inside = x >= 10 && x < 110 && y >= 20 && y < 80;
        expect(mask.get(x, y)).toBeCloseTo(inside ? 1 : 0, 5);
      }
    }
  });

  it('antialiases curved edges and matches the ellipse area', () => {
    const mask = interior(shapeOp('oval'));
    const { mean, pixels } = stats(mask);
    expect(mean * pixels).toBeCloseTo(Math.PI * 50 * 30, -1);
    expect(Array.from(mask.data).some((v) => v > 0.1 && v < 0.9)).toBe(true);
  });

  it('uses the nonzero rule like canvas fill (a self-overlapping polygon stays filled)', () => {
    const op = shapeOp('polygon', { points: [0, 0, 40, 0, 40, 40, 10, 40, 10, 10, 30, 10, 30, 30, 0, 30] });
    expect(interior(op).get(20, 20)).toBe(1);
  });
});

describe('textured fills', () => {
  for (const style of STYLES) {
    it(`${style}: deterministic for a seed, different for another seed`, () => {
      const op = shapeOp('oval');
      const a = fill(op, style);
      expect(Array.from(fill(op, style).data)).toEqual(Array.from(a.data));
      expect(Array.from(fill(op, style, 99).data)).not.toEqual(Array.from(a.data));
    });

    for (const shape of CLOSED) {
      it(`${style} ${shape}: paints only inside the shape, and most of the interior`, () => {
        const op = shapeOp(shape);
        const inside = interior(op);
        const mask = fill(op, style);
        let outside = 0;
        for (let i = 0; i < mask.data.length; i++) if ((mask.data[i] as number) > (inside.data[i] as number) + 1e-6) outside++;
        expect(outside).toBe(0);
        const covered = stats(mask, inside);
        expect(covered.pixels).toBeGreaterThan(0);
        expect(covered.covered / covered.pixels).toBeGreaterThan(style === 'natural-pencil' ? 0.2 : 0.6);
      });
    }

    it(`${style}: texture depends on document position only, not on the rendered window`, () => {
      const op = shapeOp('rectangle', { points: [0, 0, 200, 160] });
      const full = fill(op, style, 7, new CoverageMask({ x: -10, y: -10, width: 220, height: 180 }));
      const part = fill(op, style, 7, new CoverageMask({ x: 60, y: 50, width: 40, height: 30 }));
      for (let y = part.y; y < part.y + part.height; y++) {
        for (let x = part.x; x < part.x + part.width; x++) expect(part.get(x, y)).toBe(full.get(x, y));
      }
    });
  }

  it('crayon is grainy: opaque wax with paper showing through', () => {
    const op = shapeOp('rectangle', { points: [0, 0, 200, 200] });
    const values = Array.from(fill(op, 'crayon', 1234, SQUARE()).data);
    const high = values.filter((v) => v > 0.7).length;
    const low = values.filter((v) => v > 0 && v < 0.3).length;
    expect(high).toBeGreaterThan(values.length * 0.4);
    expect(low).toBeGreaterThan(values.length * 0.05);
  });

  it('marker is flat and translucent, darker only where strokes overlap', () => {
    const op = shapeOp('rectangle', { points: [0, 0, 200, 200] });
    const mask = fill(op, 'marker');
    const values = new Set<number>();
    for (let y = 0; y < 200; y++) {
      const row = new Set<number>();
      for (let x = 0; x < 200; x++) row.add(Math.round(mask.get(x, y) * 1000));
      expect(row.size).toBe(1);
      for (const v of row) values.add(v);
    }
    expect(values.has(500)).toBe(true);
    expect(values.has(750)).toBe(true);
    expect(Math.max(...values)).toBeLessThanOrEqual(750);
  });

  it('oil has horizontal streaks: rows differ much more than columns within a row', () => {
    const op = shapeOp('rectangle', { points: [0, 0, 200, 200] });
    const mask = fill(op, 'oil');
    const rowMeans: number[] = [];
    let alongRow = 0;
    for (let y = 0; y < 200; y++) {
      let sum = 0;
      for (let x = 0; x < 200; x++) {
        sum += mask.get(x, y);
        if (x > 0) alongRow += Math.abs(mask.get(x, y) - mask.get(x - 1, y));
      }
      rowMeans.push(sum / 200);
    }
    let acrossRows = 0;
    for (let y = 1; y < 200; y++) acrossRows += Math.abs((rowMeans[y] as number) - (rowMeans[y - 1] as number));
    expect(acrossRows / 199).toBeGreaterThan((alongRow / (199 * 200)) * 3);
    expect(Math.min(...rowMeans)).toBeGreaterThan(0.3);
  });

  it('natural pencil is hatched: diagonal lines with bare paper between them', () => {
    const op = shapeOp('rectangle', { points: [0, 0, 200, 200] });
    const mask = fill(op, 'natural-pencil', 1234, SQUARE());
    const { covered, pixels } = stats(mask);
    expect(covered / pixels).toBeLessThan(0.75);
    let diagonal = 0;
    let horizontal = 0;
    for (let y = 1; y < 199; y++) {
      for (let x = 1; x < 199; x++) {
        const on = mask.get(x, y) > 0;
        if (on === mask.get(x + 1, y - 1) > 0) diagonal++;
        if (on === mask.get(x + 1, y) > 0) horizontal++;
      }
    }
    expect(diagonal).toBeGreaterThan(horizontal);
  });

  it('watercolor is a soft wash with a darker rim along the edge', () => {
    const op = shapeOp('oval', { points: [0, 0, 200, 160], size: 3 });
    const mask = fill(op, 'watercolor');
    const inside = interior(op);
    const mean = (x0: number, x1: number) => {
      let sum = 0;
      let n = 0;
      for (let y = 70; y < 90; y++) {
        for (let x = x0; x < x1; x++) {
          if (inside.get(x, y) < 1) continue;
          sum += mask.get(x, y);
          n++;
        }
      }
      return sum / n;
    };
    const center = mean(80, 120);
    const rim = mean(0, 4);
    expect(center).toBeGreaterThan(0.15);
    expect(center).toBeLessThan(0.45);
    expect(rim).toBeGreaterThan(center * 1.4);
  });

  it('open shapes are never filled', () => {
    for (const shape of ['line', 'curve'] as const) {
      const op = shapeOp(shape);
      expect(stats(fill(op, 'crayon')).covered).toBe(0);
    }
  });
});

describe('textured outlines', () => {
  for (const style of STYLES) {
    it(`${style}: deterministic for a seed`, () => {
      const op = shapeOp('star-5', { outline: style });
      expect(Array.from(outline(op, style).data)).toEqual(Array.from(outline(op, style).data));
    });

    for (const shape of SHAPE_KINDS) {
      for (const size of [1, 5, 24]) {
        it(`${style} ${shape} size ${size}: stays inside getShapeBounds`, () => {
          const op = shapeOp(shape, { outline: style, size });
          const mask = outline(op, style);
          const b = getShapeBounds(op);
          let covered = 0;
          let outside = 0;
          for (let y = mask.y; y < mask.y + mask.height; y++) {
            for (let x = mask.x; x < mask.x + mask.width; x++) {
              if (mask.get(x, y) === 0) continue;
              covered++;
              if (x < b.x || y < b.y || x >= b.x + b.width || y >= b.y + b.height) outside++;
            }
          }
          expect(covered).toBeGreaterThan(0);
          expect(outside).toBe(0);
        });
      }
    }
  }

  it('traces the whole closed outline, leaving the interior empty', () => {
    const op = shapeOp('rectangle', { points: [0, 0, 100, 80], size: 6, outline: 'marker' });
    const mask = outline(op, 'marker');
    for (const [x, y] of [[50, 0], [100, 40], [50, 80], [0, 40], [0, 0], [100, 80]] as const) expect(mask.get(x, y)).toBeGreaterThan(0);
    expect(mask.get(50, 40)).toBe(0);
  });

  it('strokes every subpath of the cloud callout', () => {
    const op = shapeOp('callout-cloud', { points: [0, 0, 200, 160], outline: 'crayon' });
    const subpaths = subpathsOf(op);
    expect(subpaths.length).toBe(3);
    const mask = outline(op, 'crayon');
    for (const sub of subpaths) {
      let hits = 0;
      for (let i = 0; i < sub.points.length; i += 2) {
        if (mask.get(Math.floor(sub.points[i] as number), Math.floor(sub.points[i + 1] as number)) > 0) hits++;
      }
      expect(hits).toBeGreaterThan(0);
    }
  });

  it('textured outline bounds grow with the brush reach', () => {
    const solid = getShapeBounds(shapeOp('oval', { outline: 'solid', size: 20 }));
    const oil = getShapeBounds(shapeOp('oval', { outline: 'oil', size: 20 }));
    expect(oil.width).toBeGreaterThan(solid.width);
  });
});

describe('renderOp with textured styles', () => {
  it('composites fill then outline in their colors, deterministically', () => {
    const render = () => {
      const canvas = fakeCanvas(140, 110);
      const { env, surfaces } = fakeEnv();
      renderOp(canvas.ctx, shapeOp('oval', { fill: 'crayon', outline: 'watercolor' }), env);
      return { canvas, surfaces };
    };
    const a = render();
    const b = render();
    expect(a.surfaces.length).toBe(2);
    expect(a.surfaces.map((s) => Array.from(s.pixels))).toEqual(b.surfaces.map((s) => Array.from(s.pixels)));
    expect(a.canvas.named('drawImage').length).toBe(2);
    const [fillLayer, outlineLayer] = a.surfaces as [FakeCanvas, FakeCanvas];
    const firstInk = (layer: FakeCanvas) => {
      const i = layer.pixels.findIndex((v, k) => k % 4 === 3 && v > 0);
      return Array.from(layer.pixels.subarray(i - 3, i));
    };
    expect(firstInk(fillLayer)).toEqual([255, 0, 0]);
    expect(firstInk(outlineLayer)).toEqual([0, 0, 0]);
  });

  it('writes exactly the pixels compositeMask would (coverage to alpha, Math.round)', () => {
    const op = shapeOp('oval', { fill: 'watercolor' });
    const canvas = fakeCanvas(140, 110);
    const { env, surfaces } = fakeEnv();
    renderOp(canvas.ctx, op, env);
    const [layer] = surfaces as [FakeCanvas];
    const draw = canvas.named('drawImage')[0]!;
    const [, x, y] = draw.args as [unknown, number, number];
    const mask = new CoverageMask({ x, y, width: layer.surface.width, height: layer.surface.height });
    rasterizeTexturedFill(mask, subpathsOf(op), 'watercolor', op.size, fillSeed(1234));
    const expected = new Uint8ClampedArray(mask.width * mask.height * 4);
    writeMaskPixels(expected, mask, [255, 0, 0], 1);
    for (let i = 0; i < expected.length; i += 4) {
      if (expected[i + 3] === 0) expect(layer.pixels[i + 3]).toBe(0);
      else expect(Array.from(layer.pixels.subarray(i, i + 4))).toEqual(Array.from(expected.subarray(i, i + 4)));
    }
  });

  it('a shape without a seed renders like seed 0 (older ops)', () => {
    const run = (op: ShapeOp) => {
      const canvas = fakeCanvas(140, 110);
      const { env, surfaces } = fakeEnv();
      renderOp(canvas.ctx, op, env);
      return surfaces.map((s) => Array.from(s.pixels));
    };
    const { seed: _seed, ...legacy } = shapeOp('rectangle', { fill: 'oil' });
    expect(run(legacy as ShapeOp)).toEqual(run(shapeOp('rectangle', { fill: 'oil', seed: 0 })));
  });
});
