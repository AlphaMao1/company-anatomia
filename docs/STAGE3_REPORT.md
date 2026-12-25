# Company Anatomia v2.2 · Stage 3 双标杆一手财报全量对齐与收官审计加固验收报告

> **分支**：`t3/stage3-filing-alignment-auditor-hardening`（基线 `main` @ `2c5f56a` / `v2.2-stage2-pass`）  
> **覆盖范围**：彻底清偿 `docs/STAGE2_BACKLOG.md` 全部遗留项（`[S2-BL-03]` 扩展、`[S2-BL-04]`、`[S2-BL-05]`、`[S2-BL-06]`、`[S2-BL-07]` 尾项），复核 Stage 1 观察项（SpaceX `FY26E` 内生发射次数 `319`），并落地隔离端口 `--port` 浏览器门禁与 `FY22A–FY25A` S4 历史期实机扫描。

---

## 一、自动化门禁、估值零漂移与隔离端口实测汇总

| 检查项 | 命令 | 实测结果 | 预算 / 要求 |
|---|---|---|---|
| TypeScript 类型检查 | `npm run typecheck` | **PASS**（0 错误） | 0 错误 |
| 全量单元测试（含 `N23–N26` 与合成未披露夹具） | `npm test` | **73 / 73 PASS**（7 套测试，耗时 `1,528 ms`） | 全部通过 |
| Stage 1 六道核心门禁（`A-01`, `A-13`–`A-18`） | `npm run gate:stage1` | **10,023 条断言 PASS**，耗时 **`1,440.1 ms`** | `< 2000 ms` |
| Vite 生产构建 | `npm run build` | **PASS**（2,268 模块，耗时 `6.36s`） | 0 错误 |
| 真机浏览器四大门禁（隔离端口 `4194`） | `node scripts/run-browser-gates.mjs --port 4194` | **4 / 4 套件全绿 PASS**（含 84 视口状态 + **14 组 S4 历史期实机扫描** + Company #3 全 ID 重命名变异构建；`4xx=0, consoleErrors=0, exceptions=0, toNonIndexedWarns=0`；退出后 `:4194` 无 `Listen` 监听，`:4173` 原进程全程未触碰） | 零误差、零碰撞、零 NaN、端口隔离 |
| 双标杆估值基线零漂移 | `gate:stage1` + `tests/gates-a13-to-a18.test.ts` | **SpaceX**：SOTP 基线 **`$129.73`** / 联合期望 **`$184.97`**（交互项 `-0.44`）<br>**蜜雪集团**：SOTP 基线 **`415.31 HKD`** / 联合期望 **`416.72 HKD`**（交互项 `-0.38`） | 与 Stage 1 / Stage 2 签发值逐位一致 |

---

## 二、`[S2-BL-04]` SpaceX Pack 全面升级至 SEC Form 424B4 审计口径

依据已落盘一手原件 `docs/primary_filings/00_SpaceX_424B4_FY23_25_PRIMARY.md`（Form 424B4, CIK `0001181412`, Accession `0001628280-26-042639`, Filed June 12, 2026），在**完全锁定 `2026-09-30` 估值锚点与预测期默认参数（估值零漂移）**的前提下完成以下升级：

1. **分部营收与分部营业利润（Form 424B4 Note 3 & Note 20, pp. F-23 & F-58）**：
   - 在 `src/schema/model.ts`、`src/schema/browserLoader.ts` 与 `src/accounting/kernel.ts` 扩展可选历史字段 `ppe_net`、`deferred_revenue` 与 `historical_segment_operating_income`（严格校对 `source_id` 引用与期间键，保持零公司硬编码）。
   - `packs/spacex-spcx/model/segments.json` 与 `accounting.json` 将 `FY23A / FY24A / FY25A` 三大板块营收、营业利润及 `FY24A / FY25A` 分部 CapEx 全部对齐 424B4 审计实数并标注 `tag: "audited"`、`source_id: "SRC-SPACEX-SEC-S1A-2026"`：

| 指标（`$B`，逐字 `/ 1000`） | FY23A | FY24A | FY25A | 溯源标签 & 来源卡 |
|---|---:|---:|---:|---|
| Space 外部营收 (`space_external_revenue`) | `3.557` | `3.796` | `4.086` | `audited` · `SRC-SPACEX-SEC-S1A-2026` |
| Connectivity 营收 (`connectivity_revenue`) | `3.869` | `7.599` | `11.387` | `audited` · `SRC-SPACEX-SEC-S1A-2026` |
| AI / SI 营收 (`si_revenue`) | `2.961` | `2.620` | `3.201` | `audited` · `SRC-SPACEX-SEC-S1A-2026` |
| **合并营收校验和** | **`10.387`** | **`14.015`** | **`18.674`** | 精确等于 424B4 p. F-6 |
| Space 分部 EBIT | `-0.001` | `+0.021` | `-0.657` | `audited` · `SRC-SPACEX-SEC-S1A-2026` |
| Connectivity 分部 EBIT | `+0.469` | `+2.006` | `+4.423` | `audited` · `SRC-SPACEX-SEC-S1A-2026` |
| AI / SI 分部 EBIT | `-3.973` | `-1.561` | `-6.355` | `audited` · `SRC-SPACEX-SEC-S1A-2026` |
| **合并营业利润校验和** | **`-3.505`** | **`+0.466`** | **`-2.589`** | 精确等于 424B4 p. F-6（0 误差） |
| 分部 CapEx（Space / Conn / AI） | 未披露（`modeled`/`industry`） | `2.032 / 3.498 / 5.633` | `3.832 / 4.178 / 12.727` | `FY24A/FY25A`: `audited` · `SRC-SPACEX-SEC-S1A-2026`（合计 `11.163 / 20.737`） |

2. **`FY24A` 合并资产负债表与跨期夹层优先股+股东权益统一口径（Form 424B4 pp. F-5 & F-8）**：
   - 补齐 `FY24A` 审计资产负债表：`total_assets = 57.062`、`total_liabilities = 31.258`、`cash_and_equivalents = 11.385`、`short_term_investments = 0.800`（`cash_and_investments = 12.185`）、`ppe_net = 21.147`、`total_debt = 13.793`、`deferred_revenue = 10.179`。
   - 统一 `FY23A–FY25A` `total_equity` 为「可赎回可转换优先股（夹层）+ 股东权益合计」以保证严格恒等 `Total Assets = Total Liabilities + Total Equity`：`FY23A = 7.992 + 3.951 = 11.943`、`FY24A = 20.941 + 4.863 = 25.804`、`FY25A = 38.752 + 2.573 = 41.325`（且 `FY25A` `ppe_net = 42.602`、`deferred_revenue = 12.116` 来源卡统一更正为 `SRC-SPACEX-SEC-S1A-2026`）。
   - `FY23A` 确未披露之资产负债表科目（`total_assets`、`total_liabilities`、`cash_and_equivalents`、`total_debt` 等）继续严格保持 `null`（`na("undisclosed")`），绝不填 `0` 伪造。
   - 同步补齐 Form 424B4 MD&A 官方经营指标（`FY23A–FY25A` Starlink 订户 `2.3 / 4.4 / 8.9M`、消费级 ARPU `$99 / $91 / $81`、AI 装机 `0.0 / 0.3 / 0.8 GW`，标 `official` + `SRC-SPACEX-SEC-S1A-2026`）。
3. **合成未披露夹具防削弱回归**：
   - 将 `tests/accounting-and-sankey.test.ts` 的「未披露分部 45° 斜纹占位与 `undisclosed` 瀑布」测试及 `tests/negative-gates.test.ts` `N2` 的「倒推/未披露洗白拦截」迁移至独立合成未披露 Pack 夹具（保留 SpaceX `FY23A` 未披露 BS 洗白拦截），单测防线零削弱。

### Stage 1 观察项物理复核：SpaceX `FY26E` 内生发射次数 `319` vs `FY25A 165`
经逐项核验 `packs/spacex-spcx/model/drivers.json`、`fleet.json`、`segments.json` 与 Form 10-Q MD&A p.39 实绩，确认 **`319` 并非全年重复计数的异常跳变，而是 `Q4E` 期末年化运行产能口径，且下游所有 `FY26E` 财务与卫星流均严格乘以 `0.25` 季度权重**：
- **公式分解**：`c_booster_mfg_launch_cap@FY26E = d_booster_fleet_size(24.47) × (365 / d_booster_turnaround_days(28)) = 318.99 ≈ 319` 次/年（Q4 2026 年化运行产能上限，远低于制造约束 `28 × 25 = 700`）。
- **与 `9M26A` 实绩严格闭合**：
  - Form 10-Q MD&A p.39 披露 **`9M26A` 已实现 Falcon 发射 `110` 次**（商业/政府客户 `29` 次 + 内部 Starlink `81` 次；另加 `3` 次内部 Starship 试飞）。
  - 下游残缺年 `stub_remainder_expr` 全部对 `Q4E` 仅取 `0.25` 季度权重：
    - `space_external_revenue@FY26E` = `9M26A $3.348B` + `0.25 × (c_commercial_launches_fulfilled × $74M + Dragon/HLS)`；
    - `internal_launch_capitalized_cost_b@FY26E` = `9M26A $1.38B` + `0.25 × internal_starlink_launches × $15M`；
    - `conn_sat_capex@FY26E` = `9M26A $4.242B` + `0.25 × (annual_sats_deployed × 单星造价 + internal_starlink_launches × $15M)`；
    - `in_orbit_active_sats@FY26E` = `11,100`（2026-09-30 10-Q 实数）+ `0.25 × (annual_sats_deployed − 11,100 / 卫星寿命)`。
  - **隐含 `FY26E` 全年真实 Falcon 发射次数** = `110 (9M26A)` + `0.25 × 318.99 (79.75 Q4E)` = **`189.75` 次**（较 `FY25A 165` 次同比增长 **`+15.0%`**，高度贴合 2025–2026 发射节奏，无重复计数、无估值偏差）。
- **处理落地**：在不扰动任何公式与估值真值的前提下，已在 `packs/spacex-spcx/model/fleet.json` `total_f9_launches.mechanism` 显式写入上述「Q4E 年化运行产能 (`~319`) × `0.25` 权重 + `9M26A 110` 次 = `FY26E` 全年 `~189.8` 次 (`+15.0% YoY`)」说明，消除读者误解。

---

## 三、`[S2-BL-05]` & `[S2-BL-07]` 蜜雪 Pack 与招股书页码全量对齐

1. **`[S2-BL-05]` 历史 `FY22A–FY25A` 损益表与五年财务概要资产负债表拉齐（`packs/mixue-02097/`）**：
   - 将原使用早期 FIN 近似值（`modeled`）的 `FY22A–FY25A` 研发、销售及分销费用、行政开支、其他收入/收益净额、财务成本、所得税费用、少数股东损益（NCI）及 2025 年报第 5 页五年合并财务状况概要全部对齐至 `HKEX 2025AR / 2024AR / 2025 Prospectus` 原件精确 5 位小数亿元口径（`RMB'000 / 100,000`，`precision: 4`，`tag: "audited"`，`source_id: "SRC-MIXUE-HKEX-2025AR"`）：

| 审计科目（亿元人民币，`RMB'000 / 100,000`） | FY22A | FY23A | FY24A | FY25A |
|---|---:|---:|---:|---:|
| 营业总收入 (`revenue`) | `135.75577` | `203.02465` | `248.28874` | `335.59923` |
| 营业成本 (`cogs`) | `97.28740` | `143.03498` | `167.68667` | `231.08161` |
| 研发开支 (`rd_expense`) | `0.32304` | `0.85000` | `1.04870` | `1.01348` |
| 销售+行政开支 (`sga_expense`) | `12.70937` | `19.29210` | `23.54589` | `31.18415` |
| 资产及金融减值 (`impairment_expense`) | `0.04098` | `0.63886` | `0.00329` | `0.24581` |
| 其他收入及收益净额 (`other_operating_income_net`) | `1.27915` | `2.47632` | `2.19547` | `3.47626` |
| 融资成本 (`interest_expense`) | `0.09190` | `0.14697` | `0.06367` | `0.04931` |
| 应占联营公司溢利/(亏损) (`other_non_op_income`) | `-0.00180` | `0.00196` | `-0.03016` | `0.00051` |
| 所得税开支 (`income_tax_expense`) | `6.44952` | `9.67397` | `13.56380` | `16.23087` |
| 合并年内溢利 (`net_income`) | `20.13091` | `31.86605` | `44.54203` | `59.27077` |
| 非控股权益应占溢利 (`minority_interest_income`) | `0.16376` | `0.49264` | `0.17699` | `0.40373` |
| 母公司拥有人应占溢利 (`net_income - minority_interest_income`) | **`19.96715`** | **`31.37341`** | **`44.36504`** | **`58.86704`** |
| 资产总值 / 负债总额 / 权益总额（2025 AR p. 5） | `99.45356 / 24.66089 / 74.79267` | `145.93566 / 39.98101 / 105.95465` | `197.83322 / 47.22502 / 150.60820` | `307.93625 / 60.24867 / 247.68758` |

   - 同步核对 `FY22A–FY25A` 四个历史年度三表资产恒等式、S4 桑基汇流与毛利瀑布误差全为 `0.000000`；`2026-06-30` 估值锚点保持不动，估值基线 **`415.31 HKD`** / 联合期望 **`416.72 HKD`** 零漂移。
2. **`[S2-BL-07]` 尾项彻底闭环**：
   - 在 `docs/primary_filings/00_Mixue_2024_2025AR_HKEX_PRIMARY.md` 第 4 节补充 **2025 Global Offering Prospectus *Summary* (`p. 6`) & *Business — Our Store Network* (`p. 193`)** 逐页引用，明确 `FY2022` 全球总门店 `28,983` − 中国内地 `27,188` = `1,795`（海外及港澳台精确差额，继续诚实标 `derived (exact difference)`），并新增第 5 节《五年合并财务状况概要（2025 年报第 5 页）》。`N21` 原件表格审计器反扫继续保持 **0 误报**。

---

## 四、`[S2-BL-03]` 全面扩展与 `[S2-BL-06]` 无基准公司通用审计加固

全部新守卫落地于 `src/audit/packAuditor.ts`（及 `src/valuation/dcf.ts` 同步硬约束），且每条守卫均配备独立负向变异单测（`tests/negative-gates.test.ts` `N23`–`N26`）及「无基准剥离版 SpaceX / 蜜雪 `0` 误报」正交校验（`N22`）：

| 编号 | 加固项 | 实现摘要 | 负向变异单测 ID |
|---|---|---|---|
| **`[S2-BL-03]` 扩展** | 主体同业卡跨量纲全指标交叉对账 | 移出 `if (bench)` 块实现全公司泛化；引入 `normalizePeerUnit` 统一归一 `count`/`家`/`店`、`mass_kg`/`ton`/`t`/`kg`、`power_mw`/`GW`/`MW`、`currency`/`$B`/`亿`、`price_per_kg`，交叉比对主体同业卡与 `meta.calendar.snapshots`、单价驱动及 `单发载荷 × $/kg` 对商业发射报价/BOM 节点 | `N23`（SpaceX 运力 `150 ton -> 1500 t`、`price_per_kg` 10× 篡改、蜜雪 `store` 偏差全部拦截） |
| **`[S2-BL-06]` #1** | 通用二级信源定位与 URL / 机构拦截 | 将原 2 个硬编码二手文件名泛化为通用规则：凡声称 `regulatory_filing` 的来源卡，其 `locator` 若指向非 `docs/primary_filings/` 的本地 `.md/.json` 摘要、券商研报/FIN API 转储、或第三方博客/百科域名/非监管机构名称，立即失败 | `N23`（假冒券商研报、FIN dump、非 `primary_filings` 摘要、第三方博客域名全拦截；`HKEXnews` / `SEC EDGAR` 0 误报） |
| **`[S2-BL-06]` #2 (`T8`)** | 无基准预测驱动防洗白守卫 | 禁止任意绑定阀门的预测假设或非锚点预测驱动自标 `audited`/`official`；仅允许显式历史/残缺年锚点实数节点使用官方标签 | `N24`（无基准包内将阀门绑定驱动或非锚点预测驱动标为 `official`/`audited` 全部拦截） |
| **`[S2-BL-06]` #3 (`BR9/BR12/BR13`)** | 无基准股权桥资产负债表上限、去重与零债务核验 | 即使第 3 家公司无任何硬编码基准表：`unconsolidated_investments <= otherNonCurrentAssets`、现金+金融资产合计不得超过锚点现金+短期投资+其他非流动资产、`other_debt_like <= totalLiabilities`、`preferred_stock <= totalAssets`、`post_anchor_declared_dividend <= 可用现金池`；禁止重复现金/债务槽位；锚点 BS `total_debt > 0` 时强制核验债务/租赁/少数股东扣减，拦截虚假零债务声明 | `N25`（开放槽位超限、重复现金槽位、漏扣债务且声称零债务、虚假 `debt_status_statement` 全部拦截） |
| **`[S2-BL-06]` #4 (`T9`)** | 无基准稀释股数 `scale` 与市值合理性守卫 | 校验稀释股数绝对规模 `[1e5, 1e12]`、现价/市值正值、公允价/现价区间 `[0.25, 4.5]`，以及 `mktCap / max(rev, totalAssets, equity)` 处于 `[0.05, 60]`，拦截 `10×` / `1000×` 股数 `scale` 错配 | `N26`（稀释股数 `scale ×1000` 或 `÷1000`、负/零现价全部拦截） |

---

## 五、隔离端口 `--port 4194` 四大浏览器门禁与 `FY22A–FY25A` S4 历史扫描实证

- `scripts/run-browser-gates.mjs` 已支持 `--port <N>` / `--port=<N>` 及 `ANATOMIA_PORT`（默认 `4173`）并将隔离端口统一透传至全部 4 个验证脚本（且子套件间插入 600ms socket 释放间隔）。
- `web/stages/S4CompanyLedgerStage.tsx` 在 `[data-testid="stage-S4"]` 上暴露无视觉侵入遥测属性 `data-period-id`、`data-max-hub-error-px`、`data-waterfall-status`、`data-undisclosed-count`，由 `scripts/verify-visual-craft.mjs` 第 5 节在 `1440×900` 与 `1280×800` 双宽下对 SpaceX (`FY23A`, `FY24A`, `FY25A`) 与蜜雪 (`FY22A`, `FY23A`, `FY24A`, `FY25A`) 共 **14 组历史 S4 状态**实机扫描：

| 公司 × 历史期间（`1440×900` & `1280×800`） | `maxHubErrPx` | 最小有效字号 (`minFontPx`) | SVG 文字碰撞 | 分部瀑布状态 | 未披露占位数 | `NaN` / 截断 |
|---|---:|---:|---:|---|---:|---|
| SpaceX `FY23A` / `FY24A` / `FY25A`（6 组） | **`0.0000 px`** | **`11.5 px`** (`≥ 11px`) | **`0`** | **`reconciled`** | **`0`** | `false` / `0` |
| 蜜雪集团 `FY22A` / `FY23A` / `FY24A` / `FY25A`（8 组） | **`0.0000 px`** | **`11.5 px`** (`≥ 11px`) | **`0`** | **`reconciled`** | **`0`** | `false` / `0` |

- **四大浏览器门禁完整结果（隔离端口 `:4194`）**：
  1. `verify-s6-firstframe.mjs`：**PASS**（12/12 首帧 Match-Cut `err0 = 0.000–0.010px`、`domDelta = 0.00–0.02px`；45° 旋转 Match-Cut `ratio = 1.000`、`bboxDelta = 0px`；折痕下卡片 `scrollAfter = 0`；0 报错）；
  2. `verify-spatial-drilldown.mjs`：**PASS**（24/24 重置胶囊；8/8 悬停网格 0 通用兜底；实采推镜 `lumDelta = 16.38–27.46`；S3→S4 冻结铭牌 `791×82px`；全栈 `Escape` 逆行；0 报错）；
  3. `verify-visual-craft.mjs`：**PASS**（84 视口状态 + **14 组 S4 历史扫描** + 6 S6 真实 8-BFS 与纯零件占版率 `15.9%–27.96%` + 8 旋转碰撞检查 + S2 像素逐字节确定性 `true`；0 截断、0 报错）；
  4. `verify-company3-generalization.mjs`：**PASS**（Company #3 全 ID 重命名零引擎改动变异构建：0 降级态 S6、S3 7 强轮廓差异 `height=40px/avgWidth=21.9px`、S5 `maxDist=0px`、S1 天花板实时响应 `20,000 / 20,000 家`）。
- **端口隔离核验**：退出后检查 `Get-NetTCPConnection -LocalPort 4194` 确认 `:4194` **0 个 `Listen` 监听进程**（完全释放）；`:4173` 原有监听 PID (`15852` / `16448`) 全程未受任何干扰。
