// Set PLAYWRIGHT_CORE to a local playwright-core entry point if needed.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const root = fileURLToPath(new URL('../dist/extension-chrome', import.meta.url));
const remote = 'https://api.openai.com/v1/chat/completions';
const key = 'mock-translation-key';
const testOllama = process.env.FUDOKI_TEST_OLLAMA === '1';
const loopbackRequests = [];
const loopback = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  loopbackRequests.push({ path: req.url, auth: req.headers.authorization, body: JSON.parse(body) });
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ choices: [{ message: { content: 'Mock local translation' }, finish_reason: 'stop' }] }));
});
const markup = '<img id="provider-markup" src=x onerror=alert(1)>';
const server = createServer((req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<main><p id="first">初めの <a href="#kept">段落</a><span style="display:contents;visibility:hidden">隠しテキスト</span> です。</p>
    <p hidden>非公開の段落</p><p style="opacity:0">透明な段落</p>
    <form><p>フォームの内容</p><input value="秘密の値"></form>
    <div contenteditable><p>編集中の段落</p></div>
    <p translate="no">翻訳禁止の段落</p><p>${'長'.repeat(1601)}</p>
    <div style="height:2000px"></div><p id="last">スクロール後の段落です。</p>
    <div style="height:1300px"></div><p id="late">応答待ちの段落です。</p></main>`);
});
const profile = await mkdtemp(join(tmpdir(), 'fudoki-translation-'));
let context;
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  if (testOllama) await new Promise((resolve, reject) => loopback.once('error', reject).listen(11434, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  context = await chromium.launchPersistentContext(profile, {
    executablePath: process.argv[2] || '/usr/bin/google-chrome',
    args: ['--enable-unsafe-extension-debugging', '--disable-dev-shm-usage', '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    ignoreDefaultArgs: ['--disable-extensions'], viewport: { width: 700, height: 500 }
  });
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: root });
  context.setDefaultTimeout(7000);
  const errors = [];
  for (const tab of context.pages()) tab.on('pageerror', error => errors.push(error.message));
  context.on('page', tab => tab.on('pageerror', error => errors.push(error.message)));
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await worker.evaluate(({ markup, remote, key }) => {
    globalThis.translationCalls = [];
    const fetch = globalThis.fetch.bind(globalThis);
    globalThis.fetch = async (url, init) => {
      if (url === 'http://127.0.0.1:11434/v1/chat/completions') return fetch(url, init);
      if (url !== remote || init.headers.Authorization !== `Bearer ${key}`) throw new Error('Unexpected provider destination or auth');
      const text = JSON.parse(init.body).messages.at(-1).content;
      globalThis.translationCalls.push(text);
      if (text.startsWith('応答待ち')) await new Promise(resolve => {
        globalThis.releaseTranslation = resolve;
        init.signal.addEventListener('abort', () => { globalThis.translationAborted = true; }, { once: true });
      });
      return Response.json({ choices: [{ message: { content: markup }, finish_reason: 'stop' }] });
    };
  }, { markup, remote, key });
  const page = context.pages()[0];
  await page.goto(url);
  const options = await context.newPage();
  await options.goto(`chrome-extension://${id}/extension/options.html#page-translation`);
  const openai = options.locator('[data-page-provider="openai"]');
  assert.equal(await openai.count(), 1, 'page translation settings are installed');
  const settings = await options.evaluate(() => chrome.runtime.sendMessage({ type: 'fudoki:page-translation:settings-get' }));
  assert.equal(settings?.ok, true, `settings section must authorize its own extension page (${settings?.error})`);
  assert.equal(settings.provider, 'off');
  assert.equal(await options.locator('#page-translation-key').getAttribute('type'), 'password');
  await openai.click();
  await options.locator('#page-translation-key').fill(key);
  await options.locator('#page-translation-save').click();
  await options.locator('#page-translation-settings-status').getByText('このセッションに保存しました。').waitFor();
  assert.equal(await options.locator('#page-translation-key').inputValue(), '');

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/extension/popup.html`);
  const send = (action) => popup.evaluate(async ({ url, action }) => {
    const [tab] = await chrome.tabs.query({ url: `${url}*` });
    return chrome.runtime.sendMessage({ type: `fudoki:page-translation:${action}`, tabId: tab.id, url });
  }, { url, action });
  await page.bringToFront();
  assert.deepEqual(await send('status'), { ok: true, active: false, provider: 'openai' });
  assert.deepEqual(await worker.evaluate(() => translationCalls), []);
  assert.deepEqual(await send('toggle'), { ok: true, active: true });
  const first = page.locator('#first + [data-fudoki-page-translation]');
  await first.waitFor();
  assert.equal(await first.textContent(), markup);
  assert.equal(await page.locator('#provider-markup').count(), 0);
  assert.deepEqual(await worker.evaluate(() => translationCalls), ['初めの 段落 です。']);

  const probe = await popup.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url: `${url}*` });
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: async () => {
      let readable = false;
      try { readable = Boolean((await chrome.storage.session.get(null))['fudoki:pageTranslationSettings']); } catch { /* Trusted contexts only. */ }
      const settings = await chrome.runtime.sendMessage({ type: 'fudoki:page-translation:settings-get' });
      const local = (await chrome.storage.local.get(null))['fudoki:pageTranslationSettings'];
      return { readable, settingsDenied: settings?.ok === false, localAbsent: local === undefined };
    } });
    return result;
  }, url);
  assert.deepEqual(probe, { readable: false, settingsDenied: true, localAbsent: true });

  await page.locator('#last').scrollIntoViewIfNeeded();
  await page.locator('#last + [data-fudoki-page-translation]').waitFor();
  assert.deepEqual(await worker.evaluate(() => translationCalls), ['初めの 段落 です。', 'スクロール後の段落です。']);
  await page.locator('#late').scrollIntoViewIfNeeded();
  for (let i = 0; i < 100 && (await worker.evaluate(() => translationCalls.length)) < 3; i++) await page.waitForTimeout(25);
  assert.equal(await worker.evaluate(() => translationCalls.length), 3);
  assert.deepEqual(await send('toggle'), { ok: true, active: false });
  assert.equal(await worker.evaluate(() => translationAborted), true);
  await worker.evaluate(() => releaseTranslation());
  await first.waitFor({ state: 'detached' });
  assert.equal(await page.locator('[data-fudoki-page-translation]').count(), 0);
  assert.equal(await page.locator('#first a').getAttribute('href'), '#kept');
  assert.equal(await page.locator('#first').innerText(), '初めの 段落 です。');
  if (testOllama) {
    await options.locator('[data-page-provider="ollama"]').click();
    await options.locator('#page-translation-model').fill('mock-local-model');
    await options.locator('#page-translation-save').click();
    await options.locator('#page-translation-settings-status').getByText('このセッションに保存しました。').waitFor();
    await page.bringToFront();
    await page.evaluate(() => window.scrollTo(0, 0));
    assert.deepEqual(await send('toggle'), { ok: true, active: true });
    await page.getByText('Mock local translation', { exact: true }).waitFor();
    assert.equal(loopbackRequests.length, 1);
    assert.equal(loopbackRequests[0].path, '/v1/chat/completions');
    assert.equal(loopbackRequests[0].auth, undefined);
    assert.equal(loopbackRequests[0].body.model, 'mock-local-model');
    console.log('Chromium reached the loopback mock through the packaged extension CSP.');
  }
  assert.deepEqual(errors, []);
  console.log('Chromium mock verified consent, credential isolation, visible-first and scroll translation, plain-text output and restoration.');
} finally {
  await context?.close();
  server.close();
  loopback.close();
  await rm(profile, { force: true, recursive: true });
}
