import { describe, expect, it } from 'vitest';
import {
  createId,
  createRoomCode,
  formatRoomCode,
  isDocumentOp,
  isOpEnvelope,
  normalizeRoomCode,
  parseGuestMessage,
  parseHostMessage,
  sanitizeName,
  ROOM_CODE_LENGTH,
  MAX_CANVAS_DIMENSION,
  SHAPE_FILLS,
  SHAPE_OUTLINES,
} from '../src/index.js';

const stroke = { kind: 'stroke', tool: 'brush', brush: 'brush', color: '#112233', size: 4, opacity: 1, seed: 7, points: [0, 0, 5, 5] };

describe('ids', () => {
  it('creates ids that pass validation', () => {
    const id = createId();
    expect(id).toMatch(/^[a-z0-9]{16}$/);
    expect(isOpEnvelope({ id, author: createId(), op: stroke })).toBe(true);
  });

  it('round-trips room codes through formatting and user input', () => {
    const code = createRoomCode();
    expect(code).toHaveLength(ROOM_CODE_LENGTH);
    expect(normalizeRoomCode(formatRoomCode(code).toLowerCase())).toBe(code);
    expect(normalizeRoomCode(' k7p 4qx ')).toBe('K7P4QX');
    expect(normalizeRoomCode('K7P4Q0')).toBeNull();
    expect(normalizeRoomCode('K7P')).toBeNull();
  });
});

describe('op validation', () => {
  it('accepts well-formed ops of every family', () => {
    const ops = [
      stroke,
      { kind: 'shape', shape: 'curve', points: [0, 0, 1, 1, 2, 2, 3, 3], outline: 'solid', fill: 'none', outlineColor: '#000000', fillColor: '#ffffff', size: 3, opacity: 1 },
      { kind: 'fill', x: 3, y: 4, color: '#ff0000', opacity: 1, tolerance: 32 },
      { kind: 'text', rect: { x: 0, y: 0, width: 10, height: 10 }, text: 'hi', style: { fontFamily: 'Segoe UI', fontSize: 12, bold: false, italic: false, underline: false, strikethrough: false }, color: '#000000', background: null, opacity: 1 },
      { kind: 'selection', source: { x: 0, y: 0, width: 4, height: 4 }, mask: null, target: { x: 2, y: 2, width: 8, height: 8 }, rotation: 90, flipX: true, flipY: false, vacateColor: '#ffffff', transparentColor: null },
      { kind: 'resize-canvas', width: 800, height: 600, offsetX: -10, offsetY: 0, background: '#ffffff' },
      { kind: 'transform-canvas', transform: 'rotate-cw' },
      { kind: 'undo', target: createId() },
    ];
    for (const op of ops) expect(isDocumentOp(op), op.kind).toBe(true);
  });

  it('rejects malformed or oversized ops', () => {
    expect(isDocumentOp({ ...stroke, tool: 'eraser', replace: '#000000' })).toBe(true);
    expect(isDocumentOp({ ...stroke, tool: 'eraser', replace: 'black' })).toBe(false);
    expect(isDocumentOp({ ...stroke, color: 'red' })).toBe(false);
    expect(isDocumentOp({ ...stroke, points: [0, 0, 1] })).toBe(false);
    expect(isDocumentOp({ ...stroke, size: 0 })).toBe(false);
    expect(isDocumentOp({ ...stroke, points: [Number.NaN, 0] })).toBe(false);
    expect(isDocumentOp({ kind: 'shape', shape: 'curve', points: [0, 0, 1, 1], outline: 'solid', fill: 'none', outlineColor: '#000000', fillColor: '#000000', size: 1, opacity: 1 })).toBe(false);
    expect(isDocumentOp({ kind: 'resize-canvas', width: MAX_CANVAS_DIMENSION + 1, height: 10, offsetX: 0, offsetY: 0, background: '#ffffff' })).toBe(false);
    expect(isDocumentOp({ kind: 'selection', source: { x: 0, y: 0, width: 1, height: 1 }, mask: null, target: { x: 0, y: 0, width: 1, height: 1 }, rotation: 45, flipX: false, flipY: false, vacateColor: null, transparentColor: null })).toBe(false);
    expect(isDocumentOp({ kind: 'explode' })).toBe(false);
  });

  it('validates shape outline and fill styles and the optional seed', () => {
    const shape = { kind: 'shape', shape: 'oval', points: [0, 0, 40, 30], outline: 'solid', fill: 'none', outlineColor: '#000000', fillColor: '#ffffff', size: 3, opacity: 1 };
    for (const style of SHAPE_OUTLINES) expect(isDocumentOp({ ...shape, outline: style, seed: 7 }), style).toBe(true);
    for (const style of SHAPE_FILLS) expect(isDocumentOp({ ...shape, fill: style, seed: 0xffffffff }), style).toBe(true);
    expect(SHAPE_OUTLINES).toEqual(['none', 'solid', 'crayon', 'marker', 'oil', 'natural-pencil', 'watercolor']);
    expect(SHAPE_FILLS).toEqual(SHAPE_OUTLINES);
    expect(isDocumentOp(shape)).toBe(true);
    expect(isDocumentOp({ ...shape, outline: 'airbrush' })).toBe(false);
    expect(isDocumentOp({ ...shape, fill: 'gradient' })).toBe(false);
    expect(isDocumentOp({ ...shape, seed: -1 })).toBe(false);
    expect(isDocumentOp({ ...shape, seed: 1.5 })).toBe(false);
    expect(isDocumentOp({ ...shape, seed: 0x100000000 })).toBe(false);
    expect(isDocumentOp({ ...shape, seed: '7' })).toBe(false);
  });
});

describe('peer message parsing', () => {
  it('validates guest messages', () => {
    expect(parseGuestMessage({ t: 'hello', protocol: 1, name: 'Ana', docId: null, lastSeq: null })).not.toBeNull();
    expect(parseGuestMessage({ t: 'hello', protocol: 1, name: '   ', docId: null, lastSeq: null })).toBeNull();
    expect(parseGuestMessage({ t: 'cursor', cursor: { x: 1, y: 2, visible: true } })).not.toBeNull();
    expect(parseGuestMessage({ t: 'ping', nonce: 1, sentAt: 2, rttMs: 40 })).not.toBeNull();
    expect(parseGuestMessage({ t: 'ping', nonce: 1, sentAt: 2, rttMs: -1 })).toBeNull();
    expect(parseGuestMessage({ t: 'submit', envelope: { id: 'x', author: 'y', op: stroke } })).toBeNull();
    expect(parseGuestMessage({ t: 'preview', preview: { type: 'end', id: createId() } })).not.toBeNull();
    expect(parseGuestMessage('nope')).toBeNull();
  });

  it('validates host commits', () => {
    const ok = { t: 'commit', ops: [{ id: createId(), author: createId(), op: stroke, seq: 1, time: 0 }] };
    expect(parseHostMessage(ok)).not.toBeNull();
    expect(parseHostMessage({ t: 'commit', ops: [{ ...ok.ops[0], seq: 1.5 }] })).toBeNull();
    expect(parseHostMessage({ t: 'closing', reason: 'bored' })).toBeNull();
  });

  it('sanitizes display names', () => {
    expect(sanitizeName('  Ana\u0007 ')).toBe('Ana');
    expect(sanitizeName('x'.repeat(100))).toHaveLength(32);
    expect(sanitizeName(42)).toBeNull();
  });
});
