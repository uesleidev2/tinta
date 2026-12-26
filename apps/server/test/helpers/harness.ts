import type { ServerToClientEvents, ClientToServerEvents } from '@tinta/shared';
import { io as connectClient, type Socket } from 'socket.io-client';
import { defaultConfig, type ServerConfig } from '../../src/config.js';
import { createTintaServer, type TintaServer } from '../../src/server.js';

export type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type Event = keyof ServerToClientEvents;
type Args<E extends Event> = Parameters<ServerToClientEvents[E]>;

export interface Harness {
  server: TintaServer;
  url: string;
  connect(): Promise<ClientSocket>;
  close(): Promise<void>;
}

export type ConfigOverrides = Partial<Omit<ServerConfig, 'rooms' | 'limits'>> & {
  rooms?: Partial<ServerConfig['rooms']>;
  limits?: Partial<ServerConfig['limits']>;
};

export async function startServer(overrides: ConfigOverrides = {}): Promise<Harness> {
  const base = defaultConfig(null);
  const config: ServerConfig = {
    ...base,
    port: 0,
    host: '127.0.0.1',
    logLevel: 'error',
    ...overrides,
    rooms: { ...base.rooms, graceMs: 300, ...overrides.rooms },
    limits: { ...base.limits, ...overrides.limits },
  };
  const server = createTintaServer(config);
  const address = await server.listen();
  const url = `http://127.0.0.1:${address.port}`;
  const clients: ClientSocket[] = [];
  return {
    server,
    url,
    connect: async () => {
      const socket: ClientSocket = connectClient(url, { transports: ['websocket'], forceNew: true, reconnection: false });
      clients.push(socket);
      await new Promise<void>((resolve, reject) => {
        socket.once('connect', () => resolve());
        socket.once('connect_error', reject);
      });
      return socket;
    },
    close: async () => {
      for (const c of clients) c.disconnect();
      await server.close();
    },
  };
}

/** Resolves with the arguments of the next `event` on `socket`. */
export function next<E extends Event>(socket: ClientSocket, event: E, timeoutMs = 2000): Promise<Args<E>> {
  return new Promise((resolve, reject) => {
    const handler = (...args: Args<E>): void => {
      clearTimeout(timer);
      resolve(args);
    };
    const listener = handler as unknown as ServerToClientEvents[E];
    const timer = setTimeout(() => {
      socket.off(event, listener as never);
      reject(new Error(`timed out waiting for ${event}`));
    }, timeoutMs);
    socket.once(event, listener as never);
  });
}

/** Records every `event` received on `socket` from now on. */
export function record<E extends Event>(socket: ClientSocket, event: E): Args<E>[] {
  const seen: Args<E>[] = [];
  const handler = (...args: Args<E>): void => {
    seen.push(args);
  };
  socket.on(event, handler as unknown as never);
  return seen;
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
