(() => {
  const limit = 500;
  const eligible = text => typeof text === 'string' && text.length <= limit &&
    /[a-z]/i.test(text.normalize('NFKC')) && !/[^\p{Script=Latin}\p{N}\p{P}\p{S}\s\p{M}]/u.test(text);
  const clean = (value, max = 300) => typeof value === 'string' ? value.trim().slice(0, max) : '';
  const list = value => Array.isArray(value) ? value : [];
  async function read(url, options, type) {
    const response = await fetch(url, {
      ...options, credentials:'omit', redirect:'error', cache:'no-store',
      referrerPolicy:'no-referrer', signal:AbortSignal.timeout(6000)
    });
    if (!response.ok || !response.headers.get('content-type')?.includes(type) || !response.body) throw new Error('Youdao unavailable');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let result = '', bytes = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return result + decoder.decode();
        bytes += value.byteLength;
        if (bytes > 4_000_000) throw new Error('Youdao response too large');
        result += decoder.decode(value, { stream:true });
      }
    } finally { void reader.cancel().catch(() => {}); }
  }
  async function dictionary(text) {
    const url = new URL('https://dict.youdao.com/jsonapi');
    url.searchParams.set('q', text);
    const data = JSON.parse(await read(url, {}, 'application/json'));
    const words = list(data?.ec?.word).slice(0, 3).map(word => ({
      title:clean(word?.['return-phrase']?.l?.i, 80), uk:clean(word?.ukphone, 80), us:clean(word?.usphone, 80),
      meanings:list(word?.trs).slice(0, 8).flatMap(row => list(row?.tr?.[0]?.l?.i).slice(0, 2).map(value => clean(value))).filter(Boolean)
    })).filter(word => word.meanings.length);
    return { ok:true, words };
  }
  function translationLines(html) {
    // The public mobile form returns a small list of plain-text translation lines.
    // Extract only that list; never instantiate a remote DOM or insert its markup.
    const block = /<ul\b[^>]*\bid=["']translateResult["'][^>]*>([\s\S]*?)<\/ul\s*>/i.exec(html)?.[1];
    if (!block) throw new Error('Youdao result unavailable');
    const named = { amp:'&', quot:'"', apos:"'", lt:'<', gt:'>', nbsp:' ' };
    return [...block.matchAll(/<li(?:\s[^>]*)?>([\s\S]*?)<\/li\s*>/gi)].slice(0, 20).map(([, line]) =>
      clean(line.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (entity, key) => {
        if (!key.startsWith('#')) return named[key.toLowerCase()] || entity;
        const code = key[1]?.toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
      }), 2000)).filter(Boolean);
  }
  async function translate(text) {
    const body = new URLSearchParams({ inputtext:text, type:'EN2ZH_CN' });
    const html = await read('https://m.youdao.com/translate', { method:'POST', body }, 'text/html');
    const translation = translationLines(html).join('\n');
    if (!translation) throw new Error('Youdao returned no translation');
    return { ok:true, translation };
  }
  globalThis.FudokiYoudao = { limit, eligible, dictionary, translate };
})();
