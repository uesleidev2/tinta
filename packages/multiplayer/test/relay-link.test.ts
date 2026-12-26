import { createLogger, type PeerMessage } from '@tinta/shared';
import { describe, expect, it } from 'vitest';
import { createRelayLink } from '../src/relay-link.js';

const log = createLogger('test:relay');
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('relay link', () => {
  it('paces frames under the budget, keeps order and reassembles on the other side', async () => {
    const frames: string[] = [];
    const sender = createRelayLink({ sendFrame: (f) => frames.push(f), log, pacing: { burst: 5, framesPerSecond: 200 } });
    const receiver = createRelayLink({ sendFrame: () => {}, log });
    const got: unknown[] = [];
    receiver.onMessage((m) => got.push(m));

    const big = { t: 'commit', ops: [], pad: 'z'.repeat(48 * 1024 * 12) } as unknown as PeerMessage;
    sender.send(big, true);
    sender.send({ t: 'ping', nonce: 1, sentAt: 0 }, false);
    sender.send({ t: 'pong', nonce: 2, sentAt: 0 }, true);
    expect(frames.length).toBe(5);
    const start = Date.now();
    while (frames.length < 14 && Date.now() - start < 2000) await sleep(5);
    expect(frames.length).toBe(14);
    for (const frame of frames) expect(frame.length).toBeLessThanOrEqual(48 * 1024);
    for (const frame of frames) receiver.handleFrame(frame);
    expect(got).toEqual([big, { t: 'pong', nonce: 2, sentAt: 0 }]);
  });

  it('stops sending once closed', async () => {
    const frames: string[] = [];
    const link = createRelayLink({ sendFrame: (f) => frames.push(f), log, pacing: { burst: 1, framesPerSecond: 100 } });
    link.send({ t: 'ping', nonce: 1, sentAt: 0 }, true);
    link.send({ t: 'ping', nonce: 2, sentAt: 0 }, true);
    link.close();
    await sleep(40);
    expect(frames).toHaveLength(1);
    expect(link.state).toBe('closed');
  });
});
