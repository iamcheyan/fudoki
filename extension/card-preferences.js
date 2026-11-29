(() => {
  const key = 'fudoki:cardDisplay';
  const min = 8, max = 24;
  const defaults = Object.freeze({ fontSize: 12, kana: true, kanaPosition: 'inline', pos: false, romaji: false });
  function normalize(value) {
    const data = value || {};
    return {
      fontSize: Number.isInteger(data.fontSize) ? Math.max(min, Math.min(max, data.fontSize)) : defaults.fontSize,
      kana: typeof data.kana === 'boolean' ? data.kana : defaults.kana,
      kanaPosition: data.kanaPosition === 'above' ? 'above' : defaults.kanaPosition,
      pos: typeof data.pos === 'boolean' ? data.pos : defaults.pos,
      romaji: typeof data.romaji === 'boolean' ? data.romaji : defaults.romaji
    };
  }
  globalThis.FudokiCardPreferences = { key, min, max, defaults, normalize };
})();
