# Fudoki (フドキ)

> 日本語を「見える化」する Web ツール（テキスト解析＆音声読み上げ）
>
> An interactive Japanese text analysis and speech synthesis web app
>
> 让日语结构可视化的 Web 工具（文本分析与语音朗读）

| Desktop 1280×800（dark / 分析） | Mobile 390×844（dark / 分析） |
|---|---|
| <img src="screenshots/ui-audit-2026-10-08/final-d1280-analyze-dark.png" alt="Fudoki desktop: document bar, editor/analyze shell and POS-colored token analysis" width="620"> | <img src="screenshots/ui-audit-2026-10-08/final-m390-hero.png" alt="Fudoki mobile: drawer, token analysis and bottom action dock" width="185"> |

> Latest UI screenshots are produced by the 2026-10-08 audit — see [`docs/ui-audit-2026-10-08.md`](docs/ui-audit-2026-10-08.md) (all evidence under `screenshots/ui-audit-2026-10-08/`).

---

## English

### Overview
Fudoki is a browser-based, fully local tool that segments Japanese text, shows part-of-speech tags and readings, and reads text aloud via the Web Speech API. No account is required. Your documents live in your browser; optional GitHub sync sends only encrypted data after confirmation.

### Features
- **Documents**: left sidebar with search, favorites, filters and autosave; edit ⇄ analyze segmented main area.
- Text analysis: Kuromoji.js-based segmentation, POS tags, kana and romaji.
- Speech synthesis: play word/line/all; speed 0.5–2.0; voice selection.
- Playback controls: separate Pause/Resume; Play button shows a stop icon while playing.
- Instant setting changes: changing voice or speed during playback restarts near the current position; settings persist in localStorage.
- Dictionary: JMdict integration; click a word card to view translations, readings and Tanaka Corpus example sentences (offline slices, lazy-loaded).
- **Reading mode**: distraction-free overlay that follows the spoken line, with a close button and a toggle that stays reachable while active.
- **Markdown editor**: EasyMDE with a minimal toolbar (bold, italic, heading, quote, lists, link, preview, full-screen side-by-side preview; desktop and mobile entry points).
- UI: coordinated article, dictionary and wordbook surfaces with a warm-paper palette, a green brand bar, shared controls and dark/light themes; custom dropdowns and dialogs (no native controls), multilingual interface (ja/en/zh/es).
- Data: JSON export/import backup; PWA offline pack for full offline use.
- Optional offline Chinese, English and Japanese translation: enable directions in Settings. Local phrases work immediately; the optional Bergamot pack adds whole-sentence translation without sending any text.
- The browser extension offers opt-in page translation with OpenAI or local Ollama. It adds translations below visible paragraphs as you scroll. See the [browser extension guide](docs/browser-extension.md#页面翻译可选).
- Mobile-first: doc drawer, bottom dock, safe-area aware at 390×844.

### Usage
Online: https://fudoki.iamcheyan.com

The public website presents the browser extension. Published packages include local dictionaries and offline translation models. English selections show Chinese by default. The extension options let you turn Chinese off or add Japanese.

Local:
```bash
python3 -m http.server 8000
# then open http://localhost:8000 (landing page)
# or http://localhost:8000/app.html (article workspace)
```

### Part-of-Speech Colors
Each token pill carries a small color dot and a matching underline.

| POS | Color |
|---|---|
| Noun | green |
| Verb | blue |
| Adjective | orange |
| Adverb | purple |
| Particle | red |
| Interjection | yellow |

### Product redesign and staged implementation

See the [design and first-release decisions](docs/PLATFORM_REDESIGN_DESIGN.md) and the [verification report](docs/platform-redesign-verification.md). Google login is optional and separate from [manual encrypted GitHub sync](sync.html). Use the same repository and sync passphrase on the web and in the extension; signing in or out never changes the local library.

For deployment, follow [`firebase-auth-config.json.example`](firebase-auth-config.json.example) and authorize the site's domain in the historical Firebase project. Keep OAuth client secrets out of the static site. Run `python3 tools/install-bergamot-assets.py` to prepare the optional 121 MiB model pack; see [model deployment and licensing](docs/OFFLINE_TRANSLATION_MODEL_EVALUATION.md).

### Development
```
fudoki/
├── index.html
├── static/
│   ├── main-js.js
│   ├── segmenter.js
│   ├── styles.css / mobile.css
│   └── libs/
│       ├── kuromoji.js
│       └── dict/
│           ├── *.dat.gz
└── README.md
```

- Design tokens (colors, radii, POS hues) live in `static/styles.css` CSS variables.
- Place updated JMdict data under `static/libs/dict/`; example sentences come from `tools/build-examples.js`.
- After editing JS, run `node --check static/main-js.js`; keep localStorage keys behind the `fudoki:` prefix.
- UI audit (2026-10-08): findings UA-01…UA-20, per-round before/after evidence and breakpoint coverage are in
  [`docs/ui-audit-2026-10-08.md`](docs/ui-audit-2026-10-08.md); screenshots in `screenshots/ui-audit-2026-10-08/`
  (PC 1280×800 / 1920×1080, tablet 768×1024, mobile 390×844 / 365×800 / 320×720, dark + light).

### License and Third-party
- MIT License
- Kuromoji.js — Apache License 2.0
- JMdict — Creative Commons Attribution-ShareAlike 3.0
- Tanaka Corpus (example sentences) — CC BY 2.0 FR (EDRDG / tatoeba.org)

### Contributing and Feedback
Pull requests are welcome. For issues and feature requests, use GitHub Issues: https://github.com/iamcheyan/fudoki/issues

---

## 日本語

### 概要
Fudoki はブラウザで動作する、完全ローカルの日本語テキスト解析・音声読み上げツールです。Kuromoji.js による分かち書き、品詞、読み（かな・ローマ字）を表示し、Web Speech API で朗読します。アカウントは不要です。データはブラウザー内に保存され、必要な場合だけ GitHub へ暗号化して手動同期できます。

### 主な機能
- **文書管理**：左サイドバーに検索・お気に入り・フィルタ・自動保存。編集⇄解析のセグメント切替。
- 形態素解析：分割、品詞、読み（かな／ローマ字）。
- 音声合成：単語・行・全文の再生、話速 0.5–2.0、音色選択。
- 再生制御：一時停止／再開は専用ボタン。再生中は再生ボタンが停止アイコンになります。
- 設定の即時反映：再生中に音色や話速を変更すると、現在位置付近から新設定で再開します。設定は localStorage に保存。
- 辞書：JMdict と連携。単語カードで訳語・読み・Tanaka Corpus の例文（オフライン分片・遅延読み込み）を表示。
- **リーディングモード**：朗読に追従する集中表示のオーバーレイ。閉じるボタンと、表示中も押せる切替ボタンを備えます。
- **Markdown エディタ**：EasyMDE（最小構成ツールバー：太字・斜体・見出し・引用・リスト・リンク・プレビュー、全画面2カラムプレビュー。PC／モバイル両方に入口）。
- UI：記事・辞書・単語帳で統一した暖色の紙面、グリーンのブランドバー、共通コントロールとダーク／ライトテーマ。ドロップダウンとダイアログは自描画（ネイティブ部品不使用）、多言語 UI（日／英／中／西）。
- データ：JSON エクスポート／インポート。PWA オフラインパックで完全オフライン動作。
- モバイル：ドキュメントドロワー、ボトムドック、safe-area 対応（390×844 第一級）。

### 使い方
オンライン：https://fudoki.iamcheyan.com

ローカル：
```bash
python3 -m http.server 8000
# ブラウザで http://localhost:8000 を開く
```

### 品詞カラー
各トークンには小さな色点と同色の下線が付きます。

| 品詞 | 色 |
|---|---|
| 名詞 | 緑 |
| 動詞 | 青 |
| 形容詞 | オレンジ |
| 副詞 | 紫 |
| 助詞 | 赤 |
| 感動詞 | 黄 |

### 開発情報
- デザイントークン（色・角丸・品詞色）は `static/styles.css` の CSS 変数。
- JMdict データ：`static/libs/dict/` に配置。
- JS 編集後は `node --check static/main-js.js` を実行。
- UI 監査（2026-10-08）：指摘 UA-01…UA-20、修正前後の証跡、ブレークポイント別の確認結果は
  [`docs/ui-audit-2026-10-08.md`](docs/ui-audit-2026-10-08.md)、スクリーンショットは `screenshots/ui-audit-2026-10-08/`。

### ライセンスと利用ライブラリ
- MIT License
- Kuromoji.js — Apache License 2.0
- JMdict — Creative Commons Attribution-ShareAlike 3.0
- Tanaka Corpus（例文）— CC BY 2.0 FR（EDRDG / tatoeba.org）

### 貢献・フィードバック
Issue／PR を歓迎します。https://github.com/iamcheyan/fudoki/issues

---

## 中文

### 概述
Fudoki 是一款纯本地、基于浏览器的日语文本分析与语音朗读工具。使用 Kuromoji.js 进行分词与词性标注，显示假名和罗马音，并通过 Web Speech API 朗读文本。无需账号，资料默认只保存在浏览器本地；需要时可手动确认并加密同步到 GitHub。

### 功能
- **文档管理**：左侧文档栏支持搜索、收藏、筛选、自动保存；主区为编辑 ⇄ 分析分段切换。
- 文本分析：分词、词性、假名与罗马音。
- 语音合成：按单词/按行/全文播放；语速 0.5–2.0；音色选择。
- 播放控制：暂停/继续为独立按钮；播放中播放按钮显示"停止"图标。
- 即时设置生效：播放中更改语速或音色，会在当前段附近按新设置续播；设置持久化到 localStorage。
- 词典：整合 JMdict；点击词卡查看释义、读音与 Tanaka Corpus 例句（离线分片、按需加载）。
- **阅读模式**：跟随朗读进度的沉浸式浮层，带关闭按钮，激活期间开关仍然可点。
- **Markdown 编辑器**：EasyMDE 精简工具栏（粗体、斜体、标题、引用、列表、链接、预览、全屏双栏预览；桌面与移动端都有入口）。
- 界面：文章、词典与单词本采用统一的暖纸色面、绿色品牌栏、共用控件和深浅主题；下拉菜单与对话框均自绘（无原生控件），支持日/英/中/西语界面。
- 数据：JSON 导出/导入备份；PWA 离线资源包支持完全离线。
- 单词本可离线[导入 Japanese Reading Assistant 生词同步包](docs/japanese-reading-assistant.md)，保留例句、标签和复习进度。
- 移动优先：文档抽屉、底部操作坞、safe-area 适配（390×844 第一公民）。

### 使用
在线版：https://fudoki.iamcheyan.com

本地运行：
```bash
python3 -m http.server 8000
# 浏览器访问 http://localhost:8000
```

### 词性颜色
每个词块带有小色点与同色下划线。

| 词性 | 颜色 |
|---|---|
| 名词 | 绿 |
| 动词 | 蓝 |
| 形容词 | 橙 |
| 副词 | 紫 |
| 助词 | 红 |
| 感叹词 | 黄 |

### 开发信息
- 设计令牌（颜色、圆角、词性色）在 `static/styles.css` 的 CSS 变量中。
- JMdict 数据：放置在 `static/libs/dict/`。
- 修改 JS 后运行 `node --check static/main-js.js`。
- UI 审计（2026-10-08）：UA-01…UA-20 全部发现、修复前后证据、各断点覆盖结果见
  [`docs/ui-audit-2026-10-08.md`](docs/ui-audit-2026-10-08.md)，截图目录 `screenshots/ui-audit-2026-10-08/`。

### 许可与第三方
- MIT License
- Kuromoji.js — Apache License 2.0
- JMdict — Creative Commons Attribution-ShareAlike 3.0
- Tanaka Corpus（例句）— CC BY 2.0 FR（EDRDG / tatoeba.org）

### 贡献与反馈
欢迎 Issue／PR：https://github.com/iamcheyan/fudoki/issues

---

## Name Origin / 名称の由来 / 名称由来

### English
Fudoki is named in homage to Japan’s ancient regional gazetteers “Fudoki”.
“Fudo” conveys the atmosphere and character of place and culture; “Ki” means to record.
This app similarly “records the climate of language”—prosody, rhythm, phonology, and grammar—by segmenting text, labeling parts of speech and readings, and reassembling it for spoken output. It is not the book itself, but a calm tool inspired by that spirit of attentive recording.

### 日本語
この名称 **フドキ** は、奈良時代の地誌『**風土記（ふどき）**』へのオマージュです。
日本人が「フドキ」と聞くと、多くの場合この古代の記録書を思い出します。そこには土地、暮らし、風俗、文化が静かに、しかし丹念に記されています。

- 「風土」＝地域や文化の空気感・肌ざわり
- 「記」＝記すこと、記録すること

このアプリは、まさに「言葉の風土」を記録し、見える化するための道具です。文を分解し、品詞や読み、音のリズムを捉え、発音として再構成する――それは『風土記』が土地の景色を一つひとつ書き留めた営みによく似ています。歴史書そのものではなく、その精神への敬意としての命名です。

### 中文
**Fudoki（フドキ）** 的名字向日本奈良时代的古代地志《**风土记**》致敬。

- 「风土」＝地域与文化的气息与肌理
- 「记」＝记录、书写

本应用做的，正是“记录语言的风土”：把句子拆解成词语，标注词性与读音，把语感、节奏、声韵与语法结构重新组合，并以语音方式呈现。这与《风土记》逐条记录土地与民俗的工作在结构上高度一致。它不是历史书本身，而是对那种“安静而细致地记录世界”的精神的致敬——让语言的风土逐步显形。

---

## Appendix (Brand & History)

### Brand
<div align="center">

Made with ❤️ for Japanese language learners worldwide

世界中の日本語学習者のために ❤️ を込めて

为全世界的日语学习者用心打造 ❤️

</div>

### Star History

[![Star History Chart](https://api.star-history.com/svg?repos=iamcheyan/fudoki&type=Date)](https://star-history.com/#iamcheyan/fudoki&Date)
