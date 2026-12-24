import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CompanyPackBundleInput,
  compileCompanyPack,
  computeCieDeltaE,
  computeExplodedPartTranslationPx,
  evaluateMatchCutRegistration,
  evaluateSceneDslExpression,
  ExplodedPartSpec,
  GenericSerializableWorkbenchState,
  loadCompanyPack,
  loadCompanyPackFromBundle,
  multiplyBlendHex,
  parseGenericWorkbenchQuery,
  serializeGenericWorkbenchQuery,
  sliceExplodedMasterSheetByAlpha,
  solveMatchCutOrthographicPose,
  THEME_PALETTES,
} from '../src/index.js';

const testDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = testDir.includes('dist-test')
  ? resolve(testDir, '..', '..')
  : resolve(testDir, '..');

function loadRawBundleFromDisk(packDir: string): CompanyPackBundleInput {
  const rd = (rel: string): unknown => JSON.parse(readFileSync(join(packDir, rel), 'utf8'));
  return {
    packDir,
    meta: rd('meta.json'),
    scene: rd('scene.json'),
    unit: rd('model/unit.json'),
    fleet: rd('model/fleet.json'),
    segments: rd('model/segments.json'),
    drivers: rd('model/drivers.json'),
    scenarios: rd('model/scenarios.json'),
    accounting: rd('model/accounting.json'),
    valuation: rd('model/valuation.json'),
  };
}

function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

function collectFiles(dir: string, exts: readonly string[], out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectFiles(full, exts, out);
    } else if (exts.some((e) => name.endsWith(e))) {
      out.push(full);
    }
  }
  return out;
}

describe('Stage 2 Unified Pipeline: Browser Loader, Match-Cut Solver, 2.5D Slicer, URL Codec & Static Gates', () => {
  it('browserLoader loads SpaceX & Mixue bundles with zero node:* imports and bit-exact valuation parity', () => {
    const browserLoaderSrc = stripComments(readFileSync(
      join(repoRoot, 'src', 'schema', 'browserLoader.ts'),
      'utf8',
    ));
    assert.equal(
      /\bnode:(fs|path|url|child_process)\b/.test(browserLoaderSrc),
      false,
      'browserLoader.ts must remain 100% browser-safe with zero node:* imports',
    );

    for (const [slug, expectedSotp, expectedJoint] of [
      ['spacex-spcx', 129.73, 184.97],
      ['mixue-02097', 415.31, 416.72],
    ] as const) {
      const packDir = join(repoRoot, 'packs', slug);
      const fromFs = loadCompanyPack(packDir);
      const fromBundle = loadCompanyPackFromBundle(loadRawBundleFromDisk(packDir));

      const evalFs = compileCompanyPack(fromFs).evaluateFull();
      const evalBundle = compileCompanyPack(fromBundle).evaluateFull();

      assert.equal(
        Number(evalBundle.sotpValuation.fairValuePerShareTrading.toFixed(2)),
        expectedSotp,
        `${slug} browser bundle SOTP baseline mismatch`,
      );
      assert.equal(
        Number(evalBundle.jointValuation.expectedFairValuePerShare.toFixed(2)),
        expectedJoint,
        `${slug} browser bundle Joint E[V] mismatch`,
      );
      assert.equal(
        evalBundle.sotpValuation.fairValuePerShareTrading,
        evalFs.sotpValuation.fairValuePerShareTrading,
        `${slug} browser vs fs loader SOTP must be bit-identical`,
      );
      assert.equal(
        evalBundle.jointValuation.expectedFairValuePerShare,
        evalFs.jointValuation.expectedFairValuePerShare,
        `${slug} browser vs fs loader Joint E[V] must be bit-identical`,
      );
    }
  });

  it('supports forecast-period tablePeriodOverrides taking precedence over valve formulas', () => {
    const pack = loadCompanyPackFromBundle(
      loadRawBundleFromDisk(join(repoRoot, 'packs', 'mixue-02097')),
    );
    const compiled = compileCompanyPack(pack);
    const baseEval = compiled.evaluateCore();
    const targetDriverId = pack.model.drivers.drivers[0]!.id;
    const baseCell = baseEval.modelEval.getCell(targetDriverId, 'FY27E');
    assert.equal(baseCell.status, 'ok');
    const baseVal = baseCell.status === 'ok' ? baseCell.value : 0;
    const overrideVal = baseVal + 123.5;

    const overridden = compiled.evaluateCore(undefined, {
      [targetDriverId]: {
        FY27E: overrideVal,
      },
    });
    const ovCell = overridden.modelEval.getCell(targetDriverId, 'FY27E');
    assert.equal(ovCell.status, 'ok');
    if (ovCell.status === 'ok') {
      assert.equal(ovCell.value, overrideVal);
    }
  });

  it('round-trips full workbench state deterministically through URL query serialization (A-22)', () => {
    const initial: GenericSerializableWorkbenchState<'spacex-spcx' | 'mixue-02097'> = {
      companySlug: 'spacex-spcx',
      activeLayer: 'S6',
      activePeriodId: 'FY28E',
      activeSnapshotId: 'TTM_26Q3',
      theme: 'codex',
      activePresetId: 'bull',
      viewMode: 'table',
      s4CarveoutEnabled: true,
      activeCapsuleId: 'cap_raptor_engine',
      explodeRatio: 0.68,
      fadeExpanded: true,
      valveOverrides: {
        v_starlink_subs_target_m: 18.5,
        v_starship_flights_2030: 135,
      },
      tablePeriodOverrides: {
        v_starlink_arpu_usd: {
          FY27E: 76.25,
          FY28E: 79.5,
        },
      },
    };

    const qs = serializeGenericWorkbenchQuery(initial, {
      v_starlink_subs_target_m: 12.0,
    });
    const parsed = parseGenericWorkbenchQuery<'spacex-spcx' | 'mixue-02097'>(
      `?${qs}`,
      (s): s is 'spacex-spcx' | 'mixue-02097' => s === 'spacex-spcx' || s === 'mixue-02097',
    );

    assert.equal(parsed.companySlug, initial.companySlug);
    assert.equal(parsed.activeLayer, initial.activeLayer);
    assert.equal(parsed.activePeriodId, initial.activePeriodId);
    assert.equal(parsed.activeSnapshotId, initial.activeSnapshotId);
    assert.equal(parsed.theme, initial.theme);
    assert.equal(parsed.activePresetId, initial.activePresetId);
    assert.equal(parsed.viewMode, initial.viewMode);
    assert.equal(parsed.s4CarveoutEnabled, initial.s4CarveoutEnabled);
    assert.equal(parsed.activeCapsuleId, initial.activeCapsuleId);
    assert.equal(parsed.explodeRatio, initial.explodeRatio);
    assert.equal(parsed.fadeExpanded, initial.fadeExpanded);
    assert.deepEqual(parsed.valveOverrides, initial.valveOverrides);
    assert.deepEqual(parsed.tablePeriodOverrides, initial.tablePeriodOverrides);
  });

  it('solves A-20 Match-Cut inverse orthographic camera pose within <=2 deg, <=2% center, and +-5% size across all 6 S6 capsules', () => {
    let testedCapsules = 0;
    for (const slug of ['spacex-spcx', 'mixue-02097']) {
      const pack = loadCompanyPackFromBundle(loadRawBundleFromDisk(join(repoRoot, 'packs', slug)));
      for (const capsule of pack.scene.s6_unit_economics.capsules) {
        for (const aspect of [1.0, 16 / 9, 1.45]) {
          const pose = solveMatchCutOrthographicPose(capsule, aspect);
          const metrics = evaluateMatchCutRegistration(pose, capsule);
          assert.equal(
            metrics.passedA20,
            true,
            `A-20 failed for ${capsule.capsule_id} @ aspect=${aspect.toFixed(2)}: ${JSON.stringify(metrics)}`,
          );
          assert.ok(metrics.principalAxisErrorDeg <= 2.0);
          assert.ok(metrics.centerOffsetRatioOfDiag <= 0.02);
          assert.ok(Math.abs(metrics.sizeScaleRatio - 1) <= 0.05);
        }
        testedCapsules++;
      }
    }
    assert.equal(testedCapsules, 6);
  });

  it('slices 8-connected alpha components accurately and auto-degrades to fallback_dual_hotspots on silhouette touch (A-20)', () => {
    const W = 200;
    const H = 200;
    const parts: ExplodedPartSpec[] = [
      {
        part_id: 'p_back',
        label: '后层底盘',
        depth_sort_order: 0,
        explode_offset_uv: [-0.15, -0.15],
        leader_anchor_uv: [0.35, 0.35],
        outline: true,
        bom_cost_dsl_expression: '10',
        reusable_tag: 'reusable',
        supplier_entity_ids: [],
      },
      {
        part_id: 'p_mid',
        label: '中段腔体',
        depth_sort_order: 2,
        explode_offset_uv: [0.0, 0.0],
        leader_anchor_uv: [0.5, 0.5],
        outline: true,
        bom_cost_dsl_expression: '20',
        reusable_tag: 'reusable',
        supplier_entity_ids: [],
      },
      {
        part_id: 'p_front',
        label: '前层喷嘴',
        depth_sort_order: 1,
        explode_offset_uv: [0.15, 0.15],
        leader_anchor_uv: [0.65, 0.65],
        outline: false,
        bom_cost_dsl_expression: '5',
        reusable_tag: 'expendable',
        supplier_entity_ids: [],
      },
    ];

    const rgba = new Uint8ClampedArray(W * H * 4);
    const fillRect = (x0: number, y0: number, x1: number, y1: number) => {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const idx = (y * W + x) * 4;
          rgba[idx] = 30;
          rgba[idx + 1] = 41;
          rgba[idx + 2] = 59;
          rgba[idx + 3] = 255;
        }
      }
    };

    fillRect(32, 32, 48, 48);
    fillRect(92, 92, 108, 108);
    fillRect(152, 152, 168, 168);

    const okRes = sliceExplodedMasterSheetByAlpha(rgba, W, H, parts, 3);
    assert.equal(okRes.mode, 'sliced_components');
    if (okRes.mode === 'sliced_components') {
      assert.equal(okRes.detectedComponentCount, 3);
      assert.deepEqual(
        okRes.orderedPartsDepthSorted.map((p) => p.part_id),
        ['p_back', 'p_front', 'p_mid'],
      );
      assert.ok(okRes.componentsByPartId['p_back']);
      assert.ok(okRes.componentsByPartId['p_mid']);
      assert.ok(okRes.componentsByPartId['p_front']);
    }

    const trFull = computeExplodedPartTranslationPx(parts[0]!, 1.0, W, H);
    assert.equal(Math.abs(trFull.dxPx) < 1e-9, true);
    assert.equal(Math.abs(trFull.dyPx) < 1e-9, true);
    const trZero = computeExplodedPartTranslationPx(parts[0]!, 0.0, W, H);
    assert.equal(Math.abs(trZero.dxPx - 30) < 1e-9, true);
    assert.equal(Math.abs(trZero.dyPx - 30) < 1e-9, true);

    fillRect(48, 48, 92, 92);
    const fallbackRes = sliceExplodedMasterSheetByAlpha(rgba, W, H, parts, 3);
    assert.equal(fallbackRes.mode, 'fallback_dual_hotspots');
    assert.equal(fallbackRes.detectedComponentCount, 2);
  });

  it('verifies dual-skin paper-multiply CIE76 Delta-E bounds (studio <= 2.0, codex <= 6.0)', () => {
    const sampleWhite = '#FFFFFF';
    const studioPaper = THEME_PALETTES.studio.surfaceBg;
    const codexPaper = THEME_PALETTES.codex.surfaceBg;

    const studioBlended = multiplyBlendHex(sampleWhite, studioPaper);
    const codexBlended = multiplyBlendHex(sampleWhite, codexPaper);

    const dEStudio = computeCieDeltaE(studioBlended, studioPaper);
    const dECodex = computeCieDeltaE(sampleWhite, codexBlended);

    assert.ok(dEStudio <= 2.0, `Studio multiply Delta-E ${dEStudio} exceeds 2.0`);
    assert.ok(dECodex <= 6.0, `Codex multiply Delta-E ${dECodex} exceeds 6.0`);
  });

  it('evaluates every scene.json dsl_expression & bom_cost_dsl_expression across SpaceX and Mixue with zero NaN', () => {
    let evaluatedCount = 0;
    for (const slug of ['spacex-spcx', 'mixue-02097']) {
      const pack = loadCompanyPackFromBundle(loadRawBundleFromDisk(join(repoRoot, 'packs', slug)));
      const compiled = compileCompanyPack(pack);
      const evaluated = compiled.evaluateCore();
      const periodId = pack.meta.calendar.stub_period?.period_id ?? 'FY26E';
      const packMonetaryScale = pack.meta.reporting_currency === 'USD' ? 1e6 : 1e8;

      const checkExpr = (expr: string, unitDisplay?: string) => {
        const res = evaluateSceneDslExpression(
          expr,
          evaluated.modelEval,
          pack.meta.calendar,
          periodId,
          { unitDisplay, packMonetaryScale },
        );
        assert.notEqual(
          res.cell.status,
          'undefined',
          `${slug} scene DSL "${expr}" failed with undefined cell: ${JSON.stringify(res.cell)}`,
        );
        if (res.value !== null) {
          assert.equal(Number.isFinite(res.value), true, `${slug} DSL "${expr}" produced non-finite value`);
        }
        evaluatedCount++;
      };

      const funnelUnitHint = pack.meta.reporting_currency === 'CNY' ? '亿元' : '$B';
      for (const lv of pack.scene.s1_market_space.funnel_stages) {
        checkExpr(lv.dsl_expression, funnelUnitHint);
        if (slug === 'mixue-02097' && lv.tier === 'SAM') {
          const samRes = evaluateSceneDslExpression(
            lv.dsl_expression,
            evaluated.modelEval,
            pack.meta.calendar,
            periodId,
            { unitDisplay: '亿', packMonetaryScale: 1e8 },
          );
          assert.ok(
            samRes.value !== null && samRes.value > 300 && samRes.value < 900,
            `Mixue S1 SAM in 亿元 must be ~507.70 (got ${samRes.value})`,
          );
        }
      }
      for (const b of pack.scene.s1_market_space.visual_bindings) {
        checkExpr(b.dsl_expression, b.unit_display);
      }
      checkExpr(pack.scene.s2_value_chain.margin_capture_comparison.integrated_cost_dsl_expression);
      for (const b of pack.scene.s2_value_chain.visual_bindings) {
        checkExpr(b.dsl_expression, b.unit_display);
      }
      for (const b of pack.scene.s3_peer_arena.visual_bindings) {
        checkExpr(b.dsl_expression, b.unit_display);
      }
      for (const b of pack.scene.s4_company_ledger.visual_bindings) {
        checkExpr(b.dsl_expression, b.unit_display);
      }
      for (const b of pack.scene.s5_scaling_bridge.visual_bindings) {
        checkExpr(b.dsl_expression, b.unit_display);
      }
      for (const cap of pack.scene.s6_unit_economics.capsules) {
        for (const part of cap.parts) {
          checkExpr(part.bom_cost_dsl_expression);
        }
        for (const sm of cap.summary_metrics) {
          checkExpr(sm.dsl_expression, sm.unit_display);
        }
      }
    }
    assert.ok(evaluatedCount >= 30, `Expected >= 30 scene DSL bindings, got ${evaluatedCount}`);
  });

  it('enforces Stage 2 static architectural gates across web/ and package.json (single Canvas, 0 Emoji, 0 d3-sankey, 0 node:*)', () => {
    const pkgJson = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
    const allDeps = {
      ...(pkgJson.dependencies ?? {}),
      ...(pkgJson.devDependencies ?? {}),
    };
    assert.equal('d3-sankey' in allDeps, false, 'd3-sankey is strictly forbidden in package.json');

    const webFiles = collectFiles(join(repoRoot, 'web'), ['.ts', '.tsx', '.css']);
    assert.ok(webFiles.length >= 30, 'Expected full Stage 2 web/ module tree');

    const emojiRegex = /\p{Extended_Pictographic}/u;
    let canvasMountCount = 0;

    for (const file of webFiles) {
      const rawContent = readFileSync(file, 'utf8');
      const content = stripComments(rawContent);
      assert.equal(
        /\bnode:(fs|path|url|child_process)\b/.test(content),
        false,
        `Forbidden node:* import in browser module ${file}`,
      );
      assert.equal(
        /\bd3-sankey\b/.test(content),
        false,
        `Forbidden d3-sankey reference in ${file}`,
      );
      assert.equal(
        /@react-three\/postprocessing/.test(content),
        false,
        `Forbidden full-screen postprocessing in ${file} (A-19)`,
      );
      assert.equal(
        /<\s*View\b/.test(content),
        false,
        `Forbidden drei <View> scissor mount in ${file} (A-19)`,
      );
      assert.equal(
        emojiRegex.test(rawContent),
        false,
        `Forbidden Emoji character found in ${file} (A-04 / Zero-Emoji rule)`,
      );

      const canvasMatches = content.match(/<\s*Canvas\b/g);
      if (canvasMatches) {
        canvasMountCount += canvasMatches.length;
      }
    }

    assert.equal(
      canvasMountCount,
      1,
      `Expected strictly 1 persistent <Canvas> across web/, found ${canvasMountCount}`,
    );
  });
});
