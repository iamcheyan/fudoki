// Search only local, prebuilt data; loading and decompression happen off the UI thread.
export function normalize(value) {
  return value.normalize('NFKC').toLowerCase().replace(/[ァ-ヶヽヾ]/gu, c => String.fromCodePoint(c.codePointAt(0) - 96)).trim().replace(/\s+/gu, ' ');
}

function lowerBound(shard, key) {
  let lo = 0, hi = shard.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (shard[mid][0] < key) lo = mid + 1; else hi = mid;
  }
  return lo;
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
      for (let i = lowerBound(shard, q); i < shard.length && shard[i][0].startsWith(q); i++) {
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
      const index = lowerBound(shard, key);
      if (shard[index]?.[0] !== key) continue;
      // Prefer common entries, then matching readings; don't use unrelated prefixes.
      const postings = [...shard[index][1]].sort((a, b) => Number(b > 0) - Number(a > 0)).slice(0, 24);
      const entries = await Promise.all(postings.map(async posting => {
        const row = Math.floor(Math.abs(posting) / 4) - 1;
        return (await get(`r${Math.floor(row / page)}.gz`))[row % page];
      }));
      if (kana) entries.sort((a, b) => Number(b[2].some(r => normalize(r) === kana)) - Number(a[2].some(r => normalize(r) === kana)));
      return { query: key, entries: entries.slice(0, 2) };
    }
    return { query: lemma || surface, entries: [] };
  }
  async function englishPostings(key, buckets) {
    const shard = await get(`en${key.codePointAt(0) % buckets}.gz`);
    const [label, postings] = shard[lowerBound(shard, key)] || [];
    // Rank zero indexes mentions within a gloss. Require an exact gloss or gloss head.
    return label === key ? postings.filter(posting => Math.abs(posting) % 4 > 0) : [];
  }
  async function englishWordHits(words) {
    const { schema, buckets, page } = await meta();
    if (schema !== 2) throw new Error('Unsupported dictionary index version');
    const keys = [...new Set(words.map(normalize))].filter(Boolean);
    const postings = await Promise.all(keys.map(key => englishPostings(key, buckets)));
    return { keys, postings, page };
  }
  async function matchEnglishWords(words) {
    const { keys, postings } = await englishWordHits(words);
    return keys.filter((_, index) => postings[index].length > 0);
  }
  async function matchEnglishWordAnnotations(words) {
    const { keys, postings, page } = await englishWordHits(words);
    const rank = posting => (Math.abs(posting) % 4) * 40 + (posting > 0 ? 30 : 0);
    const matched = [], rowsByWord = new Map(), rows = new Set();
    for (let index = 0; index < keys.length; index++) {
      if (!postings[index].length) continue;
      const word = keys[index];
      const rowIds = [...new Set(postings[index].slice().sort((a,b) => rank(b) - rank(a))
        .map(posting => Math.floor(Math.abs(posting) / 4) - 1))].slice(0, 6);
      matched.push(word); rowsByWord.set(word, rowIds);
      for (const row of rowIds) rows.add(row);
    }
    const entries = new Map(await Promise.all([...rows].map(async row =>
      [row, (await get(`r${Math.floor(row / page)}.gz`))[row % page]])));
    const annotations = [];
    for (const word of matched) {
      let bestScore = -1, bestAnnotation;
      for (const row of rowsByWord.get(word)) {
        const [, , readings, english] = entries.get(row);
        const matches = gloss => {
          const value = normalize(gloss);
          return value === word || value.split(/\s*\(/u, 1)[0].replace(/^(?:to|a|an|the) /u, '') === word;
        };
        const senses = english.filter(([, glosses]) => glosses.some(matches));
        if (!senses.length) continue;
        const primary = english[0]?.[1][0];
        const score = (primary && matches(primary) ? 2 : 0) + (senses.some(([, , tags]) => !tags.includes('obs')) ? 1 : 0);
        if (score > bestScore) {
          bestScore = score;
          bestAnnotation = { word, reading:readings[0] || '', pos:senses[0][0] };
        }
      }
      if (bestAnnotation) annotations.push(bestAnnotation);
    }
    return { words:matched, annotations };
  }
  async function lookupEnglishWord(word) {
    const key = normalize(word);
    if (!key) return [];
    const { schema, buckets, page } = await meta();
    if (schema !== 2) throw new Error('Unsupported dictionary index version');
    const rank = posting => (Math.abs(posting) % 4) * 40 + (posting > 0 ? 30 : 0);
    const postings = await englishPostings(key, buckets);
    const entries = await Promise.all(postings.sort((a, b) => rank(b) - rank(a)).slice(0, 6).map(async posting => {
      const row = Math.floor(Math.abs(posting) / 4) - 1;
      const [id, forms, readings, english, chinese, common] = (await get(`r${Math.floor(row / page)}.gz`))[row % page];
      const matches = gloss => {
        const value = normalize(gloss);
        return value === key || value.split(/\s*\(/u, 1)[0].replace(/^(?:to|a|an|the) /u, '') === key;
      };
      const senses = english.filter(([, glosses]) => glosses.some(matches));
      const primary = english[0]?.[1][0];
      const score = (primary && matches(primary) ? 2 : 0) + (senses.some(([, , tags]) => !tags.includes('obs')) ? 1 : 0);
      return { score, entry:[id, forms, readings, senses, chinese, common] };
    }));
    return entries.sort((a, b) => b.score - a.score).map(({ entry }) => entry);
  }
  return { meta, search, lookup, matchEnglishWords, matchEnglishWordAnnotations, lookupEnglishWord };
}

export function createPackagedDictionary(baseUrl) {
  return createDictionary(async name => {
    const response = await fetch(new URL(name, baseUrl));
    if (!response.ok) throw new Error(`Dictionary file unavailable: ${name}`);
    if (name.endsWith('.json')) return response.json();
    return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
  });
}
