// Install playwright-core separately, then set PLAYWRIGHT_CORE to its entry path if needed.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const [executablePath = '/usr/bin/google-chrome', flavor = 'chrome'] = process.argv.slice(2);
assert.ok(['chrome', 'edge'].includes(flavor));
const root = process.env.FUDOKI_EXTENSION_DIR || fileURLToPath(new URL(`../dist/extension-${flavor}/`, import.meta.url));
const fixture = '日本語を勉強します。4月20日（東京）へ行った。　\t  製品情報\n\n販売サイト一覧';
const fixtureServer = createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<title>Fudoki テスト</title><p id="jp" style="margin-top:220px;white-space:pre-wrap;letter-spacing:4px;word-spacing:6px;text-align:justify;font-size:32px">${fixture}</p><p id="en">The quick brown fox jumps over the lazy dog.</p><p id="mixed">日本語 learning is fun.</p><p id="en-words">“Beautiful,” beauti qzxuvxyz.</p><p id="en-missing">qzxuvxyz</p><p id="phrase-ja">こんにちは。</p><p id="phrase-en">Hello.</p><p id="phrase-zh">你好。</p><input id="private" value="秘密の文章です"><div style="height:1200px"></div>`);
});
const testDir = await mkdtemp(join(tmpdir(), 'fudoki-e2e-'));
let context;
try {
  await run();
} finally {
  await context?.close();
  fixtureServer.close();
  await rm(testDir, { recursive: true, force: true });
}

async function run() {
  await new Promise((resolve) => fixtureServer.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${fixtureServer.address().port}/`;
  // Exercise the real packaged permission configuration on a fresh install.
  for (const path of ['manifest.json', 'worker.js', 'index.html', 'static', 'extension']) await cp(join(root, path), join(testDir, path), { recursive: true });
  context = await chromium.launchPersistentContext('', {
    executablePath, args: ['--enable-unsafe-extension-debugging', '--disable-dev-shm-usage', '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'], ignoreDefaultArgs: ['--disable-extensions'],
    ...(process.env.FUDOKI_NARROW ? { viewport: { width: 390, height: 844 }, colorScheme: 'dark' } : {})
  });
  const session = await context.browser().newBrowserCDPSession();
  const { id } = await session.send('Extensions.loadUnpacked', { path: testDir });
  const [page] = context.pages();
  const errors = [];
  context.on('page', (tab) => tab.on('pageerror', (error) => errors.push(error.message)));
  await page.goto(url);
  const popup = await context.newPage();
  const popupUrl = `chrome-extension://${id}/extension/popup.html`;
  await popup.goto(popupUrl);
  // Installation initializes preferences asynchronously. Reload after registration
  // so the popup reads the initialized values even if its first read ran early.
  await popup.waitForFunction(async () => (await chrome.scripting.getRegisteredContentScripts({ ids:['fudoki-auto'] })).length === 1);
  await popup.reload();
  assert.equal(await popup.locator('html').getAttribute('lang'), 'ja');
  const manifestReadback = await popup.evaluate(() => chrome.runtime.getManifest());
  assert.match(manifestReadback.name, /日本語のテキスト解析/);
  assert.equal(manifestReadback.options_ui.page, 'extension/options.html');
  if (process.env.FUDOKI_POPUP_SCREENSHOT) await popup.screenshot({ path:process.env.FUDOKI_POPUP_SCREENSHOT });
  assert.equal(await popup.locator('#site').getAttribute('role'), 'switch', 'single-site automatic display is a switch');
  assert.deepEqual(await popup.locator('#all-sites-mode option').evaluateAll(nodes => nodes.map(node => node.value)), ['off', 'direct', 'icon']);
  const secondary = await context.newPage();
  for (const [path, heading] of [['sync.html', 'GitHub 双方向同期'], ['backup.html', 'GitHub バックアップと復元']]) {
    await secondary.goto(new URL(path, popup.url()).href);
    assert.equal(await secondary.locator('html').getAttribute('lang'), 'ja');
    await secondary.getByRole('heading', { name: heading, exact: true }).waitFor();
  }
  await secondary.close();
  const pattern = 'http://127.0.0.1/*';
  // A toolbar popup gets the active tab; a normal extension tab does not. Use
  // the same background message explicitly, with the real fixture tab ID.
  const setSite = (enabled) => popup.evaluate(async ({ url, pattern, enabled }) => {
    const [tab] = await chrome.tabs.query({ url: `${url}*` });
    return chrome.runtime.sendMessage({ type: 'fudoki:set-site', tabId: tab.id, pattern, enabled });
  }, { url, pattern, enabled });
  const card = page.locator('#fudoki-selection-card');
  await popup.waitForFunction(() => {
    const select = document.querySelector('#all-sites-mode');
    return !select.disabled && select.value === 'direct';
  }, null, { timeout: 5000 });
  assert.equal(await popup.locator('#grant-all-sites').isHidden(), true);
  await page.bringToFront();
  await page.reload();
  await select();
  await card.waitFor({ state:'visible', timeout:5000 });
  assert.equal(await page.locator('#fudoki-selection-toolbar').count(), 0, 'a fresh install opens the card directly');
  await popup.locator('#all-sites-mode').selectOption('off');
  await popup.locator('#all-status').getByText('全サイトでの自動表示をオフにしました。').waitFor();
  await popup.reload();
  await popup.waitForFunction(() => {
    const select = document.querySelector('#all-sites-mode');
    return !select.disabled && select.value === 'off';
  });
  assert.deepEqual(await setSite(true), { ok: true });
  await page.bringToFront();
  await page.reload();
  await page.waitForTimeout(300);
  async function selectFrom(selector) {
    await page.locator(selector).evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    });
    await page.keyboard.press('Shift');
  }
  function select() { return selectFrom('#jp'); }
  let worker;
  if (!process.env.FUDOKI_BENCHMARK) {
    worker = context.serviceWorkers().find((item) => item.url() === `chrome-extension://${id}/worker.js`);
    assert.ok(worker, 'test extension background worker');
    await worker.evaluate(() => {
      globalThis.fudokiTestReadingRequests = 0;
      chrome.runtime.onMessage.addListener((message) => {
        if (message?.type === 'fudoki:reading') globalThis.fudokiTestReadingRequests++;
      });
    });
  }
  const selectionStarted = performance.now();
  await select();
  await card.waitFor({ state: 'visible' });
  const cardShown = performance.now();
  const savedTitle = 'Fudoki テスト';
  const doc = await popup.evaluate(async () => (await chrome.storage.local.get('fudoki:texts'))['fudoki:texts']?.[0]);
  assert.equal(doc, undefined, 'must not save before user action');
  // Closed Shadow DOM: use Chrome DevTools to inspect accessibility-neutral DOM
  // and physical clicks for the actual (trusted-event-only) save interaction.
  const cdp = await context.newCDPSession(page);
  await cdp.send('DOM.enable', { includeWhitespace: 'all' });
  const findNode = (node, predicate) => {
    if (!node) return undefined;
    if (predicate(node)) return node;
    return [...(node.children ?? []), ...(node.shadowRoots ?? [])].map((child) => findNode(child, predicate)).find(Boolean);
  };
  async function snapshot() {
    const tree = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })).root;
    const host = findNode(tree, (n) => n.attributes?.some((value, i) => value === 'id' && n.attributes[i + 1] === 'fudoki-selection-card'));
    return host?.shadowRoots?.[0];
  }
  const toText = (node) => node ? (node.nodeType === 3 ? node.nodeValue : (node.children ?? []).map(toText).join('')) : '';
  let shadow = await snapshot();
  const initialText = toText(shadow);
  async function waitForKana() {
    for (let i = 0; i < 300; i++) {
      const current = await snapshot();
      if (toText(current).includes('にほんご')) return current;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail('the card did not show its Japanese reading');
  }
  shadow = await waitForKana();
  const cold = Math.round(performance.now() - selectionStarted);
  if (process.env.FUDOKI_BENCHMARK) {
    const warm = [];
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Escape');
      await card.waitFor({ state: 'detached' });
      const started = performance.now();
      await select();
      await waitForKana();
      warm.push(Math.round(performance.now() - started));
    }
    console.log(JSON.stringify({ cardMs: Math.round(cardShown - selectionStarted), firstKanaMs: cold, repeatKanaMs: warm }));
    return;
  }
  console.log(`${flavor}: first annotated selection in ${cold} ms`);
  assert.match(initialText, /日本語/, 'show the selection itself, never a dictionary-loading placeholder');
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'detached' });
  await select();
  shadow = await waitForKana();
  assert.equal(await worker.evaluate(() => globalThis.fudokiTestReadingRequests), 1,
    'reopening the same selection should not ask the background to tokenize it twice');
  await page.keyboard.press('Escape');
  await card.waitFor({ state:'detached' });
  await selectFrom('#en');
  await card.waitFor({ state:'visible' });
  shadow = await snapshot();
  assert.match(toText(shadow), /The quick brown fox jumps over the lazy dog/);
  assert.match(toText(shadow), /英語の辞書/);
  if (process.env.FUDOKI_EN_SCREENSHOT) {
    await waitForReading(node => findNode(node, item => item.attributes?.some((attr, i) => attr === 'class' && item.attributes[i + 1]?.split(' ').includes('lookup-entry'))));
    await page.screenshot({ path:process.env.FUDOKI_EN_SCREENSHOT });
  }
  assert.equal(await worker.evaluate(() => globalThis.fudokiTestReadingRequests), 1,
    'English selections should not invoke the Japanese tokenizer');
  await page.keyboard.press('Escape');
  await card.waitFor({ state:'detached' });
  await selectFrom('#mixed');
  await card.waitFor({ state:'visible' });
  shadow = await waitForKana();
  assert.match(toText(shadow), /にほんご日本語.*learning/s);
  assert.doesNotMatch(toText(shadow), /learning（|原文・ふりがな/);
  const beforeDrag = await card.boundingBox();
  const dragX = beforeDrag.x + beforeDrag.width / 2, dragY = beforeDrag.y + 16;
  await page.mouse.move(dragX, dragY);
  await page.mouse.down();
  await page.mouse.move(dragX, dragY - 70, { steps:5 });
  await page.mouse.up();
  assert.ok((await card.boundingBox()).y < beforeDrag.y - 50, 'dragging the header moves the card');
  assert.equal(await page.evaluate(() => getSelection().toString()), '日本語 learning is fun.');
  await page.keyboard.press('Escape');
  await card.waitFor({ state:'detached' });
  await select();
  shadow = await waitForKana();
  const hasClass = (node, value) => node.attributes?.some((attr, i) => attr === 'class' && node.attributes[i + 1]?.split(' ').includes(value));
  for (const [surface, reading] of [['4月', 'しがつ'], ['20日', 'はつか'], ['東京', 'とうきょう'], ['行った', 'いった']]) {
    const word = findNode(shadow, (node) => hasClass(node, 'word') && toText(node) === surface);
    assert.ok(word, `${surface} remains a single clickable word`);
    assert.ok(toText(findNode(shadow, (node) => hasClass(node, 'word-group') && toText(node).includes(surface))).includes(reading), `${surface} has its reading above the word`);
  }
  // Copying keeps the kana in parentheses, without nesting existing brackets.
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url });
  const cardHeader = findNode(shadow, node => hasClass(node, 'card-header'));
  const copyButton = findNode(cardHeader, node => node.nodeName === 'BUTTON' && node.attributes?.some((attr, i) => attr === 'aria-label' && node.attributes[i + 1] === '選択テキストをコピー'));
  assert.ok(copyButton, 'the card header offers the original-text copy button');
  assert.ok(!findNode(shadow, node => hasClass(node, 'section-label') && toText(node) === '日本語'));
  const requestsBeforeCopy = await worker.evaluate(() => globalThis.fudokiTestReadingRequests);
  const { model: { border: copyBox } } = await cdp.send('DOM.getBoxModel', { nodeId: copyButton.nodeId });
  await page.mouse.click((copyBox[0] + copyBox[4]) / 2, (copyBox[1] + copyBox[5]) / 2);
  await page.waitForTimeout(250);
  const copiedSelection = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(copiedSelection, /日本語（にほんご）/, 'copied Japanese annotates kana in parentheses');
  assert.doesNotMatch(copiedSelection, /（[^）]*（/, 'copied text never nests parentheses');
  assert.ok(copiedSelection.includes('\n'), 'copied text keeps its paragraph breaks');
  assert.doesNotMatch(copiedSelection, / {2,}/, 'copied text has no padded spaces');
  assert.equal(await worker.evaluate(() => globalThis.fudokiTestReadingRequests), requestsBeforeCopy, 'copying does not re-tokenize');
  const readOutput = () => page.evaluate(() => {
    // Shadow remains closed to regular pages; CDP supplies the internals separately.
    const panel = document.querySelector('#fudoki-selection-card');
    return { exposed: panel.shadowRoot !== null, width: panel.getBoundingClientRect().width };
  });
  assert.equal((await readOutput()).exposed, false);
  const readingArea = findNode(shadow, (node) => hasClass(node, 'reading'));
  const sourceWords = findNode(readingArea, node => hasClass(node, 'source-words'));
  assert.match(toText(sourceWords), /^にほんご日本語 を /);
  assert.doesNotMatch(toText(sourceWords), / {2,}|[\u3000\t\n]/);
  const styleOf = async (node) => {
    const { object } = await cdp.send('DOM.resolveNode', { nodeId: node.nodeId });
    const { result } = await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId,
      functionDeclaration: `function () { const s = getComputedStyle(this); return { font: s.fontSize, letter: s.letterSpacing, word: s.wordSpacing, boxShadow: s.boxShadow, background: s.backgroundColor, color: s.color, scroll: this.scrollWidth, width: this.clientWidth }; }`, returnByValue: true });
    return result.value;
  };
  const defaultStyle = await styleOf(readingArea);
  const details = findNode(shadow, (node) => hasClass(node, 'word-annotations'));
  assert.ok(Math.abs(parseFloat((await styleOf(details)).font) - parseFloat(defaultStyle.font) * .68) < .02, 'kana and romaji are smaller annotations above the word card');
  assert.ok(Math.abs(parseFloat(defaultStyle.font) - 10 * 4 / 3) < .02, 'the default card uses compact 10pt text');
  assert.ok((await readOutput()).width <= 400, 'the popup is at most 400 CSS pixels wide');
  assert.equal(defaultStyle.letter, 'normal');
  assert.ok(['normal', '0px'].includes(defaultStyle.word));
  assert.equal(defaultStyle.scroll, defaultStyle.width);
  const geometry = await page.evaluate(() => {
    const selection = getSelection();
    const range = selection.getRangeAt(0).getBoundingClientRect();
    const panel = document.querySelector('#fudoki-selection-card').getBoundingClientRect();
    return { selection: selection.toString(), unchanged: document.querySelector('#jp').textContent, below: panel.top >= range.bottom, fits: panel.bottom <= innerHeight };
  });
  assert.deepEqual(geometry, { selection: fixture, unchanged: fixture, below: true, fits: true });
  // Opening the disclosure must neither navigate nor contact any provider.
  const sourcePageRequests = [];
  context.on('request', request => {
    if (/^https:\/\/(?:www\.bing\.com|dict\.youdao\.com|fanyi\.youdao\.com)\//.test(request.url())) {
      sourcePageRequests.push(request.url());
    }
  });
  const clickCardNode = async (node) => {
    assert.ok(node, 'card control is present');
    await cdp.send('DOM.scrollIntoViewIfNeeded', { backendNodeId:node.backendNodeId });
    const { model:{ border:box } } = await cdp.send('DOM.getBoxModel', { backendNodeId:node.backendNodeId });
    await page.mouse.click((box[0] + box[4]) / 2, (box[1] + box[5]) / 2);
  };
  await page.keyboard.press('Escape');
  await page.bringToFront();
  await page.locator('#en-words').scrollIntoViewIfNeeded();
  await context.setOffline(true);
  await selectFrom('#en-words');
  const englishControl = (node, surface) => findNode(node, item => hasClass(item, 'english-word') && toText(item) === surface);
  const lookupSection = node => findNode(node, item => item.attributes?.some((attr, i) => attr === 'class' && item.attributes[i + 1]?.split(' ').includes('lookup-section')));
  const englishReady = await waitForReading(node => englishControl(node, 'Beautiful') && /美しい|Beautiful/i.test(toText(lookupSection(node))));
  assert.equal(lookupSection(englishReady)?.attributes?.includes('hidden'), false, 'matching offline English results remain visible');
  const englishSource = findNode(englishReady, node => hasClass(node, 'source-words'));
  assert.equal(toText(englishSource), '“Beautiful,” beauti qzxuvxyz.');
  assert.equal(englishControl(englishSource, 'beauti'), undefined, 'prefix-only matches remain plain text');
  assert.equal(englishControl(englishSource, 'qzxuvxyz'), undefined, 'missing words remain plain text');
  await clickCardNode(englishControl(englishSource, 'Beautiful'));
  const englishDetail = node => findNode(node, item => hasClass(item, 'token-detail'));
  const englishResult = englishDetail(await waitForReading(node => /美しいうつくしい/.test(toText(englishDetail(node)))));
  assert.equal(toText(findNode(englishResult, node => node.nodeName === 'H2')), 'Beautiful');
  assert.match(toText(englishResult), /English · JMdict.*beautiful/s);
  const { model:{ border:englishBorder } } = await cdp.send('DOM.getBoxModel', { backendNodeId:englishResult.backendNodeId });
  assert.ok(Math.abs(englishBorder[1] - (await card.boundingBox()).y) < 1, 'English detail aligns with the selection card');
  const englishDetailStyle = await styleOf(findNode(englishResult, node => hasClass(node, 'reading')));
  assert.equal(englishDetailStyle.scroll, englishDetailStyle.width, 'English details do not overflow horizontally');
  if (process.env.FUDOKI_EN_DETAIL_SCREENSHOT) await page.screenshot({ path:process.env.FUDOKI_EN_DETAIL_SCREENSHOT });
  await page.keyboard.press('Escape');
  await waitForReading(node => englishDetail(node)?.attributes?.includes('hidden'));
  assert.ok(await card.isVisible(), 'closing English detail returns to the selection');
  await page.keyboard.press('Escape');
  await card.waitFor({ state:'detached' });
  await selectFrom('#en-missing');
  const missingEnglish = await waitForReading(node => lookupSection(node)?.attributes?.includes('hidden'));
  assert.doesNotMatch(toText(lookupSection(missingEnglish)), /一致する英語の単語が見つかりませんでした。/,
    'an empty offline lookup hides the entire notice instead of showing an empty-state line');
  assert.match(toText(missingEnglish), /qzxuvxyz/, 'the original selected text remains visible');
  await page.keyboard.press('Escape');
  await card.waitFor({ state:'detached' });
  await context.setOffline(false);
  await selectFrom('#phrase-en');
  await card.waitFor({ state:'visible' });
  const removedExternalMenu = await snapshot();
  assert.equal(findNode(removedExternalMenu, item => item.attributes?.includes('外部辞書・翻訳')), undefined);
  assert.equal(findNode(removedExternalMenu, item => item.attributes?.includes('fudoki-external-sources')), undefined);
  assert.deepEqual(sourcePageRequests, []);
  console.log(`${flavor}: external dictionary and translation menu is removed`);
  await page.bringToFront();
  await page.keyboard.press('Escape');
  await select();
  await waitForKana();
  const options = await context.newPage();
  const settingsUrl = await popup.getByRole('link', { name: '表示設定' }).getAttribute('href');
  await options.goto(new URL(settingsUrl, popup.url()).href);
  assert.equal(await options.locator('html').getAttribute('lang'), 'ja');
  if (process.env.FUDOKI_OPTIONS_SCREENSHOT) await options.screenshot({ path: process.env.FUDOKI_OPTIONS_SCREENSHOT, fullPage:true });
  await options.getByRole('switch', { name: 'ふりがな（単語の上）', checked: true }).waitFor({ timeout: 3000 });
  await options.getByRole('switch', { name: 'ローマ字（単語の上）' }).click();
  await options.reload();
  await options.getByRole('switch', { name: 'ローマ字（単語の上）', checked: true }).waitFor();
  async function waitForReading(predicate) {
    for (let i = 0; i < 60; i++) {
      const current = await snapshot();
      if (current && predicate(current)) return current;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.fail('card did not update after the display setting changed');
  }
  const onlineSwitch = options.locator('[data-option="youdaoOnline"]');
  await options.evaluate(async () => {
    const key = 'fudoki:cardDisplay';
    const current = (await chrome.storage.local.get(key))[key] || {};
    await chrome.storage.local.set({ [key]:{ ...current, youdaoOnline:true } });
  });
  await options.reload();
  await onlineSwitch.waitFor();
  assert.equal(await onlineSwitch.getAttribute('aria-checked'), 'true');
  await worker.evaluate(() => {
    chrome.permissions.contains = async () => true;
  });
  await worker.evaluate(() => {
    const fetchOriginal = globalThis.fetch.bind(globalThis);
    globalThis.fudokiYoudaoRequests = [];
    globalThis.fetch = async (url, init) => {
      const parsed = new URL(url);
      if (!['dict.youdao.com', 'm.youdao.com'].includes(parsed.hostname)) return fetchOriginal(url, init);
      globalThis.fudokiYoudaoRequests.push(parsed.hostname);
      if (parsed.hostname === 'dict.youdao.com') {
        return Response.json({ ec:{ word:[{ trs:[{ tr:[{ l:{ i:['int. 你好'] } }] }] }] } });
      }
      if (globalThis.fudokiYoudaoFail) return new Response('', { status:503 });
      return new Response('<ul id="translateResult"><li>我喜欢阅读。</li></ul>', { headers:{ 'content-type':'text/html' } });
    };
  });
  await selectFrom('#phrase-en');
  await waitForReading(node => toText(node).includes('英語の辞書'));
  assert.deepEqual(await worker.evaluate(() => globalThis.fudokiYoudaoRequests), ['dict.youdao.com'], 'the default setting queries Youdao for an English word');
  await waitForReading(node => toText(node).includes('int. 你好'));
  assert.deepEqual(await worker.evaluate(() => globalThis.fudokiYoudaoRequests), ['dict.youdao.com'], 'single word only queries Youdao Dictionary');
  await selectFrom('#en');
  await waitForReading(node => toText(node).includes('我喜欢阅读。'));
  assert.deepEqual(await worker.evaluate(() => globalThis.fudokiYoudaoRequests), ['dict.youdao.com', 'm.youdao.com'], 'a sentence receives automatic Chinese translation');
  if (process.env.FUDOKI_YOUDAO_SCREENSHOT) await page.screenshot({ path:process.env.FUDOKI_YOUDAO_SCREENSHOT });
  await worker.evaluate(() => { globalThis.fudokiYoudaoFail = true; });
  await selectFrom('#en');
  await waitForReading(node => toText(node).includes('有道翻訳を取得できませんでした。') &&
    findNode(node, item => hasClass(item, 'lookup-section'))?.attributes?.includes('open'));
  await onlineSwitch.click();
  await waitForReading(node => !toText(node).includes('有道翻訳を取得できませんでした。'));
  await select();
  await waitForKana();
  const phrases = { ja:['日本語', 'こんにちは。'], en:['英語', 'Hello.'], zh:['中国語', '你好。'] };
  const directions = options.getByRole('region', { name:'オフライン翻訳' }).getByRole('switch');
  const translateSwitch = (from, to) => directions.and(options.getByRole('switch', { name:`${phrases[from][0]} → ${phrases[to][0]}`, exact:true }));
  const translateButton = (node, target) => findNode(node, item => item.nodeName === 'BUTTON' &&
    item.attributes?.includes(`オフラインで${phrases[target][0]}に翻訳`) && !item.attributes?.includes('hidden'));
  const translation = node => findNode(node, item => hasClass(item, 'translation'));
  const clickTranslate = async (node, target) => {
    const button = translateButton(node, target);
    assert.ok(button, `visible offline action for ${target}`);
    const { model:{ border:box } } = await cdp.send('DOM.getBoxModel', { nodeId:button.nodeId });
    await page.mouse.click((box[0] + box[4]) / 2, (box[1] + box[5]) / 2);
  };
  assert.equal(await directions.count(), 6, 'each translation direction has its own switch');
  assert.equal(await directions.and(options.getByRole('switch', { checked:false })).count(), 6);
  await options.evaluate(async () => {
    const key = 'fudoki:cardDisplay';
    await chrome.storage.local.set({ [key]:{ ...(await chrome.storage.local.get(key))[key], autoTranslate:true } });
  });
  await options.reload();
  await translateSwitch('ja', 'en').waitFor();
  assert.equal(await directions.and(options.getByRole('switch', { checked:false })).count(), 6, 'legacy autoTranslate does not opt in');
  assert.equal(await options.getByRole('heading', { name:'オンライン翻訳' }).count(), 0);
  assert.equal(translateButton(await snapshot(), 'en'), undefined, 'disabled by default, even with legacy storage');
  await translateSwitch('ja', 'en').click();
  await waitForReading(node => translateButton(node, 'en'));
  assert.equal(translateButton(await snapshot(), 'zh'), undefined, 'enabling one direction does not enable another');
  const stored = await options.evaluate(async () => (await chrome.storage.local.get('fudoki:cardDisplay'))['fudoki:cardDisplay']);
  assert.equal(Object.hasOwn(stored, 'autoTranslate'), false, 'saving preferences drops the legacy field');
  for (const from of Object.keys(phrases)) {
    for (const to of Object.keys(phrases)) {
      if (from !== to && !(from === 'ja' && to === 'en')) await translateSwitch(from, to).click();
    }
  }
  await options.reload();
  await options.getByRole('switch', { name:'日本語 → 英語', checked:true }).waitFor();
  assert.equal(await directions.and(options.getByRole('switch', { checked:true })).count(), 6, 'directions persist');
  await page.bringToFront();
  await context.setOffline(true);
  for (const from of Object.keys(phrases)) {
    await page.keyboard.press('Escape');
    await card.waitFor({ state:'detached' });
    await selectFrom(`#phrase-${from}`);
    await card.waitFor({ state:'visible' });
    shadow = await snapshot();
    assert.equal(toText(translation(shadow)), '', 'the phrasebook is manual');
    assert.equal(translateButton(shadow, from), undefined, 'no same-language direction');
    for (const to of Object.keys(phrases)) {
      if (from === to) continue;
      await clickTranslate(shadow, to);
      shadow = await waitForReading(node => toText(translation(node)?.children?.at(-1)) === phrases[to][1]);
      if (from === 'ja' && to === 'en' && process.env.FUDOKI_TRANSLATION_SCREENSHOT) {
        await page.screenshot({ path:process.env.FUDOKI_TRANSLATION_SCREENSHOT });
      }
    }
  }
  await selectFrom('#en');
  shadow = await waitForReading(node => toText(node).includes('The quick brown fox'));
  await clickTranslate(shadow, 'ja');
  shadow = await waitForReading(node => toText(translation(node)).includes('収録されていません'));
  assert.equal(findNode(translation(shadow), item => item.nodeName === 'A'), undefined, 'phrase misses never offer a remote fallback');
  assert.match(toText(shadow), /英語の辞書/);
  await translateSwitch('en', 'ja').click();
  await waitForReading(node => !translateButton(node, 'ja') && !toText(translation(node)));
  await context.setOffline(false);
  for (const from of Object.keys(phrases)) {
    for (const to of Object.keys(phrases)) {
      if (from !== to && !(from === 'en' && to === 'ja')) await translateSwitch(from, to).click();
    }
  }
  await select();
  await card.waitFor({ state:'visible' });
  const detailedSwitch = options.getByRole('switch', { name:'詳しい分かち書き' });
  await detailedSwitch.click();
  await waitForReading((node) => findNode(node, (item) => item.nodeName === 'BUTTON' && hasClass(item, 'word')));
  await page.keyboard.press('Escape');
  await card.waitFor({ state:'detached' });
  await selectFrom('#mixed');
  await card.waitFor({ state:'visible' });
  shadow = await waitForReading(node => englishControl(node, 'learning') &&
    findNode(node, item => hasClass(item, 'word') && toText(item) === '日本語'));
  await clickCardNode(englishControl(shadow, 'learning'));
  await waitForReading(node => /学習.*がくしゅう/.test(toText(englishDetail(node))));
  await page.keyboard.press('Escape');
  assert.equal(translateButton(shadow, 'en'), undefined, 'turning translation off leaves the mixed-language card intact');
  await page.keyboard.press('Escape');
  await card.waitFor({ state:'detached' });
  await detailedSwitch.click();
  await select();
  await card.waitFor({ state:'visible' });
  const iconMode = options.getByRole('button', { name: 'アイコンを表示' });
  const directMode = options.getByRole('button', { name: '直接ポップアップ' });
  const offMode = options.getByRole('button', { name: '表示しない' });
  await iconMode.click();
  await options.waitForFunction(() => document.querySelector('#status')?.textContent === '設定を保存しました');
  if (process.env.FUDOKI_OPTIONS_SAVED_SCREENSHOT) await options.screenshot({ path:process.env.FUDOKI_OPTIONS_SAVED_SCREENSHOT, fullPage:true });
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'detached' });
  await select();
  await page.locator('#fudoki-selection-toolbar').waitFor({ state: 'visible', timeout: 3000 });
  const toolbarTree = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })).root;
  const toolbarButton = findNode(toolbarTree, node => node.nodeName === 'BUTTON' && node.attributes?.some((attr, i) => attr === 'aria-label' && node.attributes[i + 1] === 'Fudoki で選択テキストを解析'));
  assert.ok(toolbarButton, 'selection toolbar icon appears above selected text');
  const toolbar = page.locator('#fudoki-selection-toolbar');
  const iconSize = await toolbar.evaluate(node => { const rect = node.getBoundingClientRect(); return { width:rect.width, height:rect.height }; });
  assert.deepEqual(iconSize, { width:28, height:28 }, 'the selection icon is compact');
  await page.mouse.wheel(0, 40);
  await page.waitForTimeout(80);
  const positionedToolbar = await toolbar.evaluate(node => {
    const icon = node.getBoundingClientRect(), selected = getSelection().getRangeAt(0).getBoundingClientRect();
    return { x:icon.left + icon.width / 2, selectedX:selected.left + selected.width / 2,
      top:icon.top, selectedTop:selected.top, bottom:icon.bottom, selectedBottom:selected.bottom,
      viewport:innerHeight };
  });
  assert.ok(Math.abs(positionedToolbar.x - positionedToolbar.selectedX) <= 2, 'the icon stays horizontally anchored after scrolling');
  assert.ok(positionedToolbar.bottom <= positionedToolbar.selectedTop || positionedToolbar.top >= positionedToolbar.selectedBottom,
    `the icon stays beside, not over, the selected text after scrolling: ${JSON.stringify(positionedToolbar)}`);
  assert.ok(positionedToolbar.top >= 0 && positionedToolbar.bottom <= positionedToolbar.viewport);
  if (process.env.FUDOKI_TOOLBAR_SCREENSHOT) await page.screenshot({ path:process.env.FUDOKI_TOOLBAR_SCREENSHOT });
  assert.equal(await card.count(), 0, 'toolbar mode waits for the icon click');
  const { model: { border: toolbarBox } } = await cdp.send('DOM.getBoxModel', { nodeId: toolbarButton.nodeId });
  await page.mouse.click((toolbarBox[0] + toolbarBox[4]) / 2, (toolbarBox[1] + toolbarBox[5]) / 2);
  await card.waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'detached' });
  await directMode.click();
  await select();
  await card.waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'detached' });
  await offMode.click();
  await select();
  await page.waitForTimeout(100);
  assert.equal(await card.count(), 0, 'off mode leaves the page selection alone');
  assert.equal(await page.locator('#fudoki-selection-toolbar').count(), 0, 'off mode hides the selection icon');
  await directMode.click();
  await options.waitForFunction(() => document.querySelector('[data-selection-mode="direct"]')?.getAttribute('aria-pressed') === 'true');
  await select();
  await card.waitFor({ state: 'visible' });
  const detailed = options.getByRole('switch', { name: '詳しい分かち書き' });
  assert.equal(await detailed.getAttribute('aria-checked', { timeout: 3000 }), 'false');
  const plainJapaneseWord = findNode(await snapshot(), (n) => n.nodeName === 'BUTTON' && hasClass(n, 'word') && toText(n) === '日本語');
  assert.ok(plainJapaneseWord, 'Japanese words stay clickable when POS cards are off');
  assert.equal(plainJapaneseWord.attributes?.some((attr, i) => attr === 'data-pos' && plainJapaneseWord.attributes[i + 1]), false);
  const readingRequestsBeforeDetails = await worker.evaluate(() => globalThis.fudokiTestReadingRequests);
  await detailed.click();
  const rich = await waitForReading((n) => findNode(n, (item) => item.nodeName === 'BUTTON' && hasClass(item, 'word') && toText(item).includes('行った')));
  const verb = findNode(rich, (n) => n.nodeName === 'BUTTON' && hasClass(n, 'word') && toText(n).includes('行った'));
  assert.doesNotMatch(toText(verb), /名詞|動詞|形容詞|助詞/);
  assert.equal(findNode(verb, (node) => hasClass(node, 'pos-label')), undefined);
  const verbStyle = await styleOf(verb);
  if (process.env.FUDOKI_POS_SCREENSHOT) await page.screenshot({ path:process.env.FUDOKI_POS_SCREENSHOT });
  assert.notEqual(verbStyle.background, 'rgba(0, 0, 0, 0)', 'POS words use solid category backgrounds');
  assert.equal(verbStyle.color, 'rgb(255, 255, 255)', 'POS words use white text');
  const { model: { border: verbBox } } = await cdp.send('DOM.getBoxModel', { nodeId: verb.nodeId });
  await page.bringToFront();
  await context.setOffline(true);
  await page.mouse.click((verbBox[0] + verbBox[4]) / 2, (verbBox[1] + verbBox[5]) / 2);
  const explained = await waitForReading((n) => {
    const box = findNode(n, (item) => hasClass(item, 'token-detail'));
    return toText(box).includes('to go') && toText(box).includes('中文');
  });
  const detail = findNode(explained, (item) => hasClass(item, 'token-detail'));
  const { model: { border: detailBorder } } = await cdp.send('DOM.getBoxModel', { nodeId: detail.nodeId });
  assert.ok(Math.abs(detailBorder[1] - (await card.boundingBox()).y) < 1, 'word detail aligns with the top of the selection card');
  const detailsText = toText(detail);
  assert.match(detailsText, /基本形\s*行く/);
  assert.match(detailsText, /動詞/);
  assert.match(detailsText, /五段/);
  assert.match(detailsText, /ローマ字\s*itta/);
  assert.equal(findNode(explained, item => hasClass(item, 'source-words')).attributes?.includes('hidden'), false);
  await page.keyboard.press('Escape');
  const closedDetail = await waitForReading(node => findNode(node, item => hasClass(item, 'token-detail'))?.attributes?.includes('hidden'));
  assert.equal(await card.isVisible(), true, 'Escape closes only the word popup');
  const anotherWord = findNode(closedDetail, item => hasClass(item, 'word') && toText(item) === '東京');
  await cdp.send('DOM.scrollIntoViewIfNeeded', { nodeId:anotherWord.nodeId });
  const { model:{ border:anotherBox } } = await cdp.send('DOM.getBoxModel', { nodeId:anotherWord.nodeId });
  await page.mouse.click((anotherBox[0] + anotherBox[4]) / 2, (anotherBox[1] + anotherBox[5]) / 2);
  await waitForReading(node => toText(findNode(node, item => hasClass(item, 'token-detail'))).includes('とうきょう'));
  await page.keyboard.press('Escape');
  await page.mouse.click((verbBox[0] + verbBox[4]) / 2, (verbBox[1] + verbBox[5]) / 2);
  const reopened = await waitForReading(node => toText(findNode(node, item => hasClass(item, 'token-detail'))).includes('to go'));
  const richReading = await styleOf(findNode(reopened, (n) => hasClass(n, 'reading')));
  assert.equal(richReading.scroll, richReading.width);
  if (process.env.FUDOKI_DETAIL_SCREENSHOT) await page.screenshot({ path: process.env.FUDOKI_DETAIL_SCREENSHOT });
  const openDictionary = findNode(reopened, (n) => n.nodeName === 'BUTTON' && n.attributes?.some((attr, i) => attr === 'aria-label' && n.attributes[i + 1] === '辞書で詳しく見る'));
  await cdp.send('DOM.scrollIntoViewIfNeeded', { nodeId: openDictionary.nodeId });
  const { model: { border: linkBox } } = await cdp.send('DOM.getBoxModel', { nodeId: openDictionary.nodeId });
  const [dictionaryTab] = await Promise.all([
    context.waitForEvent('page'), page.mouse.click((linkBox[0] + linkBox[4]) / 2, (linkBox[1] + linkBox[5]) / 2)
  ]);
  await dictionaryTab.getByRole('heading', { name: '行く', exact: true }).first().waitFor();
  assert.equal(new URL(dictionaryTab.url()).searchParams.get('q'), '行く');
  await dictionaryTab.close();
  await context.setOffline(false);
  assert.equal(await worker.evaluate(() => globalThis.fudokiTestReadingRequests), readingRequestsBeforeDetails, 'detailed view reuses the existing tokenization');
  await options.reload();
  await options.getByRole('switch', { name: '詳しい分かち書き', checked: true }).waitFor();
  await detailed.click();
  const simple = await waitForReading((n) => findNode(n, (item) => item.nodeName === 'BUTTON' && hasClass(item, 'word') && item.attributes?.some((attr, i) => attr === 'data-pos' && item.attributes[i + 1])) === undefined);
  assert.doesNotMatch(toText(simple), /to go/);
  const simpleWord = findNode(simple, (item) => item.nodeName === 'BUTTON' && hasClass(item, 'word') && toText(item) === '行った');
  assert.ok(simpleWord, 'word lookup remains available with POS cards off');
  await cdp.send('DOM.scrollIntoViewIfNeeded', { nodeId:simpleWord.nodeId });
  const { model:{ border:simpleWordBox } } = await cdp.send('DOM.getBoxModel', { nodeId:simpleWord.nodeId });
  await page.mouse.click((simpleWordBox[0] + simpleWordBox[4]) / 2, (simpleWordBox[1] + simpleWordBox[5]) / 2);
  const simpleDetails = await waitForReading((node) => toText(findNode(node, (item) => hasClass(item, 'token-detail'))).includes('to go'));
  assert.match(toText(findNode(simpleDetails, (item) => hasClass(item, 'token-detail'))), /基本形\s*行く/);
  const backToWords = findNode(simpleDetails, (item) => item.nodeName === 'BUTTON' && item.attributes?.some((attr, i) => attr === 'aria-label' && item.attributes[i + 1] === '単語の詳細を閉じる'));
  await cdp.send('DOM.scrollIntoViewIfNeeded', { nodeId:backToWords.nodeId });
  const { model:{ border:backBox } } = await cdp.send('DOM.getBoxModel', { nodeId:backToWords.nodeId });
  await page.mouse.click((backBox[0] + backBox[4]) / 2, (backBox[1] + backBox[5]) / 2);
  await waitForReading((node) => findNode(node, (item) => item.nodeName === 'BUTTON' && hasClass(item, 'word') && toText(item) === '行った'));
  console.log(`${flavor} detailed card PASS: switch persistence, offline inflection and glosses, dictionary deep link, return to simple card`);
  const wordAnnotations = (node) => findNode(node, (item) => hasClass(item, 'word-annotations'));
  const annotatedCard = await waitForReading((node) => wordAnnotations(node) && toText(wordAnnotations(node)).includes('nihongo'));
  assert.equal(toText(wordAnnotations(annotatedCard)), 'にほんごnihongo', 'furigana and romaji stack above the word');
  const { object: annotationObject } = await cdp.send('DOM.resolveNode', { nodeId: wordAnnotations(annotatedCard).nodeId });
  const { result: { value: annotationGeometry } } = await cdp.send('Runtime.callFunctionOn', {
    objectId: annotationObject.objectId,
    functionDeclaration: `function () { return this.getBoundingClientRect().top < this.nextElementSibling.getBoundingClientRect().top; }`,
    returnByValue: true
  });
  assert.equal(annotationGeometry, true, 'kana and romaji are above the clickable word card');
  const annotatedReading = await styleOf(findNode(annotatedCard, (n) => hasClass(n, 'reading')));
  assert.equal(annotatedReading.scroll, annotatedReading.width);
  if (process.env.FUDOKI_RUBY_SCREENSHOT) await page.screenshot({ path: process.env.FUDOKI_RUBY_SCREENSHOT });
  const kanaToggle = options.getByRole('switch', { name: 'ふりがな' });
  await kanaToggle.click();
  await waitForReading((node) => !toText(wordAnnotations(node)).includes('にほんご') && toText(wordAnnotations(node)).includes('nihongo'));
  await kanaToggle.click();
  await waitForReading((node) => toText(wordAnnotations(node)).includes('にほんごnihongo'));
  await kanaToggle.click();
  await waitForReading((node) => !toText(wordAnnotations(node)).includes('にほんご') && toText(wordAnnotations(node)).includes('nihongo'));
  await options.getByRole('button', { name: '文字を大きくする' }).click();
  await options.getByText('11 pt', { exact: true }).waitFor();
  await options.reload();
  await options.getByRole('switch', { name: 'ローマ字', checked: true }).waitFor();
  await options.getByText('11 pt', { exact: true }).waitFor();
  for (let i = 0; i < 60; i++) {
    shadow = await snapshot();
    if (toText(shadow).includes('nihongo') && !toText(shadow).includes('にほんご')) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.match(toText(shadow), /nihongo日本語/);
  assert.doesNotMatch(toText(shadow), /にほんご/);
  const resized = await styleOf(findNode(shadow, (node) => hasClass(node, 'reading')));
  assert.ok(Math.abs(parseFloat(resized.font) - 11 * 4 / 3) < .02);
  assert.equal(resized.scroll, resized.width);
  if (process.env.FUDOKI_SCREENSHOT) {
    await page.bringToFront();
    await page.screenshot({ path: process.env.FUDOKI_SCREENSHOT });
  }
  const value = (node, name) => {
    const attrs = node.attributes ?? [];
    const index = attrs.findIndex((item, i) => i % 2 === 0 && item === name);
    return index === -1 ? undefined : attrs[index + 1];
  };
  const allButtons = (node) => node ? [
    ...(node.nodeName === 'BUTTON' ? [node] : []), ...(node.children ?? []).flatMap(allButtons)
  ] : [];
  shadow = await waitForReading(n => !findNode(n, (item) => item.nodeName === 'BUTTON' && hasClass(item, 'word') && item.attributes?.some((attr, i) => attr === 'data-pos' && item.attributes[i + 1])));
  const labels = ['メニュー', 'お気に入り', '単語帳を開く', 'ピン留め', '閉じる'];
  const buttons = allButtons(shadow);
  const iconButtons = buttons.filter((button) => labels.includes(value(button, 'aria-label')));
  assert.deepEqual(iconButtons.map((button) => value(button, 'aria-label')), labels);
  assert.ok(iconButtons.every((button) => toText(button) === '' && findNode(button, (node) => node.localName === 'svg')));
  assert.ok(findNode(shadow, node => hasClass(node, 'translate-actions'))?.attributes?.includes('hidden'));
  assert.doesNotMatch(toText(shadow), /日本語の単語を辞書で調べる/);
  assert.equal(findNode(shadow, (node) => node.nodeName === 'FOOTER'), undefined);
  async function clickCard(label, scope = node => node) {
    const button = allButtons(scope(await snapshot())).find((node) => value(node, 'aria-label') === label);
    assert.ok(button, label);
    const { model: { border } } = await cdp.send('DOM.getBoxModel', { backendNodeId:button.backendNodeId });
    await page.mouse.click((border[0] + border[4]) / 2, (border[1] + border[5]) / 2);
  }
  await page.bringToFront();
  await verifySelectionControls();
  await clickCard('閉じる');
  await card.waitFor({ state: 'detached' });
  await select();
  await card.waitFor();
  const cardHeightBeforeMenu = await card.evaluate(element => element.getBoundingClientRect().height);
  const listOpened = context.waitForEvent('page');
  await clickCard('メニュー');
  await waitForReading(node => allButtons(node).some(button =>
    value(button, 'aria-label') === 'メニュー' && value(button, 'aria-expanded') === 'true'));
  assert.equal(await card.evaluate(element => element.getBoundingClientRect().height), cardHeightBeforeMenu,
    'opening the menu overlays the card without changing its height');
  await clickCard('記事一覧を開く');
  const list = await listOpened;
  await list.waitForURL(`chrome-extension://${id}/index.html?view=list`);
  await list.locator('#documentList').waitFor();
  assert.equal(await list.evaluate(() => localStorage.getItem('fudoki:activeFolder') || 'all'), 'all');
  if (process.env.FUDOKI_NARROW) await list.locator('body.docbar-open').waitFor();
  assert.equal(await popup.evaluate(async () => (await chrome.storage.local.get('fudoki:texts'))['fudoki:texts']?.length || 0), 0);
  await list.close();
  await page.bringToFront();
  await select();
  await card.waitFor();
  const numberOfTabs = context.pages().length;
  await clickCard(labels[1]);
  const favorited = await waitForReading(n => allButtons(n).some(button => value(button, 'aria-pressed') === 'true' && value(button, 'aria-label') === labels[1]));
  assert.doesNotMatch(toText(favorited), /お気に入りに保存しました/);
  assert.equal(context.pages().length, numberOfTabs, 'saving a favorite does not open a tab');
  assert.equal(page.url(), url);
  assert.equal(await card.isVisible(), true);
  const recent = popup.getByRole('link', { name: savedTitle });
  await recent.waitFor();
  const [library] = await Promise.all([context.waitForEvent('page'), recent.click()]);
  const data = await popup.evaluate(async () => (await chrome.storage.local.get('fudoki:texts'))['fudoki:texts']);
  assert.equal(data.length, 1);
  assert.equal(data[0].sourceUrl, url);
  assert.equal(data[0].content, fixture);
  assert.equal(data[0].favorite, true);
  await library.waitForURL(await recent.getAttribute('href'));
  assert.equal(new URL(library.url()).searchParams.get('doc'), data[0].id);
  await library.getByText(savedTitle, { exact: true }).first().waitFor();
  await library.evaluate(() => localStorage.setItem('fudoki:lang', 'zh'));
  await library.reload();
  await library.getByText(savedTitle, { exact: true }).first().waitFor();
  assert.equal(await library.locator('html').getAttribute('lang'), 'ja');
  assert.equal(await library.locator('#langSelectMount').count(), 0);
  assert.equal(await library.locator('.editor-toolbar .bold').getAttribute('aria-label'), '太字');
  const ids = await library.locator('[id]').evaluateAll((nodes) => nodes.map((node) => node.id));
  assert.equal(ids.length, new Set(ids).size, 'library has no duplicate IDs');
  await library.locator('a').filter({ hasText: /原文|Source|出典/ }).first().waitFor({ timeout: 8000 });
  if (await library.locator('meta[name="fudoki-bundled-translation"]').count()) {
    await library.evaluate(() => {
      localStorage.setItem('fudoki:translationEnabled', 'true');
      localStorage.setItem('fudoki:translationTarget', 'en');
      localStorage.setItem('fudoki:translationSources', '["ja"]');
    });
    await library.reload();
    await library.locator('#modeReadBtn').click();
    await context.setOffline(true);
    try {
      await library.locator('#articleTranslateBtn').click();
      await library.locator('#articleTranslation').getByText(/Bergamot/).waitFor({ timeout: 20000 });
      console.log(`${flavor} PASS: packaged Bergamot translation works offline in the article workspace`);
    } finally { await context.setOffline(false); }
  }
  await library.reload();
  await library.getByText(savedTitle, { exact: true }).first().waitFor();
  await setSite(false);
  await page.bringToFront();
  await page.keyboard.press('Escape');
  await page.reload();
  await select();
  assert.equal(await card.count(), 0, 'must not auto-open after disabling site');
  await iconMode.click();
  assert.deepEqual(await popup.locator('#all-sites-mode option').evaluateAll(nodes => nodes.map(node => node.value)), ['off', 'direct', 'icon']);
  await popup.locator('#all-sites-mode').selectOption('icon');
  assert.equal(await popup.locator('#all-sites-mode').inputValue(), 'icon');
  await setSite(false);
  await page.bringToFront();
  await page.reload();
  await select();
  assert.equal(await card.count(), 0, 'the site switch excludes this site while all-sites mode is active');
  await setSite(true);
  await page.reload();
  await select();
  const globalToolbar = page.locator('#fudoki-selection-toolbar');
  await globalToolbar.waitFor({ state: 'visible', timeout: 3000 });
  const iconBounds = await globalToolbar.boundingBox();
  await page.mouse.click(iconBounds.x + iconBounds.width / 2, iconBounds.y + iconBounds.height / 2);
  await card.waitFor({ state: 'visible' });
  assert.match((await snapshot()).children.map(toText).join(''), /日本語.*勉強.*ます/);
  await popup.locator('#all-sites-mode').selectOption('off');
  await popup.locator('#all-status').getByText('全サイトでの自動表示をオフにしました。').waitFor();
  await card.waitFor({ state:'detached' });
  const savedSites = await popup.evaluate(async () => (await chrome.storage.local.get('fudoki:sites'))['fudoki:sites'] || []);
  assert.equal(savedSites.includes('*://*/*'), false, 'Off removes the all-sites scope');
  const shortcut = await popup.evaluate(() => chrome.commands.getAll());
  assert.ok(shortcut.some(command => command.name === 'open-wordbook' && command.shortcut === 'Ctrl+Shift+Y'));
  assert.equal(await worker.evaluate(() => chrome.commands.onCommand.hasListeners()), true);
  const sync = await context.newPage();
  const syncRequests = [];
  sync.on('request', request => { if (/^https?:/.test(request.url())) syncRequests.push(request.url()); });
  await context.setOffline(true);
  try {
    await sync.goto(`chrome-extension://${id}/extension/sync.html`);
    await sync.locator('#repo').fill('fixture/articles');
    await sync.locator('#queue-save').click();
    await sync.locator('#queue-label').getByText(/fixture\/articles/).waitFor();
    await sync.reload();
    await sync.locator('#queue-label').getByText(/fixture\/articles/).waitFor();
    assert.equal(await sync.locator('#repo').inputValue(), 'fixture/articles');
    await sync.locator('#queue-discard').click();
    await sync.locator('#queue-discard').waitFor({ state:'hidden' });
  } finally { await context.setOffline(false); await sync.close(); }
  assert.deepEqual(syncRequests, []);
  console.log(`${flavor} PASS: offline sync intent save/reload/discard without a network request`);
  assert.deepEqual(errors, []);
  async function verifySelectionControls() {
    const scope = node => findNode(node, item => hasClass(item, 'token-detail'));
    const anchor = '「行った」の語句情報を表示';
    const detailLabels = [...labels.slice(0, 4), '単語の詳細を閉じる'];
    const stored = () => popup.evaluate(async () => (await chrome.storage.local.get('fudoki:texts'))['fudoki:texts'] ?? []);
    const waitState = (label, name, expected) => waitForReading(node => allButtons(scope(node)).some(
      button => value(button, 'aria-label') === label && value(button, name) === expected));
    const focused = async () => {
      const { object } = await cdp.send('DOM.resolveNode', { backendNodeId:(await snapshot()).backendNodeId });
      const { result } = await cdp.send('Runtime.callFunctionOn', { objectId:object.objectId,
        functionDeclaration:`function () { return this.activeElement?.getAttribute('aria-label'); }`, returnByValue:true });
      return result.value;
    };
    const originalViewport = page.viewportSize();
    await page.keyboard.press('Escape');
    await card.waitFor({ state:'detached' });
    if (process.env.FUDOKI_NARROW) await page.setViewportSize({ width:320, height:640 });
    await page.evaluate(() => scrollTo(0, 0));
    await select();
    const findAnchor = node => findNode(node, item => value(item, 'aria-label') === anchor);
    const word = findAnchor(await waitForReading(findAnchor));
    await cdp.send('DOM.scrollIntoViewIfNeeded', { backendNodeId:word.backendNodeId });
    await clickCard(anchor);
    const ready = await waitForReading(node => toText(scope(node)).includes('to go'));
    const controls = allButtons(findNode(scope(ready), node => hasClass(node, 'popup-controls')));
    assert.deepEqual(controls.map(button => value(button, 'aria-label')), detailLabels);
    const { object } = await cdp.send('DOM.resolveNode', { backendNodeId:scope(ready).backendNodeId });
    const { result } = await cdp.send('Runtime.callFunctionOn', { objectId:object.objectId, returnByValue:true,
      functionDeclaration:`function () {
        const header = this.querySelector('header').getBoundingClientRect();
        const reading = this.querySelector('.reading');
        let previous = header.left;
        return reading.scrollWidth === reading.clientWidth && header.bottom <= reading.getBoundingClientRect().top &&
          [...this.querySelectorAll('header button')].every(button => {
            const {left, right, top, bottom, width, height} = button.getBoundingClientRect();
            const target = this.getRootNode().elementFromPoint(left + width/2, top + height/2);
            const fits = left >= previous && right <= header.right && top >= 0 && bottom <= innerHeight && button.contains(target);
            previous = right;
            return fits;
          });
      }` });
    assert.equal(result.value, true, 'the five right-side controls are visible, separated, and do not cover the definition');
    if (process.env.FUDOKI_CONTROLS_SCREENSHOT) await page.screenshot({ path:process.env.FUDOKI_CONTROLS_SCREENSHOT });
    for (const label of detailLabels) {
      await page.keyboard.press('Tab');
      assert.equal(await focused(), label, `Tab reaches ${label} in order`);
    }
    await page.keyboard.press('Enter');
    assert.equal(await focused(), anchor, 'closing the detail restores word focus');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    await waitState('メニュー', 'aria-expanded', 'true');
    assert.equal(await focused(), '記事一覧を開く');
    await page.keyboard.press('Escape');
    await waitState('メニュー', 'aria-expanded', 'false');
    assert.equal(await focused(), 'メニュー');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    await waitState('お気に入り', 'aria-pressed', 'true');
    const [savedWord] = await stored();
    assert.equal(savedWord.content, '行く', 'save the current base word, not the selection');
    await clickCard(detailLabels[4], scope);
    await clickCard(anchor);
    await waitState('お気に入り', 'aria-pressed', 'true');
    await clickCard('お気に入り', scope);
    await waitState('お気に入り', 'aria-pressed', 'false');
    assert.deepEqual((await stored()).map(({ id, favorite }) => [id, favorite]), [[savedWord.id, false]], 'unfavorite without deleting or duplicating the entry');
    await popup.evaluate(async () => chrome.storage.local.remove('fudoki:texts'));

    await clickCard('メニュー', scope);
    await page.keyboard.press('Tab');
    assert.equal(await focused(), '表示設定');
    await page.keyboard.press('Escape');
    for (const label of detailLabels.slice(1, 4)) {
      await page.keyboard.press('Tab');
      assert.equal(await focused(), label);
    }
    await page.keyboard.press('Enter');
    await waitState('ピン留め', 'aria-pressed', 'true');
    const at = await card.boundingBox();
    await page.mouse.click(2, 2);
    await page.evaluate(() => scrollTo(0, 750));
    await selectFrom('#en');
    await waitForReading(node => toText(scope(node)).includes('to go'));
    assert.deepEqual(await card.boundingBox(), at, 'pin survives outside click, scrolling and another selection');
    const [wordbook] = await Promise.all([context.waitForEvent('page'), clickCard('単語帳を開く', scope)]);
    await wordbook.waitForURL(`chrome-extension://${id}/extension/dictionary.html#wordbook`);
    await wordbook.getByRole('heading', { name:'単語帳', exact:true }).waitFor();
    await wordbook.close();
    await page.bringToFront();
    await page.evaluate(() => scrollTo(0, 0));
    await clickCard('ピン留め', scope);
    await waitState('ピン留め', 'aria-pressed', 'false');
    await page.mouse.click(2, 2);
    await card.waitFor({ state:'detached' });
    if (process.env.FUDOKI_NARROW) await page.setViewportSize(originalViewport);
    await select();
    await waitForReading(findAnchor);
    console.log(`${flavor} five popup controls PASS: keyboard, word favorite, wordbook, pin/unpin, and ${process.env.FUDOKI_NARROW ? '320px' : 'desktop'} layout`);
  }
  console.log(`${flavor} PASS: offline kana/settings, in-place favorite, and registered Ctrl+Shift+Y wordbook shortcut`);
}
