import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import {
  auditMagnitudeAndProvenance,
  clampTurntableAngles,
  CompanyPackBundleInput,
  compileCompanyPack,
  computeCieDeltaE,
  computeExplodedPartTranslationPx,
  computeS6MasterSheetFitInPane,
  computeS6TargetRectIn3DCanvas,
  computeTurntableCameraPosition,
  DRAG_CLICK_THRESHOLD_PX,
  evaluateMatchCutRegistration,
  evaluateSceneDslExpression,
  ExplodedPartSpec,
  formatS6PartCostLabel,
  GenericSerializableWorkbenchState,
  getEscapeStepBackLayer,
  getNextDrilldownLayer,
  getS5HotspotWorldAnchor,
  interpolateOpticalPushIn,
  isPointerTravelDrag,
  isTurntableRotated,
  LEFT_RAIL_COLLAPSED_PX,
  LEFT_RAIL_EXPANDED_PX,
  loadCompanyPack,
  loadCompanyPackFromBundle,
  multiplyBlendHex,
  parseGenericWorkbenchQuery,
  resolveNearestS5Hotspot,
  resolveS6CapsuleUnitSuffix,
  runGateA15,
  runGateA16,
  S6_BOM_LEDGER_WIDTH_PX,
  S6_CANVAS_PANE_HEIGHT_PX,
  S6_GRID_GAP_PX,
  S6_MASTER_SHEET_H,
  S6_MASTER_SHEET_W,
  S6_STAGE_GAP_PX,
  S6_STAGE_PAD_TOP_PX,
  S6_STAGE_PAD_X_PX,
  S6_TOOLBAR_HEIGHT_PX,
  serializeGenericWorkbenchQuery,
  sliceExplodedMasterSheetByAlpha,
  solveMatchCutOrthographicPose,
  THEME_PALETTES,
  WORKBENCH_TOP_BAR_PX,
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

  it('solves A-20 Match-Cut inverse orthographic camera pose verified via real THREE.OrthographicCamera & rejects random/mismatched keypoints (B1)', () => {
    let testedCapsules = 0;
    for (const slug of ['spacex-spcx', 'mixue-02097']) {
      const pack = loadCompanyPackFromBundle(loadRawBundleFromDisk(join(repoRoot, 'packs', slug)));
      for (const capsule of pack.scene.s6_unit_economics.capsules) {
        const hsIdx = pack.scene.s5_scaling_bridge.drilldown_hotspots.findIndex(
          (h) => h.target_s6_capsule_id === capsule.capsule_id,
        );
        const hs = pack.scene.s5_scaling_bridge.drilldown_hotspots[hsIdx];
        const s5AnchorWorld = hs
          ? getS5HotspotWorldAnchor(
              hs.anchor_part_id,
              hsIdx,
              pack.scene.s5_scaling_bridge.drilldown_hotspots.length,
            )
          : undefined;

        for (const [vpW, vpH] of [
          [697, 520], // 1280x800 live 3D canvas size
          [857, 520], // 1440x900 live 3D canvas size
          [1337, 520], // 1920x1080 live 3D canvas size
        ] as const) {
          const aspect = vpW / vpH;
          const layout = {
            canvasLeftPx: LEFT_RAIL_EXPANDED_PX,
            canvasTopPx: WORKBENCH_TOP_BAR_PX,
            canvasWidthPx: vpW,
            canvasHeightPx: vpH,
          };
          const targetRect = computeS6TargetRectIn3DCanvas(layout);
          const pose = solveMatchCutOrthographicPose(capsule, aspect, 4.0, {
            viewportHeightPx: vpH,
            targetViewportRect: targetRect,
          });
          const metrics = evaluateMatchCutRegistration(pose, capsule, {
            s5AnchorWorldPos: s5AnchorWorld,
          });
          assert.equal(
            metrics.passedA20,
            true,
            `${slug}/${capsule.capsule_id}@${vpW}x${vpH} failed A-20: ${JSON.stringify(metrics)}`,
          );
          assert.equal(metrics.zoomClamped, false, `${capsule.capsule_id} hit App camera zoom clamp!`);
          assert.equal(metrics.anchorOnScreen, true, `${capsule.capsule_id} S5 anchor fell off-screen!`);
          assert.ok(metrics.principalAxisErrorDeg <= 2.0);
          assert.ok(metrics.centerOffsetRatioOfDiag <= 0.02);
          assert.ok(metrics.maxKeypointUvError <= 0.02);
          assert.ok(Math.abs(metrics.sizeScaleRatio - 1) <= 0.05);

          // Cross-verify EXACT SCREEN PIXEL parity: 3D THREE.OrthographicCamera end-frame === S6 2.5D first-frame (< 1.0px!)
          const cam = new THREE.OrthographicCamera(-vpW / 2, vpW / 2, vpH / 2, -vpH / 2, -80, 160);
          cam.position.set(pose.position[0], pose.position[1], pose.position[2]);
          cam.up.set(pose.up[0], pose.up[1], pose.up[2]);
          cam.lookAt(pose.target[0], pose.target[1], pose.target[2]);
          cam.zoom = pose.appZoom;
          cam.updateMatrixWorld(true);
          cam.updateProjectionMatrix();

          const s6ScrollClientW = vpW + (LEFT_RAIL_EXPANDED_PX - LEFT_RAIL_COLLAPSED_PX);
          const s6PaneOuterW = Math.max(
            360,
            s6ScrollClientW - S6_STAGE_PAD_X_PX * 2 - S6_GRID_GAP_PX - S6_BOM_LEDGER_WIDTH_PX,
          );
          const s6InnerLeft = LEFT_RAIL_COLLAPSED_PX + S6_STAGE_PAD_X_PX + 1;
          const s6InnerTop =
            WORKBENCH_TOP_BAR_PX + S6_STAGE_PAD_TOP_PX + S6_TOOLBAR_HEIGHT_PX + S6_STAGE_GAP_PX + 1;
          const s6Fit = computeS6MasterSheetFitInPane(s6PaneOuterW - 2, S6_CANVAS_PANE_HEIGHT_PX - 2);

          for (const kp of capsule.registration_keypoints) {
            const p = new THREE.Vector3(...kp.proxy_pos_3d).project(cam);
            const uVp = (p.x + 1) * 0.5;
            const vVp = (1 - p.y) * 0.5;
            const screenX3d = layout.canvasLeftPx + uVp * vpW;
            const screenY3d = layout.canvasTopPx + vVp * vpH;
            const screenX25d =
              s6InnerLeft + s6Fit.sheetLeft + kp.master_uv_2d[0] * S6_MASTER_SHEET_W * s6Fit.fitScale;
            const screenY25d =
              s6InnerTop + s6Fit.sheetTop + kp.master_uv_2d[1] * S6_MASTER_SHEET_H * s6Fit.fitScale;
            const pxErr = Math.hypot(screenX3d - screenX25d, screenY3d - screenY25d);
            assert.ok(
              pxErr <= 1.0,
              `Screen-pixel 3D vs S6 mismatch ${pxErr.toFixed(2)}px > 1.0px on ${capsule.capsule_id}/${kp.keypoint_id}@${vpW}x${vpH}`,
            );
          }

          if (s5AnchorWorld) {
            const pa = new THREE.Vector3(...s5AnchorWorld).project(cam);
            const au = (pa.x + 1) * 0.5;
            const av = (1 - pa.y) * 0.5;
            assert.ok(
              au >= 0.06 && au <= 0.94 && av >= 0.06 && av <= 0.94,
              `S5 anchor projected off-screen (${au.toFixed(3)}, ${av.toFixed(3)}) on ${capsule.capsule_id}`,
            );
          }
        }
        testedCapsules++;
      }
    }
    assert.equal(testedCapsules, 6);

    // Negative counter-example 1: perturbing explode_principal_axis_deg by +90 deg MUST fail A-20!
    const spPack = loadCompanyPackFromBundle(loadRawBundleFromDisk(join(repoRoot, 'packs', 'spacex-spcx')));
    const raptor = spPack.scene.s6_unit_economics.capsules.find((c) => c.capsule_id === 'cap_raptor_engine')!;
    const badAxisCap = { ...raptor, explode_principal_axis_deg: raptor.explode_principal_axis_deg + 90 };
    const badAxisPose = solveMatchCutOrthographicPose(badAxisCap, 1.65);
    const badAxisMetrics = evaluateMatchCutRegistration(badAxisPose, badAxisCap);
    assert.equal(badAxisMetrics.passedA20, false, 'Perturbed +90deg principal axis MUST fail A-20');

    // Negative counter-example 2: 200 seeded random keypoint triples MUST overwhelmingly fail A-20!
    let rng = 1234567;
    const rand = () => {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      return rng / 0xffffffff;
    };
    let randomPasses = 0;
    for (let trial = 0; trial < 200; trial++) {
      const randCap = {
        ...raptor,
        registration_keypoints: raptor.registration_keypoints.map((k) => ({
          ...k,
          proxy_pos_3d: [rand() * 10 - 5, rand() * 10 - 5, rand() * 10 - 5] as [number, number, number],
          master_uv_2d: [0.05 + rand() * 0.9, 0.05 + rand() * 0.9] as [number, number],
        })),
      };
      const rp = solveMatchCutOrthographicPose(randCap, 1.65);
      const rm = evaluateMatchCutRegistration(rp, randCap);
      if (rm.passedA20) randomPasses++;
    }
    assert.ok(
      randomPasses <= 5,
      `Non-tautological A-20 check failed: ${randomPasses}/200 random keypoints falsely passed!`,
    );
  });

  it('propagates tablePeriodOverrides strictly into Tornado & 5x5 Sensitivity Matrix (B3) and rejects S6 axis contradiction (B8)', () => {
    const spBundle = loadRawBundleFromDisk(join(repoRoot, 'packs', 'spacex-spcx'));
    const spPack = loadCompanyPackFromBundle(spBundle);
    const cp = compileCompanyPack(spPack);

    const tableOv = {
      d_booster_max_reuses: { FY26E: 50, FY27E: 50, FY28E: 50, FY29E: 50, FY30E: 50 },
    };
    const expectedFv = cp.evaluateCore({}, tableOv).sotpValuation.fairValuePerShareTrading;
    const tornado = cp.runTornadoOnFairValue({}, tableOv);
    const mat = cp.run5x5OnFairValue('v_booster_max_reuses', 'v_wacc', {}, tableOv);

    const reuseBar = tornado.items.find((i) => i.valveId === 'v_booster_max_reuses')!;
    assert.ok(reuseBar.swingAbs < 1e-6, `Fully table-overridden valve must have 0 Tornado swing, got ${reuseBar.swingAbs}`);
    const centerCell = mat.grid[2]![2]!;
    assert.ok(centerCell.status === 'ok' || centerCell.status === 'constrained');
    if (centerCell.status === 'ok' || centerCell.status === 'constrained') {
      assert.ok(
        Math.abs(centerCell.value - expectedFv) < 1e-4,
        `5x5 center cell (${centerCell.value}) must equal table-overridden FV (${expectedFv})`,
      );
    }

    // B8: Contradictory explode_principal_axis_deg vs explode_offset_uv MUST throw at load time
    const badScene = structuredClone(spBundle.scene) as {
      s6_unit_economics: { capsules: Array<{ capsule_id: string; explode_principal_axis_deg: number }> };
    };
    badScene.s6_unit_economics.capsules.find((c) => c.capsule_id === 'cap_raptor_engine')!.explode_principal_axis_deg = -60;
    assert.throws(
      () => loadCompanyPackFromBundle({ ...spBundle, scene: badScene }),
      /contradicts parts explode_offset_uv axis/,
    );
  });

  it('closes Opus Stage 1 backlog gates [S2-BL-01], [S2-BL-02], and [S2-BL-03] with negative mutation proofs', () => {
    // [S2-BL-01]: anchor_rem_factor out of (0.15, 2.5] MUST fail Gate A-15
    const spBundle = loadRawBundleFromDisk(join(repoRoot, 'packs', 'spacex-spcx'));
    const badDrivers = structuredClone(spBundle.drivers) as {
      drivers: Array<{ id: string; default_value: number }>;
    };
    badDrivers.drivers.find((d) => d.id === 'd_anchor_rem_factor_ai')!.default_value = 150;
    const badPack = loadCompanyPackFromBundle({ ...spBundle, drivers: badDrivers });
    const a15 = runGateA15([compileCompanyPack(badPack)]);
    assert.equal(a15.passed, false, 'S2-BL-01: anchor_rem_factor=150 MUST fail Gate A-15');
    assert.ok(a15.errors.some((e) => e.includes('anchor_rem_factor_out_of_range')));

    // [S2-BL-02]: TB7 bottom-total table with negative offset row + 10x positive row MUST be caught!
    const tb7Md = [
      '单位：亿元',
      '| 分部 | FY25A | FY24A |',
      '|---|---:|---:|',
      '| 核心业务 A | 800 | 700 |',
      '| 业务 B | 300 | 280 |',
      '| 内部抵销 | -200 | -180 |',
      '| 合计 | 200 | 180 |',
    ].join('\n');
    const tb7Findings = auditMagnitudeAndProvenance(tb7Md);
    assert.ok(
      tb7Findings.length >= 1,
      'S2-BL-02: TB7 signed-sum bottom-total table with negative offset row MUST produce a finding',
    );

    // [S2-BL-03]: Tampering subject company peer card store count by 10x MUST fail Gate A-16
    const mxBundle = loadRawBundleFromDisk(join(repoRoot, 'packs', 'mixue-02097'));
    const badMxScene = structuredClone(mxBundle.scene) as {
      s3_peer_arena: { peers: Array<{ id: string; capacity_metric_value: { value: number } }> };
    };
    badMxScene.s3_peer_arena.peers.find((p) => p.id === 'peer_mixue')!.capacity_metric_value.value = 639870;
    const badMxPack = loadCompanyPackFromBundle({ ...mxBundle, scene: badMxScene });
    const a16 = runGateA16([compileCompanyPack(badMxPack)]);
    assert.equal(a16.passed, false, 'S2-BL-03: 10x subject peer store count MUST fail Gate A-16');
    assert.ok(a16.errors.some((e) => e.includes('subject_peer_snapshot_mismatch')));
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

  it('verifies Spatial Drilldown chain, full S6->S1 Esc reverse stack, 5px drag-vs-click guard, turntable identity & S5 3D hotspot matching', () => {
    // 1. Forward drilldown chain S1 -> S2 -> S3 -> S4 -> S5 -> S6 -> null
    assert.equal(getNextDrilldownLayer('S1'), 'S2');
    assert.equal(getNextDrilldownLayer('S2'), 'S3');
    assert.equal(getNextDrilldownLayer('S3'), 'S4');
    assert.equal(getNextDrilldownLayer('S4'), 'S5');
    assert.equal(getNextDrilldownLayer('S5'), 'S6');
    assert.equal(getNextDrilldownLayer('S6'), null);
    assert.equal(getNextDrilldownLayer('VALUATION'), null);

    // 2. Full reverse Esc stack S6 -> S5 -> S4 -> S3 -> S2 -> S1 -> null & VALUATION -> lastSpatialLayer
    assert.equal(getEscapeStepBackLayer('S6'), 'S5');
    assert.equal(getEscapeStepBackLayer('S5'), 'S4');
    assert.equal(getEscapeStepBackLayer('S4'), 'S3');
    assert.equal(getEscapeStepBackLayer('S3'), 'S2');
    assert.equal(getEscapeStepBackLayer('S2'), 'S1');
    assert.equal(getEscapeStepBackLayer('S1'), null);
    assert.equal(getEscapeStepBackLayer('VALUATION', 'S3'), 'S3');
    assert.equal(getEscapeStepBackLayer('VALUATION', null), 'S6');

    // 3. Drag (> 5px) vs Click (<= 5px) discrimination
    assert.equal(DRAG_CLICK_THRESHOLD_PX, 5);
    assert.equal(isPointerTravelDrag(0), false);
    assert.equal(isPointerTravelDrag(4.99), false);
    assert.equal(isPointerTravelDrag(5.0), false);
    assert.equal(isPointerTravelDrag(5.01), true);
    assert.equal(isPointerTravelDrag(48), true);

    // 4. Turntable camera pose identity at (0, 0) & bounded spherical orbit
    const defPos = [0, 7.2, 14.8] as const;
    const defTgt = [0, 0.4, 0] as const;
    assert.deepEqual(computeTurntableCameraPosition(defPos, defTgt, 0, 0), defPos);
    assert.equal(isTurntableRotated(0, 0, 1.0), false);
    assert.equal(isTurntableRotated(0.24, 0, 1.0), true);

    const clampedIso = clampTurntableAngles(3.0, -2.0, { allowWideGlobeOrbit: false });
    assert.ok(Math.abs(clampedIso.azimuthRad) <= 0.92 + 1e-9);
    assert.ok(clampedIso.elevationRad >= -0.34 - 1e-9);
    const orbited = computeTurntableCameraPosition(
      defPos,
      defTgt,
      clampedIso.azimuthRad,
      clampedIso.elevationRad,
    );
    const r0 = Math.hypot(defPos[0] - defTgt[0], defPos[1] - defTgt[1], defPos[2] - defTgt[2]);
    const r1 = Math.hypot(orbited[0] - defTgt[0], orbited[1] - defTgt[1], orbited[2] - defTgt[2]);
    assert.ok(Math.abs(r0 - r1) < 1e-6, 'Turntable spherical orbit must preserve camera distance');

    // 5. Optical push-in interpolation
    const p0 = interpolateOpticalPushIn(defPos, defTgt, 40, [3, 1.2, -1], 0, 1.65);
    assert.equal(p0.zoom, 40);
    const p1 = interpolateOpticalPushIn(defPos, defTgt, 40, [3, 1.2, -1], 1, 1.65);
    assert.ok(Math.abs(p1.zoom - 66) < 1e-6);

    // 6. S5 nearest hotspot world-space resolver maps every hotspot anchor back to itself
    for (const slug of ['spacex-spcx', 'mixue-02097']) {
      const pack = loadCompanyPackFromBundle(loadRawBundleFromDisk(join(repoRoot, 'packs', slug)));
      const hotspots = pack.scene.s5_scaling_bridge.drilldown_hotspots;
      hotspots.forEach((hs, idx) => {
        const wAnchor = getS5HotspotWorldAnchor(hs.anchor_part_id, idx, hotspots.length);
        const resolved = resolveNearestS5Hotspot(wAnchor, hotspots);
        assert.equal(resolved?.hotspot_id, hs.hotspot_id);
        assert.equal(resolved?.target_s6_capsule_id, hs.target_s6_capsule_id);
      });
    }
  });

  it('prevents S6 $B10.44B double-unit regression across $B, $M, 元, and 万元 part cost labels (#8 / #17)', () => {
    assert.equal(resolveS6CapsuleUnitSuffix('$B (1GW 初始资本开支)', 'USD'), '$B');
    assert.equal(resolveS6CapsuleUnitSuffix('$M (单发全部成本)', 'USD'), '$M');
    assert.equal(resolveS6CapsuleUnitSuffix('元/杯 (总部B2B收入)', 'CNY'), '元');
    assert.equal(resolveS6CapsuleUnitSuffix('个月 (下沉标准店)', 'CNY'), '万元');
    assert.equal(resolveS6CapsuleUnitSuffix(undefined, 'USD'), '$M');

    assert.equal(formatS6PartCostLabel(10.44, '$B'), '$10.44B');
    assert.equal(formatS6PartCostLabel(1234.5, '$B'), '$1,234.50B');
    assert.equal(formatS6PartCostLabel(15.2, '$M'), '$15.20M');
    assert.equal(formatS6PartCostLabel(1.94, '元'), '1.94 元');
    assert.equal(formatS6PartCostLabel(14.0, '万元'), '14.00 万元');
    assert.equal(formatS6PartCostLabel(-2.32, '$B'), '−$2.32B');
    assert.equal(formatS6PartCostLabel(Number.NaN, '$B'), '—');
    assert.equal(formatS6PartCostLabel(null, '$M'), '—');

    // Verify across EVERY live capsule & part in SpaceX and Mixue packs
    for (const slug of ['spacex-spcx', 'mixue-02097']) {
      const pack = loadCompanyPackFromBundle(loadRawBundleFromDisk(join(repoRoot, 'packs', slug)));
      const compiled = compileCompanyPack(pack);
      const evaluated = compiled.evaluateCore();
      const periodId = pack.meta.calendar.stub_period?.period_id ?? 'FY26E';
      const scale = pack.model.accounting.monetary_scale;

      for (const cap of pack.scene.s6_unit_economics.capsules) {
        const suffix = resolveS6CapsuleUnitSuffix(cap, pack.meta.reporting_currency);
        for (const part of cap.parts) {
          const val =
            evaluateSceneDslExpression(
              part.bom_cost_dsl_expression,
              evaluated.modelEval,
              pack.meta.calendar,
              periodId,
              { unitDisplay: cap.summary_metrics[0]?.unit_display, packMonetaryScale: scale },
            ).value ?? 0;
          const label = formatS6PartCostLabel(val, suffix);
          assert.equal(
            /\$[BM]\d/.test(label),
            false,
            `Malformed double-unit label "${label}" on ${slug}/${cap.capsule_id}/${part.part_id}`,
          );
        }
      }
    }
  });

  it('prefers explicit S6 capsule/part cost_display_unit metadata across USD/HKD/EUR/GBP/CNY (MIN-5)', () => {
    assert.equal(
      resolveS6CapsuleUnitSuffix(
        {
          cost_display_unit: 'HK$M',
          summary_metrics: [{ unit_display: '个月 (回本周期)' }],
        },
        'HKD',
      ),
      'HK$M',
    );
    assert.equal(
      resolveS6CapsuleUnitSuffix(
        {
          cost_display_unit: '€B',
          summary_metrics: [{ unit_display: '% (毛利率)' }],
        },
        'EUR',
      ),
      '€B',
    );
    assert.equal(
      resolveS6CapsuleUnitSuffix(
        {
          cost_display_unit: '$M',
          summary_metrics: [{ unit_display: '个月' }],
        },
        'USD',
        '£M',
      ),
      '£M',
    );
    assert.equal(
      resolveS6CapsuleUnitSuffix(
        {
          parts: [{ cost_unit_display: '€M' }],
          summary_metrics: [{ unit_display: '个月' }],
        },
        'USD',
      ),
      '€M',
    );
    assert.equal(formatS6PartCostLabel(12.5, 'HK$M'), 'HK$12.50M');
    assert.equal(formatS6PartCostLabel(4.2, '€B'), '€4.20B');
    assert.equal(formatS6PartCostLabel(0.85, '£M'), '£0.85M');
    assert.equal(formatS6PartCostLabel(3.4, '亿元'), '3.40 亿元');
  });

  it('Company #3 full ID-rename generalization proof (BLK-1): renaming all peer/entity/part/capsule IDs preserves 100% typed CAD/cutaway/S5 alignment & Mixue S1 ceiling override', () => {
    const renameBundle = (slug: 'spacex-spcx' | 'mixue-02097') => {
      const raw = loadRawBundleFromDisk(join(repoRoot, 'packs', slug));
      const scene = structuredClone(raw.scene) as {
        s2_value_chain: {
          stage_band_labels?: { upstream: string; midstream: string; downstream: string };
          entities: Array<{ id: string; facility_archetype?: string }>;
          edges: Array<{ from_entity_id: string; to_entity_id: string }>;
        };
        s3_peer_arena: {
          peers: Array<{ id: string; cad_profile?: Record<string, unknown> }>;
        };
        s5_scaling_bridge: {
          drilldown_hotspots: Array<{
            hotspot_id: string;
            anchor_part_id: string;
            target_s6_capsule_id: string;
            station_archetype?: string;
            pill_offset_uv?: [number, number];
          }>;
        };
        s6_unit_economics: {
          capsules: Array<{
            capsule_id: string;
            cost_display_unit?: string;
            parts: Array<{
              part_id: string;
              illustration_kind?: string;
              supplier_entity_ids: string[];
            }>;
          }>;
        };
      };

      const entityMap = new Map<string, string>();
      scene.s2_value_chain.entities.forEach((e, i) => {
        const nextId = `c3_${slug.slice(0, 3)}_ent_${i}`;
        entityMap.set(e.id, nextId);
        e.id = nextId;
      });
      for (const edge of scene.s2_value_chain.edges) {
        edge.from_entity_id = entityMap.get(edge.from_entity_id) ?? edge.from_entity_id;
        edge.to_entity_id = entityMap.get(edge.to_entity_id) ?? edge.to_entity_id;
      }

      scene.s3_peer_arena.peers.forEach((p, i) => {
        p.id = `peer_c3_${slug.slice(0, 3)}_${i}`;
      });

      const partMap = new Map<string, string>();
      const capMap = new Map<string, string>();
      scene.s6_unit_economics.capsules.forEach((cap, ci) => {
        const nextCap = `cap_c3_${slug.slice(0, 3)}_${ci}`;
        capMap.set(cap.capsule_id, nextCap);
        cap.capsule_id = nextCap;
        cap.parts.forEach((pt, pi) => {
          const nextPt = `part_c3_${slug.slice(0, 3)}_${ci}_${pi}`;
          partMap.set(pt.part_id, nextPt);
          pt.part_id = nextPt;
          pt.supplier_entity_ids = pt.supplier_entity_ids.map((sid) => entityMap.get(sid) ?? sid);
        });
      });

      scene.s5_scaling_bridge.drilldown_hotspots.forEach((hs, hi) => {
        hs.hotspot_id = `hs_c3_${slug.slice(0, 3)}_${hi}`;
        hs.anchor_part_id = partMap.get(hs.anchor_part_id) ?? hs.anchor_part_id;
        hs.target_s6_capsule_id = capMap.get(hs.target_s6_capsule_id) ?? hs.target_s6_capsule_id;
      });

      return loadCompanyPackFromBundle({ ...raw, scene });
    };

    const c3Spacex = renameBundle('spacex-spcx');
    const c3Mixue = renameBundle('mixue-02097');

    // 1. Both renamed Company #3 bundles compile with bit-exact valuation parity
    const evSp = compileCompanyPack(c3Spacex).evaluateFull();
    const evMx = compileCompanyPack(c3Mixue).evaluateFull();
    assert.equal(Number(evSp.sotpValuation.fairValuePerShareTrading.toFixed(2)), 129.73);
    assert.equal(Number(evMx.sotpValuation.fairValuePerShareTrading.toFixed(2)), 415.31);

    // 2. S2 typed facility_archetypes & non-aerospace Mixue band labels (MIN-7)
    assert.ok(c3Spacex.scene.s2_value_chain.stage_band_labels?.upstream);
    assert.ok(c3Mixue.scene.s2_value_chain.stage_band_labels?.upstream);
    assert.notEqual(
      c3Mixue.scene.s2_value_chain.stage_band_labels?.upstream,
      '上游原材料与元器件',
      'Mixue S2 upstream band must use agricultural/beverage copy, not aerospace copy',
    );
    for (const pack of [c3Spacex, c3Mixue]) {
      for (const ent of pack.scene.s2_value_chain.entities) {
        assert.ok(ent.facility_archetype, `Missing facility_archetype on ${ent.id}`);
      }
    }

    // 3. S3 SpaceX renamed peers retain 7 distinct typed CAD profiles (per-peer silhouette variance > 0)
    const cadSignatures = new Set(
      c3Spacex.scene.s3_peer_arena.peers.map((p) => {
        assert.ok(p.cad_profile, `Missing cad_profile on renamed peer ${p.id}`);
        assert.ok(p.cad_profile.loupe_title, `Missing loupe_title on renamed peer ${p.id}`);
        return JSON.stringify([
          p.cad_profile.fairing_profile,
          p.cad_profile.core_diameter_m,
          p.cad_profile.core_count,
          p.cad_profile.strap_on_boosters,
          p.cad_profile.aero_surface,
          p.cad_profile.hull_finish,
          p.cad_profile.landing_gear,
        ]);
      }),
    );
    assert.equal(cadSignatures.size, 7, 'All 7 renamed launch vehicles must have distinct CAD profiles');

    // 4. S5 renamed hotspots retain typed station_archetype & exact anchor->hotspot self-alignment
    for (const pack of [c3Spacex, c3Mixue]) {
      const hss = pack.scene.s5_scaling_bridge.drilldown_hotspots;
      hss.forEach((hs, idx) => {
        assert.ok(hs.station_archetype, `Missing station_archetype on ${hs.hotspot_id}`);
        const wAnchor = getS5HotspotWorldAnchor(hs.anchor_part_id, idx, hss.length);
        const matched = resolveNearestS5Hotspot(wAnchor, hss);
        assert.equal(matched?.hotspot_id, hs.hotspot_id);
        assert.equal(matched?.target_s6_capsule_id, hs.target_s6_capsule_id);
      });
    }

    // 5. S6 renamed capsules & parts retain typed illustration_kind, explicit cost_display_unit & A-20 Match-Cut
    const c3Layout = {
      canvasLeftPx: LEFT_RAIL_EXPANDED_PX,
      canvasTopPx: WORKBENCH_TOP_BAR_PX,
      canvasWidthPx: 857,
      canvasHeightPx: 520,
    };
    const c3TargetRect = computeS6TargetRectIn3DCanvas(c3Layout);
    for (const pack of [c3Spacex, c3Mixue]) {
      for (const cap of pack.scene.s6_unit_economics.capsules) {
        assert.ok(cap.cost_display_unit, `Missing explicit cost_display_unit on ${cap.capsule_id}`);
        for (const pt of cap.parts) {
          assert.ok(pt.illustration_kind, `Missing typed illustration_kind on renamed part ${pt.part_id}`);
        }
        const pose = solveMatchCutOrthographicPose(cap, 857 / 520, 4.0, {
          viewportHeightPx: 520,
          targetViewportRect: c3TargetRect,
        });
        const m = evaluateMatchCutRegistration(pose, cap);
        assert.equal(
          m.passedA20,
          true,
          `Renamed capsule ${cap.capsule_id} must still pass A-20 Match-Cut: ${JSON.stringify(m)}`,
        );
      }
    }

    // 6. Mixue S1 ceiling override binds live driver d_ceiling_stores_tier12 = 20000 -> 20,000 / 20,000 (BLK-1)
    assert.equal(c3Mixue.scene.s1_market_space.terrain_zones?.length, 3);
    const mxCompiled = compileCompanyPack(c3Mixue);
    const mxOv = mxCompiled.evaluateCore(
      {},
      {
        d_ceiling_stores_tier12: {
          FY26E: 20000,
          FY27E: 20000,
          FY28E: 20000,
          FY29E: 20000,
          FY30E: 20000,
        },
      },
    );
    const getS1Binding = (prop: string) => {
      const b = c3Mixue.scene.s1_market_space.visual_bindings.find((v) => v.visual_prop === prop);
      assert.ok(b, `Missing Mixue S1 visual_binding for ${prop}`);
      const res = evaluateSceneDslExpression(
        b.dsl_expression,
        mxOv.modelEval,
        c3Mixue.meta.calendar,
        'FY26E',
        { unitDisplay: b.unit_display, packMonetaryScale: c3Mixue.model.accounting.monetary_scale },
      );
      return res.value;
    };
    assert.equal(getS1Binding('tier12_ceiling_stores'), 20000);
    assert.equal(getS1Binding('tier12_store_pillars'), 20000);
    assert.equal(getS1Binding('tier3_ceiling_stores'), 55000);
    assert.equal(getS1Binding('overseas_ceiling_stores'), 16000);
  });

  it('enforces A-01 zero hardcoded SpaceX/Mixue IDs in engine templates and MIN-6 guarded toNonIndexed()', () => {
    const engineFiles = [
      join(repoRoot, 'web', 'scene25d', 'proceduralCutawaySheet.ts'),
      join(repoRoot, 'web', 'scene3d', 'cad', 'aerospaceCad.ts'),
      join(repoRoot, 'web', 'scene3d', 'templates', 'S3PeerArena3D.tsx'),
      join(repoRoot, 'web', 'scene3d', 'templates', 'S5ScalingPool3D.tsx'),
      join(repoRoot, 'web', 'scene3d', 'templates', 'mixueUrbanAndRetail3D.tsx'),
      join(repoRoot, 'web', 'scene3d', 'templates', 's2', 'archetypeTaxonomy.ts'),
    ];
    const forbiddenIdRe =
      /\b(peer_starship_v3|peer_new_glenn|peer_falcon_heavy|peer_falcon_9|peer_zhuque_3|peer_vulcan|peer_rocket_lab|stage1_merlin_octaweb|interstage_grid_fins|stage2_mvac_expendable|fairing_half_shells|sat_phased_array|raptor_ffsc_chamber|raptor_turbopumps|raptor_nozzle_gimbal|ai_gb300_liquid_rack|store_front_ice_bar|cup_fresh_fruit_syrup)\b/;

    for (const file of engineFiles) {
      const code = stripComments(readFileSync(file, 'utf8'));
      const m = code.match(forbiddenIdRe);
      assert.equal(
        m,
        null,
        `A-01 violation: hardcoded benchmark ID "${m?.[0]}" found in ${file}`,
      );
    }

    const mixueS1Code = stripComments(
      readFileSync(join(repoRoot, 'web', 'scene3d', 'templates', 'mixueUrbanAndRetail3D.tsx'), 'utf8'),
    );
    assert.equal(/\b(33000|55000|16000)\b/.test(mixueS1Code), false, 'Hardcoded Mixue ceiling constant in mixueUrbanAndRetail3D.tsx');
    assert.equal(/一二线高密商圈/.test(mixueS1Code), false, 'Hardcoded Mixue zone label in mixueUrbanAndRetail3D.tsx');

    // MIN-6: Every .toNonIndexed() call in web/scene3d/ must be guarded with .index ?
    const scene3dFiles = collectFiles(join(repoRoot, 'web', 'scene3d'), ['.ts', '.tsx']);
    for (const file of scene3dFiles) {
      const lines = stripComments(readFileSync(file, 'utf8')).split(/\r?\n/);
      lines.forEach((line, i) => {
        if (line.includes('.toNonIndexed(')) {
          assert.ok(
            /\.index\s*\?/.test(line),
            `MIN-6 violation: unguarded .toNonIndexed() at ${file}:${i + 1}: ${line.trim()}`,
          );
        }
      });
    }
  });
});
