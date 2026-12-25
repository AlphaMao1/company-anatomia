# Company Pack 契约字典、注册点与五大行业原型映射

本文档与引擎仓库 `./company-anatomia`（`<engine-repo-path>`）的 `src/schema/*.ts`、`src/audit/packAuditor.ts` 和 `web/packs/registry.ts` 保持 1:1 精确对齐，作为编写新公司 Pack 的唯一结构参考。

---

## 一、目录结构与引擎精确注册点

### 1. 标准 Pack 目录树
```text
<engine-repo-path>/
├── docs/primary_filings/
│   └── 00_<Slug>_PRIMARY.md            # 法定一手财报摘录（供 N21/N23 反扫校验）
└── packs/<company-slug>/
    ├── meta.json                       # 标的元数据、6+1 标准层名、期间/残缺年/快照、来源卡、表外指标
    ├── scene.json                      # S1–S6 类型化模板参数、双轴产业链图谱、1:1 同业、S6 爆炸剖面
    ├── model/
    │   ├── drivers.json                # 纯叶子驱动、具名约束节点、定性风险节点、右屏阀门滑块
    │   ├── unit.json                   # S6 单点模型公式节点（10^0 原子与 10^5 细胞）
    │   ├── fleet.json                  # S5 规模运转公式节点（滞后反馈环、产能/门店/机队、折旧前序）
    │   ├── segments.json               # S4 分部营收/现金成本/CapEx/统一 vintage() 折旧与量级校验规则
    │   ├── scenarios.json              # ≥3 套情景预设（base / bear / bull）及可选表格逐年覆写
    │   ├── accounting.json             # 内置最小完备三表核端口、资产池、具名桥接科目、锚点 BS 与历史期
    │   └── valuation.json              # 分部 SOTP 衰减稳态、EV→股权桥、跨币种 fx、联合情景战略因子
    ├── assets/                         # 可选：S6 100% 爆炸母图与双图降级热区图 / .glb 升级资产
    └── custom/                         # 受控扩展槽：已覆盖原型严格保持 0 行 TS/TSX（A-01）
```

### 2. 引擎侧精确注册文件（实码核验）
| 文件路径 | 是否必改 | 改动内容 |
|---|---|---|
| `web/packs/registry.ts` | **必改（唯一强制注册点）** | ① 静态导入新 Pack 的 9 个 JSON 分片；② 将新 slug 加入 `BenchmarkCompanySlug` 联合类型与 `BENCHMARK_COMPANY_SLUGS` 数组；③ 在 `RAW_PACK_BUNDLES` 注册 bundle（`customTsLines: 0`）；④ 更新 `isRegisteredCompanySlug()` 判断 |
| `web/components/layout/LeftNavigationRail.tsx` | **新增 ≥3 家公司时更新** | 展开态已动态遍历 `companies.map(...)`；折叠态快速切换按钮目前为二元切换，接入第 3 家公司时改为按 `BENCHMARK_COMPANY_SLUGS` 索引循环切换 `(idx + 1) % slugs.length` |
| `src/audit/verifiedBenchmarks.ts` | 可选（默认 `0` 改动） | Stage 3 已落地全套无基准通用守卫（`N23`–`N26`），新公司无需修改本文件即可跑全量审计；若升格为永久回归标杆再补录一手真值表 |
| `scripts/run-stage1-gate.mjs` | 可选（默认 `0` 改动） | 保持既有双标杆回归；`validate_pack.py` 会自动对目标 `--pack <slug>` 独立调用 `loadCompanyPack` + `compileCompanyPack` + `runGateA13..A18` |

---

## 二、逐分片核心契约指南

### 1. `meta.json`（`src/schema/meta.ts`）
- `schema_version`: 固定 `"2.2.0"`；`slug`: 小写 kebab-case（`/^[a-z0-9-]+$/`）。
- `archetype`: 必须是五选一合法枚举：
  `aerospace_and_ai_infra` | `franchise_supply_chain_retail` | `heavy_manufacturing` | `ai_foundation_and_cloud` | `platform_marketplace`。
- `accounting_profile`: `US_GAAP`（经营租赁进 OCF）或 `IFRS_HKFRS16`（租赁本金进 CFF）。
- `layer_titles`: 必须逐字匹配标准 6+1 名称：`01 市场空间` / `02 产业链条` / `03 同业对比` / `04 公司财务` / `05 规模运转` / `06 单点模型` / `∑ 估值与三表`；公司个性化描述写在 `layer_subtitles`。
- `spot_price.currency` 必须等于 `trading_currency`；`current_diluted_shares` 仅填当前完全稀释总股本（SBC 在估值中不二次稀释）。
- `debt_status_statement`: 严谨表述有息债务；若锚点 BS `notes_and_bank_debt > 0`，严禁在文案中写“零负债/零借款”（`BR13` 拦截）。

### 2. `model/drivers.json`（`src/schema/model.ts` & `src/schema/valves.ts`）
- **纯叶子驱动（`drivers[]`）**：无上游公式入边；携带 `unit`、`scale`、`currency`、`measure_kind`、`default_value`、`tag`、`source_id`。
- **具名约束节点（`constraints[]`）**：必须声明 `target_expr` 及至少一个 `min_expr` / `max_expr`；极值压测（全最小/全最大）下整个模型须至少触发 1 处具名约束徽标（`A-18`）。
- **阀门滑块（`valves[]`）**：
  - 每个阀门唯一绑定 1 个 `kind: "driver"` 叶子节点（禁止绑定公式节点）；
  - 三类语义：`ramp_target`（含 `target_period_id`、`ramp_shape: linear|s_curve|cagr`、`start_anchor_value`）、`run_rate_level`（`apply_to_stub_remainder`、`annual_drift_pct`）、`event_timing`（整数年份）；
  - 宪法上界包络公式：`max >= max(k * base_anchor, 1.5 * max(同 horizon 指引), 2 * max(历史实数))`（`k ∈ [1.5, 10]`），受物理硬上限（如概率/自产率 `≤ 100%`、WACC）封顶时必须写明 `anchors.physical_cap_reason`；
  - `piecewise_domain`（`hist_min <= hist_max` 落于 `[min, max]` 内）、`reasonable_band`（`low < high` 落于 `[min, max]` 内，供龙卷风扫描）、`top_pins`（每层静态置顶 `rank: 1..5`）、4 行 `doc`（`meaning` / `calibration` / `formula` / `transmission`）。

### 3. `model/{unit,fleet,segments}.json`（白名单公式 DSL）
- **唯一允许的白名单函数**（`src/engine/parser.ts`，禁止 `eval` / `new Function`）：
  `where(cond, a, b)`、`min(...)`、`max(...)`、`abs(x)`、`clamp(x, lo, hi)`、`round(x, d?)`、`lag(x, k, initial=...)`、`diff(x, k)`、`growth(x, k)`、`cum_sum(x)`、`sum(...)`、`mean(...)`、`fx(val, rate, "CCY")`、`vintage(capex, life, max_span, anchor_nbv_driver, anchor_rem_factor_driver)`、`fail("reason_code")`。
- **不可算与永不回本**：除零或月净利 `<= 0` 时用 `where(..., fail("zero_denominator"))` 或 `fail("never_payback")`，禁止写 `99.9` 假哨兵数。
- **跨期滞后反馈**：任何商业正负反馈环（如单店回本影响开店节奏）必须通过 `lag(..., 1, initial=...)` 切断同期代数环。
- **统一 5 参纯标识符 `vintage()`（`S2-BL-01`）**：第 4 参必须为 `anchor_nbv_driver_id` 纯标识符，第 5 参必须为 `anchor_rem_factor_driver_id` 纯标识符且默认值落在 `(0.15, 2.5]`；S5 展示与三表内核共用同一 `da_node_id`。

### 4. `model/accounting.json`（内置最小完备三表核）
- `segments[]` 对接各分部 `revenue` / `cash_cogs` / `cash_rd` / `cash_sga` / `sbc` 及归属 `da_allocation_asset_ids`；设置 `sbc_expense_split`（`cogs + rd + sga === 1.0`）。
- `asset_classes[]` 的 `anchor_net_book_value` 之和必须精确等于 `anchor_balance_sheet.ppe_net`（误差 `≤ 1e-4`），且每个池绑定的 `anchor_nbv_driver_id.default_value` 必须与之相等。
- `bridge_items` 6 组（`intangibles_goodwill`、`deferred_revenue`、`lease_rou_and_liab`、`sbc`、`financing_and_dividends`、`other_buckets`）均须显式声明结转模式（`flat` / `ratio_of` / `schedule`）及覆盖 ≥2 张报表的 `links`。
- 锚点资产负债表严格满足 `total_assets === total_liabilities + total_equity`；历史期未披露科目填 `null` + `na_reason: "undisclosed"`。

### 5. `model/valuation.json`（股权桥与股本量纲硬护栏 `BR9/BR12/BR13`、`T9`）
- **EV → Equity 股权桥 9 个唯一槽位（每个槽位至多出现 1 次，符号强制匹配）**：

| `balance_sheet_slot` | 强制 `sign` | 无基准锚点 BS 上限与强制扣减规则（`N25`） |
|---|---|---|
| `cash_and_investments` | `+1` | `≤ cash + short_term_investments + other_non_current_assets`（与 `unconsolidated_investments` 合计亦不得超此上限） |
| `unconsolidated_investments` | `+1` | `≤ other_non_current_assets` |
| `notes_and_bank_debt` | `-1` | 若锚点 BS `notes_and_bank_debt > 0`，桥内必须存在且扣减额 `≥ 95% × BS` |
| `sale_leaseback_debt` | `-1` | 若锚点 BS `sale_leaseback_debt > 0`，桥内必须存在且扣减额 `≥ 95% × BS` |
| `lease_liabilities` | `-1` | 若锚点 BS `lease_liabilities > 0`，桥内必须存在且扣减额 `≥ 95% × BS` |
| `non_controlling_interest` | `-1` | 若锚点 BS `non_controlling_interest > 0`，桥内必须存在且扣减额 `≥ 95% × BS` |
| `post_anchor_declared_dividend` | `-1` | `≤ cash + short_term_investments + other_non_current_assets` |
| `preferred_stock` | `-1` | `≤ total_assets` |
| `other_debt_like` | `-1` | `≤ total_liabilities` |

- **股本 `scale` 与市值合理性护栏（`T9` / `N26`）**：稀释总股本 `value × scale` 须在 `[1e5, 1e12]`，现价 `> 0`，基准 `FV / Spot ∈ [0.25, 4.5]`，`隐含市值 / max(最近审计营收, 锚点总资产, 锚点总权益) ∈ [0.05, 60]`。
- **跨币种 `fx_conversion`**：当 `reporting_currency !== trading_currency` 时必填，并通过 `fx(fair_value_per_share_reporting, rate_node, "TARGET")` 走 AST 编译。
- **联合情景战略因子（`strategic_factors[]`）**：1–6 个因子，笛卡尔积状态数 `≤ 64`；每个因子恰好 1 个 `is_baseline: true`、默认概率之和 `=== 1.0`、配置恰好 `n - 1` 个独立 `probability_valve_id` 概率滑块（余量自动补齐）。

### 6. `scene.json` 类型化视觉枚举表（`src/schema/scene.ts`）
`scene.json` 严禁写原始网格顶点、关键帧时间线或第二套表达式语言，所有 `dsl_expression` 共用主引擎白名单 DSL：

- **S1 `template_id`**：`orbital_globe_shells_3d` | `city_tier_density_terrain_3d` | `compute_grid_topology_3d`。
  使用 `city_tier_density_terrain_3d` 或 `compute_grid_topology_3d` 时可配置 `terrain_zones[]`（2–4 个区域，`accent_tone: amber|cobalt|emerald`，`terrain_archetype: metro_towers|township_shophouses|overseas_archipelago`），并将 `stores_visual_prop` / `ceiling_visual_prop` 绑定到 `visual_bindings[]`（零硬编码上限）。
- **S2 `facility_archetype`（15 种 FT 等距建筑原型）**：
  `semiconductor_cleanroom_fab`、`composite_autoclave_plant`、`metallurgic_foundry_tankfarm`、`precision_electronics_smt`、`chemical_fiber_kiln_plant`、`rf_antenna_anechoic_lab`、`agri_orchard_washing_pavilion`、`aerospace_megabay_campus`、`smart_beverage_megafactory`、`cold_chain_logistics_hub`、`launch_command_tracking_complex`、`ai_supercompute_datacenter_1gw`、`global_gateway_aviation_terminal`、`franchise_streetfront_pavilion`、`dual_brand_coffee_taproom_pavilion`。
  同步配置 `stage_band_labels.{upstream,midstream,downstream}` 与 `edges[]` 双轴 `relation_strength (tier1|tier2|tier3) × evidence_confidence`。
- **S3 `template_id`、`arena_labels` 与 `cad_profile`**：
  三类 1:1 同业竞技模板：`metric_scale_lineup_1to1_3d`（`metric_ruler_unit: "m"`，火箭/硬科技装备，每家同业配 `cad_profile`）、`store_format_chessboard_1to1_3d`（`metric_ruler_unit: "sqm"`，零售连锁店型剖面）、以及 `compute_campus_arena_1to1_3d`（`metric_ruler_unit: "sqm"`，AI 智算中心与数字平台基础设施 1:1 模组对比：高自建比例同业渲染液冷 GPU 机房+屋顶干冷器+变电站+光纤脊梁，低比例 `≤ 0.35` 或大占地 `≥ 120㎡` 反例自动渲染 45° 红斜纹重资产履约大仓与装卸码头）。
  所有非航天/非茶饮标的推荐显式填写 `s3_peer_arena.arena_labels`（7 个类型化字段：`ruler_badge_label`、`subject_model_heading`、`ratio_kpi_heading`、`negative_benchmark_badge`、`capacity_bar_label`、`unit_economics_bar_label`、`ratio_short_label`），彻底隔绝领域文案泄漏（未填时自动回退至航天/茶饮/智算默认文案）。
  主体公司同业卡（`is_subject_company: true`）的 `capacity_metric_value` 与 `unit_price_or_cost_value` 会被 `packAuditor` `S2-BL-03` 自动同 `meta.calendar.snapshots` 与模型单价驱动交叉比对。
- **S5 `template_id` 与 `station_archetype`（7 种参数化 CAD 工位）**：
  `template_id`: `fleet_turnaround_and_vintage_pool_3d` | `city_tier_expansion_grid_3d`；
  `station_archetype`: `launch_catch_conveyor`、`engine_test_cell`、`orbital_dispenser_rack`、`liquid_ai_compute_hall`、`planetary_retail_flywheel`、`smart_syrup_megafactory`、`cold_chain_asrs_hub`。
- **S6 `illustration_kind`（20 种 2.5D 剖面原画部件）、`tab_label` 与 `cost_display_unit`**：
  `illustration_kind`: `rocket_stage1_booster`、`rocket_interstage_grid_fins`、`rocket_stage2_vacuum_expendable`、`rocket_composite_fairing`、`satellite_phased_array_deck`、`satellite_avionics_laser_bus`、`satellite_solar_wing_rail`、`engine_dual_turbopumps`、`engine_regenerative_chamber`、`engine_bell_nozzle`、`datacenter_power_megapack`、`datacenter_liquid_gpu_rack`、`datacenter_thermal_gateway`、`retail_storefront_awning`、`retail_fast_pickup_bar`、`retail_cold_room_contrast`、`beverage_cup_lid_straw`、`beverage_cup_fruit_core`、`beverage_cup_base_value`、`generic_machined_assembly`。
  每个胶囊显式填写 `cost_display_unit`（`$M` / `$B` / `HK$M` / `HK$B` / `€M` / `€B` / `£M` / `£B` / `元` / `万元` / `亿元`），长标题可另配 `tab_label`（≤24 字，避免顶部工具栏生硬截断），并满足 `expected_connected_components === parts.length`、`registration_keypoints.length >= 3`，且 `explode_principal_axis_deg` 与 `parts[].explode_offset_uv` 主轴夹角偏差 `≤ 5°`。

---

## 三、五大行业商业原型映射表

| CLI `--archetype` | `meta.archetype` 枚举 | S1 模板 | S3 模板 | S5 模板 | S6 核心单点胶囊与 `illustration_kind` | 典型 `vintage()` 资产池 |
|---|---|---|---|---|---|---|
| `aerospace-hardtech` | `aerospace_and_ai_infra` | `orbital_globe_shells_3d` | `metric_scale_lineup_1to1_3d` (`m`) | `fleet_turnaround_and_vintage_pool_3d` | 火箭单发 / 单星 / 发动机 BOM（`rocket_*`, `satellite_*`, `engine_*`） | 卫星星座 + 发射场与箭体 |
| `retail-franchise` | `franchise_supply_chain_retail` | `city_tier_density_terrain_3d` | `store_format_chessboard_1to1_3d` (`sqm`) | `city_tier_expansion_grid_3d` | 标准门店账本 vs 高租店 + 单杯剖面（`retail_*`, `beverage_cup_*`） | 智能食品工厂 + 冷链立体仓 |
| `ai-compute-maas` | `ai_foundation_and_cloud` | `compute_grid_topology_3d` | `compute_campus_arena_1to1_3d` (`sqm` + `arena_labels`) | `fleet_turnaround_and_vintage_pool_3d` | 1GW/百兆瓦液冷算力集群 + 百万 Token/大客户账本（`datacenter_*`） | GPU 算力服务器集群 + 液冷机房基建 |
| `heavy-manufacturing` | `heavy_manufacturing` | `compute_grid_topology_3d` | `metric_scale_lineup_1to1_3d` (`m`) | `fleet_turnaround_and_vintage_pool_3d` | 单 kWh 电池 / 整车 / 装备总成 BOM + 单座超级工厂回本（`generic_machined_assembly`, `datacenter_*`） | 超级工厂产线设备 + 模具与工业厂房 |
| `saas-marketplace` | `platform_marketplace` | `city_tier_density_terrain_3d` | `compute_campus_arena_1to1_3d` (`sqm` + `arena_labels`) | `city_tier_expansion_grid_3d` | 单笔订单分账 / 单客户 LTV vs CAC + 席位/商户留存（`datacenter_thermal_gateway`, `retail_fast_pickup_bar`, `generic_machined_assembly`） | 云基础设施与履约节点硬件 |

---

## 四、实战避坑速查（Field-Tested Pitfalls）

- **百分数驱动 vs 概率小数口径**：`drivers.json` 中 `unit: "%"` 的驱动与滑块（含联合情景概率滑块）均按 **`0..100` 百分点**填写（如 `45.0` 表示 45%，引擎编译期自动乘 `0.01`）；而 `valuation.json` 中 `strategic_factors[].outcomes[].default_probability` 使用 **`0..1` 小数**（如 `0.45`，同因子之和精确等于 `1.0`），切勿混用导致概率锁死或量级差 100 倍。
- **S6 `31°` 等距爆炸轴与偏移配方**：3 部件胶囊默认采用 `explode_principal_axis_deg: 31` 搭配 `explode_offset_uv: [-0.154, 0.093] / [0, 0] / [0.154, -0.093]`（`leader_anchor_uv: [0.41, 0.55] / [0.50, 0.50] / [0.59, 0.45]`），既与主轴夹角偏差 `< 0.2°`，又能在 100% 爆炸态下稳定拉开像素间距，杜绝 8-邻域 BFS 连通域粘连降级。
- **历史期 `interest_income >= 0` 非负约束**：`accounting.json` 中 `historical_periods.*.interest_income` 严格要求 `≥ 0`；若财报将利息收入与股权投资公允价值变动净损失合并列报为负值，务必拆出纯利息收入填正数（或 `0`），把公允价值/投资净损益归入可正可负的 `other_non_op_income`。
- **`visual_bindings` 货币量级自动归一化**：当 `scene.json` 的 `dsl_expression` 为复合运算表达式时，`evaluateSceneDslExpression` 会先将每个货币节点乘以自身 `scale` 折算回基准元，再按 `unit_display` 推断输出量级（`万亿 -> 1e12`、`千亿 -> 1e11`、`百亿 -> 1e10`、`亿元/亿 -> 1e8`、`万元 -> 1e4`）。对 `scale: 1e12` 的万亿 GMV 节点写 `c_gmv * 1` 配 `unit_display: "千亿GMV"` 即可直接得到精准 `85.6`（严禁再手工乘 `* 10` 或 `* 10000` 造成百倍/千倍铭牌膨胀）。
