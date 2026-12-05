import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { createDictionary, normalize } from '../extension/dictionary-engine.mjs';

const dictionary = createDictionary(async name => {
  const bytes = await readFile(new URL(`../dist/dict-data/${name}`, import.meta.url));
  return JSON.parse(name.endsWith('.gz') ? gunzipSync(bytes) : bytes);
});
const headword = entry => entry[1][0] || entry[2][0];

test('pinned datasets have full English and broad Chinese coverage', async () => {
  const data = await dictionary.meta();
  assert.ok(data.en >= 219000 && data.zh >= 210000 && data.both >= 210000);
  assert.ok(data.examples >= 33000);
  assert.ok(data.tags.v1);
  console.log(`${data.entries} entries; ${data.zh} Chinese; ${data.en} English; ${data.examples} examples`);
});

test('Japanese search includes spellings, hiragana, katakana and full-width normalization', async () => {
  for (const q of ['食べる', 'たべる', 'タベル', 'ﾀﾍﾞﾙ']) {
    const { entries } = await dictionary.search(q, 'ja');
    const [id, forms, readings, english, chinese] = entries[0];
    assert.equal(id, '1358280');
    assert.ok(forms.includes('食べる') && readings.includes('たべる'));
    assert.ok(english.some(([pos, gloss]) => pos.includes('v1') && gloss.includes('to eat')));
    assert.ok(chinese.some(([, gloss]) => gloss.join(' ').includes('吃')));
  }
  assert.equal(normalize('　ＢＥＡＵＴＩＦＵＬ　'), 'beautiful');
});

test('Chinese and English definitions both lead back to Japanese entries', async () => {
  const chinese = await dictionary.search('学习', 'zh');
  assert.ok(chinese.entries.some(e => ['学ぶ', '学習'].includes(headword(e))));
  const english = await dictionary.search('beautiful', 'en');
  assert.ok(english.entries.some(e => headword(e) === '美しい'));
  assert.ok(english.entries[0][3].some(([, gloss]) => gloss.includes('beautiful')));
  assert.equal((await dictionary.search('猫', 'auto')).entries[0][1][0], '猫');
});

test('English word controls require a complete dictionary match', async () => {
  const exact = await dictionary.matchEnglishWords(['BEAUTIFUL', 'beautiful', 'beauti', 'qzxuv123xyz']);
  assert.deepEqual(exact, ['beautiful']);
  assert.ok((await dictionary.search('beauti', 'en')).total > 0, 'prefix search still works in the dictionary page');
  const entries = await dictionary.lookupEnglishWord('BEAUTIFUL');
  assert.ok(entries.some(entry => headword(entry) === '美しい' && entry[2].includes('うつくしい')));
  assert.deepEqual(await dictionary.lookupEnglishWord('beauti'), []);
});
test('English word annotations return Japanese readings and dictionary parts of speech in one batch', async () => {
  const result = await dictionary.matchEnglishWordAnnotations(['BEAUTIFUL', 'quick', 'beauti']);
  assert.deepEqual(result.words, ['beautiful', 'quick']);
  assert.deepEqual(result.annotations[0], { word:'beautiful', reading:'ビューティフル', pos:['adj-na'] });
  assert.deepEqual(result.annotations[1], { word:'quick', reading:'クイック', pos:['adj-f'] });
});

test('word details look up the inflected word by lemma without returning unrelated prefixes', async () => {
  const { entries } = await dictionary.lookup('行った', '行く', 'いった');
  assert.equal(headword(entries[0]), '行く');
  assert.ok(entries[0][3].some(([, glosses]) => glosses.includes('to go')));
  assert.ok(entries[0][4].length);
  assert.deepEqual((await dictionary.lookup('美し', '美し', '')).entries, []);
});

test('prefix search paginates without duplicates and empty queries are safe', async () => {
  const first = await dictionary.search('美', 'ja');
  const second = await dictionary.search('美', 'ja', first.entries.length);
  assert.ok(first.total > 15 && second.entries.length > 0);
  assert.equal(first.total, second.total);
  assert.equal(new Set([...first.entries, ...second.entries].map(([id]) => id)).size, first.entries.length + second.entries.length);
  assert.deepEqual(await dictionary.search('qzxuv123xyz', 'en'), { entries: [], total: 0 });
  assert.deepEqual(await dictionary.search('　', 'ja'), { entries: [], total: 0 });
});
