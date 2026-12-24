# Company Anatomia v2.2 · Stage 2 完整视觉、图形渲染与三屏交互工作台规格书（零压缩全量上下文）

> **致 Stage 2 研发架构师（Gemini Carbon / GitHub MCP 协作）**：  
> 本文档与仓库根目录的 `docs/MASTER_SPEC_AND_AUDIT_CHECKLIST.md`、`docs/STAGE2_BACKLOG.md` 共同构成 **Stage 2 唯一权威实施规范**。Stage 1 确定性数理/会计/估值内核（`src/` + `packs/spacex-spcx/` + `packs/mixue-02097/`）已通过独立红队 Opus 5.5 最终签发 **PASS**（`54/54` 单测、`9,822` 条门禁断言、`627ms` 全绿，已合入 `main` 并打标签 `v2.2-stage1-pass`）。  
> **Stage 2 绝对铁律**：
> 1. **严禁破坏 Stage 1 基线**：改动后 `npm run typecheck`、`npm test`（54/54+）、`npm run gate:stage1`（9,822+ 断言 < 2s）必须继续 100% 全绿，两家公司估值基线与 12 态联合期望值维持逐分一致（SpaceX `$129.73` / E[V] `$184.97`；蜜雪 `415.31 HKD` / E[V] `416.72 HKD`）。
> 2. **零妥协对标世界级视觉标杆（`B-01`–`B-04`）**：决不允许退化成普通 B 端暗黑/塑料后台、粗糙低多边形积木、Emoji 图标堆砌或 10px 说明小字墙！
> 3. **你可通过 `GitHub MCP Server` 直接查阅的关联参考仓库（完整原文，无需猜测）**：
>    - 本仓：`AlphaMao1/company-anatomia`（`docs/MASTER_SPEC_AND_AUDIT_CHECKLIST.md`、`src/`、`packs/spacex-spcx/`、`packs/mixue-02097/`）
>    - 个人 Skill 仓库：`AlphaMao1/AI_Skills`（重点可查 `company-anatomia/SKILL.md`、`company-anatomia/references/design-system.md`、`frontend-aesthetic-harness/SKILL.md`）
>    - 公式/DAG 与投研工作台参考：`AlphaMao1/research-studio`
>    - 双轴产业链图谱参考：`AlphaMao1/AlphaMao-technology-mapping`

---

## 一、工程架构与浏览器打包边界（Vite 6 + React 19 + TS 5）

### 1. 推荐依赖与目录结构
保留根仓库 `src/`（Stage 1 纯 TS 数理内核）与 `packs/` 为唯一真相源，在仓库根目录升级为完整 Vite 6 + React 19 + TypeScript 5 Web 应用（同时保持 `tsconfig.test.json`、`npm test`、`npm run gate:stage1` 100% 兼容）：

- **前端核心依赖**（`package.json`）：
  - `react` (^19), `react-dom` (^19)
  - `zustand` (^5) — 轻量状态管理（当前标的/层/年份/快照/皮肤/滑块覆写/表覆写/撤销重做栈/转场态/焦点热点）
  - `three` (^0.170+), `@react-three/fiber` (^9 for React 19), `@react-three/drei` (^10 for React 19), `@types/three`
  - `framer-motion` (^12) — 2D 唯一动画库（布局切换、卡片翻转、滑入抽屉、450ms Blueprint Morph 2D 编排）
  - `d3-scale`, `d3-shape`, `d3-array`, `d3-format` (+ `@types/d3-*`) — D3 仅作纯数学比例尺与路径生成，**严禁引入 `d3-sankey`**（S4 必须消费 Stage 1 `src/accounting/sankey.ts` 的确定性平衡布局）
  - `lucide-react` — 全站唯一线框图标库（统一 `strokeWidth={1.5}`，**严禁在 UI 中使用任何 Emoji 作为图标！**）
  - `vite` (^6), `@vitejs/plugin-react` (^4)
- **重要浏览器/Node 隔离边界（防止 Vite 打包报错）**：
  - Stage 1 的 `src/schema/loader.ts` 引入了 `node:fs` 和 `node:path` 用于 Node 侧读盘加载；
  - 其余全部核心模块（`src/engine/*`、`src/accounting/*`、`src/valuation/*`、`src/runtime/evaluatePack.ts`、`src/audit/packAuditor.ts`、`src/schema/{cell,meta,valves,model,scene}.ts`）**已 100% 零 `node:*` 依赖，可直接在浏览器与 Web Worker 中运行**！
  - 请新增纯浏览器安全入口 **`src/schema/browserLoader.ts`**（导出 `loadCompanyPackFromBundle({ meta, unit, fleet, segments, drivers, scenarios, accounting, valuation, scene })` 复用 `validateCrossShardIntegrity` 与 Zod 校验，绝不引入 `node:fs`），并在 `web/packs/registry.ts` 中通过静态 JSON 导入注册 `spacex-spcx` 与 `mixue-02097` 两家标杆 Pack，让前端 **0ms 切换标的（SpaceX ⇄ 蜜雪冰城），零后端、零网络请求**。
- **建议目录布局**：
  ```text
  index.html
  vite.config.ts
  web/
    main.tsx
    App.tsx
    styles/
      tokens.css                # 双皮肤 CSS 语义变量 (data-theme="studio" | "codex") + .tabular-nums-mono
      workbench.css             # 三栏栅格、印刷排版、铜版斜线阴影 (.hatch-line)、无滚动条抖动
    lib/
      uiPhysics.ts              # 统一弹簧物理常量 (SPRING_SNAPPY / SPRING_MORPH / SPRING_DRAWER)
      urlState.ts               # URL 全状态序列化与反序列化 (A-22: 标的/层/年份/皮肤/全部非默认阀门与表覆写)
      colorTokens.ts            # 蓝白/手稿双皮肤 WebGL & SVG 精确配色映射（sRGB 零失真）
      hooks/
        useMediaMotion.ts       # prefers-reduced-motion 监听 (A-23)
        useAnatomiaBridge.ts    # 暴露 window.__anatomia 自动化录屏与验收钩子 (A-22)
    store/
      useWorkbenchStore.ts      # Zustand 状态机（含 undo/redo 历史栈、历史年防死滑块自动克隆、切预设确认态）
    worker/
      sensitivity.worker.ts     # Web Worker 异步执行 Tornado 合理带绝对差 + 5×5 矩阵 (< 200ms, A-19)
      useSensitivityWorker.ts   # 松手防抖触发 Hook
    packs/
      registry.ts               # SpaceX & Mixue 浏览器安全 Pack 静态编译注册表（零 node:fs）
    components/
      layout/
        TopCommandBar.tsx       # 标的切换 | 会计年度时间轴(含残缺年徽标) | 快照切口(2026Q3/TTM/2026H1) | 双皮肤切换 | [舞台⇄表与公式] | 撤销/重做 | 分享链接
        LeftNavigationRail.tsx  # 228px 左屏（进入 S6 自动收起为 60px 图标条）：01-06 微缩线框目录+实时核心读数 + ∑ 估值总台 + 底部 2 张常驻迷你生命体征仪
        RightSandboxPane.tsx    # 340px 右屏（默认展开可折叠）：不限阀数、静态 Top 3-5 置顶、[已改动]组、搜索、预设、三类语义滑块、分段线性宽域、直输+Shift精调、[?]悬浮浮层、表格覆写提示
      common/
        AnatomyPlateCard.tsx    # 每张核心图表强制包裹卡：右上角 [解剖图 ⇄ 表与公式] 翻转、出处徽标、四级证据色标
        ValvePopover.tsx        # 阀门 [?] 悬浮浮层（4 行结构：物理含义/校准依据/公式/传导链 + 「查看传导因果图」按钮，绝不挤推页面布局）
        EvidenceBadge.tsx       # [审计实数]/[官方披露]/[行业实测]/[模型推演] + 约束触顶/触底徽标 + 不可计算原因文案
        CausalDagModal.tsx      # 因果逻辑图 DAG 交互面板（按层聚合 Top N 传导路径 / 节点上下游依赖）
        LeaderLineOverlay.tsx   # 边缘停靠防碰撞 1px 工程引出线层（DOM 原生锐利文字 + SVG 细线，支持自动避让 BOM 账本侧）
    scene3d/
      PersistentCanvasHost.tsx  # 全站唯一持久 <Canvas> + Scene Switcher + 动态 frameloop (always/demand/never) + DPR [1,1.5] + PerformanceMonitor + webglcontextlost 兜底 + ctrlKey wheel 拦截
      materials/
        invertedHull.ts         # 预计算平均法线 attribute + 自定义 ShaderMaterial 裁剪空间恒定 1px CSS 外轮廓 + per-part outline:false 开关
        creaseLines.ts          # LineSegments2 + LineMaterial 同像素宽度折角内线生成器
        draftingPaperMat.ts     # 纸面工业制图亚光材质（NoToneMapping + sRGB，零塑料高光）
      templates/
        S1MarketSpace3D.tsx     # Tier 1: orbital_globe_shells_3d (SpaceX LEO 轨道壳+InstancedMesh 卫星云) & city_tier_density_terrain_3d (蜜雪五级城市/乡镇渗透地形柱阵)
        S2ValueChain3D.tsx      # Tier 1: ft_isometric_supply_chain_3d (FT 编辑部等距上游→核心→下游空间秩序 + 真实具名实体位点 + 物料/资金流脉冲 + 边缘停靠引出线)
        S3PeerArena3D.tsx       # Tier 1: metric_scale_lineup_1to1_3d (SpaceX 全球 7 强火箭 1:1 真实米制比例尺与工程网格) & store_format_chessboard_1to1_3d (蜜雪港股茶饮 5 强 1:1 店型比例尺棋盘)
        S5ScalingPool3D.tsx     # Tier 1: fleet_turnaround_and_vintage_pool_3d (SpaceX 发射-回收-翻修周转闭环 + 卫星/GPU/基地三资产折旧池) & city_tier_expansion_grid_3d (蜜雪开店回本滞后飞轮与 6 基地/31+9 冷链仓折旧池)
      transitions/
        blueprintMorph.ts       # 450ms Blueprint Morph 相机反向对齐求解器（拟合 2.5D 中心/尺寸/主轴 → 反解 3D 终帧姿态 + S3→S4 顶部铭牌位图冻结）
    scene25d/
      ExplodedCutawayEngine.tsx # Tier 2 S6 一镜爆炸 2.5D 引擎：连通域切件 + 沿爆炸轴 0%→100% 平移回位 + 深度排序零空洞 + 自动双图热区降级 + OffscreenCanvas 双皮肤 ImageBitmap 预缓存 + 矢量程序化精密剖面母图底盘（供 Stage 2 零外部图片依赖即达博物馆级观感，Stage 3 可无缝替换 Nano Banana 母图）
    stages/
      S1MarketStage.tsx         # 首屏 3D + 3–4 枚大数字浮标 + 下滚 5 轴边界卡 + 费米去水分漏斗（AnatomyPlateCard）
      S2ValueChainStage.tsx     # 首屏 FT 等距 3D + 边缘引出线 + 下滚双轴置信度实体关系表 + 垂直整合 vs 外包成本截留对照图
      S3PeerArenaStage.tsx      # 首屏 1:1 比例尺 3D + 下滚同业三联竞技台（产能/单位成本/估值营收盈利矩阵）
      S4CompanyLedgerStage.tsx  # 纯 2D（无 3D）：顶部冻结铭牌条 + [集团合并⇄剥离]开关 + 确定性平衡桑基流图（零断裂、斜纹亏损槽、未披露占位、表外虚线框）+ 分部利润瀑布图 + 闭合现金流瀑布图
      S5ScalingStage.tsx        # 首屏周转闭环/折旧池 3D（带 S6 钻取热点瞄准框，点击触发 450ms Blueprint Morph）+ 下滚多资产 vintage() 折旧队列分解图与产能/门店对账表
      S6UnitModelStage.tsx      # 胶囊 Tab 切换（SpaceX 4 胶囊 / 蜜雪 2 胶囊）+ 左侧/中央 ≥360px 2.5D 爆炸剖面画布（0%–100% 滑块）+ 右侧单件 BOM 成本与回本账本（点击零件与账本双向高亮）
      ValuationHubStage.tsx     # ∑ 全局决策总台：SOTP+联合情景瀑布（含显式耦合交互项柱）| 完整三表（支持单元格逐年覆写，优先于滑块！）+ 可展开 [2031E–2035E/2040E 衰减稳态期] 明细列 | 因果逻辑图 DAG 页签 | Web Worker 合理带龙卷风 & 5×5 敏感性矩阵
  ```

---

## 二、双皮肤视觉设计系统与工艺护栏（完整继承 `company-anatomia` × `frontend-aesthetic-harness`）

### 1. 双皮肤精确色板与材质规范（CSS 语义变量驱动，0ms 切换）
- **皮肤 A · 现代蓝白出片风（`data-theme="studio"`，默认）**：
  - 画布背景：`#F8FAFC`；卡片与侧栏表面：`#FFFFFF`；极轻工程细边框：`1px solid #E2E8F0`；圆角：`10px–12px`；主文字：`#0F172A`；次文字：`#475569`；
  - 语义四色：钴蓝 `#0047AB`（主色/交互焦点/高光）、翡翠绿 `#15803D`（盈利/正现金流/正向 ΔV）、语义红 `#DC2626`（亏损/烧钱/风险/负向 ΔV）、琥珀橙 `#D97706`（次级对比/警告/覆写标记）；
  - 3D 纸底色调与 2D 画布严丝合缝（WebGL `<Canvas>` 透明底，直接透出纸面背景与极淡工程标尺底纹），自动隐藏典籍复古纹理。
- **皮肤 B · 达·芬奇典籍手稿风（`data-theme="codex"`，一键切换）**：
  - 画布背景：`#F5F1E8`（宣纸底）；侧栏深纸：`#EDE7DA`；图版面：`#FBF9F4`；边框：典籍双细线 `#C8BEA8`；圆角：`0px` 锐利直角；主文字：`#1E1B16`；
  - 语义四色：铁胆青黛 `#1D4E68`、植物青绿 `#1F6350`、朱砂红 `#B42318`、赭石 `#9A6B2F`；
  - 自动启用 45° 铜版斜线阴影（`.hatch-line`）与极克制维特鲁威比例圆底纹。
- **字体与排版硬规矩**：
  - 标题：`studio` 现代干净无衬线（`Inter, "PingFang SC", "Microsoft YaHei", sans-serif`）；`codex` 衬线（`"Noto Serif SC", Georgia, serif`）；
  - **全部数字、金额、百分比、股数、年份、比例尺、误差读数强制使用 `.tabular-nums-mono`**（`"JetBrains Mono", ui-monospace, monospace; font-variant-numeric: tabular-nums;`），拧滑块时数字绝不横向抖屏；
  - **零小字说明墙**：主舞台严禁堆砌 10–11px 的多行解释段落；图形比例、色带与标尺必须自带解释力，公式与口径溯源全部退居 `[?]` 悬浮浮层与 `[解剖图 ⇄ 表与公式]` 背面；
  - **彻底大白话 + 可达性双编码**：绿红双色（亮度对比接近）强制叠加第二编码——盈利向右/向上 + 实心填充 + `+` 号；亏损向下/左缺口注入 + 45° 斜纹 + `−` 号；
  - **零廉价 AI 塑料味**：全站 0 Emoji 图标（统一 `lucide-react` `1.5px` 细线）、0 野生紫蓝霓虹渐变、0 凑数三等分大图标卡片、0 占位假数据。

### 2. 三屏工作台与空间运动编排（完整落地用户确认的交互动效）
1. **左屏（`228px` → 进入 S6 自动平滑收为 `60px` 图标条，确保 `1280px` / `1440px` 下 S6 绘图区净宽 `≥ 360px`）**：
   - 顶部：标的切换徽章（`SpaceX · SPCX` ⇄ `蜜雪集团 · 02097.HK`）；
   - 中部：6 层标准目录（`01 市场空间` → `02 产业链条` → `03 同业对比` → `04 公司财务` → `05 规模运转` → `06 单点模型`），每行附带极简线框图标 + 本层 1 行实时核心读数（随滑块 60fps 联动）；下方分隔线接 `∑ 估值与三表`；
   - 底部常驻 **2 张迷你生命体征仪**（点击直跳 `∑ 估值与三表`）：
     1. **5 年营收 / FCF 迷你火花线**（绿/红正负区自动着色）；
     2. **实时公允价值标尺 vs 现价（带 `as-of` 日期）**：直观展示基线 SOTP、联合情景期望值 `E[V]` 与当前股价的溢价/折价百分比。
2. **中屏（首屏看形 · 下滚看账 · 翻转看底）**：
   - 吸顶顶栏（`52px`）：会计年度时间轴（仅含完整年度，残缺年 `FY26E` 显式标 `9M26A+Q4E` / `H1A+H2E`）+ 独立快照切口（`2026Q3` / `TTM_26Q3` / `2026H1` / `2025H1`，绝不混入年度时间轴）+ 双皮肤 `[现代蓝白 / 典籍手稿]` + 快捷 `[舞台 ⇄ 表与公式]` + 撤销/重做 + 复制分享 URL；
   - 首屏主舞台（`min-height: 520px`, 透明底无盒感）：居中展示本层 3D / 2.5D / 桑基主视觉 + 顶部/四角 3–4 枚建筑感核心大数字浮标（含松手后轻微 Delta 变化闪动）；**3D 画布默认禁止普通滚轮缩放页面（滚轮顺畅向下滚动看下方 2D 账本），并注册 `{ passive: false }` `wheel` 监听拦截 `e.ctrlKey` 防止 Mac/Windows 触控板捏合触发浏览器整页缩放（`A-21`）**；
   - 下滚区域：本层精密 2D 图表与精简摘要表，每张核心图均由 `AnatomyPlateCard` 包裹，右上角一键切换 `[解剖图 ⇄ 表与公式]`（背面展示实时公式、当前值、占比/基准、四级证据标签与一手出处），点击任意表行可展开直接上下游因果依赖子图。
3. **右屏（`340px`，默认展开可一键折叠为 `44px` 竖条）**：
   - **不限总阀数**：渲染 Pack 全部叶子驱动阀门（SpaceX 25 阀、蜜雪 23 阀）；
   - **当前层静态置顶**：读取 Pack 静态声明的当前层 Top 3–5 核心阀置顶展开（拖动时**严禁重排顺序**），其余层折叠为带数量徽章的单行条；
   - **顶部工具条**：搜索框 + 情景预设胶囊（有未保存改动时切预设弹出二次确认提示）+ **`[已改动 (N)]`** 动态分组 + 一键还原；
   - **三类滑块显式语义标签**：
     - `ramp_target`：标「`2030E 目标`」，旁注当前查看年的实时插值读数；
     - `run_rate_level`：标「`运行水平`」，注明自首个预测期（含残缺年剩余期 `Q4E`/`H2E`）生效；
     - `event_timing`：标「`里程碑年份`」，步进为整数年；
   - **分段线性宽域刻度 + 防误操作**：直接复用 Stage 1 `src/engine/valves.ts` 的 `valvePositionToValue` / `valueToValvePosition`（中段 60% 覆盖历史合理带便于精调，两端压缩覆盖极端压测）；滑轨刻画基准锚点竖线；右侧配直输数字框、键盘方向键步进与按住 **`Shift` 精调**；
   - **表格覆写提示与历史锁防呆**：若某节点存在表格逐年覆写（优先于滑块），该滑块旁显式亮琥珀色徽标「`N 年被覆写`」并提供清除按钮；当用户在历史年（`≤ actual_through`）尝试拖动滑块时，**不锁死报灰**，而是自动克隆当前基线进入沙盘模式、弹出轻提示并将时间轴跳至首个预测年（`FY26E`）；
   - **`[?]` 悬浮浮层（Popover）**：绝对定位浮层展示四行结构（物理含义 / 校准依据与出处 / 公式 / 传导链）+「查看传导因果图」按钮，绝不把下方滑块挤下去抖动。

---

## 三、图形与动效硬防线（精准兑现 Battle #1、Battle #5 与 `A-11/A-12/A-19/A-20`）

### 1. 单一持久 `<Canvas>` + 动态帧循环 + Inverted-Hull 墨线（绝不用 `drei <View>`，绝不用全屏后处理）
- **单一持久 `<Canvas>`**：全站仅存在 **1 个 WebGL Context**（验收指标 `A-19`）。通过纯 `SceneSwitcher` 在 S1 / S2 / S3 / S5 之间切换场景组，在 S4 / S6 / `∑` 时让 Canvas 暂停渲染并淡出（不销毁 WebGL Context，避免重建卡顿），并监听 `webglcontextlost` / `webglcontextrestored`。
- **动态 `frameloop` 控制**：
  - `always`：仅当当前在 S1/S5（含连续微动画）且画布在视口内、或处于 450ms 转场中、或用户正在拖动滑块/旋转模型时；
  - `demand`：S2/S3 静态展示态（配合 `invalidate()` 按需重绘）；
  - 停帧（`never` / 暂停）：标签页 `document.hidden`、画布滚出视口、位于 S4/S6/`∑`、或开启 `prefers-reduced-motion` 时暂停循环动画。
- **Inverted-Hull + `LineSegments2` 唯一描边方案**：
  - 编写 `buildAveragedNormalsAttribute(geometry)`：按顶点位置哈希平均共享面法线写入自定义 `aAvgNormal` attribute，专供 Inverted-Hull 背面扩张顶点着色器使用，**彻底杜绝立方体/火箭级间台座硬边转角开裂**；
  - 顶点着色器在 **clip-space 按恒定 CSS 像素宽度（`1.25px`）沿 `aAvgNormal` 外扩**，正交相机下所有远近零件外轮廓线宽 100% 恒定；
  - 零件级支持 `outline: false` 开关（如细天线、支撑拉杆不被外轮廓吞没）；
  - 折角内线用 `three/examples/jsm/lines/LineSegments2.js` + `LineMaterial` 按相同像素宽度渲染；
  - `<Canvas dpr={[1, 1.5]} gl={{ antialias: true, alpha: true, toneMapping: THREE.NoToneMapping, outputColorSpace: THREE.SRGBColorSpace }}>`，并挂载 drei `<PerformanceMonitor onDecline={() => setDpr(1)} />`。

### 2. 450ms 转场与 Blueprint Morph 反向相机配准
- **悬停瞄准框**：S5 场景中的 S6 钻取热点悬停时显示 4 角工业准星框 + 部件名称与单件核心成本；
- **450ms Blueprint Morph（S5 → S6）**：
  - 利用 `scene.json` 中每个 S6 胶囊的 `registration_keypoints`（≥3 个 3D↔2D 关键点）、`bbox_norm` 与 `explode_principal_axis_deg`，先拟合 2.5D 母图中心/尺寸/主轴，**反向求解 3D 正交相机终帧姿态**（构造上确保主轴角误差 `≤ 2°`、中心偏差 `≤ 对角线 2%`、尺寸 `±5%`）；
  - `0–220ms`：3D 相机平滑推镜归位；`220–340ms`：闪现 1px 工程蓝图对齐网格溶出切入 2.5D 爆炸剖面；`340–450ms`：自动轻拉爆 `25%` 缝隙、左屏收为 `60px` 图标条、右侧滑入单件 BOM 账本；支持按 `Esc` 反向退回上一层；
  - `prefers-reduced-motion: reduce` 时直接跳过 450ms 动画做瞬时切换；
- **S3 → S4 顶部铭牌冻结**：从 S3 切入 S4 时，调用 Canvas `toDataURL` 将收拢后的同业缩略铭牌冻结为静态位图条挂在 S4 顶部（保持全站仅 1 个活 3D 视图）。

### 3. S6 一镜爆炸 2.5D 引擎 + `OffscreenCanvas` 双皮肤零重绘缓存
- **引擎能力完整实装**：
  - 实现纯 TS/Canvas2D 连通域分析器（按 alpha 通道 4/8 邻域 BFS 提取零件连通域，用部件中心/包围盒认领 `part_id`；若检测到「连通域数 ≠ `expected_connected_components`」自动降级为 `fallback_dual_hotspots` 双图热区模式并记录降级状态）；
  - 实现 `OffscreenCanvas` 双皮肤 `ImageBitmap` 预缓存器：加载时对现代蓝白底（`#FFFFFF`）与典籍宣纸底（`#FBF9F4`）各做一次离屏 multiply 合成并缓存，**动画过程中严禁使用实时 CSS `mix-blend-mode`**；
  - **Stage 2 博物馆级程序化矢量剖面母图底盘**（在 Stage 3 引入 Nano Banana 手绘风格化原画之前，Stage 2 绝不用丑陋方块占位！）：为 SpaceX 4 胶囊（猎鹰/星舰单发、单星周期、猛禽三代单机、1GW 液冷 AI 算力中心）与蜜雪 2 胶囊（下沉标准店 vs 一线高租店、6.4 元单杯剖面）提供精细的 **等距轴测工程制图 Canvas/SVG 多零件分层绘制器**（精确按 `parts[]` 渲染 100% 爆炸态母图再走同一套连通域切件 + 爆炸轴回位 + 深度排序管线），保证 Stage 2 当下即可实现 0%→100% 丝滑零空洞拉开、悬停零件其余退灰、点击与右侧 BOM 账本双向联动！

### 4. S4 确定性平衡桑基 + `∑ 估值与三表` 总台
- **S4 财务层（纯 2D，直接消费 `src/accounting/sankey.ts` 输出）**：
  - 全宽确定性平衡桑基流图：只画 `≥ 0` 宽度的流畅三次贝塞尔色带，亏损平衡节点下方注入带 45° 斜纹的红色缺口槽，盈亏切换零跳跃；显示会话锁定比例尺条（重缩放时提示）；SpaceX 顶部提供 **`[集团合并 ⇄ 剥离看纯航天+星链]`** 实时切换开关；未披露历史分部（如 SpaceX FY23/24）绘制斜纹「未披露分部口径」占位块；表外指标（SpaceX `$62.96B` RPO/Backlog、蜜雪 `785亿` 终端零售 GMV）严格框在报表虚线框外；
  - 下方并排/堆叠：**分部利润瀑布图**（SpaceX 分部 EBIT / 蜜雪产品线毛利桥，带零基线与虚线连接线）+ **闭合现金流瀑布图**（`期初现金 + OCF − CapEx + 融资/股息 = 期末现金`，残缺年清晰展示 `9M26A/H1A + Q4E/H2E` 双闭合）；
- **`∑ 估值与三表` 总台（直接消费 `src/valuation/`、`src/engine/dag.ts`、`src/engine/sensitivity.ts`）**：
  - **顶部估值总览 + SOTP & 联合情景概率加权瀑布**：常显 `PV(显式期) + PV(衰减期) + PV(终值) = EV`、终值占比、EV→股权桥逐项、完全稀释股本、跨币种 `fx()`（蜜雪 CNY→HKD）、「基本盘 SOTP + 各战略因子边际贡献 + **显式耦合交互项柱** = 期望每股公允价值 `E[V]`」，亏损/失败情景 `ΔV` 如实显示为负值；
  - **完整多期三表（利润表 / 资产负债表 / 现金流量表）+ 可展开衰减期明细列**：
    - 顶栏默认 5 年预测整洁视图，估值 DCF 表自带 **`[展开 2031E–2035E/2040E 衰减稳态期]`** 按钮；
    - 预测期核心输入单元格支持**直接双击逐年覆写**（优先级 `>` 右屏滑块，覆写格打琥珀色角标并在右屏对应滑块旁显示「`N 年被覆写`」）；
    - 现金为负时显式展示红色「需外部融资 `$X`」徽标（绝不隐藏）；
    - 点击任意三表行在底部/抽屉展开直接上下游依赖子图；
  - **因果逻辑图 DAG 页签**：渲染编译后 IR 的真实分层有向无环图，支持按阀门过滤高亮 Top N 传导路径；
  - **敏感性分析页签（Web Worker 异步 `< 200ms`）**：合理带绝对差龙卷风图（点击任意条直跳该阀门）+ 可自选双轴的 `5×5` 估值生死矩阵（带当前格高光与现价分水岭色阶）。

---

## 四、自动化钩子与 Stage 2 验收门禁（`A-19`–`A-23` + `B-01`–`B-04`）

1. **`window.__anatomia` 自动化验收与录屏钩子（`A-22`）**：
   - 暴露只读与控制接口：`getState()`, `setCompany(slug)`, `setLayer(layerId)`, `setPeriod(periodId)`, `setTheme(theme)`, `setValve(valveId, value)`, `setTableOverride(nodeId, periodId, value)`, `setExplode(ratio)`, `resetAll()`, `getDiagnostics()`（返回 `{ webglContextCount, activeFrameloop, dpr, lastFrameMs, workerMs, matchCutMetrics, sankeyMaxHubErrorPx, hasNaNInDom }`）；
   - 关键 DOM 挂稳定 `data-testid`（如 `company-switcher`, `layer-nav-S1..S6`, `layer-nav-VALUATION`, `theme-toggle`, `sandbox-pane`, `valve-slider-<id>`, `plate-flip-<id>`, `explode-slider`, `s4-sankey-svg`, `valuation-fade-toggle`, `url-share-btn`）。
2. **Stage 2 自检要求（写入 PR 描述与 `STAGE2_REPORT.md`）**：
   - 保持 `npm run typecheck`、`npm test`（全部 Stage 1 54+ 单测 + 新增浏览器 loader/blueprintMorph/URL状态/Worker 序列化单测）、`npm run gate:stage1`（9,822+ 断言 < 2s）与 **`npm run build`（Vite 生产构建 0 错误）** 全部通过；
   - 明确说明 `docs/STAGE2_BACKLOG.md` 中顺手关闭的条目（如有）与留待 Stage 3 的条目。
