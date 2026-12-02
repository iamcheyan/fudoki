# Fudoki 浏览器扩展

## 本地安装

```bash
npm run build:extension                  # Node.js + Python 3.11+，无需 npm install
npm run package:extension                # 可选：另打四个 ZIP，需要 zip 命令
```

| 浏览器 | 加载本地扩展 |
| --- | --- |
| Chrome | `chrome://extensions` → 开发者模式 → 加载已解压的扩展程序 → `dist/extension-chrome` |
| Edge | `edge://extensions` → 开发人员模式 → 加载解压缩的扩展 → `dist/extension-edge` |
| Firefox | `about:debugging#/runtime/this-firefox` → 临时载入附加组件 → `dist/extension-firefox/manifest.json` |
| Safari（macOS） | Safari → 设置 → 开发者 → 添加临时扩展 → 选择 `dist/extension-safari.zip`（或解压后的 `dist/extension-safari` 文件夹） |

这些是开发包，不是已签名的商店版。Firefox 临时安装会随浏览器重启移除；重要文章先导出或备份。

Safari 如果看不到「开发者」，在 **Safari → 设置 → 高级**开启网页开发者功能。首次添加时按 Safari 的提示授权。此 ZIP 不需要 Xcode，但要求 Safari 提供「添加临时扩展」功能；临时扩展会在 24 小时后或退出 Safari 时移除。此包不适用于 iPhone/iPad，也不是可长期安装的已签名 macOS 应用。参见 [Apple 的安装说明](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension)。

## GitHub Actions 发版

推送分支或提交 PR 后，Actions 会运行同步/备份测试，构建 Chrome、Edge、Firefox、macOS Safari 四个扩展 ZIP，并在运行详情的 **Artifacts** 提供下载。普通构建不发正式版。

将改动合入主分支后，推送一个新的 `v主版本.次版本.修订号` 标签，例如：

```bash
git tag v0.1.1
git push origin v0.1.1
```

标签会设置四个包的 manifest 版本。测试和 ZIP 校验通过后，Actions 会将四个 ZIP（包括 `fudoki-safari-<版本>.zip`）与 `SHA256SUMS.txt` 发布到 [GitHub Releases](https://github.com/iamcheyan/fudoki/releases)。这些是未签名的开发安装包，不会自动上架浏览器商店。

## 使用

1. 在网页选中日文、英文或混合文本，右键选 **Fudoki：選択テキストを調べる**。新安装默认在浏览器已授权的所有普通 HTTP(S) 网页上 **選択したら直接表示**（选中后直接弹出）。安装或更新时若浏览器提示网站访问权限，请按提示确认；已打开的网页可能需要刷新。升级不会覆盖已有的显示模式或站点例外。点击扩展图标后，可在 **すべてのサイトでの動作** 下拉框改为 **表示しない** 或 **選択したらアイコンを表示**；也可用 **このサイトの自動表示** 单独关闭或恢复当前网站。关闭全站显示不撤销浏览器授予的网站访问权限，如需限制权限，请在浏览器的扩展管理中操作。日文选区显示离线分词及日语词条入口；英文选区保留英文原文并可用英文反查日语词典。日英混合选区保留原文，日文部分可加注假名。
2. 划词卡片使用 Fudoki 的离线分词，词块之间由一个半角空格隔开。默认 10 pt、显示假名。扩展菜单里的 **表示設定** 可开关 **ふりがな**、**ローマ字**，并在 8–24 pt 之间调整字号；开启时假名和罗马音显示在对应词块上方。日语词块始终可点击查词；英文选区打开卡片时会自动显示离线英文词典结果，每条释义保持单行紧凑排版。卡片内操作均为圆形小图标：左上翻译、右上文章列表 / 收藏 / 关闭，词条详情内为返回、发音、词典图标。星标点击后会变为黄色并保存收藏，不再显示文字提示。只有启用对应方向并手动点击翻译按钮，原文下方才会显示短语译文。日语原文和译文各有一个复制按钮：复制日语时，假名以半角括号跟在词语后（已在括号内的词不会重复加注），段落换行保留；复制译文时只写入译文本身，不含“オフライン翻訳”这类标题。
   - **詳しい分かち書き**默认关闭。开启后，日语词块按词性显示实色背景和白字；点击任一日语词块可查看词性细分、原形、活用、假名、罗马字、中英文离线释义和例句。关闭该开关时词块仍可点击查词，也可直接打开完整词条搜索。使用系统已安装的本地日语语音时，可在详情里听单词发音。关闭后恢复原来的卡片和各项显示偏好。
3. 卡片右上角的笔记本打开文章列表，不会保存选区；星标把选区加入收藏并直接打开该文章；叉号关闭卡片。文章保留网页标题、原选区的文本和来源链接，不会写入为展示而加的空格或注音。卡片不读取输入框，首版不处理嵌入框架或浏览器内部页。
4. 点击扩展图标，从最近保存进入文章，或打开完整文章库。旧网站的文章不会自动共享：先在网站设置导出 JSON，再从扩展文章库的设置导入。导入前应先备份已有文章。
5. 点击 **GitHub 双方向同期**。默认使用 [`iamcheyan/fudoki-data`](https://github.com/iamcheyan/fudoki-data)，也可改用自己有写入权限的仓库。创建仅授权给该仓库、具有 **Contents: Read and write** 的 fine-grained token。在各浏览器或设备填写同一仓库和同步口令，然后 **同期内容を確認 → 同期する**。

同步涵盖文章（含收藏与来源链接）及常用阅读偏好；不含示例、锁定文章、网站授权与设备专用语音。私有数据在浏览器中以 AES-256-GCM 加密，公开仓库仍可看到提交历史和文件大小。令牌和口令不持久化。请保存高强度随机口令，丢失后无法恢复密文。

两台设备基于上次同步合并。双方修改同一篇文章时会保留冲突副本；编辑与删除撞上时保留编辑；偏好冲突保留发起同步的设备设置。手动双向同步后，已打开的文章库请刷新以应用偏好。旧的私有仓库备份入口仍保留。

### 手机阅读与手动同步

扩展现在仅在确认后同步，旧自动上传模块不再进入构建。网页可从用户中心或工作区设置打开 `sync.html`，与扩展使用同一个仓库和同步口令。不需要 Google 登录；登录也不会触发同步。

原 [只读手机文章库](https://iamcheyan.com/fudoki-data/) 可用同一口令读取手动同步后发布的密文。它不要求安装扩展或输入 GitHub 令牌。点 **記事を更新** 刷新，GitHub 缓存可能带来延迟。

手机阅读页解锁后打开 Fudoki 的只读文章库，沿用原有的分词、词典、阅读模式和朗读界面。朗读使用设备浏览器提供的日语语音。解密后的文章只留在页面内存中；关闭或锁定页面后需要重新解锁。

`node tools/build-mobile-reader.mjs` 生成 `dist/mobile-reader/`，将其中 `index.html` 和 `reader/` 部署到数据仓库的 GitHub Pages。词库随站点部署，按需下载。文章更新只上传密文，不需要重建 HTML。

假名分词和文章库资源都随包安装，不用访问线上 Fudoki。

## 外部词典与翻译

划词卡顶栏的「外部辞書・翻訳」按钮会展开四个来源：[必应词典、必应翻译、有道词典、有道翻译](https://github.com/crimx/ext-saladict/tree/1673df15690842847f4c5369f8113f26d4aa2604/src/components/dictionaries)。外部来源菜单仍通过新标签打开服务官网。另可在 **表示設定 → 有道 · オンライン英中辞書** 中开启卡内有道结果（默认关闭，无需 API Key）。打开划词卡时，单词和短语显示有道英中词典，英文句子自动译成简体中文；有道译文、释义和离线词典分组可折叠。

- 两个词典把选区带到查询页，最多 80 个 UTF-16 代码单元，适合单词和短语。
- 必应翻译在官网预填选区，最多 1,000 个 UTF-16 代码单元；中文选区默认译成英文，其他选区默认译成简体中文，均可在官网调整。
- 有道翻译官网未验证可预填；入口只打开首页，不传选区。请先复制选区，再到官网粘贴。

未开启卡内有道时，划词、展开菜单和离线查词不会联网；只有手动点选来源才打开新标签。开启后，打开卡片会把选中的英文（最多 500 个 UTF-16 代码单元）发给有道，不发送网页地址或整页内容；Firefox 会另外请求相应的数据权限。卡内结果依赖有道公开网页服务，网络失败时仍可用离线词典。请勿选中敏感文本。

## 离线翻译与查词

划词卡在「表示設定」中按方向开启中、英、日六向中的任意方向，默认全关。卡片仅用短语表，不再调用 Google 翻译。要处理词表外的句子，可将选区保存到扩展文章工作区，并使用含 Bergamot 的构建：`python3 tools/install-bergamot-assets.py && npm run package:extension -- --with-models`。模型约 121 MiB，MPL-2.0；不带参数仍可构建轻量版。翻译不发送选区，原有词典功能不受影响。

## 离线词典

点扩展图标 → **オフライン辞書を開く**。搜索结果可以加入单词本；单词本保存在本机，可以添加笔记和标签、按到期时间复习，并导入/导出 JSON。PWA 页面中的词条详情也能保存到同一站点的单词本。输入日语原词或假名可以查中文、英文释义；输入中文或英文可以反查日语词条，再查看同一词条的另一种释义。支持选择搜索语言、前缀查询、常用词优先、读音、别写、词性、分义项显示和带来源的例句。它是以日语为中心的词典，不是独立的中英词典或整句翻译器。

词库随安装包提供，第一次查词也不用联网。首次**构建**需要联网拉取固定版本并核验 SHA-256，缓存到 `dist/dict-sources/` 后可离线重建；安装包约 61 MiB。来源、选型与许可见 [词库说明](offline-dictionary.md)。

## 检查

- `npm run package:extension && node --test tools/test-extension-packages.mjs tools/test-extension-dictionary.mjs`：验证四个 ZIP，并确认扩展版词典去掉的是无用填充、分词结果不变。
- `node --test tools/test-offline-dictionary.mjs`：在构建后检查词库覆盖、三种语言查询和分页。`node tools/test-offline-dictionary-chromium.mjs` 验证 Chrome 断网时从扩展弹窗打开词典并查词（与下方 Chromium 测试使用相同的 `PLAYWRIGHT_CORE`）。
- `node --test tools/test-extension-sync.mjs`：验证加密、错误口令、密文篡改、双向合并、删除和并发保护。
- `node --test tools/test-extension-backup.mjs`：使用模拟 GitHub 响应验证私有仓库限制、日文备份往返、冲突与合并，不需要凭据。
- `node tools/test-extension-chromium.mjs /path/to/google-chrome chrome`（Edge 用对应可执行文件和 `edge`）：需 `playwright-core`，可用 `PLAYWRIGHT_CORE` 指定模块路径。
- 在 Chromium 测试命令前加 `FUDOKI_BENCHMARK=1`，可测首次出卡、首次注音和重复划词；用 `FUDOKI_EXTENSION_DIR` 指定要对比的解压扩展目录。
- `FUDOKI_DICTIONARY_ONLY=1 node tools/test-extension-firefox.mjs /path/to/geckodriver /path/to/firefox`：用临时配置加载扩展并检查词典入口及中日反查。去掉环境变量会继续测试旧的划词和收藏流程。

浏览器自动化使用预授权 localhost 的临时测试包，以免无界面测试卡在浏览器授权弹窗；实际构建不预授予任何网站权限。


### 单词本与离线复习

在离线词典搜索结果或 Fudoki 文章中的词语详情里，可以把词条加入单词本。每条词语会保存读音、词性、中文和英文释义，并支持添加个人笔记与标签。单词本按复习时间筛选，提供“再来一次／难／会了／简单”的间隔复习评分，并显示待复习、总词数和已掌握数量。单词本在当前浏览器本地保存，可导出或合并导入 JSON；PWA 设置备份与清除缓存都会保留它。

按 **Ctrl+Shift+Y** 可从任意页面直接打开单词本。快捷键可在浏览器的扩展快捷键设置中修改。

离线词典的动词详情还会显示辞书形、礼貌体、ない形、て／た形、可能、受身、使役、使役受身、意向、ば／たら条件和命令形，并用中文说明接续与常见用法。活用分组和て形规则参考日本国际交流基金会《いろどり》语法资料：[第1课て形说明](https://www.irodori.jpf.go.jp/assets/data/elementary01/pdf/Y_L01.pdf)、[总语法索引](https://www.irodori.jpf.go.jp/assets/data/Grammar_all.pdf)。这些资料用于规则核对，应用运行时不联网。
