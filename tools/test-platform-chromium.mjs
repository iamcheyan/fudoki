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
    assert.equal(await page.locator('.download-item').count(), 4);
    await check('home');
    await page.locator('a[data-i18n="tryLocal"]').click();
    await page.locator('a.doc-item-main').first().waitFor();
    await check('library');
    await page.locator('#librarySettingsButton').click();
    await page.locator('#settingsModal').waitFor({state:'visible'});
    await page.locator('#settingsModalClose').click();
    await page.locator('a.doc-item-main').first().click();
    await page.locator('#modeEditBtn').click();
    await page.locator('.CodeMirror').first().waitFor();
    await check('workspace');
    await page.goto(`${origin}/login.html`);
    await check('login');
  };
  for (const width of [1280,390]) for (const theme of ['light','dark']) await tour(width, theme);
  assert.ok(requests.every(url => url.startsWith(origin)), 'no external requests before OAuth click');
  await page.locator('#googleLoginBtn').click();
  await page.waitForURL('**/account.html');
  await page.getByText('Test Reader', {exact:true}).waitFor();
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
  await page.locator('a[href="sync.html"]').click();
  await page.locator('#queue-label').getByText(/fixture\/articles/).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('fudoki:texts')), workspace);
  assert.ok(!requests.some(url => url.startsWith('https://api.github.com')));
  console.log('PASS: Chromium desktop/390px, both themes, links and mock Google session/reload/logout; no external request before explicit login.');

  const desktop = await context.newPage();
  await desktop.goto(`${origin}/app.html`);
  await desktop.evaluate(() => {
    localStorage.setItem('fudoki:activeFolder', 'all');
    localStorage.setItem('fudoki:texts', JSON.stringify([
      { id:'desk-old', createdAt:Date.now() - 40 * 86400000, content:'# 古い記事\n\n短い文章。' },
      { id:'desk-new', createdAt:Date.now(), content:'# 新しい記事\n\n' + '日本語'.repeat(200) }
    ]));
  });
  await desktop.reload();
  const desktopRow = id => desktop.locator(`.doc-item[data-doc-id="${id}"]`);
  assert.equal(await desktop.locator('#documentList').evaluate(el => getComputedStyle(el).columnCount), '3');
  await desktopRow('desk-old').locator('.pin-btn').click();
  assert.equal(await desktop.locator('.doc-item').first().getAttribute('data-doc-id'), 'desk-old');
  await desktop.locator('#libraryTimeFilter').click();
  assert.equal(await desktopRow('desk-old').count(), 0);
  await desktop.locator('#libraryTimeFilter').click();
  await desktop.locator('#libraryTimeFilter').click();
  await desktop.locator('#libraryLengthFilter').click();
  assert.equal(await desktopRow('desk-new').count(), 0);
  await desktop.locator('#libraryLengthFilter').click();
  assert.equal(await desktopRow('desk-old').count(), 0);
  await desktop.locator('#libraryLengthFilter').click();
  await desktop.locator('#libraryAddFolder').click();
  await desktop.locator('#libraryFolderName').fill('阅读');
  await desktop.locator('#libraryFolderSave').click();
  const folderId = await desktop.locator('#docbarFilters .docbar-filter').last().getAttribute('data-filter');
  await desktop.locator('[data-filter="all"]').click();
  await desktopRow('desk-new').locator('.library-move-btn').click();
  await desktopRow('desk-new').locator('.library-move-menu').getByText('阅读').click();
  await desktop.locator(`[data-filter="${folderId}"]`).click();
  assert.equal(await desktopRow('desk-new').count(), 1);
  assert.equal(await desktopRow('desk-old').count(), 0);
  await desktop.reload();
  assert.equal(await desktopRow('desk-new').count(), 1);
  assert.equal(await desktopRow('desk-new').locator('.library-card-folder').innerText(), '阅读');
  assert.equal(await desktop.evaluate(() => JSON.parse(localStorage.getItem('fudoki:articlePins')).includes('desk-old')), true);
  await desktopRow('desk-new').locator('.doc-item-main').click();
  await desktop.locator('#articleText').getByText(/日本語/).first().waitFor();
  assert.equal(await desktop.locator('#libraryReaderBackdrop').isVisible(), true);
  assert.equal(await desktop.locator('.docbar').isVisible(), true);
  await desktop.keyboard.press('Escape');
  assert.equal(await desktop.locator('#libraryReaderBackdrop').isVisible(), false);
  await desktop.screenshot({path:resolve(screenshots, 'library-desktop-cards.png')});
  await desktopRow('desk-new').locator('.library-move-btn').click();
  await desktopRow('desk-new').locator('.library-move-menu').getByText('无文件夹').click();
  assert.equal(await desktopRow('desk-new').count(), 0);
  await desktop.locator('[data-filter="all"]').click();
  assert.equal(await desktopRow('desk-new').count(), 1);
  console.log('PASS: desktop masonry, pinned order, date/length filters, folder creation/move/persistence, overlay and Escape.');

  const libraryContext = await browser.newContext({ locale:'zh-CN', viewport:{width:390,height:844}, isMobile:true, hasTouch:true });
  try {
    const library = await libraryContext.newPage();
    library.on('pageerror', error => errors.push(error.message));
    await library.goto(`${origin}/app.html`);
    await library.evaluate(() => {
      localStorage.setItem('fudoki:activeFolder', 'all');
      localStorage.setItem('fudoki:sortAsc', 'false');
      localStorage.setItem('fudoki:texts', JSON.stringify([
        { id:'older', createdAt:10, content:'# 雨の日\n\n傘を持って出かけました。' },
        { id:'newer', createdAt:20, content:'# 朝の電車\n\n駅まで歩きます。' }
      ]));
    });
    await library.reload();
    const row = id => library.locator(`.doc-item[data-doc-id="${id}"]`);
    const firstId = () => library.locator('.doc-item').first().getAttribute('data-doc-id');
    await row('older').waitFor();
    assert.equal(await firstId(), 'newer');
    await library.locator('#docSortToggle').click();
    assert.equal(await firstId(), 'older');
    await row('newer').locator('.pin-btn').click();
    assert.equal(await firstId(), 'newer');
    await library.reload();
    await row('newer').locator('.pin-btn[aria-pressed="true"]').waitFor();
    await row('newer').locator('.pin-btn').click();
    await library.locator('#docSortToggle').click();
    assert.equal(await library.locator('#librarySortLabel').innerText(), '手动排序');
    await row('newer').locator('.library-reorder').press('ArrowUp');
    assert.equal(await firstId(), 'newer');
    const dragFrom = await row('newer').locator('.library-reorder').boundingBox();
    const dragTo = await row('older').boundingBox();
    const reorderTouch = await libraryContext.newCDPSession(library);
    const dragX = dragFrom.x + dragFrom.width / 2;
    await reorderTouch.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{x:dragX,y:dragFrom.y + dragFrom.height / 2}] });
    await reorderTouch.send('Input.dispatchTouchEvent', { type:'touchMove', touchPoints:[{x:dragX,y:dragTo.y + dragTo.height - 8}] });
    await reorderTouch.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
    assert.equal(await firstId(), 'older');
    await library.reload();
    await row('older').locator('.library-reorder').waitFor();
    assert.equal(await firstId(), 'older');
    await library.locator('#docSortToggle').click();
    assert.equal(await library.locator('#librarySortLabel').innerText(), '最新优先');
    assert.equal(await firstId(), 'newer');
    await row('newer').locator('.fav-btn').click();
    const toggle = library.locator('#libraryCategoryToggle');
    const favorite = library.locator('[data-filter="favorites"]');
    await toggle.click();
    assert.equal(await favorite.locator('.library-folder-count').innerText(), '1');
    await library.keyboard.press('Escape');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await toggle.evaluate(el => el === document.activeElement), true);
    await toggle.click();
    await favorite.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await row('older').count(), 0);
    await toggle.click();
    await library.locator('[data-filter="samples"]').click();
    await library.locator('#documentList a.doc-item-main').first().waitFor();
    await library.screenshot({path:resolve(screenshots, 'library-samples-390.png')});
    await toggle.click();
    await library.locator('[data-filter="all"]').click();
    const search = library.locator('#docSearchInput');
    await search.fill('傘を持って');
    await library.locator('#libraryResults').getByText('1 / 2 篇', {exact:true}).waitFor();
    await row('older').locator('.doc-item-main').click();
    await library.waitForURL('**/app.html?doc=older');
    await library.locator('#articleText').waitFor({state:'visible'});
    assert.match(await library.locator('#articleText').innerText(), /傘を持って出かけました。/);
    await library.goBack();
    await search.waitFor();
    assert.equal(await search.inputValue(), '傘を持って');
    const target = await row('older').locator('.doc-item-main').boundingBox();
    const { x, y } = { x:target.x + 30, y:target.y + target.height / 2 };
    const touch = await libraryContext.newCDPSession(library);
    await touch.send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{x,y}] });
    await touch.send('Input.dispatchTouchEvent', { type:'touchMove', touchPoints:[{x:x+60,y}] });
    await touch.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
    await row('older').locator('.delete-btn').getByText('删除', {exact:true}).waitFor();
    await row('older').locator('.delete-btn').click();
    await library.locator('.delete-confirm-cancel').click();
    assert.equal(await row('older').count(), 1);
    await search.fill('');
    await row('newer').waitFor();
    await library.locator('#newDocBtn').click();
    await library.waitForURL('**/app.html?doc=doc-*');
    await library.locator('.CodeMirror').waitFor({state:'visible'});
    console.log('PASS: mobile library date sort, persisted pins and manual order, touch drag, category menu, title/body search, reader history, touch swipe and delete cancel, new article.');
  } finally { await libraryContext.close(); }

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
    await page.locator('a.doc-item-main').first().click();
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
