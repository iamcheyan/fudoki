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
  $('auto-status').textContent = enabled ? (status?.message || '已开启，等候上传。') : '自动上传未开启。';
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
  $('status').textContent = '正在比较本地和远端…';
  try {
    if (!await api.permissions.request({ origins:[`${github}/*`] })) throw new Error('没有授予 GitHub API 访问权限。');
    const client = await connectSync(repo,token);
    if (event.submitter?.id === 'auto') {
      if (repo.toLowerCase() !== defaultRepo) throw new Error(`手机阅读页使用 ${defaultRepo}，请填写该仓库。`);
      const file = await client.read();
      if (file) await unseal(file.text,password);
      else if (Array.from(password).length < 16) throw new Error('同步口令至少需要 16 个字符。');
      await api.storage.local.remove(autoStatus);
      await api.storage.session.set({ [autoKey]:{ token,password } });
      await api.alarms.create('fudoki-auto-sync',{delayInMinutes:.5});
      $('status').textContent = '已开启自动上传，约 30 秒后开始同步。';
      return;
    }
    const baseKey = `fudoki:sync-base:${client.identity}`;
    const [file, stored] = await Promise.all([client.read(),api.storage.local.get([texts,baseKey])]);
    const local = snapshot(stored[texts] ?? []);
    if (!file && stored[baseKey]) throw new Error('远端同步文件已删除或不可访问。请先恢复原文件，避免把本地旧版本重新上传。');
    const empty = { docs:[], settings:{} };
    const remote = file ? await unseal(file.text,password) : empty;
    const result = await mergeStates(stored[baseKey] ?? empty,local,remote);
    const { state, articleConflicts, preferenceConflicts } = result;
    const excluded = (stored[texts] ?? []).filter((doc) => !eligible(doc));
    const usedIds = new Set(state.docs.map((doc) => doc.id));
    if (excluded.some((doc) => usedIds.has(doc?.id))) throw new Error('本地锁定文章与远端文章 ID 重复。请先解除锁定后再试。');
    const encrypted = !file || !same(remote,state) ? await seal(state,password) : null;
    $('details').textContent = `${repo} / ${syncFile}\n本地 ${local.docs.length} 篇，远端 ${remote.docs.length} 篇，合并后 ${state.docs.length} 篇。\n${articleConflicts} 处文章冲突（保留双方编辑，编辑与删除冲突时保留编辑）；${preferenceConflicts} 项偏好冲突（保留当前设备值）。\n${encrypted ? '确认后将写入加密文件。' : '远端内容不需要更新。'}`;
    pending = () => navigator.locks.request('fudoki:articles', async () => {
      const latest = await api.storage.local.get([texts,baseKey]);
      const docs = latest[texts] ?? [];
      if (!same(snapshot(docs),local) || !same(latest[baseKey],stored[baseKey])) throw new Error('本地内容在预览后有改动，请重新预览。');
      const skipped = docs.filter((doc) => !eligible(doc));
      if (skipped.some((doc) => usedIds.has(doc?.id))) throw new Error('本地锁定文章已变化，请重新预览。');
      if (encrypted) await client.write(encrypted,file?.sha);
      else if ((await client.read())?.sha !== file?.sha) throw new Error('远端已变化，请重新预览。');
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
  } catch (error) { $('status').textContent = error.message || '无法预览同步。'; }
  finally { busy(false); }
});
$('confirm').addEventListener('click', async () => {
  const action = pending;
  clear();
  if (!action) return;
  busy(true); $('status').textContent = '正在同步…';
  try { await action(); $('status').textContent = '同步完成。已打开的文章库请重新加载以应用阅读偏好。'; }
  catch (error) { $('status').textContent = error.message || '同步失败，请重试。'; }
  finally { busy(false); }
});
