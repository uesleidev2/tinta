import { describe, expect, it } from 'vitest';
import type { GradientOp } from '@tinta/shared';
import { applyGradient, gradientPosition, getOpBounds, renderOp, type PixelBuffer } from '../src/render/index.js';
import { fakeCanvas, fakeEnv } from './render-fake-canvas.js';

const op = (overrides: Partial<GradientOp> = {}): GradientOp => ({
  kind: 'gradient',
  gradient: 'linear',
  mode: 'color',
  points: [0, 0, 10, 0],
  color1: '#000000',
  color2: '#ffffff',
  opacity: 1,
  rect: { x: 0, y: 0, width: 10, height: 4 },
  mask: null,
  ...overrides,
});

function image(width: number, height: number, rgba: [number, number, number, number]): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { data, width, height };
}

const px = (img: PixelBuffer, x: number, y: number) => Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

describe('gradientPosition', () => {
  it('maps each gradient type', () => {
    expect(gradientPosition('linear', [0, 0, 10, 0], 5, 3)).toBe(0.5);
    expect(gradientPosition('linear', [0, 0, 10, 0], -4, 0)).toBe(0);
    expect(gradientPosition('linear', [0, 0, 10, 0], 40, 0)).toBe(1);
    expect(gradientPosition('reflected', [0, 0, 10, 0], -5, 0)).toBe(0.5);
    expect(gradientPosition('diamond', [0, 0, 10, 0], 3, 4)).toBeCloseTo(0.7);
    expect(gradientPosition('radial', [0, 0, 10, 0], 3, 4)).toBe(0.5);
    expect(gradientPosition('radial', [5, 5, 5, 5], 3, 4)).toBeNull();
  });
});

describe('applyGradient', () => {
  it('runs from color 1 at the start to color 2 at the end', () => {
    const img = image(10, 4, [255, 0, 0, 255]);
    applyGradient(img, { x: 0, y: 0, width: 10, height: 4 }, null, op());
    expect(px(img, 0, 0)).toEqual([13, 13, 13, 255]);
    expect(px(img, 9, 3)).toEqual([242, 242, 242, 255]);
    const row = Array.from({ length: 10 }, (_, x) => px(img, x, 1)[0]!);
    expect([...row].sort((a, b) => a - b)).toEqual(row);
  });

  it('blends with opacity and fades alpha in transparency mode', () => {
    const img = image(10, 1, [255, 0, 0, 255]);
    applyGradient(img, { x: 0, y: 0, width: 10, height: 1 }, null, op({ color1: '#0000ff', color2: '#0000ff', opacity: 0.5 }));
    expect(px(img, 3, 0)).toEqual([128, 0, 128, 255]);
    const fade = image(10, 1, [255, 0, 0, 255]);
    applyGradient(fade, { x: 0, y: 0, width: 10, height: 1 }, null, op({ mode: 'transparency' }));
    expect(px(fade, 0, 0)).toEqual([255, 0, 0, 242]);
    expect(px(fade, 9, 0)).toEqual([255, 0, 0, 13]);
    const reversed = image(10, 1, [255, 0, 0, 255]);
    applyGradient(reversed, { x: 0, y: 0, width: 10, height: 1 }, null, op({ mode: 'transparency', reverse: true }));
    expect(px(reversed, 0, 0)[3]).toBe(13);
  });

  it('paints nothing for a zero-length drag', () => {
    const img = image(4, 4, [1, 2, 3, 255]);
    applyGradient(img, { x: 0, y: 0, width: 4, height: 4 }, null, op({ points: [2, 2, 2, 2] }));
    expect(px(img, 1, 1)).toEqual([1, 2, 3, 255]);
  });
});

describe('renderOp gradient', () => {
  it('stays inside the rect and mask, and is deterministic', () => {
    const a = fakeCanvas(20, 20, 255);
    const b = fakeCanvas(20, 20, 255);
    const g = op({ gradient: 'radial', points: [10, 10, 18, 10], rect: { x: 4, y: 4, width: 12, height: 12 }, mask: [4, 4, 16, 4, 4, 16], color2: '#ff0000' });
    renderOp(a.ctx, g, fakeEnv().env);
    renderOp(b.ctx, g, fakeEnv().env);
    expect(Array.from(a.pixels)).toEqual(Array.from(b.pixels));
    expect(a.depth()).toBe(0);
    const at = (x: number, y: number) => Array.from(a.pixels.subarray((y * 20 + x) * 4, (y * 20 + x) * 4 + 4));
    expect(at(2, 2)).toEqual([255, 255, 255, 255]);
    expect(at(14, 14)).toEqual([255, 255, 255, 255]);
    expect(at(5, 5)).not.toEqual([255, 255, 255, 255]);
    expect(getOpBounds(g)).toEqual({ x: 3, y: 3, width: 14, height: 14 });
  });
});
