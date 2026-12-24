import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  buildAllNodesMap,
  CompanyPackBundleInput,
  loadCompanyPackFromBundle,
  LoadedCompanyPack,
  PackLoadError,
  validateCrossShardIntegrityCore,
} from './browserLoader.js';
import { MetaJson, MetaJsonSchema } from './meta.js';
import {
  AccountingShardSchema,
  DriversShardSchema,
  FleetShardSchema,
  MergedModel,
  ScenariosShardSchema,
  SegmentsShardSchema,
  UnitShardSchema,
  ValuationShardSchema,
} from './model.js';
import { SceneJson, SceneJsonSchema } from './scene.js';

export {
  buildAllNodesMap,
  loadCompanyPackFromBundle,
  PackLoadError,
  validateCrossShardIntegrityCore,
};
export type { CompanyPackBundleInput, LoadedCompanyPack };

function readJsonFile(filePath: string): unknown {
  if (!existsSync(filePath)) {
    throw new PackLoadError('missing_pack_file', `缺少必需的 Pack 文件: ${filePath}`);
  }
  const raw = readFileSync(filePath, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new PackLoadError('invalid_json', `JSON 解析失败: ${filePath}`, err);
  }
}

function countCustomTsLines(customDir: string): number {
  if (!existsSync(customDir)) return 0;
  let total = 0;
  for (const entry of readdirSync(customDir)) {
    const full = join(customDir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      total += countCustomTsLines(full);
    } else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) {
      const content = readFileSync(full, 'utf8').trim();
      if (content.length > 0) {
        total += content.split(/\r?\n/).length;
      }
    }
  }
  return total;
}

/**
 * Compile-time shard merger & cross-shard referential integrity loader (Node filesystem entry):
 * Reads meta.json, model/{unit,fleet,segments,drivers,scenarios,accounting,valuation}.json,
 * and scene.json, validates all Zod schemas + cross-file foreign keys + A-01 custom/ LOC count.
 */
export function loadCompanyPack(dir: string): LoadedCompanyPack {
  const packDir = resolve(dir);
  const meta: MetaJson = MetaJsonSchema.parse(readJsonFile(join(packDir, 'meta.json')));

  const modelDir = join(packDir, 'model');
  const unit = UnitShardSchema.parse(readJsonFile(join(modelDir, 'unit.json')));
  const fleet = FleetShardSchema.parse(readJsonFile(join(modelDir, 'fleet.json')));
  const segments = SegmentsShardSchema.parse(readJsonFile(join(modelDir, 'segments.json')));
  const drivers = DriversShardSchema.parse(readJsonFile(join(modelDir, 'drivers.json')));
  const scenarios = ScenariosShardSchema.parse(readJsonFile(join(modelDir, 'scenarios.json')));
  const accounting = AccountingShardSchema.parse(readJsonFile(join(modelDir, 'accounting.json')));
  const valuation = ValuationShardSchema.parse(readJsonFile(join(modelDir, 'valuation.json')));
  const scene: SceneJson = SceneJsonSchema.parse(readJsonFile(join(packDir, 'scene.json')));

  const model: MergedModel = {
    unit,
    fleet,
    segments,
    drivers,
    scenarios,
    accounting,
    valuation,
  };

  validateCrossShardIntegrity(meta, model, scene, packDir);

  const allNodes = buildAllNodesMap(model);

  return {
    packDir,
    meta,
    model,
    scene,
    allNodes,
    customTsLines: countCustomTsLines(join(packDir, 'custom')),
  };
}

export function validateCrossShardIntegrity(
  meta: MetaJson,
  model: MergedModel,
  scene: SceneJson,
  packDir?: string,
): void {
  // NB3 Primary Filing Locator Integrity: regulatory_filing cards pointing to repo docs/primary_filings/*
  // MUST resolve to an actual primary filing extract file on disk when loaded from Node disk.
  if (packDir) {
    const repoRoot = resolve(packDir, '..', '..');
    for (const s of meta.sources) {
      if (s.authority_tier !== 'regulatory_filing') continue;
      const locPath = (s.url_or_locator ?? '').split('#')[0]!.trim();
      if (locPath.startsWith('docs/')) {
        const fullPath = resolve(repoRoot, locPath);
        if (!existsSync(fullPath)) {
          throw new PackLoadError(
            'missing_primary_filing_extract',
            `法定一手来源 "${s.source_id}" 指向的文件 "${locPath}" 不存在`,
          );
        }
      }
    }
  }

  validateCrossShardIntegrityCore(meta, model, scene);
}
