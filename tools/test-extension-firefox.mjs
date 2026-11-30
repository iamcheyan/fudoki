import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
const [driver = 'geckodriver', firefox = '/usr/bin/firefox'] = process.argv.slice(2);
const root = fileURLToPath(new URL('../dist/extension-firefox/', import.meta.url));
const temp = await mkdtemp(join(tmpdir(), 'fudoki-firefox-'));
const unpacked = join(temp, 'addon');
await cp(root, unpacked, { recursive: true });
const manifestPath = join(unpacked, 'manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
assert.equal(manifest.host_permissions, undefined);
await writeFile(manifestPath, JSON.stringify({ ...manifest, host_permissions: ['http://127.0.0.1/*'] }));
const extension = join(temp, 'test.zip');
execFileSync('zip', ['-qr', extension, '.'], { cwd: unpacked });
const fixture = createServer((_, res) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<title>Firefox 日文</title><p id="jp">日本語を勉強します。</p>'));
await new Promise((r) => fixture.listen(0, '127.0.0.1', r));
const fixtureUrl = `http://127.0.0.1:${fixture.address().port}/`;
const uuid = '89302609-6f05-4d54-aa87-d517b0ed0874';
const child = spawn(driver, ['--port', '4449', '--allow-system-access']);
child.stderr.pipe(process.stderr);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let session;
async function call(path, body, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(`http://127.0.0.1:4449${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(40000) });
  const { value } = await response.json();
  if (!response.ok) throw new Error(value.message);
  return value;
}
try {
  await run();
} finally {
  if (session) await call(`/session/${session}`, undefined, 'DELETE').catch(console.error);
  fixture.close(); child.kill();
  await rm(temp, { recursive: true, force: true });
}

async function run() {
  for (let i = 0; i < 60; i++) { try { await call('/status'); break; } catch { await sleep(100); } }
  ({ sessionId: session } = await call('/session', { capabilities: { alwaysMatch: { browserName: 'firefox', 'moz:firefoxOptions': { binary: firefox, args: ['-headless'], prefs: { 'extensions.webextensions.uuids': JSON.stringify({ 'fudoki@iamcheyan.com': uuid }), 'extensions.webextensions.addonPermissionPrompts': false } } } } }));
  const wd = (path, body) => call(`/session/${session}${path}`, body);
  await wd('/moz/addon/install', { path: extension, temporary: true });
  const navigate = (url) => wd('/url', { url });
  const script = (script, args = []) => wd('/execute/sync', { script, args });
  await navigate(fixtureUrl);
  const handle = await wd('/window');
  const { handle: popup } = await wd('/window/new', { type: 'tab' });
  await wd('/window', { handle: popup });
  await wd('/moz/context', { context: 'chrome' });
  const popupUrl = await script(`return WebExtensionPolicy.getByID('fudoki@iamcheyan.com').getURL('extension/popup.html');`);
  await script(`gBrowser.selectedBrowser.loadURI(Services.io.newURI(arguments[0]), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });`, [popupUrl]);
  await wd('/moz/context', { context: 'content' });
  await sleep(300);
  const dictionaryHref = await script(`return document.querySelector('a[href="dictionary.html"]')?.href;`);
  assert.ok(dictionaryHref, 'popup links to the bundled dictionary');
  const dictionaryUrl = new URL(dictionaryHref);
  dictionaryUrl.search = new URLSearchParams({ q: '学习', lang: 'zh' });
  const { handle: dictionaryTab } = await wd('/window/new', { type: 'tab' });
  await wd('/window', { handle: dictionaryTab });
  await wd('/moz/context', { context: 'chrome' });
  await script(`gBrowser.selectedBrowser.loadURI(Services.io.newURI(arguments[0]), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });`, [dictionaryUrl.href]);
  await wd('/moz/context', { context: 'content' });
  let headwords = [];
  for (let i = 0; i < 80 && !headwords.length; i++) {
    headwords = (await script(`return Array.from(document.querySelectorAll('#results h2'), node => node.textContent);`)) ?? [];
    if (!headwords.length) await sleep(100);
  }
  assert.ok(headwords.includes('学習'), JSON.stringify(headwords));
  console.log('Firefox dictionary PASS: popup link, bundled worker and Chinese → Japanese lookup');
  if (process.env.FUDOKI_DICTIONARY_ONLY === '1') return;
  await call(`/session/${session}/window`, undefined, 'DELETE');
  await wd('/window', { handle: popup });
  await script(`const url = arguments[0]; const button = document.createElement('button'); button.id = 'test-enable'; button.textContent = 'Enable'; document.body.prepend(button);
    button.addEventListener('click', async () => {
      try {
        const pattern = 'http://127.0.0.1/*';
        if (!await browser.permissions.contains({ origins: [pattern] })) throw new Error('host permission denied');
        const tab = (await browser.tabs.query({})).find(t => t.url === url);
        window.testResult = await browser.runtime.sendMessage({ type:'fudoki:set-site', tabId:tab.id, pattern, enabled:true });
      } catch (error) { window.testResult = {error:error.message}; }
    });`, [fixtureUrl]);
  const el = await wd('/element', { using: 'css selector', value: '#test-enable' });
  await wd(`/element/${Object.values(el)[0]}/click`, {});
  let result;
  for (let i = 0; i < 50 && !result; i++) { result = await script('return window.testResult;'); if (!result) await sleep(100); }
  assert.equal(result?.ok, true, JSON.stringify(result));
  await wd('/window', { handle });
  await sleep(200);
  await script(`const range = document.createRange(); range.selectNodeContents(document.querySelector('#jp')); getSelection().removeAllRanges(); getSelection().addRange(range);`);
  await wd('/actions', { actions: [{ type:'key', id:'keys', actions:[{ type:'keyDown', value:'\uE008' }, { type:'keyUp', value:'\uE008' }] }] });
  let shadowId;
  for (let i = 0; i < 40 && !shadowId; i++) {
    try {
      const host = await wd('/element', { using:'css selector', value:'#fudoki-selection-card' });
      shadowId = Object.values(await wd(`/element/${Object.values(host)[0]}/shadow`))[0];
    } catch (error) { if (i === 39) throw error; await sleep(150); }
  }
  let kana;
  for (let i = 0; i < 60 && !kana; i++) {
    try { kana = await wd(`/shadow/${shadowId}/element`, { using:'css selector', value:'.word-annotations span' }); }
    catch (error) { if (i === 59) throw error; await sleep(150); }
  }
  assert.equal(await wd(`/element/${Object.values(kana)[0]}/property/textContent`), 'にほんご');
  assert.equal(await script('return getSelection().toString();'), '日本語を勉強します。');
  await wd('/window', { handle: popup });
  await wd('/execute/async', { script: `const done = arguments[arguments.length - 1];
    browser.storage.local.set({ 'fudoki:cardDisplay': { detailed: true } }).then(() => done(true), () => done(false));`, args: [] }).then(ok => assert.equal(ok, true));
  await wd('/window', { handle });
  async function inCard(selector) {
    for (let i = 0; i < 60; i++) {
      try {
        const element = await wd(`/shadow/${shadowId}/element`, { using:'css selector', value:selector });
        return Object.values(element)[0];
      } catch (error) { if (i === 59) throw error; await sleep(100); }
    }
  }
  await wd(`/element/${await inCard('button.word[data-pos="名詞"]')}/click`, {});
  const detailId = await inCard('.token-detail [lang="en"]');
  assert.match(await wd(`/element/${detailId}/property/textContent`), /Japanese \(language\)/i);
  const back = await inCard('button[aria-label="単語の詳細を閉じる"]');
  const backRect = await wd(`/element/${back}/rect`);
  const viewport = await script('return { width: innerWidth, height: innerHeight, scrollX, scrollY };');
  if (process.env.FUDOKI_DETAIL_SCREENSHOT) {
    console.log({ backRect, viewport });
    await writeFile(process.env.FUDOKI_DETAIL_SCREENSHOT, Buffer.from(await wd('/screenshot'), 'base64'));
  }
  assert.ok(backRect.width > 0 && backRect.height > 0 && backRect.x >= 0 && backRect.y >= 0 &&
    backRect.x + backRect.width <= viewport.width && backRect.y + backRect.height <= viewport.height, JSON.stringify({backRect, viewport}));
  await wd('/actions', { actions: [{ type:'pointer', id:'pointer', parameters:{pointerType:'mouse'}, actions:[
    { type:'pointerMove', x:Math.floor(backRect.x + backRect.width / 2), y:Math.floor(backRect.y + backRect.height / 2) },
    { type:'pointerDown', button:0 }, { type:'pointerUp', button:0 }
  ] }] });
  assert.equal(await wd(`/element/${await inCard('.token-detail')}/property/hidden`), true);
  console.log('Firefox detailed card PASS: live preference, word details, and return to tokens');
  const save = await wd(`/shadow/${shadowId}/element`, { using:'css selector', value:'header button[aria-label="お気に入りに保存して開く"]' });
  const sourceUrlBeforeSave = await wd('/url');
  await wd(`/element/${Object.values(save)[0]}/click`, {});
  await sleep(200);
  assert.equal(await wd('/url'), sourceUrlBeforeSave, 'the star keeps the source page open');
  await wd('/window', { handle: popup });
  let href;
  for (let i = 0; i < 40 && !href; i++) { href = await script(`return document.querySelector('#recent a')?.href;`); if (!href) await sleep(100); }
  assert.ok(href);
  console.log('Firefox PASS: temporary add-on → site enable → offline kana → favorite in place; source page remains open');
}
