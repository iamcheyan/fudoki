import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSyncQueue, syncQueueKey } from '../extension/sync-queue.mjs';

function fixture() {
  const data = new Map();
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
  return { data, queue: createSyncQueue(storage) };
}
test('resume stores repository metadata only; successful completion clears the matching intent', async () => {
  const { data, queue } = fixture();
  assert.equal(queue.read(), null);
  const entry = await queue.save(' Fixture/Articles ');
  assert.equal(entry.repo, 'fixture/articles');
  assert.deepEqual(Object.keys(JSON.parse(data.get(syncQueueKey))).sort(), ['createdAt', 'id', 'repo', 'version']);
  assert.deepEqual(queue.read(), entry);
  await queue.clear(entry.id);
  assert.equal(queue.read(), null);
});
test('newer intents survive stale completion and malformed targets are rejected', async () => {
  const { data, queue } = fixture();
  const first = await queue.save('owner/repo');
  const next = await queue.save('owner/repo');
  await queue.clear(first.id);
  assert.deepEqual(queue.read(), next);
  await assert.rejects(queue.save('https://bad.test/owner/repo'));
  await assert.rejects(queue.save('owner/..'));
  assert.deepEqual(queue.read(), next);
  data.set(syncQueueKey, JSON.stringify({ ...next, token: 'synthetic' }));
  assert.equal(queue.read(), null);
});
