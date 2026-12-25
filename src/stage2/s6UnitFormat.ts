/**
 * Single Source of Truth for S6 Unit Capsule BOM Cost Label Formatting (`GFX-04` / `MIN-5`):
 * - Browser- & Node-safe (zero `node:*` imports) so both `web/stages/S6UnitModelStage.tsx`,
 *   `web/scene25d/ExplodedCutawayEngine.tsx`, and `tests/stage2-pipeline.test.ts` execute
 *   the identical formatting logic;
 * - Prefers explicit `capsule.cost_display_unit` or `part.cost_unit_display` metadata instead
 *   of guessing from the first summary metric, while remaining 100% backward-compatible with
 *   legacy 2-arg `(firstSummaryUnitDisplay, reportingCurrency)` callers;
 * - Guarantees `$B` formats cleanly as `$10.44B` (never `$B10.44B`!), `$M` as `$15.20M`,
 *   `HK$M` as `HK$15.20M`, `€M` as `€15.20M`, `元` as `1.94 元`, `万元` as `14.00 万元`,
 *   negative values with `−`, and non-finite values as `—`.
 */

export type S6UnitCostSuffix =
  | '$M'
  | '$B'
  | 'HK$M'
  | 'HK$B'
  | '€M'
  | '€B'
  | '£M'
  | '£B'
  | '元'
  | '万元'
  | '亿元'
  | (string & {});

export interface S6UnitMetadataLike {
  readonly cost_display_unit?: string;
  readonly summary_metrics?: ReadonlyArray<{ readonly unit_display?: string }>;
  readonly parts?: ReadonlyArray<{ readonly cost_unit_display?: string }>;
}

function normalizeUnitToken(raw: string): S6UnitCostSuffix | null {
  const u = raw.trim();
  if (!u) return null;
  if (u === 'HK$B' || u.includes('HK$B')) return 'HK$B';
  if (u === 'HK$M' || u.includes('HK$M')) return 'HK$M';
  if (u === '€B' || u.includes('€B') || u.includes('EUR B')) return '€B';
  if (u === '€M' || u.includes('€M') || u.includes('EUR M')) return '€M';
  if (u === '£B' || u.includes('£B')) return '£B';
  if (u === '£M' || u.includes('£M')) return '£M';
  if (u === '$B' || u.includes('$B')) return '$B';
  if (u === '$M' || u.includes('$M')) return '$M';
  if (u === '亿元' || u.includes('亿元')) return '亿元';
  if (u === '万元' || u.includes('万元')) return '万元';
  if (u === '元' || u.includes('元/杯') || u.includes('元/件') || u.includes('元')) return '元';
  return u;
}

export function resolveS6CapsuleUnitSuffix(
  firstSummaryUnitDisplayOrCapsule: string | S6UnitMetadataLike | undefined,
  reportingCurrency: string,
  explicitCostDisplayUnit?: string,
): S6UnitCostSuffix {
  // 1. Explicit capsule/part unit metadata takes strict priority (MIN-5)
  if (explicitCostDisplayUnit) {
    const parsed = normalizeUnitToken(explicitCostDisplayUnit);
    if (parsed) return parsed;
  }

  if (
    firstSummaryUnitDisplayOrCapsule &&
    typeof firstSummaryUnitDisplayOrCapsule === 'object'
  ) {
    const cap = firstSummaryUnitDisplayOrCapsule;
    if (cap.cost_display_unit) {
      const parsed = normalizeUnitToken(cap.cost_display_unit);
      if (parsed) return parsed;
    }
    const partUnit = cap.parts?.find((p) => p.cost_unit_display)?.cost_unit_display;
    if (partUnit) {
      const parsed = normalizeUnitToken(partUnit);
      if (parsed) return parsed;
    }
    const summaryUnit = cap.summary_metrics?.[0]?.unit_display;
    if (summaryUnit) {
      const parsed = normalizeUnitToken(summaryUnit);
      if (parsed && !/^(个月|%|x|倍|年|天)/.test(parsed)) return parsed;
    }
  } else if (typeof firstSummaryUnitDisplayOrCapsule === 'string') {
    const u0 = firstSummaryUnitDisplayOrCapsule;
    if (u0.includes('HK$B')) return 'HK$B';
    if (u0.includes('HK$M')) return 'HK$M';
    if (u0.includes('€B')) return '€B';
    if (u0.includes('€M')) return '€M';
    if (u0.includes('£B')) return '£B';
    if (u0.includes('£M')) return '£M';
    if (u0.includes('$B')) return '$B';
    if (u0.includes('$M')) return '$M';
    if (u0.includes('亿元')) return '亿元';
    if (u0.includes('万元')) return '万元';
    if (u0.includes('元/杯') || u0 === '元') return '元';
  }

  // 2. Currency-aware deterministic fallback (supports CNY, HKD, EUR, GBP, USD)
  const cur = reportingCurrency.toUpperCase();
  if (cur === 'CNY' || cur === 'RMB') return '万元';
  if (cur === 'HKD') return 'HK$M';
  if (cur === 'EUR') return '€M';
  if (cur === 'GBP') return '£M';
  return '$M';
}

function formatGroupedTwoDecimals(absVal: number): string {
  const fixed = absVal.toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  const groupedInt = (intPart ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${groupedInt}.${decPart ?? '00'}`;
}

export function formatS6PartCostLabel(
  costVal: number | null | undefined,
  unitSuffix: S6UnitCostSuffix,
): string {
  if (costVal === null || costVal === undefined || !Number.isFinite(costVal)) {
    return '—';
  }
  const clean = Math.abs(costVal) < 1e-11 ? 0 : costVal;
  const signStr = clean < 0 ? '−' : '';
  const digits = formatGroupedTwoDecimals(Math.abs(clean));

  const prefixScaleMatch = /^(HK\$|\$|€|£)([BMK])$/.exec(unitSuffix);
  if (prefixScaleMatch) {
    return `${signStr}${prefixScaleMatch[1]}${digits}${prefixScaleMatch[2]}`;
  }
  return `${signStr}${digits} ${unitSuffix}`;
}
