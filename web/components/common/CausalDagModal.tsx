import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, GitBranch, Sliders, X } from 'lucide-react';
import { STANDARD_LAYER_TITLES, StandardLayerId } from '../../../src/schema/meta.js';
import { STANDARD_LAYER_TITLES_EN } from '../../i18n/packLocalizer.js';
import { DAG_TARGET_OPTIONS_I18N, t } from '../../i18n/uiStrings.js';
import { CausalDagNode } from '../../../src/engine/dag.js';
import { useWorkbenchStore } from '../../store/useWorkbenchStore.js';
import { formatFiniteNumber } from '../../lib/formatters.js';

const LAYER_ORDER: readonly StandardLayerId[] = [
  'S6',
  'S5',
  'S1',
  'S2',
  'S3',
  'S4',
  'VALUATION',
];

export const CausalDagExplorerView: React.FC<{
  readonly initialValveId?: string | null;
  readonly initialTargetId?: string;
  readonly inspectRowNodeId?: string | null;
}> = ({ initialValveId, initialTargetId = 'val_fair_value_per_share', inspectRowNodeId }) => {
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const activePeriodId = useWorkbenchStore((s) => s.activePeriodId);
  const lang = useWorkbenchStore((s) => s.lang);
  const setRightSandboxCollapsed = useWorkbenchStore((s) => s.setRightSandboxCollapsed);
  const layerTitleMap = lang === 'en' ? STANDARD_LAYER_TITLES_EN : STANDARD_LAYER_TITLES;
  const targetOptions = DAG_TARGET_OPTIONS_I18N[lang];

  const valves = compiledPack.pack.model.drivers.valves;
  const [selectedValveId, setSelectedValveId] = useState<string>(
    initialValveId ?? valves[0]!.id,
  );
  const [targetNodeId, setTargetNodeId] = useState<string>(initialTargetId);
  const [focusedRowId, setFocusedRowId] = useState<string | null>(inspectRowNodeId ?? null);

  const dag = compiledPack.causalDag;
  const nodeById = useMemo(() => new Map(dag.nodes.map((n) => [n.id, n])), [dag]);

  const topSubgraph = useMemo(() => {
    try {
      return compiledPack.getTopCausalPaths(selectedValveId, targetNodeId, 3, activePeriodId);
    } catch {
      return null;
    }
  }, [compiledPack, selectedValveId, targetNodeId, activePeriodId]);

  const rowNeighbors = useMemo(() => {
    if (!focusedRowId || !nodeById.has(focusedRowId)) return null;
    return compiledPack.inspectNodeDependencies(focusedRowId);
  }, [compiledPack, focusedRowId, nodeById]);

  // Build deterministic layered SVG coordinates for highlighted or full core DAG
  const highlightedIds = useMemo(() => {
    const set = new Set<string>();
    if (topSubgraph) {
      for (const p of topSubgraph.paths) {
        for (const id of p.nodeIds) set.add(id);
      }
    }
    return set;
  }, [topSubgraph]);

  const highlightedEdgeKeys = useMemo(() => {
    const set = new Set<string>();
    if (topSubgraph) {
      for (const e of topSubgraph.highlightedEdges) {
        set.add(`${e.source}->${e.target}`);
      }
    }
    return set;
  }, [topSubgraph]);

  const layout = useMemo(() => {
    // Group nodes by StandardLayerId in causal flow order S6 -> S5 -> S1/S2/S3 -> S4 -> VALUATION
    const columns: Array<{ layer: StandardLayerId; nodes: CausalDagNode[] }> = [];
    for (const lid of LAYER_ORDER) {
      const layerNodes = dag.nodes.filter((n) => n.layer === lid);
      if (layerNodes.length === 0) continue;
      // Prioritize highlighted nodes + bound-valve drivers + terminal metrics + qualitative risks so view stays crisp
      const prioritized = [...layerNodes].sort((a, b) => {
        const ah = highlightedIds.has(a.id) ? 0 : a.isDashedQualitative ? 1 : a.boundValveId ? 2 : 3;
        const bh = highlightedIds.has(b.id) ? 0 : b.isDashedQualitative ? 1 : b.boundValveId ? 2 : 3;
        return ah - bh || a.topologicalRank - b.topologicalRank;
      });
      columns.push({ layer: lid, nodes: prioritized.slice(0, 9) });
    }

    const colWidth = 178;
    const rowHeight = 46;
    const padX = 24;
    const padY = 44;
    const width = Math.max(820, padX * 2 + columns.length * colWidth);
    const maxRows = Math.max(4, ...columns.map((c) => c.nodes.length));
    const height = padY + maxRows * rowHeight + 28;

    const coords = new Map<string, { x: number; y: number; w: number; h: number; node: CausalDagNode }>();
    columns.forEach((col, ci) => {
      const cx = padX + ci * colWidth;
      col.nodes.forEach((node, ri) => {
        coords.set(node.id, {
          x: cx,
          y: padY + ri * rowHeight,
          w: 154,
          h: 34,
          node,
        });
      });
    });

    const visibleEdges = dag.edges.filter(
      (e) => coords.has(e.source) && coords.has(e.target) && e.source !== e.target,
    );

    return { columns, coords, visibleEdges, width, height, colWidth, padX };
  }, [dag, highlightedIds]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="causal-dag-view">
      {/* Filter Toolbar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: '10px 12px',
          backgroundColor: 'var(--subtle)',
          borderRadius: 'var(--radius-control)',
          border: '1px solid var(--border)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 600, fontSize: 12 }}>{t(lang, 'dag.source_valve')}</span>
          <select
            value={selectedValveId}
            onChange={(e) => {
              setSelectedValveId(e.target.value);
              setFocusedRowId(null);
            }}
            style={{
              height: 28,
              padding: '0 8px',
              borderRadius: 'var(--radius-control)',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--surface)',
              color: 'var(--ink)',
              fontSize: 12,
            }}
          >
            {valves.map((v) => (
              <option key={v.id} value={v.id}>
                [{v.group_label}] {v.label}
              </option>
            ))}
          </select>

          <ArrowRight size={14} strokeWidth={1.5} style={{ color: 'var(--ink-muted)' }} />

          <span style={{ fontWeight: 600, fontSize: 12 }}>{t(lang, 'dag.target_metric')}</span>
          <select
            value={targetNodeId}
            onChange={(e) => setTargetNodeId(e.target.value)}
            style={{
              height: 28,
              padding: '0 8px',
              borderRadius: 'var(--radius-control)',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--surface)',
              color: 'var(--ink)',
              fontSize: 12,
            }}
          >
            {targetOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="tabular-nums-mono" style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
          {t(lang, 'dag.ir_nodes')} {dag.nodes.length} · {t(lang, 'dag.edges')} {dag.edges.length} · {t(lang, 'dag.swing')}{' '}
          <strong style={{ color: 'var(--prussian)' }}>
            {topSubgraph && topSubgraph.paths[0]
              ? formatFiniteNumber(topSubgraph.paths[0].terminalSwingAbs, 2)
              : '0.00'}
          </strong>
        </div>
      </div>

      {/* Row Dependency Inspector Banner (A-08 Entry #3) */}
      {rowNeighbors && focusedRowId && (
        <div
          data-testid="row-dependency-inspector"
          style={{
            padding: '12px 14px',
            borderRadius: 'var(--radius-control)',
            border: '1px solid var(--prussian)',
            backgroundColor: 'color-mix(in srgb, var(--prussian-soft) 32%, var(--surface))',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ fontWeight: 700, fontSize: 13 }}>
              {t(lang, 'dag.row_inspector')}{nodeById.get(focusedRowId)?.label ?? focusedRowId}
              <span
                className="tabular-nums-mono"
                style={{ marginLeft: 8, fontSize: 11.5, color: 'var(--ink-secondary)' }}
              >
                ({focusedRowId})
              </span>
            </div>
            <button
              type="button"
              className="cmd-btn"
              style={{ height: 24, padding: '0 8px' }}
              onClick={() => setFocusedRowId(null)}
            >
              {t(lang, 'dag.close_focus')}
            </button>
          </div>

          {nodeById.get(focusedRowId)?.formulaSummary && (
            <div className="tabular-nums-mono" style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
              {t(lang, 'dag.compiled_formula')} {nodeById.get(focusedRowId)?.formulaSummary}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, fontSize: 12 }}>
            <div>
              <div style={{ fontWeight: 600, color: 'var(--ink-secondary)', marginBottom: 4 }}>
                {t(lang, 'dag.upstream')} ({rowNeighbors.directUpstream.length + rowNeighbors.laggedUpstream.length})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {rowNeighbors.directUpstream.map((uid) => (
                  <button
                    key={uid}
                    type="button"
                    className="cmd-btn"
                    style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                    onClick={() => setFocusedRowId(uid)}
                  >
                    {nodeById.get(uid)?.label ?? uid}
                  </button>
                ))}
                {rowNeighbors.laggedUpstream.map((uid) => (
                  <button
                    key={`lag-${uid}`}
                    type="button"
                    className="cmd-btn"
                    style={{ height: 22, padding: '0 6px', fontSize: 11, borderStyle: 'dashed' }}
                    onClick={() => setFocusedRowId(uid)}
                  >
                    lag({nodeById.get(uid)?.label ?? uid})
                  </button>
                ))}
                {rowNeighbors.directUpstream.length + rowNeighbors.laggedUpstream.length === 0 && (
                  <span style={{ color: 'var(--ink-muted)' }}>{t(lang, 'dag.leaf_source')}</span>
                )}
              </div>
            </div>

            <div>
              <div style={{ fontWeight: 600, color: 'var(--ink-secondary)', marginBottom: 4 }}>
                {t(lang, 'dag.downstream')} ({rowNeighbors.directDownstream.length + rowNeighbors.laggedDownstream.length})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {[...rowNeighbors.directDownstream, ...rowNeighbors.laggedDownstream]
                  .slice(0, 6)
                  .map((did) => (
                    <button
                      key={did}
                      type="button"
                      className="cmd-btn"
                      style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                      onClick={() => setFocusedRowId(did)}
                    >
                      {nodeById.get(did)?.label ?? did}
                    </button>
                  ))}
                {rowNeighbors.directDownstream.length + rowNeighbors.laggedDownstream.length === 0 && (
                  <span style={{ color: 'var(--ink-muted)' }}>{t(lang, 'dag.terminal_out')}</span>
                )}
              </div>
            </div>

            <div>
              <div style={{ fontWeight: 600, color: 'var(--prussian)', marginBottom: 4 }}>
                {t(lang, 'dag.source_valves')} ({rowNeighbors.transitiveUpstreamValveIds.length})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {rowNeighbors.transitiveUpstreamValveIds.slice(0, 6).map((vid) => {
                  const vSpec = valves.find((v) => v.id === vid);
                  return (
                    <button
                      key={vid}
                      type="button"
                      className="cmd-btn active"
                      style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                      onClick={() => {
                        setSelectedValveId(vid);
                        setRightSandboxCollapsed(false);
                      }}
                    >
                      <Sliders size={10} strokeWidth={1.5} />
                      <span>{vSpec?.label ?? vid}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Top-3 Impact Paths Summary */}
      {topSubgraph && topSubgraph.paths.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {topSubgraph.paths.map((p, idx) => (
            <div
              key={idx}
              style={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 6,
                padding: '6px 10px',
                borderRadius: 'var(--radius-control)',
                border: '1px solid var(--border)',
                backgroundColor: 'var(--surface)',
                fontSize: 12,
              }}
            >
              <span
                className="tabular-nums-mono"
                style={{
                  fontWeight: 700,
                  color: 'var(--prussian)',
                  padding: '1px 6px',
                  backgroundColor: 'var(--prussian-soft)',
                  borderRadius: 4,
                }}
              >
                Top {idx + 1}
              </span>
              {p.nodeIds.map((nid, ni) => (
                <React.Fragment key={nid}>
                  <button
                    type="button"
                    onClick={() => setFocusedRowId(nid)}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      padding: 0,
                      cursor: 'pointer',
                      fontWeight: ni === 0 || ni === p.nodeIds.length - 1 ? 700 : 500,
                      color: 'var(--ink)',
                    }}
                  >
                    {nodeById.get(nid)?.label ?? nid}
                  </button>
                  {ni < p.nodeIds.length - 1 && (
                    <ArrowRight size={12} strokeWidth={1.5} style={{ color: 'var(--prussian)' }} />
                  )}
                </React.Fragment>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Layered Topological SVG Swimlanes */}
      <div
        style={{
          overflowX: 'auto',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-control)',
          backgroundColor: 'var(--paper)',
        }}
      >
        <svg
          width={layout.width}
          height={layout.height}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          style={{ display: 'block' }}
        >
          <defs>
            <marker
              id="dag-arrow-active"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--prussian)" />
            </marker>
            <marker
              id="dag-arrow-muted"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--border-strong)" />
            </marker>
          </defs>

          {/* Swimlane Headers */}
          {layout.columns.map((col, ci) => {
            const x = layout.padX + ci * layout.colWidth;
            return (
              <g key={col.layer}>
                <text
                  x={x + 4}
                  y={24}
                  fill="var(--ink-secondary)"
                  fontSize={12}
                  fontWeight={700}
                >
                  {layerTitleMap[col.layer]}
                </text>
                <line
                  x1={x}
                  y1={32}
                  x2={x + 154}
                  y2={32}
                  stroke="var(--border-strong)"
                  strokeWidth={1}
                />
              </g>
            );
          })}

          {/* Directed Causal Edges */}
          {layout.visibleEdges.map((e, ei) => {
            const src = layout.coords.get(e.source)!;
            const dst = layout.coords.get(e.target)!;
            const isHi = highlightedEdgeKeys.has(`${e.source}->${e.target}`);
            const x1 = src.x + src.w;
            const y1 = src.y + src.h / 2;
            const x2 = dst.x;
            const y2 = dst.y + dst.h / 2;
            const mx = (x1 + x2) / 2;
            const pathD =
              x2 >= x1
                ? `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`
                : `M ${src.x + src.w / 2} ${src.y + src.h} Q ${(x1 + x2) / 2} ${Math.max(y1, y2) + 28}, ${dst.x + dst.w / 2} ${dst.y}`;
            return (
              <path
                key={ei}
                d={pathD}
                fill="none"
                stroke={
                  isHi
                    ? 'var(--prussian)'
                    : e.kind === 'qualitative'
                      ? 'var(--ochre)'
                      : 'var(--border-strong)'
                }
                strokeWidth={isHi ? 2 : 1}
                strokeDasharray={
                  e.kind === 'lagged' ? '5 3' : e.kind === 'qualitative' ? '3 3' : undefined
                }
                opacity={isHi ? 1 : 0.45}
                markerEnd={isHi ? 'url(#dag-arrow-active)' : 'url(#dag-arrow-muted)'}
              />
            );
          })}

          {/* Nodes */}
          {Array.from(layout.coords.values()).map(({ x, y, w, h, node }) => {
            const isHi = highlightedIds.has(node.id) || focusedRowId === node.id;
            const isQual = node.isDashedQualitative;
            const shortLabel =
              node.label.length > 12 ? `${node.label.slice(0, 12)}…` : node.label;
            return (
              <g
                key={node.id}
                transform={`translate(${x}, ${y})`}
                style={{ cursor: 'pointer' }}
                onClick={() => setFocusedRowId(node.id)}
              >
                <rect
                  width={w}
                  height={h}
                  rx={4}
                  fill={
                    isHi
                      ? 'var(--prussian-soft)'
                      : isQual
                        ? 'var(--ochre-soft)'
                        : 'var(--surface)'
                  }
                  stroke={
                    isHi
                      ? 'var(--prussian)'
                      : isQual
                        ? 'var(--ochre)'
                        : 'var(--border-strong)'
                  }
                  strokeWidth={isHi ? 1.75 : 1}
                  strokeDasharray={isQual ? '4 2' : undefined}
                />
                <text
                  x={8}
                  y={21}
                  fill={isHi ? 'var(--prussian)' : 'var(--ink)'}
                  fontSize={11.5}
                  fontWeight={isHi ? 700 : 500}
                >
                  {shortLabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};

export const CausalDagModal: React.FC = () => {
  const causalModal = useWorkbenchStore((s) => s.causalModal);
  const lang = useWorkbenchStore((s) => s.lang);
  const closeCausalModal = useWorkbenchStore((s) => s.closeCausalModal);

  if (!causalModal.open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      data-testid="causal-dag-modal"
      onClick={closeCausalModal}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.36)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        zIndex: 140,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(1080px, 94vw)',
          maxHeight: '88vh',
          overflowY: 'auto',
          backgroundColor: 'var(--surface)',
          border: '1px solid var(--border-strong)',
          borderRadius: 'var(--radius-card)',
          boxShadow: 'var(--shadow-float)',
          padding: '16px 20px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingBottom: 12,
            marginBottom: 14,
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <GitBranch size={16} strokeWidth={1.5} style={{ color: 'var(--prussian)' }} />
            <span style={{ fontWeight: 700, fontSize: 15, fontFamily: 'var(--font-heading)' }}>
              {t(lang, 'dag.modal_title')}
            </span>
          </div>
          <button type="button" className="cmd-btn" onClick={closeCausalModal}>
            <X size={14} strokeWidth={1.5} />
            <span>{t(lang, 'dag.close')}</span>
          </button>
        </div>

        <CausalDagExplorerView
          initialValveId={causalModal.valveId}
          initialTargetId={causalModal.targetNodeId}
          inspectRowNodeId={causalModal.inspectRowNodeId}
        />
      </div>
    </div>,
    document.body,
  );
};
