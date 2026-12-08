(() => {
  const key = 'fudoki:cardDisplay';
  const min = 8, max = 24;
  const directions = ['ja-en', 'ja-zh', 'en-ja', 'en-zh', 'zh-ja', 'zh-en'];
  const defaults = Object.freeze({ fontSize: 10, opacity: 94, kana: true, kanaScript: 'hiragana', romaji: false, detailed: false, youdaoOnline: false, automaticEnglishTargets: Object.freeze(['zh']), translationDirections: Object.freeze([]), selectionMode: 'direct' });
  function normalize(value) {
    const data = value || {};
    return {
      fontSize: Number.isInteger(data.fontSize) ? Math.max(min, Math.min(max, data.fontSize)) : defaults.fontSize,
      opacity: Number.isInteger(data.opacity) ? Math.max(55, Math.min(100, data.opacity)) : defaults.opacity,
      kana: typeof data.kana === 'boolean' ? data.kana : defaults.kana,
      kanaScript: data.kanaScript === 'katakana' ? 'katakana' : defaults.kanaScript,
      romaji: typeof data.romaji === 'boolean' ? data.romaji : defaults.romaji,
      detailed: data.detailed === true,
      youdaoOnline: typeof data.youdaoOnline === 'boolean' ? data.youdaoOnline : defaults.youdaoOnline,
      automaticEnglishTargets: Array.isArray(data.automaticEnglishTargets)
        ? ['zh', 'ja'].filter(target => data.automaticEnglishTargets.includes(target)) : defaults.automaticEnglishTargets,
      translationDirections: Array.isArray(data.translationDirections)
        ? directions.filter(direction => data.translationDirections.includes(direction)) : defaults.translationDirections,
      selectionMode: ['icon', 'direct', 'off'].includes(data.selectionMode)
        ? data.selectionMode : data.selectionToolbar === true ? 'icon' : defaults.selectionMode
    };
  }
  globalThis.FudokiCardPreferences = { key, min, max, defaults, normalize };
})();
