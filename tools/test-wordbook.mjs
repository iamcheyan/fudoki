import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeWordbookImport, normalizeBook, reviewWord, validateImport } from '../static/js/wordbook-core.mjs';

const entry = ['100', ['食べる'], ['たべる'], [], [], true];
const word = { id: '100', entry, note: '', tags: [], addedAt: 1, dueAt: 1, intervalDays: 0, ease: 2.5, reviews: 0, lapses: 0, lastReviewedAt: 0 };

test('wordbook normalizes and deduplicates stored dictionary entries', () => {
  const book = normalizeBook({ schema: 1, words: [word, word, null] });
  assert.equal(book.words.length, 1);
  assert.equal(book.words[0].entry[1][0], '食べる');
});

test('review ratings schedule due dates and adjust ease without losing notes', () => {
  const again = reviewWord({ ...word, note: '動詞' }, 'again', 1_000_000);
  assert.equal(again.lapses, 1);
  assert.equal(again.note, '動詞');
  assert.equal(again.dueAt, 1_000_000 + 10 * 60 * 1000);
  const good = reviewWord(word, 'good', 1_000_000);
  assert.equal(good.intervalDays, 1);
  assert.equal(good.dueAt, 1_000_000 + 86_400_000);
  const easy = reviewWord({ ...word, intervalDays: 2, ease: 2.5 }, 'easy', 1_000_000);
  assert.equal(easy.intervalDays, 6.5);
  assert.equal(easy.ease, 2.65);
});

test('import validates schema and rejects duplicate ids or malformed entries', () => {
  assert.deepEqual(validateImport({ app: 'Fudoki', wordbookVersion: 1, words: [word] }).words.length, 1);
  assert.throws(() => validateImport({ app: 'Fudoki', wordbookVersion: 1, words: [word, word] }), /重複/);
  assert.throws(() => validateImport({ app: 'Other', wordbookVersion: 1, words: [] }), /形式/);
});

const delta = {
  schemaVersion: '1.6.4', since: 0, exportedAt: 500, tombstones: [],
  items: [{
    word: '食べる', kana: 'タベル', meaning: '吃', senses: [{ terms: ['进食'] }],
    pitch: '中高2', jlpt: 'N5', tags: ['食物', 'N5'], sentence: 'ご飯を食べる。',
    sentences: ['ご飯を食べる。', 'パンを食べる。'], createdAt: 10, lastReviewAt: 100,
    dueAt: 172800100, reviews: 4, lapses: 1, url: 'https://example.invalid', s: 2, d: 3
  }], audioClips: { unused: { dataUrl: 'private' } }
};

test('assistant delta preserves learning context and timing through native backup and review', () => {
  const { book, added, skipped } = mergeWordbookImport(null, delta);
  assert.deepEqual([added, skipped], [1, 0]);
  const [item] = book.words;
  assert.deepEqual(item.entry[4], [[[], ['吃', '进食'], []]]);
  assert.equal(item.note, '中高2\nご飯を食べる。\nパンを食べる。');
  assert.deepEqual(item.tags, ['食物', 'N5']);
  assert.deepEqual([item.addedAt, item.lastReviewedAt, item.dueAt, item.reviews, item.lapses, item.intervalDays],
    [10, 100, 172800100, 4, 1, 2]);
  assert.doesNotMatch(JSON.stringify(book), /private|example.invalid/);
  assert.deepEqual(validateImport({ app: 'Fudoki', wordbookVersion: 1, words: book.words }), book);
  assert.equal(reviewWord(item, 'good').intervalDays, 5);
  assert.equal(mergeWordbookImport(book, delta).added, 0);
});

test('assistant matches local readings, preserves homographs and never deletes local data', () => {
  const current = { schema: 1, words: [{ ...word, note: 'keep', reviews: 12 }] };
  const data = { ...delta, items: [...delta.items,
    { word: '生', kana: 'なま' }, { word: '生', kana: 'せい' }, { word: '生', kana: 'ｾｲ' },
    { word: '空', updatedAt: 3 }, { word: '水', createdAt: 6 }, { word: '文', type: 'sentence' },
    { word: '鳥', deletedAt: 10 }, { word: '本', graduated: true }
  ], tombstones: ['食べる', '空', '水'].map(word => ({ word, deletedAt: 5 })) };
  const { book, added, skipped } = mergeWordbookImport(current, data, 42);
  assert.deepEqual([added, skipped], [3, 6]);
  assert.deepEqual(book.words[0], current.words[0]);
  assert.equal(current.words.length, 1);
  assert.equal(book.words[3].dueAt, 42);
  assert.deepEqual(book.words.slice(1).map(w => w.entry[1][0]), ['生', '生', '水']);
});

test('reject unsupported or partial files and combined overflow before saving', () => {
  for (const patch of [{ schemaVersion: '2' }, { items: [...delta.items, { word: ' ' }] },
    { tombstones: [null] }, { since: -1 }, { items: {} }]) {
    assert.throws(() => mergeWordbookImport(null, { ...delta, ...patch }), /形式/);
  }
  assert.throws(() => mergeWordbookImport({ schema: 1, words: [null] }, delta));
  const words = Array.from({ length: 20000 }, (_, i) => ({ id: String(i), entry: [String(i), ...entry.slice(1)] }));
  assert.throws(() => mergeWordbookImport({ schema: 1, words }, { ...delta, items: [{ word: '水' }] }), /上限/);
});
