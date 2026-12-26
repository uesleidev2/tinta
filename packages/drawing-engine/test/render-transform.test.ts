import { describe, expect, it } from 'vitest';
import { canvasTransformLayout, orientedSize, placementMatrix, scaleSkewLayout } from '../src/render/index.js';
import { applyMatrix } from '../src/render/transform.js';

function corners(w: number, h: number): Array<[number, number]> {
  return [[0, 0], [w, 0], [w, h], [0, h]];
}

function mapped(m: Parameters<typeof applyMatrix>[0], pts: Array<[number, number]>): number[][] {
  return pts.map(([x, y]) => applyMatrix(m, x, y).map((v) => Math.round(v * 1e9) / 1e9 + 0));
}

describe('orientedSize', () => {
  it('swaps dimensions for 90 and 270', () => {
    expect(orientedSize(4, 2, 0)).toEqual({ width: 4, height: 2 });
    expect(orientedSize(4, 2, 90)).toEqual({ width: 2, height: 4 });
    expect(orientedSize(4, 2, 180)).toEqual({ width: 4, height: 2 });
    expect(orientedSize(4, 2, 270)).toEqual({ width: 2, height: 4 });
  });
});

describe('placementMatrix', () => {
  const rect = { x: 10, y: 20, width: 40, height: 80 };

  it('maps the source onto the rect without rotation', () => {
    const m = placementMatrix(20, 40, rect, 0, false, false);
    expect(mapped(m, corners(20, 40))).toEqual([[10, 20], [50, 20], [50, 100], [10, 100]]);
  });

  it('rotates clockwise: source top-left lands at the target top-right', () => {
    const m = placementMatrix(80, 40, rect, 90, false, false);
    expect(mapped(m, [[0, 0], [80, 0], [80, 40], [0, 40]])).toEqual([[50, 20], [50, 100], [10, 100], [10, 20]]);
  });

  it('rotates 270 (counter-clockwise quarter)', () => {
    const m = placementMatrix(80, 40, rect, 270, false, false);
    expect(mapped(m, [[0, 0]])).toEqual([[10, 100]]);
  });

  it('flips after rotating', () => {
    const flipX = placementMatrix(20, 40, rect, 0, true, false);
    expect(mapped(flipX, [[0, 0]])).toEqual([[50, 20]]);
    const flipY = placementMatrix(20, 40, rect, 0, false, true);
    expect(mapped(flipY, [[0, 0]])).toEqual([[10, 100]]);
    // Rotate 90 then flip horizontally: source top-left goes to the target top-left.
    const both = placementMatrix(80, 40, rect, 90, true, false);
    expect(mapped(both, [[0, 0]])).toEqual([[10, 20]]);
  });

  it('rotate 180 equals flipping both axes', () => {
    expect(mapped(placementMatrix(20, 40, rect, 180, false, false), corners(20, 40))).toEqual(
      mapped(placementMatrix(20, 40, rect, 0, true, true), corners(20, 40)),
    );
  });
});

describe('canvasTransformLayout', () => {
  const W = 4;
  const H = 2;

  it('rotate-cw swaps size and moves the top-left pixel to the top-right', () => {
    const { width, height, matrix } = canvasTransformLayout(W, H, 'rotate-cw');
    expect([width, height]).toEqual([2, 4]);
    // Pixel (0,0) occupies [0,1]x[0,1] -> its center maps to the center of pixel (1,0).
    expect(mapped(matrix, [[0.5, 0.5]])).toEqual([[1.5, 0.5]]);
    expect(mapped(matrix, corners(W, H)).map((p) => p.join(',')).sort()).toEqual(['0,0', '0,4', '2,0', '2,4']);
  });

  it('rotate-ccw moves the top-left pixel to the bottom-left', () => {
    const { width, height, matrix } = canvasTransformLayout(W, H, 'rotate-ccw');
    expect([width, height]).toEqual([2, 4]);
    expect(mapped(matrix, [[0.5, 0.5]])).toEqual([[0.5, 3.5]]);
  });

  it('rotate-180 and flips keep the size', () => {
    expect(mapped(canvasTransformLayout(W, H, 'rotate-180').matrix, [[0.5, 0.5]])).toEqual([[3.5, 1.5]]);
    expect(mapped(canvasTransformLayout(W, H, 'flip-horizontal').matrix, [[0.5, 0.5]])).toEqual([[3.5, 0.5]]);
    expect(mapped(canvasTransformLayout(W, H, 'flip-vertical').matrix, [[0.5, 0.5]])).toEqual([[0.5, 1.5]]);
    expect(canvasTransformLayout(W, H, 'flip-vertical').width).toBe(W);
  });

  it('cw then ccw is the identity', () => {
    const cw = canvasTransformLayout(W, H, 'rotate-cw');
    const ccw = canvasTransformLayout(cw.width, cw.height, 'rotate-ccw');
    const [x, y] = applyMatrix(cw.matrix, 1.5, 0.5);
    expect(applyMatrix(ccw.matrix, x, y)).toEqual([1.5, 0.5]);
  });
});

describe('scaleSkewLayout', () => {
  it('scales without skew', () => {
    const l = scaleSkewLayout(100, 50, 200, 25, 0, 0);
    expect([l.width, l.height]).toEqual([200, 25]);
    expect(mapped(l.matrix, [[100, 50]])).toEqual([[200, 25]]);
  });

  it('grows the canvas to contain a horizontal skew', () => {
    const l = scaleSkewLayout(100, 100, 100, 100, 45, 0);
    expect([l.width, l.height]).toEqual([200, 100]);
    expect(mapped(l.matrix, [[0, 0], [0, 100]])).toEqual([[0, 0], [100, 100]]);
  });

  it('offsets negative skews so the image stays inside', () => {
    const l = scaleSkewLayout(100, 100, 100, 100, -45, 0);
    expect([l.width, l.height]).toEqual([200, 100]);
    expect(mapped(l.matrix, [[0, 0], [0, 100]])).toEqual([[100, 0], [0, 100]]);
    const v = scaleSkewLayout(100, 100, 100, 100, 0, -45);
    expect(mapped(v.matrix, [[0, 0], [100, 0]])).toEqual([[0, 100], [100, 0]]);
  });

  it('caps the output at the canvas limits', () => {
    const l = scaleSkewLayout(1000, 1000, 7000, 7000, 80, 80);
    expect(l.width).toBeLessThanOrEqual(8000);
    expect(l.width * l.height).toBeLessThanOrEqual(16_000_000);
  });
});
