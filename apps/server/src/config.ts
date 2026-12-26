import type { LogLevel } from '@tinta/shared';
import type { IceConfig, TurnAuth } from './ice.js';
import type { RateLimit } from './rate-limit.js';

export interface ServerConfig {
  port: number;
  host: string;
  /** Directory with the built web app; null disables static hosting. */
  staticDir: string | null;
  /** Allowed Socket.IO CORS origins; true reflects any origin. */
  corsOrigin: true | string[];
  logLevel: LogLevel;
  ice: IceConfig;
  rooms: {
    /** How long a disconnected member (or the host) keeps its seat for room:resume. */
    graceMs: number;
    /** Rooms without any activity for this long are closed with reason "expired". */
    idleTimeoutMs: number;
    sweepIntervalMs: number;
  };
  limits: {
    maxRelayFrameBytes: number;
    /** Shared budget for signal + relay messages, per socket. */
    forwardRate: RateLimit;
    /** Budget for room:* requests, per socket. */
    requestRate: RateLimit;
  };
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

export type Env = Readonly<Record<string, string | undefined>>;

export const DEFAULT_PORT = 5174;
export const DEFAULT_STUN_URLS = ['stun:stun.l.google.com:19302'];
const ICE_URL_RE = /^(stun|stuns|turn|turns):\S+$/;
const LOG_LEVELS: readonly LogLevel[] = ['debug', 'info', 'warn', 'error'];

export function defaultConfig(staticDir: string | null): ServerConfig {
  return {
    port: DEFAULT_PORT,
    host: '0.0.0.0',
    staticDir,
    corsOrigin: true,
    logLevel: 'info',
    ice: { stunUrls: [...DEFAULT_STUN_URLS], turn: null },
    rooms: {
      graceMs: 30_000,
      idleTimeoutMs: 12 * 60 * 60 * 1000,
      sweepIntervalMs: 60_000,
    },
    limits: {
      maxRelayFrameBytes: 64 * 1024,
      forwardRate: { capacity: 400, refillPerSecond: 200 },
      requestRate: { capacity: 20, refillPerSecond: 2 },
    },
  };
}

/** Builds the config from environment variables. Throws ConfigError on invalid values. */
export function loadConfig(env: Env, defaultStaticDir: string | null): ServerConfig {
  const base = defaultConfig(defaultStaticDir);
  return {
    ...base,
    port: readInt(env, 'PORT', base.port, 0, 65535),
    host: readString(env, 'HOST') ?? base.host,
    staticDir: readString(env, 'STATIC_DIR') ?? base.staticDir,
    corsOrigin: readCorsOrigin(env),
    logLevel: readLogLevel(env, base.logLevel),
    ice: readIceConfig(env),
    rooms: {
      ...base.rooms,
      graceMs: readInt(env, 'GRACE_SECONDS', base.rooms.graceMs / 1000, 1, 3600) * 1000,
    },
  };
}

export function readIceConfig(env: Env): IceConfig {
  const stunUrls = env.STUN_URLS === undefined ? [...DEFAULT_STUN_URLS] : readUrlList(env, 'STUN_URLS');
  const turnUrls = readUrlList(env, 'TURN_URLS');
  if (turnUrls.length === 0) return { stunUrls, turn: null };
  return { stunUrls, turn: { urls: turnUrls, auth: readTurnAuth(env) } };
}

function readTurnAuth(env: Env): TurnAuth {
  const secret = readString(env, 'TURN_SECRET');
  if (secret) return { kind: 'secret', secret, ttlSeconds: readInt(env, 'TURN_TTL', 3600, 60, 7 * 24 * 3600) };
  const username = readString(env, 'TURN_USERNAME');
  const credential = readString(env, 'TURN_CREDENTIAL');
  if (username && credential) return { kind: 'static', username, credential };
  throw new ConfigError('TURN_URLS requires TURN_SECRET or both TURN_USERNAME and TURN_CREDENTIAL');
}

function readUrlList(env: Env, key: string): string[] {
  const urls = splitList(env[key]);
  for (const url of urls) {
    if (!ICE_URL_RE.test(url)) throw new ConfigError(`${key}: "${url}" is not a stun:, stuns:, turn: or turns: URL`);
  }
  return urls;
}

function readCorsOrigin(env: Env): true | string[] {
  const origins = splitList(env.CORS_ORIGIN);
  return origins.length === 0 || origins.includes('*') ? true : origins;
}

function readLogLevel(env: Env, fallback: LogLevel): LogLevel {
  const value = readString(env, 'LOG_LEVEL');
  if (value === undefined) return fallback;
  const level = LOG_LEVELS.find((l) => l === value);
  if (!level) throw new ConfigError(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}`);
  return level;
}

function readInt(env: Env, key: string, fallback: number, min: number, max: number): number {
  const raw = readString(env, key);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ConfigError(`${key} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function readString(env: Env, key: string): string | undefined {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

function splitList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}
