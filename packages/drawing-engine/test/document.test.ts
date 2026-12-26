import { describe, expect, it } from 'vitest';
import type { CommittedOp, DocumentOp, DrawOp, CanvasOp, StrokeOp } from '@tinta/shared';
import { History } from '../src/document/history.js';
import { AssetStore } from '../src/document/assets.js';
import { PaintDocument, type DocumentDeps } from '../src/document/document.js';
import type { Surface } from '../src/render/types.js';

interface FakeSurface {
  width: number;
  height: number;
  content: string[];
  getContext(): { surface: FakeSurface };
}

function fakeSurface(width: number, height: number, content: string[] = []): FakeSurface {
  const s: FakeSurface = { width, height, content, getContext: () => ({ surface: s }) };
  return s;
}

const label = (op: DrawOp | CanvasOp): string => (op.kind === 'stroke' ? op.color : op.kind);

function makeDeps(): DocumentDeps {
  return {
    rasterizer: {
      renderOp: (ctx, op) => {
        (ctx as unknown as { surface: FakeSurface }).surface.content.push(label(op));
      },
      renderCanvasOp: (source, op) => {
        const src = source as unknown as FakeSurface;
        const next = op.kind === 'resize-canvas' ? fakeSurface(op.width, op.height, [...src.content]) : fakeSurface(src.width, src.height, [...src.content]);
        next.content.push(label(op));
        return next as unknown as Surface;
      },
    },
    surfaces: {
      create: (w, h) => fakeSurface(w, h) as unknown as Surface,
      copy: (s) => {
        const src = s as unknown as FakeSurface;
        return fakeSurface(src.width, src.height, [...src.content]) as unknown as Surface;
      },
      fill: (s, color) => {
        (s as unknown as FakeSurface).content.push('bg' + color);
      },
    },
    codec: {
      encodePng: async (s) => JSON.stringify((s as unknown as FakeSurface).content),
      decodePng: async (b) => fakeSurface(10, 10, JSON.parse(b) as string[]) as unknown as Surface,
    },
    assets: new AssetStore(async (a) => ({ width: a.width, height: a.height }) as unknown as ImageBitmap),
  };
}

const stroke = (color: string): StrokeOp => ({
  kind: 'stroke', tool: 'brush', brush: 'brush', color, size: 3, opacity: 1, seed: 1, points: [0, 0, 1, 1],
});

let seq = 0;
let n = 0;
function c(author: string, op: DocumentOp, id = 'op' + String(++n).padStart(6, '0')): CommittedOp {
  return { id, author, op, seq: ++seq, time: 0 };
}

const content = (doc: PaintDocument) => (doc.surface as unknown as FakeSurface).content.filter((x) => !x.startsWith('bg'));

describe('History', () => {
  it('tracks per-author undo and redo targets', () => {
    const h = new History();
    const a1 = c('alice00', stroke('#000001'));
    const b1 = c('bob0000', stroke('#000002'));
    const a2 = c('alice00', stroke('#000003'));
    for (const e of [a1, b1, a2]) h.apply(e);
    expect(h.undoTarget('alice00')).toBe(a2.id);
    expect(h.undoTarget('bob0000')).toBe(b1.id);
    expect(h.apply(c('alice00', { kind: 'undo', target: a2.id }))).toEqual({ type: 'rebuild', index: 2 });
    expect(h.undoTarget('alice00')).toBe(a1.id);
    expect(h.redoTarget('alice00')).toBe(a2.id);
    h.apply(c('alice00', { kind: 'undo', target: a1.id }));
    expect(h.redoTarget('alice00')).toBe(a1.id);
    h.apply(c('alice00', { kind: 'redo', target: a1.id }));
    expect(h.redoTarget('alice00')).toBe(a2.id);
  });

  it('ignores undo of another author and repeated undo', () => {
    const h = new History();
    const a1 = c('alice00', stroke('#000001'));
    h.apply(a1);
    expect(h.apply(c('bob0000', { kind: 'undo', target: a1.id }))).toEqual({ type: 'noop' });
    expect(h.apply(c('alice00', { kind: 'undo', target: a1.id })).type).toBe('rebuild');
    expect(h.apply(c('alice00', { kind: 'undo', target: a1.id }))).toEqual({ type: 'noop' });
  });

  it('a new op clears the redo stack', () => {
    const h = new History();
    const a1 = c('alice00', stroke('#000001'));
    h.apply(a1);
    h.apply(c('alice00', { kind: 'undo', target: a1.id }));
    expect(h.redoTarget('alice00')).toBe(a1.id);
    h.apply(c('alice00', stroke('#000002')));
    expect(h.redoTarget('alice00')).toBeNull();
  });

  it('includes pending local ops when computing targets', () => {
    const h = new History();
    const a1 = c('alice00', stroke('#000001'));
    h.apply(a1);
    const pending = [{ id: 'pend000001', author: 'alice00', op: stroke('#000009') as DocumentOp }];
    expect(h.undoTarget('alice00', pending)).toBe('pend000001');
    const pendingUndo = [...pending, { id: 'pend000002', author: 'alice00', op: { kind: 'undo', target: 'pend000001' } as DocumentOp }];
    expect(h.undoTarget('alice00', pendingUndo)).toBe(a1.id);
    expect(h.redoTarget('alice00', pendingUndo)).toBe('pend000001');
  });

  it('rejects out-of-order seqs', () => {
    const h = new History(10);
    expect(() => h.apply({ id: 'x00000', author: 'a00000', op: stroke('#000000'), seq: 5, time: 0 })).toThrow();
  });

  it('compacts deterministically past the limit', () => {
    const h = new History(0, 5, 2);
    for (let i = 0; i < 5; i++) h.apply(c('alice00', stroke('#00000' + i)));
    expect(h.takeCompaction()).toBe(0);
    h.apply(c('alice00', stroke('#000009')));
    expect(h.takeCompaction()).toBe(2);
    const dropped = h.dropOldest(2);
    expect(dropped).toHaveLength(2);
    expect(h.length).toBe(4);
    expect(h.has(dropped[0]!.id)).toBe(false);
    const last = h.list()[3]!;
    expect(h.apply(c('alice00', { kind: 'undo', target: last.id }))).toEqual({ type: 'rebuild', index: 3 });
  });
});

describe('PaintDocument', () => {
  it('applies commits in order and rebuilds on undo', async () => {
    const doc = PaintDocument.blank(makeDeps(), 100, 50);
    const a1 = c('alice00', stroke('#aaaaaa'));
    const b1 = c('bob0000', stroke('#bbbbbb'));
    const a2 = c('alice00', stroke('#cccccc'));
    await doc.commit([a1, b1, a2]);
    expect(content(doc)).toEqual(['#aaaaaa', '#bbbbbb', '#cccccc']);
    await doc.commit([c('alice00', { kind: 'undo', target: a1.id })]);
    expect(content(doc)).toEqual(['#bbbbbb', '#cccccc']);
    await doc.commit([c('alice00', { kind: 'redo', target: a1.id })]);
    expect(content(doc)).toEqual(['#aaaaaa', '#bbbbbb', '#cccccc']);
  });

  it('handles canvas ops replacing the surface and emits size changes', async () => {
    const doc = PaintDocument.blank(makeDeps(), 100, 50);
    const changes: string[] = [];
    doc.on((ch) => changes.push(ch.type));
    const first = c('alice00', stroke('#111111'));
    const r = c('alice00', { kind: 'resize-canvas', width: 200, height: 80, offsetX: 0, offsetY: 0, background: '#ffffff' });
    await doc.commit([first, r, c('alice00', stroke('#222222'))]);
    expect(doc.width).toBe(200);
    expect(content(doc)).toEqual(['#111111', 'resize-canvas', '#222222']);
    expect(changes).toEqual(['size', 'pixels']);
    await doc.commit([c('alice00', { kind: 'undo', target: r.id })]);
    expect(doc.width).toBe(100);
    expect(content(doc)).toEqual(['#111111', '#222222']);
  });

  it('rebuilds correctly across many ops using checkpoints', async () => {
    const doc = PaintDocument.blank(makeDeps(), 10, 10);
    const ops = Array.from({ length: 95 }, (_, i) => c(i % 2 ? 'bob0000' : 'alice00', stroke('#' + String(i).padStart(6, '0'))));
    await doc.commit(ops);
    const target = ops[37]!;
    await doc.commit([c(target.author, { kind: 'undo', target: target.id })]);
    const expected = ops.filter((o) => o !== target).map((o) => (o.op as StrokeOp).color);
    expect(content(doc)).toEqual(expected);
  });

  it('produces snapshots that reconstruct the same document, and incremental syncs', async () => {
    const host = PaintDocument.blank(makeDeps(), 10, 10);
    const ops = [c('alice00', stroke('#000001')), c('bob0000', stroke('#000002'))];
    await host.commit(ops);
    await host.commit([c('alice00', { kind: 'undo', target: ops[0]!.id })]);
    const sync = await host.getSync({ docId: null, lastSeq: null });
    expect(sync.type).toBe('full');
    const guest = PaintDocument.blank(makeDeps(), 1, 1);
    await guest.sync(sync);
    expect(content(guest)).toEqual(content(host));
    expect(guest.seq).toBe(host.seq);
    expect(guest.undoTarget('bob0000')).toBe(ops[1]!.id);

    const more = c('bob0000', stroke('#000003'));
    await host.commit([more]);
    const inc = await host.getSync({ docId: guest.docId, lastSeq: guest.seq });
    expect(inc.type).toBe('incremental');
    await guest.sync(inc);
    expect(content(guest)).toEqual(content(host));
  });

  it('ignores stale commits', async () => {
    const doc = PaintDocument.blank(makeDeps(), 10, 10);
    const a = c('alice00', stroke('#000001'));
    await doc.commit([a]);
    await doc.commit([a]);
    expect(content(doc)).toEqual(['#000001']);
  });
});
