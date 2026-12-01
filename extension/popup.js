(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const button = document.querySelector('#site');
  const status = document.querySelector('#status');
  const allModeSelect = document.querySelector('#all-sites-mode');
  const allStatus = document.querySelector('#all-status');
  const siteKey = 'fudoki:sites';
  const blockedSiteKey = 'fudoki:blockedSites';
  const displayKey = 'fudoki:cardDisplay';
  const allSite = '*://*/*';
  const allSiteOrigins = ['http://*/*', 'https://*/*'];
  let activeTab, activePattern, globalEnabled = false, siteEnabled = false, currentMode = 'direct';
  let saving = false;
  function setSaving(value) {
    saving = value;
    for (const control of [button, allModeSelect]) {
      if (value) control.setAttribute('aria-disabled', 'true');
      else control.removeAttribute('aria-disabled');
    }
  }
  const textKey = 'fudoki:texts';

  function renderRecent(docs) {
    const list = document.querySelector('#recent');
    list.replaceChildren();
    const recent = (Array.isArray(docs) ? docs : []).filter((doc) => doc && typeof doc.id === 'string')
      .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)).slice(0, 5);
    document.querySelector('#empty').hidden = recent.length > 0;
    for (const doc of recent) {
      const url = new URL(api.runtime.getURL('index.html'));
      url.searchParams.set('doc', doc.id);
      const link = document.createElement('a');
      link.href = url.href;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = (doc.title?.trim() || doc.content?.trim().split('\n')[0] || '無題の記事').slice(0, 80);
      const item = document.createElement('li');
      item.append(link);
      list.append(item);
    }
  }
  api.storage.local.get(textKey).then((stored) => renderRecent(stored[textKey])).catch(() => {
    document.querySelector('#empty').textContent = '記事を読み込めませんでした。';
    document.querySelector('#empty').hidden = false;
  });
  api.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[textKey]) renderRecent(changes[textKey].newValue);
  });

  async function readDisplay() {
    const stored = (await api.storage.local.get(displayKey))[displayKey] ?? {};
    return { ...stored, selectionMode:['icon','direct','off'].includes(stored.selectionMode) ? stored.selectionMode : 'direct' };
  }
  async function writeDisplayMode(mode) {
    const display = await readDisplay();
    await api.storage.local.set({ [displayKey]: { ...display, selectionMode:mode } });
  }
  async function refreshSiteState() {
    if (!activePattern) return;
    const [stored, globalPermission, sitePermission] = await Promise.all([
      api.storage.local.get([siteKey, blockedSiteKey]),
      api.permissions.contains({ origins:allSiteOrigins }),
      api.permissions.contains({ origins:[activePattern] })
    ]);
    const sites = Array.isArray(stored[siteKey]) ? stored[siteKey] : [];
    const blocked = Array.isArray(stored[blockedSiteKey]) ? stored[blockedSiteKey] : [];
    globalEnabled = sites.includes(allSite) && globalPermission;
    siteEnabled = globalEnabled ? !blocked.includes(activePattern) : sites.includes(activePattern) && sitePermission;
    const display = await readDisplay(); currentMode = display.selectionMode;
    button.setAttribute('aria-checked', String(siteEnabled));
    button.disabled = currentMode === 'off';
    button.title = currentMode === 'off' ? '表示設定で自動表示が無効です' : '';
  }
  async function setupAllSites() {
    const stored = await api.storage.local.get(siteKey);
    const sites = Array.isArray(stored[siteKey]) ? stored[siteKey] : [];
    globalEnabled = sites.includes(allSite) && await api.permissions.contains({ origins:allSiteOrigins });
    const display = await readDisplay(); currentMode = display.selectionMode;
    allModeSelect.value = globalEnabled && currentMode !== 'off' ? currentMode : 'off';
    allModeSelect.disabled = false;
  }
  // Keep focus during async writes; native disabled would remove it from the
  // active control. Tab and Escape must still work while saving.
  allModeSelect.addEventListener('keydown', event => {
    if (saving && !['Tab', 'Escape'].includes(event.key)) event.preventDefault();
  });
  allModeSelect.addEventListener('change', async () => {
    if (saving) return;
    const requestedMode = allModeSelect.value;
    const permissionRequest = requestedMode === 'off' ? Promise.resolve(true) : api.permissions.request({ origins:allSiteOrigins });
    setSaving(true); allStatus.textContent = '';
    try {
      if (requestedMode === 'off') {
        if (globalEnabled) {
          const result = await api.runtime.sendMessage({ type:'fudoki:set-all-sites', tabId:activeTab?.id, enabled:false });
          if (!result?.ok) throw new Error(result?.error || '全サイトの自動表示を停止できませんでした。');
        }
        globalEnabled = false;
        allStatus.textContent = '全サイトでの自動表示をオフにしました。';
      } else {
        if (!await permissionRequest) throw new Error('サイトへのアクセスが許可されていません。');
        await writeDisplayMode(requestedMode);
        const result = await api.runtime.sendMessage({ type:'fudoki:set-all-sites', tabId:activeTab?.id, enabled:true });
        if (!result?.ok) throw new Error(result?.error || '全サイトの自動表示を変更できませんでした。');
        globalEnabled = true; currentMode = requestedMode;
        allStatus.textContent = requestedMode === 'direct' ? '全サイトで選択後にカードを表示します。' : '全サイトで選択後にアイコンを表示します。アイコンを押すとカードが開きます。';
      }
      await refreshSiteState();
    } catch (error) {
      allStatus.textContent = error.message || '自動表示を変更できませんでした。';
      await setupAllSites();
    } finally { setSaving(false); }
  });
  async function setupSite() {
    [activeTab] = await api.tabs.query({ active:true, currentWindow:true });
    const url = activeTab?.url ? new URL(activeTab.url) : null;
    if (!url || !/^https?:$/.test(url.protocol)) {
      button.setAttribute('aria-checked','false'); button.disabled = true;
      status.textContent = 'このページでは選択テキストを解析できません。';
      await setupAllSites(); return;
    }
    activePattern = `${url.protocol}//${url.hostname}/*`;
    await Promise.all([setupAllSites(), refreshSiteState()]);
    button.addEventListener('click', async () => {
      if (saving) return;
      const next = !siteEnabled;
      const permissionRequest = !globalEnabled && next ? api.permissions.request({ origins:[activePattern] }) : Promise.resolve(true);
      setSaving(true); status.textContent = '';
      try {
        if (!await permissionRequest) throw new Error('サイトへのアクセスが許可されていません。右クリックメニューからは引き続き利用できます。');
        await refreshSiteState();
        const result = await api.runtime.sendMessage({ type:'fudoki:set-site', tabId:activeTab.id, pattern:activePattern, enabled:next });
        if (!result?.ok) throw new Error(result?.error || 'このサイトの設定を更新できませんでした。');
        await refreshSiteState();
        status.textContent = siteEnabled ? `${url.hostname} で自動表示をオンにしました。` : 'このサイトの自動表示をオフにしました。右クリックメニューからは引き続き利用できます。';
      } catch (error) { status.textContent = error.message || 'このサイトの設定を更新できませんでした。'; }
      finally { setSaving(false); }
    });
  }
  setupSite().catch(() => { button.disabled = true; status.textContent = '現在のサイトを確認できませんでした。'; });
})();
