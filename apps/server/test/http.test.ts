import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer, type Harness } from './helpers/harness.js';

interface RawResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** node:http instead of fetch so request paths are sent verbatim (fetch normalizes "..").  */
function get(url: string, rawPath: string, options: { method?: string; headers?: Record<string, string> } = {}): Promise<RawResponse> {
  const { hostname, port } = new URL(url);
  return new Promise((resolve, reject) => {
    const req = request({ hostname, port, path: rawPath, method: options.method ?? 'GET', headers: options.headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}

describe('http', () => {
  let dir: string;
  let harness: Harness;

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'tinta-static-'));
    const web = path.join(dir, 'web');
    await mkdir(path.join(web, 'assets'), { recursive: true });
    await writeFile(path.join(web, 'index.html'), '<!doctype html><title>Tinta</title>');
    await writeFile(path.join(web, 'assets', 'app-abc123.js'), 'console.log(1)');
    await writeFile(path.join(web, 'favicon.svg'), '<svg/>');
    await writeFile(path.join(dir, 'secret.txt'), 'top secret');
    harness = await startServer({ staticDir: web });
  });

  afterAll(async () => {
    await harness.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('reports health', async () => {
    const res = await get(harness.url, '/healthz');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(JSON.parse(res.body)).toMatchObject({ ok: true, rooms: 0 });
    expect(typeof JSON.parse(res.body).uptime).toBe('number');
  });

  it('serves index and files with content types and cache headers', async () => {
    const index = await get(harness.url, '/');
    expect(index.status).toBe(200);
    expect(index.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(index.headers['cache-control']).toBe('no-cache');
    expect(index.body).toContain('<title>Tinta</title>');

    const asset = await get(harness.url, '/assets/app-abc123.js?v=1');
    expect(asset.status).toBe(200);
    expect(asset.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(asset.body).toBe('console.log(1)');

    const icon = await get(harness.url, '/favicon.svg');
    expect(icon.headers['content-type']).toBe('image/svg+xml');
    expect(icon.headers['cache-control']).toBe('no-cache');

    const head = await get(harness.url, '/favicon.svg', { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(head.body).toBe('');
  });

  it('answers conditional requests with 304', async () => {
    const first = await get(harness.url, '/assets/app-abc123.js');
    const etag = first.headers.etag;
    expect(typeof etag).toBe('string');
    const second = await get(harness.url, '/assets/app-abc123.js', { headers: { 'If-None-Match': String(etag) } });
    expect(second.status).toBe(304);
  });

  it('falls back to index.html for client routes but not for missing files', async () => {
    const route = await get(harness.url, '/rooms/K7P4QX');
    expect(route.status).toBe(200);
    expect(route.body).toContain('<title>Tinta</title>');
    expect((await get(harness.url, '/missing.png')).status).toBe(404);
    expect((await get(harness.url, '/assets/missing.js')).status).toBe(404);
  });

  it('blocks path traversal', async () => {
    for (const p of ['/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/assets/..%2f..%2fsecret.txt', '/..%5csecret.txt']) {
      const res = await get(harness.url, p);
      expect(res.body, p).not.toContain('top secret');
      expect(res.status, p).toBe(404);
    }
    expect((await get(harness.url, '/%E0%A4%A')).status).toBe(400);
    expect((await get(harness.url, '/a%00b')).status).toBe(400);
  });

  it('rejects other methods', async () => {
    const res = await get(harness.url, '/', { method: 'POST' });
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe('GET, HEAD');
  });
});
