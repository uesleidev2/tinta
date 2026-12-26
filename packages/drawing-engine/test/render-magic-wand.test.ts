import { describe, expect, it } from 'vitest';
import { contoursToPolygon, createPrng, magicWandMask, maskBounds, polygonMask, traceMaskContours, type PixelBuffer } from '../src/render/index.js';

function buffer(width: number, height: number, color: (x: number, y: number) => [number, number, number, number]): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(color(x, y), (y * width + x) * 4);
  return { data, width, height };
}

const count = (mask: Uint8Array) => mask.reduce((sum, v) => sum + v, 0);

/** The mask rebuilt from its traced polygon with the scanline filler every op uses. */
function roundTrip(mask: Uint8Array, width: number, height: number): Uint8Array {
  return polygonMask(contoursToPolygon(traceMaskContours(mask, width, height)), { x: 0, y: 0, width, height });
}

describe('magicWandMask', () => {
  // Two red squares separated by a white column, plus a slightly different red pixel.
  const img = buffer(9, 4, (x, y) => (x === 4 ? [255, 255, 255, 255] : x === 8 && y === 3 ? [235, 10, 10, 255] : [255, 0, 0, 255]));

  it('selects the contiguous region only', () => {
    const mask = magicWandMask(img, 1, 1, { tolerance: 0, global: false })!;
    expect(count(mask)).toBe(16);
    expect(maskBounds(mask, 9, 4)).toEqual({ x: 0, y: 0, width: 4, height: 4 });
  });

  it('selects every similar pixel in global mode, and tolerance admits near colors', () => {
    expect(count(magicWandMask(img, 1, 1, { tolerance: 0, global: true })!)).toBe(31);
    expect(count(magicWandMask(img, 1, 1, { tolerance: 50, global: true })!)).toBe(32);
    expect(count(magicWandMask(img, 1, 1, { tolerance: 100, global: false })!)).toBe(36);
    expect(magicWandMask(img, 20, 1, { tolerance: 50, global: false })).toBeNull();
  });
});

describe('traceMaskContours + contoursToPolygon', () => {
  it('outlines a square with its four corners', () => {
    const mask = new Uint8Array(16);
    for (const p of [5, 6, 9, 10]) mask[p] = 1;
    expect(traceMaskContours(mask, 4, 4)).toEqual([[1, 1, 3, 1, 3, 3, 1, 3]]);
  });

  it('reproduces holes, islands and diagonal contacts exactly', () => {
    const w = 12;
    const h = 10;
    const mask = new Uint8Array(w * h);
    for (let y = 1; y < 8; y++) for (let x = 1; x < 8; x++) mask[y * w + x] = 1;
    for (let y = 3; y < 5; y++) for (let x = 3; x < 6; x++) mask[y * w + x] = 0;
    mask[4 * w + 4] = 1;
    mask[8 * w + 8] = 1;
    mask[9 * w + 9] = 1;
    mask[0] = 1;
    expect(Array.from(roundTrip(mask, w, h))).toEqual(Array.from(mask));
  });

  it('round-trips random masks pixel for pixel', () => {
    const next = createPrng(77);
    for (let trial = 0; trial < 20; trial++) {
      const w = 5 + Math.floor(next() * 30);
      const h = 5 + Math.floor(next() * 30);
      const density = next();
      const mask = new Uint8Array(w * h).map(() => (next() < density ? 1 : 0));
      expect(Array.from(roundTrip(mask, w, h)), `trial ${trial}`).toEqual(Array.from(mask));
    }
  });

  it('uses only axis-aligned edges and drops the smallest contours past the point budget', () => {
    const w = 20;
    const mask = new Uint8Array(w * w);
    for (let y = 2; y < 12; y++) for (let x = 2; x < 12; x++) mask[y * w + x] = 1;
    for (let k = 0; k < 4; k++) mask[15 * w + 2 + k * 3] = 1;
    const contours = traceMaskContours(mask, w, w);
    expect(contours).toHaveLength(5);
    const polygon = contoursToPolygon(contours);
    for (let i = 0; i < polygon.length; i += 2) {
      const j = (i + 2) % polygon.length;
      expect(polygon[i] === polygon[j] || polygon[i + 1] === polygon[j + 1]).toBe(true);
    }
    const limited = contoursToPolygon(contours, 4 + 3 + (4 + 3) * 2);
    const rebuilt = polygonMask(limited, { x: 0, y: 0, width: w, height: w });
    expect(count(rebuilt)).toBe(100 + 2);
  });
});
