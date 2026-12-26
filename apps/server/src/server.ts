import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createLogger, setLogLevel, type Logger } from '@tinta/shared';
import { Server } from 'socket.io';
import type { ServerConfig } from './config.js';
import { systemScheduler, type Scheduler } from './rooms.js';
import { attachSignaling, type TintaIo } from './signaling.js';
import { createStaticHandler } from './static.js';

/** Room requests and SDP are small; this mostly bounds relay frames (plus JSON/packet overhead). */
const PACKET_OVERHEAD_BYTES = 16 * 1024;

export interface TintaServer {
  httpServer: HttpServer;
  io: TintaIo;
  listen(): Promise<AddressInfo>;
  close(): Promise<void>;
}

export interface TintaServerDeps {
  logger?: Logger;
  scheduler?: Scheduler;
}

export function createTintaServer(config: ServerConfig, deps: TintaServerDeps = {}): TintaServer {
  setLogLevel(config.logLevel);
  const log = deps.logger ?? createLogger('server');
  const scheduler = deps.scheduler ?? systemScheduler;
  const startedAt = scheduler.now();
  const serveStatic = createStaticHandler(config.staticDir, log);

  let roomCount = (): number => 0;
  const httpServer = createServer((req, res) => {
    const pathname = (req.url ?? '/').split('?', 1)[0];
    if (pathname === '/healthz') {
      const body = JSON.stringify({ ok: true, rooms: roomCount(), uptime: Math.floor((scheduler.now() - startedAt) / 1000) });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }
    serveStatic(req, res);
  });

  const io: TintaIo = new Server(httpServer, {
    cors: { origin: config.corsOrigin },
    maxHttpBufferSize: config.limits.maxRelayFrameBytes + PACKET_OVERHEAD_BYTES,
    serveClient: false,
  });
  const signaling = attachSignaling(io, { config, logger: log, scheduler });
  roomCount = () => signaling.registry.size;

  return {
    httpServer,
    io,
    listen: () =>
      new Promise<AddressInfo>((resolve, reject) => {
        const onError = (err: Error): void => reject(err);
        httpServer.once('error', onError);
        httpServer.listen(config.port, config.host, () => {
          httpServer.off('error', onError);
          const address = httpServer.address();
          if (address === null || typeof address === 'string') reject(new Error('server is not listening on TCP'));
          else resolve(address);
        });
      }),
    close: async () => {
      signaling.dispose();
      const closed = io.close();
      httpServer.closeAllConnections();
      await closed;
    },
  };
}
