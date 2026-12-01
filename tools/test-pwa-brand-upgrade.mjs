import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const root = fileURLToPath(new URL('../', import.meta.url));
const oldRef = process.argv[2] || '5c172231650e31c87a6d5017ba229011ec81e2cd';
const loadOld = path => execFileSync('git', ['show', `${oldRef}:${path}`], { cwd: root });
const [manifest, assets] = await Promise.all(['manifest.json', 'static/pwa-assets.json'].map(async path => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url)))));
const faviconPath = 'static/favicon.svg';
const maskablePaths = manifest.icons.filter(icon => icon.purpose === 'maskable').map(icon => icon.src);
assert.equal(maskablePaths.length, 2);
assert.ok(maskablePaths.every(path => assets.assets.includes(path)));
const files = ['service-worker.js', faviconPath, ...maskablePaths];
const current = new Map(await Promise.all(files.map(async path => [path, await readFile(new URL(`../${path}`, import.meta.url))])));
const previous = new Map(files.slice(0, 2).map(path => [path, loadOld(path)]));
const cacheName = sw => `fudoki-cache-${sw.toString().match(/const CACHE_VERSION = '([^']+)'/)[1]}`;
const oldCache = cacheName(previous.get('service-worker.js'));
const newCache = cacheName(current.get('service-worker.js'));
assert.notEqual(oldCache, newCache);
assert.equal(newCache, `fudoki-cache-${assets.version}`);
const sha = buffer => createHash('sha256').update(buffer).digest('hex');
assert.notEqual(sha(previous.get(faviconPath)), sha(current.get(faviconPath)));
let serveNew = false;
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname.slice(1);
  if (!path) return res.writeHead(200, { 'content-type': 'text/html' }).end('<title>PWA upgrade fixture</title><link rel="icon" href="data:,">');
  const body = (serveNew ? current : previous).get(path);
  if (!body) return res.writeHead(404).end();
  const type = path.endsWith('.js') ? 'text/javascript' : path.endsWith('.svg') ? 'image/svg+xml' : 'image/png';
  res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(req.method === 'HEAD' ? undefined : body);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', args: ['--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const origin = `http://127.0.0.1:${server.address().port}`;
  await page.goto(origin);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/service-worker.js');
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const browserHash = path => page.evaluate(async path => {
    const res = await fetch(`/${path}`);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${path}`);
    const digest = await crypto.subtle.digest('SHA-256', await res.arrayBuffer());
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }, path);
  assert.equal(await browserHash(faviconPath), sha(previous.get(faviconPath)));
  assert.ok(await page.evaluate(async name => !!(await (await caches.open(name)).match('/static/favicon.svg')), oldCache));
  await page.evaluate(async () => {
    const models = await caches.open('fudoki-bergamot-v1');
    await models.put('/static/libs/bergamot/assets/v1/fixture', new Response('already installed'));
    window.nextController = new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  });
  serveNew = true;
  await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });
  await page.evaluate(() => window.nextController);
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
  assert.equal(await page.evaluate(name => caches.has(name), oldCache), false, 'the previous cache was removed on activation');
  assert.equal(await browserHash(faviconPath), sha(current.get(faviconPath)));
  for (const path of maskablePaths) assert.equal(await browserHash(path), sha(current.get(path)));
  await context.setOffline(true);
  for (const path of [faviconPath, ...maskablePaths]) assert.equal(await browserHash(path), sha(current.get(path)));
  assert.equal(await page.evaluate(async () => (await fetch('/static/libs/bergamot/assets/v1/fixture')).text()), 'already installed');
  console.log(`PASS: real Chromium upgraded ${oldCache} → ${newCache}, served the new icons offline and retained the installed-model cache.`);
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
