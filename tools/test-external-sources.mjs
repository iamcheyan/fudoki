import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const sandbox = { URL };
vm.createContext(sandbox);
vm.runInContext(await readFile(new URL('../extension/external-sources.js', import.meta.url), 'utf8'), sandbox);
const { getURL } = sandbox.FudokiExternalSources;
const text = '日光 & # sky?\nsecond line';

test('dictionary links carry only the encoded selection', () => {
  const bing = new URL(getURL('bing-dict', text));
  assert.equal(bing.origin + bing.pathname, 'https://www.bing.com/dict/search');
  assert.deepEqual([...bing.searchParams], [['q', text]]);
  const youdao = new URL(getURL('youdao-dict', text));
  assert.equal(youdao.origin, 'https://dict.youdao.com');
  assert.equal(decodeURIComponent(youdao.pathname.slice(3, -1)), text);
  assert.equal(youdao.hash + youdao.search, '');
});

test('Bing prefills selection, Youdao Translate opens without sending it', () => {
  const bing = new URL(getURL('bing-translate', text, 'ja'));
  assert.equal(bing.origin + bing.pathname, 'https://www.bing.com/translator');
  assert.deepEqual([...bing.searchParams], [['from', 'auto'], ['to', 'ja'], ['text', text]]);
  assert.equal(new URL(getURL('bing-translate', text, 'zh')).searchParams.get('to'), 'zh-Hans');
  assert.equal(getURL('youdao-translate', text), 'https://fanyi.youdao.com/');
});

test('rejects unknown sources, empty or oversized selection and malformed Unicode', () => {
  assert.equal(getURL('https://example.org', text), null);
  assert.equal(getURL('bing-dict', '   '), null);
  assert.equal(getURL('youdao-dict', 'a'.repeat(81)), null);
  assert.equal(getURL('bing-translate', 'a'.repeat(1001)), null);
  assert.doesNotThrow(() => getURL('youdao-dict', '\ud800'));
  assert.equal(getURL('youdao-dict', '..'), null, 'path traversal must not replace the dictionary route');
});
