(() => {
  // 罗马字转换（Hepburn）：支持拗音、促音、长音、ん的同化
  function getRomaji(kana) {
    if (!kana) return '';

    // 将片假名统一转为平假名，便于规则运算
    const toHiraganaLocal = (text) => {
      let out = '';
      for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        if (code >= 0x30A1 && code <= 0x30FA) { // Katakana
          out += String.fromCharCode(code - 0x60);
        } else {
          out += text[i];
        }
      }
      return out;
    };

    const macron = (v) => ({ a: 'ā', i: 'ī', u: 'ū', e: 'ē', o: 'ō' }[v] || v);

    // 基础映射（平假名）
    const base = {
      'あ':'a','い':'i','う':'u','え':'e','お':'o',
      'か':'ka','き':'ki','く':'ku','け':'ke','こ':'ko',
      'が':'ga','ぎ':'gi','ぐ':'gu','げ':'ge','ご':'go',
      'さ':'sa','し':'shi','す':'su','せ':'se','そ':'so',
      'ざ':'za','じ':'ji','ず':'zu','ぜ':'ze','ぞ':'zo',
      'た':'ta','ち':'chi','つ':'tsu','て':'te','と':'to',
      'だ':'da','ぢ':'ji','づ':'zu','で':'de','ど':'do',
      'な':'na','に':'ni','ぬ':'nu','ね':'ne','の':'no',
      'は':'ha','ひ':'hi','ふ':'fu','へ':'he','ほ':'ho',
      'ば':'ba','び':'bi','ぶ':'bu','べ':'be','ぼ':'bo',
      'ぱ':'pa','ぴ':'pi','ぷ':'pu','ぺ':'pe','ぽ':'po',
      'ま':'ma','み':'mi','む':'mu','め':'me','も':'mo',
      'や':'ya','ゆ':'yu','よ':'yo',
      'ら':'ra','り':'ri','る':'ru','れ':'re','ろ':'ro',
      'わ':'wa','ゐ':'wi','ゑ':'we','を':'wo','ん':'n',
      'ゔ':'vu',
      // 小元音（常用于外来语拓展）：按基础元音处理
      'ぁ':'a','ぃ':'i','ぅ':'u','ぇ':'e','ぉ':'o'
    };

    // 拗音可组合的辅音簇
    const yoonCluster = {
      'き':'ky','ぎ':'gy','し':'sh','じ':'j','ち':'ch','ぢ':'j',
      'に':'ny','ひ':'hy','び':'by','ぴ':'py','み':'my','り':'ry','ゔ':'vy'
    };

    const text = toHiraganaLocal(kana);
    let romaji = '';
    let pendingSokuon = false; // 促音标记

    // 预取下一个音节的罗马字，用于处理「ん」同化
    const peekChunk = (s, idx) => {
      const ch = s[idx];
      if (!ch) return '';
      if (ch === 'っ') return ''; // 下一个若为促音，再往后看
      const next = s[idx + 1];
      if ((next === 'ゃ' || next === 'ゅ' || next === 'ょ') && yoonCluster[ch]) {
        const v = next === 'ゃ' ? 'a' : (next === 'ゅ' ? 'u' : 'o');
        return yoonCluster[ch] + v;
      }
      return base[ch] || '';
    };

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];

      // 促音：标记加倍下一音节首辅音
      if (ch === 'っ') { pendingSokuon = true; continue; }

      // 长音符号（通常来自片假名）：将前一元音加上长音符（macron）
      if (ch === 'ー') {
        const m = romaji.match(/[aeiou]$/i);
        if (m) romaji = romaji.slice(0, -1) + macron(m[0].toLowerCase());
        continue;
      }

      // ん 的同化规则
      if (ch === 'ん') {
        // 跳过连续促音，获取下一音节的起始字母
        let j = i + 1;
        while (text[j] === 'っ') j++;
        const nextChunk = peekChunk(text, j);
        const init = (nextChunk[0] || '').toLowerCase();
        if (/^[bmp]$/.test(init)) {
          romaji += 'm';
        } else if (/^[aeiouy]$/.test(init)) {
          romaji += "n'";
        } else {
          romaji += 'n';
        }
        continue;
      }

      // 拗音组合：X + (ゃ/ゅ/ょ)
      const next = text[i + 1];
      if ((next === 'ゃ' || next === 'ゅ' || next === 'ょ') && yoonCluster[ch]) {
        const v = next === 'ゃ' ? 'a' : (next === 'ゅ' ? 'u' : 'o');
        let chunk = yoonCluster[ch] + v; // 如 ky + a → kya, sh + u → shu
        if (pendingSokuon) {
          pendingSokuon = false;
          const fc = chunk[0];
          if (/^[bcdfghjklmnpqrstvwxyz]$/i.test(fc)) romaji += fc.toLowerCase();
        }
        romaji += chunk;
        i++; // 消耗拗音的第二字符
        continue;
      }

      // 常规音节
      let chunk = base[ch] || ch;
      if (pendingSokuon) {
        pendingSokuon = false;
        const fc = chunk[0] || '';
        if (/^[bcdfghjklmnpqrstvwxyz]$/i.test(fc)) romaji += fc.toLowerCase();
      }
      romaji += chunk;
    }

    return romaji;
  }
  globalThis.FudokiRomaji = getRomaji;
})();
