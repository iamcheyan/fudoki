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
    const info = await stat(path), file = info.isDirectory() ? resolve(path, 'index.html') : path;
    response.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' });
    response.end(await readFile(file));
  } catch { response.writeHead(404); response.end(); }
});
await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
const browser = await chromium.launch({ executablePath: process.argv[2] || '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  const context = await browser.newContext({ viewport: { width:390, height:844 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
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
  const book = await context.newPage();
  await book.goto(new URL('extension/dictionary.html#wordbook', page.url()).href);
  await book.getByRole('heading', { name:'単語帳', exact:true }).waitFor();
  await book.getByRole('heading', { name:'猫', exact:true }).waitFor();
  assert.equal(await book.locator('#wordbook-view').isVisible(), true);
  assert.deepEqual(errors, []);
  console.log('PWA PASS: token detail → save offline wordbook → open the same local wordbook on mobile');
} finally {
  await browser.close();
  server.close();
}
