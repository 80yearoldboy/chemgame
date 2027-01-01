# 分子斗场 · 有机化学实验室

一款以有机化学为主题的网页游戏：用原子与官能团积木搭建分子、沿键线式碳链闯关、在俯视斗场中投掷试剂弹药并利用温度与工具改写对手的分子结构。

项目为纯前端静态站点（HTML + CSS + 原生 JS），无需构建步骤；化学结构解析与命名由本地 [OpenChemLib](https://github.com/cheminfo/openchemlib-js) 完成，AI 仅作翻译与兜底。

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
    └── openchemlib_full.js     OpenChemLib 8.9 本地完整构建（需自行放置，见下）
```

> **重要**：所有页面都会加载 `openchemlib/openchemlib_full.js`。请确保该文件位于项目根目录下的 `openchemlib/` 文件夹中（OpenChemLib 8.9 的浏览器完整构建）。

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

项目已部署在 [chemgame.pages.dev](https://chemgame.pages.dev)。更新版本时，将全部文件（含 `openchemlib/`）重新上传或推送到 Pages 项目即可；`_worker.js` 会接管 `/api/chat` 并转发到智谱开放平台。需在 Pages 环境变量中配置：

| 变量 | 说明 |
| --- | --- |
| `ZHIPU_API_KEY` | 智谱 API Key，用于 `/api/chat` 转发 |

其余静态请求由 `env.ASSETS.fetch(request)` 处理。部署后若页面仍是旧行为，先硬刷新（`Ctrl+F5`）排除浏览器缓存；命名缓存键升级到 `chemgame.iupacTranslation.v2` 会自动作废旧名称缓存。

---

## 玩法概览

| 页面 | 入口 | 说明 |
| --- | --- | --- |
| 实验室 `index.html` | 导航「实验室」 | 管理存档槽与玩家名，查看当前出战分子、研究经费与分子库 |
| 组装 `assemble.html` | 导航「组装」 | 积木编辑器（拖入原子/官能团并连键）与 OpenChemLib 编辑器双模式，实时预览结构、命名与性质 |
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

## 化学引擎与命名流程

`chem-core.js` 暴露 `window.ChemCore`，`game.js` 暴露 `window.ChemGame`。

命名优先级（`game.js`）：

1. **OpenChemLib 解析优先**：`ChemCore.nameWithOpenChemLib(info)` 基于 OCL 给出的 canonical SMILES、分子式、环系与官能团，查精确表或做确定性推导，直接得到中文系统名与英文 IUPAC 名；
2. **本地缓存**：`localStorage` 中 `chemgame.iupacTranslation.v2`（版本升级会自动作废旧缓存）；
3. **LLM 翻译兜底**：把 OCL 已确定的骨架信息交给智谱模型翻译，禁止重新猜测结构；
4. **本地兜底**：`deriveSystematicName()` 的严格规则。

关键约束：

- 含环/芳香骨架不会按总碳数套用链状后缀（避免苄胺 → 庚胺、甲基环戊烷 → 环己烷、胍基三聚氰胺 → 饱和氮杂环等错名）；
- 链状推导必须通过元素守卫（分子式中的杂原子与名称官能团匹配），无法确定时返回空串交由 LLM，绝不回退成错误的「X烷」；
- `validateChineseNameFormula()` 校验中文名与分子式的杂原子种类及饱和度，作为命名入口与产物校验的终检；
- `formulaFromSmiles()`、`condensedToSmiles()`、`findSmilesByName()` 用于结构简式/名称反查，所有产物最终交由 OCL 重新解析校验。

### 无 API Key 时的降级

未配置智谱 Key 时，`callAI()` 抛错会被捕获，反应判定与命名自动使用本地引擎：`judgeReactionMulti()`、`judgePyrolysis()`、`buildReactionProduct()`、`deriveSystematicName()` 等，游戏可离线完整运行（随机挑战使用本地复杂分子生成器）。

---

## 数据与存档

- 存档、分子库、经费、关卡星级、工具与弹药库存、弹槽/工具槽配置均保存在浏览器 `localStorage`（多存档槽）；
- 命名翻译缓存键：`chemgame.iupacTranslation.v2`；
- 外部化学数据源为可选项，在实验室页面填写代理地址（需接受 `?url=编码后的目标地址`），留空时不发起外部网络请求。

---

## 常见问题

**页面提示找不到 OpenChemLib / 命名异常？**
确认 `openchemlib/openchemlib_full.js` 存在且能正常加载；修改代码后请硬刷新（`Ctrl+F5`）避免浏览器缓存旧脚本。

**之前保存的分子名称是错的？**
命名规则升级后旧缓存会自动失效（v2）。若分子已存入分子库，请删除该条旧记录并重新分析保存。

**缩放比例非 100% 时编辑器按钮点不准？**
`assemble.js` 在创建 OCL 编辑器时会临时锁定 `devicePixelRatio = 1` 再恢复，避免 canvas 工具栏热区偏移；若仍异常，请确认浏览器缩放为 100%。

**战斗里反应发生了但分子没变？**
当前版本产物替换不再依赖 LLM 与 `inferMolecule`，而是走 `buildReactionProduct()` 的 OCL 管线并必定替换；若仍复现，请检查控制台是否报「产物化学式无效」等错误。

---

## 技术栈

- 原生 HTML / CSS / JavaScript（无框架、无打包）
- [OpenChemLib 8.9](https://github.com/cheminfo/openchemlib-js)：SMILES 解析、分子式、官能团识别、SVG 渲染、结构编辑器
- 智谱 GLM（经 `/api/chat` 代理）：命名翻译、随机挑战生成（可选）

## 更新摘要

- 修复 OpenChemLib 编辑器的 `unload` 权限策略违规（垫片转为 `pagehide`）与高 DPI 下点击偏移；
- 命名改为 OpenChemLib 优先，修复乙腈、环庚烷、苯甲胺、甲基环戊烷、胍基三聚氰胺、乙酰胺等错名；
- 新增键线式碳链选关界面与主线外的随机复杂分子支线；
- 工具改为一次性永久解锁；
- 战斗改为局部温度网格、室温回归、温度道具取极值、多反应物混合弹；
- 修复反应/热裂解产物不替换、键线式显示过小不清晰的问题。
