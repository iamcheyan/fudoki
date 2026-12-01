/* Fudoki offline translation: a finite, auditable phrase resource. No network calls. */
(() => {
  const LANGS = Object.freeze(['ja', 'en', 'zh']);
  const labels = Object.freeze({ ja: '日本語', en: 'English', zh: '中文' });
  const normalize = (text) => String(text ?? '').replace(/\r/g, '').trim().replace(/[ \t]+/g, ' ');
  const key = (source, target) => `${source}>${target}`;
  const entries = {
    [key('ja', 'zh')]: [
      ['こんにちは。', '你好。'], ['おはようございます。', '早上好。'], ['こんばんは。', '晚上好。'],
      ['ありがとうございます。', '谢谢。'], ['よろしくお願いします。', '请多关照。'],
      ['これは日本語の文章です。', '这是日语文章。'], ['日本語を勉強しています。', '我正在学习日语。'],
      ['今日はいい天気ですね。', '今天天气很好呢。'], ['もう一度お願いします。', '请再说一遍。'],
      ['わかりません。', '我不明白。'], ['大丈夫です。', '没关系。'], ['お元気ですか。', '你好吗？'],
      ['名前は何ですか。', '你叫什么名字？'], ['また明日。', '明天见。'], ['気をつけてください。', '请注意安全。']
    ],
    [key('ja', 'en')]: [
      ['こんにちは。', 'Hello.'], ['おはようございます。', 'Good morning.'], ['こんばんは。', 'Good evening.'],
      ['ありがとうございます。', 'Thank you.'], ['よろしくお願いします。', 'Nice to meet you.'],
      ['これは日本語の文章です。', 'This is a Japanese sentence.'], ['日本語を勉強しています。', 'I am studying Japanese.'],
      ['今日はいい天気ですね。', 'The weather is nice today, isn’t it?'], ['もう一度お願いします。', 'Please say that again.'],
      ['わかりません。', 'I do not understand.'], ['大丈夫です。', 'It is okay.'], ['お元気ですか。', 'How are you?'],
      ['名前は何ですか。', 'What is your name?'], ['また明日。', 'See you tomorrow.'], ['気をつけてください。', 'Please be careful.']
    ],
    [key('en', 'ja')]: [
      ['Hello.', 'こんにちは。'], ['Good morning.', 'おはようございます。'], ['Good evening.', 'こんばんは。'],
      ['Thank you.', 'ありがとうございます。'], ['Nice to meet you.', 'よろしくお願いします。'],
      ['This is a Japanese sentence.', 'これは日本語の文章です。'], ['I am studying Japanese.', '日本語を勉強しています。'],
      ['The weather is nice today, isn’t it?', '今日はいい天気ですね。'], ['Please say that again.', 'もう一度お願いします。'],
      ['I do not understand.', 'わかりません。'], ['It is okay.', '大丈夫です。'], ['How are you?', 'お元気ですか。'],
      ['What is your name?', '名前は何ですか。'], ['See you tomorrow.', 'また明日。'], ['Please be careful.', '気をつけてください。']
    ],
    [key('zh', 'ja')]: [
      ['你好。', 'こんにちは。'], ['早上好。', 'おはようございます。'], ['晚上好。', 'こんばんは。'],
      ['谢谢。', 'ありがとうございます。'], ['请多关照。', 'よろしくお願いします。'],
      ['这是日语文章。', 'これは日本語の文章です。'], ['我正在学习日语。', '日本語を勉強しています。'],
      ['今天天气很好呢。', '今日はいい天気ですね。'], ['请再说一遍。', 'もう一度お願いします。'],
      ['我不明白。', 'わかりません。'], ['没关系。', '大丈夫です。'], ['你好吗？', 'お元気ですか。'],
      ['你叫什么名字？', '名前は何ですか。'], ['明天见。', 'また明日。'], ['请注意安全。', '気をつけてください。']
    ],
    [key('en', 'zh')]: [
      ['Hello.', '你好。'], ['Good morning.', '早上好。'], ['Good evening.', '晚上好。'],
      ['Thank you.', '谢谢。'], ['Nice to meet you.', '请多关照。'], ['This is a Japanese sentence.', '这是日语文章。'],
      ['I am studying Japanese.', '我正在学习日语。'], ['The weather is nice today, isn’t it?', '今天天气很好呢。'],
      ['Please say that again.', '请再说一遍。'], ['I do not understand.', '我不明白。'], ['It is okay.', '没关系。'],
      ['How are you?', '你好吗？'], ['What is your name?', '你叫什么名字？'], ['See you tomorrow.', '明天见。'],
      ['Please be careful.', '请注意安全。']
    ],
    [key('zh', 'en')]: [
      ['你好。', 'Hello.'], ['早上好。', 'Good morning.'], ['晚上好。', 'Good evening.'], ['谢谢。', 'Thank you.'],
      ['请多关照。', 'Nice to meet you.'], ['这是日语文章。', 'This is a Japanese sentence.'],
      ['我正在学习日语。', 'I am studying Japanese.'], ['今天天气很好呢。', 'The weather is nice today, isn’t it?'],
      ['请再说一遍。', 'Please say that again.'], ['我不明白。', 'I do not understand.'], ['没关系。', 'It is okay.'],
      ['你好吗？', 'How are you?'], ['你叫什么名字？', 'What is your name?'], ['明天见。', 'See you tomorrow.'],
      ['请注意安全。', 'Please be careful.']
    ]
  };
  const tables = Object.fromEntries(Object.entries(entries).map(([pair, rows]) => [pair, new Map(rows.map(([from, to]) => [normalize(from), to]))]));
  const detect = (text) => {
    const value = normalize(text);
    if (/日本語|[\u3040-\u30ff]/u.test(value)) return 'ja';
    if (/[\u4e00-\u9fff]/u.test(value)) return 'zh';
    if (/[A-Za-z]/u.test(value)) return 'en';
    return null;
  };
  function translate(text, { target = 'en', sources = LANGS } = {}) {
    const sourceText = normalize(text);
    const source = detect(sourceText);
    const allowed = Array.isArray(sources) ? sources : [];
    if (!source || !LANGS.includes(target) || source === target || !allowed.includes(source)) {
      return { ok: false, source, target, reason: 'unsupported' };
    }
    const translation = tables[key(source, target)]?.get(sourceText);
    if (!translation) return { ok: false, source, target, reason: 'not-found' };
    return { ok: true, source, target, translation, layer: 'offline-phrasebook' };
  }
  globalThis.FudokiOfflineTranslation = Object.freeze({ LANGS, labels, detect, translate, normalize, phraseCount: Object.values(entries).reduce((sum, rows) => sum + rows.length, 0) });
})();
