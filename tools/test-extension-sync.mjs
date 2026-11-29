import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanState, connectSync, decodeText, encodeText, mergeStates, seal, unseal } from '../extension/sync-core.mjs';
const state = (docs = [], theme) => cleanState({ docs, settings:{'fudoki:theme':theme} });
const article = (id,content) => ({id,content,sourceUrl:'https://example.test/reading'});
const password = crypto.randomUUID();

test('authenticated encryption hides Japanese content, preferences and source URL', async () => {
  const original = state([article('1','日本語を読む')],'dark');
  const encrypted = await seal(original,password);
  assert.doesNotMatch(encrypted,/日本語|example\.test|dark/);
  assert.notEqual(await seal(original,password),encrypted);
  assert.deepEqual(await unseal(encrypted,password),original);
  await assert.rejects(unseal(encrypted,'incorrect-test-passphrase'),/復号できませんでした/);
  const envelope = JSON.parse(encrypted);
  envelope.ciphertext = (envelope.ciphertext[0] === 'A' ? 'B' : 'A') + envelope.ciphertext.slice(1);
  await assert.rejects(unseal(JSON.stringify(envelope),password),/復号できませんでした/);
});

test('two devices preserve independent edits and conflict copies, propagate deletions', async () => {
  const baseline = state([article('1','original'),article('2','delete me'),article('3','original')],'dark');
  const local = state([article('1','local'),article('3','original')],'dark');
  const remote = state([article('1','remote'),article('2','delete me'),article('3','updated')],'light');
  const merged = await mergeStates(baseline,local,remote);
  assert.equal(merged.articleConflicts,1);
  assert.deepEqual(merged.state.docs.map(d => d.content),['local','updated','remote']);
  assert.equal(merged.state.settings['fudoki:theme'],'light');
  assert.deepEqual((await mergeStates(state(),state(),merged.state)).state,merged.state);
  const edited = await mergeStates(state([article('1','original')]),state(),state([article('1','remote edit')]));
  assert.equal(edited.state.docs[0].content,'remote edit');
});

test('GitHub API round trip and stale SHA rejection', async () => {
  let remote;
  const client = await connectSync('iamcheyan/fudoki-data','fixture-token',async (url,options) => {
    assert.equal(new URL(url).origin,'https://api.github.com');
    if (url.endsWith('/fudoki-data')) return Response.json({ id:1, default_branch:'master' });
    if (options.method === 'GET') return remote ? Response.json(remote) : new Response(null,{status:404});
    const body = JSON.parse(options.body);
    if (body.sha !== remote?.sha) return new Response(null,{status:409});
    assert.match(decodeText(body.content),/fudoki-sync-v1/);
    remote = { type:'file', encoding:'base64', size:400, content:body.content, sha:'a'.repeat(40) };
    return Response.json({});
  });
  assert.equal(await client.read(),null);
  const remoteState = state([article('1','東京')]);
  await client.write(await seal(remoteState,password));
  assert.deepEqual(await unseal((await client.read()).text,password),remoteState);
  await assert.rejects(client.write(encodeText('obsolete'),'b'.repeat(40)),/リポジトリの内容が変更された/);
});
