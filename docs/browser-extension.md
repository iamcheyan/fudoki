# Fudoki 浏览器扩展

## 本地安装

```bash
npm run build:extension                  # Node.js，无需 npm install
npm run package:extension                # 可选：另打三个 ZIP，需要 zip 命令
```

| 浏览器 | 加载本地扩展 |
| --- | --- |
| Chrome | `chrome://extensions` → 开发者模式 → 加载已解压的扩展程序 → `dist/extension-chrome` |
| Edge | `edge://extensions` → 开发人员模式 → 加载解压缩的扩展 → `dist/extension-edge` |
| Firefox | `about:debugging#/runtime/this-firefox` → 临时载入附加组件 → `dist/extension-firefox/manifest.json` |

这些是开发包，不是已签名的商店版。Firefox 临时安装会随浏览器重启移除；重要文章先导出或备份。

## GitHub Actions 发版

推送分支或提交 PR 后，Actions 会运行同步/备份测试，构建三个扩展 ZIP，并在运行详情的 **Artifacts** 提供下载。普通构建不发正式版。

将改动合入主分支后，推送一个新的 `v主版本.次版本.修订号` 标签，例如：

```bash
git tag v0.1.0
git push origin v0.1.0
```

标签会设置三个包的 manifest 版本。测试和 ZIP 校验通过后，Actions 会将三个 ZIP 与 `SHA256SUMS.txt` 发布到 [GitHub Releases](https://github.com/iamcheyan/fudoki/releases)。这些是未签名的开发安装包，不会自动上架浏览器商店。

## 使用

1. 在普通网页选中一段日文，右键选 **Fudoki：显示日语假名**。若想自动显示，在该网页打开扩展图标，点击 **在当前网站开启自动弹卡**。扩展不会默认获得所有网页访问权限；可在同一入口关闭自动弹卡。
2. 在假名卡片点击保存。文章保留网页标题、原选区和来源链接。卡片不读取输入框，首版不处理嵌入框架或浏览器内部页。
3. 点击扩展图标，从最近保存进入文章，或打开完整文章库。旧网站的文章不会自动共享：先在网站设置导出 JSON，再从扩展文章库的设置导入。导入前应先备份已有文章。
4. 点击 **GitHub 双向同步**。默认使用 [`iamcheyan/fudoki-data`](https://github.com/iamcheyan/fudoki-data)，也可改用自己有写入权限的仓库。创建仅授权给该仓库、具有 **Contents: Read and write** 的 fine-grained token。在各浏览器或设备填写同一仓库和同步口令，然后 **预览同步 → 确认同步**。

同步涵盖文章（含收藏与来源链接）及常用阅读偏好；不含示例、锁定文章、网站授权与设备专用语音。私有数据在浏览器中以 AES-256-GCM 加密，公开仓库仍可看到提交历史和文件大小。令牌和口令不持久化。请保存高强度随机口令，丢失后无法恢复密文。

两台设备基于上次同步合并。双方修改同一篇文章时会保留冲突副本；编辑与删除撞上时保留编辑；偏好冲突保留发起同步的设备设置。手动双向同步后，已打开的文章库请刷新以应用偏好。旧的私有仓库备份入口仍保留。

### 手机阅读与自动上传

1. 在扩展的同步页面填写默认仓库、令牌和共享口令，点击 **开启自动上传**。保存文章后扩展会在约 30 秒后开始上传，多个改动会合并处理。不需要每篇点一次同步。
2. 手机打开 [Fudoki 文章库](https://iamcheyan.com/fudoki-data/)，用同一口令解锁。手机不用安装扩展，也不用输入 GitHub 令牌。若页面已经开着，点 **刷新文章** 获取更新；GitHub 缓存可能带来延迟。
3. 自动上传只处理文章，不处理阅读偏好。令牌与口令仅存于浏览器的扩展会话，退出浏览器或重新加载扩展后需再次开启；文章依然留在本地。可以随时关闭自动上传。

手机阅读页解锁后打开 Fudoki 的只读文章库，沿用原有的分词、词典、阅读模式和朗读界面。朗读使用设备浏览器提供的日语语音。解密后的文章只留在页面内存中；关闭或锁定页面后需要重新解锁。

`node tools/build-mobile-reader.mjs` 生成 `dist/mobile-reader/`，将其中 `index.html` 和 `reader/` 部署到数据仓库的 GitHub Pages。词库随站点部署，按需下载。文章更新只上传密文，不需要重建 HTML。

假名分词和文章库资源都随包安装，不用访问线上 Fudoki。

## 检查

- `node --test tools/test-extension-sync.mjs`：验证加密、错误口令、密文篡改、双向合并、删除和并发保护。
- `node --test tools/test-extension-backup.mjs`：使用模拟 GitHub 响应验证私有仓库限制、日文备份往返、冲突与合并，不需要凭据。
- `node tools/test-extension-chromium.mjs /path/to/google-chrome chrome`（Edge 用对应可执行文件和 `edge`）：需 `playwright-core`，可用 `PLAYWRIGHT_CORE` 指定模块路径。
- `node tools/test-extension-firefox.mjs /path/to/geckodriver /path/to/firefox`：用临时配置加载扩展。

浏览器自动化使用预授权 localhost 的临时测试包，以免无界面测试卡在浏览器授权弹窗；实际构建不预授予任何网站权限。
