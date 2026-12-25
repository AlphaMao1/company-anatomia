# 视觉标杆红线、双皮肤系统与 `custom/` 0-LOC 策略

本文档汇总 Company Anatomia v2.2 的四大世界级视觉标杆红线（`B-01`–`B-04`）、双皮肤精确参数、桌面三档视口防碰撞契约（`A-19`–`A-23`）以及单核泛化代码预算（`A-01`）。

---

## 一、四大世界级参考标杆硬对标（`B-01`–`B-04`）

交付前将 6 层 + `∑` 总台实机截图与以下 4 条可量化红线逐项核对，任何一层退化为普通 B 端暗黑后台或低多边形“玩具积木”即判定不通过：

| 标杆编号 | 参考标杆 | 作用层级 | 必达视觉与量化红线 |
|---|---|---|---|
| **`B-01`** | **Bartosz Ciechanowski**（*Mechanical Watch* / *Internal Combustion Engine*） | S1 / S5 / S6 | 正交零透视畸变 + 亚光纸面制图明暗（`0.64..1.06` 阶调）+ 裁剪空间恒定 `1.25px` Inverted-Hull 平均法线外轮廓 + `LineSegments2` 锐利折角线 + 零塑料高光；S5 参数化 CAD 工位占幅 `≥ 65%`；S6 纯零件画布占幅 `≥ 15%` 且零遮挡空洞 |
| **`B-02`** | **英国《金融时报》FT Visual & Data Journalism** | S2 产业链 | 上游 → 垂直整合核心 → 下游等距建筑群（15 种 `facility_archetype` 杜绝白灰方块），`1px` 极细四边防碰撞引出线精准指向**真实具名供应商与产地**，辅以自产 vs 外包单位成本截留对比 |
| **`B-03`** | **南华早报 SCMP Infographics**（1:1 比例尺专题） | S3 同业对比 | 严格 1:1 真实米制高度（`m`）或门店面积（`sqm`）比例尺与工程网格；颜色 + 45° 斜纹双编码商业差异（可回收/自产 vs 一次性/重资产）；高空狗腿绕行放大镜引线不穿越兄弟构件 |
| **`B-04`** | **App Economy Insights × Trefis × Research Studio** | S4 / `∑` 总台 | S4 纯 2D 确定性平衡桑基（禁用 `d3-sankey`、禁用 3D 财务图）：`maxHubErrorPx ≤ 0.5px`、有效字号 `≥ 11px`、盈亏切换零断裂、表外指标框在虚线外、未披露分部画 45° 斜纹占位；`∑` 总台展示完整三表、可展开衰减期、IR 真实因果 DAG、Web Worker 龙卷风与 5×5 矩阵 |

---

## 二、双皮肤精确语义变量与排版纪律（`web/styles/tokens.css`）

顶栏 `[现代蓝白 ⇄ 典籍手稿]` 需保证 CSS、SVG 与 WebGL `NoToneMapping + sRGB` 0ms 同步切换：

| 语义槽位 | `studio` 现代蓝白（默认 · 录屏出片优先） | `codex` 典籍手稿（复古长文可选） |
|---|---|---|
| 画布底 `--paper` / 卡片 `--surface` | `#F8FAFC` / `#FFFFFF` | `#F5F1E8` / `#FBF9F4` |
| 侧栏 `--sidebar` / 边框 `--border` | `#FFFFFF` / `1px #E2E8F0` | `#EDE7DA` / `1px #C8BEA8`（双细线） |
| 主字 `--ink` / 次字 `--ink-secondary` | `#0F172A` / `#334155` | `#1E1B16` / `#3D372E` |
| 主高亮 `--prussian` | `#0047AB`（钴蓝） | `#1D4E68`（铁胆青黛） |
| 盈利正向 `--verdigris` | `#15803D`（翡翠绿） | `#1F6350`（植物青绿） |
| 亏损风险 `--danger` | `#DC2626`（语义红） | `#B42318`（朱砂红） |
| 次级提醒 `--ochre` | `#D97706`（琥珀橙） | `#9A6B2F`（赭石） |
| 卡片圆角 / 复古纹理 | `12px` / 隐藏 `.hatch-line` 与 `.vitruvian-ring` | `0px` 锐利直角 / 启用 45° 铜版斜线与维特鲁威圆 |
| 标题字体 / 数字字体 | 现代无衬线 / 全站数字强制 `.tabular-nums-mono` | 宋体/衬线 / 全站数字强制 `.tabular-nums-mono` |

- **可达性双编码（`A-23`）**：绿红亮度对比接近，所有盈利/亏损与正/负变动必须同时携带第二编码（方向/位置 + 45° 斜纹 + `+`/`−` 符号）。
- **零 Emoji 与零解释小字墙**：全站图标统一用 `lucide-react`（`strokeWidth={1.5}`），禁止在 Pack 标题、标签或 UI 混入 Emoji；主画布不堆叠 10–11px 说明段落。

---

## 三、桌面三档视口防截断、防碰撞与性能预算（`A-19`, `A-21`）

`run-browser-gates.mjs` 在 `1280×800`、`1440×900`、`1920×1080` 三档桌面视口 × 双皮肤全矩阵强制执行以下硬门禁：

- **三栏响应几何**：左屏默认 `228px`，进入 S6 自动平滑收拢至 `60px` 图标条，保证 S6 绘图区净宽 `≥ 360px`；右屏沙盘 `340px` 默认展开（可一键折叠为 `44px` 竖条）。
- **零截断与零重叠**：全页 `0` 处省略号截断节点（`scrollWidth <= clientWidth + 2`），顶栏标题 `min-width: max-content` 与期间轴 `0px` 重叠；`turntable-reset-btn` 位于顶栏零遮挡区（24/24 组合 `elementFromPoint` 命中）。
- **静态与旋转态零叠字**：S2 四边引出线卡、S3 铭牌与 S1 地形牌匾在静态及转台旋转 `22°–45°` 下均须 `0` 处文字 Range 碰撞；悬停遥测卡自动避让 KPI 与引出卡，且网格巡检 `0` 通用兜底文案。
- **S4 冻结铭牌与桑基可读性**：S3→S4 顶部冻结铭牌条采用高 DPR 横向裁切（高度 `≥ 56px`、`object-fit: contain`）；S4 桑基按容器 CSS 1:1 像素坐标绘制，最小有效字号 `≥ 11px`、`0` SVG 文字碰撞。
- **交互与性能护栏**：全局单一 WebGL Context（`webglContextCount === 1`）、Canvas DPR 封顶 `[1, 1.5]`、`window` 级非被动 `ctrl+wheel` 拦截防触控板误缩整页、折痕下方 S5 卡片钻取 S6 同步归零 `scrollTop === 0`、S2 双加载 PNG 逐字节确定性（`A-22`）、拖动主路径 `p95 < 16ms`、Web Worker 龙卷风与 5×5 `< 200ms`。

---

## 四、S6 一镜爆炸 2.5D 剖面与 Match-Cut 配准规则（`A-20`）

1. **一次母图 + 连通域切件（零遮挡空洞）**：
   - S6 渲染将蓝图底板（`s6-backdrop-canvas`）与纯零件透明画布（`s6-cutaway-canvas`）物理分离；
   - `100%` 爆炸态母图四边保留 `≥ 12px` 透明留白（`0` 触边裁切像素），纯零件有效占版率 `≥ 15%`，按实际渲染像素执行 **8-邻域真实 BFS 连通域数必须精确等于 `parts.length`**；
   - 若母图发生零件粘连导致连通域数不等，自动降级至 `fallback_dual_hotspots`（同步双图缓存 + `44px` 命中热区）。
2. **双皮肤零重绘预缓存**：
   - 加载期通过 `OffscreenCanvas` 将母图切片对蓝白底（`#FFFFFF`）与宣纸底（`#FBF9F4`）各做一次 multiply 并缓存为 `ImageBitmap`，严禁在 450ms 动效中跑实时 CSS `mix-blend-mode`；语义色偏阈值 `studio ΔE ≤ 2`、`codex ΔE ≤ 6`。
3. **450ms Blueprint Morph 反向配准**：
   - 依据每个胶囊 `≥3` 个 `registration_keypoints` 反解 3D 正交相机终帧姿态，保证主轴角误差 `≤ 2°`、包围盒中心偏差 `≤ 对角线 2%`、尺寸误差 `±5%`、真实 DOM 首帧对齐误差 `< 1px`，并在 S6 中强制引出线仅停靠左侧安全通道（`leader_line_safe_side: "left"`），绝不遮挡右侧 BOM 账本。

---

## 五、`custom/` 0-LOC 预算与模板沉淀策略（`A-01`）

- **常规新公司（覆盖五大原型）**：`packs/<slug>/custom/` 严格保持 **`0` 行 TS/TSX 代码**。所有视觉差异通过 `scene.json` 的类型化字段表达，并在 `validate_pack.py` 中自动统计上报。
- **新行业原型沉淀纪律**：当某个前所未有的行业确实无法由现有 15 种 `facility_archetype`、7 种 `station_archetype` 或 20 种 `illustration_kind` 表达时，不要在 `custom/` 里堆砌一次性私有组件，也不要在引擎代码中按公司 slug 写 `if/else`；应直接把新的通用几何/剖面原语以**纯类型化枚举**沉淀进引擎 `src/schema/scene.ts` 与对应 `web/scene3d/templates/`，并保证 Company #3 全 ID 重命名变异门禁继续 100% 通过。
