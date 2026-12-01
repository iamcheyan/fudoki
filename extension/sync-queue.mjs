import { normalizeSyncRepo } from './sync-core.mjs';

export const syncQueueKey = 'fudoki:sync-queue:v1';

// This is an intent to revisit the sync screen, never an upload job or a credential store.
export function createSyncQueue(storage, locks = globalThis.navigator?.locks) {
  const serial = action => locks ? locks.request(syncQueueKey, action) : Promise.resolve().then(action);
  function read() {
    try {
      const entry = JSON.parse(storage.getItem(syncQueueKey));
      if (!entry || Object.keys(entry).length !== 4 || entry.version !== 1 ||
          !/^[a-f0-9-]{36}$/i.test(entry.id) || !Number.isSafeInteger(entry.createdAt) ||
          entry.createdAt <= 0 || normalizeSyncRepo(entry.repo) !== entry.repo) return null;
      return entry;
    } catch { return null; }
  }
  return {
    read,
    save(repo) {
      return serial(() => {
        const normalized = normalizeSyncRepo(repo);
        if (!normalized) throw new Error('リポジトリ名を「所有者/名前」で入力してください。');
        const entry = { version: 1, id: crypto.randomUUID(), repo: normalized, createdAt: Date.now() };
        storage.setItem(syncQueueKey, JSON.stringify(entry));
        return entry;
      });
    },
    clear(id) {
      return serial(() => {
        if (id && read()?.id === id) storage.removeItem(syncQueueKey);
      });
    },
  };
}

export function mountSyncQueue({ repo, save, discard, label, status, clearPreview, clearCredentials }) {
  const queue = createSyncQueue(window.localStorage);
  let shown;
  function render() {
    shown = queue.read();
    label.textContent = shown ? `同期待ち：${shown.repo}。再開するには認証情報を入力し、変更を確認してください。` : '';
    discard.hidden = !shown;
  }
  render();
  if (shown) repo.value = shown.repo;
  save.addEventListener('click', async () => {
    clearPreview();
    clearCredentials();
    try {
      const entry = await queue.save(repo.value);
      repo.value = entry.repo;
      status('この端末に同期待ちを保存しました。自動送信は行いません。');
    } catch (error) {
      status(error?.message?.startsWith('リポジトリ名') ? error.message : '同期待ちを保存できませんでした。');
    }
    render();
  });
  discard.addEventListener('click', async () => {
    clearPreview();
    clearCredentials();
    try {
      await queue.clear(shown?.id);
      status('同期待ちを取り消しました。');
    } catch { status('同期待ちを取り消せませんでした。'); }
    render();
  });
  window.addEventListener('storage', event => {
    if (event.storageArea === window.localStorage && (event.key === syncQueueKey || event.key === null)) render();
  });
  return {
    capture(value) {
      const entry = queue.read();
      return entry && entry.repo === normalizeSyncRepo(value) ? entry.id : undefined;
    },
    async completed(id) {
      try { await queue.clear(id); }
      catch { return false; }
      finally { render(); }
      return true;
    },
  };
}
