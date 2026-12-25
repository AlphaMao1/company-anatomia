# Company Anatomia v2.2 · 收官阶段（Final Stage）：全链路防错、缺陷知识库与泛化验证门禁设计

> **缘起**：用户在检视 Stage 1（历经 6 轮 Opus 5.5 独立红队审计）与 Stage 2（历经 4 轮红队审计 + 真机实测审片 + Carbon Swarm 全层高精 CAD/FT 视觉与空间穿透交互重构）的全部演化后明确指出：即使数学底层已打牢，过程中仍暴露出大量极隐蔽的真缺陷，且后续重构与接入新公司时必然还会暴露新问题。为了真正实现向任意公司**泛化交付**而不再靠人工反复救火，项目正式增设 **收官阶段（Final Stage：全链路防错与自动化验证体系）**，将本轮及未来暴露的所有真实缺陷全部固化为「缺陷知识库 + 不可绕过的自动化门禁」。

---

## 一、历史真实缺陷总账（必须永不复发的血泪清单）

以下全部来自 SpaceX / 蜜雪双标杆开发与红队/实机审片中**真实踩过、真实修过**的缺陷分类，每一类都必须对应至少一条自动化回归门禁：

### A. 数据溯源与反洗白类（Stage 1 红队 v1–v6）
| 缺陷模式 | 真实案例 | 已有 / 待补防线 |
|---|---|---|
| **差额倒推冒充审计实数** | SpaceX FY25A SI 收入、FY23/24 Space 外部收入由合并数倒推却标 `audited` | `A-16` 关键词与机制巡检 + `N2` / `N9` 负向变异 |
| **二手数据源伪装法定原件** | FIN API 摘要 / 券商研报 / 第三方分析文件自标 `regulatory_filing` | 权威等级取交集 + 禁用二次文件定位（`N14`/`N17`/`N22`）；无基准新公司泛化守卫待在 `[S2-BL-06]` 补齐 |
| **一手摘录文件自身错抄/派生混标** | `00_Mixue_2024_2025AR_HKEX_PRIMARY.md` 早期 FY22/23 有 17 格错数、5 格小计/差额标 `audited` | 原件算术恒等反扫 + 派生行明标 `derived`（`[S2-BL-07]`） |
| **未披露格静默填 0** | 蜜雪历史减值/非法定分部 CapEx 填 `0` 标 `audited`/`official` | 强制 `null` + `na` 原因码；历史未披露分部桑基必须画 45° 斜纹占位（`L3`/`B3`） |
| **通用表格审计器按样例过拟合** | 漏检「其中：」、表外/列头单位、港交所千元、`US$ bn`、带负数抵销行的 10× 篡改（`TB7`）；误报「合约负债」「股份拆分」与真实 10-Q 33 处 | 格式无关表格审计器 + 带符号全和校验（`[S2-BL-02]`）+ 真实 4 份一手原件 0 误报回归（`N3`/`N8`/`N13`/`N19`/`N21`） |
| **展示层指标与核验快照脱节** | `scene.json` 同业对比卡门店数改 10× 不报警 | `[S2-BL-03]` 主体同业卡与 `meta.calendar.snapshots` 交叉对账（待扩展至运力/非标准化单位） |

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
| **股权桥开放集重复计入** | 复制现金项或随意加 +$500B 项不被拦截 | 有基准包闭集校验（`N16`）；无基准包需在 Final Stage 补齐全槽位资产负债表上限与零债务告警（`[S2-BL-06]`） |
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
| **单一几何体拼“玩具积木”（用户一票否决）** | S1 球面撒圆点冒充星链、S2 白灰方块冒充产业链、S3 圆柱+圆锥冒充 7 强火箭、S5 甜甜圈+糖块共用 | 全层升级为参数化多部件 CAD 总成与 FT 编辑部剖面建筑群（`B-01`–`B-03`），由 `npm run gate:browser` 输出 42 张全窗口截屏接触表留档核验 |

---

## 二、Final Stage（收官验证与泛化防错阶段）架构设计

项目现已落地四道不可绕过的硬防线（其中防线 1、2、3 均已固化为一键脚本 `npm test`、`npm run gate:stage1`、`npm run gate:browser`）：

### 防线 1 · 零橡皮图章的数理与泛化静态门禁（Node 确定性 `< 2s`）
- **保留并扩展 Stage 1 全部门禁（`A-13`–`A-18`）与负向变异库（`N1–N22`）**；
- **Stage 2 静态与单测防线（`66/66` 单测）**：覆盖浏览器安全加载器、Match-Cut 逆向正交相机与随机关键点反证、连通域切件与粘连降级、双皮肤 `ΔE`、全场景 DSL 零 `NaN`、单 `<Canvas>` / 0 Emoji / 0 `d3-sankey` / 0 `node:*`、空间穿透层级栈与 `5px` 拖拽守卫、以及 S6 `$10.44B` 单位格式化防回退；
- **无基准新公司泛化守卫（待 Stage 4 闭环 `[S2-BL-06]`）**：通用二次文件识别、预测驱动禁止冒充 `official`、股权桥资产负债表上限与零债务告警。

### 防线 2 · 真机 Headless Chrome 全链路交互与渲染合约套件（`npm run gate:browser`）
仓内一键执行 `node scripts/run-browser-gates.mjs`，串联三套真实浏览器硬件事件与逐帧像素门禁：
1. **首帧与图形配准合约（`scripts/verify-s6-firstframe.mjs`）**：覆盖 `1440×900` 与 `1280×800` 全部 12 组 S5→S6 胶囊转场，强断言 S6 首帧 `0` 空白（`16,185–40,112` 不透明像素）、拉伸比 `1.0000`、3D 宿主 `0` 残影、屏幕关键点误差 `≤ 0.5px`（实测 `0.000–0.010px`）、以及 S6 直输框 `Escape` 取消草稿不退层；
2. **空间穿透、转台检视与滚轮非劫持合约（`scripts/verify-spatial-drilldown.mjs`）**：在 SpaceX 与蜜雪双标杆下通过真实 CDP 鼠标/滚轮/键盘事件，自动验证悬停准星+遥测卡、`> 5px` 拖拽旋转正交转台与 `"视角复位"` 不误触钻取、普通滚轮顺畅下滚页面、真实点击 3D `<canvas>` 逐层穿透 `S1 → S2（含 4 侧引导卡点击）→ S3（含悬停切换 2.6x 动力舱放大镜）→ S4（冻结 S3 比例尺铭牌条）→ S5（桑基节点点击）→ S6（纯 3D 工位点击触发 450ms Blueprint Morph）`，以及连续按 `Escape` 逐级走回 `S6 → S5 → S4 → S3 → S2 → S1` 与 `VALUATION → S3`；
3. **视觉工艺、零叠字与画幅充实度合约（`scripts/verify-visual-craft.mjs`）**：遍历 `双公司 × 7 层 × studio/codex @1440×900 + studio @1280×800` 共 42 个完整视口状态并落盘高清截图与 `visual_craft_report.json`，硬断言 `webglContextCount === 1`、`dpr <= 1.5`、`0` console/page error、`0` Emoji/NaN/`$B\d`、`0` 浮层卡片 AABB 碰撞重叠、蜜雪 S1 方向锁定不翻转、以及 S6 全部 6 胶囊精确连通域切件且 `25%` 爆炸态有效画幅占比 `>= 6.5%`。

### 防线 3 & 4 · 活体缺陷登记与收官总验协议（Live Defect-to-Gate Protocol）
1. 后续 Stage 3 / Stage 4 暴露的每一个新缺陷，必须同步追加至本文档第一章总账并增补自动化探针合入 `tests/` 或 `scripts/verify-*.mjs`；
2. 最终泛化签发前执行「历史缺陷变异回放 100% 拦截」+「第 3 家全新公司 Pack 一键跑通 `npm test` + `npm run gate:stage1` + `npm run gate:browser`」。
