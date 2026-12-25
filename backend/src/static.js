// Serves the built front end (the /frontend/dist folder) so one server does everything.
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from './http.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

export function createStaticHandler(rootDir) {
  const root = path.resolve(rootDir);

  return async function serveStatic(req, res, pathname) {
    let relative;
    try {
      relative = decodeURIComponent(pathname);
    } catch {
      throw new HttpError(400, 'Bad request');
    }
    if (relative.includes('\0')) throw new HttpError(400, 'Bad request');
    if (relative.endsWith('/')) relative += 'index.html';

    // Security: never allow "../" tricks to escape the front-end folder.
    const filePath = path.join(root, relative);
    if (filePath !== root && !filePath.startsWith(root + path.sep)) throw new HttpError(403, 'Forbidden');

    let info;
    try {
      info = await stat(filePath);
    } catch {
      throw new HttpError(404, 'Not found');
    }
    if (!info.isFile()) throw new HttpError(404, 'Not found');

    const ext = path.extname(filePath).toLowerCase();
    const body = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': body.length,
      // Built assets have hashed names, so they can be cached; pages must always be fresh.
      'Cache-Control': relative.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
}
