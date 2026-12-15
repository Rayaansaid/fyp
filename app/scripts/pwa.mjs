#!/usr/bin/env node
/**
 * Post-build step for the web app (`npm run build:web` runs `expo export -p web` first).
 *
 * Turns the exported single-page app in dist/ into an installable, offline-capable PWA:
 *  1. checks that the web manifest and every icon it lists were copied from public/;
 *  2. writes dist/sw.js from scripts/sw.js, filling in the app-shell files to precache and a build
 *     id derived from their contents (a new build gets a new cache and the old one is deleted);
 *  3. adds the service-worker registration to dist/index.html. Only the production build registers
 *     a service worker, so `expo start` never serves stale cached code during development.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

function fail(message) {
  console.error(`pwa: ${message}`);
  process.exit(1);
}

if (!existsSync(join(dist, 'index.html'))) fail('dist/index.html not found. Run `npx expo export -p web` first.');

// 1. Manifest and icons -------------------------------------------------------------------------
const manifestPath = join(dist, 'manifest.json');
if (!existsSync(manifestPath)) fail('dist/manifest.json missing (expected it to be copied from public/).');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
for (const key of ['name', 'short_name', 'start_url', 'display', 'icons']) {
  if (!manifest[key]) fail(`manifest.json has no "${key}".`);
}
for (const icon of manifest.icons) {
  if (!existsSync(join(dist, icon.src))) fail(`manifest icon ${icon.src} is missing from dist/.`);
}
if (!manifest.icons.some((i) => i.sizes === '512x512') || !manifest.icons.some((i) => i.sizes === '192x192')) {
  fail('manifest needs 192x192 and 512x512 icons to be installable.');
}

// 2. Service worker -------------------------------------------------------------------------------
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const SHELL_FILE = /^(index\.html|manifest\.json|favicon\.ico|icons\/.+\.png|_expo\/static\/(js|css)\/.+\.(js|css)|assets\/.+\.(ttf|otf|woff2?|png))$/;
const files = walk(dist)
  .map((f) => relative(dist, f).split(sep).join('/'))
  .filter((f) => SHELL_FILE.test(f) && !f.endsWith('.map'))
  .sort();

const hash = createHash('sha256');
let bytes = 0;
for (const f of files) {
  const content = readFileSync(join(dist, f));
  bytes += content.length;
  hash.update(f).update(content);
}
const buildId = hash.digest('hex').slice(0, 12);
const precache = files.map((f) => encodeURI(`/${f}`));

const template = readFileSync(join(root, 'scripts', 'sw.js'), 'utf8');
const sw = template.replace("'__BUILD_ID__'", JSON.stringify(buildId)).replace("'__PRECACHE__'", JSON.stringify(precache, null, 2));
writeFileSync(join(dist, 'sw.js'), sw);

// 3. Registration ----------------------------------------------------------------------------------
const indexPath = join(dist, 'index.html');
let html = readFileSync(indexPath, 'utf8');
if (!html.includes('serviceWorker.register')) {
  const registration = `<script>
      if ('serviceWorker' in navigator) {
        window.addEventListener('load', function () {
          navigator.serviceWorker.register('/sw.js').catch(function (err) {
            console.warn('Minutely: service worker registration failed', err);
          });
        });
      }
    </script>
  </head>`;
  html = html.replace('</head>', registration);
  writeFileSync(indexPath, html);
}

const kb = (n) => `${Math.round(n / 1024)} KB`;
console.log(`pwa: manifest OK (${manifest.icons.length} icons)`);
console.log(`pwa: dist/sw.js written, build ${buildId}, ${files.length} files precached (${kb(bytes)})`);
console.log('pwa: service worker registration added to dist/index.html');
console.log('pwa: preview with `npm run serve:web`, then open http://localhost:8090');
