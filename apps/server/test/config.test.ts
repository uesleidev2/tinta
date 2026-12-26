import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.js';

describe('loadConfig', () => {
  it('applies defaults', () => {
    const config = loadConfig({}, '/srv/web');
    expect(config).toMatchObject({ port: 5174, host: '0.0.0.0', staticDir: '/srv/web', corsOrigin: true, logLevel: 'info' });
    expect(config.rooms.graceMs).toBe(30_000);
  });

  it('reads overrides from env', () => {
    const config = loadConfig(
      { PORT: '8080', HOST: '127.0.0.1', STATIC_DIR: '/tmp/web', CORS_ORIGIN: 'https://a.example, https://b.example', GRACE_SECONDS: '5', LOG_LEVEL: 'debug' },
      null,
    );
    expect(config).toMatchObject({
      port: 8080,
      host: '127.0.0.1',
      staticDir: '/tmp/web',
      corsOrigin: ['https://a.example', 'https://b.example'],
      logLevel: 'debug',
    });
    expect(config.rooms.graceMs).toBe(5000);
  });

  it('rejects invalid values', () => {
    expect(() => loadConfig({ PORT: 'eighty' }, null)).toThrow(ConfigError);
    expect(() => loadConfig({ PORT: '70000' }, null)).toThrow(ConfigError);
    expect(() => loadConfig({ LOG_LEVEL: 'loud' }, null)).toThrow(ConfigError);
  });
});
