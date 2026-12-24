import { z } from 'zod';
import { CellMetadataSchema, CurrencyCodeSchema, MeasureKindSchema } from './cell.js';
import { FiscalYearIdSchema, MetaJsonSchema, StandardLayerIdSchema } from './meta.js';
import { ValveSpecSchema } from './valves.js';

/**
 * Modular model shard schemas:
 * model/unit.json, model/fleet.json, model/segments.json, model/drivers.json,
 * model/scenarios.json, model/accounting.json, model/valuation.json.
 */

export const IdentifierSchema = z
  .string()
  .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, 'Identifier must be a valid ASCII variable identifier')
  .refine(
    (id) => !['and', 'or', 'not', 'true', 'false', 'period_year', 'period_index'].includes(id),
    (id) => ({ message: `"${id}" 是公式引擎保留关键字，不可用作节点 ID` }),
  );

function validatePeriodRecordKeys(
  rec: Record<string, unknown>,
  ctx: z.RefinementCtx,
  fieldPath: string,
): void {
  for (const key of Object.keys(rec)) {
    const parsed = FiscalYearIdSchema.safeParse(key);
    if (!parsed.success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: parsed.error.issues[0]?.message ?? `非法会计年度键 "${key}"`,
        path: [fieldPath, key],
      });
    }
  }
}

export const DriverNodeSchema = z
  .object({
    id: IdentifierSchema,
    kind: z.literal('driver'),
    label: z.string().min(1),
    layer: StandardLayerIdSchema,
    unit: z.string(),
    scale: z.number().positive().default(1),
    currency: CurrencyCodeSchema.nullable().default(null),
    measure_kind: MeasureKindSchema,
    default_value: z.number().finite(),
    historical_cells: z.record(z.string(), CellMetadataSchema).default({}),
    stub_realized_cell: CellMetadataSchema.optional(),
    mechanism: z.string().min(1),
    source_id: z.string().min(1),
  })
  .strict()
  .superRefine((node, ctx) => {
    validatePeriodRecordKeys(node.historical_cells, ctx, 'historical_cells');
  });

export type DriverNode = z.infer<typeof DriverNodeSchema>;

export const FormulaNodeSchema = z
  .object({
    id: IdentifierSchema,
    kind: z.enum(['series', 'scalar']).default('series'),
    label: z.string().min(1),
    layer: StandardLayerIdSchema,
    unit: z.string(),
    scale: z.number().positive().default(1),
    currency: CurrencyCodeSchema.nullable().default(null),
    measure_kind: MeasureKindSchema,
    historical_cells: z
      .record(z.string(), CellMetadataSchema)
      .default({})
      .describe('历史会计年度锁定实数单元格（防未来滑块反污染）'),
    actuals_expr: z
      .string()
      .min(1)
      .optional()
      .describe('历史期派生比率/合计公式（仅在未直接提供 historical_cells 时求值）'),
    stub_realized_cell: CellMetadataSchema.optional().describe(
      '残缺年列内已实现锁定部分（如 SpaceX 9M26A 或蜜雪 2026H1 实数）',
    ),
    stub_remainder_expr: z
      .string()
      .min(1)
      .optional()
      .describe('残缺年列内未实现推演部分公式（如 Q4E 或 H2E）；当与 stub_realized_cell 同时存在时，残缺年全期值 = realized + remainder'),
    stub_expr: z
      .string()
      .min(1)
      .optional()
      .describe('残缺年非可加存量/比率节点的专用公式（如期末门店数、单店指标）'),
    forecast_expr: z.string().min(1).describe('预测期确定性白名单 DSL 公式'),
    period_expressions: z.record(z.string(), z.string().min(1)).default({}),
    mechanism: z.string().min(1),
    source_id: z.string().min(1),
  })
  .strict()
  .superRefine((node, ctx) => {
    validatePeriodRecordKeys(node.historical_cells, ctx, 'historical_cells');
    validatePeriodRecordKeys(node.period_expressions, ctx, 'period_expressions');
    if ((node.stub_realized_cell && !node.stub_remainder_expr) || (!node.stub_realized_cell && node.stub_remainder_expr)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `节点 "${node.id}" 的 stub_realized_cell 与 stub_remainder_expr 必须成对出现`,
        path: ['stub_remainder_expr'],
      });
    }
  });

export type FormulaNode = z.infer<typeof FormulaNodeSchema>;

export const ConstraintNodeSchema = z
  .object({
    id: IdentifierSchema,
    kind: z.literal('constraint'),
    label: z.string().min(1),
    layer: StandardLayerIdSchema,
    unit: z.string(),
    scale: z.number().positive().default(1),
    currency: CurrencyCodeSchema.nullable().default(null),
    measure_kind: MeasureKindSchema,
    historical_cells: z.record(z.string(), CellMetadataSchema).default({}),
    target_expr: z.string().min(1).describe('未钳位前的原始目标表达式'),
    min_expr: z.string().min(1).optional().describe('下限约束表达式（触发时亮「触底约束」徽标）'),
    max_expr: z.string().min(1).optional().describe('上限约束表达式（触发时亮「触顶约束」徽标）'),
    mechanism: z.string().min(1),
    source_id: z.string().min(1),
  })
  .strict()
  .superRefine((n, ctx) => {
    validatePeriodRecordKeys(n.historical_cells, ctx, 'historical_cells');
    if (!n.min_expr && !n.max_expr) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: '具名约束节点（kind="constraint"）必须至少声明 min_expr 或 max_expr 之一',
        path: ['min_expr'],
      });
    }
  });

export type ConstraintNode = z.infer<typeof ConstraintNodeSchema>;

export const QualitativeNodeSchema = z
  .object({
    id: IdentifierSchema,
    kind: z.literal('qualitative'),
    label: z.string().min(1),
    layer: StandardLayerIdSchema,
    depends_on: z.array(IdentifierSchema).default([]),
    affects: z.array(IdentifierSchema).min(1),
    mechanism: z.string().min(1),
    open_question: z.string().min(1),
    source_ids: z.array(z.string().min(1)).min(1),
  })
  .strict();

export type QualitativeNode = z.infer<typeof QualitativeNodeSchema>;

export const AnyModelNodeSchema = z.union([
  DriverNodeSchema,
  FormulaNodeSchema,
  ConstraintNodeSchema,
  QualitativeNodeSchema,
]);

export type AnyModelNode = DriverNode | FormulaNode | ConstraintNode | QualitativeNode;

export const HierarchyMagnitudeRuleSchema = z
  .object({
    id: z.string().min(1),
    description: z.string().min(1),
    mode: z.enum(['children_le_parent', 'sum_plus_elim_eq_parent']),
    child_node_ids: z.array(IdentifierSchema).min(1),
    parent_node_id: IdentifierSchema,
    elimination_node_id: IdentifierSchema.optional(),
    tolerance: z.number().nonnegative().describe('披露四舍五入容差（同父节点 scale 口径，如 SpaceX 0.03 代表 ±$0.03B）'),
  })
  .strict();

export type HierarchyMagnitudeRule = z.infer<typeof HierarchyMagnitudeRuleSchema>;

export const UnitShardSchema = z
  .object({
    shard: z.literal('unit'),
    nodes: z.array(z.union([FormulaNodeSchema, ConstraintNodeSchema])).min(1),
  })
  .strict();

export const FleetShardSchema = z
  .object({
    shard: z.literal('fleet'),
    nodes: z.array(z.union([FormulaNodeSchema, ConstraintNodeSchema])).min(1),
  })
  .strict();

export const SegmentsShardSchema = z
  .object({
    shard: z.literal('segments'),
    nodes: z.array(z.union([FormulaNodeSchema, ConstraintNodeSchema])).min(1),
    hierarchy_rules: z.array(HierarchyMagnitudeRuleSchema).default([]),
  })
  .strict();

export const DriversShardSchema = z
  .object({
    shard: z.literal('drivers'),
    drivers: z.array(DriverNodeSchema).min(1),
    constraints: z.array(ConstraintNodeSchema).default([]),
    qualitative_nodes: z.array(QualitativeNodeSchema).default([]),
    valves: z.array(ValveSpecSchema).min(1),
  })
  .strict();

export const ScenarioPresetSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    description: z.string().min(1),
    valve_overrides: z.record(z.string(), z.number().finite()),
    table_period_overrides: z
      .record(z.string(), z.record(z.string(), z.number().finite()))
      .default({})
      .describe('表格逐年覆写（优先级 > 滑块，引擎自动统计每阀被覆写年数）'),
  })
  .strict();

export type ScenarioPreset = z.infer<typeof ScenarioPresetSchema>;

export const ScenariosShardSchema = z
  .object({
    shard: z.literal('scenarios'),
    default_preset_id: z.string().min(1),
    presets: z.array(ScenarioPresetSchema).min(3),
  })
  .strict();

/**
 * Built-in 3-Statement Accounting Kernel input contract (model/accounting.json).
 */
export const SegmentAccountingPortSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    revenue_node_id: IdentifierSchema,
    cash_cogs_node_id: IdentifierSchema.describe('不含折旧摊销与 SBC 的分部现金营业成本'),
    cash_rd_node_id: IdentifierSchema.describe('不含折旧摊销与 SBC 的分部现金研发费用'),
    cash_sga_node_id: IdentifierSchema.describe('不含折旧摊销与 SBC 的分部现金销售及管理费用'),
    sbc_node_id: IdentifierSchema.describe('归属本分部的股权激励费用 SBC'),
    da_allocation_asset_ids: z.array(z.string().min(1)).describe('归属本分部的资产折旧队列 ID 列表'),
    existing_da_weight: z.number().min(0).max(1).describe('期初存量 PP&E 剩余折旧在本分部的分摊权重（各分部权重和 = 1）'),
    include_in_carveout: z.boolean().default(true).describe('S4 剥离视图中是否保留该分部（如 SpaceX 纯航天+星链视图剥离 SI）'),
  })
  .strict();

export const AssetDepreciationClassSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    segment_id: z.string().min(1),
    capex_node_id: IdentifierSchema.describe('该资产类别年度新增资本开支节点（正值表示支出）'),
    useful_life_node_id: IdentifierSchema.describe('该资产类别折旧年限节点（可绑定滑块，不改变 DAG 拓扑）'),
    max_span: z.number().int().min(2).max(30).describe('vintage() 固定最大卷积跨度'),
    in_cogs_ratio: z.number().min(0).max(1).default(1).describe('该资产折旧计入 COGS 的比例（其余计入 OpEx）'),
  })
  .strict();

export const ThreeStatementLinkageDeclarationSchema = z
  .object({
    income_statement: z.array(z.string().min(1)),
    balance_sheet: z.array(z.string().min(1)),
    cash_flow_statement: z.array(z.string().min(1)),
    disclosure_notes: z.array(z.string().min(1)).default([]),
  })
  .strict()
  .refine(
    (links) =>
      links.income_statement.length + links.balance_sheet.length + links.cash_flow_statement.length >= 2,
    { message: '每个具名桥接科目必须显式声明其在三张表中的全部对应勾稽项（至少跨两处科目）' },
  );

export const BridgeRollModeSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('flat') }).strict(),
  z
    .object({
      mode: z.literal('ratio_of'),
      driver_node_id: IdentifierSchema,
      anchor_ratio: z.number().nonnegative().describe('期末余额占对应驱动节点年化规模的比例'),
    })
    .strict(),
  z
    .object({
      mode: z.literal('schedule'),
      additions_node_id: IdentifierSchema.optional(),
      reductions_node_id: IdentifierSchema.optional(),
      annual_amortization_rate: z.number().min(0).max(1).optional(),
    })
    .strict(),
]);

export const AnchorBalanceSheetSchema = z
  .object({
    anchor_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    // Assets
    cash_and_equivalents: CellMetadataSchema,
    short_term_investments: CellMetadataSchema,
    accounts_receivable: CellMetadataSchema,
    inventory: CellMetadataSchema,
    other_current_assets: CellMetadataSchema.describe('具名余项桶 = 流动资产合计 - 已枚举流动资产'),
    ppe_net: CellMetadataSchema,
    lease_rou_assets: CellMetadataSchema,
    intangibles_and_goodwill: CellMetadataSchema,
    other_non_current_assets: CellMetadataSchema.describe('具名余项桶 = 非流动资产合计 - 已枚举非流动资产'),
    total_assets: CellMetadataSchema,
    // Liabilities
    accounts_payable: CellMetadataSchema,
    deferred_revenue: CellMetadataSchema.describe('表内已收款未确认合同负债（严禁塞入表外 RPO/Backlog）'),
    other_current_liabilities: CellMetadataSchema.describe('具名余项桶'),
    notes_and_bank_debt: CellMetadataSchema,
    sale_leaseback_debt: CellMetadataSchema,
    lease_liabilities: CellMetadataSchema,
    other_non_current_liabilities: CellMetadataSchema.describe('具名余项桶'),
    total_liabilities: CellMetadataSchema,
    // Equity
    paid_in_capital_and_apic: CellMetadataSchema,
    retained_earnings: CellMetadataSchema,
    other_equity_and_oci: CellMetadataSchema,
    total_equity: CellMetadataSchema,
  })
  .strict();

export type AnchorBalanceSheet = z.infer<typeof AnchorBalanceSheetSchema>;

export const HistoricalStatementPeriodSchema = z
  .object({
    revenue: CellMetadataSchema,
    cogs: CellMetadataSchema,
    gross_profit: CellMetadataSchema,
    rd_expense: CellMetadataSchema,
    sga_expense: CellMetadataSchema,
    impairment_expense: CellMetadataSchema,
    operating_income: CellMetadataSchema,
    interest_income: CellMetadataSchema,
    interest_expense: CellMetadataSchema,
    other_non_op_income: CellMetadataSchema,
    income_tax_expense: CellMetadataSchema,
    net_income: CellMetadataSchema,
    da_total: CellMetadataSchema,
    sbc_expense: CellMetadataSchema,
    gaap_ocf: CellMetadataSchema,
    capex: CellMetadataSchema,
    fcf: CellMetadataSchema,
    cash_and_investments: CellMetadataSchema,
    total_debt: CellMetadataSchema,
    total_assets: CellMetadataSchema,
    total_liabilities: CellMetadataSchema,
    total_equity: CellMetadataSchema,
  })
  .strict();

export type HistoricalStatementPeriod = z.infer<typeof HistoricalStatementPeriodSchema>;

export const AccountingShardSchema = z
  .object({
    shard: z.literal('accounting'),
    monetary_unit: z.literal('currency'),
    monetary_scale: z.number().positive(),
    currency: CurrencyCodeSchema,
    segments: z.array(SegmentAccountingPortSchema).min(1),
    eliminations: z
      .object({
        intersegment_revenue_elim_node_id: IdentifierSchema.optional(),
        intersegment_cogs_elim_node_id: IdentifierSchema.optional(),
      })
      .strict(),
    asset_classes: z.array(AssetDepreciationClassSchema).min(1),
    existing_ppe_da_by_period: z
      .record(z.string(), z.number().nonnegative())
      .describe('期初存量 PP&E 在各预测年度的剩余折旧释放日程（残缺年填未实现剩余部分如 Q4E/H2E 折旧额）'),
    working_capital: z
      .object({
        dso_node_id: IdentifierSchema,
        dio_node_id: IdentifierSchema,
        dpo_node_id: IdentifierSchema,
      })
      .strict(),
    tax_and_interest: z
      .object({
        effective_tax_rate_node_id: IdentifierSchema,
        opening_nol_balance: CellMetadataSchema.describe('锚点时点可抵扣亏损 NOL 存量'),
        nol_offset_cap_ratio: z.number().gt(0).lte(1).describe('盈利年度 NOL 最高可抵扣应税所得比例（如 US GAAP 0.80，HK/PRC 1.00）'),
        cash_yield_rate_node_id: IdentifierSchema,
        debt_interest_rate_node_id: IdentifierSchema,
        penalty_overdraft_rate_node_id: IdentifierSchema.describe('期初负现金（funding_gap）惩罚透支利率节点'),
        other_non_op_income_node_id: IdentifierSchema.optional(),
      })
      .strict(),
    bridge_items: z
      .object({
        intangibles_goodwill: z
          .object({
            roll: BridgeRollModeSchema,
            links: ThreeStatementLinkageDeclarationSchema,
          })
          .strict(),
        deferred_revenue: z
          .object({
            roll: BridgeRollModeSchema,
            links: ThreeStatementLinkageDeclarationSchema,
          })
          .strict(),
        lease_rou_and_liab: z
          .object({
            roll: BridgeRollModeSchema,
            lease_interest_rate: z.number().min(0).max(0.25),
            annual_lease_principal_payment: z.number().nonnegative(),
            annual_new_lease_additions: z.number().nonnegative(),
            links: ThreeStatementLinkageDeclarationSchema,
          })
          .strict(),
        sbc: z
          .object({
            roll: BridgeRollModeSchema,
            links: ThreeStatementLinkageDeclarationSchema,
          })
          .strict(),
        financing_and_dividends: z
          .object({
            roll: BridgeRollModeSchema,
            debt_issuance_node_id: IdentifierSchema.optional(),
            debt_repayment_node_id: IdentifierSchema.optional(),
            equity_issuance_node_id: IdentifierSchema.optional(),
            dividends_paid_node_id: IdentifierSchema.optional(),
            links: ThreeStatementLinkageDeclarationSchema,
          })
          .strict(),
        other_buckets: z
          .object({
            roll: z.object({ mode: z.literal('flat') }).strict(),
            links: ThreeStatementLinkageDeclarationSchema,
          })
          .strict(),
      })
      .strict(),
    anchor_balance_sheet: AnchorBalanceSheetSchema,
    historical_periods: z.record(z.string(), HistoricalStatementPeriodSchema),
    stub_realized_statements: HistoricalStatementPeriodSchema.optional().describe(
      '残缺年已实现锁定部分（9M26A / 2026H1）损益与现金流实数，与 Q4E/H2E 相加形成残缺年全年三表',
    ),
  })
  .strict()
  .superRefine((acc, ctx) => {
    validatePeriodRecordKeys(acc.existing_ppe_da_by_period, ctx, 'existing_ppe_da_by_period');
    validatePeriodRecordKeys(acc.historical_periods, ctx, 'historical_periods');
  });

export type AccountingShard = z.infer<typeof AccountingShardSchema>;

/**
 * Segment SOTP + Transparent Fade Period + Unified Joint-Scenario Valuation contract (model/valuation.json).
 */
export const SegmentValuationSpecSchema = z
  .object({
    segment_id: z.string().min(1),
    label: z.string().min(1),
    wacc_delta_bps: z.number().min(-500).max(500).default(0).describe('相对集团基准 WACC 的分部风险溢价调整（bps）'),
    steady_state_ebit_margin_node_id: IdentifierSchema.describe('衰减期末稳态税前经营利润率（含 SBC 扣除后）节点'),
    steady_state_capex_to_rev_node_id: IdentifierSchema.describe('衰减期末稳态资本开支占营收比节点'),
    steady_state_nwc_to_delta_rev: z.number().min(-0.5).max(0.5).default(0.02),
  })
  .strict();

export const EvBridgeItemSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    sign: z.union([z.literal(1), z.literal(-1)]).describe('+1 表示加回股权价值（如现金），-1 表示从 EV 扣除（如债务/售后回租债）'),
    cell: CellMetadataSchema,
  })
  .strict();

export const StrategicFactorOutcomeSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    description: z.string().min(1),
    is_baseline: z.boolean().default(false),
    default_probability: z.number().min(0).max(1),
    probability_valve_id: IdentifierSchema.optional().describe('绑定概率滑块（每个因子 n-1 个滑块 + 1 个自动余量强制和 = 1）'),
    valve_overrides: z.record(z.string(), z.number().finite()).default({}),
  })
  .strict();

export const StrategicFactorSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    mechanism: z.string().min(1),
    outcomes: z.array(StrategicFactorOutcomeSchema).min(2).max(4),
  })
  .strict()
  .superRefine((factor, ctx) => {
    const baselineCount = factor.outcomes.filter((o) => o.is_baseline).length;
    if (baselineCount !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `战略不确定性因子 "${factor.id}" 必须且只能声明 1 个 is_baseline=true 的基准状态`,
        path: ['outcomes'],
      });
    }
    const probSum = factor.outcomes.reduce((acc, o) => acc + o.default_probability, 0);
    if (Math.abs(probSum - 1) > 1e-6) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `战略不确定性因子 "${factor.id}" 各互斥结果的默认概率之和必须严格为 1.0（当前为 ${probSum}）`,
        path: ['outcomes'],
      });
    }
  });

export type StrategicFactor = z.infer<typeof StrategicFactorSchema>;

export const ValuationShardSchema = z
  .object({
    shard: z.literal('valuation'),
    wacc_node_id: IdentifierSchema,
    terminal_growth_node_id: IdentifierSchema,
    fade_years_node_id: IdentifierSchema.describe('透明可展开衰减期年数节点（如 SpaceX 默认 10 年，蜜雪默认 5 年）'),
    max_fade_years: z.number().int().min(0).max(20).default(15),
    unlevered_tax_rate_node_id: IdentifierSchema,
    segments_sotp: z.array(SegmentValuationSpecSchema).min(1),
    ev_to_equity_bridge: z.array(EvBridgeItemSchema).min(2),
    fx_conversion: z
      .object({
        rate_node_id: IdentifierSchema,
        source_currency: CurrencyCodeSchema,
        target_currency: CurrencyCodeSchema,
        formula_expression: z.string().min(1).describe('显式 fx(per_share_value, rate_node, "TARGET") 表达式校验'),
      })
      .strict()
      .optional(),
    strategic_factors: z.array(StrategicFactorSchema).min(1).max(6),
  })
  .strict()
  .superRefine((val, ctx) => {
    const cartesianStates = val.strategic_factors.reduce((prod, f) => prod * f.outcomes.length, 1);
    if (cartesianStates > 64) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `联合情景笛卡尔积状态数 (${cartesianStates}) 超过编译期硬上限 64`,
        path: ['strategic_factors'],
      });
    }
  });

export type ValuationShard = z.infer<typeof ValuationShardSchema>;

export const MergedModelSchema = z
  .object({
    unit: UnitShardSchema,
    fleet: FleetShardSchema,
    segments: SegmentsShardSchema,
    drivers: DriversShardSchema,
    scenarios: ScenariosShardSchema,
    accounting: AccountingShardSchema,
    valuation: ValuationShardSchema,
  })
  .strict();

export type MergedModel = z.infer<typeof MergedModelSchema>;

export interface CompanyPack<TScene = unknown> {
  readonly meta: z.infer<typeof MetaJsonSchema>;
  readonly model: MergedModel;
  readonly scene: TScene;
  readonly customTsLines: number;
}
