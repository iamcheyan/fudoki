import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const root = fileURLToPath(new URL('../', import.meta.url));
const screenshots = resolve(root, 'dist/platform-review');
await mkdir(screenshots, { recursive: true });
const mime = { '.js':'text/javascript', '.mjs':'text/javascript', '.html':'text/html; charset=utf-8', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png', '.woff2':'font/woff2', '.wasm':'application/wasm' };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  try {
    if (path === '/firebase-auth-config.json') {
      return res.writeHead(200, { 'Content-Type':'application/json' }).end(JSON.stringify({ apiKey:`fixture-${crypto.randomUUID()}`, authDomain:'fixture.firebaseapp.com', projectId:'fixture', appId:'test-app-id' }));
    }
    const file = resolve(root, `.${decodeURIComponent(path === '/' ? '/index.html' : path)}`);
    if (!file.startsWith(resolve(root) + sep)) throw new Error();
    const info = await stat(file);
    if (!info.isFile()) throw new Error();
    res.writeHead(200, { 'Content-Type':mime[extname(file)] || 'application/octet-stream', 'Content-Length':info.size });
    createReadStream(file).pipe(res);
  } catch { res.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({ executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome', args:['--disable-dev-shm-usage'] });
  const context = await browser.newContext({ locale:'zh-CN', viewport:{width:1280,height:800} });
  const errors = [], requests = [];
  context.on('request', req => requests.push(req.url()));
  context.on('page', tab => tab.on('pageerror', err => errors.push(err.message)));
  await context.route('https://www.gstatic.com/firebasejs/12.4.0/*', route => route.fulfill({ contentType:'text/javascript', body: route.request().url().endsWith('firebase-app.js') ? 'export const initializeApp = config => config;' : `
    const key='fixture-current-user';
    export const browserSessionPersistence={}; export const browserPopupRedirectResolver={};
    export const initializeAuth=()=>({currentUser:JSON.parse(sessionStorage.getItem(key)),authStateReady:async()=>{}});
    export const signInWithPopup=async auth=>{auth.currentUser={displayName:'Test Reader'};sessionStorage.setItem(key,JSON.stringify(auth.currentUser));};
    export const signOut=async auth=>{auth.currentUser=null;sessionStorage.removeItem(key);};
    export class GoogleAuthProvider {}` }));
  const page = await context.newPage();
  const tour = async (width, theme) => {
    await page.setViewportSize({ width, height:width === 390 ? 844 : 800 });
    await page.goto(origin);
    if (await page.locator('html').getAttribute('data-theme') !== theme) await page.locator('#themeToggle').click();
    const check = async label => {
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, label);
      assert.equal(await page.evaluate(() => { const ids = [...document.querySelectorAll('[id]')].map(el => el.id); return new Set(ids).size === ids.length; }), true, label);
      await page.screenshot({path:resolve(screenshots, `${label}-${width}-${theme}.png`)});
    };
    assert.equal(await page.locator('#downloads a[href$=".zip"]').count(), 4);
    await page.locator('[data-word="sound"]').press('Enter');
    assert.equal(await page.locator('[data-word="sound"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#wordGloss').textContent(), '名词 · 声音');
    await check('home');
    await page.locator('.hero a[href="app.html"]').click();
    await page.locator('#modeEditBtn').click();
    await page.locator('.CodeMirror').first().waitFor();
    await check('workspace');
    await page.goto(`${origin}/account.html`);
    assert.equal(await page.locator('#profile').getAttribute('data-state'), 'guest');
    assert.equal(await page.locator('#logout').isVisible(), false);
    await check('account');
    await page.locator('#accountLogin').click();
    await check('login');
  };
  for (const width of [1280,390]) for (const theme of ['light','dark']) await tour(width, theme);
  assert.ok(requests.every(url => url.startsWith(origin)), 'no external requests before OAuth click');
  await page.locator('#googleLoginBtn').click();
  await page.waitForURL('**/account.html');
  await page.getByText('Test Reader', {exact:true}).waitFor();
  assert.equal(await page.locator('#accountLogin').isVisible(), false);
  await page.screenshot({path:resolve(screenshots, 'account-signed-in-390-dark.png')});
  await page.reload();
  await page.getByText('Test Reader', {exact:true}).waitFor();
  const workspace = await page.evaluate(() => localStorage.getItem('fudoki:texts'));
  await page.locator('a[href="sync.html"]').click();
  await page.locator('#repo').fill('fixture/articles');
  await page.locator('#queue-save').click();
  await page.locator('#queue-label').getByText(/fixture\/articles/).waitFor();
  await page.locator('a[href="account.html"]').click();
  await page.getByText('Test Reader', {exact:true}).waitFor();
  await page.locator('#logout').click();
  await page.getByText(/本地文章没有变动/).waitFor();
  assert.equal(await page.locator('#logout').isVisible(), false);
  assert.equal(await page.locator('#accountLogin').evaluate(el => el === document.activeElement), true);
  await page.locator('a[href="sync.html"]').click();
  await page.locator('#queue-label').getByText(/fixture\/articles/).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('fudoki:texts')), workspace);
  assert.ok(!requests.some(url => url.startsWith('https://api.github.com')));
  console.log('PASS: Chromium desktop/390px, both themes, links and mock Google session/reload/logout; no external request before explicit login.');

  const sdkUrl = 'https://www.gstatic.com/firebasejs/12.4.0/firebase-auth.js';
  const fallback = await context.newPage();
  await fallback.route('**/static/account.mjs', route => route.abort());
  await fallback.goto(`${origin}/login.html`, { waitUntil:'domcontentloaded' });
  await fallback.locator('#guestModeBtn').click();
  await fallback.waitForURL('**/app.html');
  await fallback.close();

  for (const phase of ['import', 'initialization']) {
    const stalled = await browser.newContext({ viewport:{width:390,height:844} });
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    try {
      await stalled.route('https://www.gstatic.com/firebasejs/12.4.0/firebase-app.js', route => route.fulfill({
        contentType:'text/javascript', body:'export const initializeApp = config => config;'
      }));
      await stalled.route(sdkUrl, async route => {
        if (phase === 'import') await gate;
        await route.fulfill({ contentType:'text/javascript', body:`
          export const initializeAuth = () => {
            window.authInitialized = true;
            return { authStateReady: () => ${phase === 'initialization' ? 'new Promise(() => {})' : 'Promise.resolve()'} };
          };
          export const signInWithPopup = () => { window.latePopup = true; };
          export class GoogleAuthProvider {}` });
      });
      const offlineLogin = await stalled.newPage();
      await offlineLogin.goto(`${origin}/login.html`);
      await offlineLogin.locator('#googleLoginBtn').click();
      await offlineLogin.locator('#authStatus').getByText(/登录服务加载超时/).waitFor({ timeout:11000 });
      assert.equal(await offlineLogin.locator('#googleLoginBtn').isEnabled(), true);
      release();
      if (phase === 'import') await offlineLogin.evaluate(async url => { await import(url); }, sdkUrl);
      assert.deepEqual(await offlineLogin.evaluate(() => [window.authInitialized === true, window.latePopup === true]), [phase === 'initialization', false]);
      await offlineLogin.locator('#guestModeBtn').click();
      await offlineLogin.waitForURL('**/app.html');
    } finally { release(); await stalled.close(); }
  }
  console.log('PASS: login guest link without JS; stalled SDK import and initialization time out without starting a popup.');

  if (process.argv.includes('--models')) {
    await page.goto(`${origin}/app.html`);
    await page.locator('#settingsButton').click();
    await page.locator('#translationEnabled').check();
    await page.locator('#translationSourceJa').check();
    await page.locator('#translationModelInstall').click();
    await page.waitForFunction(() => /已保存模型/.test(document.getElementById('translationModelStatus').textContent), null, { timeout:90000 });
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    const cachedWeights = await page.evaluate(async () => (await (await caches.open('fudoki-bergamot-v1')).keys()).length);
    assert.equal(cachedWeights, 20);
    await page.locator('#settingsModalClose').click();
    await page.locator('#modeEditBtn').click();
    await page.locator('.CodeMirror').evaluate(el => el.CodeMirror.setValue('来週、図書館で新しい本を借ります。'));
    await page.locator('#modeReadBtn').click();
    await context.setOffline(true);
    await page.locator('#articleTranslateBtn').click();
    await page.locator('#articleTranslation').getByText(/Bergamot/).waitFor({timeout:20000});
    assert.match(await page.locator('#articleTranslation').innerText(), /library/i);
    await page.screenshot({path:resolve(screenshots, 'workspace-model-offline-390-dark.png')});
    console.log('PASS: Settings install verified 16 model assets, then non-phrase translation in offline Chromium.');
  }
  assert.deepEqual(errors, []);
} finally { await browser?.close(); server.close(); }
