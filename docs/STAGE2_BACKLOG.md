# Company Anatomia v2.2 · 红队放行附带待办清单与全部清偿台账（Opus 5.5 审阅记录）

> **来源**：Opus 5.5（`kiro/claude-opus-5.5`, XHigh）在 `c28a455` 与 `65023a4` 两轮 Stage 1 最终签发审计中确认核心数理/三表/估值/门禁全部 **PASS**（54/54 单测、9,822 断言、627ms），同时登记 **7 项非阻断待办（`[S2-BL-01]`–`[S2-BL-07]`）**。  
> **最新状态（Stage 3 & Final-Stage 收官）**：**7 / 7 全部 `CLOSED`**（`npm test` 73/73 PASS、`npm run gate:stage1` 10,023 断言 PASS、`node scripts/run-browser-gates.mjs --port 4194` 4/4 套件全绿；详见 `docs/STAGE3_REPORT.md`）。

---

## 清偿总览表（`S2-BL-01`–`S2-BL-07` 全部 `CLOSED`）

| 编号 | 待办事项 | 状态 | 闭环阶段 | 关键改动文件 | 自动化验证 / 负向门禁 ID |
|---|---|---|---|---|---|
| **`[S2-BL-01]`** | `vintage()` 第 5 参（`anchor_rem_factor`）区间 `(0.15, 2.5]` 护栏与折旧节奏校准 | **CLOSED** | Stage 2 | `src/audit/packAuditor.ts` | `tests/negative-gates.test.ts` (`N15`, `N18`, `N20`), `gate:stage1` (`A-16`) |
| **`[S2-BL-02]`** | 通用表格审计器对「含负数抵销行的底部合计表」补齐带符号全和校验（`Σ signed_rows > total * 1.05`） | **CLOSED** | Stage 2 | `src/audit/packAuditor.ts` | `tests/negative-gates.test.ts` (`N3`, `N8`, `N19`, `N21` — 0 误报于 4 份一手原件) |
| **`[S2-BL-03]`** | `scene.json` 同业对比卡（`s3_peer_arena.peers`）主体指标跨单位全量交叉对账（门店/运力/功率/营收/单价） | **CLOSED** | Stage 2（门店）→ **Stage 3（全量泛化扩展）** | `src/audit/packAuditor.ts` (`normalizePeerUnit` + 泛化无基准巡检) | `tests/negative-gates.test.ts` (`N22`, `N23`), `gate:stage1` (`A-16`) |
| **`[S2-BL-04]`** | SpaceX Pack 历史 `FY23A–FY25A` 分部收入/EBIT/CapEx、`FY24A` BS、夹层权益统一口径与来源卡归属全面对齐 Form 424B4 | **CLOSED** | **Stage 3** | `src/schema/model.ts`, `src/schema/browserLoader.ts`, `src/accounting/kernel.ts`, `packs/spacex-spcx/model/{segments,fleet,drivers,accounting}.json`, `src/audit/verifiedBenchmarks.ts` | `tests/gates-a13-to-a18.test.ts`, `tests/accounting-and-sankey.test.ts`（合成未披露夹具）, `tests/negative-gates.test.ts` (`N2`), `scripts/verify-visual-craft.mjs`（SpaceX `FY23A–FY25A` S4 实机扫描） |
| **`[S2-BL-05]`** | 蜜雪 Pack 历史 `FY22A–FY25A` 损益行（R&D/SG&A/所得税/NCI）与五年财务概要 BS 逐行对齐 HKEX 2025AR/2024AR/招股书并升为 `audited` | **CLOSED** | **Stage 3** | `packs/mixue-02097/model/{accounting,segments}.json`, `docs/primary_filings/00_Mixue_2024_2025AR_HKEX_PRIMARY.md`, `src/audit/verifiedBenchmarks.ts` | `tests/gates-a13-to-a18.test.ts`, `tests/accounting-and-sankey.test.ts`, `tests/negative-gates.test.ts` (`N21`), `scripts/verify-visual-craft.mjs`（Mixue `FY22A–FY25A` S4 实机扫描） |
| **`[S2-BL-06]`** | 无基准第 3 家公司 Pack 的通用二级文件定位、预测驱动防洗白（`T8`）、股权桥 BS 上限/去重/零债务（`BR9/BR12/BR13`）与稀释股数 `scale` 守卫（`T9`） | **CLOSED** | **Stage 3 / Final Stage** | `src/audit/packAuditor.ts`, `src/valuation/dcf.ts` | `tests/negative-gates.test.ts` (`N22` 零误报证明, `N23`, `N24`, `N25`, `N26`) |
| **`[S2-BL-07]`** | `00_Mixue_2024_2025AR_HKEX_PRIMARY.md` 第 4 节 5 格派生汇总标 `derived` + 补注 2025 招股章程 *Summary* (`p. 6`) & *Business — Our Store Network* (`p. 193`) 原文页码 | **CLOSED** | Stage 2（标签）→ **Stage 3（页码闭环）** | `docs/primary_filings/00_Mixue_2024_2025AR_HKEX_PRIMARY.md` | `tests/negative-gates.test.ts` (`N21` 4 份一手原件 0 误报回归) |

---

## 原始待办明细与逐项闭环记录

1. **`[S2-BL-01]` — CLOSED（Stage 2）**：`src/audit/packAuditor.ts` 实施 `anchor_rem_factor ∈ (0.15, 2.5]` 与首预测期 vs 锚点前实绩年化 PP&E 折旧节奏比 `[0.35x, 3.0x]` 硬校验；通过 `N15 / N18 / N20` 回归。
2. **`[S2-BL-02]` — CLOSED（Stage 2）**：`src/audit/packAuditor.ts` 对含负数抵销行的单段底部合计表补齐带符号全和校验（`Σ signed_rows > total * 1.05`）；通过 `N3 / N8 / N19 / N21` 且对 4 份一手原件保持 0 误报。
3. **`[S2-BL-03]` — CLOSED（Stage 2 + Stage 3 全量扩展）**：Stage 2 先落地蜜雪门店对账；Stage 3 移出 `if (bench)` 并引入 `normalizePeerUnit`，扩展至 SpaceX 运力/载荷、功率、营收、单价与 `mass × $/kg` 交叉对账，由 `N23` 负向变异及 `N22` 无基准 0 误报双重锁定。
4. **`[S2-BL-04]` — CLOSED（Stage 3）**：SpaceX `FY23A–FY25A` 分部营收（`3.557/3.796/4.086`、`3.869/7.599/11.387`、`2.961/2.620/3.201`）、分部 EBIT（`-0.001/+0.021/-0.657`、`+0.469/+2.006/+4.423`、`-3.973/-1.561/-6.355`）、`FY24A/FY25A` 分部 CapEx、`FY24A` 完整 BS（总资产 `57.062` / 总负债 `31.258` / 现金及理财 `12.185` / 固定资产净值 `21.147` / 债务 `13.793` / 递延收入 `10.179`）、跨期统一夹层优先股+股东权益（`11.943 / 25.804 / 41.325`）及来源卡 `SRC-SPACEX-SEC-S1A-2026` 全部对齐；`FY23A` 未披露 BS 科目严守 `null`/`na("undisclosed")`；`N2` 与未披露桑基占位测试迁移至独立合成未披露夹具；估值基线 `$129.73` / `$184.97` 逐位不变；Stage 1 观察项（`FY26E` `319` 为 Q4E 年化运行产能，`9M26A 110 + 0.25×318.99 = 189.75` 全年 Falcon `+15.0% YoY`）已核验并写入 `fleet.json` 机制说明与 `docs/STAGE3_REPORT.md`。
5. **`[S2-BL-05]` — CLOSED（Stage 3）**：蜜雪 `FY22A–FY25A` 研发、SG&A、其他经营净收益、财务成本、所得税、合并净利润、NCI 及 2025 年报第 5 页五年 BS 概要全部按精确 5 位小数亿元口径对齐并升为 `audited` + `SRC-MIXUE-HKEX-2025AR`；估值基线 `415.31 HKD` / `416.72 HKD` 逐位不变；S4 `FY22A–FY25A` 全年 `maxHubErrPx = 0.0000 px`。
6. **`[S2-BL-06]` — CLOSED（Stage 3 / Final Stage）**：`src/audit/packAuditor.ts` 与 `src/valuation/dcf.ts` 完整落地 4 项无基准公司泛化硬护栏，并全部绑定负向变异测试：`N23`（泛化二级文件/URL/机构拦截）、`N24`（`T8` 预测驱动防洗白）、`N25`（`BR9/BR12/BR13` 开放槽位 BS 上限/去重/强制扣债与虚假零债务拦截）、`N26`（`T9` 稀释股数 `scale` 与市值合理性拦截）。
7. **`[S2-BL-07]` — CLOSED（Stage 2 + Stage 3）**：`docs/primary_filings/00_Mixue_2024_2025AR_HKEX_PRIMARY.md` 第 4 节全部派生小计与差额标明 `derived`，并补齐 2025 全球发售招股章程 *Summary* (`p. 6`) & *Business — Our Store Network* (`p. 193`) 的 FY2022 中国内地 `27,188` vs 全球 `28,983`（差额 `1,795`）原文页码索引，同时新增第 5 节五年财务状况概要（2025 AR p. 5）。
