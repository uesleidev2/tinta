import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DrawOp } from '@tinta/shared';
import { getOpBounds, renderCanvasOp, renderOp } from '../src/render/index.js';
import { fakeCanvas, fakeEnv } from './render-fake-canvas.js';
import { strokeOp } from './render-helpers.js';

const SAMPLE_OPS: DrawOp[] = [
  strokeOp({ tool: 'pencil', size: 2, points: [1, 1, 10, 4] }),
  strokeOp({ brush: 'watercolor', opacity: 0.5 }),
  { kind: 'shape', shape: 'star-5', points: [5, 5, 40, 40], outline: 'solid', fill: 'solid', outlineColor: '#000000', fillColor: '#00ff00', size: 3, opacity: 0.6 },
  { kind: 'fill', x: 2, y: 2, color: '#ff0000', opacity: 1, tolerance: 0 },
  { kind: 'text', rect: { x: 2, y: 2, width: 40, height: 30 }, text: 'hello world', style: { fontFamily: 'Arial', fontSize: 12, bold: false, italic: false, underline: true, strikethrough: true }, color: '#000000', background: '#ffffff', opacity: 0.5 },
  { kind: 'image', asset: 'missing', rect: { x: 0, y: 0, width: 10, height: 10 }, rotation: 0, flipX: false, flipY: false, transparentColor: null },
  { kind: 'selection', source: { x: 0, y: 0, width: 8, height: 8 }, mask: [0, 0, 8, 0, 0, 8], target: { x: 10, y: 10, width: 16, height: 16 }, rotation: 90, flipX: true, flipY: false, vacateColor: '#ffffff', transparentColor: '#ffffff' },
  { kind: 'erase-region', rect: { x: 1, y: 1, width: 5, height: 5 }, mask: null, color: '#ffffff' },
];

afterEach(() => vi.restoreAllMocks());

describe('renderOp', () => {
  for (const op of SAMPLE_OPS) {
    it(`${op.kind}: leaves the context state balanced`, () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const canvas = fakeCanvas(64, 64);
      renderOp(canvas.ctx, op, fakeEnv().env);
      expect(canvas.depth()).toBe(0);
      expect(canvas.named('save').length).toBe(canvas.named('restore').length);
    });
  }

  it('composites a translucent pencil stroke once at its bounds origin', () => {
    const canvas = fakeCanvas(32, 32);
    const { env, surfaces } = fakeEnv();
    const op = strokeOp({ tool: 'pencil', size: 1, opacity: 0.5, color: '#102030', points: [5, 6] });
    renderOp(canvas.ctx, op, env);
    expect(surfaces).toHaveLength(1);
    const scratch = surfaces[0];
    if (!scratch) throw new Error('no scratch');
    const bounds = getOpBounds(op);
    if (!bounds) throw new Error('no bounds');
    const draws = canvas.named('drawImage');
    expect(draws).toHaveLength(1);
    expect(draws[0]?.args.slice(1)).toEqual([bounds.x, bounds.y]);
    const put = scratch.named('putImageData')[0]?.args[0] as { data: Uint8ClampedArray; width: number };
    const i = ((6 - bounds.y) * put.width + (5 - bounds.x)) * 4;
    expect(Array.from(put.data.subarray(i, i + 4))).toEqual([0x10, 0x20, 0x30, 128]);
    const alphaSum = put.data.filter((_, k) => k % 4 === 3).reduce((a, b) => a + b, 0);
    expect(alphaSum).toBe(128);
  });

  it('eraser always paints at full opacity', () => {
    const canvas = fakeCanvas(16, 16);
    const { env, surfaces } = fakeEnv();
    renderOp(canvas.ctx, strokeOp({ tool: 'eraser', size: 2, opacity: 0.2, color: '#ffffff', points: [4, 4] }), env);
    const put = surfaces[0]?.named('putImageData')[0]?.args[0] as { data: Uint8ClampedArray };
    expect(Math.max(...put.data.filter((_, k) => k % 4 === 3))).toBe(255);
  });

  it('skips strokes entirely outside the canvas', () => {
    const canvas = fakeCanvas(16, 16);
    const { env, surfaces } = fakeEnv();
    renderOp(canvas.ctx, strokeOp({ points: [100, 100, 120, 120] }), env);
    expect(surfaces).toHaveLength(0);
    expect(canvas.named('drawImage')).toHaveLength(0);
  });

  it('flood fills and writes back only the changed rect', () => {
    const canvas = fakeCanvas(8, 8);
    // Wall at column 4.
    for (let y = 0; y < 8; y++) canvas.pixels.set([0, 0, 0, 255], (y * 8 + 4) * 4);
    renderOp(canvas.ctx, { kind: 'fill', x: 1, y: 1, color: '#ff0000', opacity: 1, tolerance: 0 }, fakeEnv().env);
    const put = canvas.named('putImageData')[0];
    expect(put?.args.slice(1)).toEqual([0, 0, 0, 0, 4, 8]);
    expect(Array.from(canvas.pixels.subarray(0, 4))).toEqual([255, 0, 0, 255]);
    expect(Array.from(canvas.pixels.subarray((8 + 5) * 4, (8 + 5) * 4 + 4))).toEqual([255, 255, 255, 255]);
  });

  it('draws nothing for a shape with no outline and no fill', () => {
    const canvas = fakeCanvas(32, 32);
    renderOp(
      canvas.ctx,
      { kind: 'shape', shape: 'rectangle', points: [1, 1, 20, 20], outline: 'none', fill: 'none', outlineColor: '#000000', fillColor: '#000000', size: 2, opacity: 1 },
      fakeEnv().env,
    );
    expect(canvas.named('stroke')).toHaveLength(0);
    expect(canvas.named('fill')).toHaveLength(0);
  });

  it('applies shape opacity once via a scratch surface', () => {
    const canvas = fakeCanvas(64, 64);
    const { env, surfaces } = fakeEnv();
    renderOp(
      canvas.ctx,
      { kind: 'shape', shape: 'oval', points: [5, 5, 30, 20], outline: 'solid', fill: 'solid', outlineColor: '#000000', fillColor: '#ff0000', size: 3, opacity: 0.4 },
      env,
    );
    expect(surfaces).toHaveLength(1);
    expect(surfaces[0]?.named('fill')).toHaveLength(1);
    expect(surfaces[0]?.named('stroke')).toHaveLength(1);
    expect(canvas.named('set:globalAlpha').map((c) => c.args[0])).toContain(0.4);
    expect(canvas.named('drawImage')).toHaveLength(1);
  });

  it('centers odd outline widths on pixels', () => {
    const canvas = fakeCanvas(64, 64);
    renderOp(
      canvas.ctx,
      { kind: 'shape', shape: 'rectangle', points: [5, 5, 30, 20], outline: 'solid', fill: 'none', outlineColor: '#000000', fillColor: '#ff0000', size: 1, opacity: 1 },
      fakeEnv().env,
    );
    expect(canvas.named('translate')[0]?.args).toEqual([0.5, 0.5]);
    expect(canvas.named('set:lineJoin')[0]?.args).toEqual(['miter']);
  });

  it('skips image ops whose asset is missing and logs a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const canvas = fakeCanvas(16, 16);
    renderOp(canvas.ctx, SAMPLE_OPS[5] as DrawOp, fakeEnv().env);
    expect(canvas.named('drawImage')).toHaveLength(0);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('draws available images with the placement transform', () => {
    const canvas = fakeCanvas(64, 64);
    const asset = { width: 10, height: 20 } as unknown as CanvasImageSource;
    renderOp(
      canvas.ctx,
      { kind: 'image', asset: 'a', rect: { x: 5, y: 5, width: 40, height: 20 }, rotation: 90, flipX: false, flipY: false, transparentColor: null },
      fakeEnv({ a: asset }).env,
    );
    expect(canvas.named('transform')[0]?.args).toEqual([0, 2, -2, 0, 45, 5]);
    expect(canvas.named('drawImage')[0]?.args).toEqual([asset, 0, 0, 10, 20]);
  });

  it('selection lifts before vacating, then draws the lifted pixels crisp', () => {
    const canvas = fakeCanvas(32, 32);
    const { env, surfaces } = fakeEnv();
    renderOp(
      canvas.ctx,
      { kind: 'selection', source: { x: 2, y: 3, width: 4, height: 5 }, mask: null, target: { x: 10, y: 10, width: 4, height: 5 }, rotation: 0, flipX: false, flipY: false, vacateColor: '#ffffff', transparentColor: null },
      env,
    );
    const lifted = surfaces[0];
    expect(lifted?.named('drawImage')[0]?.args.slice(1)).toEqual([-2, -3]);
    const names = canvas.calls.map((c) => c.name);
    expect(names.indexOf('fillRect')).toBeGreaterThan(-1);
    expect(names.lastIndexOf('drawImage')).toBeGreaterThan(names.indexOf('fillRect'));
    expect(canvas.named('fillRect')[0]?.args).toEqual([2, 3, 4, 5]);
    expect(canvas.named('set:imageSmoothingEnabled').at(-1)?.args).toEqual([false]);
  });

  it('erase-region with a mask fills aliased spans', () => {
    const canvas = fakeCanvas(16, 16);
    renderOp(canvas.ctx, { kind: 'erase-region', rect: { x: 0, y: 0, width: 4, height: 4 }, mask: [0, 0, 4, 0, 0, 4], color: '#ffffff' }, fakeEnv().env);
    expect(canvas.named('fillRect').map((c) => c.args)).toEqual([
      [0, 0, 3, 1],
      [0, 1, 2, 1],
      [0, 2, 1, 1],
    ]);
  });
});

describe('getOpBounds', () => {
  it('returns null for fills (whole canvas)', () => {
    expect(getOpBounds({ kind: 'fill', x: 0, y: 0, color: '#000000', opacity: 1, tolerance: 0 })).toBeNull();
  });

  it('covers both source and target for selections', () => {
    expect(getOpBounds(SAMPLE_OPS[6] as DrawOp)).toEqual({ x: -1, y: -1, width: 28, height: 28 });
  });

  it('pads rect-based ops by a pixel', () => {
    expect(getOpBounds(SAMPLE_OPS[7] as DrawOp)).toEqual({ x: 0, y: 0, width: 7, height: 7 });
  });

  it('returns an empty rect for strokes without points', () => {
    expect(getOpBounds(strokeOp({ points: [] }))).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });
});

describe('renderCanvasOp', () => {
  it('rotate-cw swaps the size and draws through the rotation matrix', () => {
    const source = fakeCanvas(40, 30);
    const { env, surfaces } = fakeEnv();
    const out = renderCanvasOp(source.surface, { kind: 'transform-canvas', transform: 'rotate-cw' }, env);
    expect([out.width, out.height]).toEqual([30, 40]);
    expect(surfaces[0]?.named('setTransform')[0]?.args).toEqual([0, 1, -1, 0, 30, 0]);
  });

  it('resize-canvas fills the background and offsets the old pixels', () => {
    const source = fakeCanvas(40, 30);
    const { env, surfaces } = fakeEnv();
    const out = renderCanvasOp(source.surface, { kind: 'resize-canvas', width: 50, height: 20, offsetX: -5, offsetY: 3, background: '#123456' }, env);
    expect([out.width, out.height]).toEqual([50, 20]);
    const target = surfaces[0];
    expect(target?.named('set:fillStyle')[0]?.args).toEqual(['#123456']);
    expect(target?.named('fillRect')[0]?.args).toEqual([0, 0, 50, 20]);
    expect(target?.named('setTransform')[0]?.args).toEqual([1, 0, 0, 1, -5, 3]);
  });

  it('scale-canvas resamples smoothly into the new size', () => {
    const source = fakeCanvas(40, 30);
    const { env, surfaces } = fakeEnv();
    const out = renderCanvasOp(source.surface, { kind: 'scale-canvas', width: 80, height: 15, skewX: 0, skewY: 0, background: '#ffffff' }, env);
    expect([out.width, out.height]).toEqual([80, 15]);
    expect(surfaces[0]?.named('set:imageSmoothingEnabled')[0]?.args).toEqual([true]);
    expect(surfaces[0]?.named('setTransform')[0]?.args).toEqual([2, 0, 0, 0.5, 0, 0]);
  });

  it('new-document returns a solid canvas and never touches the source', () => {
    const source = fakeCanvas(40, 30);
    const { env, surfaces } = fakeEnv();
    const out = renderCanvasOp(source.surface, { kind: 'new-document', width: 10, height: 12, background: '#ffffff' }, env);
    expect([out.width, out.height]).toEqual([10, 12]);
    expect(surfaces[0]?.named('fillRect')[0]?.args).toEqual([0, 0, 10, 12]);
    expect(source.calls).toHaveLength(0);
  });
});
