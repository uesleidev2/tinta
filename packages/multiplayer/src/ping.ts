import type { GuestMessage } from '@tinta/shared';

export type PingMessage = Extract<GuestMessage, { t: 'ping' }>;

const MAX_REPORTED_RTT_MS = 60_000;

export function reportedRtt(message: PingMessage): number | null {
  const value = message.rttMs;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_REPORTED_RTT_MS) return null;
  return Math.round(value);
}
