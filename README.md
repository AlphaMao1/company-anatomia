# Company Anatomia（企业商业解剖与估值沙盘引擎）

**简体中文** | **[English README →](README.en.md)** · **[在线交互沙盘（GitHub Pages） →](https://alphamao1.github.io/company-anatomia/)** · **[建模方法论白皮书 →](docs/MODELING_METHODOLOGY.md)**

<p align="center">
  <img src="./assets/hero_three_benchmarks.png" alt="Company Anatomia — SpaceX × Mixue × Alibaba" width="100%" />
</p>

> 以达·芬奇《解剖手稿》（**剖开而非解释**）× 伊姆斯《十的次方》（**`01 市场空间 → 06 单点模型 + ∑ 估值与三表`**）构建的跨行业企业商业物理与估值交互引擎。零后端、纯前端 60fps 确定性计算，自带 **SpaceX、蜜雪冰城、阿里巴巴** 三大异质行业标杆包，支持 **现代蓝白 Studio ⇄ 典籍手稿 Codex** 双皮肤与 **中文 ⇄ EN** 零回归双语切换。

---

## 这套引擎解决什么问题？

传统研究把“理解生意”与“做表估值”割裂成两个世界：PPT 里是静态示意图，Excel 里是几百行难以追踪因果的公式。只要底层物理假设（火箭发射成本、单店出杯、AI 智算机柜上架率、电商货币化率）变一个数字，图谱就和三表脱节。

**空间纵轴看六层（`01 市场空间 → 06 单点模型 + ∑ 估值与三表`），时间横轴左锁过去审计真账、右拧叶子物理阀门推演未来五年——把几百页分散的财报与研报收成一张能缩放、能验算的立体地图，把查资料的苦活交给 AI，把判断权留给自己。**

- **六层空间连续缩放**：从 `01 市场空间`（五轴去水分 TAM/SAM/SOM 沙盘）、`02 产业链条`（定向流网与价值截留）、`03 同业对比`（1:1 比例尺架构竞技场）、`04 公司财务`（零断裂流量守恒桑基）、`05 规模运转`（多批次存量折旧与回本飞轮），一镜钻入 `06 单点模型`（100% 爆炸剖面与单元 BOM 账本），并实时闭环到 `∑ 估值与三表`。
- **单向物理阀门联动**：右侧常驻沙盘里的每一个滑块都严格绑定到模型的**叶子物理驱动变量**，绝不允许直接篡改净利润或毛利率等中间派生项；拨动任意阀门，6 层空间几何、三表合并报表、SOTP 分部价值与联合情景期望在 **16ms 内全链路同频刷新**。
- **表与公式 1:1 翻转透明**：每一张解剖图板都支持一键翻转至底层台账与原始公式，所有审计锚点均标注一手财报单元格来源（SEC 424B4 / 20-F / 6-K、HKEX 年报等）。

---

## 三大跨行业实证标杆（零核心改码，同核驱动）

核心引擎 `src/` 与前端工作台 `web/` 不含任何公司特化分支。同一套声明式 Pack 契约已验证三种截然不同的商业形态：

| 标的公司 | 商业形态 | 一手信源锚点 | 关键解剖机制 | 基准 SOTP / 联合期望 E[V] |
| :--- | :--- | :--- | :--- | :--- |
| **SpaceX** (`spacex-spcx`) | 硬科技重资产 × 商业航天 × 星链 × 轨/地智算 | SEC 424B4 / 10-Q / 行业公开口径 | 可回收火箭发射单次 BOM、星链终端/在轨卫星 `vintage()` 折旧池、xAI 智算分部剥离开关 | `$129.73` / `$184.97`（USD） |
| **蜜雪冰城** (`mixue-02097`) | 六万店加盟连锁 × 极简工业供应链 | HKEX 02097.HK 2025 年报 | 一二线/下沉/海外三维地形渗透、单店冰鲜供应链 BOM、单杯毛利与 12–15 个月回本飞轮、IFRS 16 租赁会计 | `HK$415.31` / `HK$416.72`（HKD） |
| **阿里巴巴** (`alibaba-baba`) | 无形双边平台 × 履约物流 × AI 云基础设施 | SEC 20-F / 6-K & HKEX FF301 | 8.15 万亿生态 GMV 严格表外隔离、百元 GMV 货币化漏斗、100MW 液冷智算集群百万 Token 账本、3,800 亿 AI CapEx 6 年服务器 `vintage()` 折旧池、CNY→HKD 汇率桥 | `HK$126.63` / `HK$132.09`（HKD） |

---

## 核心方法论：把“无形软件与电商”变成可解剖的物理机构

硬科技（火箭、工厂、门店）天生有形，但**电商平台、企业级 SaaS、AI API（MaaS）、金融清算网络**似乎“摸不着”。如果为每个行业硬写一套模板，引擎很快就会死锁在有限的几个案例里。

Company Anatomia 在引擎内核 `src/methodology/` 中内置了可执行的 **商业物理具象化四定律（4-Law Physicalization Engine）** 与 **12 种可组合工程 CAD 机构原语**：

1. **定律一 · 物理载体与守恒硬瓶颈锚定**：任何“纯比特”业务底层都运行在守恒的物理或契约载体之上——电商受限于 `百元清算 GMV × Take-Rate 截留闸门 × 包裹履约吞吐`，AI 云受限于 `MW 液冷电力天花板 × 百万 Token 推理单价`，SaaS 受限于 `年度席位队列（Cohort）× NRR 净留存与 CAC 回本周期`。
2. **定律二 · 十的次方尺度阶梯（`10⁰ → 10⁵ → 10⁸ → S4 → 10¹¹`）**：引擎可对任意已编译 `CompanyPack` 运行 `deriveCompanyMethodologyBlueprint()`，自动反演其最小经济原子（`10⁰`）、单体盈利细胞（`10⁵`）、多批次存量/折旧/留存池（`10⁸`）、GAAP 合并边界与表外指标隔离（`S4`），以及五轴去水分市场包络（`10¹¹`）。
3. **定律三 · 六类非锁死空间机构语法**：不按行业锁死组件，而是将商业逻辑映射到 6 种通用空间工程机构：

| 层级 | 空间机构语法 | 有形硬件/零售实例 | 无形电商/软件/AI 实例 |
| :--- | :--- | :--- | :--- |
| `01 市场空间` | **容量包络与渗透游标** (`capacity_envelope_gauge`) | 全球轨道有效载荷 / 全国现制茶饮点位容量 | AI 数据中心 MW 电力天花板 × 线上社零渗透上限 |
| `02 产业链条` | **定向流网与价值截留闸门** (`flow_conduit_and_take_rate_gate`) | 原料基地 → 工业央厨 → 加盟商门店 | GPU/光模块/绿电 → 平台撮合/云引擎 → 商户与 API 客户 |
| `03 同业对比` | **1:1 双轴比例尺竞技机构** (`proportional_apparatus_benchmark`) | 运载能力 × 可回收单价 / 万店密度 × 自供率 | 智算集群 MW × 履约自建度（45° 红斜线标注亏损/消耗） |
| `04 公司财务` | **双槽零断裂流量守恒桑基** (`balanced_conservation_ledger`) | 严格 `>=0` 流量分流 + 利润/亏损双槽平衡桩 | 集团内消对账 + 虚线隔离 GMV / Backlog 等非 GAAP 指标 |
| `05 规模运转` | **多批次存量队列与滞后飞轮** (`vintage_cohort_flywheel_rig`) | 卫星发射批次折旧 / 门店开闭 cohort 曲线 | 3,800 亿 AI 服务器 6 年 `vintage()` 折旧 / SaaS 年度 NRR 队列 |
| `06 单点模型` | **一镜爆炸分层价值切片** (`layered_cutaway_stack`) | 火箭各级结构 BOM / 单店设备与杯成本 | 底层算力底座 → 撮合/调度内核 → 货币化 Take-Rate 闸门 |

4. **定律四 · 叶子物理阀门到联合估值的因果闭合**：在工作台顶栏点击 **`[方法论]`** 按钮即可实时查看当前标的的 4 定律自动反演蓝图，以及面向未见过行业的 12 种可组合 CAD 原语配方（如 B2B SaaS、双边电商、晶圆代工、硬科技制造）。完整方法论请参阅 [docs/MODELING_METHODOLOGY.md](docs/MODELING_METHODOLOGY.md)。

---

## 数理精度与视觉工艺红线

- **确定性求值内核**：自研白名单递归下降 AST 解析器（零 `eval` / `new Function`），拓扑排序后落入定长 `Float64Array` 向量运算；内置 `vintage()` 多批次折旧/留存函数与 `lag()` 滞后反馈函数，确保 60fps 拖拽滑块帧耗 `< 16ms`。
- **最小完备三表与反双重扣除**：原生支持 `US_GAAP` 与 `IFRS_HKFRS16` 双准则，现金为资产负债表唯一平衡项（`bsBalanceError = 0`）；股权激励（SBC）严格遵守“现金流仅加回一次、估值侧仅通过稀释股本或 FCF 扣除一次”，杜绝重复扣减。
- **分部 SOTP + 笛卡尔积联合情景**：离散情景矩阵不仅展示单一变量敏感性，还显式拆分**交互耦合项（Interaction Term）**，防止把非线性相乘效应掩盖在均值里。
- **建筑手稿级 3D / 2.5D 渲染**：全局单一 WebGL Context，采用 Inverted-Hull 平均法线描边与硬折痕线提取（拒绝单块塑料盒子）；支持 **现代蓝白 Studio** 与 **典籍手稿 Codex** 双皮肤，以及 **中文（默认零改动）⇄ 英文 Sidecar** 无损切换。

---

## For AI Agents & Developers

### 一键安装配套 Agent Skill（为任意企业生成合规 Pack）

本仓库已内置可直接分发的跨平台 Agent Skill（位于 [`skills/company-anatomia/`](skills/company-anatomia/SKILL.md)），涵盖双模式一手取数（含/不含 FIN API）、4 定律无形商业物理具象化指南、`scaffold_pack.py` 脚手架与 `validate_pack.py` 一站式门禁：

```bash
npx skills add AlphaMao1/company-anatomia
```

### 仓库架构：核心引擎与公司数据包强抽象隔离

```text
company-anatomia/
├── src/
│   ├── schema/          # Zod 强类型契约（meta / scene / unit / fleet / drivers / accounting / valuation）
│   ├── engine/          # 白名单 AST、Float64Array 求值器、vintage/lag、三表核、SOTP + 联合情景、敏感性
│   ├── methodology/     # 商业物理具象化四定律引擎 + 12 种可组合 CAD 参数化几何原语
│   ├── i18n/            # 非侵入式 Pack Sidecar 英文映射器（lang === 'zh' 严格恒等返回）
│   ├── stage2/          # 场景 DSL 求值器、URL 状态编解码、一镜爆炸切片与对位几何求解
│   └── audit/           # A-13 ~ A-18 自动化数理/LHS 模糊/反洗白审计器
├── web/                 # React 19 + Three.js + Zustand 单 Canvas 工作台、双皮肤与双语 UI
├── packs/
│   ├── spacex-spcx/     # SpaceX 声明式包 + i18n.en.json
│   ├── mixue-02097/     # 蜜雪冰城 02097.HK 声明式包 + i18n.en.json
│   └── alibaba-baba/    # 阿里巴巴 09988.HK / BABA 声明式包 + i18n.en.json
├── skills/
│   └── company-anatomia/ # 可移植 Agent Skill（SKILL.md / references / scaffold & validate 脚本）
├── tests/               # Node 原生测试套件（数理、三表、估值、方法论、双语恒等、Stage 2 静态门禁）
├── scripts/             # Stage 1 门禁脚本 + 4 套件 Headless Chrome 实机验收脚本
└── docs/                # 总控架构宪法与商业物理建模方法论白皮书（中/英）
```

### 本地运行与构建

环境要求：Node.js `>= 20`。

```bash
# 1. 安装依赖
npm ci

# 2. 启动本地开发工作台
npm run dev

# 3. 完整静态类型、单元测试与 Stage 1 数理门禁
npm run typecheck
npm test
npm run gate:stage1

# 4. 构建用于 GitHub Pages 或任意子路径静态托管的产物（相对路径 ./assets/）
npm run build:pages
```

URL 查询参数支持零配置分享当前视图状态，例如：
- `?c=alibaba-baba`（默认简体中文，访问阿里巴巴沙盘）
- `?c=alibaba-baba&lang=en&theme=codex`（切换英文视图与典籍手稿皮肤）

### `@company-anatomia` v2.2 生产与验收流水线

如需通过 AI Agent 为任意新公司构建标准化 Pack，请遵循 `packs/<slug>/` 纯声明式契约（无需改动 `src/` 核心计算代码），并跑通五步门禁流水线：

1. **一手信源取数与物理载体锚定**：核对年报/招股书单元格，锁定 4 定律中的 `10⁰` 最小原子与 `10¹¹` 五轴市场上限。
2. **声明式七件套建模**：编写 `meta.json`、`scene.json` 与 `model/{unit,fleet,segments,drivers,scenarios,accounting,valuation}.json`；可选附加 `i18n.en.json` 英文 Sidecar。
3. **Stage 1 数理与模糊门禁（`npm run gate:stage1`）**：执行跨 2,000 组拉丁超立方抽样（LHS）与反洗白断言，验证三表恒等、无 `NaN`/无 `eval`、零硬编码分支。
4. **单元测试与双语恒等校验（`npm test`）**：验证引擎求值、CAD 原语零坏顶点、`lang === 'zh'` 严格零变异及 `lang === 'en'` 估值逐比特一致。
5. **实机浏览器门禁（`npm run gate:browser`）**：在 `1280×800 / 1440×900 / 1920×1080` 多分辨率 × 双皮肤下验证单 Canvas、零重叠截断、S4 桑基可读性与 S6 爆炸 8-连通像素验收。

---

## 文档、开源协议与免责声明

- 架构总控规格：[docs/MASTER_SPEC_AND_AUDIT_CHECKLIST.md](docs/MASTER_SPEC_AND_AUDIT_CHECKLIST.md)
- 建模方法论白皮书：[中文版](docs/MODELING_METHODOLOGY.md) | [English](docs/MODELING_METHODOLOGY.en.md)
- 配套 Agent Skill：[skills/company-anatomia/SKILL.md](skills/company-anatomia/SKILL.md)
- 开源协议与署名要求：本项目基于 **[Apache License 2.0](LICENSE)** 开源发布。任何分发、Fork 或衍生作品均须遵守 Apache-2.0 第 4 条保留根目录 **[NOTICE](NOTICE)** 署名声明（`Company Anatomia by AlphaMao1`）。
- 投研免责声明：本仓库内置的全部公司数据包（包括 SpaceX、蜜雪冰城、阿里巴巴）、一手财报摘录、物理驱动校准与 SOTP / DCF 估值情景仅用于商业模式研究与教学演示，不构成任何投资建议。
