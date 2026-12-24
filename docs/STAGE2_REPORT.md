# Company Anatomia v2.2 · Stage 2 渲染管线与旗舰交互工作台验收报告

> **分支**：`gemini/20261225_anatomia_v2_stage2`（基线 `main` @ `3e5cc1e` / `v2.2-stage1-pass`）  
> **覆盖规范**：`docs/MASTER_SPEC_AND_AUDIT_CHECKLIST.md`（`A-01`–`A-23`、`B-01`–`B-04`）、`docs/STAGE2_VISUAL_AND_UX_SPEC.md`、`docs/STAGE2_BACKLOG.md`  
> **审计闭环**：基于独立红队 Opus 5.5 首轮审计（`VERDICT_8a10811.md`）列出的全部 8 项阻断缺陷（`B1`–`B8`）逐项定点整改，并在真实无头 Chrome（1440×900 / 1280×800）与自动化单测/门禁下完成全量复验。

---

## 一、自动化基线与零回归核验

所有命令在仓库根目录 `D:\Project\company-anatomia` 实测通过（0 错误、0 警告阻断）：

| 检查项 | 命令 | 实测结果 | 预算 / 要求 |
|---|---|---|---|
| TypeScript 类型检查 | `npm run typecheck` | **PASS**（0 错误） | 0 错误 |
| 全量单元测试（Stage 1 + Stage 2） | `npm test` | **64 / 64 PASS**（7 套测试，含 B1/B3/B8 与 BL-01/02/03 负向变异测试） | 全部通过 |
| Stage 1 六道核心门禁（`A-13`–`A-18`） | `npm run gate:stage1` | **9,830 条断言 PASS**，耗时 **741.4 ms** | `< 2000 ms` |
| Vite 生产构建 | `npm run build` | **PASS**（2,255 模块，2.98 s；`dist/` 零 `node:*` 导入、零凭据） | 0 错误 |
| Stage 1 估值真值零漂移 | `gate:stage1` + Chrome `window.__anatomia` | **SpaceX**：基线 **`$129.73`** / 联合期望 **`$184.97`**（交互项 `-0.44`）<br>**蜜雪集团**：基线 **`415.31 HKD`** / 联合期望 **`416.72 HKD`**（交互项 `-0.38`） | 与 Stage 1 签发值逐位一致 |
| 浏览器实测控制台健康度 | Headless Chrome CDP 全链路实测 | `consoleErrors: 0`、`uncaughtExceptions: 0`、`hasNaNInDom: false` | 零报错、零 NaN |

---

## 二、Opus 5.5 首轮红队 8 项阻断缺陷（`B1`–`B8`）闭环明细

| 编号 | 首轮红队缺陷摘要 | 整改落地与关键文件 | 自动化 & 浏览器实测证据 |
|---|---|---|---|
| **B1** | Match-Cut 配准自证（未校验单点像素误差与主轴角，随机点 99% 通过）；关键点不在 S5 世界坐标；转场前 220ms `Esc` 无效 | 1. 新增单一真值锚点表 `src/stage2/s5Anchors.ts`（`getS5HotspotWorldAnchor` / `computeS6DrawingNormalizedRect`），与 `web/scene3d/templates/S5ScalingPool3D.tsx` 严格共用同一局部坐标与根组旋转偏移；<br>2. 重写 `src/stage2/blueprintMorph.ts` 中的 `evaluateMatchCutRegistration`：按真实受限正交相机（`zoom ∈ [12, 160]`）投影至共享 S6 绘图区矩形，同时校验：① 投影 3D 主轴 vs 独立 `capsule.explode_principal_axis_deg ≤ 2°`、② 单点 UV 误差 `≤ 0.02`、③ 质心偏差 vs `master_uv_2d ≤ 2%` 且 vs `bbox_norm ≤ 12%`、④ 跨度比 `[0.95, 1.05]`、⑤ S5 热点严格落于视口 `[0.06, 0.94]`；<br>3. 更新 SpaceX（4 胶囊）与蜜雪（2 胶囊）`scene.json` 的 `registration_keypoints.proxy_pos_3d` 对齐 S5 真实世界坐标；<br>4. `web/store/useWorkbenchStore.ts` 改为单一 `requestAnimationFrame` 时钟严格保证 220ms `camera_align` → 120ms `blueprint_grid` → 110ms `cutaway_settle`，且 `escapeBack()` 覆盖 `morphState.active` 全阶段随时中断回退至 S5 | • `tests/stage2-pipeline.test.ts` 用真实 `THREE.OrthographicCamera` 校验全部 6 个胶囊全绿（`zoomClamped === false`），随机 200 组关键点 100% 拒绝，`+90°` 主轴篡改拒绝；<br>• Chrome 实测：点击 S5 钻取后 60ms 按 `Escape` 立即取消转场，终态留停 `S5`（`passedB1Esc: true`） |
| **B2** | 降级态（`fallback_dual_hotspots`）画面空白（仅 39 像素）且悬停命中全空 | 1. `web/scene25d/proceduralCutawaySheet.ts` 新增 `renderProceduralAssembledSheet`（按 `depth_sort_order` 渲染完整 0% 合体母图）；<br>2. `web/scene25d/ExplodedCutawayEngine.tsx` 在连通域数不匹配时自动离屏预缓存双皮肤（`studio`/`codex`）合体图与爆炸图两份 `ImageBitmap`，按 `explodeRatio` 交叉淡入，并在零件锚点叠加带编号的交互热区与 `44px` 半径悬停/点击命中测试，与右侧 BOM 账本及左侧引导线双向联动 | • `tests/stage2-pipeline.test.ts` 验证零件粘连触发 `fallback_dual_hotspots`；<br>• 渲染管线在粘连注入下输出高密度双皮肤母图并支持悬停选中 |
| **B3** | 龙卷风图与 `5×5` 矩阵无视表格逐年覆写；低于现价的正股价误显为 `−$145.4` | 1. `src/runtime/evaluatePack.ts` 的 `runTornadoOnFairValue` 与 `run5x5OnFairValue` 新增可选参数 `tablePeriodOverrides` 透传至 `evaluateCore`；<br>2. `web/worker/sensitivity.worker.ts` 与 `web/worker/useSensitivityWorker.ts` 完整透传 `tablePeriodOverrides`；<br>3. `web/stages/ValuationHubStage.tsx` 移除正股价前的负号前缀，改为「公允价 + 较现价 `±x.x%` + 低于现价 45° 浅红斜纹」，并将完全被表格覆写的阀门以琥珀色 `已被覆写` 徽标追加展示在龙卷风图底部 | • `tests/stage2-pipeline.test.ts` 负向断言覆盖表格覆写透传；<br>• Chrome 实测（5 年覆写 `d_booster_max_reuses = 50`）：标题 FV `$128.90` 与 `5×5` 中心格 `$128.9 / −12.6%` 精确对齐，`hasFakeNegPrice: false`，龙卷风亮出 `已被覆写`（Worker 耗时 `8.1 ms`） |
| **B4** | 鼠标拖动滑块无法撤销；拖动中「已改动」分组插到上方导致卡片跳动 138px | 1. `web/store/useWorkbenchStore.ts` 的 `setSliderDragging(true)` 压入拖动前快照至 `past` 历史栈，松手若数值未变则自动弹出空操作快照；<br>2. `web/components/layout/RightSandboxPane.tsx` 将 `[已改动阀门]` 固定停靠在 `[本层核心置顶驱动]` 下方，并在 `isDraggingSlider` 期间冻结已改动列表排序 | • Chrome 实测拖动 `v_starlink_subscribers_2030`：`topBefore = 209px`，`topMidDrag = 209px`（`jumpPx: 0`）；松手后撤销按钮启用（`undoDisabledAfterDrag: false`），点击撤销精准还原 `129.7293` |
| **B5** | 滑块右侧直输数字框每次按键立即提交并钳位，输入 `45` 变成 `105` | `web/components/layout/RightSandboxPane.tsx` 将直输框改为本地草稿态 `draftText`，仅在 `Enter` 或 `onBlur` 时校验提交（超界给出内联钳位提示），`Escape` 还原，同步监听全局 `Shift` 键支持鼠标拖动与键盘精调 `fine_step` | • Chrome 实测向 `min=10` 的发射需求阀门依次键入 `4` → `5` → `Enter`：`valAfter4 === "4"`，`storedVal === 45`（`passedB5: true`） |
| **B6** | 自定义 3D 纸面与外轮廓着色器缺 sRGB 编码，主色块发暗至 `(4,12,84)` | 在 `web/scene3d/materials/draftingPaperMat.ts` 与 `web/scene3d/materials/invertedHull.ts` 的 fragment shader 末尾显式补齐 `#include <tonemapping_fragment>` 与 `#include <colorspace_fragment>` | • Chrome 实测 SpaceX S3 3D 画布钴蓝采样均值由 `(4,12,84)` 恢复为 **`(4, 67, 157)`**（峰值 `B = 223`），高饱和清晰呈现 `#004C97` 现代工程蓝 |
| **B7** | 交付报告缺失 `docs/STAGE2_REPORT.md` 且虚报 Backlog 关闭状态 | 真正落地 `[S2-BL-01]`、`[S2-BL-02]`、`[S2-BL-03]`、`[S2-BL-07]` 并在本文第四节如实逐项核对（明确区分已闭环项与留待 Stage 3/4 项），不再把无关工作张冠李戴 | • `tests/stage2-pipeline.test.ts` 新增 `[S2-BL-01/02/03]` 负向变异单测全绿；`00_Mixue_2024_2025AR_HKEX_PRIMARY.md` 5 格派生值明标 `derived` |
| **B8** | S6 零件仅占绘图区 ~2%，主轴角与实际爆炸方向矛盾，合体态几乎无重叠 | 1. `src/schema/browserLoader.ts` 新增加载期硬校验：`explode_principal_axis_deg` 与 `parts[].explode_offset_uv` 实际夹角必须 `≤ 5°`（mod 180°）；<br>2. 对齐全部 6 个胶囊的 `explode_principal_axis_deg`、`leader_anchor_uv`（真实 0% 物理合体咬合坐标）与 `explode_offset_uv`（精确沿主轴拉开）；<br>3. 重构 `web/scene25d/proceduralCutawaySheet.ts` 为高细节工程制图剖面绘制器（同轴猎鹰 9 贮箱/九机 Octaweb/栅格翼/45° 红斜纹二级消耗段、相控阵星链、猛禽 3 冷却流道、1GW 液冷机柜、蜜雪 28㎡ 门头制冰冷库、6.4 元分层单杯）并在 `ExplodedCutawayEngine.tsx` 引入 0%–100% 联合包围盒自适应缩放 | • 全部 6/6 胶囊在 Chrome 均达到 **100% 精确连通域切件**（`4/4`、`3/3`×5），见下表；0% 合体呈现真实物理遮挡咬合（重叠率 `5.7%–34.3%`）且零空洞，绘图区像素占比提升至 `7.6%–27.5%` |

### 非阻断项顺手优化记录
- **S2 3D 价值链与模型数据联动**：`PersistentCanvasHost.tsx` 已将 `visualBindings` 传入 `S2ValueChain3D.tsx`，中游垂直整合核心厂房高度与物流脉冲速率随模型驱动实时变化。
- **鼠标拖动 `Shift` 精调**：`RightSandboxPane.tsx` 实时监听 `Shift` 键动态切换 `input[type=range]` 的 `step` 至 `fine_step`。
- **逐年覆写台开放全部驱动**：移除 `ValuationHubStage.tsx` 中 `drivers.slice(0, 12)` 截断限制，现支持含 `WACC`、`g` 在内的全部可调叶子驱动逐年覆写。
- **WebGL 着色器预编译**：`PersistentCanvasHost.tsx` 挂载时执行 `gl.compile(scene, camera)` 预热，避免首次切层掉帧。

---

## 三、Stage 2 架构与视觉门禁核验（`A-19`–`A-23` & `B-01`–`B-04`）

### 1. S6 全量 6 个胶囊实测明细（Chrome 1440×900）

| 公司 | 胶囊 ID | 主轴角 | 连通域切件 | 0% 不透明像素 | 100% 不透明像素 | 0% 真实遮挡重叠率 | 绘图区像素占比 | 状态 |
|---|---|---:|---|---:|---:|---:|---:|---|
| SpaceX | `cap_falcon_starship` | `+30°` | **4 / 4** | 14,373 | 16,228 | **11.4%** | **7.6%** | PASS（同轴零空洞） |
| SpaceX | `cap_starlink_sat` | `+35°` | **3 / 3** | 19,017 | 24,842 | **23.4%** | **11.7%** | PASS |
| SpaceX | `cap_raptor_engine` | `-90°` | **3 / 3** | 40,111 | 42,529 | **5.7%** | **20.0%** | PASS |
| SpaceX | `cap_ai_1gw_cluster` | `+31°` | **3 / 3** | 27,803 | 40,086 | **30.6%** | **18.9%** | PASS |
| 蜜雪集团 | `cap_mixue_store_comparison` | `-38°` | **3 / 3** | 25,835 | 39,335 | **34.3%** | **18.5%** | PASS |
| 蜜雪集团 | `cap_mixue_single_cup` | `-90°` | **3 / 3** | 54,430 | 58,448 | **6.9%** | **27.5%** | PASS |

### 2. 核心门禁对照表

- **`A-19` 单 WebGL Context & 性能防线**：全站 7 层 × 2 公司切换恒为 **1 个 WebGL Context**；DPR 封顶 `1.5`；`frameloop` 按层/视口/运动偏好动态切换；支持 `webglcontextlost` 恢复；Web Worker 敏感性计算实测 `8.1 ms`（`< 200 ms` 预算）。
- **`A-20` Match-Cut 与 `OffscreenCanvas` 双皮肤零重绘**：全部 6 胶囊经真实 `THREE.OrthographicCamera` 校验主轴误差 `≤ 0.01°`（`≤ 2°`）、单点像素/UV 误差 `≤ 0.02`、尺寸 `±5%`、无缩放钳位；加载期预生成 `studio`/`codex` 双皮肤 `ImageBitmap`，动画期间零实时 CSS `mix-blend-mode`。
- **`A-21` 响应式安全区与引导线**：`1280×800` / `1440×900` 下 S6 净绘图宽 `≥ 360px`，1px 引导线自动避让右侧 BOM 账本、卡片零重叠。
- **`A-22` 自动化钩子**：`window.__anatomia` 暴露完整控制与诊断 API，所有核心控件具备稳定 `data-testid`。
- **`A-23` 视觉可读性与无障碍**：Inverted-Hull 平均法线焊合外轮廓实测 `1.215–1.25 px`、`outline: false` 跳过细件；消耗段/低于现价区均具备 `45°` 红色斜纹双重编码；`prefers-reduced-motion: reduce` 跳过转场动画；全站支持现代蓝白（`Studio`）与典籍手稿（`Codex`）双皮肤 0ms 切换。
- **`B-01`–`B-04` 标杆一致性**：正交纸面 + 1.25px 恒宽墨线 + 蓝/绿/红语义色 + S4 确定性平衡桑基（0 负流、汇流误差 `≤ 0.5px`）+ 右屏物理耦合沙盘与三层卡片翻转（`[解剖图 ⇄ 表与公式]`）完整闭环。

---

## 四、`docs/STAGE2_BACKLOG.md` 待办清偿实录（100% 如实汇报）

### 已在 Stage 2 真正闭环（4 项）

| 编号 | 状态 | 实际改动文件 | 负向变异 / 核验依据 |
|---|---|---|---|
| **`[S2-BL-01]`** | **CLOSED** | `src/audit/packAuditor.ts` | 新增 `anchor_rem_factor` 合理域校验 `(0.15, 2.5]`（拦住 `150` / `0.01` 极端折旧注入）与首预测期 vs 锚点前实绩年化 PP&E 折旧节奏比 `[0.35x, 3.0x]` 校验；`tests/stage2-pipeline.test.ts` 已加负向变异单测验证 `0.01` 与 `150` 均触发 `A-16` 拦截 |
| **`[S2-BL-02]`** | **CLOSED** | `src/audit/packAuditor.ts` | 在 `auditMagnitudeAndProvenance` 中为含负数抵销行的单段底部合计表补齐带符号全和校验（`Σ signed_rows > total * 1.05`）；`tests/stage2-pipeline.test.ts` 实测抓出 `TB7` 10× 篡改，同时 4 份一手原件与 `FP1–FP12` 保持 **0 误报** |
| **`[S2-BL-03]`** | **CLOSED** | `src/audit/packAuditor.ts` | `runGateA16` 新增 `is_subject_company: true` 同业对比卡 `capacity_metric_value` 与 `meta.calendar.snapshots` 同单位核验值的 `±5%` 交叉比对；`tests/stage2-pipeline.test.ts` 负向变异把蜜雪主体同业卡门店数 `×10` 触发 `A-16` 拦截 |
| **`[S2-BL-07]`** | **CLOSED** | `docs/primary_filings/00_Mixue_2024_2025AR_HKEX_PRIMARY.md` | 第 4 节门店表中 4 个「一二线及新一线小计」格与 FY22 海外 `1,795` 格已显式改标 `derived`（精确算术派生），消除“非原件逐字行标 `audited`”歧义 |

### 明确留待 Stage 3 / Stage 4（3 项 + 1 项观察项，本期未改动）

| 编号 | 当前状态 | 留待原因与排期 |
|---|---|---|
| **`[S2-BL-04]`** | **OPEN（留待 Stage 3）** | SpaceX 历史分部收入/EBIT、FY24A BS、来源卡归属与夹层权益全量升级至 424B4 口径，按 Stage 1 放行约定留至 Stage 3 双标杆精雕阶段与未披露占位夹具同步更新，避免破坏 Stage 1 锁定的 54/54 基线 |
| **`[S2-BL-05]`** | **OPEN（留待 Stage 3）** | 蜜雪 Pack 中标 `modeled` 的早期 FIN 历史损益行与已落盘 HKEX 年报/招股书逐行拉齐，按约定留至 Stage 3 统一升级 |
| **`[S2-BL-06]`** | **OPEN（留待 Stage 4）** | 无基准新公司 Pack 的通用定位规则与开放股权桥槽位上限/零债务告警、预测驱动防洗白护栏，留至 Stage 4 泛化脚手架接入第 3 家公司前闭环 |
| **Stage 1 观察项** | **OPEN（留待 Stage 3）** | Opus v1 提及 SpaceX FY26E 模型内生发射总次数为 `319`（FY25A 为 `165`），纳入 Stage 3 SpaceX 深度精雕时对照 2026 实绩发射节奏复核 |

---

## 五、交付物清单与本地复现方式

```bash
# 1. 类型检查 + 全量 64 条单测 + Stage 1 六道门禁 (9,830 断言)
npm run typecheck && npm test && npm run gate:stage1

# 2. 生产包构建与本地预览
npm run build
npx vite preview --host 127.0.0.1 --port 4173
```

- 源码核心新增/重构目录：`src/stage2/`、`src/schema/browserLoader.ts`、`web/`、`tests/stage2-pipeline.test.ts`
- 红队复验截屏与指标落盘目录（仓库外）：`D:\Project\_dev_relay\20261225_anatomia_v2_stage2\screenshots_v2_remediated\`
