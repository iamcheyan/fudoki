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
    try { kana = await wd(`/shadow/${shadowId}/element`, { using:'css selector', value:'.annotation' }); }
    catch (error) { if (i === 59) throw error; await sleep(150); }
  }
  assert.equal(await wd(`/element/${Object.values(kana)[0]}/property/textContent`), '（にほんご）');
  assert.equal(await script('return getSelection().toString();'), '日本語を勉強します。');
  const save = await wd(`/shadow/${shadowId}/element`, { using:'css selector', value:'header button[aria-label="お気に入りに保存して開く"]' });
  const previousWindows = await wd('/window/handles');
  await wd(`/element/${Object.values(save)[0]}/click`, {});
  let article;
  for (let i = 0; i < 60 && !article; i++) {
    article = (await wd('/window/handles')).find((item) => !previousWindows.includes(item));
    if (!article) await sleep(100);
  }
  assert.ok(article, 'the star opens a new article tab');
  await wd('/window', { handle: popup });
  let href;
  for (let i = 0; i < 40 && !href; i++) { href = await script(`return document.querySelector('#recent a')?.href;`); if (!href) await sleep(100); }
  assert.ok(href);
  await wd('/window', { handle: article });
  assert.equal(await wd('/url'), href);
  let source;
  for (let i = 0; i < 60 && !source; i++) { source = await script(`return document.querySelector('#extensionArticleSource')?.href;`); if (!source) await sleep(100); }
  assert.equal(source, fixtureUrl);
  console.log('Firefox PASS: temporary add-on → site enable → offline kana → favorite → automatic article tab → source');
} finally {
  if (session) await call(`/session/${session}`, undefined, 'DELETE').catch(console.error);
  fixture.close(); child.kill();
  await rm(temp, { recursive: true, force: true });
}
