# Phase 3：本地同步队列与身份边界

- Google 仍使用旧 Firebase 项目的配置边界（见 [历史核查](firebase-auth-history.md)）。用户中心和访客设置通往同一个同步入口，登录和退出不切换文章库。Firebase 会话只用于身份；GitHub 仓库权限由用户输入的限权 token 决定，两个凭据不交换。
- 网页和扩展各保留一个可取消、可覆盖的待办，字段只有版本、仓库名、创建时间及随机 ID。它可以在断网时保存，刷新或重开后提示待同步；不保存文章快照、口令或 token，不监听恢复联网来自动上传。继续同步需要重新输入凭据、预览当前数据与最新远端并再次确认。失败保留待办；成功才清除本次待办，不清除另一个标签页后来保存的待办。GitHub 只收客户端加密后的文件，仍使用原文件格式、三方基线和 SHA 并发保护。此队列不改变 JSON 备份格式，也不会跨浏览器复制。删除与冲突仍逐篇走原有三方合并：无并发修改的删除传播，删除撞上编辑保留编辑，两端都改则保留冲突副本。
- 在线翻译证据要区分范围：`4b586fb` 的 `extension/background.js` 和 `bc5ae56` 证明旧扩展用 Google Translate，并曾有带权限的自动英译；并不证明本轮允许传原文。历史侧聊的直接用户请求点名参考沙拉查词添加必应、有道翻译/词典，但后续「必应词典还是翻译」未见已确认选项；也未发现相应 Fudoki 的供应商接入配置。现有明确的网页/PWA 答复是首版离线、不发送原文。保留 Bergamot，不试发原文，不擅自配置 API。

## 本地验收

- `node --test tools/test-sync-queue.mjs tools/test-web-sync.mjs tools/test-extension-sync.mjs tools/test-extension-backup.mjs`：21 项通过，覆盖待办元数据、并发保存、加密格式、冲突和删除。
- `node tools/test-web-sync-chromium.mjs`：390px 和 1280px；断网保存、重载及恢复联网不发请求；模拟 GitHub 写入失败保留待办，显式确认成功后只发送密文并清除待办。
- `node tools/test-platform-chromium.mjs --models`：桌面/390px 亮暗主题、模拟 Google 登录后进入同步页、退出后文章和待办仍可用；账号加载降级及断网模型回归通过。
- `node tools/test-wordbook-pwa.mjs`：关闭测试服务后，390px 环境可用离线包启动同步页并保存待办；词典、词本通过。
- `npm run package:extension -- --with-models` 和 `node --test tools/test-extension-packages.mjs`：四包构建并通过检查；`node tools/test-extension-chromium.mjs /usr/bin/google-chrome chrome`：实载 Chrome，断网保存、重载、取消待办不触网。OAuth 与 GitHub 服务均未使用真实账号验证。
