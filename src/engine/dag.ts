import { StandardLayerId } from '../schema/meta.js';
import { AccountingShard, ValuationShard } from '../schema/model.js';
import { CompiledEdge, CompiledModelIR } from './compiler.js';

/**
 * End-to-End IR-derived Causal & Formula DAG (A-08 & I7):
 * Spans the full causal chain:
 *   Leaf Sliders / Drivers -> Physical & Segment DSL Nodes ->
 *   3-Statement Accounting Rows (Revenue / D&A / EBIT / Net Income / OCF / CapEx / FCF / Closing Cash) ->
 *   Valuation Outputs (Segment EV / Enterprise Value / Equity Value / Fair Value Per Share / Joint E[V]).
 * Supports:
 * 1. Full model Causal DAG (including dashed qualitative risk nodes & terminal statement/valuation outputs),
 * 2. Layer-aggregated Top-N impact path extraction getTopImpactPaths(valveId, targetId, topN),
 * 3. Direct upstream/downstream row dependency inspection & full upstream leaf-valve trace for any output!
 */

export type CausalNodeKind =
  | 'driver'
  | 'series'
  | 'scalar'
  | 'constraint'
  | 'qualitative'
  | 'accounting_metric'
  | 'valuation_metric';

export interface CausalDagNode {
  readonly id: string;
  readonly label: string;
  readonly kind: CausalNodeKind;
  readonly layer: StandardLayerId;
  readonly topologicalRank: number;
  readonly isDashedQualitative: boolean;
  readonly boundValveId: string | null;
  readonly formulaSummary: string | null;
  readonly mechanism: string;
  readonly openQuestion?: string;
}

export interface CausalDag {
  readonly nodes: readonly CausalDagNode[];
  readonly edges: readonly CompiledEdge[];
  readonly rankLayers: ReadonlyArray<readonly string[]>;
}

export interface TerminalDagExtensionSpec {
  readonly accounting: AccountingShard;
  readonly valuation: ValuationShard;
}

interface SyntheticTerminalNodeSpec {
  readonly id: string;
  readonly label: string;
  readonly kind: 'accounting_metric' | 'valuation_metric';
  readonly layer: StandardLayerId;
  readonly formulaSummary: string;
  readonly mechanism: string;
  readonly upstreamIds: readonly string[];
}

function buildTerminalAccountingAndValuationSpecs(
  ir: CompiledModelIR,
  ext: TerminalDagExtensionSpec,
): SyntheticTerminalNodeSpec[] {
  const acc = ext.accounting;
  const val = ext.valuation;
  const valveDriverByValveId = new Map(ir.valves.map((v) => [v.id, v.target_driver_id]));
  const existingIds = new Set<string>(ir.nodeMetas.map((m) => m.id));

  const filterValid = (ids: Array<string | undefined>): string[] => {
    const out: string[] = [];
    for (const id of ids) {
      if (id && (existingIds.has(id) || out.includes(id) === false)) {
        if (id && !out.includes(id)) out.push(id);
      }
    }
    return out;
  };

  const specs: SyntheticTerminalNodeSpec[] = [];
  const register = (s: SyntheticTerminalNodeSpec) => {
    specs.push(s);
    existingIds.add(s.id);
  };

  // 1. 3-Statement Accounting terminal nodes (Layer S4)
  register({
    id: 'acct_consolidated_revenue',
    label: '合并营业总收入 (三表)',
    kind: 'accounting_metric',
    layer: 'S4',
    formulaSummary: 'Σ(segment_revenues) + intersegment_revenue_elim',
    mechanism: '内置三表核由各分部营收汇总并严格抵消内部交易生成合并总营收。',
    upstreamIds: filterValid([
      ...acc.segments.map((s) => s.revenue_node_id),
      acc.eliminations.intersegment_revenue_elim_node_id,
    ]),
  });

  register({
    id: 'acct_da_total',
    label: '合并折旧与摊销 D&A (三表)',
    kind: 'accounting_metric',
    layer: 'S4',
    formulaSummary: 'Σ(unified_vintage_pool_da) + amort_intangibles + amort_rou',
    mechanism: '单一真相源统一消费 S5 各资产池存量+增量 vintage() 折旧流及使用权/无形资产摊销。',
    upstreamIds: filterValid([
      ...acc.asset_classes.map((a) => a.da_node_id),
      ...acc.asset_classes.map((a) => a.useful_life_node_id),
      ...acc.asset_classes.map((a) => a.capex_node_id),
    ]),
  });

  register({
    id: 'acct_consolidated_ebit',
    label: '合并营业利润 EBIT (三表)',
    kind: 'accounting_metric',
    layer: 'S4',
    formulaSummary: 'GrossProfit - R&D - SG&A - Impairment + OtherOperatingNet',
    mechanism: '合并营收扣除分部现金成本、统一池 D&A、SBC 及期间费用后的营业利润。',
    upstreamIds: filterValid([
      'acct_consolidated_revenue',
      'acct_da_total',
      ...acc.segments.flatMap((s) => [
        s.cash_cogs_node_id,
        s.cash_rd_node_id,
        s.cash_sga_node_id,
        s.sbc_node_id,
      ]),
      acc.eliminations.intersegment_cogs_elim_node_id,
      acc.tax_and_interest.other_operating_income_node_id,
    ]),
  });

  register({
    id: 'acct_net_income',
    label: '合并期内净利润 (三表)',
    kind: 'accounting_metric',
    layer: 'S4',
    formulaSummary: 'EBIT + OpeningInterestInc - OpeningDebtInt - PenaltyInt + OtherNonOp - Tax(NOL)',
    mechanism: '严格按期初现金/债务计息并经 NOL 亏损结转抵扣后的期内净利润。',
    upstreamIds: filterValid([
      'acct_consolidated_ebit',
      acc.tax_and_interest.cash_yield_rate_node_id,
      acc.tax_and_interest.debt_interest_rate_node_id,
      acc.tax_and_interest.penalty_overdraft_rate_node_id,
      acc.tax_and_interest.effective_tax_rate_node_id,
      acc.tax_and_interest.other_non_op_income_node_id,
      acc.tax_and_interest.minority_interest_node_id,
    ]),
  });

  register({
    id: 'acct_gaap_ocf',
    label: '经营活动现金流净额 GAAP OCF (三表)',
    kind: 'accounting_metric',
    layer: 'S4',
    formulaSummary: 'NetIncome + D&A + SBC + ΔWorkingCapital(DSO,DIO,DPO,DefRev)',
    mechanism: '期内净利加回非现金 D&A 与 SBC 并计入营运资本与合同负债变动。',
    upstreamIds: filterValid([
      'acct_net_income',
      'acct_da_total',
      ...acc.segments.map((s) => s.sbc_node_id),
      acc.working_capital.dso_node_id,
      acc.working_capital.dio_node_id,
      acc.working_capital.dpo_node_id,
    ]),
  });

  register({
    id: 'acct_total_capex',
    label: '合并资本开支 CapEx (三表)',
    kind: 'accounting_metric',
    layer: 'S4',
    formulaSummary: 'Σ(asset_class_capex)',
    mechanism: '各重资产类别年度新增资本开支总额。',
    upstreamIds: filterValid(acc.asset_classes.map((a) => a.capex_node_id)),
  });

  register({
    id: 'acct_free_cash_flow',
    label: '自由现金流 FCF (三表)',
    kind: 'accounting_metric',
    layer: 'S4',
    formulaSummary: 'acct_gaap_ocf - acct_total_capex',
    mechanism: '经营活动现金流净额扣除资本开支后的企业自由造血规模。',
    upstreamIds: ['acct_gaap_ocf', 'acct_total_capex'],
  });

  register({
    id: 'acct_closing_cash',
    label: '期末账面现金及等价物 (三表唯一平衡项)',
    kind: 'accounting_metric',
    layer: 'S4',
    formulaSummary: 'OpeningCash + GAAP_OCF + CFI + CFF + FX',
    mechanism: '资产负债表唯一平衡项（跌破零线时触发 funding_gap 需外部融资约束）。',
    upstreamIds: filterValid([
      'acct_free_cash_flow',
      acc.bridge_items.financing_and_dividends.debt_issuance_node_id,
      acc.bridge_items.financing_and_dividends.debt_repayment_node_id,
      acc.bridge_items.financing_and_dividends.equity_issuance_node_id,
      acc.bridge_items.financing_and_dividends.dividends_paid_node_id,
    ]),
  });

  // 2. Valuation terminal nodes (Layer VALUATION)
  const segEvNodeIds: string[] = [];
  for (const segSpec of val.segments_sotp) {
    const port = acc.segments.find((s) => s.id === segSpec.segment_id);
    const segAssets = acc.asset_classes.filter((a) =>
      port?.da_allocation_asset_ids.includes(a.id),
    );
    const segEvId = `val_segment_ev_${segSpec.segment_id}`;
    segEvNodeIds.push(segEvId);
    register({
      id: segEvId,
      label: `${segSpec.label} · 分部企业价值 EV`,
      kind: 'valuation_metric',
      layer: 'VALUATION',
      formulaSummary: 'PV(Explicit UFCF ex-SBC) + PV(Fade) + PV(Terminal, g <= WACC-1pp)',
      mechanism: '该分部独立无杠杆自由现金流（不加回 SBC）在显式期、透明衰减期与终值期的折现现值总和。',
      upstreamIds: filterValid([
        port?.revenue_node_id,
        port?.cash_cogs_node_id,
        port?.cash_rd_node_id,
        port?.cash_sga_node_id,
        port?.sbc_node_id,
        ...segAssets.map((a) => a.da_node_id),
        ...segAssets.map((a) => a.capex_node_id),
        acc.working_capital.dso_node_id,
        acc.working_capital.dio_node_id,
        acc.working_capital.dpo_node_id,
        val.wacc_node_id,
        val.terminal_growth_node_id,
        val.fade_years_node_id,
        val.unlevered_tax_rate_node_id,
        segSpec.steady_state_ebit_margin_node_id,
        segSpec.steady_state_capex_to_rev_node_id,
      ]),
    });
  }

  register({
    id: 'val_enterprise_value',
    label: '集团合计企业价值 (SOTP EV)',
    kind: 'valuation_metric',
    layer: 'VALUATION',
    formulaSummary: 'Σ(val_segment_ev_*)',
    mechanism: '各业务分部 SOTP 企业价值汇总。',
    upstreamIds: segEvNodeIds,
  });

  register({
    id: 'val_equity_value',
    label: '集团归母股权价值 (Equity Value)',
    kind: 'valuation_metric',
    layer: 'VALUATION',
    formulaSummary: 'val_enterprise_value + NetCashAndBridgeAdjustments',
    mechanism: '集团总企业价值经现金、有息债务、特别股息及少数股东权益逐项桥接后的归母股权总价值。',
    upstreamIds: ['val_enterprise_value'],
  });

  register({
    id: 'val_fair_value_per_share',
    label: '基线 SOTP 每股公允价值',
    kind: 'valuation_metric',
    layer: 'VALUATION',
    formulaSummary: val.fx_conversion
      ? `fx(val_equity_value / current_diluted_shares, ${val.fx_conversion.rate_node_id}, "${val.fx_conversion.target_currency}")`
      : 'val_equity_value / current_diluted_shares',
    mechanism: '归母股权价值除以当前官方完全稀释总股本（跨币种经 AST fx() 转换至交易币种）。',
    upstreamIds: filterValid(['val_equity_value', val.fx_conversion?.rate_node_id]),
  });

  const probDriverIds: string[] = [];
  for (const f of val.strategic_factors) {
    for (const o of f.outcomes) {
      if (o.probability_valve_id) {
        const dId = valveDriverByValveId.get(o.probability_valve_id);
        if (dId) probDriverIds.push(dId);
      }
    }
  }

  register({
    id: 'val_expected_fair_value_per_share',
    label: '联合情景期望每股公允价值 E[V]',
    kind: 'valuation_metric',
    layer: 'VALUATION',
    formulaSummary: 'Σ_{s ∈ CartesianStates} P(s) * V(s) = Baseline + Σ(Marginals) + CouplingInteraction',
    mechanism: '战略不确定性因子笛卡尔积联合状态概率加权期望每股公允价值（含多因子物理耦合交互项）。',
    upstreamIds: filterValid(['val_fair_value_per_share', ...probDriverIds]),
  });

  return specs;
}

export function buildCausalDag(
  ir: CompiledModelIR,
  terminalExtension?: TerminalDagExtensionSpec,
): CausalDag {
  const valveByDriver = new Map<string, string>();
  for (const v of ir.valves) {
    valveByDriver.set(v.target_driver_id, v.id);
  }

  const terminalSpecs = terminalExtension
    ? buildTerminalAccountingAndValuationSpecs(ir, terminalExtension)
    : [];

  const allEdges: CompiledEdge[] = [...ir.edges];
  const edgeKeys = new Set(ir.edges.map((e) => `${e.source}->${e.target}:${e.kind}`));
  for (const spec of terminalSpecs) {
    for (const up of spec.upstreamIds) {
      const k = `${up}->${spec.id}:direct`;
      if (!edgeKeys.has(k)) {
        edgeKeys.add(k);
        allEdges.push({ source: up, target: spec.id, kind: 'direct' });
      }
    }
  }

  const allIds: string[] = [
    ...ir.nodeMetas.map((m) => m.id),
    ...ir.qualitativeNodes.map((q) => q.id),
    ...terminalSpecs.map((s) => s.id),
  ];

  const parents = new Map<string, Set<string>>();
  for (const id of allIds) parents.set(id, new Set());
  for (const e of allEdges) {
    if (e.kind === 'direct' || e.kind === 'qualitative') {
      if (e.source !== e.target) {
        parents.get(e.target)?.add(e.source);
      }
    }
  }

  const ranks = new Map<string, number>();
  const visiting = new Set<string>();
  function computeRank(id: string): number {
    if (ranks.has(id)) return ranks.get(id)!;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    let r = 0;
    for (const p of parents.get(id) ?? []) {
      r = Math.max(r, computeRank(p) + 1);
    }
    visiting.delete(id);
    ranks.set(id, r);
    return r;
  }
  for (const id of allIds) computeRank(id);

  const maxRank = Math.max(0, ...ranks.values());
  const rankLayers: string[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const id of allIds) {
    rankLayers[ranks.get(id) ?? 0]!.push(id);
  }

  const nodes: CausalDagNode[] = [
    ...ir.nodeMetas.map(
      (m): CausalDagNode => ({
        id: m.id,
        label: m.node.label,
        kind: m.node.kind,
        layer: m.node.layer,
        topologicalRank: ranks.get(m.id) ?? 0,
        isDashedQualitative: false,
        boundValveId: valveByDriver.get(m.id) ?? null,
        formulaSummary: m.formulaSummary,
        mechanism: m.node.mechanism,
      }),
    ),
    ...ir.qualitativeNodes.map(
      (q): CausalDagNode => ({
        id: q.id,
        label: q.label,
        kind: 'qualitative',
        layer: q.layer,
        topologicalRank: ranks.get(q.id) ?? 0,
        isDashedQualitative: true,
        boundValveId: null,
        formulaSummary: null,
        mechanism: q.mechanism,
        openQuestion: q.open_question,
      }),
    ),
    ...terminalSpecs.map(
      (s): CausalDagNode => ({
        id: s.id,
        label: s.label,
        kind: s.kind,
        layer: s.layer,
        topologicalRank: ranks.get(s.id) ?? 0,
        isDashedQualitative: false,
        boundValveId: null,
        formulaSummary: s.formulaSummary,
        mechanism: s.mechanism,
      }),
    ),
  ];

  return {
    nodes,
    edges: allEdges,
    rankLayers,
  };
}

export interface ImpactPath {
  readonly nodeIds: readonly string[];
  readonly layers: readonly StandardLayerId[];
  readonly impactScore: number;
  readonly terminalSwingAbs: number;
}

export interface TopImpactSubgraph {
  readonly valveId: string;
  readonly driverId: string;
  readonly targetNodeId: string;
  readonly periodId: string;
  readonly paths: readonly ImpactPath[];
  readonly aggregatedByLayer: Readonly<Record<string, readonly string[]>>;
  readonly highlightedEdges: readonly CompiledEdge[];
}

export type TerminalMetricEvaluator = (
  valveOverrides: Readonly<Record<string, number>>,
  periodId: string,
) => Readonly<Record<string, number | null>>;

/**
 * Extracts and ranks the Top-N highest-impact causal transmission paths from a valve
 * to ANY target output node (DSL node, 3-statement row, or SOTP/Joint Valuation output!).
 */
export function getTopImpactPaths(
  ir: CompiledModelIR,
  valveId: string,
  targetNodeId: string,
  topN: number = 3,
  periodId?: string,
  baseValveOverrides: Readonly<Record<string, number>> = {},
  dagOverride?: CausalDag,
  terminalEvaluator?: TerminalMetricEvaluator,
): TopImpactSubgraph {
  const valve = ir.valves.find((v) => v.id === valveId);
  if (!valve) {
    throw new Error(`Unknown valveId "${valveId}"`);
  }

  const dag = dagOverride ?? buildCausalDag(ir);
  const dagNodeMap = new Map(dag.nodes.map((n) => [n.id, n]));
  if (!dagNodeMap.has(targetNodeId) || dagNodeMap.get(targetNodeId)?.kind === 'qualitative') {
    throw new Error(`Unknown quantitative targetNodeId "${targetNodeId}"`);
  }

  const evalPeriod = periodId ?? ir.periods[ir.periods.length - 1]!;
  const ovLow = { ...baseValveOverrides, [valveId]: valve.reasonable_band.low };
  const ovHigh = { ...baseValveOverrides, [valveId]: valve.reasonable_band.high };
  const lowRun = ir.evaluate(ovLow);
  const highRun = ir.evaluate(ovHigh);

  const nodeActivity = new Map<string, number>();
  for (const meta of ir.nodeMetas) {
    let maxRelDelta = 0;
    for (let t = ir.actualIndex + 1; t < ir.periods.length; t++) {
      const p = ir.periods[t]!;
      const lv = lowRun.getNumberOrNull(meta.id, p);
      const hv = highRun.getNumberOrNull(meta.id, p);
      if (lv !== null && hv !== null) {
        const diff = Math.abs(hv - lv);
        const scaleDenom = Math.max(Math.abs(lv), Math.abs(hv), 1e-6);
        maxRelDelta = Math.max(maxRelDelta, diff / scaleDenom);
      }
    }
    nodeActivity.set(meta.id, maxRelDelta);
  }

  let lowTarget = lowRun.getNumberOrNull(targetNodeId, evalPeriod) ?? 0;
  let highTarget = highRun.getNumberOrNull(targetNodeId, evalPeriod) ?? 0;

  if (terminalEvaluator) {
    const lowTerms = terminalEvaluator(ovLow, evalPeriod);
    const highTerms = terminalEvaluator(ovHigh, evalPeriod);
    for (const [tid, lv] of Object.entries(lowTerms)) {
      const hv = highTerms[tid] ?? null;
      if (lv !== null && hv !== null) {
        const diff = Math.abs(hv - lv);
        const denom = Math.max(Math.abs(lv), Math.abs(hv), 1e-6);
        nodeActivity.set(tid, diff / denom);
      }
    }
    if (targetNodeId in lowTerms) {
      lowTarget = lowTerms[targetNodeId] ?? 0;
      highTarget = highTerms[targetNodeId] ?? 0;
    }
  }

  const terminalSwingAbs = Math.abs(highTarget - lowTarget);

  const forward = new Map<string, CompiledEdge[]>();
  for (const e of dag.edges) {
    if (e.kind === 'qualitative') continue;
    if (e.source === e.target) continue;
    const list = forward.get(e.source) ?? [];
    list.push(e);
    forward.set(e.source, list);
  }

  const layerById = new Map<string, StandardLayerId>();
  for (const n of dag.nodes) layerById.set(n.id, n.layer);

  const foundPaths: ImpactPath[] = [];
  const startId = valve.target_driver_id;
  const visited = new Set<string>([startId]);

  function dfs(current: string, chain: string[]): void {
    if (chain.length > 18) return;
    if (current === targetNodeId) {
      let score = 1;
      for (let i = 1; i < chain.length; i++) {
        score *= Math.max(1e-6, nodeActivity.get(chain[i]!) ?? 0);
      }
      const geomActivity = Math.pow(score, 1 / Math.max(1, chain.length - 1));
      foundPaths.push({
        nodeIds: [...chain],
        layers: chain.map((id) => layerById.get(id) ?? 'S4'),
        impactScore: geomActivity * Math.max(terminalSwingAbs, 1e-9),
        terminalSwingAbs,
      });
      return;
    }
    for (const edge of forward.get(current) ?? []) {
      if (visited.has(edge.target)) continue;
      visited.add(edge.target);
      chain.push(edge.target);
      dfs(edge.target, chain);
      chain.pop();
      visited.delete(edge.target);
    }
  }

  dfs(startId, [startId]);
  foundPaths.sort((a, b) => b.impactScore - a.impactScore || a.nodeIds.length - b.nodeIds.length);
  const topPaths = foundPaths.slice(0, Math.max(1, topN));

  const aggregatedByLayer: Record<string, string[]> = {};
  const edgeKeys = new Set<string>();
  const highlightedEdges: CompiledEdge[] = [];

  for (const path of topPaths) {
    for (const nid of path.nodeIds) {
      const layer = layerById.get(nid) ?? 'S4';
      const bucket = (aggregatedByLayer[layer] ??= []);
      if (!bucket.includes(nid)) bucket.push(nid);
    }
    for (let i = 0; i + 1 < path.nodeIds.length; i++) {
      const u = path.nodeIds[i]!;
      const v = path.nodeIds[i + 1]!;
      const match = dag.edges.find((e) => e.source === u && e.target === v && e.kind !== 'qualitative');
      if (match) {
        const k = `${match.source}->${match.target}:${match.kind}`;
        if (!edgeKeys.has(k)) {
          edgeKeys.add(k);
          highlightedEdges.push(match);
        }
      }
    }
  }

  return {
    valveId,
    driverId: startId,
    targetNodeId,
    periodId: evalPeriod,
    paths: topPaths,
    aggregatedByLayer,
    highlightedEdges,
  };
}

export interface RowDependencyNeighbors {
  readonly nodeId: string;
  readonly directUpstream: readonly string[];
  readonly laggedUpstream: readonly string[];
  readonly qualitativeUpstream: readonly string[];
  readonly directDownstream: readonly string[];
  readonly laggedDownstream: readonly string[];
  readonly transitiveUpstreamValveIds: readonly string[];
}

export function inspectRowDependencies(
  ir: CompiledModelIR,
  nodeId: string,
  dagOverride?: CausalDag,
): RowDependencyNeighbors {
  const edges = dagOverride ? dagOverride.edges : ir.edges;
  const directUpstream: string[] = [];
  const laggedUpstream: string[] = [];
  const qualitativeUpstream: string[] = [];
  const directDownstream: string[] = [];
  const laggedDownstream: string[] = [];

  const reverseAdj = new Map<string, string[]>();
  for (const e of edges) {
    if (e.kind !== 'qualitative') {
      const arr = reverseAdj.get(e.target) ?? [];
      arr.push(e.source);
      reverseAdj.set(e.target, arr);
    }
    if (e.target === nodeId) {
      if (e.kind === 'direct') directUpstream.push(e.source);
      else if (e.kind === 'lagged') laggedUpstream.push(e.source);
      else qualitativeUpstream.push(e.source);
    }
    if (e.source === nodeId) {
      if (e.kind === 'direct') directDownstream.push(e.target);
      else if (e.kind === 'lagged') laggedDownstream.push(e.target);
    }
  }

  // BFS backward to find ALL leaf slider valves causally feeding this row/valuation metric (I7)
  const valveByDriver = new Map(ir.valves.map((v) => [v.target_driver_id, v.id]));
  const seen = new Set<string>([nodeId]);
  const queue: string[] = [nodeId];
  const transitiveUpstreamValveIds: string[] = [];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const vId = valveByDriver.get(cur);
    if (vId && !transitiveUpstreamValveIds.includes(vId)) {
      transitiveUpstreamValveIds.push(vId);
    }
    for (const parent of reverseAdj.get(cur) ?? []) {
      if (!seen.has(parent)) {
        seen.add(parent);
        queue.push(parent);
      }
    }
  }

  return {
    nodeId,
    directUpstream,
    laggedUpstream,
    qualitativeUpstream,
    directDownstream,
    laggedDownstream,
    transitiveUpstreamValveIds,
  };
}
