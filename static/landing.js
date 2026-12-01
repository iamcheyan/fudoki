(() => {
  // Keep old article, list and cache-maintenance links working from the public root.
  const params = new URLSearchParams(location.search);
  if (document.body.classList.contains('home-page') && ['doc', 'view', 'clear', 'read'].some(key => params.has(key))) {
    location.replace(`app.html${location.search}${location.hash}`);
    return;
  }

  const translations = {
    zh: {
      skip: '跳到正文', navLabel: '网站导航', features: '功能', downloads: '浏览器扩展', account: '用户中心',
      eyebrow: '日语阅读工作区', heroTitle: '读懂日语，', heroAccent: '从一句开始。',
      heroLede: '把日文贴进工作区，一边读，一边看假名、查词义和听朗读。',
      openWorkspace: '打开工作区', heroNote: '无需注册 · 文章默认保存在这台设备',
      sampleHeading: '读句示例', sampleTranslation: '听雨声。', sampleHint: '点按带注音的词，查看词义。',
      featuresTitle: '按自己的节奏读', analysisTitle: '看懂句子',
      analysisText: '按词拆解文章，查看假名、罗马字和词性。也可以听整段朗读。',
      dictionaryTitle: '把新词留下', dictionaryText: '用离线词典查词，把值得记住的词放进单词本，之后再复习。',
      offlineTitle: '带到离线', offlineText: '在工作区下载离线资源包，断网时也能阅读和查词。',
      downloadsTitle: '在网页上直接查词', downloadsLede: '选中网页里的日文，即可查看读音和词义。下方是 v0.1.21 的未签名开发包，需手动安装。',
      installHelp: '查看扩展安装说明 ↗', localTitle: '文章由你保管',
      localText: '登录和同步是独立操作。需要跨设备时，可以在用户中心发起手动加密同步。',
      title: 'Fudoki — 读懂日语', darkMode: '深色模式'
    },
    ja: {
      skip: '本文へ移動', navLabel: 'サイトナビゲーション', features: '機能', downloads: '拡張機能', account: 'アカウント',
      eyebrow: '日本語の読解ツール', heroTitle: '日本語を、', heroAccent: '一文ずつ。',
      heroLede: '日本語の文章を貼り付けて、ふりがなや語義を確かめながら読んでみましょう。朗読も聞けます。',
      openWorkspace: 'ワークスペースを開く', heroNote: '登録不要 · 記事は初期状態でこの端末に保存',
      sampleHeading: '例文', sampleTranslation: '雨が降る音に耳を傾ける。', sampleHint: 'ふりがなの付いた語を選ぶと、意味を確認できます。',
      featuresTitle: '自分のペースで読む', analysisTitle: '文の仕組みを知る',
      analysisText: '文章を語に分け、かな、ローマ字、品詞を表示。文や段落の読み上げもできます。',
      dictionaryTitle: '新しい語を残す', dictionaryText: 'オフライン辞書で調べた語を単語帳に保存し、あとで復習できます。',
      offlineTitle: 'オフラインで読む', offlineText: 'ワークスペースでオフライン用のデータを保存すると、接続なしで読んだり調べたりできます。',
      downloadsTitle: 'ウェブでそのまま調べる', downloadsLede: 'ウェブ上の日本語を選択して読み方や意味を表示できます。以下は手動インストール用の未署名 v0.1.21 パッケージです。',
      installHelp: 'インストール手順を見る ↗', localTitle: '記事はこの端末に',
      localText: 'ログインと同期は別の操作です。別の端末で読むときは、アカウント画面から手動で暗号化同期ができます。',
      title: 'Fudoki — 日本語を、一文ずつ。', darkMode: 'ダークモード'
    },
    en: {
      skip: 'Skip to content', navLabel: 'Site navigation', features: 'Features', downloads: 'Extensions', account: 'Account',
      eyebrow: 'A reading workspace for Japanese', heroTitle: 'Read Japanese', heroAccent: 'one line at a time.',
      heroLede: 'Paste a Japanese text to see readings, look up words, and hear each sentence aloud as you read.',
      openWorkspace: 'Open workspace', heroNote: 'No account needed · Articles stay on this device by default',
      sampleHeading: 'Try a sentence', sampleTranslation: 'Listen to the sound of the rain.', sampleHint: 'Select an annotated word to see what it means.',
      featuresTitle: 'Read at your own pace', analysisTitle: 'Unpack a sentence',
      analysisText: 'Break a passage into words, see kana, romaji, and parts of speech, or hear the passage read aloud.',
      dictionaryTitle: 'Keep the words you learn', dictionaryText: 'Look up words in the offline dictionary and save them to your wordbook for review.',
      offlineTitle: 'Take your reading offline', offlineText: 'Download the offline pack in the workspace to keep reading and looking up words without a connection.',
      downloadsTitle: 'Look up words on any page', downloadsLede: 'Select Japanese text on a webpage to see readings and definitions. These unsigned v0.1.21 packages require manual installation.',
      installHelp: 'See installation instructions ↗', localTitle: 'Your articles stay with you',
      localText: 'Sign-in and sync are separate. Open your account page to start a manual encrypted sync across devices.',
      title: 'Fudoki — Read Japanese one line at a time', darkMode: 'Dark mode'
    }
  };
  const root = document.documentElement;
  let locale = 'zh';
  if (document.body.classList.contains('home-page')) {
    const supported = ['zh', 'ja', 'en'];
    const browserLang = (navigator.language || '').slice(0, 2);
    locale = supported.includes(browserLang) ? browserLang : 'en';
    try {
      const savedLang = localStorage.getItem('fudoki:landingLang');
      if (supported.includes(savedLang)) locale = savedLang;
      localStorage.setItem('fudoki:landingLang', locale);
    } catch (_) { /* The page also works with storage disabled. */ }
    const strings = translations[locale];
    root.lang = locale === 'zh' ? 'zh-CN' : locale;
    document.title = strings.title;
    for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = strings[node.dataset.i18n];
    for (const node of document.querySelectorAll('[data-i18n-label]')) node.setAttribute('aria-label', strings[node.dataset.i18nLabel]);

    const words = {
      rain: ['雨', 'あめ', { zh: '名词 · 雨', ja: '名詞 · 空から降る水滴', en: 'Noun · rain' }],
      sound: ['音', 'おと', { zh: '名词 · 声音', ja: '名詞 · 耳に聞こえるもの', en: 'Noun · sound' }],
      listen: ['聞く', 'きく', { zh: '动词 · 听', ja: '動詞 · 音や声を耳で感じる', en: 'Verb · to listen' }]
    };
    const buttons = document.querySelectorAll('[data-word]');
    function selectWord(key) {
      const [term, reading, gloss] = words[key];
      document.getElementById('wordTerm').textContent = term;
      document.getElementById('wordReading').textContent = reading;
      document.getElementById('wordGloss').textContent = gloss[locale];
      for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.word === key));
    }
    for (const button of buttons) button.addEventListener('click', () => selectWord(button.dataset.word));
    selectWord('rain');
  }

  const themeButton = document.getElementById('themeToggle');
  themeButton.setAttribute('aria-label', translations[locale].darkMode);
  themeButton.setAttribute('aria-pressed', String(root.dataset.theme === 'dark'));
  themeButton.addEventListener('click', () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    themeButton.setAttribute('aria-pressed', String(next === 'dark'));
    try { localStorage.setItem('fudoki:theme', next); } catch (_) { /* Theme still changes on this page. */ }
  });
})();
