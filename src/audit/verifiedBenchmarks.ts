import { EvidenceTag } from '../schema/cell.js';

/**
 * Independent Primary-Source Ground Truth Benchmarks (B6, B7 & N2):
 * Directly transcribed from official regulatory filings — NEVER derived from or shared with Pack JSONs:
 * 1. SpaceX (`spacex-spcx`):
 *    - SEC Form 10-Q for Q3 2026 ended 2026-09-30 (CIK 0001181412, File 001-43344,
 *      Accession 0001628280-26-066880, filed 2026-10-22; docs/primary_filings/00_SpaceX_10Q_Q3_2026_PRIMARY_XBRL_AND_BS.md)
 *    - SEC Form 424B4 Final Prospectus (CIK 0001181412, Accession 0001628280-26-042639,
 *      filed 2026-06-12, PwC audited; docs/primary_filings/00_SpaceX_424B4_FY23_25_PRIMARY.md)
 * 2. Mixue Group (`mixue-02097`):
 *    - HKEX 2026 Interim Report (EY reviewed, published 2026-09-23) & Nov 2026 Monthly Return (2026-12-04)
 *      (docs/primary_filings/00_Mixue_2026H1_HKEX_PRIMARY_BS_AND_DIVIDEND.md)
 *    - HKEX 2025 Annual Report (2026-04-23), 2024 Annual Report (2025-04-23) & 2025 Global Offering Prospectus (2025-02-21)
 *      (EY audited; docs/primary_filings/00_Mixue_2024_2025AR_HKEX_PRIMARY.md)
 */

export interface VerifiedScalarBenchmark {
  readonly value: number;
  readonly tolerance: number;
  readonly allowedTags: readonly EvidenceTag[];
  readonly expectedScale?: number;
  readonly expectedUnit?: string;
  readonly expectedCurrency?: string | null;
  readonly mustBeBacksolved?: boolean;
  readonly citation: string;
}

export interface CompanyPrimaryBenchmarkSuite {
  readonly slug: string;
  readonly monetaryScale: number;
  readonly reportingCurrency: string;
  /**
   * STRICT Primary Regulatory Filings ONLY (SEC EDGAR 10-Q/S-1, HKEX Interim/Annual/Monthly Return).
   * Secondary FIN API / broker summaries are NEVER listed here (NB3).
   */
  readonly regulatoryFilingSourceIds: readonly string[];
  /**
   * Driver nodes whose default_value is an exact officially disclosed filing anchor fact
   * (e.g. 2026-09-30 1.7 GW installed compute, 2026-06-30 store counts, 10.0599亿 special dividend),
   * verified by BOTH driver ID AND exact numeric value + scale + unit + tolerance (B1, W1-W3 & K1).
   */
  readonly disclosedOfficialDrivers: Readonly<Record<string, VerifiedScalarBenchmark>>;
  /**
   * Asset classes whose pool-level anchor net book value is directly disclosed verbatim in a filing.
   * Empty when a filing only discloses gross PP&E by category + total accumulated depreciation.
   */
  readonly disclosedAssetClassNbvs?: readonly string[];
  readonly dilutedShares: VerifiedScalarBenchmark;
  readonly snapshotMetrics?: Readonly<
    Record<string, Readonly<Record<string, VerifiedScalarBenchmark>>>
  >;
  readonly anchorBalanceSheet: Readonly<Record<string, VerifiedScalarBenchmark>>;
  readonly stubRealizedStatements: Readonly<Record<string, VerifiedScalarBenchmark>>;
  readonly stubRealizedSegments?: Readonly<
    Record<string, Readonly<Record<string, VerifiedScalarBenchmark>>>
  >;
  readonly stubNodeCells?: Readonly<Record<string, VerifiedScalarBenchmark>>;
  readonly historicalPeriods: Readonly<
    Record<string, Readonly<Record<string, VerifiedScalarBenchmark>>>
  >;
  readonly historicalSegmentOperatingIncome?: Readonly<
    Record<string, Readonly<Record<string, VerifiedScalarBenchmark>>>
  >;
  readonly nodeHistoricalCells: Readonly<Record<string, VerifiedScalarBenchmark>>;
  readonly evBridgeItems?: Readonly<Record<string, VerifiedScalarBenchmark>>;
  readonly undisclosedNodeCells: readonly string[];
  readonly undisclosedHistoricalAccountingCells: readonly string[];
}

function off(value: number, citation: string, tolerance: number = 1e-4): VerifiedScalarBenchmark {
  return {
    value,
    tolerance,
    allowedTags: ['official', 'audited'],
    citation,
  };
}

function aud(value: number, citation: string, tolerance: number = 1e-3): VerifiedScalarBenchmark {
  return {
    value,
    tolerance,
    allowedTags: ['audited', 'official'],
    citation,
  };
}

export const VERIFIED_PRIMARY_BENCHMARKS: Readonly<Record<string, CompanyPrimaryBenchmarkSuite>> = {
  'spacex-spcx': {
    slug: 'spacex-spcx',
    monetaryScale: 1e9,
    reportingCurrency: 'USD',
    regulatoryFilingSourceIds: [
      'SRC-SPACEX-SEC-10Q-2026Q3-PRIMARY',
      'SRC-SPACEX-SEC-S1A-2026',
    ],
    disclosedOfficialDrivers: {
      d_ai_stub_anchor_gw: {
        value: 1.7,
        tolerance: 1e-4,
        allowedTags: ['official'],
        expectedScale: 1,
        expectedUnit: 'GW',
        expectedCurrency: null,
        citation: 'SEC 10-Q Q3 2026 MD&A 1.7 GW installed AI compute capacity at 2026-09-30',
      },
    },
    disclosedAssetClassNbvs: [],
    dilutedShares: {
      value: 14.114,
      tolerance: 5e-4,
      allowedTags: ['official'],
      expectedScale: 1e9,
      expectedUnit: 'share',
      expectedCurrency: null,
      citation:
        'SEC 10-Q Q3 2026 Cover Page (13.581064B Oct 15 basic) + Note 13 (0.533B TSM dilutive equivalents)',
    },
    snapshotMetrics: {
      '2026Q3': {
        revenue: off(14.575, 'SEC 10-Q Q3 2026 Revenue'),
        space_revenue: off(1.767, 'SEC 10-Q Q3 2026 Space revenue'),
        connectivity_revenue: off(5.248, 'SEC 10-Q Q3 2026 Connectivity revenue'),
        si_revenue: off(7.56, 'SEC 10-Q Q3 2026 SI revenue'),
        operating_income: off(2.791, 'SEC 10-Q Q3 2026 Operating income'),
        sbc_total: off(2.363, 'SEC 10-Q Q3 2026 Total SBC'),
      },
    },
    anchorBalanceSheet: {
      cash_and_equivalents: off(51.294, 'SEC 10-Q Q3 2026 Condensed Consolidated Balance Sheet'),
      short_term_investments: off(38.561, 'SEC 10-Q Q3 2026 Marketable securities'),
      accounts_receivable: off(4.772, 'SEC 10-Q Q3 2026 Accounts receivable, net'),
      inventory: off(2.891, 'SEC 10-Q Q3 2026 Inventories'),
      other_current_assets: off(3.457, 'SEC 10-Q Q3 2026 Prepaid and other current assets'),
      ppe_net: off(89.483, 'SEC 10-Q Q3 2026 Note 5 Property and equipment, net'),
      lease_rou_assets: off(1.04, 'SEC 10-Q Q3 2026 Finance lease right-of-use assets'),
      intangibles_and_goodwill: off(
        54.777,
        'SEC 10-Q Q3 2026 Note 6 Intangibles net ($6.354B) + Goodwill ($48.423B)',
      ),
      other_non_current_assets: off(
        7.77,
        'SEC 10-Q Q3 2026 Digital assets ($1.573B) + DTA ($0.388B) + Other assets ($5.809B)',
      ),
      total_assets: off(254.045, 'SEC 10-Q Q3 2026 Total assets'),
      accounts_payable: off(13.259, 'SEC 10-Q Q3 2026 Accounts payable'),
      deferred_revenue: off(
        17.52,
        'SEC 10-Q Q3 2026 Contract liabilities ($10.784B current + $6.736B non-current)',
      ),
      other_current_liabilities: off(5.997, 'SEC 10-Q Q3 2026 Accrued and other current liabilities'),
      notes_and_bank_debt: off(
        24.964,
        'SEC 10-Q Q3 2026 Note 9 SpaceX Senior Notes net ($24.855B) + X Notes ($0.027B) + Other ($0.082B)',
      ),
      sale_leaseback_debt: off(
        12.897,
        'SEC 10-Q Q3 2026 Note 9 Valor related-party failed sale-leaseback ($2.181B curr + $10.716B LT)',
      ),
      lease_liabilities: off(0.983, 'SEC 10-Q Q3 2026 Note 9 Finance lease liabilities'),
      other_non_current_liabilities: off(1.657, 'SEC 10-Q Q3 2026 Other non-current liabilities'),
      total_liabilities: off(77.277, 'SEC 10-Q Q3 2026 Total liabilities'),
      paid_in_capital_and_apic: off(
        212.552,
        'SEC 10-Q Q3 2026 Common stock ($0.013B) + APIC ($212.539B)',
      ),
      retained_earnings: off(-37.448, 'SEC 10-Q Q3 2026 Accumulated deficit'),
      other_equity_and_oci: off(1.664, 'SEC 10-Q Q3 2026 AOCI'),
      total_equity: off(176.768, 'SEC 10-Q Q3 2026 Total stockholders equity'),
    },
    stubRealizedStatements: {
      revenue: off(27.083, 'SEC 10-Q Q3 2026 9M26 Revenue'),
      cogs: off(11.361, 'SEC 10-Q Q3 2026 9M26 Cost of revenues'),
      gross_profit: off(15.722, 'SEC 10-Q Q3 2026 9M26 Gross profit'),
      rd_expense: off(11.658, 'SEC 10-Q Q3 2026 9M26 R&D'),
      sga_expense: off(3.365, 'SEC 10-Q Q3 2026 9M26 SG&A'),
      other_operating_income_net: off(0.006, 'SEC 10-Q Q3 2026 9M26 Restructuring credit (+$6M)'),
      operating_income: off(0.705, 'SEC 10-Q Q3 2026 9M26 Operating income'),
      interest_income: off(1.426, 'SEC 10-Q Q3 2026 9M26 Interest income'),
      interest_expense: off(1.968, 'SEC 10-Q Q3 2026 9M26 Interest expense'),
      other_non_op_income: off(-0.937, 'SEC 10-Q Q3 2026 9M26 Other expense, net'),
      income_tax_expense: off(-0.361, 'SEC 10-Q Q3 2026 9M26 Income tax benefit'),
      net_income: off(-0.413, 'SEC 10-Q Q3 2026 9M26 Net loss'),
      da_total: off(8.934, 'SEC 10-Q Q3 2026 9M26 Total D&A'),
      da_ppe: off(8.415, 'SEC 10-Q Q3 2026 9M26 PP&E depreciation'),
      amort_intangibles: off(0.519, 'SEC 10-Q Q3 2026 9M26 Intangible amortization'),
      sbc_expense: off(3.833, 'SEC 10-Q Q3 2026 Note 14 & Note 18 9M26 Total SBC'),
      gaap_ocf: off(13.097, 'SEC 10-Q Q3 2026 9M26 Operating cash flow'),
      capex: off(48.069, 'SEC 10-Q Q3 2026 9M26 Capital expenditures'),
      fcf: off(-34.972, 'SEC 10-Q Q3 2026 9M26 Free cash flow'),
      other_investing_cf: off(-36.542, 'SEC 10-Q Q3 2026 9M26 Marketable securities & other CFI'),
      cfi_total: off(-84.611, 'SEC 10-Q Q3 2026 9M26 Investing cash flow'),
      equity_issued: off(85.675, 'SEC 10-Q Q3 2026 9M26 IPO proceeds net'),
      debt_issued: off(11.989, 'SEC 10-Q Q3 2026 9M26 Net debt proceeds'),
      other_financing_cf: off(2.155, 'SEC 10-Q Q3 2026 9M26 Other financing cash inflows'),
      cff_total: off(99.819, 'SEC 10-Q Q3 2026 9M26 Financing cash flow'),
      fx_effect_on_cash: off(-0.043, 'SEC 10-Q Q3 2026 9M26 FX effect on cash'),
      net_cash_change: off(28.262, 'SEC 10-Q Q3 2026 9M26 Net increase in cash & restricted cash'),
      beginning_cash_cf_basis: off(25.124, 'SEC 10-Q Q3 2026 2025-12-31 Cash & restricted cash'),
      ending_cash_cf_basis: off(53.386, 'SEC 10-Q Q3 2026 2026-09-30 Cash & restricted cash'),
    },
    stubRealizedSegments: {
      space: {
        revenue: off(3.348, 'SEC 10-Q Note 18 9M26 Space revenue'),
        gaap_cogs: off(1.045, 'SEC 10-Q Note 18 9M26 Space COR'),
        gross_profit: off(2.303, 'SEC 10-Q Note 18 9M26 Space gross profit'),
        rd_expense: off(3.231, 'SEC 10-Q Note 18 9M26 Space R&D'),
        sga_expense: off(0.283, 'SEC 10-Q Note 18 9M26 Space SG&A'),
        operating_income: off(-1.211, 'SEC 10-Q Note 18 9M26 Space operating loss'),
        da_total: off(0.509, 'SEC 10-Q Note 18 9M26 Space D&A'),
        sbc_expense: off(0.503, 'SEC 10-Q Note 18 9M26 Space SBC'),
        capex: off(3.832, 'SEC 10-Q Note 18 9M26 Space CapEx'),
      },
      connectivity: {
        revenue: off(12.796, 'SEC 10-Q Note 18 9M26 Connectivity revenue'),
        gaap_cogs: off(6.079, 'SEC 10-Q Note 18 9M26 Connectivity COR'),
        gross_profit: off(6.717, 'SEC 10-Q Note 18 9M26 Connectivity gross profit'),
        rd_expense: off(0.687, 'SEC 10-Q Note 18 9M26 Connectivity R&D'),
        sga_expense: off(0.819, 'SEC 10-Q Note 18 9M26 Connectivity SG&A'),
        operating_income: off(5.211, 'SEC 10-Q Note 18 9M26 Connectivity operating income'),
        da_total: off(2.574, 'SEC 10-Q Note 18 9M26 Connectivity D&A'),
        sbc_expense: off(0.398, 'SEC 10-Q Note 18 9M26 Connectivity SBC'),
        capex: off(4.242, 'SEC 10-Q Note 18 9M26 Connectivity CapEx'),
      },
      si: {
        revenue: off(10.939, 'SEC 10-Q Note 18 9M26 SI revenue'),
        gaap_cogs: off(4.237, 'SEC 10-Q Note 18 9M26 SI COR'),
        gross_profit: off(6.702, 'SEC 10-Q Note 18 9M26 SI gross profit'),
        rd_expense: off(7.74, 'SEC 10-Q Note 18 9M26 SI R&D'),
        sga_expense: off(2.263, 'SEC 10-Q Note 18 9M26 SI SG&A'),
        other_operating_income_net: off(0.006, 'SEC 10-Q Note 18 9M26 SI restructuring credit'),
        operating_income: off(-3.295, 'SEC 10-Q Note 18 9M26 SI operating loss'),
        da_total: off(5.851, 'SEC 10-Q Note 18 9M26 SI D&A'),
        sbc_expense: off(2.932, 'SEC 10-Q Note 18 9M26 SI SBC (Core 1.715 + Acq 1.217)'),
        capex: off(39.995, 'SEC 10-Q Note 18 9M26 SI CapEx'),
      },
    },
    stubNodeCells: {
      in_orbit_active_sats: {
        value: 11100,
        tolerance: 100,
        allowedTags: ['official'],
        expectedScale: 1,
        expectedUnit: '1',
        expectedCurrency: null,
        citation: 'SEC 10-Q Q3 2026 MD&A >11,100 active Starlink satellites in LEO',
      },
      vintage_da_satellites: off(2.574, 'SEC 10-Q Note 18 9M26 Connectivity PP&E D&A'),
      vintage_da_ai_gpu: off(5.332, 'SEC 10-Q Note 5 & 18 9M26 SI PP&E D&A'),
      vintage_da_space_facilities: off(0.509, 'SEC 10-Q Note 18 9M26 Space PP&E D&A'),
      space_external_revenue: off(3.348, 'SEC 10-Q Note 18 9M26 Space revenue'),
      connectivity_revenue: off(12.796, 'SEC 10-Q Note 18 9M26 Connectivity revenue'),
      si_revenue: off(10.939, 'SEC 10-Q Note 18 9M26 SI revenue'),
    },
    historicalPeriods: {
      FY23A: {
        revenue: aud(10.387, 'SEC Form 424B4 F-6 FY2023 Audited Revenue ($10,387M)', 0.002),
        cogs: aud(6.11, 'SEC Form 424B4 F-6 FY2023 Cost of revenue ($6,110M)', 0.002),
        gross_profit: aud(4.277, 'SEC Form 424B4 F-6 FY2023 Gross Profit ($10,387M - $6,110M)', 0.002),
        rd_expense: aud(2.105, 'SEC Form 424B4 F-6 FY2023 R&D ($2,105M)', 0.002),
        sga_expense: aud(1.665, 'SEC Form 424B4 F-6 FY2023 SG&A ($1,665M)', 0.002),
        impairment_expense: aud(3.775, 'SEC Form 424B4 F-6 FY2023 Impairment ($3,775M)', 0.002),
        other_operating_income_net: aud(-0.237, 'SEC Form 424B4 F-6 FY2023 Restructuring (-$237M)', 0.002),
        operating_income: aud(-3.505, 'SEC Form 424B4 F-6 FY2023 Operating loss (-$3,505M)', 0.002),
        net_income: aud(-4.628, 'SEC Form 424B4 F-6 FY2023 Net loss (-$4,628M)', 0.002),
        gaap_ocf: aud(4.52, 'SEC Form 424B4 F-9 FY2023 OCF ($4,520M)', 0.002),
        capex: aud(4.415, 'SEC Form 424B4 F-9 FY2023 PP&E CapEx ($4,415M)', 0.002),
        total_equity: aud(
          11.943,
          'SEC Form 424B4 p. F-8 2023-12-31 Mezzanine Preferred ($7,992M) + Shareholders Equity ($3,951M)',
          0.002,
        ),
      },
      FY24A: {
        revenue: aud(14.015, 'SEC Form 424B4 F-6 FY2024 Audited Revenue ($14,015M)', 0.002),
        cogs: aud(7.996, 'SEC Form 424B4 F-6 FY2024 Cost of revenue ($7,996M)', 0.002),
        gross_profit: aud(6.019, 'SEC Form 424B4 F-6 FY2024 Gross Profit ($14,015M - $7,996M)', 0.002),
        rd_expense: aud(3.464, 'SEC Form 424B4 F-6 FY2024 R&D ($3,464M)', 0.002),
        sga_expense: aud(1.813, 'SEC Form 424B4 F-6 FY2024 SG&A ($1,813M)', 0.002),
        impairment_expense: aud(0.063, 'SEC Form 424B4 F-6 FY2024 Impairment ($63M)', 0.002),
        other_operating_income_net: aud(-0.213, 'SEC Form 424B4 F-6 FY2024 Restructuring (-$213M)', 0.002),
        operating_income: aud(0.466, 'SEC Form 424B4 F-6 FY2024 Operating income ($466M)', 0.002),
        net_income: aud(0.791, 'SEC Form 424B4 F-6 FY2024 Net income ($791M)', 0.002),
        gaap_ocf: aud(5.776, 'SEC Form 424B4 F-9 FY2024 OCF ($5,776M)', 0.002),
        capex: aud(11.163, 'SEC Form 424B4 F-9 FY2024 PP&E CapEx ($11,163M)', 0.002),
        cash_and_equivalents: aud(11.385, 'SEC Form 424B4 F-5 2024-12-31 Cash & equivalents ($11,385M)', 0.002),
        short_term_investments: aud(0.8, 'SEC Form 424B4 F-5 2024-12-31 Marketable securities ($800M)', 0.002),
        cash_and_investments: aud(12.185, 'SEC Form 424B4 F-5 2024-12-31 Cash & Marketable Securities ($12,185M)', 0.002),
        ppe_net: aud(21.147, 'SEC Form 424B4 F-5 2024-12-31 PP&E net ($21,147M)', 0.002),
        deferred_revenue: aud(10.179, 'SEC Form 424B4 F-5 2024-12-31 Deferred revenue ($5,498M + $4,681M)', 0.002),
        total_debt: aud(13.793, 'SEC Form 424B4 F-5 2024-12-31 Debt & finance leases ($372M + $13,421M)', 0.002),
        total_assets: aud(57.062, 'SEC Form 424B4 F-5 2024-12-31 Total assets ($57,062M)', 0.002),
        total_liabilities: aud(31.258, 'SEC Form 424B4 F-5 2024-12-31 Total liabilities ($31,258M)', 0.002),
        total_equity: aud(
          25.804,
          'SEC Form 424B4 F-5 & F-8 2024-12-31 Mezzanine Preferred ($20,941M) + Shareholders Equity ($4,863M)',
          0.002,
        ),
      },
      FY25A: {
        revenue: aud(18.674, 'SEC Form 424B4 F-6 FY2025 Audited Revenue ($18,674M)', 0.002),
        cogs: aud(9.451, 'SEC Form 424B4 F-6 FY2025 Cost of revenue ($9,451M)', 0.002),
        gross_profit: aud(9.223, 'SEC Form 424B4 F-6 FY2025 Gross Profit ($18,674M - $9,451M)', 0.002),
        rd_expense: aud(8.643, 'SEC Form 424B4 F-6 FY2025 R&D ($8,643M)', 0.002),
        sga_expense: aud(2.644, 'SEC Form 424B4 F-6 FY2025 SG&A ($2,644M)', 0.002),
        impairment_expense: aud(0.038, 'SEC Form 424B4 F-6 FY2025 Impairment ($38M)', 0.002),
        other_operating_income_net: aud(-0.487, 'SEC Form 424B4 F-6 FY2025 Restructuring (-$487M)', 0.002),
        operating_income: aud(-2.589, 'SEC Form 424B4 F-6 FY2025 Operating loss (-$2,589M)', 0.002),
        net_income: aud(-4.937, 'SEC Form 424B4 F-6 FY2025 Net loss (-$4,937M)', 0.002),
        gaap_ocf: aud(6.785, 'SEC Form 424B4 F-9 FY2025 OCF ($6,785M)', 0.002),
        capex: aud(20.737, 'SEC Form 424B4 F-9 FY2025 PP&E CapEx ($20,737M)', 0.002),
        cash_and_equivalents: aud(24.747, 'SEC Form 424B4 F-5 2025-12-31 Cash & equivalents ($24,747M)', 0.002),
        cash_and_investments: aud(24.747, 'SEC Form 424B4 F-5 2025-12-31 Cash & Marketable Securities ($24,747M)', 0.002),
        ppe_net: aud(42.602, 'SEC Form 424B4 F-5 2025-12-31 PP&E net ($42,602M)', 0.002),
        deferred_revenue: aud(12.116, 'SEC Form 424B4 F-5 2025-12-31 Deferred revenue ($6,111M + $6,005M)', 0.002),
        total_debt: aud(22.896, 'SEC Form 424B4 F-5 2025-12-31 Debt & Leases ($22,896M)', 0.002),
        total_assets: aud(92.079, 'SEC Form 424B4 F-5 2025-12-31 Total assets ($92,079M)', 0.002),
        total_liabilities: aud(
          50.754,
          'SEC Form 424B4 F-5 2025-12-31 Liabilities (excl. $38.752B mezzanine preferred)',
          0.002,
        ),
        total_equity: aud(
          41.325,
          'SEC Form 424B4 F-5 & F-8 2025-12-31 Mezzanine Preferred ($38,752M) + Shareholders Equity ($2,573M)',
          0.002,
        ),
      },
    },
    historicalSegmentOperatingIncome: {
      FY23A: {
        space: aud(-0.001, 'SEC Form 424B4 Note 20 p. F-58 FY2023 Space operating loss (-$1M)', 0.002),
        connectivity: aud(0.469, 'SEC Form 424B4 Note 20 p. F-58 FY2023 Connectivity operating income ($469M)', 0.002),
        si: aud(-3.973, 'SEC Form 424B4 Note 20 p. F-58 FY2023 AI operating loss (-$3,973M)', 0.002),
      },
      FY24A: {
        space: aud(0.021, 'SEC Form 424B4 Note 20 p. F-58 FY2024 Space operating income ($21M)', 0.002),
        connectivity: aud(2.006, 'SEC Form 424B4 Note 20 p. F-58 FY2024 Connectivity operating income ($2,006M)', 0.002),
        si: aud(-1.561, 'SEC Form 424B4 Note 20 p. F-58 FY2024 AI operating loss (-$1,561M)', 0.002),
      },
      FY25A: {
        space: aud(-0.657, 'SEC Form 424B4 Note 20 p. F-58 FY2025 Space operating loss (-$657M)', 0.002),
        connectivity: aud(4.423, 'SEC Form 424B4 Note 20 p. F-58 FY2025 Connectivity operating income ($4,423M)', 0.002),
        si: aud(-6.355, 'SEC Form 424B4 Note 20 p. F-58 FY2025 AI operating loss (-$6,355M)', 0.002),
      },
    },
    nodeHistoricalCells: {
      'space_external_revenue@FY23A': aud(3.557, 'SEC Form 424B4 Note 3/20 Space FY23A revenue ($3,557M)', 0.002),
      'space_external_revenue@FY24A': aud(3.796, 'SEC Form 424B4 Note 3/20 Space FY24A revenue ($3,796M)', 0.002),
      'space_external_revenue@FY25A': aud(4.086, 'SEC Form 424B4 Note 3/20 Space FY25A revenue ($4,086M)', 0.002),
      'connectivity_revenue@FY23A': aud(3.869, 'SEC Form 424B4 Note 3/20 Connectivity FY23A revenue ($3,869M)', 0.002),
      'connectivity_revenue@FY24A': aud(7.599, 'SEC Form 424B4 Note 3/20 Connectivity FY24A revenue ($7,599M)', 0.002),
      'connectivity_revenue@FY25A': aud(11.387, 'SEC Form 424B4 Note 3/20 Connectivity FY25A revenue ($11,387M)', 0.002),
      'si_revenue@FY23A': aud(2.961, 'SEC Form 424B4 Note 3/20 AI FY23A revenue ($2,961M)', 0.002),
      'si_revenue@FY24A': aud(2.62, 'SEC Form 424B4 Note 3/20 AI FY24A revenue ($2,620M)', 0.002),
      'si_revenue@FY25A': aud(3.201, 'SEC Form 424B4 Note 3/20 AI FY25A revenue ($3,201M)', 0.002),
      'space_facilities_capex@FY24A': aud(2.032, 'SEC Form 424B4 Note 20 Space FY24A CapEx ($2,032M)', 0.002),
      'space_facilities_capex@FY25A': aud(3.832, 'SEC Form 424B4 Note 20 Space FY25A CapEx ($3,832M)', 0.002),
      'conn_sat_capex@FY24A': aud(3.498, 'SEC Form 424B4 Note 20 Connectivity FY24A CapEx ($3,498M)', 0.002),
      'conn_sat_capex@FY25A': aud(4.178, 'SEC Form 424B4 Note 20 Connectivity FY25A CapEx ($4,178M)', 0.002),
      'si_ai_capex@FY24A': aud(5.633, 'SEC Form 424B4 Note 20 AI FY24A CapEx ($5,633M)', 0.002),
      'si_ai_capex@FY25A': aud(12.727, 'SEC Form 424B4 Note 20 AI FY25A CapEx ($12,727M)', 0.002),
      'total_capex_model@FY23A': aud(4.415, 'SEC Form 424B4 p. F-9 FY23A PP&E CapEx ($4,415M)', 0.002),
      'd_starlink_subscribers_m@FY23A': {
        value: 2.3,
        tolerance: 0.05,
        allowedTags: ['official', 'audited'],
        expectedScale: 1e6,
        expectedUnit: '1',
        expectedCurrency: null,
        citation: 'SEC Form 424B4 MD&A FY2023 Period-End Starlink Subscribers (2.3M)',
      },
      'd_starlink_subscribers_m@FY24A': {
        value: 4.4,
        tolerance: 0.05,
        allowedTags: ['official', 'audited'],
        expectedScale: 1e6,
        expectedUnit: '1',
        expectedCurrency: null,
        citation: 'SEC Form 424B4 MD&A FY2024 Period-End Starlink Subscribers (4.4M)',
      },
      'd_starlink_subscribers_m@FY25A': {
        value: 8.9,
        tolerance: 0.05,
        allowedTags: ['official', 'audited'],
        expectedScale: 1e6,
        expectedUnit: '1',
        expectedCurrency: null,
        citation: 'SEC Form 424B4 MD&A FY2025 Period-End Starlink Subscribers (8.9M)',
      },
      'd_starlink_consumer_arpu@FY23A': {
        value: 99.0,
        tolerance: 0.5,
        allowedTags: ['official', 'audited'],
        expectedScale: 1,
        expectedUnit: 'currency',
        expectedCurrency: 'USD',
        citation: 'SEC Form 424B4 MD&A FY2023 Starlink ARPU ($99/mo)',
      },
      'd_starlink_consumer_arpu@FY24A': {
        value: 91.0,
        tolerance: 0.5,
        allowedTags: ['official', 'audited'],
        expectedScale: 1,
        expectedUnit: 'currency',
        expectedCurrency: 'USD',
        citation: 'SEC Form 424B4 MD&A FY2024 Starlink ARPU ($91/mo)',
      },
      'd_starlink_consumer_arpu@FY25A': {
        value: 81.0,
        tolerance: 0.5,
        allowedTags: ['official', 'audited'],
        expectedScale: 1,
        expectedUnit: 'currency',
        expectedCurrency: 'USD',
        citation: 'SEC Form 424B4 MD&A FY2025 Starlink ARPU ($81/mo)',
      },
      'd_ai_compute_gw@FY23A': {
        value: 0.0,
        tolerance: 0.05,
        allowedTags: ['official', 'audited'],
        expectedScale: 1,
        expectedUnit: 'GW',
        expectedCurrency: null,
        citation: 'SEC Form 424B4 MD&A FY2023 AI Nameplate Compute Draw (0.0 GW)',
      },
      'd_ai_compute_gw@FY24A': {
        value: 0.3,
        tolerance: 0.05,
        allowedTags: ['official', 'audited'],
        expectedScale: 1,
        expectedUnit: 'GW',
        expectedCurrency: null,
        citation: 'SEC Form 424B4 MD&A FY2024 AI Nameplate Compute Draw (0.3 GW)',
      },
      'd_ai_compute_gw@FY25A': {
        value: 0.8,
        tolerance: 0.05,
        allowedTags: ['official', 'audited'],
        expectedScale: 1,
        expectedUnit: 'GW',
        expectedCurrency: null,
        citation: 'SEC Form 424B4 MD&A FY2025 AI Nameplate Compute Draw (0.8 GW)',
      },
    },
    evBridgeItems: {
      bridge_cash_and_mkt_sec: off(
        89.855,
        'SEC 10-Q Q3 2026 Cash ($51.294B) + Marketable securities ($38.561B)',
      ),
      bridge_senior_notes_and_other_debt: off(
        -24.964,
        'SEC 10-Q Q3 2026 Note 9 Senior Notes net & other debt',
      ),
      bridge_valor_sale_leaseback: off(
        -12.897,
        'SEC 10-Q Q3 2026 Note 9 Valor related-party financing obligation',
      ),
      bridge_finance_lease_liabilities: off(
        -0.983,
        'SEC 10-Q Q3 2026 Note 9 Finance lease liabilities',
      ),
    },
    undisclosedNodeCells: [],
    undisclosedHistoricalAccountingCells: [
      'FY23A.cash_and_investments',
      'FY23A.total_debt',
      'FY23A.total_assets',
      'FY23A.total_liabilities',
    ],
  },

  'mixue-02097': {
    slug: 'mixue-02097',
    monetaryScale: 1e8,
    reportingCurrency: 'CNY',
    regulatoryFilingSourceIds: [
      'SRC-MIXUE-HKEX-2025AR',
      'SRC-MIXUE-HKEX-2026H1-INTERIM',
      'SRC-MIXUE-HKEX-MONTHLY-202611',
    ],
    disclosedOfficialDrivers: {
      d_h1_2026_stores_tier12: {
        value: 25019,
        tolerance: 1,
        allowedTags: ['official'],
        expectedScale: 1,
        expectedUnit: '1',
        expectedCurrency: null,
        citation:
          'HKEX 2026 Interim Report 2026-06-30 Tier 1/New-Tier-1/Tier 2 stores (2,906 + 10,696 + 11,417)',
      },
      d_h1_2026_stores_tier3: {
        value: 34590,
        tolerance: 1,
        allowedTags: ['official'],
        expectedScale: 1,
        expectedUnit: '1',
        expectedCurrency: null,
        citation: 'HKEX 2026 Interim Report 2026-06-30 Tier 3 & below stores',
      },
      d_h1_2026_stores_overseas: {
        value: 4378,
        tolerance: 1,
        allowedTags: ['official'],
        expectedScale: 1,
        expectedUnit: '1',
        expectedCurrency: null,
        citation: 'HKEX 2026 Interim Report 2026-06-30 Overseas stores',
      },
      d_h1_2026_new_open_total: {
        value: 5455,
        tolerance: 1,
        allowedTags: ['official'],
        expectedScale: 1,
        expectedUnit: '1',
        expectedCurrency: null,
        citation: 'HKEX 2026 Interim Report 2026H1 New stores opened',
      },
      d_h1_2026_closed_total: {
        value: 1289,
        tolerance: 1,
        allowedTags: ['official'],
        expectedScale: 1,
        expectedUnit: '1',
        expectedCurrency: null,
        citation: 'HKEX 2026 Interim Report 2026H1 Stores closed',
      },
      d_special_dividend_2026h2_yi: {
        value: 10.0599,
        tolerance: 0.01,
        allowedTags: ['official'],
        expectedScale: 1e8,
        expectedUnit: 'currency',
        expectedCurrency: 'CNY',
        citation: 'HKEX Special Dividend Announcement paid 2026-11-06 (RMB 2.65/sh * 379,618,800)',
      },
    },
    disclosedAssetClassNbvs: [],
    dilutedShares: {
      value: 0.3796188,
      tolerance: 1e-7,
      allowedTags: ['official'],
      expectedScale: 1e9,
      expectedUnit: 'share',
      expectedCurrency: null,
      citation: 'HKEX Monthly Return Nov 2026 (379,618,800 issued shares = 0.3796188B)',
    },
    snapshotMetrics: {
      '2026H1': {
        revenue: off(152.158, 'HKEX 2026 Interim Report 2026H1 Revenue'),
        gross_profit: off(46.2969, 'HKEX 2026 Interim Report 2026H1 Gross profit'),
        profit_for_period: off(23.1927, 'HKEX 2026 Interim Report 2026H1 Profit for the period'),
        stores_total: {
          value: 63987,
          tolerance: 1,
          allowedTags: ['official'],
          expectedScale: 1,
          expectedUnit: '1',
          expectedCurrency: null,
          citation: 'HKEX 2026 Interim Report 2026-06-30 Total global stores',
        },
        stores_tier12: {
          value: 25019,
          tolerance: 1,
          allowedTags: ['official'],
          expectedScale: 1,
          expectedUnit: '1',
          expectedCurrency: null,
          citation: 'HKEX 2026 Interim Report 2026-06-30 Tier 1/New-Tier-1/Tier 2 stores',
        },
        stores_tier3_below: {
          value: 34590,
          tolerance: 1,
          allowedTags: ['official'],
          expectedScale: 1,
          expectedUnit: '1',
          expectedCurrency: null,
          citation: 'HKEX 2026 Interim Report 2026-06-30 Tier 3 & below stores',
        },
        stores_overseas: {
          value: 4378,
          tolerance: 1,
          allowedTags: ['official'],
          expectedScale: 1,
          expectedUnit: '1',
          expectedCurrency: null,
          citation: 'HKEX 2026 Interim Report 2026-06-30 Overseas stores',
        },
      },
    },
    anchorBalanceSheet: {
      cash_and_equivalents: off(60.2794, 'HKEX 2026 Interim Report Cash and cash equivalents'),
      short_term_investments: off(
        139.0624,
        'HKEX 2026 Interim Report Current FVTPL (80.9606) + Current time deposits & restricted (58.1018)',
      ),
      accounts_receivable: off(0.6092, 'HKEX 2026 Interim Report Trade receivables'),
      inventory: off(38.2818, 'HKEX 2026 Interim Report Inventories'),
      other_current_assets: off(
        6.1338,
        'HKEX 2026 Interim Report Prepayments, other receivables and other assets',
      ),
      ppe_net: off(54.895, 'HKEX 2026 Interim Report Property, plant and equipment'),
      lease_rou_assets: off(5.4338, 'HKEX 2026 Interim Report Right-of-use assets'),
      intangibles_and_goodwill: off(
        2.606,
        'HKEX 2026 Interim Report Goodwill (0.9185) + Other intangible assets (1.6875)',
      ),
      other_non_current_assets: off(
        21.4448,
        'HKEX 2026 Interim Report NC Time deposits (17.1656) + InvProp + Assoc + FVOCI + DTA + Other NCA',
      ),
      total_assets: off(328.7462, 'HKEX 2026 Interim Report Total assets'),
      accounts_payable: off(18.5985, 'HKEX 2026 Interim Report Trade payables'),
      deferred_revenue: off(
        6.0064,
        'HKEX 2026 Interim Report Contract liabilities (5.9403 curr + 0.0661 non-curr)',
      ),
      other_current_liabilities: off(
        28.0238,
        'HKEX 2026 Interim Report Other payables & accruals (24.4875) + Tax payable (3.5363)',
      ),
      notes_and_bank_debt: off(0.0, 'HKEX 2026 Interim Report Zero interest-bearing bank borrowings'),
      sale_leaseback_debt: off(0.0, 'HKEX 2026 Interim Report Zero sale-leaseback debt'),
      lease_liabilities: off(
        2.2775,
        'HKEX 2026 Interim Report Lease liabilities (0.9408 curr + 1.3367 non-curr)',
      ),
      other_non_current_liabilities: off(
        3.2067,
        'HKEX 2026 Interim Report Deferred income (2.2433) + NC payables + DTL + Other NCL',
      ),
      total_liabilities: off(58.1129, 'HKEX 2026 Interim Report Total liabilities'),
      paid_in_capital_and_apic: off(
        67.663,
        'HKEX 2026 Interim Report Share capital (3.7962) + Capital/IPO reserves (63.8668)',
      ),
      retained_earnings: off(199.6469, 'HKEX 2026 Interim Report Retained profits'),
      other_equity_and_oci: off(0.0, 'HKEX 2026 Interim Report Other equity'),
      non_controlling_interest: off(3.3234, 'HKEX 2026 Interim Report Non-controlling interests'),
      total_equity: off(270.6333, 'HKEX 2026 Interim Report Total equity'),
    },
    stubRealizedStatements: {
      revenue: off(152.158, 'HKEX 2026 Interim Report 2026H1 Revenue'),
      cogs: off(105.8611, 'HKEX 2026 Interim Report 2026H1 Cost of sales'),
      gross_profit: off(46.2969, 'HKEX 2026 Interim Report 2026H1 Gross profit'),
      sga_expense: off(
        17.3298,
        'HKEX 2026 Interim Report 2026H1 Selling & distribution (11.2294) + Admin (6.1004)',
      ),
      rd_expense: off(0.4039, 'HKEX 2026 Interim Report 2026H1 R&D'),
      impairment_expense: off(0.0645, 'HKEX 2026 Interim Report 2026H1 Impairment'),
      other_operating_income_net: off(
        0.0144,
        'HKEX 2026 Interim Report 2026H1 Other operating income ex-interest (1.2755 - 1.2611 interest income, matching H2E EBIT basis)',
      ),
      operating_income: off(
        28.5131,
        'HKEX 2026 Interim Report 2026H1 Operating profit ex-interest income (PBT 29.7571 - intInc 1.2611 + finCost 0.0348 - assoc 0.0177)',
      ),
      interest_income: off(1.2611, 'HKEX 2026 Interim Report 2026H1 Cash Flow Note Interest income'),
      interest_expense: off(0.0348, 'HKEX 2026 Interim Report 2026H1 Finance costs'),
      other_non_op_income: off(0.0177, 'HKEX 2026 Interim Report 2026H1 Share of associates'),
      income_tax_expense: off(6.5644, 'HKEX 2026 Interim Report 2026H1 Income tax expense'),
      net_income: off(23.1927, 'HKEX 2026 Interim Report 2026H1 Profit for the period'),
      minority_interest_income: off(0.2296, 'HKEX 2026 Interim Report 2026H1 NCI profit'),
      da_total: off(3.1537, 'HKEX 2026 Interim Report 2026H1 Total D&A'),
      da_ppe: off(2.4139, 'HKEX 2026 Interim Report 2026H1 PP&E depreciation'),
      amort_intangibles: off(
        0.1182,
        'HKEX 2026 Interim Report 2026H1 Intangible & investment property amortization',
      ),
      amort_rou: off(0.6216, 'HKEX 2026 Interim Report 2026H1 ROU depreciation'),
      sbc_expense: off(0.0463, 'HKEX 2026 Interim Report 2026H1 Share-based payment'),
      gaap_ocf: off(20.4982, 'HKEX 2026 Interim Report 2026H1 Operating cash flow'),
      capex: off(2.8937, 'HKEX 2026 Interim Report 2026H1 PP&E cash CapEx'),
      other_investing_cf: off(
        -30.9509,
        'HKEX 2026 Interim Report 2026H1 Time deposits, FVTPL & intangible/land investing CF',
      ),
      cfi_total: off(-33.8446, 'HKEX 2026 Interim Report 2026H1 Investing cash flow'),
      debt_repaid: off(0.2817, 'HKEX 2026 Interim Report 2026H1 Bank borrowings repaid'),
      ifrs_lease_principal_paid: off(0.5429, 'HKEX 2026 Interim Report 2026H1 Lease principal paid'),
      other_financing_cf: off(0.3069, 'HKEX 2026 Interim Report 2026H1 Other financing inflows'),
      cff_total: off(-0.5177, 'HKEX 2026 Interim Report 2026H1 Financing cash flow'),
      fx_effect_on_cash: off(-0.1475, 'HKEX 2026 Interim Report 2026H1 FX effect on cash'),
      net_cash_change: off(-14.0116, 'HKEX 2026 Interim Report 2026H1 Net decrease in cash'),
      beginning_cash_cf_basis: off(74.291, 'HKEX 2026 Interim Report 2025-12-31 Opening cash'),
      ending_cash_cf_basis: off(60.2794, 'HKEX 2026 Interim Report 2026-06-30 Ending cash'),
    },
    stubRealizedSegments: {
      supply_chain_goods: {
        revenue: off(142.6491, 'HKEX 2026 Interim Report Note 4 Goods revenue'),
        other_operating_income_net: {
          value: -0.0501,
          tolerance: 1e-4,
          allowedTags: ['modeled'],
          mustBeBacksolved: true,
          citation:
            '2026H1 ex-interest other operating income (0.0144) minus impairment (0.0645), matching consolidated ex-interest EBIT 28.5131',
        },
        operating_income: {
          value: 25.1948,
          tolerance: 1e-4,
          allowedTags: ['modeled'],
          mustBeBacksolved: true,
          citation:
            'Modeled supply_chain_goods segment EBIT reconciling with equipment_sales (0.7868) + franchise_services (2.5315) = consolidated 28.5131',
        },
        capex: {
          value: 2.8937,
          tolerance: 1e-4,
          allowedTags: ['modeled'],
          citation:
            'HKEX Note 4 does not report statutory operating segments; group PP&E CapEx allocation to supply_chain_goods MUST be modeled',
        },
      },
      equipment_sales: {
        revenue: off(5.3265, 'HKEX 2026 Interim Report Note 4 Equipment revenue'),
        other_operating_income_net: {
          value: 0,
          tolerance: 1e-4,
          allowedTags: ['modeled'],
          citation:
            'HKEX Note 4 does not report statutory operating segments; zero allocation MUST be modeled (not official)',
        },
        capex: {
          value: 0,
          tolerance: 1e-4,
          allowedTags: ['modeled'],
          citation:
            'HKEX Note 4 does not report statutory operating segments; zero CapEx allocation MUST be modeled (not official)',
        },
      },
      franchise_services: {
        revenue: off(4.1824, 'HKEX 2026 Interim Report Note 4 Franchise revenue'),
        other_operating_income_net: {
          value: 0,
          tolerance: 1e-4,
          allowedTags: ['modeled'],
          citation:
            'HKEX Note 4 does not report statutory operating segments; zero allocation MUST be modeled (not official)',
        },
        capex: {
          value: 0,
          tolerance: 1e-4,
          allowedTags: ['modeled'],
          citation:
            'HKEX Note 4 does not report statutory operating segments; zero CapEx allocation MUST be modeled (not official)',
        },
      },
    },
    stubNodeCells: {
      other_operating_income_net_yi: off(
        0.0144,
        'HKEX 2026 Interim Report 2026H1 Other operating income ex-interest (1.2755 - 1.2611)',
        1e-4,
      ),
      minority_interest_income_yi: off(
        0.2296,
        'HKEX 2026 Interim Report 2026H1 NCI profit',
        1e-4,
      ),
      rev_supply_chain_goods: off(142.6491, 'HKEX 2026 Interim Report Note 4 Goods revenue', 1e-4),
      rev_equipment_sales: off(5.3265, 'HKEX 2026 Interim Report Note 4 Equipment revenue', 1e-4),
      rev_franchise_services: off(4.1824, 'HKEX 2026 Interim Report Note 4 Franchise revenue', 1e-4),
    },
    historicalPeriods: {
      FY22A: {
        revenue: aud(135.75577, 'HKEX 2025 Prospectus App I p.I-5 FY2022 Audited Revenue (13,575,577 RMB\'000)', 0.002),
        cogs: aud(97.2874, 'HKEX 2025 Prospectus App I p.I-5 FY2022 Cost of sales (9,728,740)', 0.002),
        gross_profit: aud(38.46837, 'HKEX 2025 Prospectus App I p.I-5 FY2022 Audited Gross profit (3,846,837)', 0.002),
        rd_expense: aud(0.32304, 'HKEX 2025 Prospectus App I p.I-5 FY2022 R&D (32,304)', 0.002),
        sga_expense: aud(12.70937, 'HKEX 2025 Prospectus App I p.I-5 FY2022 S&D + Admin (1,270,937)', 0.002),
        impairment_expense: aud(0.04098, 'HKEX 2025 Prospectus App I p.I-5 FY2022 Impairment (4,098)', 0.002),
        other_operating_income_net: aud(1.27915, 'HKEX 2025 Prospectus App I p.I-5 FY2022 Other income & gains net (127,915)', 0.002),
        operating_income: aud(26.67413, 'HKEX 2025 Prospectus App I p.I-5 FY2022 Operating profit (2,667,413)', 0.002),
        interest_expense: aud(0.0919, 'HKEX 2025 Prospectus App I p.I-5 FY2022 Finance costs (9,190)', 0.002),
        other_non_op_income: aud(-0.0018, 'HKEX 2025 Prospectus App I p.I-5 FY2022 Share of associates (-180)', 0.002),
        income_tax_expense: aud(6.44952, 'HKEX 2025 Prospectus App I p.I-5 FY2022 Income tax expense (644,952)', 0.002),
        net_income: aud(20.13091, 'HKEX 2025 Prospectus App I p.I-5 FY2022 Audited Consolidated Profit for the year (2,013,091)', 0.002),
        minority_interest_income: aud(0.16376, 'HKEX 2025 Prospectus App I p.I-5 FY2022 Audited NCI profit (16,376)', 0.002),
        gaap_ocf: aud(24.30631, 'HKEX 2025 Prospectus App I p.I-15 FY2022 Audited OCF (2,430,631)', 0.002),
        capex: aud(9.97293, 'HKEX 2025 Prospectus App I p.I-16 FY2022 Audited PP&E CapEx (997,293)', 0.002),
        total_assets: aud(99.45356, 'HKEX 2025AR p.5 Five-Year Summary 2022-12-31 Total assets (9,945,356)', 0.002),
        total_liabilities: aud(24.66089, 'HKEX 2025AR p.5 Five-Year Summary 2022-12-31 Total liabilities (2,466,089)', 0.002),
        total_equity: aud(74.79267, 'HKEX 2025AR p.5 Five-Year Summary 2022-12-31 Total equity (7,479,267)', 0.002),
      },
      FY23A: {
        revenue: aud(203.02465, 'HKEX 2024AR p.99 & Prospectus FY2023 Audited Revenue (20,302,465)', 0.002),
        cogs: aud(143.03498, 'HKEX 2024AR p.99 FY2023 Cost of sales (14,303,498)', 0.002),
        gross_profit: aud(59.98967, 'HKEX 2024AR p.99 & Prospectus FY2023 Audited Gross profit (5,998,967)', 0.002),
        rd_expense: aud(0.85, 'HKEX 2024AR p.99 FY2023 R&D (85,000)', 0.002),
        sga_expense: aud(19.2921, 'HKEX 2024AR p.99 FY2023 S&D + Admin (1,929,210)', 0.002),
        impairment_expense: aud(0.63886, 'HKEX 2024AR p.99 FY2023 Net Impairment (63,886)', 0.002),
        other_operating_income_net: aud(2.47632, 'HKEX 2024AR p.99 FY2023 Other income & gains net (247,632)', 0.002),
        operating_income: aud(41.68503, 'HKEX 2024AR p.99 FY2023 Operating profit (4,168,503)', 0.002),
        interest_expense: aud(0.14697, 'HKEX 2024AR p.99 FY2023 Finance costs (14,697)', 0.002),
        other_non_op_income: aud(0.00196, 'HKEX 2024AR p.99 FY2023 Share of associates (196)', 0.002),
        income_tax_expense: aud(9.67397, 'HKEX 2024AR p.99 FY2023 Income tax expense (967,397)', 0.002),
        net_income: aud(31.86605, 'HKEX 2024AR p.99 FY2023 Audited Consolidated Profit for the year (3,186,605)', 0.002),
        minority_interest_income: aud(0.49264, 'HKEX 2024AR p.99 FY2023 Audited NCI profit (49,264)', 0.002),
        gaap_ocf: aud(37.93872, 'HKEX 2024AR p.106 & Prospectus FY2023 Audited OCF (3,793,872)', 0.002),
        capex: aud(16.85292, 'HKEX 2024AR p.107 & Prospectus FY2023 Audited PP&E CapEx (1,685,292)', 0.002),
        total_assets: aud(145.93566, 'HKEX 2025AR p.5 Five-Year Summary 2023-12-31 Total assets (14,593,566)', 0.002),
        total_liabilities: aud(39.98101, 'HKEX 2025AR p.5 Five-Year Summary 2023-12-31 Total liabilities (3,998,101)', 0.002),
        total_equity: aud(105.95465, 'HKEX 2025AR p.5 Five-Year Summary 2023-12-31 Total equity (10,595,465)', 0.002),
      },
      FY24A: {
        revenue: aud(248.28874, 'HKEX 2025AR p.107 FY2024 Audited Revenue (24,828,874)', 0.002),
        cogs: aud(167.68667, 'HKEX 2025AR p.107 FY2024 Cost of sales (16,768,667)', 0.002),
        gross_profit: aud(80.60207, 'HKEX 2025AR p.107 FY2024 Audited Gross profit (8,060,207)', 0.002),
        rd_expense: aud(1.0487, 'HKEX 2025AR p.107 FY2024 R&D (104,870)', 0.002),
        sga_expense: aud(23.54589, 'HKEX 2025AR p.107 FY2024 S&D + Admin (2,354,589)', 0.002),
        impairment_expense: aud(0.00329, 'HKEX 2025AR p.107 FY2024 Impairment (329)', 0.002),
        other_operating_income_net: aud(2.19547, 'HKEX 2025AR p.107 FY2024 Other income & gains net (219,547)', 0.002),
        operating_income: aud(58.19966, 'HKEX 2025AR p.107 FY2024 Operating profit (5,819,966)', 0.002),
        interest_expense: aud(0.06367, 'HKEX 2025AR p.107 FY2024 Finance costs (6,367)', 0.002),
        other_non_op_income: aud(-0.03016, 'HKEX 2025AR p.107 FY2024 Share of associates (-3,016)', 0.002),
        income_tax_expense: aud(13.5638, 'HKEX 2025AR p.107 FY2024 Income tax expense (1,356,380)', 0.002),
        net_income: aud(44.54203, 'HKEX 2025AR p.107 FY2024 Audited Consolidated Profit for the year (4,454,203)', 0.002),
        minority_interest_income: aud(0.17699, 'HKEX 2025AR p.107 FY2024 Audited NCI profit (17,699)', 0.002),
        gaap_ocf: aud(60.08708, 'HKEX 2025AR p.114 FY2024 Audited OCF (6,008,708)', 0.002),
        capex: aud(14.38614, 'HKEX 2025AR p.115 FY2024 Audited PP&E CapEx (1,438,614)', 0.002),
        total_assets: aud(197.83322, 'HKEX 2025AR p.5 Five-Year Summary 2024-12-31 Total assets (19,783,322)', 0.002),
        total_liabilities: aud(47.22502, 'HKEX 2025AR p.5 Five-Year Summary 2024-12-31 Total liabilities (4,722,502)', 0.002),
        total_equity: aud(150.6082, 'HKEX 2025AR p.5 Five-Year Summary 2024-12-31 Total equity (15,060,820)', 0.002),
      },
      FY25A: {
        revenue: aud(335.59923, 'HKEX 2025AR p.107 FY2025 Audited Revenue (33,559,923)', 0.002),
        cogs: aud(231.08161, 'HKEX 2025AR p.107 FY2025 Cost of sales (23,108,161)', 0.002),
        gross_profit: aud(104.51762, 'HKEX 2025AR p.107 FY2025 Audited Gross profit (10,451,762)', 0.002),
        rd_expense: aud(1.01348, 'HKEX 2025AR p.107 FY2025 R&D (101,348)', 0.002),
        sga_expense: aud(31.18415, 'HKEX 2025AR p.107 FY2025 S&D + Admin (3,118,415)', 0.002),
        impairment_expense: aud(0.24581, 'HKEX 2025AR p.107 FY2025 Impairment (24,581)', 0.002),
        other_operating_income_net: aud(3.47626, 'HKEX 2025AR p.107 FY2025 Other income & gains net (347,626)', 0.002),
        operating_income: aud(75.55044, 'HKEX 2025AR p.107 FY2025 Operating profit (7,555,044)', 0.002),
        interest_expense: aud(0.04931, 'HKEX 2025AR p.107 FY2025 Finance costs (4,931)', 0.002),
        other_non_op_income: aud(0.00051, 'HKEX 2025AR p.107 FY2025 Share of associates (51)', 0.002),
        income_tax_expense: aud(16.23087, 'HKEX 2025AR p.107 FY2025 Income tax expense (1,623,087)', 0.002),
        net_income: aud(59.27077, 'HKEX 2025AR p.107 FY2025 Audited Consolidated Profit for the year (5,927,077)', 0.002),
        minority_interest_income: aud(0.40373, 'HKEX 2025AR p.107 FY2025 Audited NCI profit (40,373)', 0.002),
        gaap_ocf: aud(60.39033, 'HKEX 2025AR p.114 FY2025 Audited OCF (6,039,033)', 0.002),
        capex: aud(6.8513, 'HKEX 2025AR p.115 FY2025 Audited PP&E CapEx (685,130)', 0.002),
        cash_and_equivalents: aud(
          74.291,
          'HKEX 2026 Interim Comparative 2025-12-31 Cash & cash equivalents',
          0.002,
        ),
        cash_and_investments: aud(
          173.1866,
          'HKEX 2026 Interim Comparative 2025-12-31 Cash & current financial assets (74.2910 + 98.8956)',
          0.005,
        ),
        ppe_net: aud(54.58687, 'HKEX 2026 Interim Comparative 2025-12-31 PP&E net (5,458,687)', 0.002),
        deferred_revenue: aud(4.85137, 'HKEX 2026 Interim Comparative 2025-12-31 Contract liabilities (485,137)', 0.002),
        total_debt: aud(0.28166, 'HKEX 2026 Interim Comparative 2025-12-31 Bank borrowings (28,166)', 0.002),
        total_assets: aud(307.93625, 'HKEX 2025AR & 2026 Interim Comparative 2025-12-31 Total assets', 0.002),
        total_liabilities: aud(
          60.24867,
          'HKEX 2025AR & 2026 Interim Comparative 2025-12-31 Total liabilities',
          0.002,
        ),
        total_equity: aud(247.68758, 'HKEX 2025AR & 2026 Interim Comparative 2025-12-31 Total equity', 0.002),
      },
    },
    nodeHistoricalCells: {
      'rev_supply_chain_goods@FY25A': aud(314.3947, 'HKEX 2025AR/Results Note 3 Goods revenue (31,439,469 RMB\'000)', 0.002),
      'rev_equipment_sales@FY25A': aud(13.2656, 'HKEX 2025AR/Results Note 3 Equipment revenue (1,326,564 RMB\'000)', 0.002),
      'rev_franchise_services@FY25A': aud(7.9389, 'HKEX 2025AR/Results Note 3 Franchise revenue (793,890 RMB\'000)', 0.002),
      'rev_supply_chain_goods@FY24A': aud(234.5246, 'HKEX 2025AR/Results Note 3 FY24 Goods revenue (23,452,457)', 0.002),
      'rev_equipment_sales@FY24A': aud(7.5637, 'HKEX 2025AR/Results Note 3 FY24 Equipment revenue (756,372)', 0.002),
      'rev_franchise_services@FY24A': aud(6.2005, 'HKEX 2025AR/Results Note 3 FY24 Franchise revenue (620,045)', 0.002),
      'c_stores_tier12@FY22A': {
        value: 11639,
        tolerance: 1,
        allowedTags: ['audited', 'official'],
        expectedScale: 1,
        expectedUnit: '1',
        expectedCurrency: null,
        citation: 'HKEX 2025 Prospectus Summary p.6 2022-12-31 Tier 1/New-T1/Tier 2 stores (1,190+5,710+4,739)',
      },
      'c_stores_tier3@FY22A': {
        value: 15549,
        tolerance: 1,
        allowedTags: ['audited', 'official'],
        expectedScale: 1,
        expectedUnit: '1',
        expectedCurrency: null,
        citation: 'HKEX 2025 Prospectus Summary p.6 2022-12-31 Tier 3 & below stores',
      },
      'c_stores_tier12@FY25A': {
        value: 23237,
        tolerance: 1,
        allowedTags: ['audited', 'official'],
        expectedScale: 1,
        expectedUnit: '1',
        expectedCurrency: null,
        citation: 'HKEX 2025 Annual Report p.11 2025-12-31 Tier 1/New-Tier-1/Tier 2 stores (2,635+10,036+10,566)',
      },
      'c_stores_tier3@FY25A': {
        value: 32119,
        tolerance: 1,
        allowedTags: ['audited', 'official'],
        expectedScale: 1,
        expectedUnit: '1',
        expectedCurrency: null,
        citation: 'HKEX 2025 Annual Report p.11 2025-12-31 Tier 3 & below stores',
      },
      'c_stores_overseas@FY25A': {
        value: 4467,
        tolerance: 1,
        allowedTags: ['audited', 'official'],
        expectedScale: 1,
        expectedUnit: '1',
        expectedCurrency: null,
        citation: 'HKEX 2025 Annual Report p.11 2025-12-31 Overseas stores',
      },
      'global_stores_total@FY25A': {
        value: 59823,
        tolerance: 1,
        allowedTags: ['audited', 'official'],
        expectedScale: 1,
        expectedUnit: '1',
        expectedCurrency: null,
        citation: 'HKEX 2025 Annual Report p.11 2025-12-31 Global total stores',
      },
    },
    evBridgeItems: {
      bridge_cash_deposits_wealth_mgmt: off(
        216.3926,
        'HKEX 2026 Interim Report Unrestricted cash (60.2794) + time deposits (75.1526) + FVTPL (80.9606)',
        0.02,
      ),
      bridge_zero_bank_debt: off(
        0.0,
        'HKEX 2026 Interim Report Zero interest-bearing bank borrowings',
        1e-4,
      ),
      bridge_special_dividend_202611: off(
        -10.0599,
        'HKEX Special Dividend Announcement paid 2026-11-06 (RMB 2.65/sh * 379,618,800)',
        0.01,
      ),
      bridge_ifrs16_lease_liabilities: off(
        -2.2775,
        'HKEX 2026 Interim Report IFRS 16 Lease liabilities',
        0.005,
      ),
      bridge_minority_interest_nci: off(
        -3.3234,
        'HKEX 2026 Interim Report Non-controlling interests',
        0.005,
      ),
    },
    undisclosedNodeCells: [],
    undisclosedHistoricalAccountingCells: [
      'FY22A.cash_and_investments',
      'FY22A.total_debt',
      'FY23A.cash_and_investments',
      'FY23A.total_debt',
      'FY24A.cash_and_investments',
      'FY24A.total_debt',
      'FY22A.interest_income',
      'FY23A.interest_income',
      'FY24A.interest_income',
      'FY25A.interest_income',
    ],
  },
};
