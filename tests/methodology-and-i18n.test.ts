import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type * as THREE from 'three';
import {
  buildComposableCadAssembly,
  BuiltComposableCadAssembly,
  cellNumericValue,
  compileCompanyPack,
  COMPOSABLE_CAD_ALL_12_SHOWCASE_SPEC,
  COMPOSABLE_CAD_PRIMITIVE_KINDS,
  COMPOSABLE_CAD_PRESET_RECIPES,
  ComposableCadAssemblySchema,
  deriveCompanyMethodologyBlueprint,
  INTANGIBLE_PHYSICALIZATION_PLAYBOOK,
  loadCompanyPack,
  localizeCompiledPackWithSidecar,
  PackTranslationSidecarSchema,
  parseGenericWorkbenchQuery,
  PHYSICAL_SUBSTRATE_CATALOG,
  serializeGenericWorkbenchQuery,
  SPATIAL_MECHANISM_TAXONOMY,
} from '../src/index.js';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = testDir.includes('dist-test')
  ? resolve(testDir, '..', '..')
  : resolve(testDir, '..');

const FLAGSHIP_CASES = [
  {
    slug: 'spacex-spcx',
    expectedBaseFairValue: 129.73,
    expectedJointEV: 184.97,
    expectedMedium: 'hybrid_atoms_bits' as const,
  },
  {
    slug: 'mixue-02097',
    expectedBaseFairValue: 415.31,
    expectedJointEV: 416.72,
    expectedMedium: 'atoms' as const,
  },
  {
    slug: 'alibaba-baba',
    expectedBaseFairValue: 126.63,
    expectedJointEV: 132.09,
    expectedMedium: 'hybrid_atoms_bits' as const,
  },
] as const;

function collectBucketGeometries(built: BuiltComposableCadAssembly): Array<{
  readonly name: string;
  readonly geo: THREE.BufferGeometry;
}> {
  const candidates: Array<readonly [string, THREE.BufferGeometry | null]> = [
    ['shellGeo', built.shellGeo],
    ['secondaryGeo', built.secondaryGeo],
    ['cutawayGeo', built.cutawayGeo],
    ['accentGeo', built.accentGeo],
    ['accentSoftGeo', built.accentSoftGeo],
    ['warmAccentGeo', built.warmAccentGeo],
    ['trussGeo', built.trussGeo],
  ];
  return candidates
    .filter((entry): entry is readonly [string, THREE.BufferGeometry] => entry[1] !== null)
    .map(([name, geo]) => ({ name, geo }));
}

describe('Deliverable 1: 4-Law Business Physicalization Methodology Engine', () => {
  it('exposes canonical 7 physical substrates, 6 spatial mechanisms, and 4 intangible playbooks in zh & en', () => {
    assert.equal(Object.keys(PHYSICAL_SUBSTRATE_CATALOG).length, 7);
    assert.equal(SPATIAL_MECHANISM_TAXONOMY.length, 6);
    assert.equal(INTANGIBLE_PHYSICALIZATION_PLAYBOOK.length, 4);
    for (const item of INTANGIBLE_PHYSICALIZATION_PLAYBOOK) {
      assert.ok(item.title.zh.length > 0 && item.title.en.length > 0);
      assert.ok(item.atomicUnit10_0.zh.length > 0 && item.atomicUnit10_0.en.length > 0);
      assert.ok(item.spatialPrimitives.length >= 2);
    }
  });

  for (const fc of FLAGSHIP_CASES) {
    it(`derives full 4-Law physicalization blueprint for ${fc.slug} in both zh and en`, () => {
      const pack = loadCompanyPack(join(repoRoot, 'packs', fc.slug));
      const cp = compileCompanyPack(pack);

      for (const lang of ['zh', 'en'] as const) {
        const bp = deriveCompanyMethodologyBlueprint(cp, lang);
        assert.equal(bp.slug, fc.slug);
        assert.equal(bp.lang, lang);
        assert.equal(bp.businessMedium, fc.expectedMedium);
        assert.ok(bp.law1Substrates.length >= 1, `${fc.slug} (${lang}) should anchor >=1 substrate`);
        assert.equal(bp.law2ScaleLadder.length, 5, 'Law 2 scale ladder must cover all 5 rungs');
        assert.equal(bp.law3MechanismBindings.length, 6, 'Law 3 grammar must cover all 6 mechanisms');
        assert.equal(bp.law4CausalClosure.allValvesBindLeafDrivers, true);
        assert.equal(bp.law4CausalClosure.cashIsUniquePlug, true);
        assert.ok(bp.law4CausalClosure.valveCount >= 4);
        assert.ok(bp.law4CausalClosure.segmentSotpCount >= 1);
        assert.ok(bp.law4CausalClosure.cartesianJointStates >= 1);
      }
    });
  }
});

describe('Deliverable 1: 12-Primitive Composable Parametric CAD Grammar', () => {
  it('builds valid merged geometries & seam lines across all 12 primitives with 0 NaN vertices', () => {
    assert.equal(COMPOSABLE_CAD_PRIMITIVE_KINDS.length, 12);
    const parsed = ComposableCadAssemblySchema.parse(COMPOSABLE_CAD_ALL_12_SHOWCASE_SPEC);
    const usedKinds = new Set(parsed.modules.map((m) => m.primitive));
    for (const kind of COMPOSABLE_CAD_PRIMITIVE_KINDS) {
      assert.ok(usedKinds.has(kind), `Showcase spec must include primitive kind ${kind}`);
    }

    const built = buildComposableCadAssembly(parsed);
    try {
      assert.equal(built.moduleCount, 12);
      assert.equal(built.primitiveKindsUsed.length, 12);
      assert.ok(
        built.totalTriangleCount > 500,
        `Expected rich multi-part geometry, got ${built.totalTriangleCount} tris`,
      );
      assert.ok(
        built.seamSegmentCount > 100,
        `Expected rich architectural seams, got ${built.seamSegmentCount} segments`,
      );

      const buckets = collectBucketGeometries(built);
      assert.ok(buckets.length >= 3, 'Expected multiple material buckets');

      for (const bucket of buckets) {
        const pos = bucket.geo.getAttribute('position');
        assert.ok(pos && pos.count > 0, `Bucket ${bucket.name} must have vertices`);
        for (let i = 0; i < pos.array.length; i++) {
          assert.ok(Number.isFinite(pos.array[i]), `Non-finite vertex in bucket ${bucket.name}`);
        }
      }
      assert.ok(built.seamPositions.length > 0, 'Seam geometry must have vertices');
      for (let i = 0; i < built.seamPositions.length; i++) {
        assert.ok(Number.isFinite(built.seamPositions[i]), 'Non-finite coordinate in seamPositions');
      }
    } finally {
      built.dispose();
    }
  });

  it('builds all 4 unseen-archetype preset recipes (B2B SaaS, E-Commerce, Fab, Hardtech) cleanly', () => {
    const recipeKeys = Object.keys(COMPOSABLE_CAD_PRESET_RECIPES) as Array<
      keyof typeof COMPOSABLE_CAD_PRESET_RECIPES
    >;
    assert.deepEqual([...recipeKeys].sort(), [
      'b2b_saas',
      'ecommerce_marketplace',
      'hardtech_manufacturer',
      'semiconductor_fab',
    ]);

    for (const key of recipeKeys) {
      const spec = ComposableCadAssemblySchema.parse(COMPOSABLE_CAD_PRESET_RECIPES[key]);
      const built = buildComposableCadAssembly(spec);
      try {
        assert.ok(built.totalTriangleCount > 150, `${key} recipe should build rich multi-part mesh`);
        assert.ok(built.seamSegmentCount > 40, `${key} recipe should emit architectural seam lines`);
        for (const bucket of collectBucketGeometries(built)) {
          const pos = bucket.geo.getAttribute('position');
          for (let i = 0; i < pos.array.length; i++) {
            assert.ok(Number.isFinite(pos.array[i]), `Non-finite vertex in ${key}:${bucket.name}`);
          }
        }
        for (let i = 0; i < built.seamPositions.length; i++) {
          assert.ok(Number.isFinite(built.seamPositions[i]), `Non-finite seam coord in ${key}`);
        }
      } finally {
        built.dispose();
      }
    }
  });
});

describe('Deliverable 2: Non-Invasive Bilingual Stack (zh strict identity & en bit-exact parity)', () => {
  for (const fc of FLAGSHIP_CASES) {
    it(`preserves strict === identity in zh and bit-exact valuation parity in en for ${fc.slug}`, () => {
      const packDir = join(repoRoot, 'packs', fc.slug);
      const pack = loadCompanyPack(packDir);
      const cpZh = compileCompanyPack(pack);
      const rawSidecar = JSON.parse(readFileSync(join(packDir, 'i18n.en.json'), 'utf8'));
      const sidecar = PackTranslationSidecarSchema.parse(rawSidecar);

      // 1. Strict identity guard when lang === 'zh'
      const sameRef = localizeCompiledPackWithSidecar(cpZh, 'zh', sidecar);
      assert.equal(
        sameRef,
        cpZh,
        `${fc.slug}: lang === 'zh' MUST return original compiled pack reference verbatim`,
      );

      // 2. Memoized English localization
      const cpEn1 = localizeCompiledPackWithSidecar(cpZh, 'en', sidecar);
      const cpEn2 = localizeCompiledPackWithSidecar(cpZh, 'en', sidecar);
      assert.equal(cpEn1, cpEn2, `${fc.slug}: English localization should be memoized`);
      assert.notEqual(cpEn1, cpZh);

      // Confirm human-facing display labels actually translated
      assert.equal(cpEn1.pack.meta.company_name, sidecar.company_name);
      assert.equal(cpEn1.pack.meta.layer_titles.S1, '01 Market Space');
      assert.equal(cpEn1.pack.meta.layer_titles.VALUATION, '∑ Valuation & 3-Stmts');

      // Confirm Stream 1 arena_labels & S6 capsule tab_label localize cleanly in en while zh stays untouched
      if (sidecar.scene?.arena_labels) {
        const enArena = cpEn1.pack.scene.s3_peer_arena.arena_labels;
        assert.ok(enArena, `${fc.slug}: expected localized arena_labels in en`);
        for (const [k, v] of Object.entries(sidecar.scene.arena_labels)) {
          assert.equal(
            (enArena as Record<string, string | undefined>)[k],
            v,
            `${fc.slug}: arena_labels.${k} should match i18n.en.json`,
          );
        }
      }
      for (const cap of cpEn1.pack.scene.s6_unit_economics.capsules) {
        const capI18n = sidecar.scene?.capsules?.[cap.capsule_id];
        if (capI18n?.tab_label) {
          assert.equal(
            cap.tab_label,
            capI18n.tab_label,
            `${fc.slug}: capsule ${cap.capsule_id} tab_label should match i18n.en.json`,
          );
        }
      }

      // 3. Bit-exact numerical valuation & accounting parity across zh and en
      const evalZh = cpZh.evaluateFull({});
      const evalEn = cpEn1.evaluateFull({});

      const baseZh = evalZh.sotpValuation.fairValuePerShareTrading;
      const baseEn = evalEn.sotpValuation.fairValuePerShareTrading;
      const evZh = evalZh.jointValuation.expectedFairValuePerShare;
      const evEn = evalEn.jointValuation.expectedFairValuePerShare;

      assert.equal(baseEn, baseZh, `${fc.slug}: base fair value must match bit-for-bit`);
      assert.equal(evEn, evZh, `${fc.slug}: expected E[V] must match bit-for-bit`);
      assert.ok(
        baseZh !== null && Math.abs(baseZh - fc.expectedBaseFairValue) <= 0.02,
        `${fc.slug}: expected base fair value ~${fc.expectedBaseFairValue}, got ${baseZh}`,
      );
      assert.ok(
        evZh !== null && Math.abs(evZh - fc.expectedJointEV) <= 0.02,
        `${fc.slug}: expected joint E[V] ~${fc.expectedJointEV}, got ${evZh}`,
      );

      // Verify tornado & 5x5 sensitivity wrappers work in en with exact numerical parity
      const v0 = cpZh.pack.model.drivers.valves[0]!.id;
      const v1 = cpZh.pack.model.drivers.valves[1]!.id;
      const tZh = cpZh.runTornadoOnFairValue({});
      const tEn = cpEn1.runTornadoOnFairValue({});
      assert.equal(cellNumericValue(tEn.baseOutput), cellNumericValue(tZh.baseOutput));
      assert.equal(tEn.items.length, tZh.items.length);

      const gZh = cpZh.run5x5OnFairValue(v0, v1, {});
      const gEn = cpEn1.run5x5OnFairValue(v0, v1, {});
      assert.equal(cellNumericValue(gEn.centerCell), cellNumericValue(gZh.centerCell));
      assert.equal(gEn.xAxis.label, sidecar.valves?.[v0]?.label ?? gZh.xAxis.label);
    });
  }

  it('omits lang query parameter by default for zh and serializes lang=en cleanly', () => {
    const qZh = serializeGenericWorkbenchQuery({
      companySlug: 'alibaba-baba',
      activeLayer: 'S1',
      activePeriodId: 'FY26A',
      activeSnapshotId: null,
      theme: 'studio',
      lang: 'zh',
      activePresetId: 'base',
      viewMode: 'stage',
      s4CarveoutEnabled: false,
      activeCapsuleId: null,
      explodeRatio: 0.25,
      fadeExpanded: false,
      valveOverrides: {},
      tablePeriodOverrides: {},
    });
    assert.ok(!qZh.includes('lang='), `Default zh should omit lang query param, got: ${qZh}`);

    const qEn = serializeGenericWorkbenchQuery({
      companySlug: 'alibaba-baba',
      activeLayer: 'S4',
      activePeriodId: 'FY26A',
      activeSnapshotId: null,
      theme: 'codex',
      lang: 'en',
      activePresetId: 'base',
      viewMode: 'stage',
      s4CarveoutEnabled: false,
      activeCapsuleId: null,
      explodeRatio: 0.25,
      fadeExpanded: false,
      valveOverrides: {},
      tablePeriodOverrides: {},
    });
    assert.ok(qEn.includes('lang=en'), `English mode should serialize lang=en, got: ${qEn}`);

    const parsedZh = parseGenericWorkbenchQuery(qZh);
    const parsedEn = parseGenericWorkbenchQuery(qEn);
    assert.equal(parsedZh.lang, undefined);
    assert.equal(parsedEn.lang, 'en');
  });
});
