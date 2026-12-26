import { describe, expect, it } from 'vitest';
import type { CommittedOp, DocumentOp, DrawOp, CanvasOp, StrokeOp } from '@tinta/shared';
import { History } from '../src/document/history.js';
import { AssetStore } from '../src/document/assets.js';
import { PaintDocument, type DocumentDeps } from '../src/document/document.js';
import type { Surface } from '../src/render/types.js';

interface FakeContext {
  surface: FakeSurface;
  globalAlpha: number;
  globalCompositeOperation: string;
  save(): void;
  restore(): void;
  drawImage(source: FakeSurface): void;
}

interface FakeSurface {
  width: number;
  height: number;
  content: string[];
  getContext(): FakeContext;
}

function fakeSurface(width: number, height: number, content: string[] = []): FakeSurface {
  const s: FakeSurface = {
    width,
    height,
    content,
    getContext: () => ({
      surface: s,
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      save() {},
      restore() {},
      drawImage(source: FakeSurface) {
        s.content.push(...source.content);
      },
    }),
  };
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

  describe('layers', () => {
    const layerContent = (doc: PaintDocument, id: string) =>
      ((doc.layerSurface(id) as unknown as FakeSurface | null)?.content ?? []).filter((x) => !x.startsWith('bg'));
    const onLayer = (color: string, layer: string): StrokeOp => ({ ...stroke(color), layer });

    it('paints draw ops into their layer and composites bottom to top', async () => {
      const doc = PaintDocument.blank(makeDeps(), 10, 10);
      const bottom = doc.layers[0]!.id;
      await doc.commit([
        c('alice00', { kind: 'add-layer', layer: 'layer00001', index: 1, name: '' }),
        c('alice00', onLayer('#000002', 'layer00001')),
        c('alice00', stroke('#000001')),
      ]);
      expect(doc.layers.map((l) => l.id)).toEqual([bottom, 'layer00001']);
      expect(layerContent(doc, bottom)).toEqual(['#000001']);
      expect(layerContent(doc, 'layer00001')).toEqual(['#000002']);
      expect(content(doc)).toEqual(['#000001', '#000002']);
    });

    it('skips hidden layers in the composite and ignores ops on missing layers', async () => {
      const doc = PaintDocument.blank(makeDeps(), 10, 10);
      await doc.commit([
        c('alice00', { kind: 'add-layer', layer: 'layer00001', index: 1, name: '' }),
        c('alice00', onLayer('#000002', 'layer00001')),
        c('alice00', { kind: 'set-layer', layer: 'layer00001', visible: false }),
        c('alice00', onLayer('#000003', 'nolayer001')),
      ]);
      expect(doc.layers[1]!.visible).toBe(false);
      expect(content(doc)).toEqual([]);
    });

    it('undoing a delete restores the layer with its pixels', async () => {
      const doc = PaintDocument.blank(makeDeps(), 10, 10);
      await doc.commit([
        c('alice00', { kind: 'add-layer', layer: 'layer00001', index: 1, name: '' }),
        c('alice00', onLayer('#000002', 'layer00001')),
      ]);
      const del = c('alice00', { kind: 'delete-layer', layer: 'layer00001' });
      await doc.commit([del]);
      expect(doc.layers).toHaveLength(1);
      await doc.commit([c('alice00', { kind: 'undo', target: del.id })]);
      expect(doc.layers).toHaveLength(2);
      expect(layerContent(doc, 'layer00001')).toEqual(['#000002']);
    });

    it('never deletes the last layer', async () => {
      const doc = PaintDocument.blank(makeDeps(), 10, 10);
      await doc.commit([c('alice00', { kind: 'delete-layer', layer: doc.layers[0]!.id })]);
      expect(doc.layers).toHaveLength(1);
    });

    it('moves, duplicates and merges down', async () => {
      const doc = PaintDocument.blank(makeDeps(), 10, 10);
      const bottom = doc.layers[0]!.id;
      await doc.commit([
        c('alice00', { kind: 'add-layer', layer: 'layer00001', index: 1, name: '' }),
        c('alice00', onLayer('#000002', 'layer00001')),
        c('alice00', { kind: 'duplicate-layer', source: 'layer00001', layer: 'layer00002', name: 'copy' }),
        c('alice00', onLayer('#000003', 'layer00002')),
        c('alice00', { kind: 'move-layer', layer: 'layer00002', index: 0 }),
      ]);
      expect(doc.layers.map((l) => l.id)).toEqual(['layer00002', bottom, 'layer00001']);
      expect(layerContent(doc, 'layer00002')).toEqual(['#000002', '#000003']);
      await doc.commit([c('alice00', { kind: 'merge-down', layer: 'layer00001' })]);
      expect(doc.layers.map((l) => l.id)).toEqual(['layer00002', bottom]);
      expect(layerContent(doc, bottom)).toEqual(['#000002']);
    });

    it('applies canvas ops to every layer, with background only on the bottom one', async () => {
      const calls: Array<boolean | undefined> = [];
      const deps = makeDeps();
      const inner = deps.rasterizer.renderCanvasOp;
      deps.rasterizer.renderCanvasOp = (source, op, env, fill) => {
        calls.push(fill);
        return inner(source, op, env, fill);
      };
      const doc = PaintDocument.blank(deps, 10, 10);
      await doc.commit([
        c('alice00', { kind: 'add-layer', layer: 'layer00001', index: 1, name: '' }),
        c('alice00', { kind: 'resize-canvas', width: 20, height: 20, offsetX: 0, offsetY: 0, background: '#ffffff' }),
      ]);
      expect(calls).toEqual([true, false]);
      expect(doc.layers.map((l) => doc.layerSurface(l.id)!.width)).toEqual([20, 20]);
    });

    it('new-document resets to one layer named after the op', async () => {
      const doc = PaintDocument.blank(makeDeps(), 10, 10);
      await doc.commit([c('alice00', { kind: 'add-layer', layer: 'layer00001', index: 1, name: '' })]);
      const reset = c('alice00', { kind: 'new-document', width: 10, height: 10, background: '#ffffff' });
      await doc.commit([reset]);
      expect(doc.layers.map((l) => l.id)).toEqual([reset.id]);
    });

    it('round-trips the layer stack through snapshots', async () => {
      const host = PaintDocument.blank(makeDeps(), 10, 10);
      await host.commit([
        c('alice00', { kind: 'add-layer', layer: 'layer00001', index: 1, name: 'top' }),
        c('alice00', onLayer('#000002', 'layer00001')),
        c('alice00', { kind: 'set-layer', layer: 'layer00001', opacity: 0.5 }),
      ]);
      const guest = PaintDocument.blank(makeDeps(), 1, 1);
      await guest.sync(await host.getSync({ docId: null, lastSeq: null }));
      expect(guest.layers).toEqual(host.layers);
      expect(layerContent(guest, 'layer00001')).toEqual(['#000002']);
    });

    it('emits a layers change when the stack changes', async () => {
      const doc = PaintDocument.blank(makeDeps(), 10, 10);
      const changes: string[] = [];
      doc.on((ch) => changes.push(ch.type));
      await doc.commit([c('alice00', stroke('#000001'))]);
      await doc.commit([c('alice00', { kind: 'add-layer', layer: 'layer00001', index: 1, name: '' })]);
      expect(changes).toEqual(['pixels', 'layers', 'pixels']);
    });

    describe('undo/redo without replay', () => {
      /** Fake patches: a saved copy stands for the pixels before an op, so restoring it is exact in this model. */
      function patchDeps(): DocumentDeps & { renders: () => number } {
        const deps = makeDeps();
        let renders = 0;
        const renderOp = deps.rasterizer.renderOp;
        return {
          ...deps,
          rasterizer: { ...deps.rasterizer, renderOp: (ctx, op, env) => (renders++, renderOp(ctx, op, env)) },
          surfaces: {
            ...deps.surfaces,
            copyRect: (s) => fakeSurface(1, 1, [...(s as unknown as FakeSurface).content]) as unknown as Surface,
            restoreRect: (target, saved) => {
              (target as unknown as FakeSurface).content.splice(0, Infinity, ...(saved as unknown as FakeSurface).content);
            },
          },
          renders: () => renders,
        };
      }

      it('restores and repaints the op alone while nothing later touches its layer', async () => {
        const deps = patchDeps();
        const doc = PaintDocument.blank(deps, 10, 10);
        const bottom = doc.layers[0]!.id;
        const add = c('alice00', { kind: 'add-layer', layer: 'layer00001', index: 1, name: '' });
        const a1 = c('alice00', onLayer('#00000a', 'layer00001'));
        const b1 = c('bob0000', onLayer('#00000c', bottom));
        const a2 = c('alice00', onLayer('#00000b', 'layer00001'));
        await doc.commit([add, a1, b1, a2]);
        expect(layerContent(doc, 'layer00001')).toEqual(['#00000a', '#00000b']);
        const bottomRevision = doc.layerRevision(bottom);
        const before = deps.renders();
        await doc.commit([c('alice00', { kind: 'undo', target: a2.id })]);
        await doc.commit([c('alice00', { kind: 'undo', target: a1.id })]);
        expect(layerContent(doc, 'layer00001')).toEqual([]);
        await doc.commit([c('alice00', { kind: 'redo', target: a1.id })]);
        await doc.commit([c('alice00', { kind: 'redo', target: a2.id })]);
        expect(layerContent(doc, 'layer00001')).toEqual(['#00000a', '#00000b']);
        expect(layerContent(doc, bottom)).toEqual(['#00000c']);
        expect(deps.renders() - before).toBe(2);
        expect(doc.layerRevision(bottom)).toBe(bottomRevision);
      });

      it('replays when a later op painted the same layer', async () => {
        const deps = patchDeps();
        const doc = PaintDocument.blank(deps, 10, 10);
        const add = c('alice00', { kind: 'add-layer', layer: 'layer00001', index: 1, name: '' });
        const a1 = c('alice00', onLayer('#00000a', 'layer00001'));
        await doc.commit([add, a1, c('bob0000', onLayer('#00000b', 'layer00001'))]);
        await doc.commit([c('alice00', { kind: 'undo', target: a1.id })]);
        expect(layerContent(doc, 'layer00001')).toEqual(['#00000b']);
        await doc.commit([c('alice00', { kind: 'redo', target: a1.id })]);
        expect(layerContent(doc, 'layer00001')).toEqual(['#00000a', '#00000b']);
      });
    });
  });
});
