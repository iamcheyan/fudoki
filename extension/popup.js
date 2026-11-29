(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const button = document.querySelector('#site');
  const status = document.querySelector('#status');
  const siteKey = 'fudoki:sites';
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

  async function setupSite() {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    const url = tab?.url ? new URL(tab.url) : null;
    if (!url || !/^https?:$/.test(url.protocol)) {
      button.textContent = 'このページでは選択テキストを解析できません';
      return;
    }
    const pattern = `${url.protocol}//${url.hostname}/*`;
    const request = { origins: [pattern] };
    let enabled = ((await api.storage.local.get(siteKey))[siteKey] ?? []).includes(pattern) && await api.permissions.contains(request);
    const update = () => {
      button.textContent = enabled ? 'このサイトの自動表示をオフにする' : 'このサイトの自動表示をオンにする';
      button.setAttribute('aria-pressed', String(enabled));
      button.disabled = false;
    };
    update();
    button.addEventListener('click', async () => {
      button.disabled = true;
      status.textContent = '';
      try {
        if (!enabled && !await api.permissions.request(request)) {
          status.textContent = 'サイトへのアクセスが許可されていません。右クリックメニューからは引き続き利用できます。';
          return;
        }
        const result = await api.runtime.sendMessage({ type: 'fudoki:set-site', tabId: tab.id, pattern, enabled: !enabled });
        if (!result?.ok) { status.textContent = result?.error || 'サイトの設定を更新できませんでした。'; return; }
        enabled = !enabled;
        status.textContent = result.reload ? '自動表示をオンにしました。ページを再読み込みしてください。' : enabled ? `${url.hostname} で自動表示をオンにしました。` : '自動表示をオフにしました。右クリックメニューからは引き続き利用できます。';
      } catch { status.textContent = 'サイトの設定を更新できませんでした。'; }
      finally { update(); }
    });
  }
  setupSite().catch(() => { button.textContent = '現在のサイトを確認できませんでした'; });
})();
