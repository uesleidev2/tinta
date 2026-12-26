#!/usr/bin/env node
/*
 * Static (GitHub Pages) build of the app, and a local server that mimics Pages under a sub-path.
 *
 *   node scripts/pages.mjs build [--base /tinta/] [--out dist/pages]
 *   node scripts/pages.mjs serve [--base /tinta/] [--out dist/pages] [--port 4173]
 *
 * The build uses public MQTT brokers for multiplayer (VITE_SIGNALING=mqtt), so it needs no server of ours.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [command = 'build', ...rest] = process.argv.slice(2);
const flag = (name, fallback) => {
  const index = rest.indexOf(`--${name}`);
  return index !== -1 && rest[index + 1] ? rest[index + 1] : fallback;
};

function normalizeBase(raw) {
  const trimmed = String(raw ?? '').trim().replace(/^\/+|\/+$/g, '');
  return trimmed ? `/${trimmed}/` : '/';
}

const base = normalizeBase(flag('base', process.env.VITE_BASE ?? '/tinta/'));
const out = resolve(root, flag('out', 'dist/pages'));

function build() {
  const vite = join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  const result = spawnSync(process.execPath, [vite, 'build', '--outDir', out, '--emptyOutDir'], {
    cwd: join(root, 'apps', 'desktop'),
    stdio: 'inherit',
    env: { ...process.env, VITE_BASE: base, VITE_SIGNALING: process.env.VITE_SIGNALING ?? 'mqtt' },
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
  // Pages serves 404.html for unknown paths: the app itself, so mistyped or deep links still open it.
  copyFileSync(join(out, 'index.html'), join(out, '404.html'));
  writeFileSync(join(out, '.nojekyll'), '');
  console.log(`Pages build for base ${base} in ${out}`);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.map': 'application/json; charset=utf-8',
  '.onnx': 'application/octet-stream',
  '.woff2': 'font/woff2',
};

/** Serves the build like GitHub Pages: only under the base path, directory index, 404.html for misses. */
function serve() {
  if (!existsSync(join(out, 'index.html'))) {
    console.error(`No build in ${out}; run "node scripts/pages.mjs build" first.`);
    process.exit(1);
  }
  const port = Number(flag('port', process.env.PORT ?? '4173'));
  const send = (res, status, file) => {
    res.writeHead(status, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(readFileSync(file));
  };
  createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === base.slice(0, -1)) {
      res.writeHead(301, { Location: base + url.search });
      res.end();
      return;
    }
    if (!url.pathname.startsWith(base)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found (the app lives under ' + base + ')');
      return;
    }
    let file = normalize(join(out, decodeURIComponent(url.pathname.slice(base.length))));
    if (file !== out && !file.startsWith(out + sep)) {
      res.writeHead(403);
      res.end();
      return;
    }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (existsSync(file) && statSync(file).isFile()) send(res, 200, file);
    else send(res, 404, join(out, '404.html'));
  }).listen(port, '127.0.0.1', () => console.log(`Serving ${out} at http://127.0.0.1:${port}${base}`));
}

if (command === 'build') build();
else if (command === 'serve') serve();
else {
  console.error(`Unknown command "${command}" (use build or serve)`);
  process.exit(1);
}
