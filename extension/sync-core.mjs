export const defaultRepo = 'iamcheyan/fudoki-data';
export const syncFile = 'sync/fudoki-v1.enc.json';
export const github = 'https://api.github.com';
export const preferenceKeys = ['lang','theme','rate','volume','showKana','showRomaji','showPos','showDetails','autoRead','repeatPlay','showUnderline','readingScript','haAsWa','tokenAlignLeft','fontScale','inputFont','contentFont','sortAsc'].map((key) => `fudoki:${key}`);
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const limit = 750000;
const iterations = 600000;
const aad = encoder.encode('Fudoki sync v1');
export function base64(bytes) {
  let result = '';
  for (let i = 0; i < bytes.length; i += 8192) result += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(result);
}
const unbase64 = (str) => Uint8Array.from(atob(str), (char) => char.charCodeAt(0));
export const encodeText = (value) => base64(encoder.encode(value));
export const decodeText = (value) => decoder.decode(unbase64(value));

async function keyFor(password, salt) {
  if (Array.from(password).length < 16) throw new Error('同期用パスフレーズは16文字以上にしてください。ランダムに生成したものをおすすめします。');
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name:'PBKDF2', hash:'SHA-256', salt, iterations }, key, { name:'AES-GCM', length:256 }, false, ['encrypt','decrypt']);
}
export function cleanState(value) {
  if (!Array.isArray(value?.docs) || !value.settings || typeof value.settings !== 'object' || Array.isArray(value.settings)) throw new Error('同期データの形式が正しくありません。');
  const ids = new Set();
  const docs = value.docs.map((doc) => {
    if (!doc || typeof doc.id !== 'string' || !doc.id || doc.id.length > 200 || typeof doc.content !== 'string' || ids.has(doc.id)) throw new Error('同期データに無効な記事または重複した記事があります。');
    ids.add(doc.id);
    // Only sync article fields, not arbitrary keys imported from external JSON.
    const clean = { id:doc.id, content:doc.content };
    for (const k of ['title','sourceUrl','folder']) if (typeof doc[k] === 'string') clean[k] = doc[k];
    for (const k of ['createdAt','updatedAt']) if (Number.isFinite(doc[k])) clean[k] = doc[k];
    for (const k of ['favorite','locked']) if (typeof doc[k] === 'boolean') clean[k] = doc[k];
    return clean;
  });
  return { docs, settings:Object.fromEntries(preferenceKeys.filter((k) => typeof value.settings[k] === 'string' && value.settings[k].length <= 256).map((k) => [k,value.settings[k]])) };
}
export async function seal(state, password) {
  const data = encoder.encode(JSON.stringify(cleanState(state)));
  if (data.length > 550000) throw new Error('同期データが約550 KBを超えています。記事一覧からバックアップをエクスポートしてください。');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name:'AES-GCM', iv, additionalData:aad }, await keyFor(password,salt), data);
  return JSON.stringify({ format:'fudoki-sync-v1', salt:base64(salt), iv:base64(iv), ciphertext:base64(new Uint8Array(ciphertext)) });
}
export async function unseal(file, password) {
  if (typeof file !== 'string' || file.length > limit) throw new Error('リポジトリのファイルサイズが上限を超えています。');
  try {
    const parsed = JSON.parse(file);
    const { salt, iv, ciphertext } = parsed;
    if (parsed.format !== 'fudoki-sync-v1' || typeof salt !== 'string' || typeof iv !== 'string' || typeof ciphertext !== 'string') throw new Error();
    const saltBytes = unbase64(salt), ivBytes = unbase64(iv);
    if (saltBytes.length !== 16 || ivBytes.length !== 12) throw new Error();
    const data = await crypto.subtle.decrypt({ name:'AES-GCM', iv:ivBytes, additionalData:aad }, await keyFor(password,saltBytes), unbase64(ciphertext));
    return cleanState(JSON.parse(decoder.decode(data)));
  } catch { throw new Error('ファイルを復号できませんでした。同期用パスフレーズとファイルの形式を確認してください。リポジトリのファイルは上書きされません。'); }
}

export async function mergeStates(base, local, remote) {
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  const maps = [base,local,remote].map((state) => new Map(state.docs.map((doc) => [doc.id,doc])));
  const docs = new Map();
  const copies = [];
  let articleConflicts = 0, preferenceConflicts = 0;
  for (const id of new Set(maps.flatMap((m) => [...m.keys()]))) {
    const [b,l,r] = maps.map((m) => m.get(id));
    if (same(l,r) || same(r,b)) { if (l) docs.set(id,l); }
    else if (same(l,b)) { if (r) docs.set(id,r); }
    else {
      articleConflicts++;
      if (l && r) { docs.set(id,l); copies.push(r); }
      else if (l || r) docs.set(id,l || r); // Concurrent edit vs deletion: preserve the edit.
    }
  }
  for (const copy of copies) {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(copy))));
    const id = `sync-conflict-${Array.from(bytes, (n) => n.toString(16).padStart(2,'0')).join('')}`;
    const title = (copy.title || copy.content.split('\n')[0] || '文章').slice(0,150);
    if (!docs.has(id)) docs.set(id,{ ...copy, id, title:`${title}（同期競合のコピー）` });
  }
  const settings = {};
  for (const key of preferenceKeys) {
    const [b,l,r] = [base,local,remote].map((state) => state.settings[key]);
    if (l !== r && l !== b && r !== b) preferenceConflicts++;
    const value = l === b ? r : l;
    if (value !== undefined) settings[key] = value;
  }
  return { state:cleanState({ docs:[...docs.values()].sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0), settings }), articleConflicts, preferenceConflicts };
}

export function normalizeSyncRepo(repository) {
  const repo = typeof repository === 'string' ? repository.trim().toLowerCase() : '';
  return /^[a-z\d][a-z\d-]*\/(?!\.{1,2}$)[\w.-]+$/i.test(repo) ? repo : '';
}

export async function connectSync(repository, token, fetcher = fetch) {
  const repo = normalizeSyncRepo(repository);
  if (!repo || !token) throw new Error('リポジトリ名と GitHub のトークンを入力してください。');
  const path = `${github}/repos/${repo}`;
  async function request(url, method = 'GET', body, missing = false) {
    const response = await fetcher(url, { method, redirect:'error', credentials:'omit', cache:'no-store', signal:AbortSignal.timeout(20000),
      headers:{ Accept:'application/vnd.github+json', Authorization:`Bearer ${token}`, 'X-GitHub-Api-Version':'2022-11-28', ...(body && { 'Content-Type':'application/json' }) }, body:body && JSON.stringify(body) });
    if (missing && response.status === 404) return null;
    if ([409,422].includes(response.status)) throw new Error('リポジトリの内容が変更されたか、書き込めません。ブランチの権限を確認してもう一度同期してください。');
    if (!response.ok) throw new Error(`GitHub がエラーを返しました（${response.status}）。リポジトリ、トークン、Contents の権限を確認してください。`);
    return response.json();
  }
  const { id, default_branch:branch } = await request(path);
  if (!id || !branch) throw new Error('リポジトリに利用できる既定のブランチがありません。');
  const endpoint = `${path}/contents/${syncFile}`;
  return { identity:`${id}:${branch}`,
    async read() {
      const file = await request(`${endpoint}?ref=${encodeURIComponent(branch)}`, 'GET', undefined, true);
      if (!file) return null;
      if (file.type !== 'file' || file.encoding !== 'base64' || file.size > limit || typeof file.content !== 'string' || !/^[\da-f]{40}$/i.test(file.sha)) throw new Error('リポジトリの同期ファイルを読み込めません。');
      return { text:decodeText(file.content), sha:file.sha };
    },
    async write(encrypted,sha) {
      await request(endpoint,'PUT',{ branch, message:'Update encrypted Fudoki sync', content:encodeText(encrypted), ...(sha && {sha}) });
    }
  };
}
