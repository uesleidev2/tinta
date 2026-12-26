import type { SignalingErrorCode } from '@tinta/shared';

export type SessionErrorCode = SignalingErrorCode | 'connection-failed' | 'timeout';

/** Rejection reason of createHostSession / createGuestSession / peekRoom. */
export class SessionError extends Error {
  override readonly name = 'SessionError';

  constructor(
    readonly code: SessionErrorCode,
    message?: string,
  ) {
    super(message ?? code);
  }
}
