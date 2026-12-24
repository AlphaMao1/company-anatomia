/**
 * Tagged cell evaluation types, deterministic reason codes, and mandatory Chinese UI copy map.
 * Zero silent NaN or Infinity values are permitted anywhere in the evaluation pipeline.
 */

export const REASON_CODES = [
  'zero_denominator',
  'never_payback',
  'period_gap',
  'negative_fractional_power',
  'numeric_overflow',
  'invalid_clamp_bounds',
  'terminal_fcf_non_positive',
  'invalid_wacc_g_spread',
  'empty_input',
] as const;

export type ReasonCode = (typeof REASON_CODES)[number];

export const NA_REASON_CODES = ['undisclosed', 'not_applicable'] as const;

export type NaReasonCode = (typeof NA_REASON_CODES)[number];

export const CONSTRAINT_BOUND_KINDS = [
  'min',
  'max',
  'funding_gap',
  'wacc_spread',
  'constellation_capacity_cap',
  'wacc_floor',
  'tax_rate_cap',
  'valve_bounds',
  'probability_sum_cap',
] as const;

export type ConstraintBoundKind = (typeof CONSTRAINT_BOUND_KINDS)[number];

export interface ReasonUiCopy {
  readonly code: ReasonCode | NaReasonCode;
  readonly badge: string;
  readonly description: string;
}

export const REASON_CODE_UI_COPY: Readonly<Record<ReasonCode | NaReasonCode, ReasonUiCopy>> = {
  zero_denominator: {
    code: 'zero_denominator',
    badge: '除数为零',
    description: '分母为 0，该比率或单位指标在当前参数下无数学定义',
  },
  never_payback: {
    code: 'never_payback',
    badge: '永不回本',
    description: '单点周期净现金收益 ≤ 0，初始投入在当前经营假设下无法回收',
  },
  period_gap: {
    code: 'period_gap',
    badge: '跨期缺口',
    description: '回溯步长超出模型起始会计年度边界，无前序期间可取数',
  },
  negative_fractional_power: {
    code: 'negative_fractional_power',
    badge: '负数分数幂',
    description: '底数为负且指数非整数，实数域内无定义',
  },
  numeric_overflow: {
    code: 'numeric_overflow',
    badge: '数值溢出',
    description: '极端参数组合超出双精度浮点数安全表达范围',
  },
  invalid_clamp_bounds: {
    code: 'invalid_clamp_bounds',
    badge: '约束界反转',
    description: '具名约束节点的下界大于上界，区间无有效交集',
  },
  terminal_fcf_non_positive: {
    code: 'terminal_fcf_non_positive',
    badge: '末期现金流≤0',
    description: '显式/衰减末年无杠杆自由现金流 ≤ 0，已自动禁用永续增长终值法',
  },
  invalid_wacc_g_spread: {
    code: 'invalid_wacc_g_spread',
    badge: '永续增速超限',
    description: '永续增长率须满足 g ≤ WACC − 1.0pp，已触发估值安全差联动约束',
  },
  empty_input: {
    code: 'empty_input',
    badge: '输入缺失',
    description: '输入单元格为空且未标注法定未披露原因',
  },
  undisclosed: {
    code: 'undisclosed',
    badge: '未披露',
    description: '法定财报或招股书原件未披露该历史期间科目（严禁按 0 处理）',
  },
  not_applicable: {
    code: 'not_applicable',
    badge: '不适用',
    description: '该科目或比率在对应期间或会计准则档案下不适用',
  },
};

export interface ConstraintBoundUiCopy {
  readonly bound: ConstraintBoundKind;
  readonly badge: string;
  readonly description: string;
}

export const CONSTRAINT_BOUND_UI_COPY: Readonly<Record<ConstraintBoundKind, ConstraintBoundUiCopy>> = {
  min: {
    bound: 'min',
    badge: '触底约束',
    description: '已触发物理或商业逻辑下限约束',
  },
  max: {
    bound: 'max',
    badge: '触顶约束',
    description: '已触发产能、市场需求或物理上限约束',
  },
  funding_gap: {
    bound: 'funding_gap',
    badge: '需外部融资',
    description: '期末账面现金跌破零线，存在外部股权或债务融资缺口（下期按惩罚利率计息）',
  },
  wacc_spread: {
    bound: 'wacc_spread',
    badge: '增速受限 (WACC−1pp)',
    description: '永续增长率 g 已被联动钳制于 WACC − 1.0 个百分点上限',
  },
  constellation_capacity_cap: {
    bound: 'constellation_capacity_cap',
    badge: '星座容量受限',
    description: '有效订阅用户数已触及当前在轨活跃卫星总带宽容量上限（受发射频次与退役周转制约）',
  },
  wacc_floor: {
    bound: 'wacc_floor',
    badge: '折现率下限',
    description: '加权平均资本成本已触及无套利正折现率安全下限',
  },
  tax_rate_cap: {
    bound: 'tax_rate_cap',
    badge: '有效税率边界',
    description: '无杠杆有效税率已触及法定有效税率区间边界',
  },
  valve_bounds: {
    bound: 'valve_bounds',
    badge: '滑块边界钳制',
    description: '外部传入的阀门覆写值超出声明的 [min, max] 物理宽域，已按边界显式钳制',
  },
  probability_sum_cap: {
    bound: 'probability_sum_cap',
    badge: '互斥概率归一化',
    description: '同一战略因子下多个互斥情景的概率滑块之和超过 100%，基准余量归零并按比例显式归一化至 100%',
  },
};

export type TaggedCell =
  | { readonly status: 'ok'; readonly value: number }
  | { readonly status: 'undefined'; readonly reason: ReasonCode; readonly ui: ReasonUiCopy }
  | { readonly status: 'na'; readonly reason: NaReasonCode; readonly ui: ReasonUiCopy }
  | {
      readonly status: 'constrained';
      readonly value: number;
      readonly bound: ConstraintBoundKind;
      readonly constraintId: string;
      readonly unclampedValue: number;
      readonly ui: ConstraintBoundUiCopy;
    };

export function cellOk(value: number): TaggedCell {
  if (!Number.isFinite(value)) {
    return cellUndefined('numeric_overflow');
  }
  // Normalize -0 to 0 for deterministic equality and serialization
  return { status: 'ok', value: Object.is(value, -0) ? 0 : value };
}

export function cellUndefined(reason: ReasonCode): TaggedCell {
  return {
    status: 'undefined',
    reason,
    ui: REASON_CODE_UI_COPY[reason],
  };
}

export function cellNa(reason: NaReasonCode = 'undisclosed'): TaggedCell {
  return {
    status: 'na',
    reason,
    ui: REASON_CODE_UI_COPY[reason],
  };
}

export function cellConstrained(
  value: number,
  bound: ConstraintBoundKind,
  constraintId: string,
  unclampedValue: number = value,
): TaggedCell {
  if (!Number.isFinite(value)) {
    return cellUndefined('numeric_overflow');
  }
  return {
    status: 'constrained',
    value: Object.is(value, -0) ? 0 : value,
    bound,
    constraintId,
    unclampedValue: Number.isFinite(unclampedValue) ? unclampedValue : value,
    ui: CONSTRAINT_BOUND_UI_COPY[bound],
  };
}

export function cellNumericValue(cell: TaggedCell): number | null {
  if (cell.status === 'ok' || cell.status === 'constrained') {
    return cell.value;
  }
  return null;
}

/**
 * Compact numeric tag constants for zero-allocation Float64Array workspace buffers.
 */
export const enum CellStatusTag {
  OK = 0,
  UNDEFINED = 1,
  NA = 2,
  CONSTRAINED = 3,
}
