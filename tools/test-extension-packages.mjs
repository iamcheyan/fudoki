import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const version = process.env.EXTENSION_VERSION ?? '0.1.39';

for (const browser of ['chrome', 'edge', 'firefox', 'safari']) {
  test(`${browser}: installable ZIP layout and platform manifest`, () => {
    const archive = `${dist}extension-${browser}.zip`;
    const unzip = (...args) => execFileSync('unzip', args, { encoding: 'utf8' });
    unzip('-tq', archive);
    const files = new Set(unzip('-Z1', archive).trim().split('\n'));
    const manifest = JSON.parse(unzip('-p', archive, 'manifest.json'));
    assert.equal(manifest.manifest_version, 3);
    assert.equal(manifest.version, version);
    assert.deepEqual(manifest.host_permissions, ['http://*/*', 'https://*/*']);
    assert.equal(manifest.optional_host_permissions, undefined);
    assert.equal(manifest.host_permissions.includes('https://dict.youdao.com/*'), false);
    const connectSrc = manifest.content_security_policy.extension_pages.split(';').find(directive => directive.trimStart().startsWith('connect-src')).trim().split(/\s+/);
    assert.ok(connectSrc.includes('https://api.openai.com'));
    assert.ok(connectSrc.includes('http://127.0.0.1:11434'));
    assert.doesNotMatch(manifest.content_security_policy.extension_pages, /translate\.googleapis/);
    assert.ok(!manifest.permissions.includes('alarms'));
    assert.ok(!files.has('extension/auto-sync.js'));
    assert.ok(files.has('static/js/offline-translation.js'));
    assert.ok(!files.has('extension/external-sources.js'));
    const bundled = files.has('static/libs/bergamot/assets/v1/bergamot-translator.wasm');
    assert.equal(manifest.content_security_policy.extension_pages.includes('wasm-unsafe-eval'), bundled);
    if (bundled) {
      for (const pair of ['jaen', 'enja', 'zhen', 'enzh']) assert.ok(files.has(`static/libs/bergamot/assets/v1/model.${pair}.intgemm.alphas.bin.gz`));
    }
    assert.equal(manifest.commands?.['open-wordbook']?.suggested_key?.default, 'Ctrl+Shift+Y');
    const usesScripts = browser === 'firefox' || browser === 'safari';
    if (usesScripts) {
      assert.equal(manifest.background.service_worker, undefined);
      assert.ok(manifest.background.scripts.includes('extension/background.js'));
      assert.ok(manifest.background.scripts.includes('extension/kuromoji-worker.js'));
      assert.ok(manifest.background.scripts.includes('extension/page-translation-background.js'));
    } else {
      assert.deepEqual(manifest.background, { service_worker: 'worker.js' });
      assert.match(unzip('-p', archive, 'worker.js'), /extension\/page-translation-background\.js/);
    }
    if (browser === 'safari') {
      assert.equal(manifest.minimum_chrome_version, undefined);
      assert.equal(manifest.browser_specific_settings?.gecko, undefined);
    }
    for (const file of [
      'index.html', 'static/design-tokens.css', 'static/theme-bootstrap.js', 'static/product-nav.css', 'static/brand-mark.svg', 'extension/extension-ui.css', 'extension/background.js', 'extension/library-bridge.js', 'extension/selection-card.js', 'extension/youdao-online.js',
      'static/libs/dict/base.dat.gz', manifest.action.default_popup, manifest.options_ui.page,
      'extension/dictionary.html', 'extension/dictionary.css', 'extension/dictionary-sources.html',
      'extension/dictionary-page.mjs', 'extension/dictionary-engine.mjs', 'extension/dictionary-worker.mjs',
      'extension/verb-grammar.mjs',
      'extension/page-translation-background.js', 'extension/page-translation-content.js',
      'extension/page-translation-options.js', 'extension/page-translation-popup.js',
      'extension/dictionary-background.js',
      ...Object.values(manifest.icons), ...(usesScripts ? manifest.background.scripts : ['worker.js'])
    ]) assert.ok(files.has(file), `missing ${file}`);
    const prefix = 'extension/dictionary-data/';
    const data = JSON.parse(unzip('-p', archive, `${prefix}meta.json`));
    assert.equal(data.schema, 2);
    assert.ok(data.en >= 219000 && data.zh >= 210000);
    for (const lang of ['ja', 'zh', 'en']) {
      for (let i = 0; i < data.buckets; i++) assert.ok(files.has(`${prefix}${lang}${i}.gz`));
    }
    for (let i = 0; i < Math.ceil(data.entries / data.page); i++) assert.ok(files.has(`${prefix}r${i}.gz`));
  });
}
