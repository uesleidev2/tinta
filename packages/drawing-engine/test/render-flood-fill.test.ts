import { describe, expect, it } from 'vitest';
import { floodFill, type PixelBuffer } from '../src/render/index.js';

function image(width: number, height: number, rgba: [number, number, number, number] = [255, 255, 255, 255]): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set(rgba, i * 4);
  return { data, width, height };
}

function set(img: PixelBuffer, x: number, y: number, rgba: [number, number, number, number]): void {
  img.data.set(rgba, (y * img.width + x) * 4);
}

function get(img: PixelBuffer, x: number, y: number): number[] {
  const i = (y * img.width + x) * 4;
  return Array.from(img.data.subarray(i, i + 4));
}

const BLACK: [number, number, number, number] = [0, 0, 0, 255];
const RED: [number, number, number, number] = [255, 0, 0, 255];

describe('floodFill', () => {
  it('fills a whole uniform canvas and reports its bounds', () => {
    const img = image(5, 4);
    expect(floodFill(img, 2, 2, RED, 0)).toEqual({ x: 0, y: 0, width: 5, height: 4 });
    for (let y = 0; y < 4; y++) for (let x = 0; x < 5; x++) expect(get(img, x, y)).toEqual(RED);
  });

  it('stops at a closed boundary and is 4-connected (diagonal gaps do not leak)', () => {
    const img = image(7, 7);
    // Diamond outline with only diagonal connections.
    for (const [x, y] of [[3, 1], [4, 2], [5, 3], [4, 4], [3, 5], [2, 4], [1, 3], [2, 2]] as const) set(img, x, y, BLACK);
    const box = floodFill(img, 3, 3, RED, 0);
    expect(box).toEqual({ x: 2, y: 2, width: 3, height: 3 });
    expect(get(img, 3, 3)).toEqual(RED);
    expect(get(img, 0, 0)).toEqual([255, 255, 255, 255]);
  });

  it('fills concave regions that need revisiting rows (U shape)', () => {
    const img = image(5, 5);
    for (let y = 0; y < 4; y++) set(img, 2, y, BLACK);
    floodFill(img, 0, 0, RED, 0);
    expect(get(img, 4, 0)).toEqual(RED);
    expect(get(img, 4, 4)).toEqual(RED);
    expect(get(img, 2, 0)).toEqual(BLACK);
  });

  it('applies tolerance as the max per-channel delta, inclusive', () => {
    const img = image(3, 1, [100, 100, 100, 255]);
    set(img, 1, 0, [110, 100, 100, 255]);
    set(img, 2, 0, [111, 100, 100, 255]);
    floodFill(img, 0, 0, RED, 10);
    expect(get(img, 1, 0)).toEqual(RED);
    expect(get(img, 2, 0)).toEqual([111, 100, 100, 255]);
  });

  it('measures tolerance against the seed color, not neighbours (no gradient creep)', () => {
    const img = image(6, 1);
    for (let x = 0; x < 6; x++) set(img, x, 0, [x * 5, 0, 0, 255]);
    floodFill(img, 0, 0, [0, 0, 255, 255], 5);
    expect(get(img, 1, 0)).toEqual([0, 0, 255, 255]);
    expect(get(img, 2, 0)).toEqual([10, 0, 0, 255]);
  });

  it('returns null outside the canvas and when filling with the same color', () => {
    const img = image(3, 3);
    expect(floodFill(img, -1, 0, RED, 0)).toBeNull();
    expect(floodFill(img, 3, 0, RED, 0)).toBeNull();
    expect(floodFill(img, 0, 3, RED, 0)).toBeNull();
    expect(floodFill(img, 1, 1, [255, 255, 255, 255], 0)).toBeNull();
  });

  it('handles seeds on canvas edges and corners', () => {
    for (const [x, y] of [[0, 0], [9, 0], [0, 9], [9, 9], [5, 0], [0, 5]] as const) {
      const img = image(10, 10);
      expect(floodFill(img, x, y, RED, 0)).toEqual({ x: 0, y: 0, width: 10, height: 10 });
    }
  });

  it('floors fractional seed coordinates', () => {
    const img = image(4, 1);
    set(img, 2, 0, BLACK);
    expect(floodFill(img, 3.9, 0.5, RED, 0)).toEqual({ x: 3, y: 0, width: 1, height: 1 });
  });

  it('blends translucent fills over existing pixels exactly once', () => {
    const img = image(4, 4, [0, 0, 255, 255]);
    floodFill(img, 0, 0, [255, 0, 0, 128], 0);
    const px = get(img, 3, 3);
    expect(px[3]).toBe(255);
    expect(px[0]).toBe(128);
    expect(px[2]).toBe(127);
    // Every pixel blended once, not repeatedly.
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) expect(get(img, x, y)).toEqual(px);
  });

  it('blends over transparent pixels using their alpha', () => {
    const img = image(2, 1, [0, 0, 0, 0]);
    floodFill(img, 0, 0, [200, 100, 50, 51], 0);
    expect(get(img, 0, 0)).toEqual([200, 100, 50, 51]);
  });

  it('ignores fully transparent fill colors', () => {
    const img = image(2, 2);
    expect(floodFill(img, 0, 0, [1, 2, 3, 0], 0)).toBeNull();
  });

  it('fills a large canvas without recursion limits', () => {
    const img = image(1000, 1000);
    // Serpentine walls force many spans.
    for (let x = 1; x < 1000; x += 2) for (let y = x % 4 === 1 ? 0 : 1; y < (x % 4 === 1 ? 999 : 1000); y++) set(img, x, y, BLACK);
    const box = floodFill(img, 0, 0, RED, 0);
    expect(box).toEqual({ x: 0, y: 0, width: 1000, height: 1000 });
    expect(get(img, 998, 500)).toEqual(RED);
  });
});
