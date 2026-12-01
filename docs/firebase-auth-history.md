# Google 登录：历史实现与本次复用边界

**结论：复用旧 Firebase Google 弹窗和「登录失败也能进工作区」的设计，不恢复旧登录门禁或 Firestore 同步。** `65fd1be:login.html` 用 Firebase SDK 12.4.0 的 `getAuth`、`GoogleAuthProvider`、`signInWithPopup` 与 `onAuthStateChanged`；它把访客按钮绑定在独立脚本里，8 秒未就绪或初始化失败即显示降级提示。同期 `index.html` 除访客标记外默认拦截匿名进入，成功登录后可自动调用同步。`2e769d6` 是明确的产品本地化取舍（见该提交的 `REPORT.md` 与 `docs/FUDOKI_LOCAL_REDESIGN_GOAL.md`），不是更换 OAuth 提供商：整页移除 `login.html`，删去 `index.html` 的 Firebase Auth/Firestore 脚本、`static/main-js.js` 的 `initUserProfile`、`performDataSync`、按文章时间戳合并的 Firestore 文档/删除墓碑，以及相关备份字段（v2→v3）；PWA 清单也同步清理。`static/libs/dict/dictionary-service.js` 的 `65fd1be` 改动是词典加载和查询索引，`2e769d6` 未改该文件。

| 提交 | 证据与取舍 |
|---|---|
| `d549a19` | 本仓库实际哈希（`d449a19` 不存在）。`login.html`、`index.html`、`static/main-js.js` 引入 Firebase 登录、用户菜单、同步等入口。只参考账号入口，不恢复全局 Firebase 对象或直接上传。 |
| `1ef139c` | `login.html`、`index.html`、`CLEAR_CACHE.md` 将 URL 清缓存与登出串联，并保留文档与活动 ID。本次退出只结束账号会话，不清数据或 PWA 缓存。 |
| `802f671` | `index.html`、`login.html`、`static/main-js.js` 调整登出的调用与跳转，并改善登录页手机适配。继续检查窄屏布局，不复制跨页全局登出函数。 |
| `77b2055` | `login.html`、`index.html`、`static/main-js.js` 用会话标记防止登出后被原登录监听器自动送回，并将确认/反馈移入页面。本次无匿名门禁，用当前标签页的 Firebase 会话及内联状态，不靠缓存清理来改变登录状态。 |

在 `76e1ac9` 的 `login.html`、`account.html`、`static/account.mjs` 基础上，仅补回旧版的可靠降级：访客入口是普通链接，不依赖本地模块；只有明确发起登录或恢复已有标签页会话时才加载 Firebase，配置请求、SDK 导入和会话初始化都有统一超时。登录弹窗等待用户操作的时间不计入加载超时。不恢复 Analytics、不自动同步文章；加密 GitHub 同步独立手动确认。

部署时从 Firebase 控制台「项目设置 → 常规 → 你的应用 → Web 应用 → SDK 设置与配置」获取 Web 配置，按 `firebase-auth-config.json.example` 提供站点同源的 `firebase-auth-config.json`。示例只用占位符，不复写历史值；Google provider 及授权域名在 Authentication 设置里确认。静态站不应包含 OAuth 客户端密钥、访问令牌或同步口令。
