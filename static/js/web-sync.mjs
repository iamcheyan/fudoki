import { cleanState, connectSync, mergeStates, preferenceKeys, seal, unseal } from '../../extension/sync-core.mjs';

const texts = 'fudoki:texts';
const activeId = 'fudoki:activeId';
const empty = { docs: [], settings: {} };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const excluded = doc => doc.locked || doc.folder === 'samples';
const order = (a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
const syncedFields = ['id', 'content', 'title', 'sourceUrl', 'folder', 'createdAt', 'updatedAt', 'favorite', 'locked'];
const localChanged = 'プレビュー後にこの端末の内容が変更されました。同期内容をもう一度確認してください。';
const remoteChanged = 'リポジトリの内容が変更されました。同期内容をもう一度確認してください。';

function readWorkspace(storage, baseKey) {
  return Object.fromEntries([texts, 'texts', baseKey, ...preferenceKeys].map(key => [key, storage.getItem(key)]));
}

function localDocuments(raw, base) {
  let docs;
  try { docs = JSON.parse(raw ?? (base.docs.length ? 'null' : '[]')); } catch { /* reject malformed data below */ }
  if (!Array.isArray(docs) || docs.some(doc => !doc || typeof doc.id !== 'string') ||
      new Set(docs.map(doc => doc.id)).size !== docs.length) {
    throw new Error('この端末の記事データが正しくありません。先にバックアップを確認してください。');
  }
  return docs;
}

function mergedDocuments(docs, local, merged) {
  const before = new Map(local.docs.map(doc => [doc.id, doc]));
  const after = new Map(merged.docs.map(doc => [doc.id, doc]));
  const result = [];
  for (const doc of docs) {
    if (excluded(doc)) { result.push(doc); continue; }
    const next = after.get(doc.id);
    if (!next) continue;
    after.delete(doc.id);
    if (same(before.get(doc.id), next)) { result.push(doc); continue; }
    const extras = Object.fromEntries(Object.entries(doc).filter(([key]) => !syncedFields.includes(key)));
    // The workspace also accepts legacy line arrays and local-only metadata.
    result.push({ ...extras, ...next, content: next.content === before.get(doc.id).content ? doc.content : next.content });
  }
  return [...result, ...after.values()];
}

function commit(storage, changes) {
  const write = (key, value) => value === null ? storage.removeItem(key) : storage.setItem(key, value);
  const applied = [];
  try {
    for (const [key, value] of changes) {
      const previous = storage.getItem(key);
      if (previous === value) continue;
      write(key, value);
      applied.push([key, previous]);
    }
  } catch {
    // A failed setItem does not change its key. Undo earlier writes only if they are still ours.
    for (const [key, previous] of applied.reverse()) {
      try { if (storage.getItem(key) === changes.get(key)) write(key, previous); } catch { /* best effort */ }
    }
    throw new Error('この端末に同期結果を保存できませんでした。空き容量を確認してから、同期内容をもう一度確認してください。');
  }
}

export async function prepareWebSync({ storage, repo, token, password, fetcher, locks = globalThis.navigator?.locks }) {
  if (!globalThis.crypto?.subtle || !locks) throw new Error('HTTPS または localhost の対応ブラウザーで同期ページを開いてください。');
  if (Array.from(password).length < 16) throw new Error('同期用パスフレーズは16文字以上にしてください。');
  const client = await connectSync(repo, token, fetcher);
  const { identity } = client;
  const baseKey = `fudoki:sync-base:${identity}`;
  const saved = readWorkspace(storage, baseKey);
  const base = saved[baseKey] === null ? empty : cleanState(JSON.parse(saved[baseKey]));
  // Before the workspace has run its legacy migration, do not replace an old local library with a remote one.
  if (saved[texts] === null && saved.texts !== null) throw new Error('先に記事一覧を開いて、この端末の旧データを移行してください。');
  const docs = localDocuments(saved[texts], base);
  const local = cleanState({
    docs: docs.filter(doc => !excluded(doc)).map(doc => Array.isArray(doc.content) && doc.content.every(line => typeof line === 'string')
      ? { ...doc, content: doc.content.join('\n') } : doc).sort(order),
    settings: Object.fromEntries(preferenceKeys.map(key => [key, saved[key]]))
  });
  const file = await client.read();
  if (!file && saved[baseKey] !== null) throw new Error('同期ファイルが見つかりません。先にリポジトリの元のファイルを復元してください。');
  const remote = file ? await unseal(file.text, password) : empty;
  const skipped = docs.filter(excluded);
  const skippedIds = new Set(skipped.map(doc => doc.id));
  const collision = doc => skippedIds.has(doc.id) || excluded(doc);
  const collisionError = 'ロック中またはサンプルの記事が同期対象と重複しています。記事の設定を確認してください。';
  if (remote.docs.some(collision)) throw new Error(collisionError);
  const { state, articleConflicts, preferenceConflicts } = await mergeStates(base, local, remote);
  if (state.docs.some(collision)) throw new Error(collisionError);
  const nextDocs = mergedDocuments(docs, local, state);
  const mergedIds = new Set(state.docs.map(doc => doc.id));
  const removals = snapshot => snapshot.docs.filter(doc => !mergedIds.has(doc.id)).length;
  const encrypted = !file || !same([...remote.docs].sort(order), state.docs) || !same(remote.settings, state.settings)
    ? await seal(state, password) : null;
  password = '';

  let used = false;
  return {
    localCount: local.docs.length, remoteCount: remote.docs.length, mergedCount: state.docs.length,
    localRemovals: removals(local), remoteRemovals: removals(remote),
    excludedCount: skipped.length, articleConflicts, preferenceConflicts, push: encrypted !== null,
    cancel() { used = true; token = ''; },
    async confirm() {
      if (used) throw new Error('同期内容をもう一度確認してください。');
      used = true;
      const confirmToken = token;
      token = '';
      return locks.request('fudoki:web-sync', async () => {
        const unchanged = () => same(readWorkspace(storage, baseKey), saved);
        if (!unchanged()) throw new Error(localChanged);
        const current = await connectSync(repo, confirmToken, fetcher);
        if (current.identity !== identity || (await current.read())?.sha !== file?.sha) throw new Error(remoteChanged);
        if (!unchanged()) throw new Error(localChanged);
        if (encrypted !== null) await current.write(encrypted, file?.sha);
        if (!unchanged()) {
          // The editor does not use our lock. The push succeeded, but do not replace
          // the newer local values. Compare them to the preview's local snapshot on retry.
          if (encrypted !== null && storage.getItem(baseKey) === saved[baseKey]) {
            commit(storage, new Map([[baseKey, JSON.stringify(local)]]));
          }
          return { localApplied: false };
        }

        const active = storage.getItem(activeId);
        const changes = new Map([[baseKey, JSON.stringify(state)]]);
        for (const key of preferenceKeys) {
          if (local.settings[key] !== state.settings[key]) changes.set(key, state.settings[key] ?? null);
        }
        if (!nextDocs.some(doc => doc.id === active)) changes.set(activeId, (nextDocs.find(doc => !excluded(doc)) ?? nextDocs[0])?.id ?? '');
        if (!same(docs, nextDocs)) changes.set(texts, JSON.stringify(nextDocs));
        commit(storage, changes);
        return { localApplied: true };
      });
    }
  };
}
