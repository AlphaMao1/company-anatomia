import { z } from 'zod';

/**
 * Single-cell metadata contract (A-02 & A-16):
 * Every number entering a CompanyPack carries cell-level unit, scale, currency,
 * measure_kind ('flow' | 'stock'), precision, source_id, and 4-tier evidence tag.
 */

export const EvidenceTagSchema = z
  .enum(['audited', 'official', 'industry', 'modeled'])
  .describe('四级溯源标签：[审计实数] | [官方披露] | [行业实测] | [模型推演]');

export type EvidenceTag = z.infer<typeof EvidenceTagSchema>;

export const EVIDENCE_TAG_LABELS: Readonly<Record<EvidenceTag, string>> = {
  audited: '[审计实数]',
  official: '[官方披露]',
  industry: '[行业实测]',
  modeled: '[模型推演]',
};

export const MeasureKindSchema = z
  .enum(['flow', 'stock'])
  .describe('流量或时点存量属性：flow (期间流量/比率) | stock (期末存量/单价)');

export type MeasureKind = z.infer<typeof MeasureKindSchema>;

export const CurrencyCodeSchema = z
  .string()
  .regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter ISO code such as USD, CNY, HKD')
  .describe('ISO 三位大写币种代码（如 USD、CNY、HKD）');

export const NaReasonSchema = z
  .enum(['undisclosed', 'not_applicable'])
  .describe('显式缺失原因：未披露历史科目必须标为 undisclosed，严禁填 0');

export const CellMetadataSchema = z
  .object({
    value: z
      .number()
      .finite()
      .nullable()
      .describe('单元格数值；未披露时必须为 null 并附 na_reason'),
    unit: z
      .string()
      .describe('物理或财务量纲单位（如 currency, %, bps, count, MW, GW, ton, month, USD/share）'),
    scale: z
      .number()
      .positive()
      .describe('数值缩放倍率（如 1e9 代表十亿 $B，1e8 代表亿元，1e6 代表百万，1 代表原值）'),
    currency: CurrencyCodeSchema.nullable().describe('货币代码；纯物理非货币指标为 null'),
    measure_kind: MeasureKindSchema,
    precision: z
      .number()
      .int()
      .min(0)
      .max(6)
      .describe('原始披露小数位精度（用于 A-16 披露精度内对账校验，如 2 代表 ±0.005 量级）'),
    source_id: z.string().min(1).describe('关联 meta.json sources[] 中的来源卡 ID'),
    tag: EvidenceTagSchema,
    na_reason: NaReasonSchema.optional().describe('当 value === null 时必填（如 undisclosed）'),
    is_backsolved: z
      .boolean()
      .optional()
      .describe('是否为差额倒推值；若为 true，tag 强制必须为 modeled 并提供 derivation_formula'),
    derivation_formula: z
      .string()
      .min(1)
      .optional()
      .describe('差额倒推或模型推演单元格的计算公式说明'),
    note: z.string().optional().describe('单元格口径补充说明'),
  })
  .strict()
  .superRefine((cell, ctx) => {
    if (cell.value === null && !cell.na_reason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: '未披露或空值单元格（value === null）必须显式声明 na_reason（严禁缺省或填 0）',
        path: ['na_reason'],
      });
    }
    if (cell.value !== null && cell.na_reason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: '已填数值的单元格不应同时携带 na_reason',
        path: ['na_reason'],
      });
    }
    if (cell.is_backsolved) {
      if (cell.tag !== 'modeled') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `差额倒推单元格严禁标为 ${cell.tag}，必须强制标记为 modeled ([模型推演])`,
          path: ['tag'],
        });
      }
      if (!cell.derivation_formula) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: '差额倒推单元格（is_backsolved=true）必须保存 derivation_formula 推导公式',
          path: ['derivation_formula'],
        });
      }
    }
  });

export type CellMetadata = z.infer<typeof CellMetadataSchema>;
