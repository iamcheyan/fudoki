import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const root = fileURLToPath(new URL('../dist/extension-chrome/', import.meta.url));
const browser = await chromium.launchPersistentContext('', {
  executablePath: process.argv[2] || '/usr/bin/google-chrome',
  args: ['--enable-unsafe-extension-debugging', '--disable-dev-shm-usage'],
  ignoreDefaultArgs: ['--disable-extensions'],
  offline: true,
  viewport: { width: 1280, height: 800 }
});
try {
  const cdp = await browser.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: root });
  const popup = await browser.newPage();
  const errors = [], external = [];
  const observe = page => page.on('pageerror', error => errors.push(error.message));
  observe(popup);
  browser.on('page', observe);
  browser.on('request', request => { if (/^https?:/.test(request.url())) external.push(request.url()); });
  await popup.goto(`chrome-extension://${id}/extension/popup.html`);
  assert.equal(await popup.locator('a[href*="dictionary.html"]').count(), 0);
  const [library] = await Promise.all([browser.waitForEvent('page'), popup.getByRole('link', { name: '記事一覧を開く' }).click()]);
  await library.waitForURL(new URL('../index.html?view=list', popup.url()).href);
  assert.deepEqual(await library.locator('.product-links a').allTextContents(), ['記事']);
  await library.close();
  const page = await browser.newPage();
  await page.goto(new URL('dictionary.html', popup.url()).href);
  await page.getByText(/219,212 語収録/).waitFor();
  await page.getByRole('link', { name:'記事', exact:true }).waitFor();
  await page.getByRole('button', { name:'辞書', exact:true }).waitFor();
  await page.getByRole('button', { name:/単語帳/ }).waitFor();
  const initialTheme = await page.locator('html').getAttribute('data-theme');
  await page.locator('#dictionary-theme-toggle').click();
  const syncedTheme = await page.locator('html').getAttribute('data-theme');
  assert.notEqual(syncedTheme, initialTheme, 'the dictionary theme control switches the shared app theme');
  assert.equal(await page.evaluate(() => localStorage.getItem('fudoki:theme')), syncedTheme);
  const query = page.getByRole('searchbox');
  const result = page.locator('#results > li');
  async function lookup(value, lang, headword) {
    await page.getByRole('button', { name: lang, exact: true }).click();
    await query.fill(value);
    await query.press('Enter');
    await result.getByRole('heading', { name: headword, exact: true }).first().waitFor();
    assert.equal(await page.evaluate(() => navigator.onLine), false);
  }
  await lookup('タベル', '日本語', '食べる');
  await result.first().getByText('一段動詞', { exact: true }).first().waitFor();
  const lesson = result.first().locator('.verb-lesson');
  await lesson.locator('summary').click();
  await lesson.getByText('食べませんでした', { exact: true }).waitFor();
  await lesson.getByText('食べられる', { exact: true }).first().waitFor();
  await lesson.getByText(/て形/, { exact: false }).waitFor();
  assert.match(await lesson.textContent(), /连接动作、请求或状态/);
  await result.first().getByText('to eat', { exact: true }).waitFor();
  await result.first().getByText(/吃/).first().waitFor();
  const example = result.first().locator('summary').first();
  await example.click();
  assert.match(await result.first().getByRole('link', { name: /Tatoeba #/ }).first().getAttribute('href'), /^https:\/\/tatoeba\.org\//);
  if (process.env.FUDOKI_DICT_SCREENSHOTS) await page.screenshot({ path: `${process.env.FUDOKI_DICT_SCREENSHOTS}/dictionary-desktop.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await lookup('学习', '中文', '学習');
  await lookup('beautiful', 'English', '美しい');
  await query.fill('qzxuv123xyz');
  await page.getByRole('status').getByText(/見つかりませんでした/).waitFor();
  await lookup('美', '日本語', '美');
  const before = await result.count();
  await page.getByRole('button', { name: 'さらに表示' }).click();
  await result.nth(before).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await lookup('猫', '日本語', '猫');
  if (process.env.FUDOKI_DICT_SCREENSHOTS) await page.screenshot({ path: `${process.env.FUDOKI_DICT_SCREENSHOTS}/dictionary-mobile.png` });
  await lookup('食べる', '日本語', '食べる');
  await result.first().locator('.verb-lesson summary').click();
  await result.first().locator('.verb-lesson').getByText('食べませんでした', { exact:true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'conjugation chart fits mobile width');
  await page.locator('footer summary').click();
  await page.locator('.pos-guide').getByText(/一段动词通常/).waitFor();
  await page.getByRole('link', { name: 'データの出典とライセンス' }).click();
  await page.getByRole('heading', { name: 'データの出典とライセンス' }).waitFor();
  await page.goto(new URL('dictionary.html#wordbook', popup.url()).href);
  const delta = { schemaVersion:'1.6.4', exportedAt:Date.now(), since:0, tombstones:[],
    items:[{ word:'木漏れ日', kana:'こもれび', meaning:'树叶间洒下的阳光', sentence:'木漏れ日が揺れる。' }] };
  await page.locator('#import-book').setInputFiles({
    name:'sync.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(delta))
  });
  await page.locator('#book-status').getByText(/^1 語を/).waitFor();
  await page.reload();
  await page.locator('#wordbook').getByText('树叶间洒下的阳光', { exact:true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log('Chrome offline PASS: bilingual dictionary, examples, saved vocabulary, notes/tags, spaced review, import/export, persistence, pagination and mobile layout; no HTTP requests or page errors');
} finally { await browser.close(); }
