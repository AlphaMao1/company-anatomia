import { extractDependencies, parseExpression } from '../engine/parser.js';
import { CellMetadata } from './cell.js';
import { MetaJson, MetaJsonSchema } from './meta.js';
import {
  AccountingShardSchema,
  AnyModelNode,
  CompanyPack,
  DriversShardSchema,
  FleetShardSchema,
  MergedModel,
  ScenariosShardSchema,
  SegmentsShardSchema,
  UnitShardSchema,
  ValuationShardSchema,
} from './model.js';
import { SceneJson, SceneJsonSchema } from './scene.js';

/**
 * Pure browser- and Web-Worker-safe CompanyPack loader & cross-shard integrity validator.
 * Strictly ZERO node:fs or node:path imports so Vite bundles cleanly for browser execution.
 */

export class PackLoadError extends Error {
  public readonly code: string;
  public readonly details?: unknown;

  constructor(code: string, message: string, details?: unknown) {
    super(`[${code}] ${message}`);
    this.name = 'PackLoadError';
    this.code = code;
    this.details = details;
  }
}

export type LoadedCompanyPack = CompanyPack<SceneJson> & {
  readonly packDir: string;
  readonly allNodes: ReadonlyMap<string, AnyModelNode>;
};

export interface CompanyPackBundleInput {
  readonly meta: unknown;
  readonly unit: unknown;
  readonly fleet: unknown;
  readonly segments: unknown;
  readonly drivers: unknown;
  readonly scenarios: unknown;
  readonly accounting: unknown;
  readonly valuation: unknown;
  readonly scene: unknown;
  readonly packDir?: string;
  readonly customTsLines?: number;
}

export function buildAllNodesMap(model: MergedModel): Map<string, AnyModelNode> {
  const allNodes = new Map<string, AnyModelNode>();
  for (const d of model.drivers.drivers) allNodes.set(d.id, d);
  for (const c of model.drivers.constraints) allNodes.set(c.id, c);
  for (const q of model.drivers.qualitative_nodes) allNodes.set(q.id, q);
  for (const n of model.unit.nodes) allNodes.set(n.id, n);
  for (const n of model.fleet.nodes) allNodes.set(n.id, n);
  for (const n of model.segments.nodes) allNodes.set(n.id, n);
  return allNodes;
}

export function validateCrossShardIntegrityCore(
  meta: MetaJson,
  model: MergedModel,
  scene: SceneJson,
): void {
  const sourceIds = new Set(meta.sources.map((s) => s.source_id));
  const fiscalYears = new Set(meta.calendar.fiscal_years);

  const assertSource = (sid: string, where: string) => {
    if (!sourceIds.has(sid)) {
      throw new PackLoadError('unknown_source_id', `${where} 引用了未注册的 source_id "${sid}"`);
    }
  };

  const assertCellSource = (cell: CellMetadata | undefined, where: string) => {
    if (cell) assertSource(cell.source_id, where);
  };

  // 1. Collect all node IDs and guarantee global uniqueness across shards
  const allNodes = new Map<string, AnyModelNode>();
  const registerNode = (node: AnyModelNode, shardName: string) => {
    if (allNodes.has(node.id)) {
      throw new PackLoadError(
        'duplicate_node_id',
        `跨分片存在重复的节点 ID "${node.id}" (${shardName})`,
      );
    }
    allNodes.set(node.id, node);
    if (node.kind === 'qualitative') {
      for (const sid of node.source_ids) assertSource(sid, `qualitative:${node.id}`);
    } else {
      assertSource(node.source_id, `${shardName}:${node.id}`);
      for (const [periodId, cell] of Object.entries(node.historical_cells)) {
        if (!fiscalYears.has(periodId)) {
          throw new PackLoadError(
            'unknown_historical_period',
            `节点 "${node.id}" 的 historical_cells 包含不在 fiscal_years 中的期间 "${periodId}"`,
          );
        }
        assertSource(cell.source_id, `${node.id}.historical_cells[${periodId}]`);
      }
      if ('stub_realized_cell' in node && node.stub_realized_cell) {
        if (!meta.calendar.stub_period) {
          throw new PackLoadError(
            'unexpected_stub_cell',
            `节点 "${node.id}" 声明了 stub_realized_cell，但 meta.calendar 未配置 stub_period`,
          );
        }
        assertSource(node.stub_realized_cell.source_id, `${node.id}.stub_realized_cell`);
      }
    }
  };

  for (const d of model.drivers.drivers) registerNode(d, 'drivers');
  for (const c of model.drivers.constraints) registerNode(c, 'drivers.constraints');
  for (const q of model.drivers.qualitative_nodes) registerNode(q, 'drivers.qualitative');
  for (const n of model.unit.nodes) registerNode(n, 'unit');
  for (const n of model.fleet.nodes) registerNode(n, 'fleet');
  for (const n of model.segments.nodes) registerNode(n, 'segments');

  // 2. Validate valves: unique IDs, strictly bind ONLY to leaf driver nodes (A-18!)
  const valveIds = new Set<string>();
  const boundDrivers = new Set<string>();
  for (const v of model.drivers.valves) {
    if (valveIds.has(v.id)) {
      throw new PackLoadError('duplicate_valve_id', `重复的阀门 ID "${v.id}"`);
    }
    valveIds.add(v.id);
    assertSource(v.source_id, `valve:${v.id}`);
    for (const g of v.anchors.guidance_values) {
      assertSource(g.source_id, `valve:${v.id}.guidance[${g.label}]`);
    }

    const target = allNodes.get(v.target_driver_id);
    if (!target) {
      throw new PackLoadError(
        'unknown_valve_target',
        `阀门 "${v.id}" 绑定的目标节点 "${v.target_driver_id}" 不存在`,
      );
    }
    if (target.kind !== 'driver') {
      throw new PackLoadError(
        'non_leaf_valve_binding',
        `A-18 违规：阀门 "${v.id}" 绑定了非叶子节点 "${v.target_driver_id}" (kind="${target.kind}")，滑块仅允许绑定叶子驱动节点`,
      );
    }
    if (boundDrivers.has(v.target_driver_id)) {
      throw new PackLoadError(
        'duplicate_driver_binding',
        `叶子驱动节点 "${v.target_driver_id}" 被多个阀门重复绑定`,
      );
    }
    boundDrivers.add(v.target_driver_id);

    if (v.semantics.kind === 'ramp_target' && !fiscalYears.has(v.semantics.target_period_id)) {
      throw new PackLoadError(
        'unknown_ramp_target_period',
        `阀门 "${v.id}" 的 ramp_target 目标期 "${v.semantics.target_period_id}" 不在 fiscal_years 中`,
      );
    }
  }

  // 3. Validate presets (A-18: all preset overrides must fall within [min, max])
  const valveMap = new Map(model.drivers.valves.map((v) => [v.id, v]));
  const presetIds = new Set<string>();
  for (const preset of model.scenarios.presets) {
    presetIds.add(preset.id);
    for (const [vid, val] of Object.entries(preset.valve_overrides)) {
      const valve = valveMap.get(vid);
      if (!valve) {
        throw new PackLoadError(
          'unknown_preset_valve',
          `情景预设 "${preset.id}" 引用了未知阀门 "${vid}"`,
        );
      }
      if (val < valve.min || val > valve.max) {
        throw new PackLoadError(
          'preset_out_of_valve_bounds',
          `A-18 违规：情景预设 "${preset.id}" 中阀门 "${vid}" 的设定值 (${val}) 超出区间 [${valve.min}, ${valve.max}]`,
        );
      }
    }
  }
  if (!presetIds.has(model.scenarios.default_preset_id)) {
    throw new PackLoadError(
      'unknown_default_preset',
      `default_preset_id "${model.scenarios.default_preset_id}" 未在 presets[] 中定义`,
    );
  }

  // 4. Validate accounting asset pool anchor NBV sum & source references (B5)
  let anchorPoolSum = 0;
  for (const ac of model.accounting.asset_classes) {
    assertCellSource(ac.anchor_net_book_value, `accounting.asset_classes[${ac.id}].anchor_net_book_value`);
    if (ac.anchor_net_book_value.value === null) {
      throw new PackLoadError(
        'null_anchor_asset_pool',
        `资产类别 "${ac.id}" 的 anchor_net_book_value 不可为 null`,
      );
    }
    if (
      ac.anchor_net_book_value.currency !== model.accounting.currency ||
      ac.anchor_net_book_value.scale !== model.accounting.monetary_scale
    ) {
      throw new PackLoadError(
        'accounting_unit_scale_mismatch',
        `资产类别 "${ac.id}" 的 anchor_net_book_value 量纲/币种 (${ac.anchor_net_book_value.currency}@${ac.anchor_net_book_value.scale}) 与 accounting 分片 (${model.accounting.currency}@${model.accounting.monetary_scale}) 不一致`,
      );
    }
    anchorPoolSum += ac.anchor_net_book_value.value;
    if (!allNodes.has(ac.da_node_id)) {
      throw new PackLoadError(
        'unknown_asset_da_node',
        `资产类别 "${ac.id}" 引用了不存在的统一折旧节点 da_node_id="${ac.da_node_id}"`,
      );
    }
    const anchorNbvNode = allNodes.get(ac.anchor_nbv_driver_id);
    if (!anchorNbvNode || anchorNbvNode.kind !== 'driver') {
      throw new PackLoadError(
        'unknown_asset_anchor_nbv_driver',
        `资产类别 "${ac.id}" 引用的 anchor_nbv_driver_id="${ac.anchor_nbv_driver_id}" 不存在或非 driver 节点`,
      );
    }
    const anchorRemNode = allNodes.get(ac.anchor_rem_factor_driver_id);
    if (!anchorRemNode || anchorRemNode.kind !== 'driver') {
      throw new PackLoadError(
        'unknown_asset_anchor_rem_factor_driver',
        `资产类别 "${ac.id}" 引用的 anchor_rem_factor_driver_id="${ac.anchor_rem_factor_driver_id}" 不存在或非 driver 节点`,
      );
    }
  }
  const anchorPpeVal = model.accounting.anchor_balance_sheet.ppe_net.value ?? 0;
  if (Math.abs(anchorPoolSum - anchorPpeVal) > 1e-4) {
    throw new PackLoadError(
      'anchor_ppe_pool_sum_mismatch',
      `B5 违规：各资产池期初净值之和 (${anchorPoolSum}) 必须严格等于 anchor_balance_sheet.ppe_net (${anchorPpeVal})`,
    );
  }

  for (const [k, cell] of Object.entries(model.accounting.anchor_balance_sheet)) {
    if (k === 'anchor_date' || !cell || typeof cell !== 'object') continue;
    assertCellSource(cell as CellMetadata, `accounting.anchor_balance_sheet.${k}`);
  }
  for (const [pId, hStmt] of Object.entries(model.accounting.historical_periods)) {
    for (const [k, cell] of Object.entries(hStmt)) {
      if (!cell || typeof cell !== 'object') continue;
      assertCellSource(cell as CellMetadata, `accounting.historical_periods[${pId}].${k}`);
    }
  }
  for (const [pId, segMap] of Object.entries(model.accounting.historical_segment_operating_income)) {
    for (const [segId, cell] of Object.entries(segMap)) {
      assertCellSource(cell, `accounting.historical_segment_operating_income[${pId}].${segId}`);
    }
  }
  for (const [pId, segMap] of Object.entries(model.accounting.historical_product_line_gross_profits)) {
    for (const [segId, cell] of Object.entries(segMap)) {
      assertCellSource(cell, `accounting.historical_product_line_gross_profits[${pId}].${segId}`);
    }
  }
  assertCellSource(
    model.accounting.tax_and_interest.opening_nol_balance,
    'accounting.tax_and_interest.opening_nol_balance',
  );
  for (const item of model.valuation.ev_to_equity_bridge) {
    assertCellSource(item.cell, `valuation.ev_to_equity_bridge[${item.id}]`);
  }

  // 5. Validate Strategic Factors: n - 1 probability sliders & valid valve overrides (A-17 & I5)
  for (const factor of model.valuation.strategic_factors) {
    const sliderOutcomes = factor.outcomes.filter((o) => Boolean(o.probability_valve_id));
    if (sliderOutcomes.length !== factor.outcomes.length - 1) {
      throw new PackLoadError(
        'missing_factor_probability_sliders',
        `A-17 违规：战略不确定性因子 "${factor.id}" 含 ${factor.outcomes.length} 个互斥结果，必须配置 ${factor.outcomes.length - 1} 个独立概率滑块 + 1 个自动余量（当前仅配置 ${sliderOutcomes.length} 个）`,
      );
    }
    for (const out of factor.outcomes) {
      if (out.probability_valve_id) {
        const pv = valveMap.get(out.probability_valve_id);
        if (!pv) {
          throw new PackLoadError(
            'unknown_probability_valve',
            `战略因子 "${factor.id}" 结果 "${out.id}" 绑定了未知概率滑块 "${out.probability_valve_id}"`,
          );
        }
      }
      for (const [vid, val] of Object.entries(out.valve_overrides)) {
        const ovValve = valveMap.get(vid);
        if (!ovValve) {
          throw new PackLoadError(
            'unknown_factor_override_valve',
            `战略因子 "${factor.id}" 结果 "${out.id}" 引用了未知阀门 "${vid}"`,
          );
        }
        if (val < ovValve.min || val > ovValve.max) {
          throw new PackLoadError(
            'factor_override_out_of_valve_bounds',
            `A-18 违规：战略因子 "${factor.id}" 结果 "${out.id}" 中阀门 "${vid}" 的设定值 (${val}) 超出区间 [${ovValve.min}, ${ovValve.max}]`,
          );
        }
      }
    }
  }

  // 6. Cross-currency mandatory fx check (A-17 & I6)
  if (meta.reporting_currency !== meta.trading_currency) {
    if (!model.valuation.fx_conversion) {
      throw new PackLoadError(
        'missing_fx_conversion',
        `A-17 违规：报表币种 (${meta.reporting_currency}) 与交易币种 (${meta.trading_currency}) 不同时，valuation.json 必须显式配置 fx_conversion`,
      );
    }
    if (
      model.valuation.fx_conversion.source_currency !== meta.reporting_currency ||
      model.valuation.fx_conversion.target_currency !== meta.trading_currency
    ) {
      throw new PackLoadError(
        'fx_currency_mismatch',
        `valuation.fx_conversion 币种必须从 ${meta.reporting_currency} 转换至 ${meta.trading_currency}`,
      );
    }
  }

  // 7. Validate scene.json data->visual DSL expressions share the EXACT same whitelisted DSL & valid node IDs
  const checkSceneDsl = (expr: string, loc: string) => {
    let ast;
    try {
      ast = parseExpression(expr);
    } catch (err) {
      throw new PackLoadError(
        'invalid_scene_dsl_binding',
        `scene.json (${loc}) 存在非法或非白名单 DSL 表达式 "${expr}"`,
        err,
      );
    }
    const deps = extractDependencies(ast);
    for (const depId of [...deps.directLimits.keys(), ...deps.delayedDeps]) {
      const target = allNodes.get(depId);
      if (!target || target.kind === 'qualitative') {
        throw new PackLoadError(
          'unknown_scene_dsl_identifier',
          `scene.json (${loc}) 表达式 "${expr}" 引用了未定义的定量节点 "${depId}"`,
        );
      }
    }
  };

  for (const f of scene.s1_market_space.funnel_stages) {
    assertSource(f.source_id, `scene.s1.funnel[${f.id}]`);
    checkSceneDsl(f.dsl_expression, `s1.funnel.${f.id}`);
  }
  for (const b of scene.s1_market_space.visual_bindings)
    checkSceneDsl(b.dsl_expression, `s1.binding.${b.visual_prop}`);
  assertCellSource(
    scene.s2_value_chain.margin_capture_comparison.outsourced_unit_cost,
    'scene.s2.outsourced_unit_cost',
  );
  checkSceneDsl(
    scene.s2_value_chain.margin_capture_comparison.integrated_cost_dsl_expression,
    's2.margin_capture',
  );
  for (const b of scene.s2_value_chain.visual_bindings)
    checkSceneDsl(b.dsl_expression, `s2.binding.${b.visual_prop}`);
  for (const peer of scene.s3_peer_arena.peers) {
    assertCellSource(peer.capacity_metric_value, `scene.s3.peer[${peer.id}].capacity`);
    assertCellSource(peer.unit_price_or_cost_value, `scene.s3.peer[${peer.id}].price_or_cost`);
  }
  for (const b of scene.s3_peer_arena.visual_bindings)
    checkSceneDsl(b.dsl_expression, `s3.binding.${b.visual_prop}`);
  for (const b of scene.s4_company_ledger.visual_bindings)
    checkSceneDsl(b.dsl_expression, `s4.binding.${b.visual_prop}`);
  for (const b of scene.s5_scaling_bridge.visual_bindings)
    checkSceneDsl(b.dsl_expression, `s5.binding.${b.visual_prop}`);
  for (const cap of scene.s6_unit_economics.capsules) {
    for (const p of cap.parts)
      checkSceneDsl(p.bom_cost_dsl_expression, `s6.${cap.capsule_id}.part.${p.part_id}`);
    for (const m of cap.summary_metrics)
      checkSceneDsl(m.dsl_expression, `s6.${cap.capsule_id}.metric.${m.visual_prop}`);

    // Verify S6 explode_principal_axis_deg matches actual parts' explode_offset_uv axis within <= 5 deg (B8)
    let bestDu = 0;
    let bestDv = 0;
    let maxOffsetSpan = 0;
    for (let i = 0; i < cap.parts.length; i++) {
      for (let j = i + 1; j < cap.parts.length; j++) {
        const du = cap.parts[j]!.explode_offset_uv[0] - cap.parts[i]!.explode_offset_uv[0];
        const dv = cap.parts[j]!.explode_offset_uv[1] - cap.parts[i]!.explode_offset_uv[1];
        const span = Math.hypot(du, dv);
        if (span > maxOffsetSpan) {
          maxOffsetSpan = span;
          bestDu = du;
          bestDv = dv;
        }
      }
    }
    if (maxOffsetSpan > 1e-4) {
      const actualDeg = (Math.atan2(-bestDv, bestDu) * 180) / Math.PI;
      let diffDeg = Math.abs(actualDeg - cap.explode_principal_axis_deg) % 180;
      if (diffDeg > 90) diffDeg = 180 - diffDeg;
      if (diffDeg > 5.0) {
        throw new Error(
          `S6 capsule "${cap.capsule_id}" explode_principal_axis_deg (${cap.explode_principal_axis_deg}°) contradicts parts explode_offset_uv axis (${actualDeg.toFixed(1)}°, diff=${diffDeg.toFixed(1)}° > 5°).`,
        );
      }
    }
  }
}

/**
 * Loads, Zod-parses, and validates an entire CompanyPack directly from an in-memory JSON bundle.
 * Used by both browser static imports (`web/packs/registry.ts`) and Web Workers with 0ms I/O.
 */
export function loadCompanyPackFromBundle(bundle: CompanyPackBundleInput): LoadedCompanyPack {
  const meta: MetaJson = MetaJsonSchema.parse(bundle.meta);
  const unit = UnitShardSchema.parse(bundle.unit);
  const fleet = FleetShardSchema.parse(bundle.fleet);
  const segments = SegmentsShardSchema.parse(bundle.segments);
  const drivers = DriversShardSchema.parse(bundle.drivers);
  const scenarios = ScenariosShardSchema.parse(bundle.scenarios);
  const accounting = AccountingShardSchema.parse(bundle.accounting);
  const valuation = ValuationShardSchema.parse(bundle.valuation);
  const scene: SceneJson = SceneJsonSchema.parse(bundle.scene);

  const model: MergedModel = {
    unit,
    fleet,
    segments,
    drivers,
    scenarios,
    accounting,
    valuation,
  };

  validateCrossShardIntegrityCore(meta, model, scene);

  const allNodes = buildAllNodesMap(model);

  return {
    packDir: bundle.packDir ?? `bundle://${meta.slug}`,
    meta,
    model,
    scene,
    allNodes,
    customTsLines: bundle.customTsLines ?? 0,
  };
}
