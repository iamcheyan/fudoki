import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeBook, reviewWord, validateImport } from '../static/js/wordbook-core.mjs';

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
