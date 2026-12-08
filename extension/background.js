/* global kuromoji */
(() => {
  'use strict';
  const api = globalThis.browser ?? globalThis.chrome;
  const MENU = 'fudoki-reading';
  const TEXTS = 'fudoki:texts';
  const SITES = 'fudoki:sites';
  const BLOCKED_SITES = 'fudoki:blockedSites';
  const ALL_SITES = '*://*/*';
  const ALL_SITE_ORIGINS = ['http://*/*', 'https://*/*'];
  const MAX_LENGTH = 12000;
  const LENGTH_ERROR = '選択テキストは12,000文字以内にしてください。';
  const CARD_SCRIPTS = ['extension/card-preferences.js', 'static/js/offline-translation.js', 'extension/selection-card.js'];
  const allowedText = (text) => typeof text === 'string' && text.length > 0 && text.length <= MAX_LENGTH && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Latin}]/u.test(text);
  const httpUrl = (value) => {
    try {
      const url = new URL(value);
      return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url : null;
    } catch { return null; }
  };
  const hiragana = (text) => text.replace(/[ァ-ヶヽヾ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
  let tokenizer, dictionary;
  const allowedWord = value => typeof value === 'string' && value.length <= 80;
  function getTokenizer() {
    tokenizer ??= new Promise((resolve, reject) => {
      // Kuromoji's path.join collapses `//`, so pass an absolute extension path, not a URL.
      kuromoji.builder({ dicPath: '/static/libs/dict/' }).build((error, instance) => error ? reject(error) : resolve(instance));
    }).catch((error) => { tokenizer = null; throw error; });
    return tokenizer;
  }

  function openLibrary(id) {
    const url = new URL(api.runtime.getURL('index.html'));
    if (typeof id === 'string' && id) url.searchParams.set('doc', id);
    else url.searchParams.set('view', 'list');
    return api.tabs.create({ url: url.href });
  }

  function openWordbook() {
    return api.tabs.create({ url: api.runtime.getURL('extension/dictionary.html') + '#wordbook' });
  }

  async function save(text, sender, favorite, toggleFavorite = false) {
    const url = httpUrl(sender.url);
    // Context-menu data in embedded pages is intentionally not captured in v0.1.
    if (!url || sender.frameId !== 0 || !sender.tab) return { ok: false, error: '通常のウェブページで選択したテキストのみ保存できます。' };
    url.hash = ''; // Avoid retaining text fragments and other in-page state.
    const content = text.trim();
    return navigator.locks.request('fudoki:articles', async () => {
      const stored = (await api.storage.local.get(TEXTS))[TEXTS];
      const docs = Array.isArray(stored) ? stored : [];
      const matches = doc => !doc.locked && doc.sourceUrl === url.href && doc.content === content;
      const existing = favorite && (docs.find(doc => matches(doc) && doc.favorite === true) || docs.find(matches));
      if (existing) {
        const next = toggleFavorite ? existing.favorite !== true : true;
        if (existing.favorite !== next) {
          existing.favorite = next;
          existing.updatedAt = Date.now();
          await api.storage.local.set({ [TEXTS]: docs });
        }
        return { ok: true, id: existing.id, ...(toggleFavorite && { favorite:next }) };
      }
      const now = Date.now(), id = crypto.randomUUID();
      await api.storage.local.set({ [TEXTS]: [...docs, {
        id, content, title: (sender.tab.title || url.hostname).trim().slice(0, 180) || url.hostname,
        sourceUrl: url.href, createdAt: now, updatedAt: now, locked: false, favorite
      }] });
      return { ok: true, id, ...(toggleFavorite && { favorite:true }) };
    });
  }

  // Browser match patterns cannot scope to a port. Store and register by scheme and host.
  const patternFor = (url) => url ? `${url.protocol}//${url.hostname}/*` : null;
  const validPattern = (pattern) => typeof pattern === 'string' && /^https?:\/\/(?:[\w.-]+|\[[\da-f:]+\])\/\*$/i.test(pattern);
  async function syncSites() {
    const sites = (await api.storage.local.get(SITES))[SITES] ?? [];
    // Registration records the user's preference; the browser decides which
    // matching pages may receive the script, including per-site grants.
    const matches = sites.includes(ALL_SITES) ? ALL_SITE_ORIGINS : sites.filter(validPattern);
    const [existing] = await api.scripting.getRegisteredContentScripts({ ids: ['fudoki-auto'] });
    if (!matches.length) {
      if (existing) await api.scripting.unregisterContentScripts({ ids: ['fudoki-auto'] });
    } else if (existing) {
      await api.scripting.updateContentScripts([{ id: 'fudoki-auto', matches, js: CARD_SCRIPTS }]);
    } else {
      await api.scripting.registerContentScripts([{ id: 'fudoki-auto', matches, js: CARD_SCRIPTS }]);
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
      id: MENU, title: 'Fudoki：選択テキストを調べる', contexts: ['selection'],
      documentUrlPatterns: ['http://*/*', 'https://*/*']
    })).catch(console.warn);
  }
  api.runtime.onInstalled.addListener(({ reason }) => {
    installMenu();
    queueSites(async () => {
      if (reason === 'install' && (await api.storage.local.get(SITES))[SITES] === undefined) {
        await api.storage.local.set({ [SITES]: [ALL_SITES] });
      }
      await syncSites();
    }).catch(console.warn);
  });
  api.runtime.onStartup.addListener(() => queueSites().catch(console.warn));
  api.permissions.onRemoved.addListener(() => queueSites().catch(console.warn));
  api.commands?.onCommand.addListener((command) => {
    if (command !== 'open-wordbook') return;
    openWordbook().catch(error => console.warn('単語帳を開けませんでした。', error));
  });
  api.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId !== MENU || info.frameId || !tab?.id) return;
    try {
      await api.scripting.executeScript({ target: { tabId: tab.id }, files: CARD_SCRIPTS });
      await api.tabs.sendMessage(tab.id, { type: 'fudoki:show-selection' }, { frameId: 0 });
    } catch (error) { console.warn('解析カードを開けませんでした。', error); }
  });

  const fromPopup = (sender) => sender.url === api.runtime.getURL('extension/popup.html');
  async function dispatch(message, sender) {
    switch (message.type) {
      case 'fudoki:open-library':
        if (!fromPopup(sender) && (!httpUrl(sender.url) || sender.frameId !== 0)) break;
        await openLibrary(message.id);
        return { ok: true };
      case 'fudoki:open-wordbook':
      case 'fudoki:open-options':
        if (!httpUrl(sender.url) || sender.frameId !== 0) break;
        if (message.type === 'fudoki:open-wordbook') await openWordbook();
        else await api.runtime.openOptionsPage();
        return { ok: true };
      case 'fudoki:translate-selection': {
        const { source, target, text } = message;
        const languages = ['ja', 'en', 'zh'];
        if (!httpUrl(sender.url) || sender.frameId !== 0 || !sender.tab ||
            !languages.includes(source) || !languages.includes(target) || source === target ||
            !allowedText(text) || text.length > 4000) break;
        const { key, normalize } = globalThis.FudokiCardPreferences;
        const display = normalize((await api.storage.local.get(key))[key]);
        if (!display.translationDirections.includes(source + '-' + target) &&
            !(source === 'en' && display.automaticEnglishTargets.includes(target))) break;
        return globalThis.FudokiSelectionTranslate(source, target, text);
      }
      case 'fudoki:youdao': {
        const youdao = globalThis.FudokiYoudao;
        if (!httpUrl(sender.url) || sender.frameId !== 0 || !sender.tab || !youdao.eligible(message.text)) break;
        const { key, normalize } = globalThis.FudokiCardPreferences;
        if (!normalize((await api.storage.local.get(key))[key]).youdaoOnline) break;
        if (api.runtime.getBrowserInfo) {
          if (!await api.permissions.contains({ data_collection:['websiteContent'] })) {
            if (!await api.permissions.request({ data_collection:['websiteContent'] })) break;
          }
        } else if (!await api.permissions.contains({ origins:['https://dict.youdao.com/*', 'https://m.youdao.com/*'] })) {
          if (!await api.permissions.request({ origins:['https://dict.youdao.com/*', 'https://m.youdao.com/*'] })) break;
        }
        const text = message.text.normalize('NFKC').trim().replace(/\s+/gu, ' ');
        const words = text.match(/[\p{Script=Latin}]+(?:['’\-][\p{Script=Latin}]+)*/gu) || [];
        const lookup = words.length <= 3 && text.length <= 80 && !/[.!?].*\s/u.test(text);
        const translate = words.length >= 2;
        const [dictionary, translation] = await Promise.all([
          lookup ? youdao.dictionary(text.replace(/^[“"(]+|[”").!?]+$/gu, '')).catch(() => ({ ok:false })) : null,
          translate ? youdao.translate(text).catch(() => ({ ok:false })) : null
        ]);
        return { ok:true, dictionary, translation };
      }
      case 'fudoki:reading': {
        if (!httpUrl(sender.url) || sender.frameId !== 0) break;
        if (!allowedText(message.text) || !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(message.text)) return { ok: false, error: LENGTH_ERROR };
        const instance = await getTokenizer();
        const segmenter = new globalThis.JapaneseSegmenter(instance);
        // Analyze each line separately, preserving the selected text's line boundaries.
        const tokens = [];
        let lineOffset = 0;
        for (const sourceLine of message.text.split('\n')) {
          const { lines } = await segmenter.segment(sourceLine, 'B', { keepParentheses: true, includeGrammar: true });
          let cursor = 0;
          for (const token of globalThis.FudokiReadingTokens(lines[0] ?? [])) {
            const { surface } = token;
            if (!surface) continue;
            const start = sourceLine.indexOf(surface, cursor);
            if (start < 0) continue;
            const reading = hiragana(token.reading || '').trim();
            tokens.push({ surface, start: lineOffset + start, reading,
              lemma: token.lemma && token.lemma !== '*' ? token.lemma : surface,
              pos: token.pos[0] === '*' ? '' : token.pos[0],
              grammar: token.grammar || token.pos.slice(1).filter(part => part && part !== '*'),
              conjugation: token.conjugation || [],
              romaji: /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(reading) ? globalThis.FudokiRomaji(reading) : '' });
            cursor = start + surface.length;
          }
          lineOffset += sourceLine.length + 1;
        }
        return { ok: true, tokens };
      }
      case 'fudoki:dictionary-search': {
        if (!httpUrl(sender.url) || sender.frameId !== 0 || !allowedWord(message.query) || !message.query.trim()) break;
        dictionary ??= globalThis.FudokiPackagedDictionary(api.runtime.getURL('extension/dictionary-data/'));
        const query = message.query.trim();
        const candidates = [query];
        if (/\s/u.test(query)) {
          const stop = new Set(['a','an','the','and','or','but','to','of','in','on','at','for','from','is','are','was','were','be','been','being','with','as','by']);
          const first = query.split(/\s+/u).map(word => word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '')).find(word => word && !stop.has(word.toLowerCase()));
          if (first && first !== query) candidates.push(first);
        }
        let result = { query, entries:[], total:0 };
        for (const candidate of candidates) {
          result = await dictionary.search(candidate, 'en', 0);
          if (result.entries.length) { result.query = candidate; break; }
        }
        return { ok:true, query:result.query, total:result.total, entries:result.entries.slice(0,5).map(([id, spellings, readings, english, chinese, common]) => ({
          id, title:spellings[0] || readings[0], spellings:spellings.slice(0,3), readings:readings.slice(0,3), common,
          english:english.slice(0,2).map(([pos, glosses, extra]) => ({ pos:[...pos, ...extra], glosses:glosses.slice(0,4) })),
          chinese:chinese.slice(0,2).map(([pos, glosses]) => ({ pos, glosses:glosses.slice(0,4) }))
        })) };
      }
      case 'fudoki:match-english-words': {
        if (!httpUrl(sender.url) || sender.frameId !== 0 || !Array.isArray(message.words) ||
            message.words.length > 128 || !message.words.every(allowedWord) ||
            (message.includeAnnotations !== undefined && typeof message.includeAnnotations !== 'boolean')) break;
        dictionary ??= globalThis.FudokiPackagedDictionary(api.runtime.getURL('extension/dictionary-data/'));
        if (message.includeAnnotations) return { ok:true, ...await dictionary.matchEnglishWordAnnotations(message.words) };
        return { ok:true, words:await dictionary.matchEnglishWords(message.words) };
      }
      case 'fudoki:english-word-details': {
        if (!httpUrl(sender.url) || sender.frameId !== 0 || !allowedWord(message.query)) break;
        dictionary ??= globalThis.FudokiPackagedDictionary(api.runtime.getURL('extension/dictionary-data/'));
        const entries = await dictionary.lookupEnglishWord(message.query);
        return { ok:true, matches:entries.map(([, forms, readings, en, zh]) => ({
          title:forms[0] || readings[0], readings:readings.slice(0, 3),
          en:en.slice(0, 3).map(([, glosses]) => glosses.join('; ')),
          zh:zh.slice(0, 3).map(([, glosses]) => glosses.join('；'))
        })) };
      }
      case 'fudoki:word-details': {
        if (!httpUrl(sender.url) || sender.frameId !== 0 || !allowedText(message.surface) ||
            ![message.surface, message.lemma, message.reading].every(allowedWord)) break;
        dictionary ??= globalThis.FudokiPackagedDictionary(api.runtime.getURL('extension/dictionary-data/'));
        const { entries } = await dictionary.lookup(message.surface, message.lemma, message.reading);
        return { ok: true, matches: entries.map(([, forms, readings, en, zh]) => ({
          title: forms[0] || readings[0],
          en: en.slice(0, 3).map(([, glosses]) => glosses.join('; ')),
          zh: zh.slice(0, 3).map(([, glosses]) => glosses.join('；')),
          example: zh.flatMap(([, , examples]) => examples)[0]
        })) };
      }
      case 'fudoki:open-dictionary': {
        if (!httpUrl(sender.url) || sender.frameId !== 0 || !allowedWord(message.query)) break;
        const url = new URL(api.runtime.getURL('extension/dictionary.html'));
        url.searchParams.set('q', message.query);
        const language = message.language === 'en' ? 'en' : 'ja';
        url.searchParams.set('lang', language);
        await api.tabs.create({ url: url.href });
        return { ok: true };
      }
      case 'fudoki:favorite-status': {
        if (!httpUrl(sender.url) || sender.frameId !== 0 || !allowedText(message.text)) break;
        const url = httpUrl(sender.url); url.hash = '';
        const stored = (await api.storage.local.get(TEXTS))[TEXTS];
        const existing = (Array.isArray(stored) ? stored : []).find(doc => !doc.locked && doc.favorite === true && doc.sourceUrl === url.href && doc.content === message.text.trim());
        return { ok:true, favorite:Boolean(existing), id:existing?.id };
      }
      case 'fudoki:save':
        if (!allowedText(message.text)) return { ok: false, error: LENGTH_ERROR };
        return await save(message.text, sender, message.favorite === true || message.toggleFavorite === true, message.toggleFavorite === true);
      case 'fudoki:set-all-sites':
        if (!fromPopup(sender) || typeof message.enabled !== 'boolean') break;
        return await queueSites(async () => {
          if (message.enabled && !await api.permissions.contains({ origins: ALL_SITE_ORIGINS })) {
            return { ok: false, error: 'すべてのサイトへのアクセスが許可されていません。' };
          }
          const sites = (await api.storage.local.get(SITES))[SITES] ?? [];
          const changes = { [SITES]: message.enabled ? [...new Set([...sites, ALL_SITES])] : sites.filter(site => site !== ALL_SITES) };
          if (!message.enabled) changes[BLOCKED_SITES] = [];
          await api.storage.local.set(changes);
          // Scope automatic behavior with the setting; don't remove grants used by site mode or sync.
          await syncSites();
          if (message.enabled && Number.isInteger(message.tabId)) {
            try { await api.scripting.executeScript({ target: { tabId: message.tabId }, files: CARD_SCRIPTS }); }
            catch { return { ok: true, reload: true }; }
          }
          return { ok: true };
        });
      case 'fudoki:set-site':
        if (!fromPopup(sender)) break;
        return await queueSites(async () => {
          const tab = await api.tabs.get(message.tabId);
          const pattern = patternFor(httpUrl(tab.url));
          if (!validPattern(pattern) || pattern !== message.pattern) return { ok: false, error: 'ページが切り替わりました。Fudoki を開き直してください。' };
          const stored = await api.storage.local.get([SITES, BLOCKED_SITES]);
          const sites = Array.isArray(stored[SITES]) ? stored[SITES] : [];
          const blocked = Array.isArray(stored[BLOCKED_SITES]) ? stored[BLOCKED_SITES] : [];
          if (message.enabled && !await api.permissions.contains({ origins: [pattern] })) return { ok: false, error: 'サイトへのアクセスが許可されていません。' };
          if (sites.includes(ALL_SITES)) {
            await api.storage.local.set({ [BLOCKED_SITES]: message.enabled ? blocked.filter(site => site !== pattern) : [...new Set([...blocked, pattern])] });
          } else {
            await api.storage.local.set({ [SITES]: message.enabled ? [...new Set([...sites, pattern])] : sites.filter((site) => site !== pattern) });
            await syncSites();
          }
          if (message.enabled) {
            try { await api.scripting.executeScript({ target: { tabId: tab.id }, files: CARD_SCRIPTS }); }
            catch { return { ok: true, reload: true }; }
          }
          return { ok: true };
        });
    }
    return { ok: false, error: 'この操作は利用できません。' };
  }
  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (typeof message?.type !== 'string' || !message.type.startsWith('fudoki:') || message.type.startsWith('fudoki:page-translation:') || message.type === 'fudoki:selection-worker') return false;
    dispatch(message, sender).then(respond, (error) => {
      console.warn('Fudoki extension action failed:', error);
      respond({ ok: false, error: message.type === 'fudoki:reading' ? '辞書を読み込めませんでした。もう一度お試しください。' : '操作を完了できませんでした。もう一度お試しください。' });
    });
    return true;
  });
})();
