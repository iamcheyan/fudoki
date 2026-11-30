(() => {
  const key = 'fudoki:cardDisplay';
  const min = 8, max = 24;
  const defaults = Object.freeze({ fontSize: 12, kana: true, romaji: false, detailed: false, autoTranslate: false, selectionMode: 'direct' });
  function normalize(value) {
    const data = value || {};
    return {
      fontSize: Number.isInteger(data.fontSize) ? Math.max(min, Math.min(max, data.fontSize)) : defaults.fontSize,
      kana: typeof data.kana === 'boolean' ? data.kana : defaults.kana,
      romaji: typeof data.romaji === 'boolean' ? data.romaji : defaults.romaji,
      detailed: data.detailed === true,
      autoTranslate: data.autoTranslate === true,
      selectionMode: ['icon', 'direct', 'off'].includes(data.selectionMode)
        ? data.selectionMode : data.selectionToolbar === true ? 'icon' : defaults.selectionMode
    };
  }
  globalThis.FudokiCardPreferences = { key, min, max, defaults, normalize };
})();
