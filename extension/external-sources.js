(() => {
  const sources = Object.freeze([
    { id: 'bing-dict', label: 'Bing 辞書', limit: 80 },
    { id: 'youdao-dict', label: '有道詞典', limit: 80 },
    { id: 'bing-translate', label: 'Bing 翻訳', limit: 1000 },
    { id: 'youdao-translate', label: '有道翻訳' }
  ].map(Object.freeze));

  function getURL(id, selection, target) {
    if (id === 'youdao-translate') return 'https://fanyi.youdao.com/';
    const source = sources.find(entry => entry.id === id);
    const text = typeof selection === 'string' ? selection.trim() : '';
    if (!source || !text || text.length > source.limit) return null;
    if (id === 'youdao-dict') {
      if (text === '.' || text === '..') return null;
      try { return `https://dict.youdao.com/w/${encodeURIComponent(text)}/`; }
      catch { return null; }
    }
    if (id === 'bing-dict') {
      const url = new URL('https://www.bing.com/dict/search');
      url.searchParams.set('q', text);
      return url.href;
    }
    const url = new URL('https://www.bing.com/translator');
    url.searchParams.set('from', 'auto');
    url.searchParams.set('to', target === 'en' || target === 'ja' ? target : 'zh-Hans');
    url.searchParams.set('text', text);
    return url.href;
  }
  globalThis.FudokiExternalSources = Object.freeze({ sources, getURL });
})();
