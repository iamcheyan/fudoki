import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const version = process.env.EXTENSION_VERSION ?? '0.1.1';

for (const browser of ['chrome', 'edge', 'firefox', 'safari']) {
  test(`${browser}: installable ZIP layout and platform manifest`, () => {
    const archive = `${dist}extension-${browser}.zip`;
    const unzip = (...args) => execFileSync('unzip', args, { encoding: 'utf8' });
    unzip('-tq', archive);
    const files = new Set(unzip('-Z1', archive).trim().split('\n'));
    const manifest = JSON.parse(unzip('-p', archive, 'manifest.json'));
    assert.equal(manifest.manifest_version, 3);
    assert.equal(manifest.version, version);
    assert.equal(manifest.host_permissions, undefined, 'no websites preauthorized');
    const usesScripts = browser === 'firefox' || browser === 'safari';
    if (usesScripts) {
      assert.equal(manifest.background.service_worker, undefined);
      assert.ok(manifest.background.scripts.includes('extension/background.js'));
      assert.ok(manifest.background.scripts.includes('extension/kuromoji-worker.js'));
    } else {
      assert.deepEqual(manifest.background, { service_worker: 'worker.js' });
    }
    if (browser === 'safari') {
      assert.equal(manifest.minimum_chrome_version, undefined);
      assert.equal(manifest.browser_specific_settings?.gecko, undefined);
    }
    for (const file of [
      'index.html', 'extension/background.js', 'extension/library-bridge.js', 'extension/selection-card.js',
      'static/libs/dict/base.dat.gz', manifest.action.default_popup, manifest.options_ui.page,
      ...Object.values(manifest.icons), ...(usesScripts ? manifest.background.scripts : ['worker.js'])
    ]) assert.ok(files.has(file), `missing ${file}`);
  });
}
