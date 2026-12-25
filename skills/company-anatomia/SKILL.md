---
name: company-anatomia
description: "基于 Company Anatomia v2.2 独立 Web 引擎与标准化 Company Pack 契约，以达·芬奇《解剖手稿》与《十的次方》6 层空间缩放（01 市场空间 → 02 产业链条 → 03 同业对比 → 04 公司财务 → 05 规模运转 → 06 单点模型 + ∑ 估值与三表），为任意企业构建可交互商业解剖与估值沙盘。支持有/无 FIN API 双模式取数、一手财报单元格溯源、右侧常驻物理叶子阀门沙盘（ramp_target / run_rate_level / event_timing）、内置三表与 SOTP+联合情景概率加权 DCF、[解剖图 ⇄ 表与公式] 翻转与 [?] 因果浮层。凡用户要求把公司财报、招股书或商业模式做成交互网页、交互沙盘、解剖手稿、新增公司 Pack、或用可视化推演一家公司的赚钱逻辑与 SOTP 估值时触发。"
---

# Company Anatomia v2.2 · 企业商业解剖引擎与 Pack 生产工作流

## 一、为什么把 Web 引擎与 Company Pack 物理分离

单靠每次从零重写 Three.js、桑基图和三表会计代码，极易退化为“玩具积木”3D 或出现隐蔽的现金流不平与双重扣减错误。v2.2 采用**引擎与内容彻底解耦**的双层架构：

- **常驻共享 Web 引擎（`<engine-repo-path>`，即本仓库 `./company-anatomia`）**：单一持久 WebGL `<Canvas>`（Inverted-Hull 平均法线墨线 + `LineSegments2` + `NoToneMapping`）、内置最小完备三表核与 SOTP+联合情景概率加权 DCF 内核、确定性平衡桑基、一镜到底 `100%` 爆炸 2.5D 引擎、以及 4 套件 Headless Chrome 实机门禁。
- **上游标准化 Company Pack（`packs/<slug>/`）**：通过 `zod` 强类型契约与单一白名单公式 DSL 注入公司事实、物理模型与场景参数。对已覆盖行业原型，新增公司只需产出 Pack 并注册入口，**引擎核心 diff 为 0 行**（`custom/` 目标 0 行），把精力聚焦在一手财报核验与商业物理建模。

---

## 二、核心设计哲学（理解背后的“为什么”）

1. **剖开而非解释（*Cutaway, never explain*）与无黑话 6 层体系**
   画面按 `01 市场空间 → 02 产业链条 → 03 同业对比 → 04 公司财务 → 05 规模运转 → 06 单点模型 + ∑ 估值与三表` 逐级变焦。图形比例、宽窄、色带与标尺本身要直接说出商业事实，主舞台使用实体大白话（如“算力折旧与电费”替代 `GPU COGS`），把会计口径与公式退入 `[?]` 浮层和 `[解剖图 ⇄ 表与公式]` 背面。
2. **信源权威序与单元格级溯源**
   遵循 `SEC / 交易所法定原件 > FIN 开放平台 API > 券商研报` 权威序。所有入模数值按单元格携带单位、`scale`、币种、流量/存量属性、来源卡与四级标签（`audited` / `official` / `industry` / `modeled`）。差额倒推归入 `modeled` 并显式标注 `is_backsolved: true` 与 `derivation_formula`；未披露历史项保留 `null` + `na_reason: "undisclosed"`（绝不用 `0` 掩盖缺口）；法定原件摘录统一沉淀到 `docs/primary_filings/` 供审计器反扫核验。
3. **双皮肤出片 + 常驻物理叶子阀门沙盘**
   默认 `studio` 现代蓝白（`#FFFFFF/#F8FAFC` + `#0047AB`）面向录屏口播与社媒清晰度，一键切 `codex` 典籍手稿（`#F5F1E8` + `#B42318`）面向长文阅读。右侧沙盘默认展开、可折叠，滑块仅绑定叶子物理驱动并区分 `ramp_target`（终期目标爬坡）、`run_rate_level`（首个预测期起生效的运行水平）与 `event_timing`（里程碑年份）；每张核心图支持 `[解剖图 ⇄ 表与公式]`，每个阀门和表行都能拉出编译期真实因果 DAG 浮层。
4. **反“玩具积木”与零公司硬编码视觉工艺（`B-01`–`B-04`）**
   视觉复杂度来自 `scene.json` 的类型化领域参数（`terrain_zones`、`stage_band_labels`、`facility_archetype`、`cad_profile`、`station_archetype`、`illustration_kind`、`cost_display_unit`），让引擎参数化生成多部件 CAD、FT 工业厂区、1:1 同业标尺与 `100%` 爆炸 2.5D 剖面，既杜绝粗糙原始方块，也避免在引擎里按公司 ID 写分支。
5. **无形商业物理具象化四定律与双语 Sidecar（`src/methodology/` & `i18n.en.json`）**
   针对电商、SaaS、AI MaaS 等无形业务，内置四定律引擎（`src/methodology/physicalizationEngine.ts`）与 12 类可组合 CAD 原语（`src/methodology/composableCadSpec.ts`），拒绝锁死行业模板：
   - **定律 1（物理载体与瓶颈）**：锚定守恒介质（如百元 GMV × Take-Rate、MW 液冷电力 × 百万 Token、年度席位队列 × NRR）。
   - **定律 2（十的次方阶梯）**：按 `10⁰ 原子 → 10⁵ 单体细胞 → 10⁸ vintage()/lag() 队列 → S4 GAAP/表外隔离 → 10¹¹ 五轴包络` 分层拆解。
   - **定律 3（六类非锁死空间机构）**：复用 6 类通用空间机制与 12 种可组合 CAD 原语拼装未见行业，保持引擎 0 行公司分支。
   - **定律 4（叶子阀门到估值闭环）**：顶栏 `[方法论]` 实时反演任意 Pack 的 4 定律蓝图并闭环至三表与联合情景估值。
   - **非侵入双语 Sidecar**：新增 Pack 可选附带 `packs/<slug>/i18n.en.json`（由 `src/i18n/packLocalizerCore.ts` 校验映射），保证默认中文 `lang === 'zh'` 严格恒等零改动且英文估值逐比特一致。
   - 完整方法论白皮书与 4 套未见行业 CAD 配方见引擎仓 `docs/MODELING_METHODOLOGY.md`。

### 标准化 6 层空间体系 + 终局总台

| 层级 | 标准名称 | 回答的核心商业问题 | 渲染档位与代表工艺 |
|---|---|---|---|
| **S1** | `01 市场空间` | 行业总盘多大？去水分后卡在什么物理/需求约束？ | 正交 3D 轨道/地形 + 五轴边界与费米漏斗 |
| **S2** | `02 产业链条` | 上下游真实具名企业是谁？垂直整合截留多少毛利？ | FT 等距建筑群 + `1px` 四边防碰撞引出线 |
| **S3** | `03 同业对比` | 对手是谁？物理供给结构、单位成本与规模差在哪？ | 1:1 真实米制/面积比例尺 + 双编码竞技台 |
| **S4** | `04 公司财务` | 整体收入/成本/现金流怎么构成？是否靠分部补贴？ | 纯 2D 确定性平衡桑基 + 分部与现金流瀑布 |
| **S5** | `05 规模运转` | 单体如何经滞后飞轮与多资产折旧池汇成公司总盘？ | 参数化 CAD 周转/折旧池 + S6 钻取准星 |
| **S6** | `06 单点模型` | 最小原子与单体细胞的 BOM、毛利与回本周期如何？ | `100%` 爆炸 2.5D 剖面 + 450ms 反向配准 |
| **∑** | `∑ 估值与三表` | 完整三表勾稽、因果 DAG 与 SOTP+联合情景值多少？ | 多期三表（可展开衰减期）+ Worker 敏感性 |

---

## 三、双模式取数路由与协作分工

开工前先判定取数路径，完整操作与 `packAuditor` 反洗白细则见 [references/data-modes.md](references/data-modes.md)：

| 模式 | 适用场景 | 核心取数链路 | 落盘位置 |
|---|---|---|---|
| **Mode A · 原件 + FIN API** | 本机具备 `fin-api` 凭据且标的为已覆盖上市公司 | 交易所/SEC 法定原件摘录为主锚 + `fin-db`（deep 模式查目标与同业）+ `ominigraphsearch`（operation/capacity/supply）+ `fetch` 业绩会/研报补全单点成本与上下游实体 | `docs/primary_filings/` + `packs/<slug>/` |
| **Mode B · 无 FIN API 独立模式** | 无 FIN API、用户指定离线/开源模式、或未上市/新上市独角兽 | 本地招股书/年报 PDF（`markitdown` 提取）+ `financial-data-router`（若可用）+ `search_web` 定向抓 SEC/HKEX/巨潮原件与官方定价页 + 物理倒推参数明标 `modeled` | `docs/primary_filings/` + `packs/<slug>/` |

### 上游薄 Skill 协同分工
- **`fin-api` / `financial-data-router` / `markitdown`**：负责抓取与解析一手财报、经营指标及同业数据，落盘为可复核证据。
- **`market-sizing` / `technology-mapping`**：当某家公司需要超深度五轴市场规模拆解或百实体产业链谱系时，可先产出结构化底稿再映射入 S1 漏斗与 S2 双轴实体图谱。
- **`company-anatomia`（本 Skill）**：只负责把经核验的一手证据与商业物理装配为合规 Company Pack、注册进引擎并过全链路门禁；一般文字投研长报请走 `research-report`，纯静态公文/PPT 请走对应文档技能。

---

## 四、5 步标准化 Company Pack 生产流水线

### Step 1 · 一手财报摘录与原型选型
1. 按 [references/data-modes.md](references/data-modes.md) 从法定原件逐字核对三表、分部、股本、债务与残缺期实数，落盘至 `<engine>/docs/primary_filings/00_<Slug>_PRIMARY.md`（表内自带单位、恒等校验与 `audited` / `official` / `derived` 标签）。
2. 阅读 [references/pack-contract-and-archetypes.md](references/pack-contract-and-archetypes.md)，选定最贴合的商业原型（`aerospace-hardtech` / `retail-franchise` / `ai-compute-maas` / `heavy-manufacturing` / `saas-marketplace`），规划 S1–S6 物理单位、残缺年锚点与同业 4–7 强名单。

### Step 2 · 确定性脚手架初始化 Pack
执行内置脚手架，一次性生成符合 `zod` 契约且零硬编码的 Starter Pack 与原件摘录模板：

```bash
PYTHONDONTWRITEBYTECODE=1 python -X utf8 skills/company-anatomia/scripts/scaffold_pack.py \
  --engine "<engine-repo-path>" \
  --slug "<company-slug>" \
  --name "<中文简称>" \
  --ticker "<CODE>" \
  --currency "<USD|CNY|HKD>" \
  --accounting-profile "<US_GAAP|IFRS_HKFRS16>" \
  --archetype "<aerospace-hardtech|retail-franchise|ai-compute-maas|heavy-manufacturing|saas-marketplace>"
```

### Step 3 · 填充 `meta.json` 与 `model/*.json` 数理及估值分片
以 [references/pack-contract-and-archetypes.md](references/pack-contract-and-archetypes.md) 为字段字典补齐真实数据与耦合逻辑：
- **期间与残缺年**：`calendar.fiscal_years` 只放完整会计年度；`TTM`/`Q`/`H1` 放进 `snapshots[]`；若年中锚定（如 `9M` 或 `H1`），配置 `stub_period` 并在流量节点成对写入 `stub_realized_cell` + `stub_remainder_expr`，同时补齐 `accounting.stub_realized_statements`。
- **叶子驱动与物理耦合**：在 `drivers.json` 定义纯叶子驱动、具名约束节点与三类滑块（上界覆盖 `max(k×基准, 1.5×指引, 2×历史极值)` 或声明 `physical_cap_reason`）；商业反馈环通过 `lag(..., 1, initial=...)` 显式滞后。
- **内置三表与 `vintage()`**：在 `accounting.json` 配置具名桥接科目（每项声明跨表 `links`）、会计准则档案及 5 参纯标识符 `vintage(capex, life, span, anchor_nbv, anchor_rem_factor)`（各池期初净值之和精确等于 `anchor_balance_sheet.ppe_net`）。
- **SOTP + 联合情景估值**：在 `valuation.json` 配置分部衰减稳态参数、唯一槽位 `ev_to_equity_bridge`（跨币种必配 `fx_conversion`）、以及 1–6 个战略因子（笛卡尔积 `≤ 64`，每因子配 `n-1` 个概率滑块）。

### Step 4 · 装配 `scene.json` 并注册至引擎
1. 在 `scene.json` 填实 S1 五轴边界与去水分漏斗（可配 `terrain_zones`）、S2 真实具名上下游实体与双轴置信度边（`facility_archetype` + `stage_band_labels`）、S3 1:1 比例尺同业（主体指标与 `meta.json`/模型交叉一致，火箭/硬件配 `cad_profile`）、S4 桑基与表外指标、S5 `station_archetype` 钻取热点、以及 S6 胶囊的 `illustration_kind`、`cost_display_unit`、`≥3` 配准关键点和 `explode_principal_axis_deg`；如需英文视图，同目录附加 `i18n.en.json`。
2. 在引擎注册表 `web/packs/registry.ts` 注册新 Pack 的 9 个静态 JSON 分片与 Slug（多于 2 家公司时同步更新 `web/components/layout/LeftNavigationRail.tsx` 折叠态循环切换逻辑，详参 [references/pack-contract-and-archetypes.md](references/pack-contract-and-archetypes.md)）。

### Step 5 · 单命令全链路验收与视觉盲审
把结构规范、数理模糊、构建与 `A-24` 合规扫描全部交给确定性门禁脚本执行（默认拒绝占用 `4173` 端口以保护现网录屏服务）：

```bash
PYTHONDONTWRITEBYTECODE=1 python -X utf8 skills/company-anatomia/scripts/validate_pack.py \
  --engine "<engine-repo-path>" \
  --pack "<company-slug>" \
  --port 4196
```

该命令依次串跑：Pack 静态卫生/自定义行数/溯源定位检查 → `typecheck`、`npm test`、`gate:stage1` 及目标 Pack 独立 `A-13`–`A-18` 审计 → `npm run build` 与 `A-24` 零凭据扫描 → 隔离端口 4 套件 Headless Chrome 实机门禁（`<engine>/scripts/run-browser-gates.mjs`）。

### 机器门禁与人工盲审的分工边界
- **全部交给确定性脚本自动拦截**：JSON Schema 校验、跨分片外键、残缺年双闭合、2,000 组 LHS 模糊测试、股权桥与股本量纲（`BR9/BR12/BR13`/`T9`）、预测驱动反洗白（`T8`）、`A-24` 零凭据扫描、以及三档桌面宽度零截断/零碰撞与 Company #3 全 ID 重命名泛化。
- **留给人工最终确认（约 2 分钟）**：对照 [references/visual-benchmarks.md](references/visual-benchmarks.md) 抽检 S1–S6 与 `∑` 总台截图，确认视觉比例传达商业真相、无积木感、双皮肤质感统一、且业务故事与尽调 5 拷问言之有物后，即可签发交付。

---

## 五、配套资源索引

- [references/data-modes.md](references/data-modes.md)：Mode A / Mode B 取数步骤、一手原件 Markdown 表格规范、残缺年与 `packAuditor` 反洗白规则（`N2`/`N21`/`N23`/`N24`）。
- [references/pack-contract-and-archetypes.md](references/pack-contract-and-archetypes.md)：Pack 目录布局、引擎精确注册点、逐分片字段字典、股权桥与股本量纲护栏（`BR9/BR12/BR13`/`T9`）及五大行业原型映射。
- [references/visual-benchmarks.md](references/visual-benchmarks.md)：`B-01`–`B-04` 视觉红线、双皮肤精确变量、`1280/1440/1920` 零碰撞阈值、S6 爆炸剖面与 Match-Cut 配准规范及 `custom/` 0-LOC 预算策略。
- `scripts/scaffold_pack.py`：一键生成全分片 Zod 合规 Starter Pack 与一手摘录模板。
- `scripts/validate_pack.py`：一站式静态检查、数理模糊、构建、`A-24` 零凭据扫描与隔离端口 Chrome 四套件验收门禁。

> **安全边界提示**：新增或验证 Pack 时，若本机 `4173` 端口正在服务线上录屏预览，保持使用隔离端口（如 `--port 4196`）；严禁在任何 Pack 文本或构建设定中写入本地凭据或个人盘符路径。
