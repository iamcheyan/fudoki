import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8', '.png':'image/png', '.svg':'image/svg+xml', '.woff2':'font/woff2' };
const server = createServer(async (request, response) => {
  try {
    const path = resolve(root, `.${decodeURIComponent(new URL(request.url, 'http://localhost').pathname)}`);
    if (path !== root && !path.startsWith(root + sep)) throw new Error('outside root');
    // Always exercise a plain checkout, even if generated data is present locally.
    if (path.startsWith(resolve(root, 'extension/dictionary-data') + sep)) throw new Error('not shipped on the static site');
    const info = await stat(path), file = info.isDirectory() ? resolve(path, 'index.html') : path;
    const body = await readFile(file);
    response.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Content-Length': body.length });
    response.end(body);
  } catch { response.writeHead(404); response.end(); }
});
await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
const browser = await chromium.launch({ executablePath: process.argv[2] || '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  const context = await browser.newContext({ viewport: { width:390, height:844 } });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const errors = [], external = [];
  context.on('page', tab => tab.on('pageerror', error => errors.push(error.message)));
  context.on('request', request => {
    if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== origin) external.push(request.url());
  });
  const page = await context.newPage();
  await page.goto(`${origin}/app.html`);
  assert.equal(await page.locator('.product-links a').count(), 1);
  assert.equal(await page.locator('.product-links a').getAttribute('href'), 'app.html');
  assert.equal(await page.locator('a[href*="dictionary.html"]').count(), 0);
  await page.goto(`${origin}/account.html`);
  assert.equal(await page.locator('.product-links a').count(), 1);
  assert.equal(await page.locator('.product-links a').getAttribute('href'), 'app.html');
  assert.equal(await page.locator('a[href*="dictionary.html"]').count(), 0);
  await page.goto(`${origin}/app.html`);
  const dictionary = await context.newPage();
  await dictionary.goto(`${origin}/extension/dictionary.html`);
  dictionary.setDefaultTimeout(10000);
  await dictionary.locator('#coverage').getByText(/完全一致/).waitFor();
  const query = dictionary.getByRole('searchbox');
  const results = dictionary.locator('#results');
  await query.fill('食べる');
  await results.getByRole('heading', { name: '食べる', exact: true }).waitFor();
  await results.getByText('to eat', { exact: true }).waitFor();
  assert.equal(await dictionary.locator('[data-mode="en"]').isVisible(), false);
  assert.equal(await dictionary.locator('[data-mode="zh"]').isVisible(), false);
  await query.fill('ﾀﾍﾞﾙ');
  await query.press('Enter');
  await results.getByRole('heading', { name: '食べる', exact: true }).waitFor();
  await query.fill('ちゃーはん');
  await results.getByText('Chinese-style fried rice', { exact: true }).waitFor();
  await results.getByRole('heading', { name: '中文词源 · JMdict', exact: true }).waitFor();
  await results.getByText('chǎofàn', { exact: true }).waitFor();
  await query.fill('美し');
  await dictionary.locator('#status').getByText(/見つかりませんでした/).waitFor();
  assert.equal(await results.locator('li.result').count(), 0);
  assert.equal(await dictionary.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await dictionary.close();
  await page.locator('a.doc-item-main').first().click();
  await page.locator('#modeEditBtn').click({ force: true });
  const editor = page.locator('.CodeMirror');
  await editor.waitFor({ state: 'visible' });
  await editor.click();
  await page.keyboard.type('猫が好きです。');
  await page.locator('#modeAnalyzeBtn').click({ force: true });
  await page.locator('.token-pill').first().waitFor({ timeout: 15000 });
  await page.locator('.token-pill').filter({ hasText: '猫' }).first().click();
  await page.locator('.wordbook-save').waitFor({ timeout: 15000 });
  await page.locator('.wordbook-save').click();
  await page.waitForTimeout(1000);
  await page.getByText('単語帳に登録済み', { exact:true }).waitFor({ timeout:3000 });
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('fudoki:wordbook')));
  assert.equal(stored.words.length, 1);
  assert.ok(stored.words[0].entry[1].includes('猫'));
  // Download via the real settings UI, then visit a query and reading shard
  // not used online. This must work from the precache, not just HTTP or IDB.
  await page.locator('#settingsButton').click({ force: true });
  await page.evaluate(() => {
    window.offlinePack = new Promise(resolve => {
      navigator.serviceWorker.addEventListener('message', function done(event) {
        if (event.data?.type !== 'CACHE_COMPLETE') return;
        navigator.serviceWorker.removeEventListener('message', done);
        resolve(event.data);
      });
    });
  });
  await page.locator('#pwaInstallBtn').click();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 15000 });
  const pack = await page.evaluate(() => Promise.race([
    window.offlinePack, new Promise((_, reject) => setTimeout(() => reject(new Error('Offline pack timed out')), 45000))
  ]));
  assert.equal(pack.completed, pack.total);
  await new Promise(resolveClose => server.close(resolveClose));
  await context.setOffline(true);
  const offline = await context.newPage();
  const offlineRoute = new URL(`${origin}/extension/dictionary.html`);
  offlineRoute.searchParams.set('q', '泳ぐ');
  offlineRoute.searchParams.set('lang', 'en');
  const response = await offline.goto(offlineRoute.href);
  assert.equal(response.fromServiceWorker(), true);
  assert.equal(await offline.evaluate(() => navigator.onLine), false);
  const row = offline.locator('#results .result').filter({ has: offline.getByRole('heading', { name: '泳ぐ', exact: true }) });
  await row.getByText('to swim', { exact: true }).waitFor();
  await row.locator('[data-action="save"]').click();
  await row.getByText('登録済み', { exact: true }).waitFor();
  const book = await context.newPage();
  await book.goto(new URL('extension/dictionary.html#wordbook', page.url()).href);
  await book.getByRole('heading', { name:'単語帳', exact:true }).waitFor();
  await book.getByRole('heading', { name:'猫', exact:true }).waitFor();
  await book.getByRole('heading', { name:'泳ぐ', exact:true }).waitFor();
  assert.equal(await book.locator('#wordbook-view').isVisible(), true);
  assert.equal(await book.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map(node => node.id);
    return ids.length === new Set(ids).size;
  }), true);
  await book.locator('[data-view="review"]').click();
  await book.waitForURL(/#review$/);
  await book.locator('#show-answer').click();
  await book.locator('#review-answer').waitFor();
  await book.locator('[data-rating="good"]').click();
  await book.locator('#review-progress').getByText('2 / 2', { exact: true }).waitFor();
  await book.locator('#end-review').click();
  await book.waitForURL(/#wordbook$/);
  assert.equal(await book.locator('#due-words').textContent(), '1');
  assert.equal(await book.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  // Import and review a foreign sync file while the server is stopped.
  const delta = { schemaVersion:'1.6.4', exportedAt:Date.now(), since:0, tombstones:[],
    items:[{ word:'若葉', kana:'わかば', meaning:'嫩叶', sentence:'若葉が光る。', dueAt:1, tags:['春'] }] };
  const upload = data => book.locator('#import-book').setInputFiles({
    name:'sync.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(data))
  });
  const storage = () => book.evaluate(() => localStorage.getItem('fudoki:wordbook'));
  const before = await storage();
  await upload({ ...delta, items:[...delta.items, null] });
  await book.locator('#book-status').getByText(/形式/).waitFor();
  assert.equal(await storage(), before);
  await book.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException('quota', 'QuotaExceededError'); };
  });
  await upload(delta);
  await book.locator('#book-status').getByText(/空き容量/).waitFor();
  assert.equal(await storage(), before);
  assert.equal(await book.locator('#book-count').textContent(), '2');
  await book.reload();
  await book.locator('#book-count').getByText('2').waitFor();
  await upload(delta);
  await book.locator('#book-status').getByText(/^1 語を/).waitFor();
  await upload(delta);
  await book.locator('#book-status').getByText(/^0 語を/).waitFor();
  const exported = book.waitForEvent('download');
  await book.locator('#export-book').click();
  const backup = JSON.parse(await readFile(await (await exported).path(), 'utf8'));
  assert.equal(backup.words.length, 3);
  assert.equal(backup.words[2].note, '若葉が光る。');
  await book.reload();
  await book.locator('#start-review').click();
  await book.locator('#show-answer').click();
  await book.locator('#review-answer').getByText('嫩叶').waitFor();
  await book.locator('#review-answer').getByText('若葉が光る。').waitFor();
  assert.equal(await book.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  const sync = await context.newPage();
  const syncResponse = await sync.goto(`${origin}/sync.html`);
  assert.equal(syncResponse.fromServiceWorker(), true);
  await sync.locator('#repo').fill('fixture/articles');
  await sync.locator('#queue-save').click();
  await sync.locator('#queue-label').getByText(/fixture\/articles/).waitFor();
  await sync.reload();
  assert.equal(await sync.locator('#repo').inputValue(), 'fixture/articles');
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log('PWA PASS: offline dictionary, shared wordbook and persistent offline sync intent on mobile');
} finally {
  await browser.close();
  server.close();
}
