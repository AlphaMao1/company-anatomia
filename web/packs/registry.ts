import {
  CompanyPackBundleInput,
  loadCompanyPackFromBundle,
  LoadedCompanyPack,
} from '../../src/schema/browserLoader.js';
import {
  compileCompanyPack,
  CompiledCompanyPack,
} from '../../src/runtime/evaluatePack.js';

import spacexMeta from '../../packs/spacex-spcx/meta.json';
import spacexScene from '../../packs/spacex-spcx/scene.json';
import spacexUnit from '../../packs/spacex-spcx/model/unit.json';
import spacexFleet from '../../packs/spacex-spcx/model/fleet.json';
import spacexSegments from '../../packs/spacex-spcx/model/segments.json';
import spacexDrivers from '../../packs/spacex-spcx/model/drivers.json';
import spacexScenarios from '../../packs/spacex-spcx/model/scenarios.json';
import spacexAccounting from '../../packs/spacex-spcx/model/accounting.json';
import spacexValuation from '../../packs/spacex-spcx/model/valuation.json';

import mixueMeta from '../../packs/mixue-02097/meta.json';
import mixueScene from '../../packs/mixue-02097/scene.json';
import mixueUnit from '../../packs/mixue-02097/model/unit.json';
import mixueFleet from '../../packs/mixue-02097/model/fleet.json';
import mixueSegments from '../../packs/mixue-02097/model/segments.json';
import mixueDrivers from '../../packs/mixue-02097/model/drivers.json';
import mixueScenarios from '../../packs/mixue-02097/model/scenarios.json';
import mixueAccounting from '../../packs/mixue-02097/model/accounting.json';
import mixueValuation from '../../packs/mixue-02097/model/valuation.json';

import alibabaMeta from '../../packs/alibaba-baba/meta.json';
import alibabaScene from '../../packs/alibaba-baba/scene.json';
import alibabaUnit from '../../packs/alibaba-baba/model/unit.json';
import alibabaFleet from '../../packs/alibaba-baba/model/fleet.json';
import alibabaSegments from '../../packs/alibaba-baba/model/segments.json';
import alibabaDrivers from '../../packs/alibaba-baba/model/drivers.json';
import alibabaScenarios from '../../packs/alibaba-baba/model/scenarios.json';
import alibabaAccounting from '../../packs/alibaba-baba/model/accounting.json';
import alibabaValuation from '../../packs/alibaba-baba/model/valuation.json';

export type BenchmarkCompanySlug = 'spacex-spcx' | 'mixue-02097' | 'alibaba-baba';

export const BENCHMARK_COMPANY_SLUGS: readonly BenchmarkCompanySlug[] = [
  'spacex-spcx',
  'mixue-02097',
  'alibaba-baba',
] as const;

const RAW_PACK_BUNDLES: Readonly<Record<BenchmarkCompanySlug, CompanyPackBundleInput>> = {
  'spacex-spcx': {
    meta: spacexMeta,
    scene: spacexScene,
    unit: spacexUnit,
    fleet: spacexFleet,
    segments: spacexSegments,
    drivers: spacexDrivers,
    scenarios: spacexScenarios,
    accounting: spacexAccounting,
    valuation: spacexValuation,
    packDir: 'bundle://spacex-spcx',
    customTsLines: 0,
  },
  'mixue-02097': {
    meta: mixueMeta,
    scene: mixueScene,
    unit: mixueUnit,
    fleet: mixueFleet,
    segments: mixueSegments,
    drivers: mixueDrivers,
    scenarios: mixueScenarios,
    accounting: mixueAccounting,
    valuation: mixueValuation,
    packDir: 'bundle://mixue-02097',
    customTsLines: 0,
  },
  'alibaba-baba': {
    meta: alibabaMeta,
    scene: alibabaScene,
    unit: alibabaUnit,
    fleet: alibabaFleet,
    segments: alibabaSegments,
    drivers: alibabaDrivers,
    scenarios: alibabaScenarios,
    accounting: alibabaAccounting,
    valuation: alibabaValuation,
    packDir: 'bundle://alibaba-baba',
    customTsLines: 0,
  },
};

const loadedCache = new Map<BenchmarkCompanySlug, LoadedCompanyPack>();
const compiledCache = new Map<BenchmarkCompanySlug, CompiledCompanyPack>();

export function isRegisteredCompanySlug(slug: string): slug is BenchmarkCompanySlug {
  return slug === 'spacex-spcx' || slug === 'mixue-02097' || slug === 'alibaba-baba';
}

export function getLoadedBenchmarkPack(slug: BenchmarkCompanySlug): LoadedCompanyPack {
  const hit = loadedCache.get(slug);
  if (hit) return hit;
  const loaded = loadCompanyPackFromBundle(RAW_PACK_BUNDLES[slug]);
  loadedCache.set(slug, loaded);
  return loaded;
}

export function getCompiledBenchmarkPack(slug: BenchmarkCompanySlug): CompiledCompanyPack {
  const hit = compiledCache.get(slug);
  if (hit) return hit;
  const loaded = getLoadedBenchmarkPack(slug);
  const compiled = compileCompanyPack(loaded);
  compiledCache.set(slug, compiled);
  return compiled;
}

export function listRegisteredCompanySummaries(): ReadonlyArray<{
  readonly slug: BenchmarkCompanySlug;
  readonly companyName: string;
  readonly ticker: string;
  readonly exchange: string;
  readonly reportingCurrency: string;
  readonly tradingCurrency: string;
}> {
  return BENCHMARK_COMPANY_SLUGS.map((slug) => {
    const p = getLoadedBenchmarkPack(slug);
    return {
      slug,
      companyName: p.meta.company_name,
      ticker: p.meta.ticker,
      exchange: p.meta.exchange,
      reportingCurrency: p.meta.reporting_currency,
      tradingCurrency: p.meta.trading_currency,
    };
  });
}
