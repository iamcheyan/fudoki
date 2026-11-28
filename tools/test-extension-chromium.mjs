// Install playwright-core separately, then set PLAYWRIGHT_CORE to its entry path if needed.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const [executablePath = '/usr/bin/google-chrome', flavor = 'chrome'] = process.argv.slice(2);
assert.ok(['chrome', 'edge'].includes(flavor));
const root = fileURLToPath(new URL(`../dist/extension-${flavor}/`, import.meta.url));
const fixture = '日本語を勉強します。4月20日（東京）へ行った。';
const fixtureServer = createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<title>Fudoki テスト</title><p id="jp">${fixture}</p><input id="private" value="秘密の文章です">`);
});
const testDir = await mkdtemp(join(tmpdir(), 'fudoki-e2e-'));
let context;
try {
  await new Promise((resolve) => fixtureServer.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${fixtureServer.address().port}/`;
  // No permission dialogs in headless automation: use an ephemeral copy with
  // localhost preapproved. The installed app never requests a host at install time.
  const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
  assert.equal(manifest.host_permissions, undefined);
  for (const path of ['worker.js', 'index.html', 'static', 'extension']) await cp(join(root, path), join(testDir, path), { recursive: true });
  await writeFile(join(testDir, 'manifest.json'), JSON.stringify({ ...manifest, host_permissions: ['http://127.0.0.1/*'] }));
  context = await chromium.launchPersistentContext('', {
    executablePath, args: ['--enable-unsafe-extension-debugging', '--disable-dev-shm-usage'], ignoreDefaultArgs: ['--disable-extensions']
  });
  const session = await context.browser().newBrowserCDPSession();
  const { id } = await session.send('Extensions.loadUnpacked', { path: testDir });
  const [page] = context.pages();
  const errors = [];
  context.on('page', (tab) => tab.on('pageerror', (error) => errors.push(error.message)));
  await page.goto(url);
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/extension/popup.html`);
  const pattern = 'http://127.0.0.1/*';
  // A toolbar popup gets the active tab; a normal extension tab does not. Use
  // the same background message explicitly, with the real fixture tab ID.
  const setSite = (enabled) => popup.evaluate(async ({ url, pattern, enabled }) => {
    const [tab] = await chrome.tabs.query({ url: `${url}*` });
    return chrome.runtime.sendMessage({ type: 'fudoki:set-site', tabId: tab.id, pattern, enabled });
  }, { url, pattern, enabled });
  assert.deepEqual(await setSite(true), { ok: true });
  await page.bringToFront();
  await page.reload();
  await page.waitForTimeout(300);
  const card = page.locator('#fudoki-selection-card');
  async function select() {
    await page.locator('#jp').evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    });
    await page.keyboard.press('Shift');
  }
  await select();
  await card.waitFor({ state: 'visible' });
  const savedTitle = 'Fudoki テスト';
  const doc = await popup.evaluate(async () => (await chrome.storage.local.get('fudoki:texts'))['fudoki:texts']?.[0]);
  assert.equal(doc, undefined, 'must not save before user action');
  // Closed Shadow DOM: use Chrome DevTools to inspect accessibility-neutral DOM
  // and physical clicks for the actual (trusted-event-only) save interaction.
  const cdp = await context.newCDPSession(page);
  await cdp.send('DOM.enable');
  const findNode = (node, predicate) => predicate(node) ? node : [...(node.children ?? []), ...(node.shadowRoots ?? [])]
    .map((child) => findNode(child, predicate)).find(Boolean);
  async function snapshot() {
    const tree = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })).root;
    const host = findNode(tree, (n) => n.attributes?.some((value, i) => value === 'id' && n.attributes[i + 1] === 'fudoki-selection-card'));
    return host?.shadowRoots?.[0];
  }
  const toText = (node) => node ? (node.nodeType === 3 ? node.nodeValue : (node.children ?? []).map(toText).join('')) : '';
  let shadow;
  for (let i = 0; i < 100; i++) {
    shadow = await snapshot();
    if (toText(shadow).includes('にほんご')) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.match(toText(shadow), /にほんご/);
  for (const [surface, reading] of [['4月', 'しがつ'], ['20日', 'はつか'], ['東京', 'とうきょう'], ['行った', 'いった']]) {
    assert.ok(findNode(shadow, (node) => node.nodeName === 'RUBY' && toText(node) === surface + reading), `${surface} must be a single word with reading ${reading}`);
  }
  const geometry = await page.evaluate(() => {
    const selection = getSelection();
    const range = selection.getRangeAt(0).getBoundingClientRect();
    const panel = document.querySelector('#fudoki-selection-card').getBoundingClientRect();
    return { selection: selection.toString(), unchanged: document.querySelector('#jp').textContent, below: panel.top >= range.bottom, fits: panel.bottom <= innerHeight };
  });
  assert.deepEqual(geometry, { selection: fixture, unchanged: fixture, below: true, fits: true });
  const save = findNode(shadow, (n) => n.nodeName === 'BUTTON' && /保存|文章库/.test(toText(n)));
  assert.ok(save, 'card save button');
  const { model: { border } } = await cdp.send('DOM.getBoxModel', { nodeId: save.nodeId });
  await page.mouse.click((border[0] + border[4]) / 2, (border[1] + border[5]) / 2);
  const recent = popup.getByRole('link', { name: savedTitle });
  await recent.waitFor();
  const data = await popup.evaluate(async () => (await chrome.storage.local.get('fudoki:texts'))['fudoki:texts']);
  assert.equal(data.length, 1);
  assert.equal(data[0].sourceUrl, url);
  assert.equal(data[0].content, fixture);
  const library = await context.newPage();
  await library.goto(await recent.getAttribute('href'));
  await library.getByText(savedTitle, { exact: true }).first().waitFor();
  await library.locator('a').filter({ hasText: /原文|Source|出典/ }).first().waitFor({ timeout: 8000 });
  await library.reload();
  await library.getByText(savedTitle, { exact: true }).first().waitFor();
  await setSite(false);
  await page.bringToFront();
  await page.keyboard.press('Escape');
  await page.reload();
  await select();
  assert.equal(await card.count(), 0, 'must not auto-open after disabling site');
  assert.deepEqual(errors, []);
  console.log(`${flavor} PASS: registered site → offline kana → explicit save → recent list → reopened source/article → disabled site`);
} finally {
  await context?.close();
  fixtureServer.close();
  await rm(testDir, { recursive: true, force: true });
}
