const origin = 'https://api.github.com';
const key = 'fudoki:texts';
const max = 750000; // Keep base64 Contents API GET responses below its 1 MB limit.
const filename = 'fudoki-articles.json';

export function documents(payload) {
  const docs = payload?.data?.documents;
  if (payload?.app !== 'Fudoki' || payload.version !== 3 || !Array.isArray(docs) || docs.some((doc) =>
    !doc || typeof doc.id !== 'string' || !doc.id || typeof doc.content !== 'string')) throw new Error('Fudoki のバックアップ形式ではありません。');
  if (new Set(docs.map((doc) => doc.id)).size !== docs.length) throw new Error('バックアップ内に同じ ID の記事があります。');
  return docs;
}
export function merge(local, incoming) {
  const known = new Set(local.map(({ id }) => id));
  return [...local, ...incoming.filter(({ id }) => !known.has(id))];
}
export function payloadFor(docs) {
  const data = { documents: docs.filter((doc) => !doc.locked && doc.folder !== 'samples'), activeId: '', settings: {} };
  return { app: 'Fudoki', version: 3, createdAt: new Date().toISOString(), data };
}
export async function connect(repo, token, fetcher = fetch) {
  if (!/^[a-z\d][a-z\d-]*\/(?!\.{1,2}$)[\w.-]+$/i.test(repo) || !token) throw new Error('有効なリポジトリ名とトークンを入力してください。');
  const path = `${origin}/repos/${repo}`;
  async function request(url, method = 'GET', body) {
    const response = await fetcher(url, {
      method, redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(20000),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body)
    });
    if (method === 'GET' && response.status === 404) return null;
    if (response.status === 409 || response.status === 422) throw new Error('バックアップが変更されたか、ブランチに書き込めません。内容をもう一度確認してください。');
    if (!response.ok) throw new Error(`GitHub がエラーを返しました（${response.status}）。トークンとリポジトリの権限を確認してください。`);
    return response.json();
  }
  let identity;
  async function privateRepo() {
    const data = await request(path);
    if (data?.private !== true || !data.default_branch) throw new Error('トークンでアクセスできる非公開リポジトリが必要です。');
    if (identity && (data.id !== identity.id || data.default_branch !== identity.default_branch)) throw new Error('リポジトリまたは既定のブランチが変更されました。内容をもう一度確認してください。');
    return data;
  }
  identity = await privateRepo();
  const endpoint = `${path}/contents/${filename}`;
  return {
    branch: identity.default_branch,
    async read() {
      const file = await request(`${endpoint}?ref=${encodeURIComponent(identity.default_branch)}`);
      if (!file) return null;
      if (file.type !== 'file' || file.encoding !== 'base64' || file.size > max || typeof file.content !== 'string' || !/^[\da-f]{40}$/i.test(file.sha)) throw new Error('リポジトリのファイル形式が未対応か、容量の上限を超えています。');
      const bytes = Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0));
      return { sha: file.sha, docs: documents(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))) };
    },
    async write(payload, sha) {
      const bytes = new TextEncoder().encode(JSON.stringify(payload));
      if (bytes.length > max) throw new Error('バックアップが750 KBを超えています。記事一覧から JSON をエクスポートしてください。');
      await privateRepo();
      let binary = '';
      for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      await request(endpoint, 'PUT', { message: 'Update Fudoki article backup', branch: identity.default_branch, content: btoa(binary), ...(sha && { sha }) });
    }
  };
}

if (typeof document !== 'undefined') {
  const api = globalThis.browser ?? globalThis.chrome;
  const $ = (id) => document.getElementById(id);
  let pending;
  const read = async () => (await api.storage.local.get(key))[key] ?? [];
  const clear = () => { pending = null; $('preview').hidden = true; };
  function busy(value) { for (const id of ['upload', 'download', 'confirm', 'cancel', 'repo', 'token']) $(id).disabled = value; }
  async function preview(mode) {
    clear(); busy(true); $('status').textContent = '読み込み中…';
    const target = $('repo').value.trim(), token = $('token').value.trim();
    $('token').value = '';
    try {
      if (!token) throw new Error('トークンを入力してください。');
      if (!await api.permissions.request({ origins: [`${origin}/*`] })) throw new Error('GitHub API へのアクセスが許可されていません。');
      const client = await connect(target, token);
      const remote = await client.read();
      const local = await read();
      const location = `${target} · ${client.branch} · ${filename}`;
      if (mode === 'upload') {
        const payload = payloadFor(local);
        if (!payload.data.documents.length) throw new Error('バックアップできる記事がありません。');
        $('details').textContent = `${location}\n記事 ${payload.data.documents.length}件をアップロードします。${remote ? `既存のバックアップ（${remote.docs.length}件）を置き換えます。以前の版は Git の履歴に残ります。` : '新しいバックアップを作成します。'}`;
        pending = async () => { await client.write(payload, remote?.sha); return `記事 ${payload.data.documents.length}件をバックアップしました。`; };
      } else {
        if (!remote) throw new Error('バックアップが見つかりません。');
        $('details').textContent = `${location}\nバックアップには記事が${remote.docs.length}件あり、${merge(local, remote.docs).length - local.length}件を追加できます。この端末にある同じ ID の記事は上書きされません。`;
        pending = () => navigator.locks.request('fudoki:articles', async () => {
          const latest = await read();
          const result = merge(latest, remote.docs);
          await api.storage.local.set({ [key]: result });
          return `復元が完了しました。記事を${result.length - latest.length}件追加しました。`;
        });
      }
      $('confirm').textContent = mode === 'upload' ? 'アップロードする' : '復元する';
      $('status').textContent = '';
      $('preview').hidden = false;
    } catch (error) { $('status').textContent = /[ぁ-んァ-ン]/u.test(error?.message ?? '') ? error.message : '内容を確認できませんでした。'; }
    finally { busy(false); }
  }
  $('upload').onclick = () => preview('upload');
  $('download').onclick = () => preview('download');
  $('repo').oninput = clear;
  $('token').oninput = clear;
  $('cancel').onclick = clear;
  $('confirm').onclick = async () => {
    const perform = pending;
    clear(); if (!perform) return;
    busy(true); $('status').textContent = '処理中…';
    try { $('status').textContent = await perform(); }
    catch (error) { $('status').textContent = /[ぁ-んァ-ン]/u.test(error?.message ?? '') ? error.message : '処理を完了できませんでした。'; }
    finally { busy(false); }
  };
}
