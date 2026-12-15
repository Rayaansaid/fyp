#!/usr/bin/env node
/**
 * Preview the production web build (dist/) locally: `npm run serve:web [-- --port 8090]`.
 *
 * Unlike a plain static server it behaves like the hosting the PWA needs:
 *  - any path without a file extension (/actions, /meeting/<id>) is answered with index.html, so
 *    deep links and reloads work in the single-page app;
 *  - sw.js and index.html are sent with `no-cache` so a new build is picked up straight away, while
 *    fingerprinted bundles under /_expo/ are cached for a year.
 * Service workers only run on https or localhost, so open it via http://localhost:<port>.
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist', import.meta.url));
const flag = process.argv.indexOf('--port');
const port = Number(flag > -1 ? process.argv[flag + 1] : process.env.PORT) || 8090;

if (!existsSync(join(dist, 'index.html'))) {
  console.error('serve-web: dist/index.html not found. Run `npm run build:web` first.');
  process.exit(1);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  let file = normalize(join(dist, path));
  if (!file.startsWith(dist + sep) && file !== dist) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) {
    if (extname(path)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
      return;
    }
    file = join(dist, 'index.html');
  }
  const name = file.slice(dist.length).replaceAll('\\', '/');
  const cache = name.startsWith('/_expo/') ? 'public, max-age=31536000, immutable' : 'no-cache';
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': cache });
  createReadStream(file).pipe(res);
}).listen(port, () => {
  console.log(`Minutely web build: http://localhost:${port}`);
});
