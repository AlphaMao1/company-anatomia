# Company Anatomia v2.2 · Stage 1 红队放行附带待办清单（Opus 5.5 审阅记录）

> **来源**：Opus 5.5（`kiro/claude-opus-5.5`, XHigh）在 `c28a455` 与 `65023a4` 两轮最终签发审计中确认 Stage 1 核心数理/三表/估值/门禁全部 **PASS**（54/54 单测、9,822 断言、627ms），同时记录了以下 **6 + 1 项非阻断待办**，按放行条件正式登记入库，纳入 Stage 2 / Stage 3 / Stage 4 工程排期。

---

## 一、Stage 2 / Stage 3 可顺手闭环的引擎与审计增强（对应 `VERDICT_c28a455.md`）

1. **[S2-BL-01] `vintage()` 第 5 参（剩余寿命折算系数 `anchor_rem_factor_driver_id`）取值区间护栏与折旧节奏校准检查（Opus `V15–V20`）**
   - **现状**：Stage 1 已在 AST 层强制锁定 5 参纯标识符形式，但尚未限制该驱动节点的取值合理域。若人为把 `d_anchor_rem_factor_ai` 改成 `150` 或把三池系数改成 `0.01`，虽然对每股估值影响 `≤ 1.3%`（仅经折旧税盾），但会让首期 PP&E 折旧严重失真（如单季冲掉 `$89.5B` 净值）。
   - **目标**：在 `schema/model.ts` / `packAuditor.ts` 增加 `anchor_rem_factor` 合理取值区间约束（如 `(0.15, 2.5]`）及与锚点前最近实绩折旧节奏（如 9M26 / 2026H1 年化折旧）的合理性校准检查。

2. **[S2-BL-02] 通用表格审计器对「含负数抵销行的底部合计表」补齐带符号全和校验（Opus `TB7`）**
   - **现状**：当底部合计块包含负数抵销行，且某正数子项被误乘 10× 后仍小于底部合计时，当前逐项上界检查不报警（避免误伤 `FP12` 正常负项表）。
   - **目标**：对含负数行的单段明细块增加带符号全和校验（`Σ signed_rows > total * 1.05`），同时确保 `FP1`–`FP12` 及全部 4 份一手原件仍保持 **0 误报**。

3. **[S2-BL-03] `scene.json` 同业对比卡（`s3_peer_arena.peers`）主体指标交叉对账（Opus `P2–P4`）**
   - **现状**：`packAuditor.ts` 已对 `s3_peer_arena.peers` 巡检来源等级与备注，但尚未把 `is_subject_company: true` 的主体同业卡关键指标（如蜜雪 `63,987` 家门店）与 `meta.calendar.snapshots` 核验值交叉比对。
   - **目标**：在 `runGateA16` 增加主体同业卡与 `meta.snapshots` / 基准值的交叉一致性断言。

4. **[S2-BL-04] SpaceX Pack 历史明细全面升级至 424B4 审计全量口径（Stage 3 标的精雕）**
   - **现状**：Stage 1 为兼容早期 `N2` / `sankey.test.ts` 未披露占位符断言，保留了 `FY23A/FY24A` 的 `space_external_revenue`、`si_revenue` 为 `null`，`FY25A` `si_revenue` 为 `modeled`，以及 `FY24A` 总资产/总负债为 `null`；同时 `space_external_revenue@FY25A` 与 `connectivity_revenue@FY25A` 仍挂在 `10-Q` 来源卡，`FY25A` 权益 `41.325` 含夹层优先股而 `FY23A/FY24A` 不含；历史分部 EBIT 尚未锁定 424B4 Note 20 审计实数（如 FY25A Connectivity 审计为 `4.423` vs 模型 `7.174`）。
   - **目标**：在 Stage 3 精雕双标杆时，统一按已落盘的 `docs/primary_filings/00_SpaceX_424B4_FY23_25_PRIMARY.md` 将上述历史分部收入/EBIT、FY24A BS、来源卡归属及夹层权益口径一次性拉齐，并同步更新 `N2` 测试用例使用专门的合成未披露夹具。

5. **[S2-BL-05] 蜜雪 Pack 历史 `modeled` 损益行与已落盘 HKEX 年报/招股书逐行拉齐（Stage 3 标的精雕）**
   - **现状**：蜜雪 Pack 中标 `modeled` 的部分历史损益行沿用了早期 FIN 汇总值，与已落盘的 `docs/primary_filings/00_Mixue_2024_2025AR_HKEX_PRIMARY.md` 有尾差（如 FY24A 研发 `0.74` vs 原件 `1.0487`；FY25A 销管费 `32.184` vs 原件 `31.184`；FY22A/FY23A 所得税 `5.35/8.59` vs 原件 `6.45/9.67`；FY22A–FY24A 总资产/负债/权益在 2025 年报第 5 页五年概要已有完整审计披露）。
   - **目标**：在 Stage 3 拉齐上述历史行并同步升级为 `audited` + `SRC-MIXUE-HKEX-2025AR`。

6. **[S2-BL-06] 无基准新公司 Pack 的通用信任与定位守卫加固（Stage 4 泛化前闭环）**
   - **现状**：`SUSPECT_SECONDARY_LOCATOR_RE` 目前硬编码匹配两个历史二手文件名；无基准包路径上仍有 `BR9/BR12/BR13`（开放槽位上限与零债务告警）、`T8`（预测驱动标 `official`）、`T9`（无基准稀释股数 scale 合理性）与完整假冒 SEC 卡片的边界待加固。
   - **目标**：在 Stage 4 接入第 3 家公司 Pack 之前，将二次文件定位检测泛化为基于文件元信息/目录规范的通用规则，并补全无基准包的股权桥与驱动标签硬护栏。

7. **[S2-BL-07] `00_Mixue_2024_2025AR_HKEX_PRIMARY.md` 第 4 节 5 个派生汇总数的标签/出处细化（Opus `VERDICT_65023a4.md` #4）**
   - **现状**：第 4 节门店表中的「一二线及新一线小计」4 格（为三档城市之和）及 FY22 海外门店 `1,795`（`= 28,983 - 27,188`）算术完全准确，但在当前下载的 5 份 PDF 摘录中无逐字原行。
   - **目标**：在 Stage 2/3 将小计行标 `derived (exact sum)`，并为 FY22 海外门店补注 2025 招股章程《业务》章节原文页码。

---

> **Stage 2 实施优先级提示**：Stage 2 的首要任务是交付 **统一 3D/2.5D/2D 渲染管线与三屏旗舰交互工作台（通过 `A-19`–`A-23` 与 `B-01`–`B-04`）**；上述待办中 `[S2-BL-01]`、`[S2-BL-02]`、`[S2-BL-03]`、`[S2-BL-07]` 属于轻量高价值顺手项，**不要为了改 Pack 历史数破坏 Stage 1 已锁定的 54/54 单测与 9,822 断言基线**（`[S2-BL-04]`、`[S2-BL-05]` 明确留给 Stage 3 统一升级）。
