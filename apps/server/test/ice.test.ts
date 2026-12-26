import { describe, expect, it } from 'vitest';
import { ConfigError, readIceConfig } from '../src/config.js';
import { buildIceServers, createTurnCredentials } from '../src/ice.js';

describe('TURN REST credentials', () => {
  it('matches a vector computed with openssl', () => {
    // printf '1700000000:abc123def456' | openssl dgst -sha1 -hmac 'north-secret' -binary | base64
    expect(createTurnCredentials('north-secret', 'abc123def456', 1_700_000_000)).toEqual({
      username: '1700000000:abc123def456',
      credential: 'AGZ838C+4drhHhgo1Kcj8MqvE8Y=',
    });
  });
});

describe('buildIceServers', () => {
  it('uses the default public STUN server when nothing is configured', () => {
    expect(buildIceServers(readIceConfig({}), 'abc123def456', 0)).toEqual([{ urls: ['stun:stun.l.google.com:19302'] }]);
  });

  it('issues short-lived HMAC credentials per peer with TURN_SECRET', () => {
    const config = readIceConfig({
      STUN_URLS: 'stun:a.example:3478, stun:b.example:3478',
      TURN_URLS: 'turn:turn.example:3478?transport=udp,turns:turn.example:5349',
      TURN_SECRET: 'north-secret',
      TURN_TTL: '600',
    });
    expect(buildIceServers(config, 'abc123def456', 1_699_999_400_500)).toEqual([
      { urls: ['stun:a.example:3478', 'stun:b.example:3478'] },
      {
        urls: ['turn:turn.example:3478?transport=udp', 'turns:turn.example:5349'],
        username: '1700000000:abc123def456',
        credential: 'AGZ838C+4drhHhgo1Kcj8MqvE8Y=',
      },
    ]);
  });

  it('passes static TURN credentials through and allows disabling STUN', () => {
    const config = readIceConfig({ STUN_URLS: '', TURN_URLS: 'turn:t.example', TURN_USERNAME: 'u', TURN_CREDENTIAL: 'p' });
    expect(buildIceServers(config, 'abc123def456', 0)).toEqual([{ urls: ['turn:t.example'], username: 'u', credential: 'p' }]);
  });

  it('rejects TURN without credentials and malformed urls', () => {
    expect(() => readIceConfig({ TURN_URLS: 'turn:t.example' })).toThrow(ConfigError);
    expect(() => readIceConfig({ STUN_URLS: 'http://nope' })).toThrow(ConfigError);
    expect(() => readIceConfig({ TURN_URLS: 'turn:t.example', TURN_SECRET: 's', TURN_TTL: 'soon' })).toThrow(ConfigError);
  });
});
