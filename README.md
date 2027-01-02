# 分子斗场 · 有机化学实验室

一款以有机化学为主题的网页游戏：用原子与官能团积木搭建分子、沿键线式碳链闯关、在俯视斗场中投掷试剂弹药并利用温度与工具改写对手的分子结构。

项目为纯前端静态站点（HTML + CSS + 原生 JS），无需构建步骤；化学结构解析由本地 [OpenChemLib](https://github.com/cheminfo/openchemlib-js) 完成，命名以 [PubChem PUG REST API](https://pubchemdocs.ncbi.nlm.nih.gov/pug-rest) 的 IUPAC 名为权威来源，AI 仅作翻译与兜底。

**在线体验**：<https://chemgame.pages.dev>（Cloudflare Pages 部署）

---

## 目录结构

```
.
├── index.html / index.js      实验室主页：存档槽、出战分子、分子库、外部数据源设置
├── assemble.html / assemble.js 分子组装：积木编辑器 + OpenChemLib 编辑器
├── build.html / build.js       碳链构建：从碳骨架出发做取代、插入醚氧
├── stages.html / stages.js     碳链远征：键线式选关地图 + 支线随机挑战
├── fight.html / fight.js       俯视斗场：实时战斗与反应判定
├── shop.html / shop.js         研究商店：弹药、工具、积木包、弹槽与工具槽
├── chem-core.js                化学核心：SMILES 解析、分子式、官能团、命名、SVG
├── game.js                     游戏核心：数据模型、存档、反应判定、命名管线
├── styles.css                  全局样式
├── start.ps1                   Windows 本地服务器（可选 AI 代理）
├── _worker.js                  Cloudflare Pages 函数（/api/chat 代理）
└── openchemlib/
    └── openchemlib_full.js     OpenChemLib 8.9 本地完整构建（已内置）
```

> **重要**：所有页面都会加载 `openchemlib/openchemlib_full.js`（OpenChemLib 8.9 浏览器完整构建，约 3.1 MB）。该文件已随项目内置，部署时请一并上传；缺失会导致 SMILES 解析、命名、搜索、SVG 渲染全部不可用。

---

## 快速开始

### Windows 本地运行（推荐）

```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

脚本会：

1. 从 8787 起自动寻找空闲端口并启动本地静态服务器；
2. 询问智谱 API Key（可留空，直接回车则跳过，全部功能回退本地化学引擎）；
3. 自动用 Edge 或默认浏览器打开 `http://127.0.0.1:<端口>/index.html`。

保持窗口开启，按 `Ctrl+C` 停止服务。

### 任意静态服务器

```bash
python3 -m http.server 8080
# 浏览器打开 http://127.0.0.1:8080/index.html
```

这种方式没有 `/api/chat` 代理，AI 请求会失败并自动回退本地引擎，不影响核心玩法。

### Cloudflare Pages 部署（当前线上：chemgame.pages.dev）

项目已部署在 [chemgame.pages.dev](https://chemgame.pages.dev)。更新版本时，将全部文件（含 `openchemlib/`）重新上传或推送到 Pages 项目即可；`_worker.js` 会接管 `/api/chat`（转发到智谱开放平台）与 `/api/pubchem`（白名单转发 PubChem PUG REST，作为浏览器直连失败时的同源兜底）。需在 Pages 环境变量中配置：

| 变量 | 说明 |
| --- | --- |
| `ZHIPU_API_KEY` | 智谱 API Key，用于 `/api/chat` 转发 |

其余静态请求由 `env.ASSETS.fetch(request)` 处理。部署后若页面仍是旧行为，先硬刷新（`Ctrl+F5`）排除浏览器缓存；命名缓存键升级到 `chemgame.iupacTranslation.v4` 会自动作废旧名称缓存。

---

## 玩法概览

| 页面 | 入口 | 说明 |
| --- | --- | --- |
| 实验室 `index.html` | 导航「实验室」 | 管理存档槽与玩家名，查看当前出战分子、研究经费与分子库 |
| 组装 `assemble.html` | 导航「组装」 | 积木编辑器（拖入原子/官能团并连键）与 OpenChemLib 编辑器双模式，支持按 SMILES / IUPAC / 中文系统名 / 分子式搜索并载入化合物，实时预览结构、命名与性质 |
| 碳链构建 `build.html` | 导航「碳链构建」 | 先选碳骨架，再用已拥有的官能团取代氢或在 C–C 间插入醚氧 |
| 研究商店 `shop.html` | 导航「商店」 | 购买弹药、工具、积木包，配置 3 个弹药槽（`1/2/3`）与 4 个工具槽（`Q/E/R/F`） |
| 碳链远征 `stages.html` | 导航「闯关」 | 键线式碳链地图，12 个碳节点对应 12 个主线关卡，O/N/Cl/S/F 支链为随机事件 |
| 俯视斗场 `fight.html` | 从地图或实验室进入 | 实时战斗，命中后按温度与反应物判定产物并替换目标分子 |

### 主线关卡

12 关由浅入深：乙烷 → 乙醇 → 乙烯 → 乙醛 → 丙酸 → 苯（Boss）→ 氯苯 → 硝基苯 → 苯胺 → 乙酸乙酯 → 2-羟基丙酸 → 1,3,5-三嗪-2,4,6-三胺（Boss）。通关获得研究经费与星级，并解锁下一关。

### 支线试炼

`stages.html` 底部提供独立于主线的「支线试炼 · 随机复杂分子」，也可从 `fight.html` 的准备页进入 `fight.html?stage=random`。随机挑战不写入主线星级，战绩单独记录在存档的 `randomChallengeStats` 中。

### 战斗机制要点

- **局部温度网格**：战场按 10×6 网格维护温度，各区域可不同；未使用道具时温度按 `T += (25 - T) × 0.14 × dt` 逐渐回到室温 25°C。
- **温度道具**：加热类立即取「场上温度与道具温度」的较大值，冷却类取较小值。
- **混合弹**：弹槽可勾选多个成分合成一枚子弹，命中后调用 `judgeReactionMulti()` 同时作为反应物参与判定，产物碳数上限按「目标 + 全部反应物」计算。
- **工具**：一次性购买、永久解锁，旧存档中数量大于 1 的库存会自动归一化为 1。
- **产物替换**：反应或热裂解产生稳定有机产物时，目标分子会被替换为 OCL 规范化后的新分子，并显示变更提示。

---

## 化合物搜索（组装页）

组装页顶部提供搜索面板，输入后点击「搜索」或按回车，结果卡片显示键线式缩略图、中文名 / 英文 IUPAC 名、分子式、SMILES、来源与 CID，点击卡片或「载入」即把结构写入当前编辑器（OpenChemLib 或积木）并自动分析：

| 输入类型 | 示例 | 处理方式 |
| --- | --- | --- |
| SMILES | `CCO`、`CC(=O)O`、`c1ccccc1` | 本地 OpenChemLib 解析并规范化，本地精确表 / 命名管线给出中英文名；缺名或本地命名较粗时向 PubChem 取权威 IUPAC 名并映射中文 |
| 英文 IUPAC / 俗名 | `cyclohexanol`、`ethanoic acid`、`benzol` | 先查本地精确表；未命中则 PubChem `compound/name` 查询，并用本地规则把英文 IUPAC 名翻译为中文系统名（缺译名时批量请 AI 翻译并校验） |
| 中文系统名 | `乙醇`、`环己醇`、`2-甲基丙酸`、`3-甲基丁-2-酮`、`(4,6-二氨基-1,3,5-三嗪-2-基)脲` | 本地精确表精确匹配；未收录时由 `ChemCore.parseChineseSystematicName()` 按中文系统命名规则离线解析为 SMILES（支持烷/烯/炔、环烷、苯系、醇/醛/酮/酸/酯/醚/胺/酰胺/腈、卤代/硝基/氨基/羟基/烷氧基等取代基与位次、邻/间/对）；仍无法解析时由 AI 给出结构并经 OpenChemLib 严格校验 |
| 分子式 | `C4H10O`、`C6H6`、`C4H7N7O` | 本地精确表同分子式条目 + PubChem `fastformula` 前 60 个候选（批量取属性、过滤盐/水合物、自由基/离子/金属、氘代与同位素标记、无机物，按结构去重），最多展示 30 个常见同分异构体；缺中文名的结果先由本地规则翻译，剩余条目单次批量请 AI 翻译并逐条校验 |

实现要点：

- 搜索核心为 `game.js` 的 `searchCompounds(query)`，返回 `{ ok, type, query, results, message }`；`type` 为 `smiles` / `name` / `formula` / `empty`；
- 中文系统名解析：`chem-core.js` 的 `parseChineseSystematicName(name)` → SMILES（离线、确定性）；英文 IUPAC 名翻译：`translateEnglishIupacToChinese(name, formula)`（离线规则翻译，覆盖常见烷/烯/炔/环烷/苯系/醇/醛/酮/酸/酯/醚/胺/酰胺/腈/卤代物等）；
- 名称解析兜底：本地规则与 PubChem 均未命中时，`resolveCompoundByNameWithAI()` 请 AI 返回 SMILES，经 OpenChemLib 校验（含碳有机物、电中性、非自由基、分子量 ≤ 1000）后采用；批量译名由 `translateIupacNamesBatchWithAI()` 单次请求完成；
- 请求复用 PubChem 串行限流队列（最小间隔 320 ms）、4.5 秒超时、30 秒失败冷却与代理回退策略，网络不可用时分子式查询退化为仅显示本地已收录的同分异构体；
- 搜索缓存写入 `localStorage` 的 `chemgame.compoundSearch.v3`（24 小时、最多 40 条，网络失败的部分结果不缓存）；命中缓存时若仍有缺中文名的结果会自动补译；
- 分子式结果会过滤不含碳的无机物、相对分子质量超过 1000 的结构、SMILES 含 `.` 的多组分盐/水合物、含未成对电子的自由基、带净电荷的离子、含金属原子的结构，以及氘代/同位素标记条目，并按 canonical SMILES 与中英文系统名双重去重。

## 组装材料与购买引导（组装页 / 商店）

**原子免费无限使用；官能团积木保持购买制库存。**

- **原子无限**：组装页的 9 种原子积木（C/N/O/S/P/F/Cl/Br/I）均可无限次拖入、复制，不扣费、无储备上限；氢按剩余价自动补全；旧存档残留的原子储备字段在迁移时自动清理；
- **官能团积木购买制（不变）**：羟基/羧基等积木仍需在商店购买获得（氟/氯/溴/碘取代基免费无限），库存用完时拒绝继续放置，并弹确认框询问「是否立刻前往商店购买」，确认即跳转商店；
- **拼装草稿持久化**：拼装草稿（画布积木 / OpenChemLib 结构）按存档槽自动持久化到 localStorage（`chemgame.assembleDraft.<slotId>`），跳商店、刷新页面后返回组装页自动恢复，不会丢失拼好的结构；分子保存成功后草稿清除；
- **导入校验**：搜索结果载入前用 `checkImportRequirements(smiles)` 预检结构合法性（无机物 / 自由基 / 离子 / 金属 / 不含碳拒绝），材料不再限制导入；
- 组装页顶栏实时显示研究经费余额（用于官能团积木、弹药与工具购买）。

---

## 化学引擎与命名流程

`chem-core.js` 暴露 `window.ChemCore`，`game.js` 暴露 `window.ChemGame`。

命名策略以 **PubChem PUG REST API** 为主来源，OpenChemLib 负责本地结构解析与回退：

1. **结构解析（OpenChemLib）**：`ChemCore.analyzeSmiles()` 给出 canonical SMILES、分子式、环系与官能团；
2. **PubChem PUG REST 查询**：`game.js` 的 `lookupPubChemNaming()` 依次请求
   - `GET /rest/pug/compound/smiles/{编码后的 SMILES}/property/IUPACName,MolecularFormula,ConnectivitySMILES,Title/JSON`
   - 需要中文名时再请求 `GET /rest/pug/compound/cid/{CID}/synonyms/JSON`
   - 校验返回的 `MolecularFormula` 与本地 OCL 分子式一致，并用 OCL 重新解析 `ConnectivitySMILES` 确认与本地 canonical SMILES 相同，避免 PubChem 模糊匹配返回同分异构体；
3. **中文系统名来源**（按优先级）：
   - 本地精确表映射（`ChemCore.findChineseNameByIupac()` / `nameWithOpenChemLib()` 的 exact 项）；
   - 三嗪衍生物结构识别（`ChemCore.detectTriazineDerivative()`）：按 OCL 分子图识别 1,3,5-三嗪环（3C+3N 六元环）与环外 N 取代基，覆盖芳香、Kekulé、互变异构等不同画法，确定性给出胍/脒/脲基三嗪及三聚氰胺的名称；
   - PubChem 中文同义词（`pickPubChemChineseName()` 过滤俗名、试剂/溶液等杂项，并通过 `validateChineseNameFormula()`）；本地精确表覆盖常见三嗪/脲/胍/脒衍生物，可零延迟映射英文 IUPAC 名；
   - LLM 翻译：以 PubChem `IUPACName` 为唯一翻译依据，禁止重新猜测结构；
   - OpenChemLib 本地确定性命名 `deriveSystematicName()`；
4. **回退**：PubChem 未收录（404）、请求失败、超时或校验不通过时，整体回退 OpenChemLib 命名管线（`nameWithOpenChemLib()` → 本地缓存 → LLM → 本地规则）。

实现细节：

- **限流**：请求经串行队列（`pubchemEnqueue`），最小间隔 320 ms，符合 PubChem 每秒不超过 5 次请求的建议；
- **超时与冷却**：单次请求 4.5 秒（同义词 3.5 秒）超时；连续失败后进入 30 秒冷却，期间自动切换 CACTUS 备用源，避免界面卡顿；
- **缓存**：结果写入 `localStorage` 的 `chemgame.pubchemNames.v2`（命中缓存 30 天，404 负缓存 1 天），同一结构不会重复请求；命中时还会校验英文 IUPAC 名与分子式的逻辑一致性（如三嗪三胺英文名不得用于 C4H8N8）；`ChemGame.clearPubChemCache()` 可清空；
- **代理**：请求尝试顺序为「配置的外部数据代理 `API_BASE_URL`（若已设置）→ 直连 `pubchem.ncbi.nlm.nih.gov` → 同源 `/api/pubchem`（线上 Cloudflare Pages，由 `_worker.js` 转发，仅白名单允许 PubChem `/rest/pug/` 路径）」；未配置代理时直接请求 PubChem（PUG REST 支持跨域 GET）；
- **CACTUS 备用源**：PubChem 请求失败（HTTP 503/限流/网络不稳）或处于冷却期时，自动切换 NCI/CADD CACTUS Chemical Identifier Resolver（`https://cactus.nci.nih.gov/chemical/structure/{id}/{op}`，支持 `iupac_name` / `formula` / `smiles` / `names`）：命名路径按 SMILES 取英文 IUPAC 名并用 `formula` 校验结构一致；名称搜索路径把名称解析为 SMILES 后走本地 OCL 过滤与命名链（结果来源标记 `CACTUS`，同样支持外部代理与同源 `/api/cactus` 白名单代理）。CACTUS 无中文数据，中文名由本地规则 / 英文翻译规则 / AI 批量翻译生成；分子式列举同分异构体（`fastformula`）为 PubChem 独有能力，不可用时仍回退本地已收录条目；
- **战斗产物**：`buildReactionProduct()` 在 OCL 规范化后用 `enrichProductWithPubChem()` 覆盖 `iupacName` / `systematicName`，`namingSource` 标记为 `PubChem`、`CACTUS` 或 `OpenChemLib`；
- **SMILES 词法预检与修复**：`ChemCore.validateSmilesSyntax()` 在渲染/分析前做纯字符串词法检查（裸原子仅允许 B/C/N/O/P/S/F/Cl/Br/I 与芳香小写元素，H 只能出现在 `[ ]` 内），拦截 LLM 把结构简式片段（如 `C6H5`、`CH3`）混入 SMILES 的非法串；`repairCondensedTokensInSmiles()` 会把常见混入 token 修复为合法片段（`C6H5` → 自动避让环号的苯环、`COOH` → `C(=O)O`、`CH3/CH2` → `C`、`OH` → `O`、`NH2` → `N`），并闭合 AI 漏写的悬空环号；修复串仍须通过 OCL 解析与分子式匹配才被采用，无法解析的产物会丢弃非法 `smiles` 并回退结构简式展示，不再出现 OCL `unknown element label` / `dangling ring closure` 报错刷屏。

关键约束：

- 含环/芳香骨架不会按总碳数套用链状后缀（避免苄胺 → 庚胺、甲基环戊烷 → 环己烷、胍基三聚氰胺 → 饱和氮杂环等错名）；
- 链状推导必须通过元素守卫（分子式中的杂原子与名称官能团匹配），无法确定时返回空串交由 LLM，绝不回退成错误的「X烷」；
- `validateChineseNameFormula()` 校验中文名与分子式的杂原子种类、饱和度与三嗪取代基逻辑，作为命名入口与产物校验的终检（「脲」视为含氧官能团，硫脲/硒脲除外；「胍」「脒」不含氧；「三嗪-2,4,6-三胺/三氨基」仅允许 C3H6N6，C4H8N8 必须体现胍基、C4H7N7O 必须体现脲基、甲/乙/丙脒基三嗪必须体现脒基）；
- `formulaFromSmiles()`、`condensedToSmiles()`、`findSmilesByName()` 用于结构简式/名称反查，所有产物最终交由 OCL 重新解析校验。

### 离线与无 API Key 时的降级

未配置智谱 Key 时，`callAI()` 抛错会被捕获，反应判定与命名自动使用本地引擎：`judgeReactionMulti()`、`judgePyrolysis()`、`buildReactionProduct()`、`deriveSystematicName()` 等。网络不可用或 PubChem 请求失败时，命名同样回退 OpenChemLib 本地结果，游戏可离线完整运行（随机挑战使用本地复杂分子生成器）。

---

## 数据与存档

- 存档、分子库、经费、关卡星级、工具与弹药库存、弹槽/工具槽配置均保存在浏览器 `localStorage`（多存档槽）；
- PubChem 命名缓存键：`chemgame.pubchemNames.v2`；LLM 翻译缓存键：`chemgame.iupacTranslation.v4`；化合物搜索缓存键：`chemgame.compoundSearch.v3`（24 小时）；`ChemGame.clearNamingCache()` 可一键清空全部命名/搜索缓存（含历史版本键）；
- 外部化学数据代理为可选项，在实验室页面填写代理地址（需接受 `?url=编码后的目标地址`）；PubChem 命名默认直连，代理仅作为可选中转。

---

## 常见问题

**页面提示找不到 OpenChemLib / 命名异常？**
确认 `openchemlib/openchemlib_full.js` 存在且能正常加载；修改代码后请硬刷新（`Ctrl+F5`）避免浏览器缓存旧脚本。

**之前保存的分子名称是错的？**
命名规则升级后旧缓存会自动失效（页面加载时清理 v1–v3 翻译缓存、v1 PubChem 缓存与 v1 搜索缓存；当前使用 `iupacTranslation.v4` / `pubchemNames.v2` / `compoundSearch.v3`）。若分子已存入分子库，请删除该条旧记录并重新分析保存；也可在控制台执行 `ChemGame.clearNamingCache()` 一键清空全部命名缓存后重试。

**PubChem 查询失败或很慢？**
PubChem PUG REST 有速率限制且国内访问可能不稳定。实现已做 320 ms 串行限流、4.5 秒超时与 30 秒失败冷却，失败后自动回退 OpenChemLib 本地命名，不影响游戏进行；如需稳定访问，可在实验室页面配置外部数据代理 `API_BASE_URL`。

**缩放比例非 100% 时编辑器按钮点不准？**
`assemble.js` 在创建 OCL 编辑器时会临时锁定 `devicePixelRatio = 1` 再恢复，避免 canvas 工具栏热区偏移；若仍异常，请确认浏览器缩放为 100%。

**战斗里反应发生了但分子没变？**
当前版本产物替换不再依赖 LLM 与 `inferMolecule`，而是走 `buildReactionProduct()` 的 OCL 管线并必定替换；若仍复现，请检查控制台是否报「产物化学式无效」等错误。

---

## 技术栈

- 原生 HTML / CSS / JavaScript（无框架、无打包）
- [OpenChemLib 8.9](https://github.com/cheminfo/openchemlib-js)：SMILES 解析、分子式、官能团识别、SVG 渲染、结构编辑器
- [PubChem PUG REST API](https://pubchemdocs.ncbi.nlm.nih.gov/pug-rest)：IUPAC 命名、分子式与结构校验、中文同义词
- 智谱 GLM（经 `/api/chat` 代理）：命名翻译、随机挑战生成（可选）

## 更新摘要

- 命名策略改为 PubChem PUG REST 优先：以 IUPACName 为权威英文名，中文名按「本地精确表 → PubChem 中文同义词 → LLM 翻译 → OpenChemLib 本地推导」生成，PubChem 不可用时整体回退 OCL；带限流队列、超时冷却与 localStorage 缓存；
- 修复 OpenChemLib 编辑器的 `unload` 权限策略违规（垫片转为 `pagehide`）与高 DPI 下点击偏移；
- 修复乙腈、环庚烷、苯甲胺、甲基环戊烷、胍基三聚氰胺、乙酰胺等错名，加入分子式一致性终检；
- 新增键线式碳链选关界面与主线外的随机复杂分子支线；
- 工具改为一次性永久解锁；
- 战斗改为局部温度网格、室温回归、温度道具取极值、多反应物混合弹；
- 修复反应/热裂解产物不替换、键线式显示过小不清晰的问题。
