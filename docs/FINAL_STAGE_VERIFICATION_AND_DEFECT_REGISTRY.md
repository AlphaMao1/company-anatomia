# Company Anatomia v2.2 · 收官阶段（Final Stage）：全链路防错、缺陷知识库与泛化验证门禁设计

> **缘起**：用户在检视 Stage 1（历经 6 轮 Opus 5.5 独立红队审计）与 Stage 2（历经 4 轮红队审计 + 真机实测审片 + Carbon Swarm 全层高精 CAD/FT 视觉与空间穿透交互重构）的全部演化后明确指出：即使数学底层已打牢，过程中仍暴露出大量极隐蔽的真缺陷，且后续重构与接入新公司时必然还会暴露新问题。为了真正实现向任意公司**泛化交付**而不再靠人工反复救火，项目正式增设 **收官阶段（Final Stage：全链路防错与自动化验证体系）**，将本轮及未来暴露的所有真实缺陷全部固化为「缺陷知识库 + 不可绕过的自动化门禁」。

---

## 一、历史真实缺陷总账（必须永不复发的血泪清单）

以下全部来自 SpaceX / 蜜雪双标杆开发与红队/实机审片中**真实踩过、真实修过**的缺陷分类，每一类都必须对应至少一条自动化回归门禁：

### A. 数据溯源与反洗白类（Stage 1 红队 v1–v6）
| 缺陷模式 | 真实案例 | 已有 / 待补防线 |
|---|---|---|
| **差额倒推冒充审计实数** | SpaceX FY25A SI 收入、FY23/24 Space 外部收入由合并数倒推却标 `audited` | `A-16` 关键词与机制巡检 + `N2` / `N9` 负向变异 |
| **二手数据源伪装法定原件** | FIN API 摘要 / 券商研报 / 第三方分析文件自标 `regulatory_filing` | 权威等级取交集 + 泛化二级定位/非 `primary_filings/` 目录/第三方域名与机构拦截（`N14`/`N17`/`N22`/`N23`，`[S2-BL-06]` 已闭环） |
| **一手摘录文件自身错抄/派生混标** | `00_Mixue_2024_2025AR_HKEX_PRIMARY.md` 早期 FY22/23 有 17 格错数、5 格小计/差额标 `audited` | 原件算术恒等反扫 + 派生行明标 `derived` + 2025 招股章程 `p. 6`/`p. 193` 原文页码补注（`[S2-BL-07]` 已闭环，`N21` 0 误报） |
| **历史分部/损益沿用早期近似值与夹层权益跨期不一致** | SpaceX `FY23A/FY24A` 分部与 `FY24A` BS 暂空、`FY25A` 挂 `10-Q`、夹层优先股跨期口径不一；蜜雪 `FY22A–FY25A` 研发/SG&A/税费沿用 FIN 近似值 | 双标杆历史明细全量对齐 Form 424B4 & HKEX 2025AR 审计原件（`[S2-BL-04]`/`[S2-BL-05]` 已闭环），独立合成未披露夹具保留 `N2` 与斜纹占位防线，`FY22A–FY25A` S4 实机扫描 0 误差 |
| **未披露格静默填 0** | 蜜雪历史减值/非法定分部 CapEx 填 `0` 标 `audited`/`official` | 强制 `null` + `na` 原因码；历史未披露分部桑基必须画 45° 斜纹占位（`L3`/`B3`，合成未披露夹具回归） |
| **通用表格审计器按样例过拟合** | 漏检「其中：」、表外/列头单位、港交所千元、`US$ bn`、带负数抵销行的 10× 篡改（`TB7`）；误报「合约负债」「股份拆分」与真实 10-Q 33 处 | 格式无关表格审计器 + 带符号全和校验（`[S2-BL-02]` 已闭环）+ 真实 4 份一手原件 0 误报回归（`N3`/`N8`/`N13`/`N19`/`N21`） |
| **展示层指标与核验快照脱节** | `scene.json` 同业对比卡门店数/运力/单价改 10× 不报警 | `[S2-BL-03]` 全量泛化扩展（`normalizePeerUnit` 覆盖门店/运力/功率/营收/单价与 `mass×$/kg`，无基准包同样生效，`N23` 负向变异闭环） |
| **无基准新公司预测驱动洗白、股权桥超限与股数 `scale` 错配** | 第 3 家无硬编码基准包若将预测阀门驱动标 `official`、复制现金槽位、漏扣锚点债务或错配稀释股数 `scale` 存在逃逸风险 | `[S2-BL-06]` 全项无基准硬护栏闭环：`N24`（`T8` 预测驱动防洗白）、`N25`（`BR9/BR12/BR13` 开放槽位 BS 上限/去重/强制扣债与虚假零债务拦截）、`N26`（`T9` 稀释股数 `scale` 与市值合理性拦截） |

### B. 会计勾稽与物理建模类（Stage 1 红队 v1–v6）
| 缺陷模式 | 真实案例 | 已有 / 待补防线 |
|---|---|---|
| **残缺年同列混用口径不闭合** | FY26E 现金流 OCF/CapEx 取全年，CFF/营运资本只取 Q4E/H2E，差 `$35B` | 残缺年双闭合强制校验（全年闭合 + 剩余期闭合，`N4`/`N12`） |
| **分部瀑布与合并 EBIT 脱钩** | 历史分部漏扣 D&A、蜜雪 2026H1 分部含利息导致分部利润之和大于合并 EBIT | `A-15` 分部 EBIT 瀑布恒等校验 + 具名总部未分配项（`N5`/`L4`） |
| **DSL 折旧与三表折旧两套账** | `vintage()` 未接入三表，GPU/卫星寿命滑块影响不到存量 PP&E 折旧；AST 只查 `forecast_expr` 漏查 `period_expressions` 与第 5 参取值 | 统一 5 参纯标识符 `vintage()` 接入全期 + 资产池之和 = `ppe_net` + `[S2-BL-01]` 剩余寿命系数区间 `(0.15, 2.5]` 与折旧节奏比校验（`N15`/`N18`/`N20`） |
| **锚点后首期营运资本断崖 & 现金跨期脱节** | 首预测期应付/存货按错误基数跳变；历史期末现金含理财与下期纯现金期初接不上 | 锚点营运资本锚定与跨期现金结转断言（`N12`） |

### C. 估值、量纲与概率引擎类（Stage 1 + Stage 2 + Carbon Swarm）
| 缺陷模式 | 真实案例 | 已有 / 待补防线 |
|---|---|---|
| **概率滑块单位猜测导致 100× 悬崖** | `v > 1 ? v/100 : v` 导致 1% 概率被当成 100%，估值暴跳 | 显式 `%` 口径 + 概率连续性单测（`N7`）+ 钳位与 `Σp > 100%` 点亮 `probability_sum_cap`（`N10`） |
| **量纲 `scale` 漏检导致 10× 股价错位** | 稀释股数或股权桥改 `scale` 门禁全绿；场景 DSL 漏认「亿」导致蜜雪 SAM 错 10,000× | 基准校验严格比较 `value × scale` + 币种一致性（`N6`/`N11`/`N16`）+ 场景 DSL 全量量纲实测 |
| **股权桥开放集重复计入** | 复制现金项或随意加 +$500B 项不被拦截 | 有基准包闭集校验（`N16`）+ 无基准包全槽位资产负债表上限、去重、强制扣债与零债务告警（`N25`，`[S2-BL-06]` 已在 `dcf.ts` 与 `packAuditor.ts` 双层闭环） |
| **跨分部串扰** | AI 爆发情景串扰 Space / Connectivity 估值 | 跨分部零串扰正交断言（`B8.1`） |
| **`RC-S6-FMT`：S6 单位后缀替换导致 `$B10.44B` 双重单位乱码** | `S6UnitModelStage.tsx` 使用 `unitSuffix.replace('M', '')`，在 `$B` 胶囊（`cap_ai_1gw_cluster`）拼出 `$B10.44B` / `$B2.32B` | 抽离单一真值 `src/stage2/s6UnitFormat.ts`（`resolveS6CapsuleUnitSuffix` / `formatS6PartCostLabel`）+ `tests/stage2-pipeline.test.ts` 全胶囊单测 + `scripts/verify-visual-craft.mjs` 全局 `/\$[BM]\d/` DOM 拦截 |

### D. 3D/2.5D 渲染、着色器与物理配准类（Stage 2 红队 v1–v4 + Carbon Swarm）
| 缺陷模式 | 真实案例 | 已有 / 待补防线 |
|---|---|---|
| **自定义 3D 着色器漏 sRGB 编码** | 缺 `#include <colorspace_fragment>` 导致钴蓝发暗至 `(4,12,84)` | 真实 Chrome WebGL 帧缓冲像素色域采样断言 |
| **Match-Cut 自证与真实屏幕错位 / 首帧空白** | 求解器只验自己假设的矩形，真实屏幕差 250–340px；左栏 `180ms` CSS 过渡 + 异步位图导致 S6 首帧空白滑动 | 共享屏幕坐标真值 + 真实 `THREE.OrthographicCamera` 负向随机点测试 + `scripts/verify-s6-firstframe.mjs` 逐 rAF 首帧 0 空白 `≤ 0.5px` 门禁 |
| **降级态空白不可交互** | 零件粘连进入 `fallback_dual_hotspots` 后仅 39 像素、悬停全空 | 同步双母图缓存 + 44px 热区命中测试 + 粘连变异回归 |
| **Canvas2D 路径状态泄露 & 纸边裁切** | `ctx.restore()` 不恢复路径导致斜纹线在空中描边分裂成 10 块；猛禽喷管/单杯顶底被 620px 纸边截断 | 切件连通域数精确断言 + 880×620 母图四边最小透明留白断言（`≥ 12px`，0 触边像素） |
| **`RC-3D-01`：自定义 `ShaderMaterial` 漏 `USE_INSTANCING` & `InstancedMesh` `args` 重建清零矩阵** | `draftingPaperMat.ts` 未乘 `instanceMatrix` 导致 `InstancedMesh` 卫星全堆在球心 `(0,0,0)`；`args={[geo, mat, count]}` 在双皮肤切换时重建网格冲掉矩阵 | `draftingPaperMat.ts` 补齐 `#ifdef USE_INSTANCING` + JSX `material={mat}` 分离挂载 + `verify-visual-craft.mjs` 双皮肤全层实机截屏验证 |
| **`RC-3D-02`：React 19 下 `@react-three/drei <Html>` 跨层卸载抛 `NotFoundError: removeChild` 及 `demand` 首帧相机滞后** | 从 `S3 -> S1` 切换时 drei `<Html>` 触发未捕获 `removeChild` 崩溃；`frameloop="demand"` 首帧投影前未调 `camera.updateMatrixWorld()` 导致标签错位 | 自研独立非 React 宿主门户 `SceneHtmlAnchor.tsx` / `useStageDomOverlay`（`queueMicrotask` 安全卸载 + 同步 `camera.updateMatrixWorld()`）+ `verify-spatial-drilldown.mjs` & `verify-visual-craft.mjs` 跨层零异常门禁 |
| **`RC-3D-03`：装饰性 `LineSegments2` 1px 线框在真空区抢占 Raycast 及悬停停转 1 帧漂移** | SpaceX S1 地球与前景卫星之间的真空带中，旋转的 `1px` 轨道/激光 `LineSegments2` 触发屏幕空间 Raycast 假阳性，并在 React `hoveredId` 提交前的 1 帧移出光标导致点击落空 | 全量禁用装饰性 `LineSegments2`（折痕线、接缝线、轨道辅助线、容量龙门架）与 Inverted-Hull 背面壳体的 `raycast`，并在 `OrbitalGlobeShellsScene` 引入同步 `instantHoverFreezeRef` 0 帧冻结旋转 + `verify-spatial-drilldown.mjs` 实机点击门禁 |
| **`GFX-02 / GFX-03 / GFX-04`：3D 扁平蜡笔明暗、Draw-Call 膨胀与 S6 仅 `3.5%–5.6%` 画幅占比** | `0.78+0.17*key` 明暗过平；未合并子件膨胀 Draw Call；S6 复用 3 灰盒且正交截面过窄导致 94% 空白 | `0.64..1.06` 工业技术明暗与 4 材质质感 + `mergeGeometries` 预合并 + S6 6 胶囊专属精细剖面与 `SECTION A-A` 制图框（`verify-visual-craft.mjs` 强制 `S6 fillPct >= 6.5%` 且 BFS 精确切件） |

### E. 交互状态、空间穿透与审美红线类（Stage 2 红队 + 用户真机审片 + Carbon Swarm）
| 缺陷模式 | 真实案例 | 已有 / 待补防线 |
|---|---|---|
| **Worker 敏感性漏传表格覆写 & 伪负号** | 龙卷风/`5×5` 无视表格覆写；低于现价正股价误显 `−$145.4` | Worker 覆写透传单测 + Chrome 中心格与标题 FV 逐位对账 + 禁止 `[−-]\$\d` 正则 |
| **滑块拖动跳动/无法撤销 & 直输框竞态** | 拖动中分组插入下跳 138px；按键即钳位（输 `45` 变 `105`）；`Escape` 触发 `blur` 反提交草稿且冒泡退出 S6 | 真实鼠标/键盘 Chrome 回归（跳动 `0px`、单步撤销、`Escape` 取消不退出 S6） |
| **`RC-INT-01`：3D 模板缺失交互事件（点击无效、不往下钻取）** | `S1` 0 事件；`S2` 仅悬停变色无 `onClick`；`S3` 仅切换局部孤立描边态；`S5` 仅 `0.24u` 小八面体可点而主周转环与折旧池全死 | 全模板接入 `onHoverTelemetry` / `onDrilldown` + `PersistentCanvasHost` `<SceneRaycastCatchAll>` 兜底 + `scripts/verify-spatial-drilldown.mjs` 真鼠标点击 `<canvas>` 全链路穿透门禁 |
| **`RC-INT-02`：`escapeBack` 仅处理 `S6 -> S5` 导致多层退回断链** | `useWorkbenchStore.ts` `escapeBack` 硬编码仅在 `S6` 生效，在 `S5/S4/S3/S2/VALUATION` 按 `Esc` 完全无响应 | `src/stage2/spatialInteraction.ts` `getEscapeStepBackLayer` 完整逆栈（`S6->S5->S4->S3->S2->S1` + `VALUATION->lastSpatialLayer`）+ 单测与 Chrome 连续 6 次 `Escape` 实测门禁 |
| **`RC-INT-03`：缺少 ~380ms 光学推镜、转台拖拽与点击未区分及 `demand` 停帧饿死动画** | 点击无镜头推入反馈；父容器若用 `setPointerCapture` 会劫持 `<canvas>` `click`；`S2/S3` `frameloop="demand"` 饿死转台与推镜过渡 | `window` 指针追踪 `> 5px` 转台旋转 vs `<= 5px` 点击钻取守卫 + 380ms 光学推镜（`S3->S4` 在 `t=0ms` 预冻结完整同业铭牌位图）+ 转台/推镜态自动切 `frameloop="always"` |
| **`RC-INT-04`：S4 桑基无 `S4->S5` 钻取且 SVG `<g>` L 型包围盒中心悬空漏点** | S4 无法向 S5 钻取；SVG `<g>`（窄柱 + 顶部偏移文字）联合包围盒中心落在空白区导致点击穿透失效 | S4 桑基流带/节点全量绑定 `S4->S5` 钻取并为节点 `<g>` 铺设透明命中 `<rect>` + `verify-spatial-drilldown.mjs` SpaceX/蜜雪双标杆实点验证 |
| **`RC-S2-DOCK` / `RC-S1-SPIN` / `RC-3D-TEXT`：引导线四边停靠退化、方向性沙盘 180° 翻转与地面贴图文字被墙体切碎** | `LeaderLineOverlay` 忽略 `top/bottom` 导致中游核心挤入左栏交叉；蜜雪 S1 随地球逻辑 360° 旋转露出背板；地面 `CanvasTexture` 文字被 3D 模型遮挡切半与斜向模糊 | 4 侧零交叉 `LeaderLineOverlay` + 蜜雪 S1 方向锁定（`±0.019 rad` 微摆）+ 地面贴图纯几何网格零文字 + 原生 DOM 牌匾与 `1px` 正交引出线（`verify-visual-craft.mjs` AABB 零碰撞与方向顺序断言） |
| **单一几何体拼“玩具积木”（用户一票否决）** | S1 球面撒圆点冒充星链、S2 白灰方块冒充产业链、S3 圆柱+圆锥冒充 7 强火箭、S5 甜甜圈+糖块共用 | 全层升级为参数化多部件 CAD 总成与 FT 编辑部剖面建筑群（`B-01`–`B-03`），由 `npm run gate:browser` 输出全窗口截屏接触表留档核验 |

### F. 独立红队 v5（`VERDICT_8b6c42b.md`）泛化、排版、交互与门禁完整性闭环（`BLK-1`, `MAJ-1..10`, `MIN-1..7`）
| 缺陷编号 | 缺陷摘要 | 整改落地与永久自动化防线 |
|---|---|---|
| **`BLK-1` (BLOCKER)** | **A-01 单核泛化回退**：S6/S5/S3/S1 引擎模板按 SpaceX/蜜雪字面 ID 分支，导致第 3 家公司重命名 Pack 局部 ID 后退化为灰盒/铅笔火箭/错位热区；蜜雪 S1 门店上限硬编码 `33000/55000/16000` 脱离 DSL 驱动 | 1. 全部视觉造型与绑定上收至 `src/schema/scene.ts` 类型化契约（`s1.terrain_zones`、`s2.stage_band_labels`/`facility_archetype`、`s3.peers[].cad_profile`、`s5.drilldown_hotspots[].station_archetype`、`s6.parts[].illustration_kind`、`s6.capsules[].cost_display_unit`）；<br>2. S1 天花板 100% 绑定 DSL 驱动（覆盖 `d_ceiling_stores_tier12=20000` 实时更新为 `20,000 / 20,000`）；<br>3. 固化永久变异门禁 `scripts/verify-company3-generalization.mjs`（零引擎改动重命名全部 Pack ID 并构建实测）与 `tests/stage2-pipeline.test.ts` 零硬编码静态门禁 |
| **`MAJ-1`** | S2/S3 下 `视角复位` 按钮被两行 KPI 浮标遮挡（10/24 组合无法点击） | 将 `turntable-reset-btn` 提升至 `TopCommandBar` 零遮挡区域并支持画布空白处双击复位；`verify-spatial-drilldown.mjs` 强制验收 `1280/1440/1920 × S1/S2/S3/S5` 全部 24/24 组合 `elementFromPoint` 命中与点击归零 |
| **`MAJ-2`** | S2 引导卡、S6 剖面卡在 `1280/1440/1920` 普遍省略号裁切；`1280` 顶栏标题与期间胶囊重叠 | `LeaderLineOverlay.tsx` 与 S3 铭牌改用可变高度 2–3 行自然换行并实测高度重排；`TopCommandBar.tsx` 标题 `min-width: max-content`、期间轴横向滚动；`verify-visual-craft.mjs` 全局强断言 0 截断节点（`scrollWidth <= clientWidth + 2`）与 `0px` 顶栏重叠 |
| **`MAJ-3`** | S2 左侧卡片遮挡上游厂区；悬停遥测卡撞上右侧引导卡 | `PersistentCanvasHost.tsx` 按视口走廊宽度动态缩放 S2 正交相机使 3D 厂区居中净空；`StageTelemetryOverlay` 采集全量浮层/KPI/S3 铭牌障碍盒执行 0px 重叠寻位 |
| **`MAJ-4`** | S1/S2 悬停遥测大部分落入通用兜底文案（`正交轴测空间组件检视就绪`） | 全子网格标记 `userData.entityId/zoneId/peerId`，`SceneRaycastCatchAll` 解析最近真实 Pack 实体；`verify-spatial-drilldown.mjs` 网格巡检强制 0 通用兜底命中 |
| **`MAJ-5`** | S5 折痕下方卡片点击钻取 S6 后未归零 `scrollTop`，导致工具栏和滑块滚出视口顶部 | `S5ScalingStage.tsx` 与 `S6UnitModelStage.tsx` 统一同步归零 `scrollTop = 0` 并实时测算顶视口布局；`verify-s6-firstframe.mjs` 强验折痕下卡片点击 `scrollTop === 0` 且工具栏完整可见 |
| **`MAJ-6`** | S4 冻结 S3 铭牌条被 `180×34` `object-fit: cover` 裁剪糊成碎片 | `captureS3NameplateBitmap` 紧致裁切高 DPR 横向立面条（`1280×176`），`S4CompanyLedgerStage.tsx` 全宽 `82px` `object-fit: contain` 展示并附全部同业交互胶囊；门禁强验高度 `>= 56px` |
| **`MAJ-7`** | S4 桑基图固定 `1120` `viewBox` 导致 `1280/1440` 下文字缩至 8–10px 且标签互撞 | `S4CompanyLedgerStage.tsx` 改用容器实测 CSS 像素坐标（`1:1` 视图盒）、最小 `11px` 字号与 2D AABB 标签避让；`verify-visual-craft.mjs` 在 `1280/1440/1920` 强验有效字号 `>= 11px` 且 0 SVG 文字碰撞 |
| **`MAJ-8`** | 转台旋转 22°–50° 后 S3 铭牌与 S2 卡片发生 21 处文字重叠与越界 | `S3PeerArena3D.tsx`（含列宽自适应与 7/7 火箭精准对中）与 `mixueUrbanAndRetail3D.tsx` 每帧按投影 `x` 排序执行防重叠重排并合理限幅 S3 方位角；`verify-visual-craft.mjs` 实测旋转态 0 文字碰撞 |
| **`MAJ-9`** | S5 工位方块感与低占比、S6 比例失真与低占比 | S5 重构为 7 类全参数化多部件 Bartosz CAD 工位（占比 `>= 65%`）；S6 升级真实修长航空/机械/门店/单杯剖面并分离纯零件透明画布与蓝图底板（`s6-backdrop-canvas` vs `s6-cutaway-canvas`），全 6 胶囊纯零件占版率 `15.9%–27.96%` |
| **`MAJ-10`** | `npm run gate:browser` 存在多处假绿盲区（推镜重言式、Match-Cut 自证、S6 边框污染填色、仅信丝带字符串、漏测 1920/旋转/折痕下卡片/Company #3） | 全面升级 4 套门禁（`verify-s6-firstframe`、`verify-spatial-drilldown`、`verify-visual-craft`、新增 `verify-company3-generalization`），实采 WebGL 像素亮度增量、非自证 DOM 目标框 vs S6 首帧实测、纯零件像素 8-邻域真实 BFS、84 视口全矩阵与 Company #3 变异实测 |
| **`MIN-1`–`MIN-7`** | S2 像素非确定性（`MIN-1`）、`ctrl+wheel` 未全局拦截（`MIN-2`）、转场后缺点击冷却（`MIN-3`）、S3/S6 引线穿越兄弟构件（`MIN-4`）、S6 成本单位靠首指标猜测（`MIN-5`）、`toNonIndexed()` 控制台告警刷屏（`MIN-6`）、蜜雪 S2 地面航天措辞与 KPI 换行怪异（`MIN-7`） | 分别闭环：需求帧冻结传送粒子相位（S2 双加载 PNG 逐字节一致）；`window` 级非被动 `ctrl+wheel` 守卫；指针位移感知的转场冷却守卫；S3 高空狗腿绕行 + S6 真实零件 AABB 上下通道绕行；`S6UnitModelStage` 端到端透传 `cost_display_unit`/`cost_unit_display`；全仓 `geo.index ? geo.toNonIndexed() : geo.clone()` 守卫（0 告警）；Pack 驱动 `stage_band_labels` 与不拆词 KPI 排版 |

---

## 二、Final Stage（收官验证与泛化防错阶段）架构设计

项目现已落地四道不可绕过的硬防线（其中防线 1、2、3 均已固化为一键脚本 `npm test`、`npm run gate:stage1`、`npm run gate:browser`）：

### 防线 1 · 零橡皮图章的数理与泛化静态门禁（Node 确定性 `< 2s`）
- **保留并扩展 Stage 1 全部门禁（`A-13`–`A-18`，`10,023` 条断言，`1,440 ms`）与负向变异库（`N1–N26`）**；
- **Stage 2 & Stage 3 静态与单测防线（`73/73` 单测）**：覆盖浏览器安全加载器、Match-Cut 逆向正交相机与随机关键点反证、连通域切件与粘连降级、双皮肤 `ΔE`、全场景 DSL 零 `NaN`、单 `<Canvas>` / 0 Emoji / 0 `d3-sankey` / 0 `node:*`、空间穿透层级栈与 `5px` 拖拽守卫、S6 显式 `cost_display_unit` 跨币种格式化（`MIN-5`）、Company #3 全 ID 重命名泛化证明（`BLK-1`）、零引擎硬编码与 `toNonIndexed()` 守卫静态扫描（`A-01`, `MIN-6`），以及合成未披露夹具反洗白/斜纹占位回归；
- **无基准新公司泛化守卫（`[S2-BL-03]` 扩展 + `[S2-BL-06]` 全部已闭环）**：泛化二级定位/URL/机构拦截（`N23`）、预测驱动禁止冒充 `audited`/`official`（`N24` / `T8`）、股权桥资产负债表上限/去重/强制扣债与虚假零债务拦截（`N25` / `BR9/BR12/BR13`）、稀释股数 `scale` 与市值合理性拦截（`N26` / `T9`），并经剥离基准的 SpaceX/蜜雪全包验证 **0 误报**（`N22`）。

### 防线 2 · 真机 Headless Chrome 全链路交互、视觉与 Company #3 变异门禁（`npm run gate:browser` / `--port <N>`）
仓内一键执行 `node scripts/run-browser-gates.mjs --port <N>`（支持 `--port` 或 `ANATOMIA_PORT` 隔离端口，默认 `4173`，Stage 3 已在隔离端口 `:4194` 实测全绿并自动清理退出），串联**四套**无假绿盲区的真实浏览器门禁（`MAJ-10` 闭环）：
1. **非自证首帧 Match-Cut 与多入口合约（`scripts/verify-s6-firstframe.mjs`）**：覆盖 `1440×900` 与 `1280×800` 全部 12 组 S5→S6 胶囊转场，实采 WebGL `blueprint_grid` 帧墨迹并将实渲 DOM 目标框直接对比 S6 纯零件首帧（`domDelta = 0.00–0.02px`，告别求解器自证），并加测 **45° 旋转转台 Match-Cut 等价性**、**旋转态纯 3D 工位点击**、**折痕下方 S5 卡片钻取**（强验 `scrollTop === 0` 与工具栏可见）以及 S6 直输框 `Escape`；
2. **空间穿透、真推镜运动、悬停特异网格与全层重置合约（`scripts/verify-spatial-drilldown.mjs`）**：实采推镜期间 WebGL 帧亮度增量（`lumDelta > 0.5`，告别重言式）、全 4 个 3D 层悬停网格巡检（强制 0 通用兜底命中）、`1280/1440/1920 × S1/S2/S3/S5` 全部 **24/24** 组合 `turntable-reset-btn` `elementFromPoint` 命中与点击归零 + 双击空白画布复位、全窗口 `ctrl+wheel` 拦截（画布/顶栏/右沙盘）、转场冷却守卫（`MIN-3`）、中途中止 `Escape` 相机还原、S4 冻结铭牌条高度 `>= 56px`、以及 `S1→S6` 完整点击链与 `S6→S1` `Escape` 逆栈；
3. **全矩阵视觉工艺、零截断、旋转防叠字、S4 历史扫描、纯零件填色/真 BFS 与像素确定性合约（`scripts/verify-visual-craft.mjs`）**：遍历 `{1280×800, 1440×900, 1920×1080} × {studio, codex} × {SpaceX, 蜜雪} × 7 层` 共 **84 个完整视口状态** + **14 组 S4 历史期实机扫描**（SpaceX `FY23A–FY25A` & 蜜雪 `FY22A–FY25A` × `1440/1280`），硬断言 `webglContextCount === 1`、`dpr <= 1.5`、`0` console/page error、`0` `toNonIndexed` 告警、`0` 截断节点与 `0px` 顶栏重叠、静态与旋转态（22°–45°）`0` 文字 Range 碰撞、S4 桑基有效字号 `>= 11px`（实测 `11.5px`）、`0` SVG 文字碰撞、`balanceErrorPx <= 0.5px`（实测 `0.0000px`）且分部瀑布 `reconciled`、S6 纯零件画布（剥离 `SECTION A-A` 边框）有效占版率 `>= 15%`（实测 `15.9%–27.96%`）且对实际渲染像素运行 **8-邻域真实 BFS === parts.length**、以及 S2 双加载 PNG 逐字节确定性（`A-22`）；
4. **Company #3 全量 ID 重命名变异泛化门禁（`scripts/verify-company3-generalization.mjs`）**：每次跑门禁自动在临时沙箱克隆仓库、零改动引擎仅重命名双包全部局部 ID（zone/entity/peer/part/capsule/hotspot）、执行 `vite build` 并在隔离端口实测：强制 0 处 S6 `"降级态"` 且真实像素 8-BFS 精确匹配、S3 7 强轮廓差异度 `> 0` 且放大镜动态切换非星舰文案、S5 全部重命名工位对齐误差 `< 45px`（实测 `0px`）、以及 S1 重命名区域实时响应 `d_ceiling_stores_tier12 = 20000` 显示 `20,000 / 20,000`。

### 防线 3 & 4 · 活体缺陷登记与收官总验协议（Live Defect-to-Gate Protocol）
1. **当前开放缺陷与待办计数：`0`**（`docs/STAGE2_BACKLOG.md` `S2-BL-01..07` 全部 `CLOSED`，详见 `docs/STAGE3_REPORT.md`）；后续接入第 3 家全新公司 Pack 时暴露的每一个新缺陷，仍必须同步追加至本文档第一章总账并增补自动化探针合入 `tests/` 或 `scripts/verify-*.mjs`；
2. 第 3 家全新公司 Pack 接入后一键跑通 `npm run typecheck` + `npm test` + `npm run gate:stage1` + `node scripts/run-browser-gates.mjs --port <isolated>` 即满足泛化交付签发条件。
