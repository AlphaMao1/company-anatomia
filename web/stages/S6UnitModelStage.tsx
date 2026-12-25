import React, { useLayoutEffect, useMemo } from 'react';
import { ArrowLeft, Box, Layers } from 'lucide-react';
import { useWorkbenchStore } from '../store/useWorkbenchStore.js';
import { evaluateSceneDslExpression } from '../lib/sceneDslEvaluator.js';
import {
  formatFiniteNumber,
  formatTaggedCellText,
} from '../lib/formatters.js';
import { ExplodedCutawayEngine } from '../scene25d/ExplodedCutawayEngine.js';
import {
  S6_BOM_LEDGER_WIDTH_PX,
  S6_GRID_GAP_PX,
  S6_STAGE_GAP_PX,
  S6_STAGE_PAD_TOP_PX,
  S6_STAGE_PAD_X_PX,
  S6_TOOLBAR_HEIGHT_PX,
} from '../../src/stage2/s5Anchors.js';
import { AnatomyPlateCard, PlateLedgerRow } from '../components/common/AnatomyPlateCard.js';
import { CellStateBadge } from '../components/common/EvidenceBadge.js';
import {
  formatS6PartCostLabel,
  resolveS6CapsuleUnitSuffix,
  S6UnitCostSuffix,
} from '../../src/stage2/s6UnitFormat.js';

export { formatS6PartCostLabel, resolveS6CapsuleUnitSuffix };
export type { S6UnitCostSuffix };

function measureVisualUnits(text: string): number {
  let u = 0;
  for (let i = 0; i < text.length; i++) {
    u += text.charCodeAt(i) > 0x2e80 ? 1.0 : 0.56;
  }
  return u;
}

function formatCapsuleTabLabel(
  cap: { readonly title: string; readonly tab_label?: string },
  totalCapsules: number,
): string {
  if (cap.tab_label && cap.tab_label.trim().length > 0) {
    return cap.tab_label.trim();
  }
  const cleaned = cap.title
    .replace(/\s*2\.5D\s*(?:轴测)?(?:爆炸)?剖面$/i, '')
    .replace(/\s*(?:物理与价值链)?(?:分层)?(?:轴测)?(?:爆炸)?剖面$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  const maxUnits = totalCapsules >= 4 ? 9.4 : totalCapsules === 3 ? 13.0 : 19.5;
  if (measureVisualUnits(cleaned) <= maxUnits) {
    return cleaned;
  }

  // Prefer keeping the first semantic clause before "/" or "vs" when it fits cleanly
  const primaryClause = cleaned.split(/\s*(?:\/|vs)\s*/i)[0]?.trim() ?? '';
  if (
    primaryClause.length > 0 &&
    measureVisualUnits(primaryClause) >= 4.0 &&
    measureVisualUnits(primaryClause) <= maxUnits
  ) {
    return primaryClause;
  }

  // Token-aware trim so ASCII words/numbers (e.g. "Starlink", "100MW") are never split mid-token
  const tokens = cleaned.match(/[A-Za-z0-9./+\-]+|\s+|./gu) ?? [];
  let acc = '';
  let accUnits = 0;
  for (const tk of tokens) {
    const tu = measureVisualUnits(tk);
    if (accUnits + tu > maxUnits) {
      break;
    }
    acc += tk;
    accUnits += tu;
  }
  return acc.trim() || cleaned.slice(0, 10);
}

function formatS6SummaryMetricTitle(
  nodeLabel: string | undefined,
  unitDisplay: string | undefined,
  fallbackProp: string,
): string {
  const unitClean = (unitDisplay ?? '').trim();
  if (!nodeLabel) {
    return unitClean || fallbackProp;
  }
  if (!unitClean) {
    return nodeLabel;
  }
  const trailingParen = /[（(]([^（）()]+)[）)]\s*$/.exec(nodeLabel);
  if (trailingParen) {
    const existing = trailingParen[1]!.trim();
    const chosen =
      existing === unitClean || existing.includes(unitClean)
        ? existing
        : unitClean;
    return nodeLabel.replace(/\s*[（(][^（）()]+[）)]\s*$/, ` (${chosen})`);
  }
  return `${nodeLabel} (${unitClean})`;
}

export const S6UnitModelStage: React.FC = () => {
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const evaluation = useWorkbenchStore((s) => s.evaluation);
  const activePeriodId = useWorkbenchStore((s) => s.activePeriodId);
  const theme = useWorkbenchStore((s) => s.theme);
  const lang = useWorkbenchStore((s) => s.lang);
  const activeCapsuleId = useWorkbenchStore((s) => s.activeCapsuleId);
  const selectedPartId = useWorkbenchStore((s) => s.selectedPartId);
  const hoveredPartId = useWorkbenchStore((s) => s.hoveredPartId);
  const explodeRatio = useWorkbenchStore((s) => s.explodeRatio);
  const matchCutMetrics = useWorkbenchStore((s) => s.diagnostics.matchCutMetrics);

  const setActiveCapsuleId = useWorkbenchStore((s) => s.setActiveCapsuleId);
  const setSelectedPartId = useWorkbenchStore((s) => s.setSelectedPartId);
  const setHoveredPartId = useWorkbenchStore((s) => s.setHoveredPartId);
  const setExplodeRatio = useWorkbenchStore((s) => s.setExplodeRatio);
  const escapeBack = useWorkbenchStore((s) => s.escapeBack);

  // Guarantee S6 opens cleanly at scrollTop === 0 so capsule tabs & explode slider are 100% visible (MAJ-5)
  useLayoutEffect(() => {
    if (typeof document !== 'undefined') {
      const scrollEl = document.querySelector('[data-testid="center-stage-scroll"]');
      if (scrollEl && scrollEl.scrollTop !== 0) {
        scrollEl.scrollTop = 0;
      }
    }
  }, [activeCapsuleId]);

  const meta = compiledPack.pack.meta;
  const s6 = compiledPack.pack.scene.s6_unit_economics;
  const s2Entities = compiledPack.pack.scene.s2_value_chain.entities;
  const scale = compiledPack.pack.model.accounting.monetary_scale;

  const capsule =
    s6.capsules.find((c) => c.capsule_id === activeCapsuleId) ?? s6.capsules[0]!;

  const entityNameById = useMemo(
    () => new Map(s2Entities.map((e) => [e.id, e.name])),
    [s2Entities],
  );

  // Evaluate summary metrics (e.g. F9 full cost/margin, store payback months including explicit "永不回本" badge!)
  const summaryEvaluated = useMemo(() => {
    return capsule.summary_metrics.map((m) => {
      const res = evaluateSceneDslExpression(
        m.dsl_expression,
        evaluation.modelEval,
        meta.calendar,
        activePeriodId,
        { unitDisplay: m.unit_display, packMonetaryScale: scale },
      );
      return { metric: m, cell: res.cell, value: res.value };
    });
  }, [capsule.summary_metrics, evaluation.modelEval, meta.calendar, activePeriodId, scale]);

  const unitSuffix = useMemo(
    () =>
      resolveS6CapsuleUnitSuffix(
        capsule,
        meta.reporting_currency,
        capsule.cost_display_unit,
      ),
    [capsule, meta.reporting_currency],
  );

  // Evaluate per-part BOM costs via whitelisted DSL using explicit capsule/part cost_display_unit (MIN-5)
  const partsEvaluated = useMemo(() => {
    const capsuleUnitHint = capsule.cost_display_unit ?? capsule.summary_metrics[0]?.unit_display;
    const raw = capsule.parts.map((part) => {
      const partUnitHint = part.cost_unit_display ?? capsuleUnitHint;
      const res = evaluateSceneDslExpression(
        part.bom_cost_dsl_expression,
        evaluation.modelEval,
        meta.calendar,
        activePeriodId,
        { unitDisplay: partUnitHint, packMonetaryScale: scale },
      );
      return {
        part,
        cell: res.cell,
        costVal: res.value ?? 0,
      };
    });
    const totalBom = Math.max(
      1e-9,
      raw.reduce((acc, p) => acc + Math.max(0, p.costVal), 0),
    );
    return raw.map((item) => ({
      ...item,
      sharePct: (Math.max(0, item.costVal) / totalBom) * 100,
    }));
  }, [capsule, evaluation.modelEval, meta.calendar, activePeriodId, scale]);

  const partCostLabelsById = useMemo(() => {
    const rec: Record<string, string> = {};
    for (const p of partsEvaluated) {
      const suffix = p.part.cost_unit_display
        ? resolveS6CapsuleUnitSuffix(capsule, meta.reporting_currency, p.part.cost_unit_display)
        : unitSuffix;
      rec[p.part.part_id] = formatS6PartCostLabel(p.costVal, suffix);
    }
    return rec;
  }, [partsEvaluated, capsule, meta.reporting_currency, unitSuffix]);

  const plateRows: PlateLedgerRow[] = useMemo(() => {
    return partsEvaluated.map((item) => ({
      id: item.part.part_id,
      label: item.part.label,
      formula: item.part.bom_cost_dsl_expression,
      formattedValue: partCostLabelsById[item.part.part_id] ?? '—',
      benchmarkOrShare:
        lang === 'en'
          ? `BOM Share ${formatFiniteNumber(item.sharePct, 1)}% · ${item.part.reusable_tag}`
          : `BOM 占比 ${formatFiniteNumber(item.sharePct, 1)}% · ${item.part.reusable_tag}`,
      tag: 'modeled',
      sourceId: meta.sources[0]!.source_id,
      cell: item.cell,
    }));
  }, [partsEvaluated, partCostLabelsById, meta.sources, lang]);

  return (
    <div
      className="below-fold-plates"
      data-testid="stage-S6"
      style={{
        padding: `${S6_STAGE_PAD_TOP_PX}px ${S6_STAGE_PAD_X_PX}px 36px`,
        gap: S6_STAGE_GAP_PX,
      }}
    >
      {/* Top Capsule Selector Bar + Explode 0%..100% Slider + Esc Back (fixed 44px single row for exact screen-pixel Match-Cut, B1) */}
      <div
        data-testid="s6-toolbar"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'nowrap',
          height: S6_TOOLBAR_HEIGHT_PX,
          minHeight: S6_TOOLBAR_HEIGHT_PX,
          boxSizing: 'border-box',
          gap: 8,
          padding: '0 12px',
          backgroundColor: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-card)',
          overflowX: 'auto',
          overflowY: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            flexWrap: 'nowrap',
            minWidth: 0,
            flexShrink: 1,
          }}
        >
          <button
            type="button"
            className="cmd-btn"
            data-testid="s6-esc-back-btn"
            onClick={escapeBack}
            title={lang === 'en' ? 'Press Esc to step back one spatial layer' : '按 Esc 退回上一空间层级'}
            style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
          >
            <ArrowLeft size={13} strokeWidth={1.5} />
            <span>{lang === 'en' ? 'Esc Back' : 'Esc 返回'}</span>
          </button>

          {s6.capsules.map((cap) => {
            const active = cap.capsule_id === capsule.capsule_id;
            return (
              <button
                key={cap.capsule_id}
                type="button"
                data-testid={`s6-capsule-tab-${cap.capsule_id}`}
                className={`cmd-btn ${active ? 'active' : ''}`}
                onClick={() => setActiveCapsuleId(cap.capsule_id)}
                title={cap.title}
                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
              >
                <Layers size={13} strokeWidth={1.5} />
                <span>{formatCapsuleTabLabel(cap, s6.capsules.length)}</span>
              </button>
            );
          })}
        </div>

        {/* Smooth 0% -> 100% Isometric Explode Slider */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <span
            style={{
              fontSize: 11.5,
              fontWeight: 600,
              color: 'var(--ink-secondary)',
              whiteSpace: 'nowrap',
            }}
          >
            {lang === 'en' ? 'Explode' : '爆炸拆解'}
          </span>
          <input
            type="range"
            data-testid="explode-slider"
            min={0}
            max={100}
            step={1}
            value={Math.round(explodeRatio * 100)}
            onChange={(e) => setExplodeRatio(Number(e.target.value) / 100)}
            style={{ width: 108, accentColor: 'var(--prussian)', cursor: 'pointer' }}
            aria-label={lang === 'en' ? 'Isometric explode ratio slider' : '轴测爆炸拆解度滑块'}
          />
          <span
            className="tabular-nums-mono"
            style={{ fontWeight: 700, fontSize: 12, width: 36, color: 'var(--prussian)' }}
          >
            {Math.round(explodeRatio * 100)}%
          </span>
        </div>
      </div>

      {/* Main Split Workspace: Left/Center >= 360px 2.5D Cutaway Canvas + Right 324px BOM Ledger */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `minmax(360px, 1fr) ${S6_BOM_LEDGER_WIDTH_PX}px`,
          gap: S6_GRID_GAP_PX,
          alignItems: 'start',
        }}
      >
        <ExplodedCutawayEngine
          capsule={capsule}
          theme={theme}
          lang={lang}
          explodeRatio={explodeRatio}
          selectedPartId={selectedPartId}
          hoveredPartId={hoveredPartId}
          partCostLabelsById={partCostLabelsById}
          onHoverPart={setHoveredPartId}
          onSelectPart={setSelectedPartId}
        />

        {/* Right Resident Unit BOM Cost & Payback Ledger */}
        <div
          data-testid="s6-bom-ledger"
          style={{
            backgroundColor: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-card)',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div>
            <div style={{ fontWeight: 700, fontSize: 14, fontFamily: 'var(--font-heading)' }}>
              {capsule.title}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 2 }}>
              {capsule.subtitle}
            </div>
          </div>

          {/* Summary Unit Economics Metrics */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: 8,
            }}
          >
            {summaryEvaluated.map(({ metric, cell }) => {
              const formatted = formatTaggedCellText(cell, { decimals: 2, lang });
              const nodeLabel = compiledPack.pack.allNodes.get(metric.dsl_expression)?.label;
              const shortTitle = formatS6SummaryMetricTitle(
                nodeLabel,
                metric.unit_display,
                metric.visual_prop,
              );
              return (
                <div
                  key={metric.visual_prop}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-control)',
                    backgroundColor: 'var(--paper)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      lineHeight: 1.28,
                      color: 'var(--ink-muted)',
                      whiteSpace: 'normal',
                      overflowWrap: 'anywhere',
                    }}
                    title={shortTitle}
                  >
                    {shortTitle}
                  </div>
                  <div
                    className="tabular-nums-mono"
                    style={{
                      fontSize: 16,
                      fontWeight: 700,
                      color: formatted.isNonNumeric ? 'var(--danger)' : 'var(--prussian)',
                      marginTop: 2,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                  >
                    {cell.status !== 'ok' ? (
                      <CellStateBadge cell={cell} />
                    ) : (
                      <span>{formatted.text}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Interactive Part-by-Part BOM Breakdown (Bidirectional Hover/Click Sync with 2.5D Canvas) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            {partsEvaluated.map(({ part, costVal, sharePct }) => {
              const isFocus =
                hoveredPartId === part.part_id || selectedPartId === part.part_id;
              const suppliers = part.supplier_entity_ids
                .map((id) => entityNameById.get(id) ?? id)
                .join(' · ');

              return (
                <div
                  key={part.part_id}
                  data-testid={`s6-bom-part-${part.part_id}`}
                  onMouseEnter={() => setHoveredPartId(part.part_id)}
                  onMouseLeave={() => setHoveredPartId(null)}
                  onClick={() =>
                    setSelectedPartId(selectedPartId === part.part_id ? null : part.part_id)
                  }
                  style={{
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-control)',
                    border: `1px solid ${isFocus ? 'var(--prussian)' : 'var(--border)'}`,
                    backgroundColor: isFocus ? 'var(--prussian-soft)' : 'var(--paper)',
                    cursor: 'pointer',
                    transition: 'all 120ms ease',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                    }}
                  >
                    <span style={{ fontWeight: 700, fontSize: 12 }}>{part.label}</span>
                    <span
                      className="tabular-nums-mono"
                      style={{ fontWeight: 700, fontSize: 12.5, color: 'var(--prussian)', flexShrink: 0 }}
                    >
                      {partCostLabelsById[part.part_id] ?? formatFiniteNumber(costVal, 2)}
                    </span>
                  </div>

                  <div
                    className="tabular-nums-mono"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: 10.5,
                      color: 'var(--ink-secondary)',
                      marginTop: 4,
                    }}
                  >
                    <span>
                      {lang === 'en' ? 'Share' : '占比'} {formatFiniteNumber(sharePct, 1)}% ·{' '}
                      {part.reusable_tag === 'reusable'
                        ? lang === 'en'
                          ? 'Reusable Amort.'
                          : '可复用摊销'
                        : part.reusable_tag === 'expendable'
                          ? lang === 'en'
                            ? 'Expendable'
                            : '单次消耗'
                          : part.reusable_tag === 'capex'
                            ? lang === 'en'
                              ? 'CapEx'
                              : '资本化投入'
                            : lang === 'en'
                              ? 'Recurring'
                              : '持续运营'}
                    </span>
                    {!part.outline && (
                      <span>{lang === 'en' ? 'Outline-Free Micro Part' : '细件免吞描边'}</span>
                    )}
                  </div>

                  {suppliers && (
                    <div
                      style={{
                        fontSize: 10.5,
                        lineHeight: 1.3,
                        color: 'var(--ink-muted)',
                        marginTop: 3,
                        whiteSpace: 'normal',
                        overflowWrap: 'anywhere',
                      }}
                      title={suppliers}
                    >
                      {lang === 'en' ? 'Suppliers: ' : '供应节点: '}
                      {suppliers}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Match-Cut A-20 Registration Precision & .glb Upgrade Slot Footer */}
          <div
            className="tabular-nums-mono"
            style={{
              paddingTop: 8,
              borderTop: '1px solid var(--border)',
              fontSize: 10.5,
              color: 'var(--ink-muted)',
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
            }}
          >
            {matchCutMetrics && (
              <div>
                {lang === 'en'
                  ? `Match-Cut Pose Error: Axis ${matchCutMetrics.principalAxisErrorDeg}° (≤2°) · Center ${(matchCutMetrics.centerOffsetRatioOfDiag * 100).toFixed(2)}% (≤2%) · Scale ${matchCutMetrics.sizeScaleErrorPct.toFixed(2)}% (±5%)`
                  : `Match-Cut 配准误差: 主轴 ${matchCutMetrics.principalAxisErrorDeg}° (≤2°) · 中心 ${(matchCutMetrics.centerOffsetRatioOfDiag * 100).toFixed(2)}% (≤2%) · 尺寸 ${matchCutMetrics.sizeScaleErrorPct.toFixed(2)}% (±5%)`}
              </div>
            )}
            {capsule.glb_upgrade_slot && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--prussian)' }}>
                <Box size={11} strokeWidth={1.5} />
                <span>
                  {lang === 'en'
                    ? `Flagship 3D .glb Upgrade Slot: ${capsule.glb_upgrade_slot}`
                    : `旗舰真 3D 升级槽位已预留: ${capsule.glb_upgrade_slot}`}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Below-the-fold AnatomyPlateCard Formula & Provenance Table */}
      <AnatomyPlateCard
        plateId="s6-unit-bom-table"
        title={
          lang === 'en'
            ? `${capsule.title} — Part-Level BOM Formulas & Supplier Provenance`
            : `${capsule.title} — 零件级 BOM 耦合公式与供应商溯源明细`
        }
        primaryTag="modeled"
        primarySourceId={meta.sources[0]?.source_id}
        tableRows={plateRows}
      >
        <div style={{ overflowX: 'auto' }}>
          <table className="ledger-table">
            <thead>
              <tr>
                <th>{lang === 'en' ? 'Part ID' : '总成部件 ID'}</th>
                <th>{lang === 'en' ? 'Physical Component' : '物理组件名称'}</th>
                <th>{lang === 'en' ? 'Whitelisted DSL Cost Formula' : '白名单 DSL 成本公式'}</th>
                <th className="num">{lang === 'en' ? 'Unit Cost' : '当前单件成本'}</th>
                <th className="num">{lang === 'en' ? 'BOM Share' : 'BOM 占比'}</th>
              </tr>
            </thead>
            <tbody>
              {partsEvaluated.map(({ part, sharePct }) => (
                <tr
                  key={part.part_id}
                  className="clickable-row"
                  onClick={() =>
                    setSelectedPartId(selectedPartId === part.part_id ? null : part.part_id)
                  }
                >
                  <td className="tabular-nums-mono">{part.part_id}</td>
                  <td style={{ fontWeight: 600 }}>{part.label}</td>
                  <td className="tabular-nums-mono" style={{ fontSize: 11.5 }}>
                    {part.bom_cost_dsl_expression}
                  </td>
                  <td className="num tabular-nums-mono" style={{ fontWeight: 700 }}>
                    {partCostLabelsById[part.part_id]}
                  </td>
                  <td className="num tabular-nums-mono">{formatFiniteNumber(sharePct, 1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </AnatomyPlateCard>
    </div>
  );
};
