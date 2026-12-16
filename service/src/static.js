// Serves Weeklight Present (the ../present folder) at /present/, on the same address as the API,
// so the presenter can be opened from any computer in a browser.
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { redirect, sendHtml } from './http.js';

const DEFAULT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../present');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

export async function servePresent(config, req, res, url) {
  if (url.pathname === '/present') return redirect(res, '/present/');
  const root = config.presentDir || DEFAULT_DIR;
  let relative;
  try {
    relative = decodeURIComponent(url.pathname.slice('/present/'.length)) || 'index.html';
  } catch {
    return sendHtml(res, 400, 'Bad path');
  }
  const file = normalize(join(root, relative));
  if (!file.startsWith(root + sep) || relative.split('/').some((part) => part.startsWith('.'))) return sendHtml(res, 404, 'Not found');
  const type = TYPES[extname(file).toLowerCase()];
  try {
    if (!type || !(await stat(file)).isFile()) throw new Error('missing');
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      // Slides can show pictures the operator picks (stored as data: URLs); everything else is this site.
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    sendHtml(res, 404, 'Not found');
  }
}
