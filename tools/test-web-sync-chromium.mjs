import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { decodeText, syncFile, unseal } from '../extension/sync-core.mjs';

const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const assets = new Set([
  '/sync.html', '/static/theme-bootstrap.js', '/static/design-tokens.css', '/static/favicon.svg',
  '/static/product-nav.css', '/static/site-page.css', '/static/site-bar.js', '/static/logo.svg',
  '/extension/extension-ui.css', '/extension/backup.css', '/extension/sync-core.mjs', '/extension/sync-queue.mjs',
  '/static/js/web-sync.mjs', '/static/js/web-sync-page.mjs'
]);
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path === '/editor-fixture') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>Editor fixture</title>');
  try {
    if (!assets.has(path)) throw new Error('unexpected path');
    const bytes = await readFile(new URL(`..${path}`, import.meta.url));
    res.writeHead(200, { 'Content-Type': `${types[path.split('.').pop()]}; charset=utf-8` }).end(bytes);
  } catch { res.writeHead(404).end(); }
});

const browser = await chromium.launch({ executablePath: process.argv[2] || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
try {
  const origin = `http://127.0.0.1:${server.address().port}`;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [], requests = [], puts = [];
  let rejectWrite = false;
  const doc = { id: 'local', content: 'ブラウザーの記事' };
  const token = `fixture-${crypto.randomUUID()}`, password = crypto.randomUUID();
  const repo = 'https://api.github.com/repos/fixture/articles';
  const contents = `${repo}/contents/${syncFile}`;
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    const expectedMissingFile = message.location().url === `${contents}?ref=main` && message.text().includes('404');
    const simulatedDisconnect = rejectWrite && message.location().url === contents && message.text().includes('ERR_INTERNET_DISCONNECTED');
    if (message.type() === 'error' && !expectedMissingFile && !simulatedDisconnect) errors.push(message.text());
  });
  await context.route('**/*', async route => {
    const request = route.request();
    if (new URL(request.url()).origin === origin) return route.continue();
    requests.push(request.url());
    assert.equal(request.headers().authorization, `Bearer ${token}`);
    if (request.url() === repo) return route.fulfill({ json: { id: 1, default_branch: 'main' } });
    if (request.method() === 'GET') {
      assert.equal(request.url(), `${contents}?ref=main`);
      return route.fulfill({ status: 404 });
    }
    assert.equal(request.method(), 'PUT');
    assert.equal(request.url(), contents);
    if (rejectWrite) return route.abort('internetdisconnected');
    puts.push(request.postDataJSON());
    return route.fulfill({ json: {} });
  });
  await page.addInitScript(article => localStorage.setItem('fudoki:texts', JSON.stringify([article])), doc);
  const response = await page.goto(`${origin}/sync.html`);
  assert.equal(response.status(), 200);
  assert.deepEqual(requests, []);
  for (const [width, height, colorScheme] of [[390, 844, 'light'], [1280, 800, 'dark']]) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (process.env.SYNC_SCREENSHOTS) await page.screenshot({ path: `${process.env.SYNC_SCREENSHOTS}/sync-${width}.png`, fullPage: true });
  }
  assert.equal(await page.locator('a[href="app.html"]').count(), 1);
  assert.equal(await page.evaluate(() => {
    const ids = Array.from(document.querySelectorAll('[id]'), element => element.id);
    return new Set(ids).size === ids.length;
  }), true);
  // A pending intent is saved while offline and never uploads on reload/reconnect.
  await context.setOffline(true);
  await page.locator('#repo').fill('other/articles');
  await page.locator('#queue-save').click();
  await page.locator('#queue-label').getByText(/other\/articles/).waitFor();
  await page.locator('#queue-discard').click();
  await page.locator('#queue-label').getByText(/other\/articles/).waitFor({ state:'hidden' });
  await page.locator('#repo').fill('fixture/articles');
  await page.locator('#token').fill(token);
  await page.locator('#password').fill(password);
  await page.locator('#queue-save').click();
  await page.locator('#queue-label').getByText(/fixture\/articles/).waitFor();
  assert.equal(await page.locator('#token').inputValue(), '');
  assert.equal(await page.locator('#password').inputValue(), '');
  assert.deepEqual(requests, []);
  await context.setOffline(false);
  await page.reload();
  await page.locator('#queue-label').getByText(/fixture\/articles/).waitFor();
  assert.equal(await page.locator('#repo').inputValue(), 'fixture/articles');
  assert.deepEqual(requests, []);

  const prepare = async () => {
    await page.locator('#repo').fill('fixture/articles');
    await page.locator('#token').fill(token);
    await page.locator('#password').fill(password);
    await page.locator('#prepare').click();
    await page.locator('#preview').waitFor();
    assert.equal(await page.locator('#token').inputValue(), '');
    assert.equal(await page.locator('#password').inputValue(), '');
    assert.equal(puts.length, 0);
  };
  await prepare();
  await page.locator('#cancel').click();
  assert.equal(await page.locator('#preview').isVisible(), false);
  assert.equal(puts.length, 0);
  await prepare();
  const editor = await context.newPage();
  await editor.goto(`${origin}/editor-fixture`);
  const edited = { ...doc, content: `${doc.content}（編集済み）` };
  await editor.evaluate(article => localStorage.setItem('fudoki:texts', JSON.stringify([article])), edited);
  await page.locator('#status').getByText(/この端末の内容が変更/).waitFor();
  assert.equal(await page.locator('#preview').isVisible(), false);
  assert.equal(puts.length, 0);
  await editor.close();
  await prepare();
  rejectWrite = true;
  await page.locator('#confirm').click();
  await page.locator('#status').getByText(/同期できません/).waitFor();
  assert.equal(puts.length, 0);
  assert.equal(await page.locator('#queue-discard').isVisible(), true);
  rejectWrite = false;
  await prepare();
  await page.locator('#confirm').click();
  await page.locator('#status').getByText(/同期が完了/).waitFor();
  assert.equal(puts.length, 1);
  assert.equal(await page.locator('#queue-discard').isVisible(), false);
  assert.deepEqual((await unseal(decodeText(puts[0].content), password)).docs, [edited]);
  const saved = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  assert.ok(!saved.includes(token) && !saved.includes(password));
  assert.deepEqual(errors, []);
  console.log('PASS: offline queue save/discard/reload, no network on reconnect, failed write retains queue, explicit confirmation sends ciphertext only, 390px and 1280px layout');
} finally {
  await browser.close();
  server.close();
}
