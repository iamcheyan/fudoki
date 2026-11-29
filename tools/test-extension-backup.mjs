import assert from 'node:assert/strict';
import test from 'node:test';
import { connect, documents, merge, payloadFor } from '../extension/backup.js';

const local = [{ id: 'one', content: '東京', sourceUrl: 'https://example.net/' }];
const repo = { id: 1, private: true, default_branch: 'main' };
const sha = 'a'.repeat(40);
const json = (body) => Response.json(body);

test('private repository: UTF-8 backup, restore and stale SHA', async () => {
  let written;
  let changed = false;
  const client = await connect('owner/repo', 'test-credential', async (url, options) => {
    assert.equal(new URL(url).origin, 'https://api.github.com');
    assert.equal(options.redirect, 'error');
    if (url.endsWith('/repo')) return json(repo);
    if (options.method === 'PUT') {
      const body = JSON.parse(options.body);
      assert.equal(body.branch, 'main');
      assert.equal(body.sha, sha);
      if (changed) return new Response('', { status: 409 });
      written = body.content;
      return json({});
    }
    assert.ok(url.endsWith('/fudoki-articles.json?ref=main'));
    if (!written) return new Response('', { status: 404 });
    return json({ type:'file', sha, size: 100, encoding:'base64', content:written });
  });
  assert.equal(await client.read(), null);
  await client.write(payloadFor(local), sha);
  assert.deepEqual(await client.read(), { sha, docs: local });
  changed = true;
  await assert.rejects(client.write(payloadFor(local), sha), /内容をもう一度確認/);
});

test('public targets are rejected; invalid and duplicate docs cannot replace local items', async () => {
  await assert.rejects(connect('owner/repo', 'test-credential', async () => json({ ...repo, private: false })), /非公開リポジトリ/);
  assert.throws(() => documents(payloadFor([...local, ...local])), /同じ ID/);
  assert.throws(() => documents(payloadFor([{ id:'foo' }])), /バックアップ形式ではありません/);
  assert.deepEqual(merge(local, [{ id:'one', content:'remote' }, { id:'two', content:'日本' }]), [...local, { id:'two', content:'日本' }]);
});
