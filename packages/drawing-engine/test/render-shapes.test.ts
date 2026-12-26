import { describe, expect, it } from 'vitest';
import { SHAPE_KINDS, type ShapeKind, type ShapeOp } from '@tinta/shared';
import { buildShapePath, getShapeBounds, shapeGeometry, shapeVertices, type PathCommand } from '../src/render/index.js';

function shapeOp(shape: ShapeKind, overrides: Partial<ShapeOp> = {}): ShapeOp {
  const points =
    shape === 'curve' ? [10, 10, 40, -20, 80, 90, 120, 40] : shape === 'polygon' ? [10, 10, 100, 20, 60, 90, 5, 70] : [10, 20, 110, 80];
  return {
    kind: 'shape',
    shape,
    points,
    outline: 'solid',
    fill: 'solid',
    outlineColor: '#000000',
    fillColor: '#ff0000',
    size: 5,
    opacity: 1,
    ...overrides,
  };
}

function coords(commands: readonly PathCommand[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const c of commands) {
    if (c.type === 'move' || c.type === 'line') out.push([c.x, c.y]);
    if (c.type === 'cubic') out.push([c.c1x, c.c1y], [c.c2x, c.c2y], [c.x, c.y]);
  }
  return out;
}

const RECT = { x: 0, y: 0, width: 100, height: 60 };

describe('shapeGeometry', () => {
  for (const shape of SHAPE_KINDS) {
    it(`${shape}: geometry lies inside its bounds`, () => {
      const op = shapeOp(shape);
      const geometry = shapeGeometry(shape, op.points);
      expect(geometry.commands.length).toBeGreaterThan(0);
      const b = getShapeBounds(op);
      for (const [x, y] of coords(geometry.commands)) {
        expect(x).toBeGreaterThanOrEqual(b.x);
        expect(y).toBeGreaterThanOrEqual(b.y);
        expect(x).toBeLessThanOrEqual(b.x + b.width);
        expect(y).toBeLessThanOrEqual(b.y + b.height);
      }
    });
  }

  for (const shape of SHAPE_KINDS.filter((s) => s !== 'line' && s !== 'curve' && s !== 'polygon')) {
    it(`${shape}: inverted corners give the same geometry, filling the bbox exactly`, () => {
      const a = shapeGeometry(shape, [10, 20, 110, 80]);
      expect(shapeGeometry(shape, [110, 80, 10, 20])).toEqual(a);
      expect(shapeGeometry(shape, [110, 20, 10, 80])).toEqual(a);
      const pts = coords(a.commands);
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      expect(Math.min(...xs)).toBeCloseTo(10, 6);
      expect(Math.max(...xs)).toBeCloseTo(110, 6);
      expect(Math.min(...ys)).toBeCloseTo(20, 6);
      expect(Math.max(...ys)).toBeCloseTo(80, 6);
      expect(a.closed).toBe(true);
    });

    it(`${shape}: a zero-size box draws nothing`, () => {
      expect(shapeGeometry(shape, [30, 30, 30, 30]).commands).toEqual([]);
      expect(shapeGeometry(shape, [30.2, 30.4, 29.8, 29.6]).commands).toEqual([]);
    });
  }

  it('rounds coordinates to whole pixels', () => {
    const g = shapeGeometry('rectangle', [10.4, 20.6, 50.5, 60.2]);
    expect(coords(g.commands)).toEqual([[10, 21], [51, 21], [51, 60], [10, 60]]);
  });

  it('line and curve are open with round joins; identical endpoints draw nothing', () => {
    const line = shapeGeometry('line', [0, 0, 10, 5]);
    expect(line).toMatchObject({ closed: false, join: 'round' });
    expect(line.commands).toEqual([{ type: 'move', x: 0, y: 0 }, { type: 'line', x: 10, y: 5 }]);
    expect(shapeGeometry('line', [4, 4, 4, 4]).commands).toEqual([]);
    const curve = shapeGeometry('curve', [0, 0, 5, 10, 15, 10, 20, 0]);
    expect(curve.closed).toBe(false);
    expect(curve.commands[1]).toEqual({ type: 'cubic', c1x: 5, c1y: 10, c2x: 15, c2y: 10, x: 20, y: 0 });
  });

  it('polygon closes implicitly and ignores a dangling coordinate', () => {
    const g = shapeGeometry('polygon', [0, 0, 10, 0, 10, 10, 7]);
    expect(g.commands.at(-1)).toEqual({ type: 'close' });
    expect(coords(g.commands)).toEqual([[0, 0], [10, 0], [10, 10]]);
    expect(shapeGeometry('polygon', [1, 2]).commands).toEqual([]);
  });

  it('oval is four cubic quarter arcs touching the bbox midpoints', () => {
    const g = shapeGeometry('oval', [0, 0, 100, 60]);
    expect(g.commands.filter((c) => c.type === 'cubic')).toHaveLength(4);
    const ends = g.commands.flatMap((c) => (c.type === 'cubic' || c.type === 'move' ? [[c.x, c.y]] : []));
    expect(ends).toEqual([[100, 30], [50, 60], [0, 30], [50, 0], [100, 30]]);
  });

  it('rounded rectangle uses a modest corner radius', () => {
    const g = shapeGeometry('rounded-rectangle', [0, 0, 100, 60]);
    expect(g.commands[0]).toEqual({ type: 'move', x: 9, y: 0 });
  });

  it('callouts have a tail reaching the bottom-left of the box', () => {
    for (const shape of ['callout-rounded', 'callout-oval', 'callout-cloud'] as const) {
      const pts = coords(shapeGeometry(shape, [0, 0, 100, 100]).commands);
      const bottom = pts.filter(([, y]) => y > 95);
      expect(bottom.length).toBeGreaterThan(0);
      for (const [x] of bottom) expect(x).toBeLessThan(30);
    }
  });

  it('heart is left-right symmetric', () => {
    const pts = coords(shapeGeometry('heart', [0, 0, 100, 90]).commands);
    for (const [x, y] of pts) {
      const mirrored = pts.some(([mx, my]) => Math.abs(mx - (100 - x)) < 1e-6 && Math.abs(my - y) < 1e-6);
      expect(mirrored).toBe(true);
    }
  });
});

describe('shapeVertices', () => {
  it('triangle is isosceles with the apex at top center', () => {
    expect(shapeVertices('triangle', RECT)).toEqual([50, 0, 100, 60, 0, 60]);
  });

  it('right triangle has its right angle at the bottom-left', () => {
    expect(shapeVertices('right-triangle', RECT)).toEqual([0, 0, 100, 60, 0, 60]);
  });

  it('diamond touches the edge midpoints', () => {
    expect(shapeVertices('diamond', RECT)).toEqual([50, 0, 100, 30, 50, 60, 0, 30]);
  });

  it('pentagon is a regular pentagon stretched to the box, apex up', () => {
    const v = shapeVertices('pentagon', { x: 0, y: 0, width: 100, height: 100 }) ?? [];
    expect(v).toHaveLength(10);
    expect(v[0]).toBeCloseTo(50, 6);
    expect(v[1]).toBeCloseTo(0, 6);
    expect(Math.max(...v.filter((_, i) => i % 2 === 1))).toBeCloseTo(100, 6);
    // Bottom edge is horizontal.
    expect(v[5]).toBeCloseTo(v[7] as number, 6);
  });

  it('hexagon has flat top and bottom edges', () => {
    expect(shapeVertices('hexagon', RECT)).toEqual([25, 0, 75, 0, 100, 30, 75, 60, 25, 60, 0, 30]);
  });

  it('arrows have a 50% thick shaft and a 50% long head', () => {
    expect(shapeVertices('arrow-right', RECT)).toEqual([0, 15, 50, 15, 50, 0, 100, 30, 50, 60, 50, 45, 0, 45]);
    const up = shapeVertices('arrow-up', { x: 0, y: 0, width: 60, height: 100 }) ?? [];
    expect(up.slice(6, 8)).toEqual([30, 0]);
    const left = shapeVertices('arrow-left', RECT) ?? [];
    expect(left.slice(6, 8)).toEqual([0, 30]);
    const down = shapeVertices('arrow-down', { x: 0, y: 0, width: 60, height: 100 }) ?? [];
    expect(down.slice(6, 8)).toEqual([30, 100]);
  });

  it('stars alternate outer and inner points', () => {
    for (const [shape, points] of [['star-4', 4], ['star-5', 5], ['star-6', 6]] as const) {
      const v = shapeVertices(shape, { x: -50, y: -50, width: 100, height: 100 }) ?? [];
      expect(v).toHaveLength(points * 4);
      expect(Math.min(...v.filter((_, i) => i % 2 === 1))).toBeCloseTo(-50, 6);
    }
  });

  it('returns null for curved and point-list shapes', () => {
    for (const shape of ['oval', 'heart', 'line', 'curve', 'polygon', 'callout-cloud'] as const) {
      expect(shapeVertices(shape, RECT)).toBeNull();
    }
  });
});

describe('getShapeBounds', () => {
  it('includes the outline width with miter allowance for polygons', () => {
    expect(getShapeBounds(shapeOp('rectangle', { points: [10, 10, 50, 50], size: 4 }))).toEqual({ x: 0, y: 0, width: 60, height: 60 });
  });

  it('uses half the width for round-joined shapes', () => {
    expect(getShapeBounds(shapeOp('oval', { points: [10, 10, 50, 50], size: 4 }))).toEqual({ x: 6, y: 6, width: 48, height: 48 });
  });

  it('only pads for antialiasing without an outline', () => {
    expect(getShapeBounds(shapeOp('rectangle', { points: [10, 10, 50, 50], outline: 'none', size: 30 }))).toEqual({
      x: 8,
      y: 8,
      width: 44,
      height: 44,
    });
  });

  it('includes curve control points', () => {
    const b = getShapeBounds(shapeOp('curve', { points: [0, 0, 50, -40, 60, 90, 100, 0], size: 2 }));
    expect(b.y).toBeLessThanOrEqual(-40);
    expect(b.y + b.height).toBeGreaterThanOrEqual(90);
  });

  it('returns an empty rect for missing points', () => {
    expect(getShapeBounds(shapeOp('rectangle', { points: [] }))).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });
});

describe('buildShapePath', () => {
  it('issues canvas path commands', () => {
    const calls: string[] = [];
    buildShapePath(
      {
        moveTo: (x, y) => calls.push(`M${x},${y}`),
        lineTo: (x, y) => calls.push(`L${x},${y}`),
        bezierCurveTo: () => calls.push('C'),
        closePath: () => calls.push('Z'),
      },
      'triangle',
      [0, 0, 10, 10],
    );
    expect(calls).toEqual(['M5,0', 'L10,10', 'L0,10', 'Z']);
  });
});
