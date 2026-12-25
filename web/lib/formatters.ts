import { format } from 'd3-format';
import { TaggedCell } from '../../src/engine/types.js';
import { localizeTaggedCellUi, UiLang } from '../i18n/uiStrings.js';

/**
 * Deterministic tabular-number formatters with ZERO NaN / Infinity emission into DOM (A-14, A-22, A-23).
 */

const fmtInt = format(',.0f');
const fmt1 = format(',.1f');
const fmt2 = format(',.2f');
const fmt3 = format(',.3f');

export function formatFiniteNumber(
  val: number | null | undefined,
  decimals: number = 2,
  options?: { signed?: boolean; prefix?: string; suffix?: string },
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return '—';
  }
  const clean = Math.abs(val) < 1e-11 ? 0 : val;
  const absVal = Math.abs(clean);
  const formattedAbs =
    decimals <= 0
      ? fmtInt(absVal)
      : decimals === 1
        ? fmt1(absVal)
        : decimals === 3
          ? fmt3(absVal)
          : fmt2(absVal);

  let signStr = '';
  if (clean < 0) {
    signStr = '−';
  } else if (options?.signed && clean > 0) {
    signStr = '+';
  }

  return `${signStr}${options?.prefix ?? ''}${formattedAbs}${options?.suffix ?? ''}`;
}

export function currencySymbol(currency: string | null | undefined): string {
  if (currency === 'USD') return '$';
  if (currency === 'CNY') return '¥';
  if (currency === 'HKD') return 'HK$';
  return currency ? `${currency} ` : '';
}

export function scaleUnitLabel(
  scale: number,
  currency: string | null | undefined,
  lang: 'zh' | 'en' = 'zh',
): string {
  if (lang === 'en') {
    if (currency === 'CNY' && Math.abs(scale - 1e8) < 1) return '100M CNY';
    if (currency === 'CNY' && Math.abs(scale - 1e4) < 1) return '10K CNY';
    if (currency === 'USD' && Math.abs(scale - 1e9) < 1) return '$B';
    if (currency === 'USD' && Math.abs(scale - 1e6) < 1) return '$M';
    if (Math.abs(scale - 1e9) < 1) return 'B';
    if (Math.abs(scale - 1e8) < 1) return '100M';
    if (Math.abs(scale - 1e6) < 1) return 'M';
    if (Math.abs(scale - 1e4) < 1) return '10K';
    return currency ?? '';
  }
  if (currency === 'CNY' && Math.abs(scale - 1e8) < 1) return '亿元';
  if (currency === 'CNY' && Math.abs(scale - 1e4) < 1) return '万元';
  if (currency === 'USD' && Math.abs(scale - 1e9) < 1) return '$B';
  if (currency === 'USD' && Math.abs(scale - 1e6) < 1) return '$M';
  if (Math.abs(scale - 1e9) < 1) return '十亿';
  if (Math.abs(scale - 1e8) < 1) return '亿';
  if (Math.abs(scale - 1e6) < 1) return '百万';
  if (Math.abs(scale - 1e4) < 1) return '万';
  return currency ?? '';
}

export function formatMoneyInScale(
  val: number | null | undefined,
  scale: number,
  currency: string | null | undefined,
  decimals: number = 2,
  signed: boolean = false,
  lang: 'zh' | 'en' = 'zh',
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return '—';
  }
  if (currency === 'USD' && Math.abs(scale - 1e9) < 1) {
    return formatFiniteNumber(val, decimals, { signed, prefix: '$', suffix: 'B' });
  }
  if (currency === 'USD' && Math.abs(scale - 1e6) < 1) {
    return formatFiniteNumber(val, decimals, { signed, prefix: '$', suffix: 'M' });
  }
  if (currency === 'CNY' && Math.abs(scale - 1e8) < 1) {
    return formatFiniteNumber(val, decimals, {
      signed,
      prefix: lang === 'en' ? '¥' : '',
      suffix: lang === 'en' ? ' (100M)' : ' 亿',
    });
  }
  if (currency === 'CNY' && Math.abs(scale - 1e4) < 1) {
    return formatFiniteNumber(val, decimals, {
      signed,
      prefix: lang === 'en' ? '¥' : '',
      suffix: lang === 'en' ? ' (10K)' : ' 万',
    });
  }
  return formatFiniteNumber(val, decimals, {
    signed,
    prefix: currencySymbol(currency),
  });
}

export function formatTaggedCellText(
  cell: TaggedCell,
  options?: {
    decimals?: number;
    signed?: boolean;
    prefix?: string;
    suffix?: string;
    lang?: UiLang;
  },
): {
  readonly text: string;
  readonly isNonNumeric: boolean;
  readonly badge: string | null;
  readonly status: TaggedCell['status'];
} {
  const ui = localizeTaggedCellUi(cell, options?.lang ?? 'zh');
  if (cell.status === 'na' || cell.status === 'undefined') {
    return {
      text: ui.badge,
      isNonNumeric: true,
      badge: ui.badge,
      status: cell.status,
    };
  }
  const text = formatFiniteNumber(cell.value, options?.decimals ?? 2, {
    signed: options?.signed,
    prefix: options?.prefix,
    suffix: options?.suffix,
  });
  return {
    text,
    isNonNumeric: false,
    badge: cell.status === 'constrained' ? ui.badge : null,
    status: cell.status,
  };
}

const VALVE_UNIT_EN_MAP: Readonly<Record<string, string>> = {
  '万亿元': 'T CNY',
  '亿元/MW': '100M CNY/MW',
  '亿元': '100M CNY',
  '万元': '10K CNY',
  '元/杯': 'CNY/cup',
  '元': 'CNY',
  '年': 'yr',
  '家': 'stores',
  '次': 'x',
  '个': 'units',
};

export function formatValveValue(
  value: number,
  unit: string,
  currency: string | null,
  scale: number,
  lang: UiLang = 'zh',
): string {
  if (!Number.isFinite(value)) return '—';
  if (unit === '%') return `${formatFiniteNumber(value, value % 1 === 0 ? 1 : 2)}%`;
  if (
    unit === 'year' ||
    ((unit === '1' || unit === '年') &&
      value >= 2020 &&
      value <= 2050 &&
      Number.isInteger(value))
  ) {
    return lang === 'zh' && unit === '年' ? `${Math.round(value)} 年` : `${Math.round(value)}`;
  }
  if (unit === 'currency') {
    return formatMoneyInScale(value, scale, currency, Math.abs(value) >= 100 ? 1 : 2, false, lang);
  }
  if (unit === 'GW') return `${formatFiniteNumber(value, 1)} GW`;
  const decimals = Math.abs(value) >= 500 ? 0 : Math.abs(value) >= 10 ? 1 : 2;
  const resolvedUnit = lang === 'en' ? (VALVE_UNIT_EN_MAP[unit] ?? unit) : unit;
  const suffix = resolvedUnit && resolvedUnit !== '1' ? ` ${resolvedUnit}` : '';
  return `${formatFiniteNumber(value, decimals)}${suffix}`;
}
