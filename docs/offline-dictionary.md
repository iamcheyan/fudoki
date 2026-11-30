# Fudoki 离线日语词典：词库选型与许可

词典以日语词条为中心：日文（原词、平假名或片假名）查中英文释义；简体中文和英文可反查日语词条，再查看该词条的其他语言释义。不生成新释义，也不会把中英文释义按义项序号强行对齐。反查搜的是词或词组，不是中英直译或整句翻译。

## 选型

| 候选 | 评估及选择 |
| --- | --- |
| [JMdict / EDRDG](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project)；[jmdict-simplified 的英文 JSON](https://github.com/scriptin/jmdict-simplified/releases/tag/3.6.2%2B20261123231529) | 选用。保留官方英文释义、日语词形和读音、词性、用法标签及表记限制；版本固定为 2026-11-23 的英文快照。数据按 [EDRDG 的 CC BY-SA 4.0 许可](https://www.edrdg.org/edrdg/licence.html)使用。 |
| [Jitendex 社区中文版](https://github.com/greyindex/jitendex-yomitan-zh/releases/tag/v2026.08.11-zh.4) | 选用。覆盖约 21 万个有中文释义的日语词条，沿用 JMdict ID，便于与英文数据合并。按 [上游署名说明](https://github.com/greyindex/jitendex-yomitan-zh/blob/v2026.08.11-zh.4/NOTICE.md)，它是模型辅助翻译和校订的社区版本，不代表官方，也未全部人工核验。Fudoki 直接使用来源释义，不自行生成翻译。 |
| [MarvNC Yomitan Dictionaries](https://github.com/MarvNC/yomitan-dictionaries) | 用作候选目录，不整包引入。它汇集多个来源，不能仅凭仓库即可确认各词库可再分发；本次只选了可单独追溯许可的数据。 |
| [CJE Dictionary](https://github.com/lingfeishengtian/CJE-Dictionary) | 核对了三语查询、分语言例句与活用的产品方向。未用其应用或词库：应用代码授权不等于可转用其中的第三方词库。 |

MOJi 只作为交互方向参考；未使用其词库、图标或界面素材。

## 数据与构建

- `tools/build-offline-dictionary.py` 固定上游下载地址与 SHA-256。首次构建需要访问 GitHub；已通过校验的原始文件缓存在 `dist/dict-sources/`，词典索引生成在 `dist/dict-data/`。这些生成文件不进 Git。
- 按 JMdict ID 合并日文词头，保留英文和中文各自的义项分组；把 Yomitan 结构化内容转换为纯文本，并合并重复中文义项、建立查询索引。本快照有 219,212 条词头记录，其中 211,082 条有中文释义、219,205 条有英文释义。33,259 是收录的例句记录数（不按原始例句 ID 去重）。
- `npm run package:extension` 把索引和出典页复制进 Chrome、Edge、Firefox、macOS Safari 的扩展包。浏览器本地解压所需分片，不上传查询，也不调用翻译 API。首次安装后的首次查询不需联网。出典页的外链只用于查看来源。
- 日语支持字形及假名归一化查询；中英文反查基于来源释义，英文优先匹配完整释义，再考虑释义中出现的单词。它不保证理解任意长句、繁简字转换或日文动词活用还原。

## 随包署名

JMdict：Electronic Dictionary Research and Development Group。Jitendex：© Stephen Kraus 2023–2026；中文释义和中文例句译文来自上述社区中文版。衍生的词库数据按 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 提供；应用代码和词库数据分别授权。日语原例句来自 [Tatoeba](https://tatoeba.org/)，按 Jitendex 的声明使用 [CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/)；每条例句显示其来源链接。未导入 Jitendex 的图片、样式或词频文件。完整入口：`extension/dictionary-sources.html`。
