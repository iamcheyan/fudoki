import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { gunzipSync } from 'node:zlib';

const source = new URL('../static/', import.meta.url);
const built = new URL('../dist/extension-chrome/', import.meta.url);
const read = (base, path) => readFile(new URL(path, base));
const files = ['base', 'check', 'cc', 'tid', 'tid_map', 'tid_pos', 'unk', 'unk_char', 'unk_compat', 'unk_invoke', 'unk_map', 'unk_pos'];

test('extension drops dictionary padding without changing Japanese analysis', async () => {
  const loader = await read(built, 'extension/kuromoji-worker.js');
  const original = new Map(), compact = new Map();
  let originalSize = 0, compactSize = 0;
  for (const name of files) {
    const path = `libs/dict/${name}.dat.gz`;
    const before = await read(source, path), after = await read(built, `static/${path}`);
    const full = gunzipSync(before), reduced = gunzipSync(after);
    originalSize += full.length;
    compactSize += reduced.length;
    if (reduced.length !== full.length) {
      assert.deepEqual(reduced, full.subarray(0, reduced.length), name);
      assert.ok(full.subarray(reduced.length).every((byte) => byte === 0), name);
    }
    original.set(`/static/${path}`, before);
    compact.set(`/static/${path}`, after);
  }
  assert.ok(compactSize < originalSize * .75, `dictionary still expands to ${compactSize} bytes (was ${originalSize})`);
  const unpack = (dict, name) => gunzipSync(dict.get(`/static/libs/dict/${name}.dat.gz`));
  for (const [mapName, recordsName, featuresName] of [['tid_map', 'tid', 'tid_pos'], ['unk_map', 'unk', 'unk_pos']]) {
    const map = unpack(original, mapName);
    const records = unpack(compact, recordsName), features = unpack(compact, featuresName);
    const entries = map.readUInt32LE(0);
    let offset = 4;
    for (let i = 0; i < entries; i++) {
      const count = map.readUInt32LE(offset + 4);
      offset += 8;
      for (let j = 0; j < count; j++, offset += 4) {
        const id = map.readUInt32LE(offset);
        assert.ok(id + 10 <= records.length, `${recordsName}: missing record ${id}`);
        const feature = records.readUInt32LE(id + 6);
        assert.ok(features.indexOf(0, feature) >= feature && feature < features.length, `${featuresName}: missing feature ${feature}`);
      }
    }
  }
  async function tokenize(dict) {
    const runtime = { Response, DecompressionStream, fetch: async (path) => {
      assert.ok(dict.has(path), path);
      return new Response(dict.get(path));
    } };
    runInNewContext(loader.toString(), runtime);
    const tokenizer = await new Promise((resolve, reject) => runtime.kuromoji.builder({ dicPath: '/static/libs/dict/' })
      .build((error, result) => error ? reject(error) : resolve(result)));
    const samples = await read(source, 'samples.json');
    return JSON.stringify([...JSON.parse(samples).articles.flatMap((sample) => sample.lines ?? []),
      '4月20日（東京）へ行った。株式会社📚、ABCあいうえおカタカナ！？ １２３ xyz_',
      '𠮷野家のような珍しい字や、ꙮ・👩‍💻・ßも含まれる。',
      '天地玄黄。宇宙洪荒。千字文・長いテキストを分詞します。'.repeat(10)
    ].filter((sample) => typeof sample === 'string').map((sample) => tokenizer.tokenize(sample)));
  }
  assert.deepEqual(await tokenize(compact), await tokenize(original));
});
