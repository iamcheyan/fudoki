/* global kuromoji */
(() => {
  'use strict';
  const api = globalThis.browser ?? globalThis.chrome;
  const MENU = 'fudoki-reading';
  const TEXTS = 'fudoki:texts';
  const SITES = 'fudoki:sites';
  const MAX_LENGTH = 12000;
  const allowedText = (text) => typeof text === 'string' && text.length <= MAX_LENGTH && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);
  const httpUrl = (value) => {
    try {
      const url = new URL(value);
      return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url : null;
    } catch { return null; }
  };
  const hiragana = (text) => text.replace(/[ァ-ヶヽヾ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
  let tokenizer;
  function getTokenizer() {
    tokenizer ??= new Promise((resolve, reject) => {
      // Kuromoji's path.join collapses `//`, so pass an absolute extension path, not a URL.
      kuromoji.builder({ dicPath: '/static/libs/dict/' }).build((error, instance) => error ? reject(error) : resolve(instance));
    }).catch((error) => { tokenizer = null; throw error; });
    return tokenizer;
  }

  function openLibrary(id) {
    const url = new URL(api.runtime.getURL('index.html'));
    if (typeof id === 'string') url.searchParams.set('doc', id);
    return api.tabs.create({ url: url.href });
  }

  async function save(text, sender) {
    const url = httpUrl(sender.url);
    // Context-menu data in embedded pages is intentionally not captured in v0.1.
    if (!url || sender.frameId !== 0 || !sender.tab) throw new Error('只能保存普通网页主页面中的选中文字。');
    url.hash = ''; // Avoid retaining text fragments and other in-page state.
    const now = Date.now();
    const id = crypto.randomUUID();
    await navigator.locks.request('fudoki:articles', async () => {
      const stored = (await api.storage.local.get(TEXTS))[TEXTS];
      const docs = Array.isArray(stored) ? stored : [];
      await api.storage.local.set({ [TEXTS]: [...docs, {
        id, content: text.trim(), title: (sender.tab.title || url.hostname).trim().slice(0, 180) || url.hostname,
        sourceUrl: url.href, createdAt: now, updatedAt: now, locked: false, favorite: false
      }] });
    });
    return { ok: true, id };
  }

  // Browser match patterns cannot scope to a port. Store and register by scheme and host.
  const patternFor = (url) => url ? `${url.protocol}//${url.hostname}/*` : null;
  const validPattern = (pattern) => typeof pattern === 'string' && /^https?:\/\/(?:[\w.-]+|\[[\da-f:]+\])\/\*$/i.test(pattern);
  async function syncSites() {
    const sites = (await api.storage.local.get(SITES))[SITES] ?? [];
    const matches = [];
    for (const pattern of sites) {
      if (validPattern(pattern) && await api.permissions.contains({ origins: [pattern] })) matches.push(pattern);
    }
    const [existing] = await api.scripting.getRegisteredContentScripts({ ids: ['fudoki-auto'] });
    if (!matches.length) {
      if (existing) await api.scripting.unregisterContentScripts({ ids: ['fudoki-auto'] });
    } else if (existing) {
      await api.scripting.updateContentScripts([{ id: 'fudoki-auto', matches }]);
    } else {
      await api.scripting.registerContentScripts([{ id: 'fudoki-auto', matches, js: ['extension/selection-card.js'] }]);
    }
  }
  let siteQueue = Promise.resolve();
  function queueSites(fn = syncSites) {
    const work = siteQueue.then(fn);
    siteQueue = work.catch(() => {});
    return work;
  }
  function installMenu() {
    api.contextMenus.removeAll().then(() => api.contextMenus.create({
      id: MENU, title: 'Fudoki：显示日语假名', contexts: ['selection'],
      documentUrlPatterns: ['http://*/*', 'https://*/*']
    })).catch(console.warn);
  }
  api.runtime.onInstalled.addListener(() => { installMenu(); queueSites().catch(console.warn); });
  api.runtime.onStartup.addListener(() => queueSites().catch(console.warn));
  api.permissions.onRemoved.addListener(() => queueSites().catch(console.warn));
  api.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId !== MENU || info.frameId || !tab?.id) return;
    try {
      await api.scripting.executeScript({ target: { tabId: tab.id }, files: ['extension/selection-card.js'] });
      await api.tabs.sendMessage(tab.id, { type: 'fudoki:show-selection' }, { frameId: 0 });
    } catch (error) { console.warn('Could not open selection card', error); }
  });

  const fromPopup = (sender) => sender.url === api.runtime.getURL('extension/popup.html');
  async function dispatch(message, sender) {
    switch (message.type) {
      case 'fudoki:open-library':
        if (!fromPopup(sender) && (!httpUrl(sender.url) || sender.frameId !== 0)) break;
        await openLibrary(message.id);
        return { ok: true };
      case 'fudoki:reading': {
        if (!httpUrl(sender.url) || sender.frameId !== 0) break;
        if (!allowedText(message.text)) return { ok: false, error: '请选择不超过 12,000 字的日文。' };
        const instance = await getTokenizer();
        const segmenter = new globalThis.JapaneseSegmenter(instance);
        // Analyze each line separately, preserving the selected text's line boundaries.
        const tokens = [];
        let lineOffset = 0;
        for (const sourceLine of message.text.split('\n')) {
          const { lines } = await segmenter.segment(sourceLine, 'B', { keepParentheses: true });
          let cursor = 0;
          for (const token of globalThis.FudokiReadingTokens(lines[0] ?? [])) {
            const { surface } = token;
            if (!surface) continue;
            const start = sourceLine.indexOf(surface, cursor);
            if (start < 0) continue;
            tokens.push({ surface, start: lineOffset + start, reading: hiragana(token.reading || ''), pos: token.pos[0] });
            cursor = start + surface.length;
          }
          lineOffset += sourceLine.length + 1;
        }
        return { ok: true, tokens };
      }
      case 'fudoki:save':
        if (!allowedText(message.text)) return { ok: false, error: '请选择不超过 12,000 字的日文。' };
        return await save(message.text, sender);
      case 'fudoki:set-site':
        if (!fromPopup(sender)) break;
        return await queueSites(async () => {
          const tab = await api.tabs.get(message.tabId);
          const pattern = patternFor(httpUrl(tab.url));
          if (!validPattern(pattern) || pattern !== message.pattern) throw new Error('页面已切换，请重新打开 Fudoki。');
          const sites = (await api.storage.local.get(SITES))[SITES] ?? [];
          if (message.enabled && !await api.permissions.contains({ origins: [pattern] })) throw new Error('没有获得网站权限。');
          await api.storage.local.set({ [SITES]: message.enabled ? [...new Set([...sites, pattern])] : sites.filter((site) => site !== pattern) });
          await syncSites();
          if (message.enabled) {
            try { await api.scripting.executeScript({ target: { tabId: tab.id }, files: ['extension/selection-card.js'] }); }
            catch { return { ok: true, reload: true }; }
          } else {
            // Keep the API grant separate if it also serves the optional GitHub backup.
            if (pattern !== 'https://api.github.com/*') await api.permissions.remove({ origins: [pattern] });
          }
          return { ok: true };
        });
    }
    return { ok: false, error: '请求不可用。' };
  }
  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (typeof message?.type !== 'string' || !message.type.startsWith('fudoki:')) return false;
    dispatch(message, sender).then(respond, (error) => {
      console.warn('Fudoki extension action failed:', error);
      respond({ ok: false, error: message.type === 'fudoki:reading' ? '无法加载本地假名字典，请重试。' : error?.message || '操作失败，请重试。' });
    });
    return true;
  });
})();
