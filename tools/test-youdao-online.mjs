import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../extension/youdao-online.js', import.meta.url), 'utf8');
function provider(fetch) {
  const context = { fetch, URL, URLSearchParams, AbortSignal, TextDecoder };
  runInNewContext(source, context);
  return context.FudokiYoudao;
}

test('Youdao accepts bounded English selections, not Japanese or Han text', () => {
  const { eligible } = provider(() => assert.fail('unexpected request'));
  assert.equal(eligible('I love reading books.'), true);
  for (const value of [null, '123', 'I love 東京', 'a'.repeat(501)]) assert.equal(eligible(value), false);
});

test('Youdao sends only the selected text and the fixed translation direction', async () => {
  const youdao = provider((url, options) => {
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.redirect, 'error');
    if (url.hostname === 'dict.youdao.com') {
      assert.equal(url.href, 'https://dict.youdao.com/jsonapi?q=hello');
      return Response.json({ ec:{ word:[{ ukphone:'həˈləʊ', trs:[{ tr:[{ l:{ i:['int. 你好'] } }] }] }] } });
    }
    assert.equal(url, 'https://m.youdao.com/translate');
    assert.equal(options.method, 'POST');
    assert.deepEqual([...options.body], [['inputtext', 'Hello there!'], ['type', 'EN2ZH_CN']]);
    return new Response('<p>Not translation</p><ul id="translateResult"><li>你好 &amp; &#x4e16;&#30028;</li></ul>', { headers:{ 'content-type':'text/html;charset=UTF-8' } });
  });
  const result = await youdao.dictionary('hello');
  assert.equal(result.words[0].meanings[0], 'int. 你好');
  assert.equal(result.words[0].uk, 'həˈləʊ');
  assert.equal((await youdao.translate('Hello there!')).translation, '你好 & 世界');
});

test('Youdao rejects network errors and unexpected response pages', async () => {
  await assert.rejects(provider(() => new Response('', { status:503 })).translate('Hello there!'), /unavailable/);
  await assert.rejects(provider(() => new Response('<h1>Page changed</h1>', { headers:{ 'content-type':'text/html' } })).translate('Hello there!'), /result unavailable/);
});
