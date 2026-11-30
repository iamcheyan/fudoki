import assert from 'node:assert/strict';
import test from 'node:test';
import { conjugateEntry } from '../extension/verb-grammar.mjs';

const entry = (lemma, pos) => ['id', [lemma], [lemma], [[pos, ['gloss'], [], [], [], []]], [], true];
const forms = (lemma, pos) => Object.fromEntries(conjugateEntry(entry(lemma, pos)).forms.map(form => [form.key, form.form]));

test('ichidan chart includes core and extended forms with grammar guidance', () => {
  const result = conjugateEntry(entry('食べる', 'v1'));
  const chart = Object.fromEntries(result.forms.map(form => [form.key, form.form]));
  assert.equal(result.type, '一段動詞');
  assert.match(result.guide, /去掉「る」/);
  assert.deepEqual([chart.masu, chart.politeNegative, chart.politePast, chart.politePastNegative, chart.negative, chart.negativePast,
    chart.te, chart.past, chart.potential, chart.passive, chart.causative, chart.causativePassive, chart.volitional, chart.conditional, chart.tara, chart.imperative],
  ['食べます','食べません','食べました','食べませんでした','食べない','食べなかった','食べて','食べた','食べられる','食べられる','食べさせる','食べさせられる','食べよう','食べれば','食べたら','食べろ']);
  assert.match(result.forms.find(form => form.key === 'te').explanation, /请求/);
});

test('godan sound changes, iku exception, and irregular verb charts are handled', () => {
  assert.deepEqual([forms('書く','v5k').te, forms('書く','v5k').past, forms('書く','v5k').negative], ['書いて','書いた','書かない']);
  assert.match(conjugateEntry(entry('書く','v5k')).guide, /書か・き・く・け・こ/);
  assert.deepEqual([forms('泳ぐ','v5g').te, forms('泳ぐ','v5g').past], ['泳いで','泳いだ']);
  assert.deepEqual([forms('読む','v5m').te, forms('読む','v5m').past], ['読んで','読んだ']);
  assert.deepEqual([forms('行く','v5k').te, forms('行く','v5k').past], ['行って','行った']);
  assert.equal(forms('勉強','vs-i').masu, '勉強します');
  assert.equal(forms('勉強','vs-i').dictionary, '勉強する');
  assert.equal(forms('来る','vk').potential, '来られる');
  assert.equal(conjugateEntry(entry('猫','n')), null);
});
