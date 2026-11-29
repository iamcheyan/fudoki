import { defaultRepo, github, syncFile, preferenceKeys, cleanState, mergeStates, seal, unseal, connectSync } from './sync-core.mjs';

const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);
const texts = 'fudoki:texts';
const repoKey = 'fudoki:sync-repository';
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const prefs = () => Object.fromEntries(preferenceKeys.map((key) => [key,localStorage.getItem(key)]));
const eligible = (doc) => doc && !doc.locked && doc.folder !== 'samples';
const snapshot = (docs) => cleanState({ docs:docs.filter(eligible).sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0), settings:prefs() });
let pending;
const autoKey = 'fudoki:auto-session';
const autoStatus = 'fudoki:auto-status';
async function renderAuto() {
  const enabled = Boolean((await api.storage.session.get(autoKey))[autoKey]);
  const status = (await api.storage.local.get(autoStatus))[autoStatus];
  $('auto-status').textContent = enabled ? (status?.message || '自動アップロードを待機中です。') : '自動アップロードはオフです。';
  $('stop-auto').disabled = !enabled;
}
api.storage.onChanged.addListener((changes) => { if (changes[autoKey] || changes[autoStatus]) renderAuto().catch(console.error); });
$('stop-auto').addEventListener('click', async () => { await api.storage.session.remove(autoKey); await api.alarms.clear('fudoki-auto-sync'); await renderAuto(); });
renderAuto().catch(console.error);
$('repo').value = localStorage.getItem(repoKey) || defaultRepo;
function clear() { pending = undefined; $('preview').hidden = true; }
function busy(value) {
  for (const id of ['repo','token','password','prepare','auto','confirm','cancel']) $(id).disabled = value;
}
$('form').addEventListener('input', clear);
$('cancel').addEventListener('click', clear);
$('form').addEventListener('submit', async (event) => {
  event.preventDefault(); clear(); busy(true);
  const repo = $('repo').value.trim();
  const token = $('token').value.trim();
  const password = $('password').value;
  $('token').value = $('password').value = '';
  $('status').textContent = 'この端末とリポジトリの内容を比較中…';
  try {
    if (!await api.permissions.request({ origins:[`${github}/*`] })) throw new Error('GitHub API へのアクセスが許可されていません。');
    const client = await connectSync(repo,token);
    if (event.submitter?.id === 'auto') {
      if (repo.toLowerCase() !== defaultRepo) throw new Error(`スマートフォン向けリーダーでは ${defaultRepo} を使用してください。`);
      const file = await client.read();
      if (file) await unseal(file.text,password);
      else if (Array.from(password).length < 16) throw new Error('同期用パスフレーズは16文字以上にしてください。');
      await api.storage.local.remove(autoStatus);
      await api.storage.session.set({ [autoKey]:{ token,password } });
      await api.alarms.create('fudoki-auto-sync',{delayInMinutes:.5});
      $('status').textContent = '自動アップロードをオンにしました。約30秒後に同期します。';
      return;
    }
    const baseKey = `fudoki:sync-base:${client.identity}`;
    const [file, stored] = await Promise.all([client.read(),api.storage.local.get([texts,baseKey])]);
    const local = snapshot(stored[texts] ?? []);
    if (!file && stored[baseKey]) throw new Error('同期ファイルが削除されたか、アクセスできません。古い記事を再アップロードしないよう、先に元のファイルを復元してください。');
    const empty = { docs:[], settings:{} };
    const remote = file ? await unseal(file.text,password) : empty;
    const result = await mergeStates(stored[baseKey] ?? empty,local,remote);
    const { state, articleConflicts, preferenceConflicts } = result;
    const excluded = (stored[texts] ?? []).filter((doc) => !eligible(doc));
    const usedIds = new Set(state.docs.map((doc) => doc.id));
    if (excluded.some((doc) => usedIds.has(doc?.id))) throw new Error('ロック中の記事とリポジトリの記事の ID が重複しています。ロックを解除してからお試しください。');
    const encrypted = !file || !same(remote,state) ? await seal(state,password) : null;
    $('details').textContent = `${repo} / ${syncFile}\nこの端末：${local.docs.length}件、リポジトリ：${remote.docs.length}件、統合後：${state.docs.length}件。\n記事の競合：${articleConflicts}件（両方の編集を保持。編集と削除の競合時は編集を保持）。設定の競合：${preferenceConflicts}件（この端末の設定を保持）。\n${encrypted ? '同期すると暗号化したファイルを書き込みます。' : 'リポジトリの更新は不要です。'}`;
    pending = () => navigator.locks.request('fudoki:articles', async () => {
      const latest = await api.storage.local.get([texts,baseKey]);
      const docs = latest[texts] ?? [];
      if (!same(snapshot(docs),local) || !same(latest[baseKey],stored[baseKey])) throw new Error('確認後にこの端末の内容が変更されました。同期内容をもう一度確認してください。');
      const skipped = docs.filter((doc) => !eligible(doc));
      if (skipped.some((doc) => usedIds.has(doc?.id))) throw new Error('ロック中の記事が変更されました。同期内容をもう一度確認してください。');
      if (encrypted) await client.write(encrypted,file?.sha);
      else if ((await client.read())?.sha !== file?.sha) throw new Error('リポジトリの内容が変更されました。同期内容をもう一度確認してください。');
      const currentPrefs = prefs();
      // Local preference changes during the network write are left for the next sync.
      for (const key of preferenceKeys) {
        if ((currentPrefs[key] ?? undefined) !== local.settings[key]) continue;
        if (state.settings[key] === undefined) localStorage.removeItem(key);
        else localStorage.setItem(key,state.settings[key]);
      }
      await api.storage.local.set({ [texts]:[...skipped,...state.docs], [baseKey]:state });
      localStorage.setItem(repoKey,repo);
    });
    $('preview').hidden = false; $('status').textContent = '';
  } catch (error) { $('status').textContent = /[ぁ-んァ-ン]/u.test(error?.message ?? '') ? error.message : '同期内容を確認できませんでした。'; }
  finally { busy(false); }
});
$('confirm').addEventListener('click', async () => {
  const action = pending;
  clear();
  if (!action) return;
  busy(true); $('status').textContent = '同期中…';
  try { await action(); $('status').textContent = '同期が完了しました。閲覧設定を反映するには、記事一覧を再読み込みしてください。'; }
  catch (error) { $('status').textContent = /[ぁ-んァ-ン]/u.test(error?.message ?? '') ? error.message : '同期できませんでした。もう一度お試しください。'; }
  finally { busy(false); }
});
