// Search only local, prebuilt data; loading and decompression happen off the UI thread.
export function normalize(value) {
  return value.normalize('NFKC').toLowerCase().replace(/[ァ-ヶヽヾ]/gu, c => String.fromCodePoint(c.codePointAt(0) - 96)).trim().replace(/\s+/gu, ' ');
}

export function createDictionary(load) {
  const cache = new Map();
  function get(name) {
    if (cache.has(name)) {
      const value = cache.get(name);
      cache.delete(name); cache.set(name, value);
      return value;
    }
    const pending = load(name).then(data => {
      // Python emits code-point order; sort in JS code-unit order for binary search.
      if (/^(ja|en|zh)\d+\.gz$/.test(name)) data.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
      return data;
    }).catch(error => { cache.delete(name); throw error; });
    cache.set(name, pending);
    if (cache.size > 32) cache.delete(cache.keys().next().value);
    return pending;
  }
  const meta = () => get('meta.json');

  async function search(input, mode, requestedOffset = 0) {
    const q = normalize(input);
    if (!q || q.length > 80) return { entries: [], total: 0 };
    const { schema, buckets, page } = await meta();
    if (schema !== 2) throw new Error('Unsupported dictionary index version');
    const langs = ['ja', 'zh', 'en'].includes(mode) ? [mode] : /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(input) ? ['ja'] : /\p{Script=Han}/u.test(input) ? ['ja', 'zh'] : ['en'];
    const shards = await Promise.all(langs.map(lang => get(`${lang}${q.codePointAt(0) % buckets}.gz`)));
    const scores = new Map();
    for (const shard of shards) {
      let lo = 0, hi = shard.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (shard[mid][0] < q) lo = mid + 1; else hi = mid;
      }
      for (let i = lo; i < shard.length && shard[i][0].startsWith(q); i++) {
        const [key, postings] = shard[i];
        const base = key === q ? 1000 : 100 - Math.min(60, key.length - q.length);
        for (const signed of postings) {
          const posting = Math.abs(signed);
          const row = Math.floor(posting / 4) - 1;
          const score = (posting % 4 === 0 ? base / 10 : base + (posting % 4) * 40) + (signed > 0 ? 30 : 0);
          if (score > (scores.get(row) || 0)) scores.set(row, score);
        }
      }
    }
    const sorted = [...scores].sort((a,b) => b[1] - a[1] || a[0] - b[0]);
    const offset = Number.isSafeInteger(requestedOffset) ? Math.max(0, requestedOffset) : 0;
    const window = sorted.slice(offset, offset + 15);
    const entries = await Promise.all(window.map(async ([row]) => (await get(`r${Math.floor(row / page)}.gz`))[row % page]));
    return { entries, total: sorted.length };
  }
  async function lookup(surface, lemma, reading) {
    const { schema, buckets, page } = await meta();
    if (schema !== 2) throw new Error('Unsupported dictionary index version');
    const keys = [...new Set([lemma, surface].map(normalize))].filter(Boolean);
    const kana = normalize(reading);
    for (const key of keys) {
      const shard = await get(`ja${key.codePointAt(0) % buckets}.gz`);
      let lo = 0, hi = shard.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (shard[mid][0] < key) lo = mid + 1; else hi = mid;
      }
      if (shard[lo]?.[0] !== key) continue;
      // Prefer common entries, then matching readings; don't use unrelated prefixes.
      const postings = [...shard[lo][1]].sort((a, b) => Number(b > 0) - Number(a > 0)).slice(0, 24);
      const entries = await Promise.all(postings.map(async posting => {
        const row = Math.floor(Math.abs(posting) / 4) - 1;
        return (await get(`r${Math.floor(row / page)}.gz`))[row % page];
      }));
      if (kana) entries.sort((a, b) => Number(b[2].some(r => normalize(r) === kana)) - Number(a[2].some(r => normalize(r) === kana)));
      return { query: key, entries: entries.slice(0, 2) };
    }
    return { query: lemma || surface, entries: [] };
  }
  return { meta, search, lookup };
}

export function createPackagedDictionary(baseUrl) {
  return createDictionary(async name => {
    const response = await fetch(new URL(name, baseUrl));
    if (!response.ok) throw new Error(`Dictionary file unavailable: ${name}`);
    if (name.endsWith('.json')) return response.json();
    return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
  });
}
