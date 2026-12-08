// Launch on a fresh Linux X11 display (Xvfb), never on a daily browser profile.
// From the repository root: mkdir -p dist/test-tmp dist/toolbar
// TMPDIR="$PWD/dist/test-tmp" xvfb-run -a -s '-screen 0 1280x800x24' sh -c \
//   'TMPDIR=./dist/test-tmp node tools/test-extension-toolbar.mjs'
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const [executablePath = '/usr/bin/google-chrome'] = process.argv.slice(2);
const dark = process.env.FUDOKI_TOOLBAR_LIGHT !== '1';
const shell = (cmd, ...args) => execFileSync(cmd, args, { encoding:'utf8' });
const click = (x, y) => shell('xdotool', 'mousemove', String(x), String(y), 'click', '1');
const press = (...keys) => shell('xdotool', 'key', '--clearmodifiers', ...keys);
const wait = async (fn, label) => {
  for (let i = 0; i < 100; i++) { const value = await fn(); if (value) return value; await delay(100); }
  assert.fail(label);
};
const fixture = createServer((_, res) => res.end('<title>Local toolbar fixture</title><h1>Local toolbar fixture</h1><p>日本語の練習</p>'));
await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
const fixtureURL = `http://127.0.0.1:${fixture.address().port}/`;
const unpacked = await mkdtemp(join(tmpdir(), 'fudoki-toolbar-'));
let context;
try {
  await cp(resolve(process.env.FUDOKI_EXTENSION_DIR || 'dist/extension-chrome'), unpacked, { recursive:true });
  context = await chromium.launchPersistentContext('', {
    executablePath, headless:false, viewport:null, ignoreDefaultArgs:['--disable-extensions'],
    args:['--enable-unsafe-extension-debugging', '--window-position=0,0', '--window-size=1280,800',
      '--force-device-scale-factor=1',
      '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
  });
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path:resolve(unpacked) });
  const url = `chrome-extension://${id}/extension/popup.html`;
  const [page] = context.pages();
  await page.goto(`chrome://extensions/?id=${id}`);
  await page.locator('#pin-to-toolbar').click();
  await page.goto(`chrome-extension://${id}/extension/options.html`);
  await page.evaluate(theme => localStorage.setItem('fudoki:theme', theme), dark ? 'dark' : 'light');
  await page.goto(fixtureURL);
  const worker = await wait(() => context.serviceWorkers().find(item => item.url().includes(id)), 'extension worker not running');
  await worker.evaluate(async () => {
    const docs = Array.from({ length:5 }, (_, i) => ({ id:`fixture-${i}`, title:`例 ${i} ${'LongUnbrokenTitle'.repeat(12)}`, content:'日本語の練習', createdAt:i }));
    await chrome.storage.local.set({ 'fudoki:texts':docs });
  });
  const targetFor = async () => (await cdp.send('Target.getTargets')).targetInfos.find(target => target.url === url);
  let requestId = 0;
  async function openPopup() {
    assert.ok(!await targetFor(), 'popup must be closed before clicking the toolbar');
    click(300, 220); // Give Chrome window/content focus before clicking its chrome.
    click(1130, 63); // Pinned action in the fresh 1280px-wide Chrome window.
    const { targetId } = await wait(targetFor, 'native toolbar click did not open the action popup');
    assert.ok(!context.pages().some(tab => tab.url() === url), 'must not be a regular extension tab');
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten:false });
    return async expression => {
      const id = ++requestId;
      let receive;
      const result = new Promise((resolve, reject) => {
        receive = event => {
          const message = JSON.parse(event.message);
          if (event.sessionId !== sessionId || message.id !== id) return;
          if (message.error || message.result.exceptionDetails) reject(new Error(JSON.stringify(message.error || message.result.exceptionDetails)));
          else resolve(message.result.result.value);
        };
        cdp.on('Target.receivedMessageFromTarget', receive);
      });
      try {
        await cdp.send('Target.sendMessageToTarget', { sessionId, message:JSON.stringify({ id, method:'Runtime.evaluate', params:{ expression, returnByValue:true } }) });
        return await Promise.race([result, delay(2000).then(() => { throw new Error('Popup evaluation timed out'); })]);
      } finally { cdp.off('Target.receivedMessageFromTarget', receive); }
    };
  }
  const metrics = `(() => {
    const root = document.documentElement;
    const body = document.body;
    const titles = [...document.querySelectorAll('#recent a')];
    const link = document.querySelector('.library-link a');
    const rgb = color => color.match(/[\\d.]+/g).map(Number);
    const [r,g,b] = rgb(getComputedStyle(body).backgroundColor);
    const luminance = components => components.reduce((sum, n, i) => {
      const v = n/255;
      return sum + [.2126,.7152,.0722][i] * (v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4);
    }, 0);
    const color = getComputedStyle(link);
    const [lr,lg,lb,alpha=1] = rgb(color.backgroundColor);
    const contrast = [luminance(rgb(color.color)), luminance([r,g,b].map((n,i)=>[lr,lg,lb][i]*alpha+n*(1-alpha)))].sort((a,b)=>b-a);
    const links = [...document.querySelectorAll('a')];
    const header = document.querySelector('.masthead');
    return { width:innerWidth, height:innerHeight, contentWidth:root.clientWidth, scrollWidth:root.scrollWidth,
      headerHeight:header.getBoundingClientRect().height, headerText:header.textContent.trim(),
      contentHeight:root.scrollHeight, bodyWidth:body.offsetWidth, dark:r<100,
      contrast:(contrast[0]+.05)/(contrast[1]+.05), titleHeight:titles[0]?.offsetHeight,
      workLinks:links.filter(a=>a.getBoundingClientRect().width>0 && a.getBoundingClientRect().right <= root.clientWidth).length,
      allLinks:links.length, recent:titles.length };
  })()`;
  let view = await openPopup();
  await wait(() => view('document.querySelectorAll("#recent a").length === 5'), 'recent fixture did not load');
  const measured = await view(metrics);
  console.log(`Chrome native toolbar ${dark ? 'dark' : 'light'}: ${JSON.stringify(measured)}`);
  if (process.env.FUDOKI_TOOLBAR_SCREENSHOT) shell('import', '-window', 'root', process.env.FUDOKI_TOOLBAR_SCREENSHOT);
  assert.ok(measured.width >= 350 && measured.width <= 390, 'native toolbar popup should request about 360 CSS px');
  assert.equal(measured.scrollWidth, measured.contentWidth, 'should not scroll horizontally');
  assert.equal(measured.dark, dark);
  assert.ok(measured.headerHeight <= 36, `popup header must fit in a compact row, got ${measured.headerHeight}px`);
  assert.equal(measured.headerText, 'Fudoki');
  assert.ok(measured.contrast >= 4.5, 'shortcut text must have 4.5:1 contrast');
  assert.equal(measured.workLinks, measured.allLinks, 'links fit, including dense recent titles');
  assert.ok(measured.titleHeight >= 50, 'unbroken long recent title wraps');
  // Exercise responsive content separately from native popup's natural sizing.
  await view('document.documentElement.style.width = "240px"');
  const constrained = await view(`[document.body.offsetWidth, document.body.scrollWidth, ...[...document.querySelectorAll('.library-link a')].map(link => link.offsetHeight)]`);
  assert.deepEqual(constrained, [240, 240, 40], 'the article shortcut fits without clipping in a constrained panel');
  await view('document.documentElement.style.removeProperty("width")');

  const active = () => view('document.activeElement.id || document.activeElement.getAttribute("href")');
  press('Tab');
  assert.equal(await active(), '../index.html?view=list');
  assert.notEqual(await view('getComputedStyle(document.activeElement).outlineStyle'), 'none');
  press('Tab'); assert.equal(await active(), 'options.html#page-translation');
  while (await active() === 'options.html#page-translation' || await active() === 'page-translation-toggle') press('Tab');
  assert.equal(await active(), 'site');
  await wait(() => view('document.querySelector("#site").getAttribute("aria-checked") === "true" && document.querySelector("#all-sites-mode").value === "direct"'), 'fresh install defaults to direct display on all sites');
  press('Tab', 'Home');
  await wait(() => view('document.querySelector("#all-status").textContent.includes("オフ") && !document.querySelector("#site").hasAttribute("aria-disabled")'), 'turn off the default global mode');
  press('shift+Tab'); assert.equal(await active(), 'site');
  press('space');
  await wait(() => view('document.querySelector("#site").getAttribute("aria-checked") === "true"'), 'keyboard enables only this site');
  assert.equal(await active(), 'site', 'site switch keeps keyboard focus');
  press('Tab'); assert.equal(await active(), 'all-sites-mode');
  press('Down');
  await wait(() => view('document.querySelector("#all-status").textContent.includes("カードを表示")'), 'global direct mode');
  assert.equal(await active(), 'all-sites-mode');
  press('Down');
  await wait(() => view('document.querySelector("#all-status").textContent.includes("アイコンを表示")'), 'global icon mode');
  await wait(() => view('!document.querySelector("#site").hasAttribute("aria-disabled")'), 'global change settles before next action');
  press('shift+Tab'); assert.equal(await active(), 'site');
  press('space');
  await wait(() => view('document.querySelector("#site").getAttribute("aria-checked") === "false" && !document.querySelector("#site").hasAttribute("aria-disabled")'), 'keyboard excludes this site in global mode');
  press('Tab', 'Home');
  await wait(() => view('document.querySelector("#all-status").textContent.includes("オフ") && !document.querySelector("#site").hasAttribute("aria-disabled")'), 'global off mode');
  assert.ok(await view('document.querySelector("#site").getAttribute("aria-checked") === "true"'), 'global off preserves the explicit site setting');
  press('Escape');
  await wait(async () => !await targetFor(), 'Escape dismisses actual popup');

  for (const [href, path] of [
    ['../index.html?view=list','/index.html?view=list'],
    ['options.html','/extension/options.html'], ['sync.html','/extension/sync.html']
  ]) {
    await page.bringToFront(); view = await openPopup();
    await wait(() => view('document.querySelectorAll("#recent a").length === 5 && !document.querySelector("#all-sites-mode").disabled'), 'loaded shortcut list');
    await view(`document.querySelector('a[href="${href}"]').focus()`);
    press('Return');
    const newTab = await wait(() => context.pages().find(tab => tab.url() === `chrome-extension://${id}${path}`), `opens ${path}`);
    await newTab.close();
    await wait(async () => !await targetFor(), 'shortcut dismisses native popup');
  }
  console.log('Native toolbar PASS: dimensions, contrast, long titles, keyboard and focus, this-site and global settings, shortcuts and Escape');
} finally {
  await context?.close();
  fixture.close();
  await rm(unpacked, { recursive:true, force:true });
}
