(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const { connectSync, defaultRepo, cleanState, seal, unseal, mergeStates } = globalThis.FudokiSync;
  const alarm = 'fudoki-auto-sync';
  const configKey = 'fudoki:auto-session';
  const statusKey = 'fudoki:auto-status';
  const texts = 'fudoki:texts';
  const queue = () => api.alarms.create(alarm, { delayInMinutes:.5 });
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  async function run() {
    try {
      await navigator.locks.request('fudoki:articles', async () => {
        const config = (await api.storage.session.get(configKey))[configKey];
        if (!config) return;
        if (!await api.permissions.contains({ origins:['https://api.github.com/*'] })) throw new Error('GitHub API へのアクセス許可が取り消されました。');
        const client = await connectSync(defaultRepo,config.token);
        const baseKey = `fudoki:sync-base:${client.identity}`;
        const stored = await api.storage.local.get([texts,baseKey]);
        const all = stored[texts] ?? [];
        const skipped = all.filter(doc => doc.locked || doc.folder === 'samples');
        const base = stored[baseKey];
        const blank = { docs:[], settings:{} };
        const file = await client.read();
        if (!file && base) throw new Error('同期ファイルが見つかりません。リポジトリを確認してください。');
        const remote = file ? await unseal(file.text,config.password) : blank;
        const local = cleanState({ docs:all.filter(doc => !skipped.includes(doc)), settings:(base ?? remote).settings });
        const { state } = await mergeStates(base ?? blank,local,remote);
        if (skipped.some(doc => state.docs.some(item => item.id === doc.id))) throw new Error('ロック中の記事とリポジトリの記事の ID が重複しています。');
        if (!file || !same(state,remote)) {
          const encrypted = await seal(state,config.password);
          if (!(await api.storage.session.get(configKey))[configKey]) return;
          await client.write(encrypted,file?.sha);
        }
        // Auto-upload leaves device preferences untouched; manual sync owns their baseline.
        const nextBase = { docs:state.docs, settings:(base ?? blank).settings };
        await api.storage.local.set({ [texts]:[...skipped,...state.docs], [baseKey]:nextBase,
          [statusKey]:{ message:'スマートフォン向けリーダーに記事を同期しました。', error:false, time:Date.now() } });
      });
    } catch (error) {
      await api.storage.local.set({ [statusKey]:{ message:/[ぁ-んァ-ン]/u.test(error?.message ?? '') ? error.message : '自動同期できませんでした。', error:true } });
      if (error instanceof TypeError || error.name === 'TimeoutError' || /リポジトリの内容が変更された/.test(error.message)) {
        await api.alarms.create(alarm,{ delayInMinutes:2 });
      }
    }
  }
  api.alarms.onAlarm.addListener(event => { if (event.name === alarm) return run(); });
  api.storage.onChanged.addListener((changes,area) => {
    if (area === 'session' && changes[configKey]?.newValue) return queue();
    if (area !== 'local' || !changes[texts] || changes[statusKey]) return;
    return api.storage.session.get(configKey).then(data => { if (data[configKey]) return queue(); });
  });
})();
