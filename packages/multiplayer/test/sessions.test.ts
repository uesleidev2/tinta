import {
  createId,
  type Asset,
  type CommittedOp,
  type DocumentOp,
  type OpEnvelope,
  type PeerId,
  type SyncPayload,
} from '@tinta/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { SessionError } from '../src/errors.js';
import { startGuestSession } from '../src/guest-session.js';
import { startHostSession } from '../src/host-session.js';
import type { Timing } from '../src/timing.js';
import type { DocumentProvider, GuestSession, HostSession, Session, SessionCloseReason } from '../src/types.js';
import { FakeSignalingServer } from './helpers/fake-signaling.js';
import { MemoryNetwork } from './helpers/memory-network.js';

const TIMING: Partial<Timing> = {
  linkConnectTimeoutMs: 200,
  welcomeTimeoutMs: 500,
  joinTimeoutMs: 1500,
  reconnectWindowMs: 1500,
  reconnectBaseDelayMs: 10,
  reconnectMaxDelayMs: 40,
  pingIntervalMs: 30,
  cursorIntervalMs: 10,
  guestGraceMs: 1000,
  rttBroadcastIntervalMs: 30,
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('condition not met in time');
    await sleep(5);
  }
}

const stroke = (seed = 1): DocumentOp => ({ kind: 'stroke', tool: 'pencil', brush: 'brush', color: '#000000', size: 1, opacity: 1, seed, points: [0, 0, 1, 1] });
const envelope = (author: PeerId, op: DocumentOp = stroke()): OpEnvelope => ({ id: createId(), author, op });

/** The host app's document: applies commits and answers sync requests like the drawing engine would. */
class HostDoc {
  readonly docId = createId();
  readonly ops: CommittedOp[] = [];
  readonly assets = new Map<string, Asset>();
  syncDelayMs = 0;
  requests: Array<{ docId: string | null; lastSeq: number | null }> = [];

  readonly provider: DocumentProvider = {
    getSync: async (request) => {
      this.requests.push(request);
      const seq = this.ops.at(-1)?.seq ?? 0;
      const payload: SyncPayload =
        request.docId === this.docId && request.lastSeq !== null
          ? { type: 'incremental', docId: this.docId, ops: this.ops.filter((op) => op.seq > request.lastSeq!), assets: [] }
          : {
              type: 'full',
              snapshot: { docId: this.docId, seq, floor: { seq: 0, width: 4, height: 4, layers: [{ id: 'layer00001', name: '', visible: true, opacity: 1, image: '' }] }, history: [...this.ops], assets: [...this.assets.values()] },
            };
      if (this.syncDelayMs > 0) await sleep(this.syncDelayMs);
      return payload;
    },
    getAsset: (id) => this.assets.get(id) ?? null,
  };

  apply(ops: CommittedOp[]): void {
    this.ops.push(...ops);
  }
}

/** A guest app's document, built from the initial sync, later syncs and commits. */
class GuestDoc {
  ops: CommittedOp[] = [];

  constructor(session: GuestSession) {
    this.sync(session.initialSync);
    session.on('sync', (payload) => this.sync(payload));
    session.on('commit', (ops) => this.ops.push(...ops));
  }

  private sync(payload: SyncPayload): void {
    if (payload.type === 'full') this.ops = [...payload.snapshot.history];
    else this.ops.push(...payload.ops);
  }
}

const sessions: Session[] = [];

afterEach(() => {
  for (const session of sessions.splice(0)) session.leave();
});

async function setup() {
  const server = new FakeSignalingServer();
  const network = new MemoryNetwork();
  const hostDoc = new HostDoc();
  const hostId = createId();
  const host: HostSession = await startHostSession(
    { signalingUrl: '', name: 'Host', selfId: hostId, documentProvider: hostDoc.provider, startSeq: 0, history: [] },
    { signaling: server.client(), createTransport: () => network.hostTransport(hostId), timing: TIMING },
  );
  sessions.push(host);
  host.on('commit', (ops) => hostDoc.apply(ops));
  host.on('asset', (asset) => hostDoc.assets.set(asset.id, asset));

  const join = async (name: string, selfId = createId(), roomCode = host.inviteCode): Promise<GuestSession> => {
    const guest = await startGuestSession(
      { signalingUrl: '', name, selfId, roomCode },
      { signaling: server.client(), createTransport: ({ hostPeerId }) => network.guestTransport(selfId, hostPeerId), timing: TIMING },
    );
    sessions.push(guest);
    return guest;
  };

  return { server, network, host, hostId, hostDoc, join };
}

function closedReason(session: Session): { reason: SessionCloseReason | null } {
  const box: { reason: SessionCloseReason | null } = { reason: null };
  session.on('closed', (reason) => {
    box.reason = reason;
  });
  return box;
}

describe('host + guest sessions', () => {
  it('joins with a full sync, participants and state ready at resolution', async () => {
    const { host, hostId, hostDoc, join } = await setup();
    host.submit(envelope(hostId));
    host.submit(envelope(hostId));
    await waitFor(() => hostDoc.ops.length === 2);

    const guest = await join('Ana');
    expect(guest.initialSync.type).toBe('full');
    if (guest.initialSync.type === 'full') expect(guest.initialSync.snapshot.history.map((op) => op.seq)).toEqual([1, 2]);
    expect(guest.getState()).toMatchObject({ role: 'guest', status: 'connected', roomCode: host.inviteCode, link: 'direct', hostOnline: true });
    const participants = guest.getParticipants();
    expect(participants.map((p) => [p.role, p.name])).toEqual([
      ['host', 'Host'],
      ['guest', 'Ana'],
    ]);
    expect(participants[0]!.color).not.toBe(participants[1]!.color);

    const syncs: SyncPayload[] = [];
    guest.on('sync', (payload) => syncs.push(payload));
    await waitFor(() => host.getParticipants().length === 2);
    await sleep(50);
    expect(syncs).toHaveLength(0);
  });

  it('delivers commits that arrive with the welcome only after resolution', async () => {
    const { host, hostId, hostDoc, join } = await setup();
    hostDoc.syncDelayMs = 30;
    const joining = join('Ana');
    await waitFor(() => hostDoc.requests.length === 1);
    const op = envelope(hostId);
    host.submit(op);
    const guest = await joining;
    expect(guest.initialSync).toMatchObject({ type: 'full', snapshot: { seq: 0 } });
    const received: CommittedOp[] = [];
    guest.on('commit', (ops) => received.push(...ops));
    await waitFor(() => received.length === 1);
    expect(received[0]).toMatchObject({ id: op.id, seq: 1 });
  });

  it('gives every peer the same order for concurrent submissions', async () => {
    const { host, hostId, hostDoc, join } = await setup();
    const a = await join('Ana');
    const b = await join('Bia');
    const docA = new GuestDoc(a);
    const docB = new GuestDoc(b);
    for (let i = 0; i < 10; i++) {
      a.submit(envelope(a.getState().selfId, stroke(i)));
      b.submit(envelope(b.getState().selfId, stroke(100 + i)));
      if (i % 3 === 0) host.submit(envelope(hostId, stroke(200 + i)));
    }
    await waitFor(() => hostDoc.ops.length === 24 && docA.ops.length === 24 && docB.ops.length === 24);
    const order = hostDoc.ops.map((op) => op.id);
    expect(docA.ops.map((op) => op.id)).toEqual(order);
    expect(docB.ops.map((op) => op.id)).toEqual(order);
    expect(hostDoc.ops.map((op) => op.seq)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
  });

  it('fans previews and cursors out to others but not back to the sender', async () => {
    const { host, hostId, join } = await setup();
    const a = await join('Ana');
    const b = await join('Bia');
    const aId = a.getState().selfId;
    const seen = { host: [] as string[], a: [] as string[], b: [] as string[] };
    host.on('preview', (author, preview) => seen.host.push(`preview:${author}:${preview.type}`));
    host.on('cursor', (author) => seen.host.push(`cursor:${author}`));
    a.on('preview', (author) => seen.a.push(`preview:${author}`));
    a.on('cursor', (author) => seen.a.push(`cursor:${author}`));
    b.on('preview', (author) => seen.b.push(`preview:${author}`));
    b.on('cursor', (author) => seen.b.push(`cursor:${author}`));

    a.sendPreview({ type: 'end', id: createId() });
    a.sendCursor({ x: 1, y: 2, visible: true });
    host.sendCursor({ x: 3, y: 4, visible: true });
    await waitFor(() => seen.b.length === 3 && seen.host.length === 2);
    await sleep(30);
    expect(seen.host).toEqual([`preview:${aId}:end`, `cursor:${aId}`]);
    expect(seen.b.sort()).toEqual([`cursor:${aId}`, `cursor:${hostId}`, `preview:${aId}`].sort());
    expect(seen.a).toEqual([`cursor:${hostId}`]);
  });

  it('throttles cursors, latest value wins', async () => {
    const { host, join } = await setup();
    const a = await join('Ana');
    const xs: number[] = [];
    host.on('cursor', (_author, cursor) => xs.push(cursor.x));
    for (let x = 0; x < 20; x++) a.sendCursor({ x, y: 0, visible: true });
    await waitFor(() => xs.includes(19));
    expect(xs.length).toBeLessThan(5);
    expect(xs[0]).toBe(0);
  });

  it('stamps cursors with an increasing seq and the sample time', async () => {
    const { host, join } = await setup();
    const a = await join('Ana');
    const got: Array<{ seq?: number; t?: number }> = [];
    host.on('cursor', (_author, cursor) => got.push(cursor));
    a.sendCursor({ x: 1, y: 1, visible: true });
    await sleep(25);
    a.sendCursor({ x: 2, y: 2, visible: true });
    await waitFor(() => got.length === 2);
    expect(got[1]!.seq!).toBeGreaterThan(got[0]!.seq!);
    expect(typeof got[0]!.t).toBe('number');
  });

  it('delivers chat to everyone once, with host-stamped author, name and color', async () => {
    const { host, hostId, join } = await setup();
    const a = await join('Ana');
    const b = await join('Bia');
    const aId = a.getState().selfId;
    const seen = { host: [] as string[], a: [] as string[], b: [] as string[] };
    host.on('chat', (m, replay) => seen.host.push(`${m.name}:${m.text}:${replay}`));
    a.on('chat', (m, replay) => seen.a.push(`${m.name}:${m.text}:${replay}`));
    b.on('chat', (m, replay) => seen.b.push(`${m.name}:${m.text}:${replay}`));

    const mine = a.sendChat('  oi\u0007 pessoal  ');
    expect(mine?.text).toBe('oi pessoal');
    expect(mine?.author).toBe(aId);
    expect(host.sendChat('   ')).toBeNull();
    await waitFor(() => seen.b.length === 1 && seen.host.length === 1);
    host.sendChat('bem-vinda');
    await waitFor(() => seen.a.length === 2 && seen.b.length === 2);
    await sleep(30);
    expect(seen.a).toEqual(['Ana:oi pessoal:false', 'Host:bem-vinda:false']);
    expect(seen.b).toEqual(['Ana:oi pessoal:false', 'Host:bem-vinda:false']);
    expect(seen.host).toEqual(['Ana:oi pessoal:false', 'Host:bem-vinda:false']);

    const colors = new Map(host.getParticipants().map((p) => [p.peerId, p.color]));
    const fromHost: string[] = [];
    b.on('chat', (m) => fromHost.push(`${m.author === hostId}:${m.color === colors.get(hostId)}`));
    host.sendChat('cor');
    await waitFor(() => fromHost.length === 1);
    expect(fromHost).toEqual(['true:true']);
  });

  it('replays recent chat to late joiners, marked as replay', async () => {
    const { host, join } = await setup();
    const a = await join('Ana');
    const atHost: string[] = [];
    host.on('chat', (m) => atHost.push(m.text));
    a.sendChat('primeira');
    await waitFor(() => atHost.length === 1);
    host.sendChat('segunda');
    const late = await join('Caio');
    const got: string[] = [];
    late.on('chat', (m, replay) => got.push(`${m.text}:${replay}`));
    await waitFor(() => got.length === 2);
    late.sendChat('cheguei');
    await sleep(30);
    expect(got).toEqual(['primeira:true', 'segunda:true', 'cheguei:false']);
  });

  it('forwards an asset before the commit that uses it, and rejects unknown assets', async () => {
    const { host, hostDoc, join } = await setup();
    const a = await join('Ana');
    const b = await join('Bia');
    const events: string[] = [];
    b.on('asset', (asset) => events.push(`asset:${asset.id}`));
    b.on('commit', (ops) => events.push(...ops.map((op) => `commit:${op.op.kind}`)));
    const rejects: string[] = [];
    a.on('reject', (_id, reason) => rejects.push(reason));
    const asset: Asset = { id: createId(), mime: 'image/png', width: 1, height: 1, data: 'AAAA' };
    const image = (assetId: string): DocumentOp => ({ kind: 'image', asset: assetId, rect: { x: 0, y: 0, width: 1, height: 1 }, rotation: 0, flipX: false, flipY: false, transparentColor: null });
    a.shareAsset(asset);
    a.submit(envelope(a.getState().selfId, image(asset.id)));
    a.submit(envelope(a.getState().selfId, image(createId())));
    await waitFor(() => events.length === 2 && rejects.length === 1);
    expect(events).toEqual([`asset:${asset.id}`, 'commit:image']);
    expect(rejects).toEqual(['unknown-asset']);
    expect(hostDoc.assets.has(asset.id)).toBe(true);
    const own: string[] = [];
    a.on('asset', (x) => own.push(x.id));
    await sleep(30);
    expect(own).toEqual([]);
    expect(host.getParticipants()).toHaveLength(3);
  });

  it('rejects undo of another author\'s op', async () => {
    const { host, hostId, hostDoc, join } = await setup();
    const a = await join('Ana');
    const hostOp = envelope(hostId);
    host.submit(hostOp);
    await waitFor(() => hostDoc.ops.length === 1);
    const rejected: Array<[string, string]> = [];
    a.on('reject', (id, reason) => rejected.push([id, reason]));
    const undo = envelope(a.getState().selfId, { kind: 'undo', target: hostOp.id });
    a.submit(undo);
    await waitFor(() => rejected.length === 1);
    expect(rejected[0]).toEqual([undo.id, 'not-owner']);
  });

  it('reconnects with an incremental sync and resubmits unacknowledged ops once', async () => {
    const { network, hostDoc, join } = await setup();
    const a = await join('Ana');
    const aId = a.getState().selfId;
    const doc = new GuestDoc(a);
    const states: string[] = [];
    a.on('state', (s) => {
      if (states.at(-1) !== s.status) states.push(s.status);
    });
    const syncs: SyncPayload[] = [];
    a.on('sync', (payload) => syncs.push(payload));

    const first = envelope(aId);
    a.submit(first);
    await waitFor(() => doc.ops.length === 1);

    network.link(aId).guest.pauseIncoming();
    const missed = envelope(aId);
    a.submit(missed);
    await waitFor(() => hostDoc.ops.length === 2);
    network.drop(aId);
    await waitFor(() => a.getState().status === 'reconnecting');
    const offline = envelope(aId);
    a.submit(offline);

    await waitFor(() => a.getState().status === 'connected' && hostDoc.ops.length === 3 && doc.ops.length === 3);
    await sleep(50);
    expect(states).toEqual(['reconnecting', 'connected']);
    expect(syncs).toHaveLength(1);
    expect(syncs[0]).toMatchObject({ type: 'incremental', docId: hostDoc.docId });
    expect(hostDoc.requests.at(-1)).toEqual({ docId: hostDoc.docId, lastSeq: 1 });
    expect(hostDoc.ops.map((op) => op.id)).toEqual([first.id, missed.id, offline.id]);
    expect(doc.ops.map((op) => op.id)).toEqual([first.id, missed.id, offline.id]);
  });

  it('resyncs when a commit gap is detected', async () => {
    const { host, hostId, network, hostDoc, join } = await setup();
    const a = await join('Ana');
    const aId = a.getState().selfId;
    const doc = new GuestDoc(a);
    host.submit(envelope(hostId));
    await waitFor(() => doc.ops.length === 1);
    const link = network.link(aId);
    const guestEnd = link.guest as unknown as { receiveFrame(frame: string): void };
    const original = guestEnd.receiveFrame.bind(link.guest);
    let dropNext = true;
    guestEnd.receiveFrame = (frame: string) => {
      if (dropNext && frame.includes('"commit"')) {
        dropNext = false;
        return;
      }
      original(frame);
    };
    host.submit(envelope(hostId));
    await sleep(10);
    host.submit(envelope(hostId));
    await waitFor(() => doc.ops.length === 3);
    expect(doc.ops.map((op) => op.seq)).toEqual([1, 2, 3]);
    expect(hostDoc.requests.at(-1)).toEqual({ docId: hostDoc.docId, lastSeq: 1 });
  });

  it('closes guests with "host-left" when the host leaves', async () => {
    const { host, join } = await setup();
    const a = await join('Ana');
    const b = await join('Bia');
    const ra = closedReason(a);
    const rb = closedReason(b);
    const rh = closedReason(host);
    host.leave();
    await waitFor(() => ra.reason !== null && rb.reason !== null);
    expect([ra.reason, rb.reason, rh.reason]).toEqual(['host-left', 'host-left', 'left']);
    expect(a.getState().status).toBe('closed');
  });

  it('kicks a guest and removes it from participants', async () => {
    const { host, join } = await setup();
    const a = await join('Ana');
    const b = await join('Bia');
    const ra = closedReason(a);
    await waitFor(() => b.getParticipants().length === 3);
    host.kick(a.getState().selfId);
    await waitFor(() => ra.reason !== null && b.getParticipants().length === 2);
    expect(ra.reason).toBe('kicked');
    expect(host.getParticipants().map((p) => p.name)).toEqual(['Host', 'Bia']);
  });

  it('removes a guest that leaves', async () => {
    const { host, join } = await setup();
    const a = await join('Ana');
    await waitFor(() => host.getParticipants().length === 2);
    a.leave();
    await waitFor(() => host.getParticipants().length === 1);
  });

  it('gives up with "connection-lost" when the host stays unreachable', async () => {
    const { network, join } = await setup();
    const a = await join('Ana');
    const aId = a.getState().selfId;
    const r = closedReason(a);
    network.block(aId);
    network.drop(aId);
    await waitFor(() => r.reason !== null, 3000);
    expect(r.reason).toBe('connection-lost');
  });

  it('reports RTT for guests in participants', async () => {
    const { host, join } = await setup();
    const a = await join('Ana');
    await waitFor(() => a.getState().rttMs !== null);
    await waitFor(() => host.getParticipants()[1]?.rttMs !== null);
    expect(a.getParticipants().length).toBe(2);
  });

  it('rejects joins with typed errors', async () => {
    const { join, network, server } = await setup();
    await expect(join('Ana', createId(), 'ZZZZZZ')).rejects.toMatchObject({ code: 'not-found' });
    const blocked = createId();
    network.block(blocked);
    const error = await join('Bia', blocked).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SessionError);
    expect((error as SessionError).code).toBe('connection-failed');
    server.unreachable = true;
    await expect(join('Caio')).rejects.toMatchObject({ code: 'connection-failed' });
  });
});
