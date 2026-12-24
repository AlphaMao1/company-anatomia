import { z } from 'zod';
import { CurrencyCodeSchema } from './cell.js';
import { FiscalYearIdSchema, StandardLayerIdSchema } from './meta.js';

/**
 * Valve (Right-panel physics sandbox slider) contract (A-06 & A-18):
 * - Unlimited valve count
 * - Three explicit slider semantics: ramp_target | run_rate_level | event_timing
 * - Strictly bound ONLY to leaf physical driver nodes
 * - Static top-pin layer declarations (no runtime re-sorting during drag)
 * - Anchor-derived wide range [logical_floor, max(k * base, guidance * 1.5, hist_max * 2)]
 *   (or explicit physical_cap_reason when bounded by hard physical ceiling like 100%)
 * - Piecewise-linear historical band (center 60%)
 * - 4-line [?] Popover documentation
 */

export const RampShapeSchema = z.enum(['linear', 's_curve', 'cagr']);
export type RampShape = z.infer<typeof RampShapeSchema>;

export const ValveSemanticsSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('ramp_target'),
      target_period_id: FiscalYearIdSchema.describe('终期目标年份（如 FY30E）'),
      ramp_shape: RampShapeSchema.describe('从基准锚点向终期目标插值爬坡的曲线形状'),
      start_anchor_value: z
        .number()
        .finite()
        .describe('最后已实现时点（如 2026Q3 或 2026H1）的起始物理锚点值'),
    })
    .strict(),
  z
    .object({
      kind: z.literal('run_rate_level'),
      apply_to_stub_remainder: z
        .boolean()
        .default(true)
        .describe('是否从首个预测期（含残缺年未实现部分 Q4E / H2E）立即生效'),
      annual_drift_pct: z
        .number()
        .min(-50)
        .max(50)
        .default(0)
        .describe('可选年度学习曲线降本或通胀漂移率（%/年，默认 0）'),
    })
    .strict(),
  z
    .object({
      kind: z.literal('event_timing'),
    })
    .strict(),
]);

export type ValveSemantics = z.infer<typeof ValveSemanticsSchema>;

export const PiecewiseDomainSchema = z
  .object({
    hist_min: z.number().finite().describe('中段 60% 精细刻度带下沿（通常覆盖历史带/核心指引带）'),
    hist_max: z.number().finite().describe('中段 60% 精细刻度带上沿'),
    center_track_ratio: z
      .number()
      .min(0.4)
      .max(0.8)
      .default(0.6)
      .describe('中段精细带占滑轨总长度比例（默认 0.60，两端各 0.20 压缩至宽域压测边界）'),
  })
  .strict()
  .refine((d) => d.hist_min <= d.hist_max, {
    message: 'piecewise_domain.hist_min 必须小于或等于 hist_max',
  });

export type PiecewiseDomain = z.infer<typeof PiecewiseDomainSchema>;

export const ReasonableBandSchema = z
  .object({
    low: z.number().finite(),
    high: z.number().finite(),
    basis: z.enum(['preset_span', 'historical_band', 'p10_p90']),
  })
  .strict()
  .refine((b) => b.low < b.high, {
    message: '龙卷风图合理扫描带 reasonable_band.low 必须严格小于 high',
  });

export type ReasonableBand = z.infer<typeof ReasonableBandSchema>;

export const ValveAnchorsSchema = z
  .object({
    logical_floor: z.number().finite().describe('物理或商业逻辑下限'),
    base_anchor: z.number().finite().describe('当前基准校准锚点'),
    expansion_multiplier_k: z
      .number()
      .min(1.5)
      .max(10)
      .default(2)
      .describe('A-18 宽域上界公式 upper >= max(k * base, guidance * 1.5, hist_max * 2) 中的基准扩张倍数 k'),
    physical_cap_reason: z
      .string()
      .min(1)
      .optional()
      .describe('当物理硬边界（如概率/利用率/自产率 100%）低于 A-18 倍数扩张上界时，显式声明物理封顶原因'),
    guidance_values: z
      .array(
        z
          .object({
            label: z.string().min(1),
            value: z.number().finite(),
            source_id: z.string().min(1),
            horizon_year: z
              .number()
              .int()
              .min(2020)
              .max(2050)
              .optional()
              .describe('指引对应的会计年度（防将近端年度指引错配至远期目标滑块）'),
          })
          .strict(),
      )
      .default([])
      .describe('管理层公开指引锚点（A-18 强制校验全部落在 [min, max] 且满足 upper >= guidance * 1.5）'),
    historical_values: z
      .record(z.string(), z.number().finite())
      .default({})
      .describe('历史各期校准实数（供历史锁只读回显与 A-18 历史极值×2包络校验）'),
  })
  .strict();

export const ValvePopoverDocSchema = z
  .object({
    meaning: z.string().min(1).describe('第 1 行：物理与商业大白话含义'),
    calibration: z.string().min(1).describe('第 2 行：校准实数与一手来源依据'),
    formula: z.string().min(1).describe('第 3 行：耦合计算公式'),
    transmission: z.string().min(1).describe('第 4 行：跨层传导链说明'),
  })
  .strict();

export const TopPinDeclarationSchema = z
  .object({
    layer: StandardLayerIdSchema,
    rank: z.number().int().min(1).max(5).describe('该层静态置顶排序位次（1..5，拖动滑块绝不动态重排）'),
  })
  .strict();

export const ValveSpecSchema = z
  .object({
    id: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/),
    target_driver_id: z
      .string()
      .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/)
      .describe('绑定的唯一叶子驱动节点 ID（A-18 强制校验目标为纯叶子驱动节点）'),
    label: z.string().min(1),
    group_id: z.string().min(1),
    group_label: z.string().min(1),
    unit: z.string(),
    scale: z.number().positive().default(1),
    currency: CurrencyCodeSchema.nullable().default(null),
    min: z.number().finite(),
    max: z.number().finite(),
    default_value: z.number().finite(),
    step: z.number().positive(),
    fine_step: z.number().positive().describe('按住 Shift 时的精调步长'),
    semantics: ValveSemanticsSchema,
    piecewise_domain: PiecewiseDomainSchema,
    reasonable_band: ReasonableBandSchema,
    anchors: ValveAnchorsSchema,
    top_pins: z.array(TopPinDeclarationSchema).default([]),
    source_id: z.string().min(1),
    doc: ValvePopoverDocSchema,
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.min >= v.max) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `阀门 "${v.id}" min (${v.min}) 必须严格小于 max (${v.max})`,
        path: ['min'],
      });
    }
    if (v.default_value < v.min || v.default_value > v.max) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `阀门 "${v.id}" default_value (${v.default_value}) 超出 [min, max] 区间`,
        path: ['default_value'],
      });
    }
    if (v.piecewise_domain.hist_min < v.min || v.piecewise_domain.hist_max > v.max) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `阀门 "${v.id}" piecewise_domain 历史带 [${v.piecewise_domain.hist_min}, ${v.piecewise_domain.hist_max}] 必须落在 [min, max] 之内`,
        path: ['piecewise_domain'],
      });
    }
    if (v.reasonable_band.low < v.min || v.reasonable_band.high > v.max) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `阀门 "${v.id}" reasonable_band [${v.reasonable_band.low}, ${v.reasonable_band.high}] 必须落在 [min, max] 之内`,
        path: ['reasonable_band'],
      });
    }
    for (const g of v.anchors.guidance_values) {
      if (g.value < v.min || g.value > v.max) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `阀门 "${v.id}" 管理层指引 "${g.label}" (${g.value}) 超出滑块区间 [${v.min}, ${v.max}]`,
          path: ['anchors', 'guidance_values'],
        });
      }
    }
    for (const [period, hv] of Object.entries(v.anchors.historical_values)) {
      if (hv < v.min || hv > v.max) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `阀门 "${v.id}" 历史期 ${period} 实数 (${hv}) 超出滑块区间 [${v.min}, ${v.max}]`,
          path: ['anchors', 'historical_values', period],
        });
      }
    }
    if (v.semantics.kind === 'event_timing') {
      if (!Number.isInteger(v.min) || !Number.isInteger(v.max) || !Number.isInteger(v.default_value)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `event_timing 里程碑年份阀门 "${v.id}" 的 min/max/default_value 必须为整数年份`,
          path: ['semantics'],
        });
      }
    }
  });

export type ValveSpec = z.infer<typeof ValveSpecSchema>;
