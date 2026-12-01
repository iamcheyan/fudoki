(() => {
  // Preserve old article, list and cache-maintenance links without making the home page a redirect.
  const params = new URLSearchParams(location.search);
  if (['doc', 'view', 'clear', 'read'].some(key => params.has(key))) {
    location.replace(`app.html${location.search}${location.hash}`);
    return;
  }
  const translations = {
    zh: {
      navHome: '首页', navArticles: '文章', navDictionary: '词典', navWordbook: '单词本', navReview: '复习', features: '功能', downloads: '扩展下载', openWorkspace: '打开工作区', login: '登录 / 用户中心', eyebrow: '日本語の風土を記す', heroTitle: '让日语的结构显形。', heroAccent: '读懂每一个词。', heroLede: 'Fudoki 把文章拆成读音、词性与节奏，让你在自己的浏览器里阅读、编辑、朗读和复习。', tryLocal: '直接开始使用', getExtension: '获取浏览器扩展', heroNote: '无需注册。文章默认只保存在本地。', featuresTitle: '一个安静、可掌控的学习工作区', featuresLede: '把分析、词典和朗读放在同一条阅读路径上，不让你的文章离开浏览器。', featureAnalysis: '结构化分析', featureAnalysisBody: 'Kuromoji 分词、假名、罗马音与词性标记，帮助你看见句子的骨架。', featureOffline: '离线优先', featureOfflineBody: '下载 PWA 资源包后，文章、词典和朗读仍能在没有网络时工作。', featureExtension: '随处查词', featureExtensionBody: '在网页中选中文字，用浏览器扩展打开同一套离线词典与单词本。', downloadsTitle: '把 Fudoki 带到阅读现场', downloadsLede: '以下链接指向已发布的 v0.1.21 构建产物。安装包是未签名的开发包，扩展商店版本尚未发布。', downloadFootnote: '也可以在本地运行 npm run package:extension，产物会写入 dist/。', accountTitle: '登录是可选的，不是使用门槛', accountLede: '不登录时，Fudoki 完全离线可用。登录入口已保留，后续同步只会在你明确开启后处理。', loginNow: '前往登录 / 用户中心'
    },
    ja: {
      navHome: 'ホーム', navArticles: '記事', navDictionary: '辞書', navWordbook: '単語帳', navReview: '復習', features: '機能', downloads: '拡張機能', openWorkspace: 'ワークスペースを開く', login: 'ログイン / アカウント', eyebrow: '日本語の風土を記す', heroTitle: '日本語の構造を、', heroAccent: 'ひとつずつ読む。', heroLede: 'Fudoki は文章を読み、品詞とリズムを見える化します。編集、辞書、朗読をブラウザーで静かに続けられます。', tryLocal: 'すぐに使う', getExtension: '拡張機能を入手', heroNote: '登録不要。記事は初期状態では端末内だけに保存されます。', featuresTitle: '自分でコントロールできる学習ワークスペース', featuresLede: '解析、辞書、朗読をひとつの読書の流れにまとめました。', featureAnalysis: '構造を解析', featureAnalysisBody: '分かち書き、かな、ローマ字、品詞から文章の骨格を読み取れます。', featureOffline: 'オフライン優先', featureOfflineBody: 'リソースを保存すれば、ネットワークがなくても利用できます。', featureExtension: 'どこでも辞書', featureExtensionBody: 'ウェブページの選択テキストを、同じ辞書と単語帳で調べられます。', downloadsTitle: '読む場所へ Fudoki を', downloadsLede: '以下は公開済み v0.1.21 の実在するビルドです。未署名の開発用パッケージです。', downloadFootnote: 'ローカルでは npm run package:extension で dist/ に生成できます。', accountTitle: 'ログインは任意です', accountLede: 'ログインしなくても完全オフラインで使えます。同期は明示的に有効にしたときだけ行います。', loginNow: 'ログイン / アカウントへ'
    },
    en: {
      navHome: 'Home', navArticles: 'Library', navDictionary: 'Dictionary', navWordbook: 'Wordbook', navReview: 'Review', features: 'Features', downloads: 'Extensions', openWorkspace: 'Open workspace', login: 'Log in / Account', eyebrow: 'A field guide to Japanese', heroTitle: 'See the structure', heroAccent: 'inside every word.', heroLede: 'Fudoki turns Japanese text into readings, parts of speech and rhythm—so you can read, edit, listen and review in your own browser.', tryLocal: 'Start locally', getExtension: 'Get the extension', heroNote: 'No registration required. Articles stay local by default.', featuresTitle: 'A calm workspace you control', featuresLede: 'Analysis, dictionary and speech belong to one reading path, without sending your article away.', featureAnalysis: 'Structured analysis', featureAnalysisBody: 'Tokenization, kana, romaji and POS labels reveal the skeleton of a sentence.', featureOffline: 'Offline first', featureOfflineBody: 'Save the PWA pack and keep reading, looking up and listening without a network.', featureExtension: 'Look up anywhere', featureExtensionBody: 'Select text on the web and open the same offline dictionary and wordbook.', downloadsTitle: 'Take Fudoki to the page', downloadsLede: 'These links point to the published v0.1.21 build artifacts. They are unsigned developer packages, not store releases.', downloadFootnote: 'You can also run npm run package:extension locally; packages are written to dist/.', accountTitle: 'Login is optional, never a gate', accountLede: 'Fudoki works fully offline without an account. Sync will only run after you explicitly enable it.', loginNow: 'Go to login / account'
    }
  };
  const root = document.documentElement;
  const apply = (lang) => { const dict = translations[lang] || translations.en; document.documentElement.lang = lang; document.querySelectorAll('[data-i18n]').forEach((node) => { const value = dict[node.dataset.i18n]; if (value) node.textContent = value; }); try { localStorage.setItem('fudoki:landingLang', lang); } catch (_) {} };
  const browserLang = (navigator.language || '').slice(0, 2);
  let lang = ['zh', 'ja', 'en'].includes(browserLang) ? browserLang : 'en';
  try { if (['zh', 'ja', 'en'].includes(localStorage.getItem('fudoki:landingLang'))) lang = localStorage.getItem('fudoki:landingLang'); } catch (_) {}
  apply(lang);
  const themeButton = document.getElementById('themeToggle');
  const updateThemeLabel = () => { const dark = root.dataset.theme === 'dark'; themeButton.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme'); };
  themeButton.addEventListener('click', () => { const next = root.dataset.theme === 'dark' ? 'light' : 'dark'; root.dataset.theme = next; try { localStorage.setItem('fudoki:theme', next); } catch (_) {} updateThemeLabel(); });
  updateThemeLabel();
})();
