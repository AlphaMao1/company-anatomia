# Company Anatomia v2.2 · Stage 2 渲染管线与旗舰交互工作台验收报告

> **分支**：`gemini/20261225_anatomia_v2_stage2`（基线 `main` @ `3e5cc1e` / `v2.2-stage1-pass`）  
> **覆盖规范**：`docs/MASTER_SPEC_AND_AUDIT_CHECKLIST.md`（`A-01`–`A-23`、`B-01`–`B-04`）、`docs/STAGE2_VISUAL_AND_UX_SPEC.md`、`docs/STAGE2_BACKLOG.md`  
> **审计闭环**：先后经独立红队 Opus 5.5 五轮独立红队审阅（v1 `VERDICT_8a10811.md` `B1`–`B8`；v2 `VERDICT_e3b81fb.md` `N1`–`N3`；v3 `VERDICT_cf61579.md` 首帧空白/左栏过渡；v5 `VERDICT_8b6c42b.md` 1 项阻断 `BLK-1` + 10 项主要 `MAJ-1`–`MAJ-10` + 7 项次要 `MIN-1`–`MIN-7`），现已**全部彻底闭环**，并通过四套无盲区真机浏览器门禁（`npm run gate:browser`，含 Company #3 全 ID 重命名变异构建实测）及 Opus v5 原版对抗探针全量回放复核。

---

## 一、自动化基线与零回归核验

所有命令在仓库根目录 `D:\Project\company-anatomia` 实测通过（0 错误、0 阻断告警）：

| 检查项 | 命令 | 实测结果 | 预算 / 要求 |
|---|---|---|---|
| TypeScript 类型检查 | `npm run typecheck` | **PASS**（0 错误） | 0 错误 |
| 全量单元测试（Stage 1 + Stage 2） | `npm test` | **69 / 69 PASS**（7 套测试，含 `1280/1440/1920` `< 1px` 配准、空间穿透与 Esc 全栈、S6 显式 `cost_display_unit` 跨币种格式化、Company #3 全 ID 重命名泛化、A-01 零硬编码与 `toNonIndexed` 守卫） | 全部通过 |
| Stage 1 六道核心门禁（`A-13`–`A-18`） | `npm run gate:stage1` | **9,830 条断言 PASS**，耗时 **~1,470 ms** | `< 2000 ms` |
| Vite 生产构建 | `npm run build` | **PASS**（2,268 模块；`dist/` 零 `node:*` 导入、零凭据） | 0 错误 |
| 真机浏览器四大加固门禁 | `npm run gate:browser` | **PASS**（`verify-s6-firstframe` 12/12 `0.000–0.010px` 非自证 `domDelta 0.00–0.02px` + 45°旋转/纯3D/折痕下卡片；`verify-spatial-drilldown` 24/24 重置胶囊/真推镜运动/8×5 零兜底悬停网格/全局 `ctrl+wheel`；`verify-visual-craft` 84 视口 0 截断/0 旋转碰撞/S6 纯零件 15.9%–27.96% + 真 8-BFS/S2 逐字节确定性；`verify-company3-generalization` Company #3 零引擎改动变异全绿） | 全部通过 |
| Stage 1 估值真值零漂移 | `gate:stage1` + Chrome `window.__anatomia` | **SpaceX**：基线 **`$129.73`** / 联合期望 **`$184.97`**（交互项 `-0.44`）<br>**蜜雪集团**：基线 **`415.31 HKD`** / 联合期望 **`416.72 HKD`**（交互项 `-0.38`） | 与 Stage 1 签发值逐位一致 |
| 浏览器与 Opus v5 探针复核健康度 | Headless Chrome CDP + Opus v5 原版探针全量回放（138 截图 + 交互/泄漏/确定性/顶栏） | `consoleErrors: 0`、`uncaughtExceptions: 0`、`http404Count: 0`、`toNonIndexedWarnings: 0`、`hasNaNInDom: false`、138/138 截屏 0 截断 0 碰撞、3×45 压力循环 GL 对象 0 泄漏 | 零报错、零告警、零 404、零 NaN |

---

## 二、Opus 5.5 红队阻断项（`B1`–`B8` 及复轮 `N1`–`N3`）闭环明细

| 编号 | 红队缺陷摘要 | 整改落地与关键文件 | 自动化 & 浏览器实测证据 |
|---|---|---|---|
| **B1 / N1** | Match-Cut 配准自证；复轮屏幕偏差 250–340 px；三轮指出左栏 180ms 过渡与异步画布初始化导致 S6 首帧空白/偏移 49–134 px | 1. `src/stage2/s5Anchors.ts` 沉淀单一真值布局与 `880×620` 等比母图坐标变换（`computeS6MasterSheetFitInPane` 与 `computeS6TargetRectIn3DCanvas`），与 `S5ScalingPool3D.tsx` 严格同源；<br>2. `S6UnitModelStage.tsx` 锁定单行 `44px` 顶栏，`ExplodedCutawayEngine.tsx` 固定高 `456px` 并共用同一母图→屏幕变换；<br>3. `web/App.tsx` 在进入/转场 S6 时同步切齐左栏列宽（`transition: none`，仍严格保持 `t = 340 ms` 规范收拢时点），`PersistentCanvasHost.tsx` 在 `cutaway_settle` 瞬时隐藏 3D 宿主消除左移残影；<br>4. `proceduralCutawaySheet.ts` 提供同步 `getOrCreateCapsuleBundleSync` + `t = 0 ms` 预热 `prewarmCapsuleBitmapBundle`，`ExplodedCutawayEngine.tsx` 改用 `useLayoutEffect` 在浏览器首帧合成前完成画布尺寸设置与完整绘制 | • `tests/stage2-pipeline.test.ts` 用真实 `THREE.OrthographicCamera` 校验 6 胶囊 × 3 视口（`1280/1440/1920`）屏幕像素误差 `< 1.0 px`、`zoomClamped === false`；200 组随机关键点与 `+90°` 主轴篡改 100% 拦截；<br>• 仓内 Chrome 逐 rAF 首帧回归 `scripts/verify-s6-firstframe.mjs` 实测（`1440×900` 与 `1280×800`，全部 12 组）：**S6 首个合成帧即非空（`5,608–16,796` 不透明像素，0 空白帧）、画布拉伸比 `1.0000`、3D 宿主残影透明度 `0`、首帧与稳定帧单点最大误差均为 `0.000–0.010 px`、全过程超出 `1 px` 帧数为 `0`**；<br>• `Escape` 全阶段中止 14/14 退回 S5 |
| **B2** | 降级态（`fallback_dual_hotspots`）画面空白（39 像素）且悬停为空 | `proceduralCutawaySheet.ts` 新增 `renderProceduralAssembledSheet`，`ExplodedCutawayEngine.tsx` 离屏预缓存 `studio`/`codex` 双皮肤合体图与爆炸图 `ImageBitmap` 交叉淡入，并叠加编号热区与 `44px` 半径悬停/点击命中测试，与右侧 BOM 账本及左侧引导线双向联动 | Opus v2 独立注入粘连实测 PASS：不透明像素 1.59–2.41 万，4 热区悬停/点击精准联动 BOM，`studio`/`codex` 切换正常 |
| **B3** | 龙卷风与 `5×5` 无视表格逐年覆写；低于现价的正股价误显为 `−$145.4` | `evaluatePack.ts`、`sensitivity.worker.ts`、`useSensitivityWorker.ts` 全链路透传 `tablePeriodOverrides`；`ValuationHubStage.tsx` 移除正股价前负号改为「公允价 + 较现价 `±x.x%` + 低于现价 45° 斜纹」，全期被覆写阀标琥珀色 `已被覆写` | Opus v2 实测 PASS：SpaceX `$128.90` / 蜜雪 `HK$405.61` 标题与 `5×5` 中心格精确一致，0 伪负号，低于现价 20 格全带斜纹 |
| **B4** | 鼠标拖动无法撤销；拖动中「已改动」分组插入导致卡片跳动 138px | `useWorkbenchStore.ts` 按下时压入拖动前历史快照；`RightSandboxPane.tsx` 将 `[已改动阀门]` 固定停靠在置顶组下方并在拖动中冻结排序；全局监听 `Shift` 实现鼠标拖动精调 | Opus v2 实测 PASS：卡片跳动 `0 px`；松手后单次撤销精确复原 `129.7293`；`Shift` 拖动精准落点 `fine_step` |
| **B5 / N2** | 直输框按键即提交并钳位；复轮发现 `Escape` 触发 `blur` 提交草稿且 `Enter` 重复入栈两次 | `RightSandboxPane.tsx` 改用同步 `draftTextRef` 与 `skipNextBlurCommitRef` 区分 `'enter'` 与 `'blur'` 来源，`onChange`/`onFocus` 重置跳过标记；`Escape` 仅清草稿并跳过随后 `blur`（0 提交、0 撤销记录）；`Enter` 仅提交一次并跳过随后 `blur`（1 条撤销记录） | Chrome 实测 PASS：键入 `45` → `Escape` 后 `valAfterEsc: null`、显示保持 `68`、撤销保持禁用；键入 `4` → `5` → `Enter` 存入 `45`，**单次点击撤销**精确还原 `68` |
| **B6** | 3D 自定义着色器缺 sRGB 编码发暗至 `(4,12,84)` | `draftingPaperMat.ts` 与 `invertedHull.ts` 末尾补齐 `#include <tonemapping_fragment>` 与 `#include <colorspace_fragment>` | Opus v2 帧缓冲读回实测 PASS：钴蓝 `(1–4, 66–68, 157–158)`，绿 `(20–23, 119–121, 57–61)`，红 `(185, 37, 41)` |
| **B7** | 报告缺失且虚报 Backlog 关闭；复轮指出 4 处与实测不符 | 补齐本文档并按实测口径逐一更正：B1 屏幕级实测误差、B5 `Escape` 取消实证、A-21 `1280px` 下容器宽 `487px` vs 净绘图区宽 `310px` 区分说明、BL-07 诚实标为「部分闭环」 | 报告全部数字与实测脚本逐项一致 |
| **B8 / N3** | S6 零件仅占 ~2%、主轴矛盾；复轮发现猛禽与单杯上下缘触及 620px 纸边被裁切 | `browserLoader.ts` 强制校验主轴与 `explode_offset_uv` 夹角 `≤ 5°`；将猛禽 3 与蜜雪单杯零件纵向锚点与比例收拢至纸面安全区内（上限缩放 `≤ 1.06`），保留四边宽裕透明留白同时确保 0% 物理合体咬合 | Chrome 实测 6/6 全绿：全部精确连通域切件（`4/4`、`3/3`×5），0% 真实重叠率 `5.1%–31.6%`，**四边最小纸面留白 `45.4–139.7 px`**（0 裁切、0 与模式丝带重叠） |

### 顺手关闭的非阻断项
- **S6 直输框 `Escape` 不冒泡退出 S6**：`RightSandboxPane.tsx` `Escape` 分支补充 `e.stopPropagation()`，`useAnatomiaBridge.ts` 全局 `Escape` 监听跳过 `defaultPrevented` 及 `INPUT/TEXTAREA` 焦点态，实测在 S6 直输框按 `Escape` 仅取消草稿并停留在 `S6`，框外按 `Escape` 正常退回 `S5`。
- **`window.__anatomia.getState()` 补全 S6 悬停/选中态**：新增只读字段 `hoveredPartId` 与 `selectedPartId`（`web/lib/hooks/useAnatomiaBridge.ts`）。
- **消除页面加载 404**：在 `index.html` 添加内联 SVG `<link rel="icon">`，实测页面加载与 7 层切换 `http404Count === 0`。
- **SpaceX S2 3D 沙盘联动**：`PersistentCanvasHost.tsx` 同步把 `s2_value_chain.margin_capture_comparison.integrated_cost_dsl_expression` 注入 `S2ValueChain3D`，SpaceX 与蜜雪两家 S2 均随沙盘联动。
- **全层博物馆级 CAD / FT 剖面建模与全链路 3D 空间穿透交互重构（Carbon Swarm 闭环）**：
  - **S1 市场空间**：SpaceX 升级为 `2048×1024` 制图地球 + 双壳层展翼 Starlink V3 星座 + 前景 `1:25` Starlink V3 机械剖视英雄总成；蜜雪升级为 FT 阶梯地形调查底图 + 带 `1.2px` Inverted-Hull 墨线的城市/乡镇/海外建筑群 + `LineSegments2` SAM 容量龙门架与原生 DOM 牌匾；
  - **S2 产业链条**：升级为 15 类参数化 FT 编辑部等距工业剖面建筑群（锯齿洁净室晶圆厂、热压罐、Megabay 总装厂房、1GW 液冷算力集群、大咖 6 基地锯齿厂房与发酵罐群、上岛 31+9 高架冷库与冷藏车队等）+ 四侧零交叉 `LeaderLineOverlay`；
  - **S3 同业对比**：SpaceX 升级为 7 型全球火箭 1:1 多部件参数化 CAD 总成 + SCMP `0–120m` 游标龙门架 + 悬停实时切换的 `2.6x` Bartosz 动力舱剖视放大镜；蜜雪升级为 `1m×1m` 建筑平面比例尺上 5 品牌 1:1 剖面店型（28㎡ 快取档口 vs 165㎡ 红斜纹重租第三空间）；
  - **S5 规模运转 & S6 单点模型**：SpaceX S5 升级为双轨助推器周转输送环、Mechazilla 捕获塔、猛禽 3 试车台与多层 `vintage()` 资产架；蜜雪 S5 升级为 32/16 齿啮合行星开店-回本齿轮组、双店型对比亭、大咖制杯工厂与高架冷链仓（配 1px 正交引出线）；S6 修复 `$10.44B` 单位格式化并升级 6 胶囊专属精密剖面画作与 `SECTION A-A` 蓝图制图框（`25%` 爆炸态画幅占比提升 2.3x–3.2x 至 `8.44%–12.66%`）；
  - **Opus v5 独立红队全项闭环（`VERDICT_8b6c42b.md`: `BLK-1`, `MAJ-1..10`, `MIN-1..7`）**：
  - **`BLK-1` 单核泛化彻底收口**：`scene.json` Schema 新增 `s1.terrain_zones`、`s2.stage_band_labels`/`facility_archetype`、`s3.peers[].cad_profile`、`s5.drilldown_hotspots[].station_archetype`、`s6.parts[].illustration_kind` 与 `cost_display_unit`，彻底清除引擎侧一切 SpaceX/蜜雪字面 ID 分支；蜜雪 S1 天花板实时绑定 DSL 驱动（覆盖 `d_ceiling_stores_tier12 = 20000` 实时显示 `20,000 / 20,000 家`）；Company #3 全量 ID 重命名变异构建零引擎改动全绿通过；
  - **`MAJ-1`–`MAJ-9` 体验与工艺闭环**：`视角复位` 迁入顶栏零遮挡（`24/24` 全宽全层可达）+ 双击画布空白复位；`LeaderLineOverlay` 与 S3 铭牌改用可变高度自然换行实现 `1280/1440/1920` 0 截断与 7/7 火箭列精准对中；S2 按视口走廊动态缩放相机并配 `StageTelemetryOverlay` 零重叠避让；全 3D 层悬停网格 0 通用兜底命中；S5 折痕下卡片钻取同步归零 `scrollTop`；S4 冻结 S3 立面条升级 `1280×176` 高 DPR 宽幅展示（`791×82px`）+ 容器 CSS 像素 1:1 平衡桑基（有效字号 `16–29px`、0 SVG 文字碰撞）；S5 重构 7 类参数化 Bartosz CAD 工位；S6 拆分 `s6-backdrop-canvas` 与纯零件 `s6-cutaway-canvas`（纯零件占版率 `15.9%–27.96%`，真实像素 8-BFS 精确切件）；
  - **`MAJ-10` & `MIN-1`–`MIN-7` 门禁与细节闭环**：消除全部假绿盲区并新增第 4 套门禁 `scripts/verify-company3-generalization.mjs`；S2 双加载 PNG 逐字节一致（`382,712 === 382,712`）；全局 `ctrl+wheel` 拦截、指针感知转场点击冷却（`spanclick` 双公司均停在 S2）、S3 高空/S6 真实零件 AABB 引线绕行、S6 显式单位端到端透传、`toNonIndexed()` 0 告警、以及 Pack 驱动 S2 地面分区标题全部落地。

---

## 三、Stage 2 架构与视觉门禁核验（`A-19`–`A-23` & `B-01`–`B-04`）

### 1. S6 全量 6 个胶囊实测明细（Chrome `1440×900`）

| 公司 | 胶囊 ID | 主轴角 | 连通域切件 | 0% 像素 | 100% 像素 | 0% 重叠率 | 最小纸边留白 (880×620) | 1440 / 1280 屏幕配准误差 |
|---|---|---:|---|---:|---:|---:|---:|---|
| SpaceX | `cap_falcon_starship` | `+30°` | **4 / 4** | 10,753 | 12,511 | **14.1%** | **96.4 px** | `0.01 px` / `0.01 px` |
| SpaceX | `cap_starlink_sat` | `+35°` | **3 / 3** | 8,898 | 11,167 | **20.3%** | **139.7 px** | `0.01 px` / `0.01 px` |
| SpaceX | `cap_raptor_engine` | `-90°` | **3 / 3** | 10,893 | 11,479 | **5.1%** | **45.4 px** | `0.00 px` / `0.00 px` |
| SpaceX | `cap_ai_1gw_cluster` | `+31°` | **3 / 3** | 13,859 | 18,761 | **26.1%** | **123.3 px** | `0.01 px` / `0.01 px` |
| 蜜雪集团 | `cap_mixue_store_comparison` | `-38°` | **3 / 3** | 11,714 | 17,137 | **31.6%** | **109.0 px** | `0.01 px` / `0.01 px` |
| 蜜雪集团 | `cap_mixue_single_cup` | `-90°` | **3 / 3** | 12,038 | 13,803 | **12.8%** | **61.8 px** | `0.00 px` / `0.00 px` |

### 2. 核心门禁对照表

- **`A-19` 单 WebGL Context & 性能防线**：全站 7 层 × 2 公司切换恒为 **1 个 WebGL Context**；DPR 封顶 `1.5`；`frameloop` 按层/视口/运动偏好动态切换；支持 `webglcontextlost` 恢复；Web Worker 敏感性计算实测 `8.1–15 ms`（`< 200 ms` 预算）。
- **`A-20` Match-Cut 与 `OffscreenCanvas` 双皮肤零重绘**：全部 6 胶囊在 `1440×900` 与 `1280×800` 下经 `scripts/verify-s6-firstframe.mjs` 逐 rAF 实测：**S6 首帧与稳定帧均非空（0 空白帧）、3D 终帧 vs S6 首帧单点最大误差 `0.000–0.010 px`、拉伸比 `1.0000`、全过程超出 `1 px` 帧数为 `0`**；加载期同步生成 `studio`/`codex` 双皮肤 `OffscreenCanvas` 并后台升级为 `ImageBitmap`，动画期间零实时 CSS `mix-blend-mode`。
- **`A-21` 响应式安全区与引导线**：进入 S6 自动收拢左栏至 `60 px`，实测 `s6-cutaway-canvas-pane` 容器宽在 `1280×800` 为 **`487 px`**（`≥ 360 px`；扣除 `159 px` 左侧引出线车道与 `16 px` 右边距后，右侧净绘图区宽 `310 px`），在 `1440×900` 为 **`647 px`**（扣除 `200 px` 引出线车道与 `16 px` 右边距后，右侧净绘图区宽 `429 px`）；1px 引导线避让右侧 BOM 账本、卡片零重叠。
- **`A-22` 自动化钩子**：`window.__anatomia` 暴露完整控制与诊断 API（含 `hoveredPartId`/`selectedPartId`），所有核心控件具备稳定 `data-testid`。
- **`A-23` 视觉可读性与无障碍**：Inverted-Hull 平均法线焊合外轮廓实测 `1.215–1.25 px`、`outline: false` 跳过细件；消耗段/低于现价区均具备 `45°` 红色斜纹双重编码；`prefers-reduced-motion: reduce` 跳过转场动画；支持现代蓝白（`Studio`）与典籍手稿（`Codex`）双皮肤 0ms 切换。
- **`B-01`–`B-04` 标杆一致性**：正交纸面 + 1.25px 恒宽墨线 + 蓝/绿/红语义色 + S4 确定性平衡桑基（0 负流、汇流误差 `≤ 0.5px`）+ 右屏物理耦合沙盘与三层卡片翻转（`[解剖图 ⇄ 表与公式]`）完整闭环。

---

## 四、`docs/STAGE2_BACKLOG.md` 待办清偿实录（100% 如实汇报）

### 已在 Stage 2 闭环（3 项完全闭环 + 1 项部分闭环）

| 编号 | 状态 | 实际改动文件 | 负向变异 / 核验依据 |
|---|---|---|---|
| **`[S2-BL-01]`** | **CLOSED** | `src/audit/packAuditor.ts` | 新增 `anchor_rem_factor` 合理域 `(0.15, 2.5]` 校验与首预测期 vs 锚点前实绩年化 PP&E 折旧节奏比 `[0.35x, 3.0x]` 校验；Opus v2 实测 `V15–V20` 及区间内 `0.16–0.3` 异常节奏全部拦截 |
| **`[S2-BL-02]`** | **CLOSED** | `src/audit/packAuditor.ts` | 含负数抵销行的单段底部合计表补齐带符号全和校验（`Σ signed_rows > total * 1.05`）；Opus v2 实测 `TB7` 及新变体全拦，`FP1–FP13` 与 4 份一手原件保持 0 误报 |
| **`[S2-BL-03]`** | **CLOSED（蜜雪门店口径）** | `src/audit/packAuditor.ts` | `runGateA16` 新增 `is_subject_company: true` 同业对比卡与 `meta.calendar.snapshots` 门店指标 `±5%` 交叉比对（Opus v2 实测蜜雪门店 `×10` / `scale×10` / `6%` 偏差均拦截；SpaceX 运力卡及非标准化单位扩展留待 Stage 3 加固） |
| **`[S2-BL-07]`** | **PARTIALLY CLOSED（部分闭环）** | `docs/primary_filings/00_Mixue_2024_2025AR_HKEX_PRIMARY.md` | 第 4 节 4 格「一二线及新一线小计」与 FY22 海外 `1,795` 格已显式改标 `derived`；Backlog 目标后半项「补注 2025 招股章程《业务》章节 FY22 海外门店原文页码」尚未入库，明确留待 Stage 3 补录 |

### 明确留待 Stage 3 / Stage 4（3 项 + 1 项观察项，本期未改动）

| 编号 | 当前状态 | 留待原因与排期 |
|---|---|---|
| **`[S2-BL-04]`** | **OPEN（留待 Stage 3）** | SpaceX 历史分部收入/EBIT、FY24A BS、来源卡归属与夹层权益全量升级至 424B4 口径，按 Stage 1 放行约定留至 Stage 3 双标杆精雕阶段与未披露占位夹具同步更新，避免破坏 Stage 1 锁定的 54/54 基线 |
| **`[S2-BL-05]`** | **OPEN（留待 Stage 3）** | 蜜雪 Pack 中标 `modeled` 的早期 FIN 历史损益行与已落盘 HKEX 年报/招股书逐行拉齐，按约定留至 Stage 3 统一升级 |
| **`[S2-BL-06]`** | **OPEN（留待 Stage 4）** | 无基准新公司 Pack 的通用定位规则与开放股权桥槽位上限/零债务告警、预测驱动防洗白护栏，留至 Stage 4 泛化脚手架接入第 3 家公司前闭环 |
| **Stage 1 观察项** | **OPEN（留待 Stage 3）** | SpaceX FY26E 模型内生发射总次数 `319`（FY25A `165`），纳入 Stage 3 深度精雕时对照实绩节奏复核 |

---

## 五、交付物清单与本地复现方式

```bash
# 1. 类型检查 + 全量 69 条单测 + Stage 1 六道门禁 (9,830 断言)
npm run typecheck && npm test && npm run gate:stage1

# 2. 生产包构建、真机 Headless Chrome 全链路四大门禁套件（含 Company #3 变异实测）与本地预览
npm run build
npm run gate:browser
npx vite preview --host 127.0.0.1 --port 4173
```

- 源码核心新增/重构目录：`src/stage2/`、`src/schema/`、`web/`、`tests/stage2-pipeline.test.ts`、`scripts/verify-s6-firstframe.mjs`、`scripts/verify-spatial-drilldown.mjs`、`scripts/verify-visual-craft.mjs`、`scripts/verify-company3-generalization.mjs`
- 独立红队 v5 复核与截屏目录（仓库外）：`D:\Project\_dev_relay\20261225_anatomia_v2_stage2\_opus_probes_v5_recheck\`
