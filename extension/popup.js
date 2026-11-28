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
      link.textContent = (doc.title?.trim() || doc.content?.trim().split('\n')[0] || '未命名文章').slice(0, 80);
      const item = document.createElement('li');
      item.append(link);
      list.append(item);
    }
  }
  api.storage.local.get(textKey).then((stored) => renderRecent(stored[textKey]));
  api.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[textKey]) renderRecent(changes[textKey].newValue);
  });

  async function setupSite() {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    const url = tab?.url ? new URL(tab.url) : null;
    if (!url || !/^https?:$/.test(url.protocol)) {
      button.textContent = '当前页面不支持划词';
      return;
    }
    const pattern = `${url.protocol}//${url.hostname}/*`;
    const request = { origins: [pattern] };
    let enabled = ((await api.storage.local.get(siteKey))[siteKey] ?? []).includes(pattern) && await api.permissions.contains(request);
    const update = () => {
      button.textContent = enabled ? '关闭当前网站的自动弹卡' : '在当前网站开启自动弹卡';
      button.setAttribute('aria-pressed', String(enabled));
      button.disabled = false;
    };
    update();
    button.addEventListener('click', async () => {
      button.disabled = true;
      status.textContent = '';
      try {
        if (!enabled && !await api.permissions.request(request)) {
          status.textContent = '未授予网站权限。仍可使用右键菜单。';
          return;
        }
        const result = await api.runtime.sendMessage({ type: 'fudoki:set-site', tabId: tab.id, pattern, enabled: !enabled });
        if (!result?.ok) throw new Error(result?.error || '无法更新网站设置。');
        enabled = !enabled;
        status.textContent = result.reload ? '已开启。请刷新网页后再试。' : enabled ? `已在 ${url.hostname} 开启。` : '已关闭。仍可使用右键菜单。';
      } catch (error) { status.textContent = error.message || '无法更新网站设置。'; }
      finally { update(); }
    });
  }
  setupSite().catch(() => { button.textContent = '无法读取当前网站'; });
})();
