/**
 * Single Source of Truth for S6 Unit Capsule BOM Cost Label Formatting (`GFX-04` / `#8` / `#17`):
 * - Browser- & Node-safe (zero `node:*` imports) so both `web/stages/S6UnitModelStage.tsx` and
 *   `tests/stage2-pipeline.test.ts` execute the identical formatting logic;
 * - Guarantees `$B` formats cleanly as `$10.44B` (never `$B10.44B`!), `$M` as `$15.20M`,
 *   `元` as `1.94 元`, `万元` as `14.00 万元`, negative values with `−`, and non-finite values as `—`.
 */

export type S6UnitCostSuffix = '$M' | '$B' | '元' | '万元';

export function resolveS6CapsuleUnitSuffix(
  firstSummaryUnitDisplay: string | undefined,
  reportingCurrency: string,
): S6UnitCostSuffix {
  const u0 = firstSummaryUnitDisplay ?? '';
  if (u0.includes('$B')) return '$B';
  if (u0.includes('$M')) return '$M';
  if (u0.includes('元/杯')) return '元';
  if (reportingCurrency === 'CNY') return '万元';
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

  if (unitSuffix === '$B') {
    return `${signStr}$${digits}B`;
  }
  if (unitSuffix === '$M') {
    return `${signStr}$${digits}M`;
  }
  return `${signStr}${digits} ${unitSuffix}`;
}
