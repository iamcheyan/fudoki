# 平台改造：本地验收

工作树 `~/development/fudoki`，分支 `feat/platform-redesign`。工作区干净时执行 `git fetch --prune && git merge --ff-only origin/master`，从 `e3f9d52` 快进至 `54994e2`（8 个提交）；之后仅在功能分支提交。无推送、发版、部署、服务重启或兄弟分支合并。

| 阶段 | 提交与主要文件 | 实际结果 |
|---|---|---|
| 设计 | `59710df`：`docs/PLATFORM_REDESIGN_DESIGN.md` | 翻译分层、官网入口、存储、冲突与隐私；最终取舍列于文档开头 |
| 翻译 | `bf975f0`、`52e2b71`：`static/main-js.js`、`static/js/offline-translation.js`、`static/libs/bergamot/`、`extension/` 的划词翻译和设置 | `python3 tools/install-bergamot-assets.py --check` 验证 16 个文件；`node tools/test-bergamot-chromium.mjs` 在 Chromium 完成六向非短语推理，验证缺失权重报错；无在线翻译回退 |
| 官网 | `9b3903f` 及收尾：`index.html`、`app.html`、`static/landing.*`、`manifest.json` | 官方 GitHub Release API 确认 v0.1.20 四个 ZIP 实际存在。`node tools/test-platform-chromium.mjs --models`：1280×800 和 390×844、明暗主题、无横溢出和重复 ID，显式登录前无第三方请求；模型安装后断网译出词表外句子 |
| 身份与同步 | `76e1ac9`：`login.html`、`account.html`、`static/account.mjs`、`sync.html`、`static/js/web-sync*.mjs`、`extension/sync*` | `node --test tools/test-web-sync.mjs tools/test-extension-sync.mjs tools/test-extension-backup.mjs`：19/19；`node tools/test-web-sync-chromium.mjs`：桌面及 390px、取消无写入、确认仅发送密文；Firebase 模拟会话过登录、刷新、退出 |
| 离线及扩展回归 | `tools/test-wordbook-pwa.mjs`、`tools/build-mobile-reader.mjs`、`tools/test-extension-packages.mjs`、`tools/test-extension-chromium.mjs` | `node tools/test-wordbook-pwa.mjs`：断网词典、词本与文章共享通过；`node tools/build-mobile-reader.mjs` 成功。`npm run package:extension -- --with-models` 构建四种 ZIP，`node --test tools/test-extension-packages.mjs` 4/4；`node tools/test-extension-chromium.mjs /usr/bin/google-chrome chrome` 实载模型包通过，含划词六向短语、词典、收藏及断网模型翻译；390px 暗色也通过。一次并行运行的 CDP 节点解析出错，单独重跑通过。Edge、Firefox、Safari 仅验包，未实载 |

Chromium 脚本需要 `playwright-core`，可用 `PLAYWRIGHT_CORE` 指向其 `index.mjs`；若 `/tmp` 空间不足，可把 `TMPDIR` 指向本仓库下的 `dist/platform-qa-tmp/`。截图存于 `dist/platform-review/`：官网、工作区、登录页的四种宽度/主题组合，以及 390px 断网译文。使用的是合成测试原文，未发给第三方。

## Google 登录历史回归

[旧版实现与复用边界](firebase-auth-history.md)记录了为何不恢复登录门禁和 Firestore 同步。运行 `node tools/test-platform-chromium.mjs`：Chromium 模拟 Firebase 登录、刷新、退出通过；拦截本地账号脚本后仍可点访客链接进入工作区；SDK 导入或账号初始化挂起时，登录在 8 秒后恢复可重试，迟到的导入不会触发弹窗。

## 发布前仍需验证

- 以实际授权域名、历史 Firebase 项目和测试账号完成真实 OAuth 登录。确认站点托管了 `firebase-auth-config.json` 并开启 Google provider；本地配置由 Git 忽略。Google 登录不绑定 GitHub 仓库，也不触发同步。
- GitHub 同步只对模拟 API 执行，未访问或写入用户数据仓库。建议先用专用的私有测试仓库验证两端；同步时关闭其他文章编辑标签。旧设备若无上次同步基线，无法推断过去的删除。
- 部署可选 121 MiB 模型资源需单独准备，同源提供；没有验证真机 iPhone/低内存设备的模型性能。含模型的扩展 ZIP 在本机 `dist/`（约 178 MiB）；官网链接仍显示**已发布的 v0.1.20**，不代表本分支已发布。
