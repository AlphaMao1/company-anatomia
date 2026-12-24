import { z } from 'zod';
import { CellMetadataSchema, CurrencyCodeSchema } from './cell.js';

/**
 * meta.json contract:
 * Defines company identity, 6 standard jargon-free layer subtitles, accounting standard profile,
 * as-of price anchor, strictly full-fiscal-year calendar + stub period + read-only snapshots,
 * off-statement metrics, and authority-ordered source cards.
 */

export const AccountingProfileSchema = z
  .enum(['US_GAAP', 'IFRS_HKFRS16'])
  .describe('会计准则档案：US_GAAP（经营租赁进 OCF）| IFRS_HKFRS16（租赁本金偿还进 CFF）');

export type AccountingProfile = z.infer<typeof AccountingProfileSchema>;

export const StandardLayerIdSchema = z
  .enum(['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'VALUATION'])
  .describe('标准化 6 层空间缩放层级 + ∑ 估值与三表终局总台');

export type StandardLayerId = z.infer<typeof StandardLayerIdSchema>;

export const STANDARD_LAYER_TITLES: Readonly<Record<StandardLayerId, string>> = {
  S1: '01 市场空间',
  S2: '02 产业链条',
  S3: '03 同业对比',
  S4: '04 公司财务',
  S5: '05 规模运转',
  S6: '06 单点模型',
  VALUATION: '∑ 估值与三表',
};

export const CompanyArchetypeSchema = z.enum([
  'aerospace_and_ai_infra',
  'franchise_supply_chain_retail',
  'heavy_manufacturing',
  'ai_foundation_and_cloud',
  'platform_marketplace',
]);

export const SourceAuthorityTierSchema = z
  .enum(['regulatory_filing', 'fin_api', 'company_official', 'broker_research'])
  .describe('数据源权威等级：SEC/交易所法定原件 > FIN 开放平台 API > 公司官方披露 > 券商深度研报');

export const SourceCardSchema = z
  .object({
    source_id: z.string().min(1),
    title: z.string().min(1),
    provider: z.string().min(1),
    authority_tier: SourceAuthorityTierSchema,
    published_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD'),
    accessed_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD'),
    url_or_locator: z.string().min(1),
    filing_form: z.string().optional(),
    excerpt: z.string().max(400).optional().describe('合规短引文（A-24 券商研报仅保留短引文加出处）'),
  })
  .strict();

export type SourceCard = z.infer<typeof SourceCardSchema>;

const FULL_FISCAL_YEAR_RE = /^(?:FY\d{2}|\d{4})[AE]$/;
const FORBIDDEN_SUBPERIOD_RE = /(?:TTM|Q[1-4]|H[12]|9M|6M)/i;

export const FiscalYearIdSchema = z
  .string()
  .refine(
    (val) => FULL_FISCAL_YEAR_RE.test(val) && !FORBIDDEN_SUBPERIOD_RE.test(val),
    (val) => ({
      message: `期间轴仅允许完整会计年度（如 FY25A、FY26E、2025A、2026E），严禁将快照期 "${val}" 塞入 lag() 期间链`,
    }),
  );

export const StubPeriodSpecSchema = z
  .object({
    period_id: FiscalYearIdSchema.describe('残缺年所在的会计年度 ID（如 FY26E）'),
    realized_label: z.string().min(1).describe('列内已实现锁定部分标签（如 9M26A 或 2026H1）'),
    realized_fraction: z.number().gt(0).lt(1).describe('已实现部分占全年时间比例（如 0.75 或 0.5）'),
    remaining_label: z.string().min(1).describe('列内待推演剩余部分标签（如 Q4E 或 H2E）'),
    remaining_fraction: z.number().gt(0).lt(1).describe('待推演部分占全年时间比例（如 0.25 或 0.5）'),
    balance_sheet_anchor_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD')
      .describe('残缺年期初完整资产负债表实数锚定日期（如 SpaceX 2026-09-30，蜜雪 2026-06-30）'),
  })
  .strict()
  .refine((stub) => Math.abs(stub.realized_fraction + stub.remaining_fraction - 1) < 1e-9, {
    message: '残缺年 realized_fraction + remaining_fraction 必须严格等于 1.0',
  });

export type StubPeriodSpec = z.infer<typeof StubPeriodSpecSchema>;

export const SnapshotColumnSchema = z
  .object({
    snapshot_id: z.string().min(1).describe('只读快照列 ID（如 2026Q3、TTM_26Q3、2026H1）'),
    label: z.string().min(1),
    kind: z.enum(['TTM', 'Q', 'H1', 'YTD']),
    period_end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD'),
    metrics: z.record(z.string(), CellMetadataSchema),
  })
  .strict();

export type SnapshotColumn = z.infer<typeof SnapshotColumnSchema>;

export const CalendarSpecSchema = z
  .object({
    fiscal_years: z.array(FiscalYearIdSchema).min(3),
    fiscal_year_numbers: z
      .array(z.number().int().min(1990).max(2100))
      .min(3)
      .describe('与 fiscal_years 一一对应的整数年份（如 [2023, 2024, 2025, 2026, 2027, 2028, 2029, 2030]），供 event_timing where(period_year >= valve) 使用'),
    actual_through: FiscalYearIdSchema.describe('最后一个 100% 完整历史会计年度（如 FY25A）'),
    fiscal_year_end_mmdd: z
      .string()
      .regex(/^\d{2}-\d{2}$/)
      .describe('财年结束月日（如 12-31）'),
    stub_period: StubPeriodSpecSchema.optional(),
    snapshots: z
      .array(SnapshotColumnSchema)
      .default([])
      .describe('独立只读快照列（TTM / 2026Q3 / 2026H1），严禁进入 lag() 期间链'),
  })
  .strict()
  .superRefine((cal, ctx) => {
    if (cal.fiscal_years.length !== cal.fiscal_year_numbers.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'fiscal_years 与 fiscal_year_numbers 长度必须一致',
        path: ['fiscal_year_numbers'],
      });
    }
    const uniqueIds = new Set(cal.fiscal_years);
    if (uniqueIds.size !== cal.fiscal_years.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'fiscal_years 存在重复期间 ID',
        path: ['fiscal_years'],
      });
    }
    for (let i = 1; i < cal.fiscal_year_numbers.length; i++) {
      const prev = cal.fiscal_year_numbers[i - 1]!;
      const curr = cal.fiscal_year_numbers[i]!;
      if (curr !== prev + 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `会计年度序列必须连续递增（无跳年缺口）：${prev} -> ${curr}`,
          path: ['fiscal_year_numbers', i],
        });
      }
    }
    const actualIdx = cal.fiscal_years.indexOf(cal.actual_through);
    if (actualIdx === -1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `actual_through "${cal.actual_through}" 必须存在于 fiscal_years 中`,
        path: ['actual_through'],
      });
    }
    if (cal.stub_period) {
      const stubIdx = cal.fiscal_years.indexOf(cal.stub_period.period_id);
      if (stubIdx !== actualIdx + 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `残缺年 "${cal.stub_period.period_id}" 必须紧接在 actual_through "${cal.actual_through}" 之后`,
          path: ['stub_period', 'period_id'],
        });
      }
    }
  });

export type CalendarSpec = z.infer<typeof CalendarSpecSchema>;

export const OffStatementMetricSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    boundary_warning: z
      .string()
      .min(1)
      .describe('财报边界外说明（如 SpaceX $63B RPO/Backlog 不进表内合同负债；蜜雪 785亿门店终端 GMV 不进总部营收）'),
    values_by_period: z.record(z.string(), CellMetadataSchema),
  })
  .strict();

export const LayerSubtitlesSchema = z
  .object({
    S1: z.string().min(1),
    S2: z.string().min(1),
    S3: z.string().min(1),
    S4: z.string().min(1),
    S5: z.string().min(1),
    S6: z.string().min(1),
    VALUATION: z.string().min(1),
  })
  .strict();

export const MetaJsonSchema = z
  .object({
    schema_version: z.literal('2.2.0'),
    slug: z.string().regex(/^[a-z0-9-]+$/),
    company_name: z.string().min(1),
    company_name_en: z.string().min(1),
    ticker: z.string().min(1),
    exchange: z.string().min(1),
    archetype: CompanyArchetypeSchema,
    accounting_profile: AccountingProfileSchema,
    reporting_currency: CurrencyCodeSchema,
    trading_currency: CurrencyCodeSchema,
    as_of_price_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    spot_price: CellMetadataSchema,
    current_diluted_shares: CellMetadataSchema.describe('当前完全稀释总股数（SBC 只扣一次：估值仅用当前完全稀释股数）'),
    debt_status_statement: z
      .string()
      .min(1)
      .describe('有息债务严谨披露表述（如蜜雪必须表述为「零计息银行借款」而非“零负债”）'),
    layer_titles: z
      .object({
        S1: z.literal('01 市场空间'),
        S2: z.literal('02 产业链条'),
        S3: z.literal('03 同业对比'),
        S4: z.literal('04 公司财务'),
        S5: z.literal('05 规模运转'),
        S6: z.literal('06 单点模型'),
        VALUATION: z.literal('∑ 估值与三表'),
      })
      .strict()
      .describe('A-03 6 层无黑话标准命名 + ∑ 估值与三表'),
    layer_subtitles: LayerSubtitlesSchema,
    calendar: CalendarSpecSchema,
    sources: z.array(SourceCardSchema).min(1),
    off_statement_metrics: z.array(OffStatementMetricSchema).default([]),
  })
  .strict()
  .superRefine((meta, ctx) => {
    const sourceIds = new Set(meta.sources.map((s) => s.source_id));
    if (sourceIds.size !== meta.sources.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'sources[] 中存在重复的 source_id',
        path: ['sources'],
      });
    }
    if (!sourceIds.has(meta.spot_price.source_id)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `spot_price 引用的 source_id "${meta.spot_price.source_id}" 未在 sources[] 中注册`,
        path: ['spot_price', 'source_id'],
      });
    }
    if (!sourceIds.has(meta.current_diluted_shares.source_id)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `current_diluted_shares 引用的 source_id "${meta.current_diluted_shares.source_id}" 未在 sources[] 中注册`,
        path: ['current_diluted_shares', 'source_id'],
      });
    }
    if (meta.spot_price.currency !== meta.trading_currency) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `spot_price.currency (${meta.spot_price.currency}) 必须等于 trading_currency (${meta.trading_currency})`,
        path: ['spot_price', 'currency'],
      });
    }
  });

export type MetaJson = z.infer<typeof MetaJsonSchema>;
