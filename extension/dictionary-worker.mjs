import { createPackagedDictionary, normalize } from './dictionary-engine.mjs';

const dictionary = createPackagedDictionary(new URL('./dictionary-data/', import.meta.url));
const isWeb = /^https?:$/.test(self.location.protocol);
const webMeta = { exactJapaneseOnly: true, tags: {} };
let metadata, webService;

function getMetadata() {
  return metadata ??= (async () => {
    try {
      if (isWeb && typeof DecompressionStream !== 'function') return webMeta;
      const meta = await dictionary.meta();
      if (meta.schema !== 2) throw new Error('Unsupported dictionary index version');
      return meta;
    } catch (error) {
      if (isWeb) return webMeta;
      metadata = undefined;
      throw error;
    }
  })();
}

function getWebService() {
  // The checked-in browser service uses window only for its singleton and IDB.
  // Run it here so parsing the large index and shards stays off the UI thread.
  self.window = self;
  return webService ??= import('../static/libs/dict/dictionary-service.js').then(() => self.dictionaryService);
}

async function searchWeb(query, offset) {
  const hiragana = normalize(query);
  const katakana = hiragana.replace(/[ぁ-ゖゝゞ]/gu, c => String.fromCodePoint(c.codePointAt(0) + 96));
  const terms = [...new Set([query.trim(), query.normalize('NFKC').trim(), hiragana, katakana])].filter(Boolean);
  const service = await getWebService();
  const matches = await Promise.all(terms.map(term => service.lookup(term)));
  const entries = new Map();
  for (const { id, kanji, kana, senses } of matches.flat()) {
    const key = String(id);
    if (entries.has(key)) continue;
    const english = senses.filter(sense => sense.gloss).map(sense => [
      sense.partOfSpeech, [sense.gloss], [...sense.field, ...sense.misc], sense.info, [], []
    ]);
    // JMdict's Chinese language-source field is etymology, not a translation.
    const chinese = senses.filter(sense => sense.chineseSource).map(sense => [
      sense.partOfSpeech, [sense.chineseSource], [], 'source'
    ]);
    entries.set(key, [key, kanji.map(form => form.text), kana.map(form => form.text), english, chinese,
      [...kanji, ...kana].some(form => form.common)]);
  }
  return { entries: [...entries.values()].slice(offset, offset + 15), total: entries.size, meta: webMeta };
}

self.addEventListener('message', async ({ data }) => {
  try {
    const meta = await getMetadata();
    let value = meta;
    if (data.type === 'search') {
      if (!meta.exactJapaneseOnly) {
        try {
          value = { ...await dictionary.search(data.query, data.mode, data.offset), meta };
        } catch (error) {
          if (!isWeb) throw error;
          // An HTTP deployment can have metadata but lack some generated shards
          // (for example when offline). Switch to the web index at page one.
          metadata = Promise.resolve(webMeta);
          value = { ...await searchWeb(data.query, 0), resetResults: true };
        }
      } else {
        value = await searchWeb(data.query, data.offset);
      }
    }
    self.postMessage({ id: data.id, value });
  } catch (error) {
    console.error(error);
    self.postMessage({ id: data.id, failed: true });
  }
});
