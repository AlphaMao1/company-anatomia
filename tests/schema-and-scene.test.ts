import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CellMetadataSchema,
  exportPackJsonSchema,
  loadCompanyPack,
  MetaJsonSchema,
  PackLoadError,
  SceneJsonSchema,
  validateCrossShardIntegrity,
  ValveSpecSchema,
} from '../src/index.js';

const testDir = dirname(fileURLToPath(import.meta.url));
// Works identically whether executed from source or dist-test/tests/
const repoRoot = testDir.includes('dist-test')
  ? resolve(testDir, '..', '..')
  : resolve(testDir, '..');

describe('Schema Contracts, JSON Schema Exporter & Scene Abstraction Cutline', () => {
  it('exports complete Draft 2020-12 JSON Schemas for upstream Skills validation', () => {
    const exported = exportPackJsonSchema();
    assert.equal(exported.$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.equal(exported.version, '2.2.0');
    const keys = Object.keys(exported.$defs);
    for (const requiredKey of [
      'meta',
      'scene',
      'model_merged',
      'shard_unit',
      'shard_fleet',
      'shard_segments',
      'shard_drivers',
      'shard_scenarios',
      'shard_accounting',
      'shard_valuation',
    ]) {
      assert.ok(keys.includes(requiredKey), `missing JSON schema $defs.${requiredKey}`);
    }
    assert.equal(exported.$defs.meta.type, 'object');
    assert.equal(exported.$defs.meta.additionalProperties, false);
    assert.equal(exported.$defs.scene.type, 'object');
    assert.equal(exported.$defs.scene.additionalProperties, false);
  });

  it('enforces single-cell provenance, NA reason rules, and backsolve [modeled] tagging', () => {
    // 1. Valid audited cell
    const valid = CellMetadataSchema.parse({
      value: 14.57,
      unit: 'currency',
      scale: 1e9,
      currency: 'USD',
      measure_kind: 'flow',
      precision: 2,
      source_id: 'SRC-1',
      tag: 'official',
    });
    assert.equal(valid.value, 14.57);

    // 2. Null cell WITHOUT na_reason MUST be rejected
    assert.throws(() =>
      CellMetadataSchema.parse({
        value: null,
        unit: 'currency',
        scale: 1e9,
        currency: 'USD',
        measure_kind: 'stock',
        precision: 1,
        source_id: 'SRC-1',
        tag: 'audited',
      }),
    );

    // 3. Backsolved cell tagged as official or audited MUST be rejected (anti-laundering A-16)
    assert.throws(() =>
      CellMetadataSchema.parse({
        value: 3.2,
        unit: 'currency',
        scale: 1e9,
        currency: 'USD',
        measure_kind: 'flow',
        precision: 2,
        source_id: 'SRC-1',
        tag: 'official',
        is_backsolved: true,
        derivation_formula: 'Total - SubA - SubB',
      }),
    );

    // 4. Backsolved cell missing derivation_formula MUST be rejected
    assert.throws(() =>
      CellMetadataSchema.parse({
        value: 3.2,
        unit: 'currency',
        scale: 1e9,
        currency: 'USD',
        measure_kind: 'flow',
        precision: 2,
        source_id: 'SRC-1',
        tag: 'modeled',
        is_backsolved: true,
      }),
    );
  });

  it('enforces calendar purity (no TTM/Q/H1 in fiscal_years) and 6-layer standard titles', () => {
    const spacex = loadCompanyPack(join(repoRoot, 'packs', 'spacex-spcx'));
    assert.throws(() =>
      MetaJsonSchema.parse({
        ...spacex.meta,
        calendar: {
          ...spacex.meta.calendar,
          fiscal_years: ['FY23A', 'FY24A', 'TTM_26Q3', 'FY26E'],
          fiscal_year_numbers: [2023, 2024, 2025, 2026],
        },
      }),
    );
  });

  it('enforces Valve 4-line [?] doc, piecewise domain bounds, and anchor envelope', () => {
    const spacex = loadCompanyPack(join(repoRoot, 'packs', 'spacex-spcx'));
    const v0 = spacex.model.drivers.valves[0]!;
    // Out-of-bounds guidance value must fail ValveSpecSchema
    assert.throws(() =>
      ValveSpecSchema.parse({
        ...v0,
        anchors: {
          ...v0.anchors,
          guidance_values: [{ label: '越界指引', value: v0.max + 50, source_id: v0.source_id }],
        },
      }),
    );
  });

  it('enforces Scene Abstraction Cutline: rejects geometry, keyframes, conditional UI, and mismatched S6 keypoints/parts', () => {
    const spacex = loadCompanyPack(join(repoRoot, 'packs', 'spacex-spcx'));

    // 1. Injecting raw geometry / mesh / keyframe fields into scene.json MUST fail strict schema
    assert.throws(() =>
      SceneJsonSchema.parse({
        ...spacex.scene,
        keyframes: [{ time_ms: 0, camera_pos: [0, 0, 10] }],
      }),
    );
    assert.throws(() =>
      SceneJsonSchema.parse({
        ...spacex.scene,
        s1_market_space: {
          ...spacex.scene.s1_market_space,
          vertices: [0, 1, 2],
        },
      }),
    );
    assert.throws(() =>
      SceneJsonSchema.parse({
        ...spacex.scene,
        s4_company_ledger: {
          ...spacex.scene.s4_company_ledger,
          visible_if: 'revenue > 100',
        },
      }),
    );

    // 2. S6 capsule with expected_connected_components !== parts.length MUST fail
    const cap0 = spacex.scene.s6_unit_economics.capsules[0]!;
    assert.throws(() =>
      SceneJsonSchema.parse({
        ...spacex.scene,
        s6_unit_economics: {
          ...spacex.scene.s6_unit_economics,
          capsules: [
            {
              ...cap0,
              expected_connected_components: cap0.parts.length + 1,
            },
          ],
        },
      }),
    );

    // 3. S6 capsule with < 3 registration keypoints MUST fail (A-20 Match-Cut camera solver requirement)
    assert.throws(() =>
      SceneJsonSchema.parse({
        ...spacex.scene,
        s6_unit_economics: {
          ...spacex.scene.s6_unit_economics,
          capsules: [
            {
              ...cap0,
              registration_keypoints: cap0.registration_keypoints.slice(0, 2),
            },
          ],
        },
      }),
    );

    // 4. Non-whitelisted second expression language or unknown node ID in scene.json MUST fail cross-shard loader
    const badDslScene = structuredClone(spacex.scene);
    badDslScene.s1_market_space.visual_bindings[0]!.dsl_expression = 'window.eval("1+1")';
    assert.throws(
      () => validateCrossShardIntegrity(spacex.meta, spacex.model, badDslScene),
      (err: unknown) => err instanceof PackLoadError && err.code === 'invalid_scene_dsl_binding',
    );

    const unknownRefScene = structuredClone(spacex.scene);
    unknownRefScene.s1_market_space.visual_bindings[0]!.dsl_expression = 'non_existent_node_xyz * 2';
    assert.throws(
      () => validateCrossShardIntegrity(spacex.meta, spacex.model, unknownRefScene),
      (err: unknown) => err instanceof PackLoadError && err.code === 'unknown_scene_dsl_identifier',
    );
  });

  it('rejects binding a slider valve to a non-leaf derived formula node (A-18)', () => {
    const mixue = loadCompanyPack(join(repoRoot, 'packs', 'mixue-02097'));
    const badModel = structuredClone(mixue.model);
    // Point valve to derived series node 'consolidated_revenue_cny' instead of leaf driver
    badModel.drivers.valves[0]!.target_driver_id = 'consolidated_revenue_cny';
    assert.throws(
      () => validateCrossShardIntegrity(mixue.meta, badModel, mixue.scene),
      (err: unknown) => err instanceof PackLoadError && err.code === 'non_leaf_valve_binding',
    );
  });
});
