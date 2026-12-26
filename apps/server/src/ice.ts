import { createHmac } from 'node:crypto';
import type { IceServerConfig, PeerId } from '@tinta/shared';

export type TurnAuth =
  | { kind: 'secret'; secret: string; ttlSeconds: number }
  | { kind: 'static'; username: string; credential: string };

export interface IceConfig {
  stunUrls: string[];
  turn: { urls: string[]; auth: TurnAuth } | null;
}

export interface TurnCredentials {
  username: string;
  credential: string;
}

/** coturn `use-auth-secret` (TURN REST API): username = "<expiry>:<peerId>", credential = base64(HMAC-SHA1(secret, username)). */
export function createTurnCredentials(secret: string, peerId: PeerId, expiresAtSeconds: number): TurnCredentials {
  const username = `${expiresAtSeconds}:${peerId}`;
  const credential = createHmac('sha1', secret).update(username).digest('base64');
  return { username, credential };
}

export function buildIceServers(config: IceConfig, peerId: PeerId, nowMs: number): IceServerConfig[] {
  const servers: IceServerConfig[] = [];
  if (config.stunUrls.length > 0) servers.push({ urls: [...config.stunUrls] });
  const turn = config.turn;
  if (turn) {
    const { username, credential } =
      turn.auth.kind === 'secret'
        ? createTurnCredentials(turn.auth.secret, peerId, Math.floor(nowMs / 1000) + turn.auth.ttlSeconds)
        : turn.auth;
    servers.push({ urls: [...turn.urls], username, credential });
  }
  return servers;
}
