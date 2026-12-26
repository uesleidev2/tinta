import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createLogger } from '@tinta/shared';
import { ConfigError, loadConfig } from './config.js';
import { createTintaServer } from './server.js';

const log = createLogger('server');

/** Both src/index.ts (dev) and dist/index.js (bundle) sit one level below apps/server. */
const defaultStaticDir = fileURLToPath(new URL('../../desktop/dist', import.meta.url));

function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((info) => info.family === 'IPv4' && !info.internal)
    .map((info) => info.address);
}

function listeningUrls(host: string, port: number): string[] {
  const wildcard = host === '0.0.0.0' || host === '::';
  if (!wildcard) return [`http://${host.includes(':') ? `[${host}]` : host}:${port}`];
  return [`http://localhost:${port}`, ...lanAddresses().map((ip) => `http://${ip}:${port}`)];
}

async function main(): Promise<void> {
  const config = loadConfig(process.env, defaultStaticDir);
  const server = createTintaServer(config);
  const address = await server.listen();
  log.info(`Tinta server listening on ${listeningUrls(config.host, address.port).join(' , ')}`);
  if (config.staticDir === null) log.info('static hosting disabled');
  else if (existsSync(config.staticDir)) log.info(`serving web app from ${config.staticDir}`);
  else log.warn(`web app not found at ${config.staticDir}; run "npm run build -w @tinta/desktop" or set STATIC_DIR`);
  log.info(`ICE: ${config.ice.stunUrls.length} STUN url(s), TURN ${config.ice.turn ? config.ice.turn.auth.kind : 'off'}`);

  let closing = false;
  const shutdown = (signal: string): void => {
    if (closing) return;
    closing = true;
    log.info(`${signal} received, shutting down`);
    server.close().then(
      () => process.exit(0),
      (err: unknown) => {
        log.error('shutdown failed', err);
        process.exit(1);
      },
    );
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err: unknown) => {
  if (err instanceof ConfigError) log.error(`invalid configuration: ${err.message}`);
  else log.error('failed to start', err);
  process.exit(1);
});
