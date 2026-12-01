import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { decodeText, encodeText, seal, syncFile, unseal } from '../extension/sync-core.mjs';
import { prepareWebSync } from '../static/js/web-sync.mjs';

const texts = 'fudoki:texts', activeId = 'fudoki:activeId', theme = 'fudoki:theme';
const baseKey = 'fudoki:sync-base:11:main';
const repo = 'fixture/articles';
const token = `fixture-${crypto.randomUUID()}`;
const password = crypto.randomUUID();
const doc = (id, content = `日本語の記事 ${id}`) => ({ id, content });
const state = (docs, settings = {}) => ({ docs, settings });
const article = doc('local');
const sample = { ...doc('sample', ['A', 'B']), folder: 'samples', locked: true };
const locked = { ...doc('locked'), locked: true };

function storageWith(docs, settings = {}) {
  const data = new Map([[texts, JSON.stringify(docs)], ...Object.entries(settings)]);
  return {
    data,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key)
  };
}

function mockGitHub() {
  const mock = { puts: [], requests: [], file: null, branch: 'main', id: 11, beforePut: null, beforeRead: null };
  mock.replace = text => {
    mock.file = {
      encoding: 'base64', type: 'file', content: encodeText(text), size: Buffer.byteLength(text),
      sha: createHash('sha1').update(text).digest('hex')
    };
  };
  mock.fetcher = async (url, options) => {
    const endpoint = `https://api.github.com/repos/${repo}`;
    assert.equal(options.headers.Authorization, `Bearer ${token}`);
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.cache, 'no-store');
    mock.requests.push(options.method);
    if (url === endpoint) return Response.json({ id: mock.id, default_branch: mock.branch });
    if (options.method === 'GET') {
      assert.equal(url, `${endpoint}/contents/${syncFile}?ref=${mock.branch}`);
      if (mock.beforeRead) await mock.beforeRead();
      return mock.file ? Response.json(mock.file) : new Response(null, { status: 404 });
    }
    assert.equal(options.method, 'PUT');
    assert.equal(url, `${endpoint}/contents/${syncFile}`);
    const body = JSON.parse(options.body);
    mock.puts.push(body);
    assert.equal(body.branch, mock.branch);
    if (mock.beforePut) await mock.beforePut();
    if (body.sha !== mock.file?.sha) return new Response(null, { status: 409 });
    mock.replace(decodeText(body.content));
    return Response.json({});
  };
  return mock;
}

const prepare = (storage, remote, passphrase = password) => prepareWebSync({
  storage, repo, token, password: passphrase, fetcher: remote.fetcher, locks: { request: (_, action) => action() }
});
const storedDocs = storage => JSON.parse(storage.getItem(texts));

test('first push writes only an extension-compatible encrypted file after explicit confirmation', async () => {
  const local = { ...article, content: ['一行目', '二行目'], folderId: 'web-only' };
  const storage = storageWith([sample, local, locked], { [theme]: 'dark', 'fudoki:wordbook': 'keep private' });
  const before = [...storage.data];
  const remote = mockGitHub();
  const preview = await prepare(storage, remote);
  assert.equal(preview.push, true);
  assert.equal(preview.localCount, 1);
  assert.equal(preview.excludedCount, 2);
  assert.equal(remote.puts.length, 0);
  assert.deepEqual([...storage.data], before);
  await preview.confirm();
  assert.equal(remote.puts.length, 1);
  assert.equal(remote.puts[0].sha, undefined);
  const encrypted = decodeText(remote.puts[0].content);
  assert.doesNotMatch(encrypted, /一行目|web-only|keep private|dark/);
  const decoded = await unseal(encrypted, password);
  assert.deepEqual(decoded, state([doc('local', '一行目\n二行目')], { [theme]: 'dark' }));
  assert.deepEqual(storedDocs(storage), [sample, local, locked]);
  assert.equal(storage.getItem('fudoki:wordbook'), 'keep private');
  assert.deepEqual(JSON.parse(storage.getItem(baseKey)), decoded);
  assert.ok([...storage.data.values()].every(value => !value.includes(token) && !value.includes(password)));
  await assert.rejects(preview.confirm(), /もう一度確認/);
});

test('cancel invalidates a prepared push without changing local or remote data', async () => {
  const storage = storageWith([article]);
  const remote = mockGitHub();
  const before = [...storage.data];
  const preview = await prepare(storage, remote);
  const requests = remote.requests.length;
  preview.cancel();
  await assert.rejects(preview.confirm(), /もう一度確認/);
  assert.equal(remote.requests.length, requests);
  assert.deepEqual([...storage.data], before);
});

test('pull applies extension data, including deletions, and fixes a deleted active ID', async () => {
  const incoming = { ...doc('incoming'), title: 'From extension', sourceUrl: 'https://example.test/article' };
  const storage = storageWith([sample, article], {
    [activeId]: article.id, [theme]: 'light', [baseKey]: JSON.stringify(state([article], { [theme]: 'light' }))
  });
  const remote = mockGitHub();
  remote.replace(await seal(state([incoming], { [theme]: 'dark' }), password));
  const preview = await prepare(storage, remote);
  assert.equal(preview.push, false);
  assert.equal(preview.localRemovals, 1);
  assert.equal(preview.remoteRemovals, 0);
  await preview.confirm();
  assert.deepEqual(storedDocs(storage), [sample, incoming]);
  assert.equal(storage.getItem(activeId), incoming.id);
  assert.equal(storage.getItem(theme), 'dark');
  assert.equal(remote.puts.length, 0);
});

test('concurrent edits create a separate copy while preserving local-only metadata', async () => {
  const edited = doc(article.id, 'edited locally');
  const storage = storageWith([{ ...edited, folderId: 'keep' }], {
    [theme]: 'dark', [baseKey]: JSON.stringify(state([article], { [theme]: 'system' }))
  });
  const remote = mockGitHub();
  remote.replace(await seal(state([doc(article.id, 'edited remotely')], { [theme]: 'light' }), password));
  const sha = remote.file.sha;
  const preview = await prepare(storage, remote);
  assert.equal(preview.articleConflicts, 1);
  assert.equal(preview.preferenceConflicts, 1);
  await preview.confirm();
  assert.equal(remote.puts[0].sha, sha);
  const [local, copy] = storedDocs(storage);
  assert.deepEqual(local, { ...edited, folderId: 'keep' });
  assert.equal(copy.content, 'edited remotely');
  assert.match(copy.title, /同期競合のコピー/);
  assert.equal(storage.getItem(theme), 'dark');
});

test('article, preference, or baseline writes invalidate a pending local preview', async () => {
  for (const [key, value] of [[texts, '[]'], [theme, 'dark'], [baseKey, JSON.stringify(state([]))]]) {
    const storage = storageWith([article]);
    const remote = mockGitHub();
    const preview = await prepare(storage, remote);
    storage.setItem(key, value);
    const before = [...storage.data];
    await assert.rejects(preview.confirm(), /この端末の内容が変更/);
    assert.equal(remote.puts.length, 0);
    assert.deepEqual([...storage.data], before);
  }
});

test('pull-only and push confirmations reject a different SHA and a changed default branch', async () => {
  for (const change of ['pull', 'push', 'branch', 'repo']) {
    const storage = storageWith(change === 'pull' ? [] : [article]);
    const before = [...storage.data];
    const remote = mockGitHub();
    remote.replace(await seal(state([doc('incoming')]), password));
    const preview = await prepare(storage, remote);
    if (change === 'branch') remote.branch = 'next';
    else if (change === 'repo') remote.id++;
    else remote.replace(await seal(state([doc('other')]), password));
    await assert.rejects(preview.confirm(), /リポジトリの内容が変更/);
    assert.deepEqual([...storage.data], before);
    assert.equal(remote.puts.length, 0);
  }
});

test('a file created after preview or changed during PUT cannot be overwritten', async () => {
  const replacement = await seal(state([doc('other')]), password);
  for (const where of ['before confirm', 'during PUT']) {
    const storage = storageWith([article]);
    const remote = mockGitHub();
    const preview = await prepare(storage, remote);
    if (where === 'before confirm') remote.replace(replacement);
    else remote.beforePut = () => remote.replace(replacement);
    await assert.rejects(preview.confirm(), /リポジトリの内容が変更/);
    assert.equal(decodeText(remote.file.content), replacement);
    assert.deepEqual([...storage.data.keys()], [texts]);
  }
});

test('edits during the confirmation GET prevent an upload or local apply', async () => {
  const storage = storageWith([article]);
  const remote = mockGitHub();
  const preview = await prepare(storage, remote);
  const recent = JSON.stringify([doc('local', 'recent')]);
  remote.beforeRead = () => storage.setItem(texts, recent);
  await assert.rejects(preview.confirm(), /この端末の内容が変更/);
  assert.equal(storage.getItem(texts), recent);
  assert.equal(remote.puts.length, 0);
});

test('edits during PUT survive locally, and retry pulls the incoming article instead of deleting it', async () => {
  const storage = storageWith([article]);
  const remote = mockGitHub();
  const incoming = doc('incoming');
  remote.replace(await seal(state([incoming], { [theme]: 'light' }), password));
  const preview = await prepare(storage, remote);
  const recent = doc('local', 'recent');
  remote.beforePut = () => {
    storage.setItem(texts, JSON.stringify([recent]));
    storage.setItem(theme, 'dark');
  };
  assert.deepEqual(await preview.confirm(), { localApplied: false });
  assert.deepEqual(storedDocs(storage), [recent]);
  assert.equal(storage.getItem(theme), 'dark');
  remote.beforePut = null;
  await (await prepare(storage, remote)).confirm();
  assert.deepEqual(storedDocs(storage), [recent, incoming]);
  assert.equal(storage.getItem(theme), 'dark');
});

test('wrong passphrase, plaintext file, and missing previously synced file fail closed', async () => {
  const remote = mockGitHub();
  const storage = storageWith([article]);
  const before = [...storage.data];
  remote.replace(await seal(state([doc('incoming')]), password));
  await assert.rejects(prepare(storage, remote, 'wrong-test-passphrase'), /復号できません/);
  remote.replace(JSON.stringify(state([doc('incoming')])));
  await assert.rejects(prepare(storage, remote), /復号できません/);
  assert.equal(remote.puts.length, 0);
  assert.deepEqual([...storage.data], before);
  storage.setItem(baseKey, JSON.stringify(state([article])));
  remote.file = null;
  await assert.rejects(prepare(storage, remote), /同期ファイルが見つかりません/);
  assert.equal(remote.puts.length, 0);
});

test('missing or corrupt local article storage is not mistaken for an intentional deletion', async () => {
  const remote = mockGitHub();
  const baseline = state([article]);
  remote.replace(await seal(baseline, password));
  const storage = storageWith([article], { [baseKey]: JSON.stringify(baseline) });
  storage.removeItem(texts);
  await assert.rejects(prepare(storage, remote), /記事データ/);
  storage.setItem(texts, 'malformed JSON');
  await assert.rejects(prepare(storage, remote), /記事データ/);
  assert.equal(remote.puts.length, 0);
  storage.setItem(texts, '[]');
  const preview = await prepare(storage, remote);
  assert.equal(preview.remoteRemovals, 1);
  await preview.confirm();
  assert.deepEqual((await unseal(decodeText(remote.puts[0].content), password)).docs, []);
});

test('an unmigrated local library blocks sync until the workspace opens', async () => {
  const storage = storageWith([]);
  storage.removeItem(texts);
  storage.setItem('texts', JSON.stringify([article]));
  const remote = mockGitHub();
  await assert.rejects(prepare(storage, remote), /旧データを移行/);
  assert.equal(remote.puts.length, 0);
  assert.equal(storage.getItem(texts), null);
});

test('a remote article cannot replace a local excluded document with the same ID', async () => {
  const storage = storageWith([sample, locked]);
  const remote = mockGitHub();
  remote.replace(await seal(state([doc(locked.id)]), password));
  await assert.rejects(prepare(storage, remote), /重複/);
  // Locking a previously synced article is not an instruction to delete its remote copy.
  storage.setItem(baseKey, JSON.stringify(state([doc(locked.id)])));
  await assert.rejects(prepare(storage, remote), /重複/);
  assert.deepEqual(storedDocs(storage), [sample, locked]);
  assert.equal(remote.puts.length, 0);
});

test('network or local storage failures do not apply a partial local merge', async () => {
  const storage = storageWith([article], { [theme]: 'dark' });
  const remote = mockGitHub();
  remote.replace(await seal(state([doc('incoming')]), password));
  const before = [...storage.data];
  const preview = await prepare(storage, remote);
  remote.beforePut = () => { throw new TypeError('Network error'); };
  await assert.rejects(preview.confirm(), /Network error/);
  assert.deepEqual([...storage.data], before);
  remote.beforePut = null;
  const write = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === texts) throw new DOMException('Quota exceeded', 'QuotaExceededError');
    write(key, value);
  };
  await assert.rejects((await prepare(storage, remote)).confirm(), /保存できませんでした/);
  assert.deepEqual([...storage.data], before);
});
