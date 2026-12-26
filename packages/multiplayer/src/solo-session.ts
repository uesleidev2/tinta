import { createLogger } from '@tinta/shared';
import { Emitter } from './emitter.js';
import { Sequencer } from './sequencer.js';
import type { Session, SessionEvents, SessionState, SoloSessionOptions } from './types.js';

/**
 * Local-only session: ops go through the same sequencer as a host so drawing always flows submit -> commit.
 * Status stays "idle" (no network); participants are empty.
 */
export function createSoloSession(options: SoloSessionOptions): Session {
  const log = createLogger('multiplayer:solo');
  const events = new Emitter<SessionEvents>(log);
  let closed = false;
  const state: SessionState = {
    role: 'solo',
    status: 'idle',
    roomCode: null,
    selfId: options.selfId,
    link: 'local',
    hostOnline: true,
    rttMs: null,
  };
  const sequencer = new Sequencer({
    startSeq: options.startSeq,
    history: options.history,
    onCommit: (ops) => events.emit('commit', ops),
  });

  return {
    role: 'solo',
    getState: () => ({ ...state }),
    getParticipants: () => [],
    on: (event, listener) => events.on(event, listener),
    submit(envelope) {
      if (closed) return;
      const result = sequencer.submit(envelope, options.selfId);
      if (result.status === 'rejected') {
        log.warn('op rejected', result.reason);
        if (result.opId) events.emit('reject', result.opId, result.reason);
      }
    },
    shareAsset() {},
    sendPreview() {},
    sendCursor() {},
    sendChat: () => null,
    kick() {},
    leave() {
      if (closed) return;
      closed = true;
      sequencer.dispose();
      state.status = 'closed';
      events.emit('state', { ...state });
      events.emit('closed', 'left');
      events.clear();
    },
  };
}
