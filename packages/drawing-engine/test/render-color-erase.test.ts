import { describe, expect, it } from 'vitest';
import { CoverageMask } from '../src/render/index.js';
import { recolorMasked } from '../src/render/composite.js';

const RED: [number, number, number] = [237, 28, 36];
const WHITE: [number, number, number] = [255, 255, 255];

function pixels(...rgba: number[][]): Uint8ClampedArray {
  return new Uint8ClampedArray(rgba.flat());
}

describe('color eraser (recolorMasked)', () => {
  it('replaces only opaque pixels that exactly match, inside the mask', () => {
    const mask = new CoverageMask({ x: 0, y: 0, width: 4, height: 1 });
    mask.data.set([1, 1, 1, 0]);
    const data = pixels([237, 28, 36, 255], [10, 20, 30, 255], [237, 28, 36, 128], [237, 28, 36, 255]);
    expect(recolorMasked(data, mask, RED, WHITE, false)).toBe(true);
    expect(Array.from(data)).toEqual([255, 255, 255, 255, 10, 20, 30, 255, 237, 28, 36, 128, 237, 28, 36, 255]);
  });

  it('preview mode keeps only the recolored pixels', () => {
    const mask = new CoverageMask({ x: 0, y: 0, width: 2, height: 1 });
    mask.data.set([1, 1]);
    const data = pixels([237, 28, 36, 255], [0, 0, 0, 255]);
    expect(recolorMasked(data, mask, RED, WHITE, true)).toBe(true);
    expect(data[3]).toBe(255);
    expect(data[7]).toBe(0);
  });

  it('reports no change when nothing matches', () => {
    const mask = new CoverageMask({ x: 0, y: 0, width: 1, height: 1 });
    mask.data.set([1]);
    expect(recolorMasked(pixels([1, 2, 3, 255]), mask, RED, WHITE, false)).toBe(false);
  });
});
