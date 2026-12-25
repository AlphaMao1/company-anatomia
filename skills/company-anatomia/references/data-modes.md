# 双模式取数、一手财报摘录与单元格溯源规范

本文档定义 Company Anatomia v2.2 的数据摄取流水线、法定一手原件摘录格式，以及引擎静态审计器 `src/audit/packAuditor.ts` 强制执行的防洗白规则（`A-02`、`A-13`、`A-16`、`N2`、`N21`、`N23`、`N24`）。

---

## 一、双模式取数路由判定

1. **优先遵循用户指令**：若用户显式要求使用 `fin-api` 或指定离线/本地 PDF 模式，严格遵从。
2. **默认自动判定**：
   - 本机具备 `fin-api` 凭据且标的为已覆盖的 A 股 / 港股 / 美股上市公司 → **Mode A（一手原件为主锚 + `fin-api` 加速补齐）**。
   - 无 `fin-api`、开源泛用环境、或标的为未上市 / 新上市缺库企业 → **Mode B（一手原件 + 本地文档/开源公共通道）**。

> **唯一权威序（两种模式通用）**：**`SEC / 交易所法定原件 > FIN 开放平台 API > 公司官方披露 > 券商深度研报`**。当 FIN API 或券商研报与法定财报原件存在任何口径或数值冲突时，以法定原件为准。

---

## 二、Mode A：一手原件 + `fin-api` 高效取数流程

1. **锁定法定原件（先锚后扩）**：
   - 从 SEC EDGAR（`Form 10-K / 10-Q / 20-F / S-1 / 424B4`）、HKEXnews（年报 / 中期报告 / 招股章程 / 证券变动月报表 FF301）或巨潮资讯提取核心三表、附注分部、PP&E 明细、债务与租赁负债、稀释股本及表外指标（RPO / Backlog / GMV），落盘至 `<engine>/docs/primary_filings/00_<Slug>_PRIMARY.md`。
2. **批量财务与同业（`fin-db` · `deep` 模式）**：
   - 多公司同业横向查询直接使用 `deep` 模式一次拉齐目标与 4–6 家同业近 3–4 个完整财年及最新季/中报，避开 `fast` 模式常见的 `not_matched`。
3. **颗粒度经营指标（`ominigraphsearch:operation`）**：
   - 拉取拆解商业物理的核心运营数据（如门店分线级/开闭店、发射/产能/装机 GW、ARR/活跃用户/Token 调用量等）。
4. **产能与供应链（`ominigraphsearch:capacity` & `supply`）**：
   - `supply` 图谱通常只含反向披露供应商，数量偏薄；必须结合招股书/年报原文与深度研报补齐真实具名上下游企业与产地，用于 S2 `scene.json`。
5. **一手纪要与研报全文（`search` → `fetch`）**：
   - 至少核阅：最新年度/中期报告正文、最新业绩会管理层指引（供滑块 `anchors.guidance_values` 与 `horizon_year`）、1–2 篇深度研报（补齐单件 BOM 与行业均价对比；遵守 `A-24`，来源卡 `excerpt` 仅保留 `≤ 400` 字合规短引文）。

---

## 三、Mode B：无 FIN API 独立取数流程

按 4 级信源阶梯采集并落盘：

1. **Tier 1 · 用户本地一手文件（最高优先级）**：
   - 年报/中报/招股书 PDF、管理层纪要、内部 Deck 或 Excel；用 `markitdown` 提取结构化文本与表格，人工复核关键三表行项后写入 `docs/primary_filings/00_<Slug>_PRIMARY.md`。
2. **Tier 2 · 结构化公共金融数据（若本机已配置 `financial-data-router`）**：
   - 拉取公开上市公司历史三表、股本与 `as-of` 收盘价。
3. **Tier 3 · 定向网络检索（`search_web`）**：
   - 仅锚定交易所披露易（SEC EDGAR / HKEXnews / 巨潮）、公司官网定价页与新闻稿、权威行业机构基准；任何关键事实交叉验证 ≥2 个独立来源，口径冲突并列记录。
4. **Tier 4 · 行业物理推演校准（微观拆解缺口）**：
   - 若法定财报未披露微观成本拆解（如单次推理 GPU 成本、单店月固定租金），允许结合公开硬件/租金/毛利率倒推，但单元格必须标 `tag: "modeled"` + `is_backsolved: true` + `derivation_formula`，绝不冒充 `audited` 或 `official`。

---

## 四、`docs/primary_filings/` 一手摘录规范与 `N21` / `N23` 审计契约

`src/audit/packAuditor.ts` 和 `src/schema/loader.ts` 对法定一手来源执行**交集信任模型（Intersection Trust）**，不会盲信自填的 `authority_tier: "regulatory_filing"`：

### 1. 法定来源卡（`meta.json` `sources[]`）硬校验（`N23`）
声明 `authority_tier: "regulatory_filing"` 的来源卡必须同时满足：
- **本地路径规则**：若为本地文件，路径必须位于 `docs/primary_filings/` 目录下（如 `docs/primary_filings/00_<Slug>_PRIMARY.md`），且磁盘文件真实存在（`loader.ts` `NB3`）；
- **路径与域名黑名单**：`url_or_locator` 不得包含二手摘要/研报/API 转储标识（`FIN_API`、`FINDB`、`OMNIGRAPH`、`SUMMARY`、`SYNTHESIS`、`DIGEST`、`BROKER`、`RESEARCH`、`ANALYST`、`FULL_FINANCIALS`、`BLOG`、`WIKI`、`MASTER_SPEC` 等），且若为 URL 不得指向第三方媒体/博客/行情聚合域名（如 `seekingalpha`、`substack`、`xueqiu`、`eastmoney`、`yahoo`、`bloomberg`、`reuters`、`wikipedia`、`github.com` 等）；
- **提供方与文书号**：`provider` 不得含券商/研究所/FIN/媒体字样；`filing_form` 必须匹配法定文书类型（如 `Form 10-K`、`Form 10-Q`、`20-F`、`S-1`、`424B4`、`6-K`、`8-K`、`Annual Report`、`Interim Report`、`Prospectus`、`Monthly Return`、`FF301`、`年报`、`中期报告`、`招股书`、`公告`）。

### 2. 原件摘录 Markdown 表格写法（`N21` 零误报约定）
`auditMagnitudeAndProvenance()` 会自动反扫 `docs/primary_filings/*.md` 的所有 Markdown 表格，检测子项超父项（含 `×10` 错抄）、带符号求和不一致、跨列无解释 `10×` 跳变与派生项洗白。编写原件摘录时应遵循：
- **头部元数据**：注明 `Primary Source ID`、CIK / 股票代码、Accession / 刊发日期、审计师及统一货币单位（如 `$M` 与精确 `/1000` 换算 `$B`，或 `RMB'000` 与精确 `/100,000` 换算亿元）；
- **列头单位显式标注**：每个数值列在表头注明单位与期间（如 `2026-09-30 ($M)`、`FY2025 ($B)`），避免同列混用不同量纲；
- **显式 `Tag` 列**：法定报表原数标 `audited` 或 `official`；任何由多行相加/相减得到的小计或差额行标为 `derived (exact difference)` 或 `derived`，避免把派生差额标为 `audited`；
- **表下附恒等校验**：在资产负债表和分部表下方列出 `Assets = Liabilities + Equity` 与 `Segment Sum + Elim = Consolidated` 精确对账行。

---

## 五、残缺年（Stub Period）与快照列隔离规则（`A-13`）

- **期间轴纯净性**：`meta.calendar.fiscal_years` 只允许完整会计年度（正则 `/^(?:FY\d{2}|\d{4})[AE]$/`，例如 `FY23A..FY30E`）；严禁将 `TTM`、`2026Q3`、`2026H1`、`9M26` 写入 `fiscal_years` 或 `lag()` 期间链。
- **只读快照列**：季度、半年度和 TTM 数据一律放入 `meta.calendar.snapshots[]`（`kind: "TTM" | "Q" | "H1" | "YTD"`），独立于预测时间轴。
- **残缺年双闭合机制**（适用于年中财报锚定，如 SpaceX `9M26A + Q4E` 或蜜雪 `2026H1 + H2E`）：
  1. 在 `meta.calendar.stub_period` 声明紧跟 `actual_through` 的年度 `period_id`、`realized_fraction + remaining_fraction === 1.0` 及 `balance_sheet_anchor_date`；
  2. 可加流量节点成对声明 `stub_realized_cell`（锁定实数）与 `stub_remainder_expr`（受沙盘驱动的剩余期公式），全期值自动等于 `realized + remainder`；非可加存量/比率节点用 `stub_expr`；
  3. 在 `model/accounting.json` 填写 `stub_realized_statements`（含 `da_ppe`、完整 OCF/CFI/CFF、期初期末现金及分部实数），保证**全年现金流**与**锚点后剩余期现金流**双闭合（`N4`/`N12`）。

---

## 六、单元格元数据与防洗白护栏（`N2`, `N24`）

每个进入模型的单元格遵循 `src/schema/cell.ts` `CellMetadataSchema`：

```json
{
  "value": 18.674,
  "unit": "currency",
  "scale": 1000000000,
  "currency": "USD",
  "measure_kind": "flow",
  "precision": 3,
  "source_id": "SRC-EXAMPLE-10K-2025",
  "tag": "audited",
  "note": "Form 10-K FY2025 Consolidated Statements of Operations"
}
```

### 四级标签与关键红线
| 标签 | 含义 | 合法来源与约束 |
|---|---|---|
| `audited` | 经审计年报/招股书实数 | 仅限核验通过的 `regulatory_filing` 来源卡；`note` 不得出现 `估算/倒推/分摊/约/~/≈/derived from` 等词 |
| `official` | 未经审计法定季报/中报/月报表或官方收盘价 | 财报科目仅限核验 `regulatory_filing`；`meta.spot_price` 允许 `company_official` 或 `fin_api` |
| `industry` | 第三方研报、同业财报或行业基准实测 | 适用于同业对比卡、行业均价、未审计的外部经营估算 |
| `modeled` | 物理公式推导、差额倒推或沙盘假设 | 差额倒推项必须加 `"is_backsolved": true` + `"derivation_formula": "..."` |

- **未披露项绝不填 `0`（`N2`）**：历史年未披露的科目必须写 `"value": null, "na_reason": "undisclosed"`（或 `"not_applicable"`），引擎会自动输出 `na("undisclosed")` 并在 S4 桑基画出 45° 斜纹占位块。
- **无基准预测驱动防洗白（`T8` / `N24`）**：在新增的第 3 家公司 Pack 中，**任何绑定阀门滑块的驱动节点**以及普通预测假设驱动（利润率、增速、税率、周转天数、WACC、折旧年限等）一律标为 `modeled` 或 `industry`，不可标 `audited`/`official`；仅允许未绑定滑块且显式锁定的锚点/残缺期/已宣告事项常量驱动（如 `d_anchor_*`、`d_h1_20xx_*`、`d_declared_*`）引用法定原件并标 `official`。
- **资产池期初净值拆解标签**：若法定附注未直接按模型资产池口径披露各池 PP&E 净值，各资产池的 `anchor_net_book_value` 必须标 `tag: "modeled"` + `is_backsolved: true`，且各池之和严格等于 `anchor_balance_sheet.ppe_net`。
