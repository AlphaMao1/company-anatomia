/**
 * TypeScript port of Research Studio's formulas.py Quantity dimension, currency, scale,
 * zero-identity, and fx() validation system.
 */

export const UNIT_FACTORS: Readonly<Record<string, number>> = {
  '%': 0.01,
  percent: 0.01,
  bps: 0.0001,
};

export const DIMENSIONLESS_UNITS: ReadonlySet<string> = new Set([
  '',
  '1',
  'number',
  'ratio',
  'multiple',
  '%',
  'percent',
  'bps',
]);

export const CURRENCY_PREFIX = 'currency:';
const CURRENCY_CODE_RE = /^[A-Z]{3}$/;

export const INLINE_CURRENCIES: ReadonlySet<string> = new Set([
  'AUD',
  'BRL',
  'CAD',
  'CHF',
  'CNY',
  'EUR',
  'GBP',
  'HKD',
  'INR',
  'JPY',
  'KRW',
  'MXN',
  'NOK',
  'NZD',
  'SEK',
  'SGD',
  'TWD',
  'USD',
  'ZAR',
]);

export type DimensionEntry = readonly [name: string, power: number];
export type DimensionList = readonly DimensionEntry[];

export interface UnitSpec {
  readonly unit?: string | null;
  readonly currency?: string | null;
  readonly scale?: number | null;
}

export interface ParsedUnitInfo {
  readonly dimensions: DimensionList;
  readonly key: string;
  readonly factor: number;
}

export class FormulaCompileError extends Error {
  public readonly code: string;
  public readonly detail?: string;

  constructor(code: string, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'FormulaCompileError';
    this.code = code;
    this.detail = detail;
  }
}

export function dimsKey(dims: DimensionList): string {
  if (dims.length === 0) return '';
  return dims.map(([n, p]) => `${n}^${p}`).join('*');
}

export function normalizeDimensions(map: Map<string, number>): DimensionList {
  const entries: Array<[string, number]> = [];
  for (const [k, v] of map.entries()) {
    if (v !== 0) entries.push([k, v]);
  }
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return entries;
}

const unitInfoCache = new Map<string, ParsedUnitInfo>();

export function unitInfo(spec: UnitSpec = {}): ParsedUnitInfo {
  const rawUnit = spec.unit ?? '';
  const rawCurrency = spec.currency ?? '';
  const rawScale = spec.scale ?? 1;

  if (typeof rawUnit !== 'string') {
    throw new FormulaCompileError('invalid_unit');
  }
  if (rawCurrency !== '' && (typeof rawCurrency !== 'string' || !CURRENCY_CODE_RE.test(rawCurrency))) {
    throw new FormulaCompileError('invalid_currency', String(rawCurrency));
  }
  if (typeof rawScale !== 'number' || !Number.isFinite(rawScale) || rawScale <= 0) {
    throw new FormulaCompileError('invalid_scale', String(rawScale));
  }

  const cacheKey = `${rawUnit}|${rawCurrency}|${rawScale}`;
  const hit = unitInfoCache.get(cacheKey);
  if (hit) return hit;

  const factor = rawScale * (UNIT_FACTORS[rawUnit] ?? 1);
  const dimMap = new Map<string, number>();

  if (!DIMENSIONLESS_UNITS.has(rawUnit)) {
    const cleaned = rawUnit.replace(/\s+/g, '');
    const parts = cleaned.split('/');
    const numerator = parts[0] ?? '';
    const denominators = parts.slice(1);

    const sections: Array<[string, number]> = [
      [numerator, 1],
      ...denominators.map((d): [string, number] => [d, -1]),
    ];

    for (const [section, sign] of sections) {
      for (const rawToken of section.split('*')) {
        let token = rawToken;
        if (rawCurrency && (token === 'currency' || token === rawCurrency)) {
          token = CURRENCY_PREFIX + rawCurrency;
        } else if (INLINE_CURRENCIES.has(token)) {
          token = CURRENCY_PREFIX + token;
        }
        if (token === 'shares') token = 'share';
        if (token === 'years') token = 'year';
        if (token === 'days') token = 'day';
        if (token === 'months') token = 'month';

        if (!DIMENSIONLESS_UNITS.has(token)) {
          dimMap.set(token, (dimMap.get(token) ?? 0) + sign);
        }
      }
    }
  }

  if (rawCurrency) {
    const cKey = CURRENCY_PREFIX + rawCurrency;
    if (!dimMap.has(cKey)) {
      for (const existing of dimMap.keys()) {
        if (existing.startsWith(CURRENCY_PREFIX)) {
          throw new FormulaCompileError('currency_mismatch', `${existing} vs ${cKey}`);
        }
      }
      dimMap.set(cKey, 1);
    }
  }

  const dimensions = normalizeDimensions(dimMap);
  const parsed: ParsedUnitInfo = {
    dimensions,
    key: dimsKey(dimensions),
    factor,
  };
  unitInfoCache.set(cacheKey, parsed);
  return parsed;
}

export interface StaticQuantityType {
  readonly dimensions: DimensionList;
  readonly isBareZeroLiteral?: boolean;
  readonly constantLiteralValue?: number;
}

export function checkCompatibleDimensions(
  left: StaticQuantityType,
  right: StaticQuantityType,
): DimensionList {
  if (dimsKey(left.dimensions) === dimsKey(right.dimensions)) {
    return left.dimensions;
  }
  // Port of formulas.py L145-148: bare zero is an additive identity and comparison threshold
  if (left.dimensions.length === 0 && left.isBareZeroLiteral) {
    return right.dimensions;
  }
  if (right.dimensions.length === 0 && right.isBareZeroLiteral) {
    return left.dimensions;
  }
  const leftCurr = left.dimensions.filter(([k]) => k.startsWith(CURRENCY_PREFIX)).map(([k]) => k);
  const rightCurr = right.dimensions.filter(([k]) => k.startsWith(CURRENCY_PREFIX)).map(([k]) => k);
  if (leftCurr.length > 0 && rightCurr.length > 0 && leftCurr.join(',') !== rightCurr.join(',')) {
    throw new FormulaCompileError('currency_mismatch', `${leftCurr.join(',')} vs ${rightCurr.join(',')}`);
  }
  throw new FormulaCompileError(
    'unit_mismatch',
    `${dimsKey(left.dimensions) || '1'} vs ${dimsKey(right.dimensions) || '1'}`,
  );
}

export function multiplyOrDivideDimensions(
  left: DimensionList,
  right: DimensionList,
  op: 'mul' | 'div',
): DimensionList {
  const map = new Map<string, number>();
  for (const [k, p] of left) map.set(k, p);
  const sign = op === 'mul' ? 1 : -1;
  for (const [k, p] of right) {
    map.set(k, (map.get(k) ?? 0) + sign * p);
  }
  return normalizeDimensions(map);
}

export function powerDimensions(base: StaticQuantityType, exponent: StaticQuantityType): DimensionList {
  if (exponent.dimensions.length > 0) {
    throw new FormulaCompileError('exponent_out_of_range', '指数必须为无量纲标量');
  }
  if (exponent.constantLiteralValue !== undefined) {
    const expVal = exponent.constantLiteralValue;
    if (Math.abs(expVal) > 12) {
      throw new FormulaCompileError('exponent_out_of_range', String(expVal));
    }
    if (base.dimensions.length > 0 && !Number.isInteger(expVal)) {
      throw new FormulaCompileError('dimensional_fractional_power', String(expVal));
    }
    if (expVal === 0) return [];
    return base.dimensions.map(([k, p]): DimensionEntry => [k, p * expVal]);
  }
  if (base.dimensions.length > 0) {
    throw new FormulaCompileError(
      'dimensional_fractional_power',
      '带量纲变量不允许使用动态非常数指数',
    );
  }
  return [];
}

export function checkFxConversion(
  valueType: StaticQuantityType,
  rateType: StaticQuantityType,
  targetCurrency: string,
): DimensionList {
  if (!CURRENCY_CODE_RE.test(targetCurrency)) {
    throw new FormulaCompileError('invalid_currency', targetCurrency);
  }
  const sourceCurrencies = valueType.dimensions.filter(([k]) => k.startsWith(CURRENCY_PREFIX));
  if (sourceCurrencies.length !== 1 || sourceCurrencies[0]![1] !== 1) {
    throw new FormulaCompileError(
      'invalid_fx_conversion',
      `fx() 被转换量必须含且仅含 1 次幂源币种，当前为 ${dimsKey(valueType.dimensions) || '1'}`,
    );
  }
  const sourceKey = sourceCurrencies[0]![0];
  const targetKey = CURRENCY_PREFIX + targetCurrency;

  if (rateType.dimensions.length > 0) {
    const expectedMap = new Map<string, number>();
    if (sourceKey !== targetKey) {
      expectedMap.set(sourceKey, -1);
      expectedMap.set(targetKey, 1);
    }
    const expected = normalizeDimensions(expectedMap);
    if (dimsKey(rateType.dimensions) !== dimsKey(expected)) {
      throw new FormulaCompileError(
        'currency_mismatch',
        `fx() 汇率量纲 ${dimsKey(rateType.dimensions)} 与预期 ${dimsKey(expected)} 不符`,
      );
    }
  }

  const outMap = new Map<string, number>();
  for (const [k, p] of valueType.dimensions) {
    if (k !== sourceKey) outMap.set(k, p);
  }
  outMap.set(targetKey, 1);
  return normalizeDimensions(outMap);
}
