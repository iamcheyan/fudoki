const origin = 'https://api.github.com';
const key = 'fudoki:texts';
const max = 750000; // Keep base64 Contents API GET responses below its 1 MB limit.
const filename = 'fudoki-articles.json';

export function documents(payload) {
  const docs = payload?.data?.documents;
  if (payload?.app !== 'Fudoki' || payload.version !== 3 || !Array.isArray(docs) || docs.some((doc) =>
    !doc || typeof doc.id !== 'string' || !doc.id || typeof doc.content !== 'string')) throw new Error('不是有效的 Fudoki 文章备份。');
  if (new Set(docs.map((doc) => doc.id)).size !== docs.length) throw new Error('备份中有重复文章 ID。');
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
  if (!/^[a-z\d][a-z\d-]*\/(?!\.{1,2}$)[\w.-]+$/i.test(repo) || !token) throw new Error('请输入有效的仓库名称和令牌。');
  const path = `${origin}/repos/${repo}`;
  async function request(url, method = 'GET', body) {
    const response = await fetcher(url, {
      method, redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(20000),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body)
    });
    if (method === 'GET' && response.status === 404) return null;
    if (response.status === 409 || response.status === 422) throw new Error('备份文件已变化，或仓库分支无法写入。请重新预览。');
    if (!response.ok) throw new Error(`GitHub 返回 ${response.status}，请检查令牌与仓库权限。`);
    return response.json();
  }
  let identity;
  async function privateRepo() {
    const data = await request(path);
    if (data?.private !== true || !data.default_branch) throw new Error('需要令牌可访问的私有仓库。');
    if (identity && (data.id !== identity.id || data.default_branch !== identity.default_branch)) throw new Error('仓库或默认分支已变化，请重新预览。');
    return data;
  }
  identity = await privateRepo();
  const endpoint = `${path}/contents/${filename}`;
  return {
    branch: identity.default_branch,
    async read() {
      const file = await request(`${endpoint}?ref=${encodeURIComponent(identity.default_branch)}`);
      if (!file) return null;
      if (file.type !== 'file' || file.encoding !== 'base64' || file.size > max || typeof file.content !== 'string' || !/^[\da-f]{40}$/i.test(file.sha)) throw new Error('远端文件格式不支持或超过备份大小限制。');
      const bytes = Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0));
      return { sha: file.sha, docs: documents(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))) };
    },
    async write(payload, sha) {
      const bytes = new TextEncoder().encode(JSON.stringify(payload));
      if (bytes.length > max) throw new Error('备份超过 750 KB，请使用文章库的 JSON 导出。');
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
    clear(); busy(true); $('status').textContent = '读取中…';
    const target = $('repo').value.trim(), token = $('token').value.trim();
    $('token').value = '';
    try {
      if (!token) throw new Error('请输入令牌。');
      if (!await api.permissions.request({ origins: [`${origin}/*`] })) throw new Error('未授予 GitHub API 访问权限。');
      const client = await connect(target, token);
      const remote = await client.read();
      const local = await read();
      const location = `${target} · ${client.branch} · ${filename}`;
      if (mode === 'upload') {
        const payload = payloadFor(local);
        if (!payload.data.documents.length) throw new Error('没有可备份的文章。');
        $('details').textContent = `${location}\n将上传 ${payload.data.documents.length} 篇文章。${remote ? `这会替换远端的 ${remote.docs.length} 篇文章，旧版本仍保留在 Git 历史里。` : '将创建新的备份文件。'}`;
        pending = async () => { await client.write(payload, remote?.sha); return `已备份 ${payload.data.documents.length} 篇文章。`; };
      } else {
        if (!remote) throw new Error('未找到备份文件。');
        $('details').textContent = `${location}\n备份有 ${remote.docs.length} 篇文章，预计新增 ${merge(local, remote.docs).length - local.length} 篇。不会覆盖本地同 ID 的文章。`;
        pending = () => navigator.locks.request('fudoki:articles', async () => {
          const latest = await read();
          const result = merge(latest, remote.docs);
          await api.storage.local.set({ [key]: result });
          return `恢复完成，新增 ${result.length - latest.length} 篇。`;
        });
      }
      $('confirm').textContent = mode === 'upload' ? '确认上传' : '确认恢复';
      $('status').textContent = '';
      $('preview').hidden = false;
    } catch (error) { $('status').textContent = error.message; }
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
    busy(true); $('status').textContent = '处理中…';
    try { $('status').textContent = await perform(); }
    catch (error) { $('status').textContent = error.message; }
    finally { busy(false); }
  };
}
