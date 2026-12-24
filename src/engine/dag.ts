import { StandardLayerId } from '../schema/meta.js';
import { CompiledEdge, CompiledModelIR } from './compiler.js';

/**
 * IR-derived Causal & Formula DAG (A-08):
 * Built 100% directly from CompiledModelIR so every node and edge reflects actual live formulas.
 * Supports:
 * 1. Full model Causal DAG (including dashed qualitative risk nodes),
 * 2. Layer-aggregated Top-N impact path extraction getTopImpactPaths(valveId, targetId, topN),
 * 3. Direct upstream/downstream row dependency subgraph inspection for any table row.
 */

export interface CausalDagNode {
  readonly id: string;
  readonly label: string;
  readonly kind: 'driver' | 'series' | 'scalar' | 'constraint' | 'qualitative';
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

export function buildCausalDag(ir: CompiledModelIR): CausalDag {
  const valveByDriver = new Map<string, string>();
  for (const v of ir.valves) {
    valveByDriver.set(v.target_driver_id, v.id);
  }

  const allIds: string[] = [
    ...ir.nodeMetas.map((m) => m.id),
    ...ir.qualitativeNodes.map((q) => q.id),
  ];

  // Compute DAG layer ranks along direct + qualitative edges (ignoring self/backward lagged cycles for rank layout)
  const parents = new Map<string, Set<string>>();
  for (const id of allIds) parents.set(id, new Set());
  for (const e of ir.edges) {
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
    ...ir.nodeMetas.map((m): CausalDagNode => ({
      id: m.id,
      label: m.node.label,
      kind: m.node.kind,
      layer: m.node.layer,
      topologicalRank: ranks.get(m.id) ?? 0,
      isDashedQualitative: false,
      boundValveId: valveByDriver.get(m.id) ?? null,
      formulaSummary: m.formulaSummary,
      mechanism: m.node.mechanism,
    })),
    ...ir.qualitativeNodes.map((q): CausalDagNode => ({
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
    })),
  ];

  return {
    nodes,
    edges: ir.edges,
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

/**
 * Extracts and ranks the Top-N highest-impact causal transmission paths from a valve
 * to a target output node across spatial layers (S6 -> S5 -> S4 -> VALUATION),
 * using reasonable-band perturbation magnitudes along every intermediate node so
 * UI causal popovers stay clean and legible rather than dumping an unranked hairball.
 */
export function getTopImpactPaths(
  ir: CompiledModelIR,
  valveId: string,
  targetNodeId: string,
  topN: number = 3,
  periodId?: string,
  baseValveOverrides: Readonly<Record<string, number>> = {},
): TopImpactSubgraph {
  const valve = ir.valves.find((v) => v.id === valveId);
  if (!valve) {
    throw new Error(`Unknown valveId "${valveId}"`);
  }
  if (!ir.slotById.has(targetNodeId)) {
    throw new Error(`Unknown quantitative targetNodeId "${targetNodeId}"`);
  }

  const evalPeriod = periodId ?? ir.periods[ir.periods.length - 1]!;
  const lowRun = ir.evaluate({ ...baseValveOverrides, [valveId]: valve.reasonable_band.low });
  const highRun = ir.evaluate({ ...baseValveOverrides, [valveId]: valve.reasonable_band.high });

  // Normalized activity weight per node across forecast periods when valve swings over reasonable_band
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

  const lowTarget = lowRun.getNumberOrNull(targetNodeId, evalPeriod) ?? 0;
  const highTarget = highRun.getNumberOrNull(targetNodeId, evalPeriod) ?? 0;
  const terminalSwingAbs = Math.abs(highTarget - lowTarget);

  const forward = new Map<string, CompiledEdge[]>();
  for (const e of ir.edges) {
    if (e.kind === 'qualitative') continue;
    if (e.source === e.target) continue;
    const list = forward.get(e.source) ?? [];
    list.push(e);
    forward.set(e.source, list);
  }

  const layerById = new Map<string, StandardLayerId>();
  for (const m of ir.nodeMetas) layerById.set(m.id, m.node.layer);

  const foundPaths: ImpactPath[] = [];
  const startId = valve.target_driver_id;
  const visited = new Set<string>([startId]);

  function dfs(current: string, chain: string[]): void {
    if (chain.length > 14) return;
    if (current === targetNodeId) {
      let score = 1;
      for (let i = 1; i < chain.length; i++) {
        score *= Math.max(1e-6, nodeActivity.get(chain[i]!) ?? 0);
      }
      // Geometric mean of relative sensitivity * terminal absolute swing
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
      const match = ir.edges.find((e) => e.source === u && e.target === v && e.kind !== 'qualitative');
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
}

export function inspectRowDependencies(ir: CompiledModelIR, nodeId: string): RowDependencyNeighbors {
  const directUpstream: string[] = [];
  const laggedUpstream: string[] = [];
  const qualitativeUpstream: string[] = [];
  const directDownstream: string[] = [];
  const laggedDownstream: string[] = [];

  for (const e of ir.edges) {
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

  return {
    nodeId,
    directUpstream,
    laggedUpstream,
    qualitativeUpstream,
    directDownstream,
    laggedDownstream,
  };
}
