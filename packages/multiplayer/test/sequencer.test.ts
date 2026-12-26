import type { CommittedOp, DocumentOp, OpEnvelope } from '@tinta/shared';
import { describe, expect, it } from 'vitest';
import { Sequencer } from '../src/sequencer.js';

const ALICE = 'alice00000000001';
const BOB = 'bob0000000000001';
let n = 0;
const nextId = (): string => `op${(n++).toString().padStart(8, '0')}`;

const stroke = (): DocumentOp => ({ kind: 'stroke', tool: 'pencil', brush: 'brush', color: '#000000', size: 1, opacity: 1, seed: 1, points: [0, 0, 1, 1] });
const env = (author: string, op: DocumentOp = stroke(), id = nextId()): OpEnvelope => ({ id, author, op });

function setup(startSeq = 0, history: Array<{ id: string; author: string }> = [], extra: { hasAsset?: (id: string) => boolean } = {}) {
  const batches: CommittedOp[][] = [];
  const sequencer = new Sequencer({ startSeq, history, onCommit: (ops) => batches.push(ops), now: () => 1234, ...extra });
  return { sequencer, batches };
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('Sequencer', () => {
  it('assigns increasing seqs and batches commits per microtask', async () => {
    const { sequencer, batches } = setup();
    const a = env(ALICE);
    const b = env(BOB);
    expect(sequencer.submit(a, ALICE)).toMatchObject({ status: 'accepted', op: { seq: 1 } });
    expect(sequencer.submit(b, BOB)).toMatchObject({ status: 'accepted', op: { seq: 2 } });
    expect(batches).toHaveLength(0);
    await tick();
    expect(batches).toHaveLength(1);
    expect(batches[0]!.map((op) => [op.id, op.seq, op.time])).toEqual([
      [a.id, 1, 1234],
      [b.id, 2, 1234],
    ]);
    sequencer.submit(env(ALICE), ALICE);
    await tick();
    expect(batches[1]!.map((op) => op.seq)).toEqual([3]);
  });

  it('continues numbering from startSeq', async () => {
    const { sequencer, batches } = setup(41);
    sequencer.submit(env(ALICE), ALICE);
    await tick();
    expect(batches[0]![0]!.seq).toBe(42);
    expect(sequencer.seq).toBe(42);
  });

  it('forces the author to the submitting peer', async () => {
    const { sequencer, batches } = setup();
    sequencer.submit(env(BOB), ALICE);
    await tick();
    expect(batches[0]![0]!.author).toBe(ALICE);
  });

  it('ignores duplicates by op id, including ops from the initial history', () => {
    const existing = nextId();
    const { sequencer } = setup(5, [{ id: existing, author: ALICE }]);
    const a = env(ALICE);
    expect(sequencer.submit(a, ALICE).status).toBe('accepted');
    expect(sequencer.submit(a, ALICE)).toEqual({ status: 'duplicate', opId: a.id });
    expect(sequencer.submit(env(ALICE, stroke(), existing), ALICE).status).toBe('duplicate');
    expect(sequencer.seq).toBe(6);
  });

  it('rejects invalid envelopes', () => {
    const { sequencer } = setup();
    expect(sequencer.submit({ id: 'short', op: stroke() }, ALICE)).toEqual({ status: 'rejected', opId: 'short', reason: 'invalid-op' });
    expect(sequencer.submit(null, ALICE)).toEqual({ status: 'rejected', opId: null, reason: 'invalid-op' });
    const bad = env(ALICE, { kind: 'stroke', tool: 'pencil', brush: 'brush', color: 'red', size: 1, opacity: 1, seed: 1, points: [0, 0] } as DocumentOp);
    expect(sequencer.submit(bad, ALICE)).toMatchObject({ status: 'rejected', reason: 'invalid-op' });
    expect(sequencer.seq).toBe(0);
  });

  it('only lets authors undo/redo their own known ops', () => {
    const history = { id: nextId(), author: BOB };
    const { sequencer } = setup(1, [history]);
    const mine = env(ALICE);
    sequencer.submit(mine, ALICE);
    expect(sequencer.submit(env(ALICE, { kind: 'undo', target: mine.id }), ALICE).status).toBe('accepted');
    expect(sequencer.submit(env(ALICE, { kind: 'redo', target: mine.id }), ALICE).status).toBe('accepted');
    expect(sequencer.submit(env(ALICE, { kind: 'undo', target: history.id }), ALICE)).toMatchObject({ status: 'rejected', reason: 'not-owner' });
    expect(sequencer.submit(env(BOB, { kind: 'undo', target: mine.id }), BOB)).toMatchObject({ status: 'rejected', reason: 'not-owner' });
    expect(sequencer.submit(env(BOB, { kind: 'undo', target: history.id }), BOB).status).toBe('accepted');
    expect(sequencer.submit(env(ALICE, { kind: 'undo', target: 'missing0000' }), ALICE)).toMatchObject({ status: 'rejected', reason: 'unknown-target' });
  });

  it('forgets ids beyond the retained window', () => {
    const batches: CommittedOp[][] = [];
    const sequencer = new Sequencer({ startSeq: 0, history: [], onCommit: (ops) => batches.push(ops), retain: 2 });
    const first = env(ALICE);
    sequencer.submit(first, ALICE);
    sequencer.submit(env(ALICE), ALICE);
    sequencer.submit(env(ALICE), ALICE);
    expect(sequencer.submit(env(ALICE, { kind: 'undo', target: first.id }), ALICE)).toMatchObject({ reason: 'unknown-target' });
  });

  it('requires image assets to be known when a check is given', () => {
    const { sequencer } = setup(0, [], { hasAsset: (id) => id === 'asset000001' });
    const image = (asset: string): DocumentOp => ({ kind: 'image', asset, rect: { x: 0, y: 0, width: 1, height: 1 }, rotation: 0, flipX: false, flipY: false, transparentColor: null });
    expect(sequencer.submit(env(ALICE, image('asset000001')), ALICE).status).toBe('accepted');
    expect(sequencer.submit(env(ALICE, image('asset000002')), ALICE)).toMatchObject({ status: 'rejected', reason: 'unknown-asset' });
  });

  it('stops delivering after dispose', async () => {
    const { sequencer, batches } = setup();
    sequencer.submit(env(ALICE), ALICE);
    sequencer.dispose();
    await tick();
    expect(batches).toHaveLength(0);
  });
});
