# 离线翻译模型选型

首版采用 **Mozilla Bergamot + 四个方向的量化模型**，不接入在线翻译。网页/PWA 和含模型的扩展文章工作区先匹配本地短语，未命中再用本地模型；划词卡只用短语。中日互译以英语中转，可能累积翻译误差。JMdict 查词独立保留。

| 项目 | 选择 |
|---|---|
| 权重 | `ja→en`、`zh→en` 使用 tiny；`en→ja`、`en→zh` 使用 base-memory |
| 浏览器运行时 | Bergamot `v0.6.0+1de4a085d`，独立 WASM worker |
| 分发大小 | 16 个资源共 127,084,622 bytes（约 121 MiB）；扩展 ZIP 含词典后约 178 MiB |
| 许可证 | 模型与运行时均为 MPL-2.0；源代码、确切来源、哈希和许可证见 [Bergamot 目录说明](../static/libs/bergamot/README.md) |

`python3 tools/install-bergamot-assets.py` 下载并核验大小和 SHA-256；`--check` 不联网。权重不提交到 Git。站点部署时需另外提供这些同源静态资源，`.gz` 原样传输。PWA 设置可显式下载和移除，普通离线包不含权重。`npm run package:extension -- --with-models` 将已验证权重打入扩展；不带参数仍可生成轻量短语版。

`node tools/test-bergamot-chromium.mjs` 在真实 Chromium 中对六个方向做非短语推理，并确认缺失模型报错。模型有约 223 MiB 初始 WASM 堆，因此仅在点击翻译、成功匹配启用方向且短语未命中时启动；不保证低内存设备能够运行，失败不上传原文，也不修改文章。当前语言识别按文字系统推断，纯汉字日文或混合文本可能误判。首版每次最多 4,000 UTF-16 代码单元。

未采用：OPUS-MT 的完整方向集合体积更大；NLLB-200 distilled 600M 的非商业许可证不适合作为默认分发方案。
