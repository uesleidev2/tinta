import { describe, expect, it } from 'vitest';
import { ADJUST_EFFECTS, ADJUST_PARAMS, isDocumentOp } from '../src/index.js';

const rect = { x: 0, y: 0, width: 10, height: 10 };
const defaults = (effect: (typeof ADJUST_EFFECTS)[number]) =>
  Object.fromEntries(Object.entries(ADJUST_PARAMS[effect]).map(([key, range]) => [key, range[2]]));

describe('adjust op validation', () => {
  it('accepts every effect with its default parameters', () => {
    for (const effect of ADJUST_EFFECTS) {
      expect(isDocumentOp({ kind: 'adjust', effect, rect, mask: null, params: defaults(effect), seed: 3 }), effect).toBe(true);
    }
  });

  it('rejects unknown effects, missing, extra, fractional or out-of-range parameters', () => {
    const blur = { kind: 'adjust', effect: 'gaussian-blur', rect, mask: [0, 0, 5, 0, 0, 5], params: { radius: 4 }, seed: 0 };
    expect(isDocumentOp(blur)).toBe(true);
    expect(isDocumentOp({ ...blur, effect: 'liquify' })).toBe(false);
    expect(isDocumentOp({ ...blur, params: {} })).toBe(false);
    expect(isDocumentOp({ ...blur, params: { radius: 4, extra: 1 } })).toBe(false);
    expect(isDocumentOp({ ...blur, params: { constructor: 1 } })).toBe(false);
    expect(isDocumentOp({ ...blur, params: { radius: 4.5 } })).toBe(false);
    expect(isDocumentOp({ ...blur, params: { radius: 201 } })).toBe(false);
    expect(isDocumentOp({ ...blur, seed: -1 })).toBe(false);
    expect(isDocumentOp({ ...blur, mask: [0, 0, 1] })).toBe(false);
  });
});

describe('gradient op validation', () => {
  const gradient = { kind: 'gradient', gradient: 'radial', mode: 'color', points: [0, 0, 5, 5], color1: '#000000', color2: '#ffffff', opacity: 1, rect, mask: null };

  it('accepts every type and mode', () => {
    for (const type of ['linear', 'reflected', 'diamond', 'radial']) {
      for (const mode of ['color', 'transparency']) expect(isDocumentOp({ ...gradient, gradient: type, mode, reverse: true })).toBe(true);
    }
  });

  it('rejects malformed gradients', () => {
    expect(isDocumentOp({ ...gradient, gradient: 'conical' })).toBe(false);
    expect(isDocumentOp({ ...gradient, mode: 'multiply' })).toBe(false);
    expect(isDocumentOp({ ...gradient, points: [0, 0, 1, 1, 2, 2] })).toBe(false);
    expect(isDocumentOp({ ...gradient, color2: 'white' })).toBe(false);
    expect(isDocumentOp({ ...gradient, opacity: 2 })).toBe(false);
    expect(isDocumentOp({ ...gradient, reverse: 'yes' })).toBe(false);
  });
});
