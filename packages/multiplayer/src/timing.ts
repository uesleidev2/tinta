/** Every timeout and interval the sessions use. Tests shrink them through the internal options. */
export interface Timing {
  /** Socket.IO request acknowledgement timeout. */
  ackTimeoutMs: number;
  /** First signaling connection. */
  signalingConnectTimeoutMs: number;
  /** WebRTC DataChannel must open within this, otherwise the link fails (and the guest falls back to relay). */
  linkConnectTimeoutMs: number;
  /** After hello, the host's welcome must arrive within this. Generous because a full snapshot can be large. */
  welcomeTimeoutMs: number;
  /** Total time a join may take (link attempts + welcome). */
  joinTimeoutMs: number;
  /** How long a guest keeps retrying after losing the host. */
  reconnectWindowMs: number;
  reconnectBaseDelayMs: number;
  reconnectMaxDelayMs: number;
  pingIntervalMs: number;
  cursorIntervalMs: number;
  /** How long the host keeps a guest whose link dropped listed as a participant, waiting for it to reconnect. */
  guestGraceMs: number;
  /** How often the host rebroadcasts participants when only RTTs changed. */
  rttBroadcastIntervalMs: number;
}

export const DEFAULT_TIMING: Timing = {
  ackTimeoutMs: 10_000,
  signalingConnectTimeoutMs: 10_000,
  linkConnectTimeoutMs: 10_000,
  welcomeTimeoutMs: 30_000,
  joinTimeoutMs: 60_000,
  reconnectWindowMs: 45_000,
  reconnectBaseDelayMs: 1_000,
  reconnectMaxDelayMs: 10_000,
  pingIntervalMs: 2_000,
  cursorIntervalMs: 33,
  guestGraceMs: 50_000,
  rttBroadcastIntervalMs: 2_000,
};

export function resolveTiming(overrides: Partial<Timing> | undefined): Timing {
  return { ...DEFAULT_TIMING, ...overrides };
}
