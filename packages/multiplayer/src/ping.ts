import type { GuestMessage } from '@tinta/shared';

/**
 * Local extension of the "ping" guest message: the guest reports its last measured RTT so the host can publish
 * it in the participants list (the contract's ping only lets the guest measure). Extra fields pass
 * parseGuestMessage untouched, so peers without the field stay compatible.
 */
export type PingMessage = Extract<GuestMessage, { t: 'ping' }> & { rttMs?: number | null };

const MAX_REPORTED_RTT_MS = 60_000;

export function reportedRtt(message: PingMessage): number | null {
  const value = message.rttMs;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_REPORTED_RTT_MS) return null;
  return Math.round(value);
}
