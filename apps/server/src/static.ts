import { createReadStream, type Stats } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { Logger } from '@tinta/shared';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
};

const IMMUTABLE = 'public, max-age=31536000, immutable';
const REVALIDATE = 'no-cache';

export type RequestHandler = (req: IncomingMessage, res: ServerResponse) => void;

export function contentTypeFor(filePath: string): string {
  return CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

/**
 * Serves the built web app. Unknown extension-less GET paths fall back to index.html (client-side routing);
 * anything resolving outside the root (including via symlinks) is a 404.
 */
export function createStaticHandler(rootDir: string | null, logger: Logger): RequestHandler {
  const log = logger.child('static');
  const root = rootDir === null ? null : path.resolve(rootDir);
  let realRoot: Promise<string | null> | null = null;
  let warnedMissing = false;
  const resolveRoot = (): Promise<string | null> => {
    if (root === null) return Promise.resolve(null);
    realRoot ??= realpath(root).catch((err: unknown) => {
      realRoot = null;
      if (!warnedMissing) log.warn(`static directory unavailable: ${root}`, String(err));
      warnedMissing = true;
      return null;
    });
    return realRoot;
  };

  return (req, res) => {
    serve(req, res).catch((err: unknown) => {
      log.error('static request failed', { url: req.url, err });
      if (!res.headersSent) sendText(res, 500, 'Internal Server Error');
      else res.destroy();
    });
  };

  async function serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      sendText(res, 405, 'Method Not Allowed');
      return;
    }
    const base = await resolveRoot();
    if (base === null) {
      sendText(res, 404, 'Web app not built');
      return;
    }
    const requestPath = decodePath(req.url ?? '/');
    if (requestPath === null) {
      sendText(res, 400, 'Bad Request');
      return;
    }
    const file = await findFile(base, requestPath);
    if (file) {
      sendFile(req, res, file.path, file.stats, requestPath.startsWith('/assets/') ? IMMUTABLE : REVALIDATE);
      return;
    }
    if (path.posix.extname(requestPath) === '') {
      const index = await findFile(base, '/index.html');
      if (index) {
        sendFile(req, res, index.path, index.stats, REVALIDATE);
        return;
      }
    }
    sendText(res, 404, 'Not Found');
  }
}

function decodePath(url: string): string | null {
  const pathname = url.split(/[?#]/, 1)[0] ?? '/';
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || !decoded.startsWith('/')) return null;
  return decoded;
}

async function findFile(root: string, requestPath: string): Promise<{ path: string; stats: Stats } | null> {
  const relative = requestPath.endsWith('/') ? requestPath + 'index.html' : requestPath;
  const candidate = path.resolve(root, '.' + path.posix.normalize(relative.replaceAll('\\', '/')));
  if (!isInside(root, candidate)) return null;
  let real: string;
  try {
    real = await realpath(candidate);
  } catch (err) {
    if (isMissing(err)) return null;
    throw err;
  }
  if (!isInside(root, real)) return null;
  const stats = await stat(real);
  return stats.isFile() ? { path: real, stats } : null;
}

function isInside(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function isMissing(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR' || code === 'EINVAL' || code === 'ENAMETOOLONG';
}

function sendFile(req: IncomingMessage, res: ServerResponse, filePath: string, stats: Stats, cacheControl: string): void {
  const etag = `W/"${stats.size.toString(16)}-${Math.floor(stats.mtimeMs).toString(16)}"`;
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('ETag', etag);
  res.setHeader('Last-Modified', stats.mtime.toUTCString());
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.headers['if-none-match'] === etag) {
    res.statusCode = 304;
    res.end();
    return;
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', contentTypeFor(filePath));
  res.setHeader('Content-Length', stats.size);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(filePath);
  stream.on('error', (err) => {
    res.destroy(err);
  });
  stream.pipe(res);
}

export function sendText(res: ServerResponse, status: number, body: string): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.end(body);
}
