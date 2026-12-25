import React, { useMemo } from 'react';
import { scaleLinear } from 'd3-scale';
import { useWorkbenchStore } from '../store/useWorkbenchStore.js';
import { evaluateSceneDslExpression } from '../lib/sceneDslEvaluator.js';
import { formatFiniteNumber, formatMoneyInScale } from '../lib/formatters.js';
import { AnatomyPlateCard, PlateLedgerRow } from '../components/common/AnatomyPlateCard.js';
import { t, UiLang } from '../i18n/uiStrings.js';

export const S2ValueChainStage: React.FC = () => {
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const evaluation = useWorkbenchStore((s) => s.evaluation);
  const activePeriodId = useWorkbenchStore((s) => s.activePeriodId);
  const lang = useWorkbenchStore((s) => s.lang);

  const meta = compiledPack.pack.meta;
  const s2 = compiledPack.pack.scene.s2_value_chain;
  const mc = s2.margin_capture_comparison;
  const outCostCell = mc.outsourced_unit_cost;
  const outVal = outCostCell.value ?? 0;

  const integratedEval = useMemo(
    () =>
      evaluateSceneDslExpression(
        mc.integrated_cost_dsl_expression,
        evaluation.modelEval,
        meta.calendar,
        activePeriodId,
        { packMonetaryScale: outCostCell.scale },
      ),
    [mc.integrated_cost_dsl_expression, evaluation.modelEval, meta.calendar, activePeriodId, outCostCell.scale],
  );

  const intVal = integratedEval.value ?? 0;
  const savingPct = outVal > 1e-9 ? ((outVal - intVal) / outVal) * 100 : 0;

  const upCount = s2.entities.filter((e) => e.stage === 'upstream').length;
  const downCount = s2.entities.filter((e) => e.stage === 'downstream').length;

  const marginRows: PlateLedgerRow[] = [
    {
      id: 'outsourced_benchmark',
      label: mc.outsourced_benchmark_label,
      formula: t(lang, 's2.outsourced_formula'),
      formattedValue: formatMoneyInScale(outVal, outCostCell.scale, outCostCell.currency, 2, false, lang),
      benchmarkOrShare: t(lang, 's2.outsourced_share'),
      tag: outCostCell.tag,
      sourceId: outCostCell.source_id,
    },
    {
      id: 'vertical_integrated',
      label: mc.integrated_company_label,
      formula: mc.integrated_cost_dsl_expression,
      formattedValue: formatMoneyInScale(intVal, outCostCell.scale, outCostCell.currency, 2, false, lang),
      benchmarkOrShare: `${t(lang, 's2.saving_prefix')} ${formatFiniteNumber(savingPct, 1)}% ${t(lang, 's2.saving_suffix')}`,
      tag: 'modeled',
      sourceId: outCostCell.source_id,
      cell: integratedEval.cell,
      inspectNodeId: compiledPack.pack.allNodes.has(mc.integrated_cost_dsl_expression)
        ? mc.integrated_cost_dsl_expression
        : undefined,
    },
  ];

  const entityRows: PlateLedgerRow[] = useMemo(
    () =>
      s2.entities.map((ent) => ({
        id: ent.id,
        label: ent.ticker_or_code ? `${ent.name} (${ent.ticker_or_code})` : ent.name,
        formula: `${ent.stage} · ${ent.country_or_region}`,
        formattedValue: ent.role_summary,
        benchmarkOrShare: `${ent.contract_or_share_detail} (${t(lang, 's2.confidence')} ${Math.round(ent.evidence_confidence.score * 100)}%)`,
        tag: ent.evidence_confidence.level === 'verified' ? 'official' : 'industry',
        sourceId: ent.evidence_confidence.source_refs[0] ?? meta.sources[0]!.source_id,
      })),
    [s2.entities, meta.sources, lang],
  );

  return (
    <div data-testid="stage-S2">
      {/* Above-the-fold 520px Transparent Hero Spacer (FT Isometric 3D + 1px Leader Lines underneath) */}
      <div className="hero-stage-shell" style={{ background: 'transparent' }}>
        <div className="hero-kpis-overlay">
          <div className="hero-kpi-buoy">
            <div className="hero-kpi-label">{t(lang, 's2.kpi_upstream')}</div>
            <div className="hero-kpi-value tabular-nums-mono">
              <span style={{ whiteSpace: 'nowrap' }}>{upCount} {t(lang, 's2.kpi_entities_suffix')}</span>
            </div>
          </div>
          <div className="hero-kpi-buoy">
            <div className="hero-kpi-label">{t(lang, 's2.kpi_outsourced')}</div>
            <div className="hero-kpi-value tabular-nums-mono">
              {formatMoneyInScale(outVal, outCostCell.scale, outCostCell.currency, 2, false, lang)}
            </div>
          </div>
          <div className="hero-kpi-buoy">
            <div className="hero-kpi-label">{t(lang, 's2.kpi_integrated')} ({activePeriodId})</div>
            <div className="hero-kpi-value tabular-nums-mono" style={{ color: 'var(--prussian)' }}>
              {formatMoneyInScale(intVal, outCostCell.scale, outCostCell.currency, 2, false, lang)}
            </div>
          </div>
          <div className="hero-kpi-buoy">
            <div className="hero-kpi-label">{t(lang, 's2.kpi_saving_down')}</div>
            <div className="hero-kpi-value tabular-nums-mono" style={{ color: 'var(--verdigris)' }}>
              <span style={{ whiteSpace: 'nowrap' }}>−{formatFiniteNumber(savingPct, 1)}%</span>
              {' · '}
              <span style={{ whiteSpace: 'nowrap' }}>{downCount} {t(lang, 's2.kpi_down_suffix')}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Below-the-fold Margin Capture Contrast Chart & Dual-Axis Entity Graph Table */}
      <div className="below-fold-plates">
        <AnatomyPlateCard
          plateId="s2-margin-capture"
          title={mc.title}
          primaryTag={outCostCell.tag}
          primarySourceId={outCostCell.source_id}
          tableRows={marginRows}
        >
          <MarginCaptureBarSvg
            outsourcedLabel={mc.outsourced_benchmark_label}
            outsourcedVal={outVal}
            integratedLabel={mc.integrated_company_label}
            integratedVal={intVal}
            scale={outCostCell.scale}
            currency={outCostCell.currency}
            summary={mc.cost_saving_summary}
            lang={lang}
          />
        </AnatomyPlateCard>

        <AnatomyPlateCard
          plateId="s2-entity-graph"
          title={t(lang, 's2.graph_title')}
          primaryTag="official"
          primarySourceId={meta.sources[0]?.source_id}
          tableRows={entityRows}
        >
          <div style={{ overflowX: 'auto' }}>
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>{t(lang, 's2.col_stage')}</th>
                  <th>{t(lang, 's2.col_entity')}</th>
                  <th>{t(lang, 's2.col_region')}</th>
                  <th>{t(lang, 's2.col_role')}</th>
                  <th>{t(lang, 's2.col_contract')}</th>
                </tr>
              </thead>
              <tbody>
                {s2.entities.map((ent) => (
                  <tr key={ent.id}>
                    <td style={{ fontWeight: 600 }}>
                      {ent.stage === 'upstream'
                        ? t(lang, 's2.stage_upstream')
                        : ent.stage === 'midstream_core'
                          ? t(lang, 's2.stage_midstream')
                          : t(lang, 's2.stage_downstream')}
                    </td>
                    <td style={{ fontWeight: 700 }}>
                      {ent.name}{' '}
                      {ent.ticker_or_code && (
                        <span className="tabular-nums-mono" style={{ color: 'var(--prussian)' }}>
                          ({ent.ticker_or_code})
                        </span>
                      )}
                    </td>
                    <td>{ent.country_or_region}</td>
                    <td>{ent.role_summary}</td>
                    <td>
                      <span>{ent.contract_or_share_detail}</span>{' '}
                      <span
                        className="tabular-nums-mono"
                        style={{
                          padding: '1px 6px',
                          borderRadius: 4,
                          backgroundColor: 'var(--prussian-soft)',
                          color: 'var(--prussian)',
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        {ent.evidence_confidence.level.toUpperCase()}{' '}
                        {Math.round(ent.evidence_confidence.score * 100)}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AnatomyPlateCard>
      </div>
    </div>
  );
};

const MarginCaptureBarSvg: React.FC<{
  readonly outsourcedLabel: string;
  readonly outsourcedVal: number;
  readonly integratedLabel: string;
  readonly integratedVal: number;
  readonly scale: number;
  readonly currency: string | null;
  readonly summary: string;
  readonly lang: UiLang;
}> = ({
  outsourcedLabel,
  outsourcedVal,
  integratedLabel,
  integratedVal,
  scale,
  currency,
  summary,
  lang,
}) => {
  const w = 880;
  const h = 236;
  const padLeft = 72;
  const padBottom = 60; // >= 36px per design-system rule, 2-line axis labels + conclusion
  const padTop = 24;

  const splitTwoLines = (label: string): readonly [string, string | null] => {
    const parenIdx = label.indexOf('（');
    if (parenIdx > 0 && parenIdx < label.length - 1) {
      return [label.slice(0, parenIdx).trim(), label.slice(parenIdx).trim()];
    }
    if (label.length <= 20) return [label, null];
    return [label.slice(0, 20), label.slice(20)];
  };
  const [outLine1, outLine2] = splitTwoLines(outsourcedLabel);
  const [intLine1, intLine2] = splitTwoLines(integratedLabel);
  const plotH = h - padTop - padBottom;
  const maxY = Math.max(1, outsourcedVal, integratedVal) * 1.18;
  const yScale = scaleLinear().domain([0, maxY]).range([padTop + plotH, padTop]);
  const ticks = yScale.ticks(4);

  const b1X = 160;
  const b2X = 480;
  const barW = 140;
  const yZero = yScale(0);
  const yOut = yScale(Math.max(0, outsourcedVal));
  const yInt = yScale(Math.max(0, integratedVal));

  return (
    <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: 'block' }}>
      <defs>
        <pattern
          id="s2-markup-hatch"
          width="7"
          height="7"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <line x1="0" y1="0" x2="0" y2="7" stroke="var(--danger)" strokeWidth="1.4" />
        </pattern>
      </defs>

      {/* Y-Axis Ruler & Horizontal Dashed Grid */}
      {ticks.map((tk) => {
        const y = yScale(tk);
        return (
          <g key={tk}>
            <line
              x1={padLeft}
              y1={y}
              x2={w - 36}
              y2={y}
              stroke={tk === 0 ? 'var(--ink)' : 'var(--border)'}
              strokeDasharray={tk === 0 ? undefined : '4 3'}
              strokeWidth={tk === 0 ? 1.3 : 1}
            />
            <text
              x={padLeft - 8}
              y={y + 4}
              textAnchor="end"
              fill="var(--ink-muted)"
              fontSize={11}
              className="tabular-nums-mono"
            >
              {formatFiniteNumber(tk, tk >= 10 ? 0 : 2)}
            </text>
          </g>
        );
      })}

      {/* Outsourced Benchmark Bar (with hatched double-margin markup) */}
      <rect
        x={b1X}
        y={yOut}
        width={barW}
        height={Math.max(2, yZero - yOut)}
        fill="var(--danger-soft)"
        stroke="var(--danger)"
        strokeWidth={1.3}
      />
      <rect
        x={b1X}
        y={yOut}
        width={barW}
        height={Math.max(0, yInt - yOut)}
        fill="url(#s2-markup-hatch)"
      />
      <text
        x={b1X + barW / 2}
        y={yOut - 7}
        textAnchor="middle"
        fill="var(--danger)"
        fontSize={13}
        fontWeight={700}
        className="tabular-nums-mono"
      >
        {formatMoneyInScale(outsourcedVal, scale, currency, 2, false, lang)}
      </text>
      <text x={b1X + barW / 2} y={yZero + 18} textAnchor="middle" fill="var(--ink)" fontSize={12} fontWeight={600}>
        {outLine1}
      </text>
      {outLine2 && (
        <text x={b1X + barW / 2} y={yZero + 33} textAnchor="middle" fill="var(--ink-secondary)" fontSize={11}>
          {outLine2}
        </text>
      )}

      {/* Connector Line showing eliminated markup */}
      <line
        x1={b1X + barW}
        y1={yInt}
        x2={b2X}
        y2={yInt}
        stroke="var(--verdigris)"
        strokeDasharray="4 3"
        strokeWidth={1.2}
      />

      {/* Integrated Self-Manufactured Cost Bar */}
      <rect
        x={b2X}
        y={yInt}
        width={barW}
        height={Math.max(2, yZero - yInt)}
        fill="var(--prussian)"
        stroke="var(--prussian)"
        strokeWidth={1.3}
      />
      <text
        x={b2X + barW / 2}
        y={yInt - 7}
        textAnchor="middle"
        fill="var(--prussian)"
        fontSize={13}
        fontWeight={700}
        className="tabular-nums-mono"
      >
        {formatMoneyInScale(integratedVal, scale, currency, 2, false, lang)}
      </text>
      <text x={b2X + barW / 2} y={yZero + 18} textAnchor="middle" fill="var(--ink)" fontSize={12} fontWeight={600}>
        {intLine1}
      </text>
      {intLine2 && (
        <text x={b2X + barW / 2} y={yZero + 33} textAnchor="middle" fill="var(--ink-secondary)" fontSize={11}>
          {intLine2}
        </text>
      )}

      {/* Saving Callout */}
      <text x={padLeft} y={h - 6} fill="var(--verdigris)" fontSize={12} fontWeight={600}>
        {t(lang, 's2.moat_prefix')}{summary}
      </text>
    </svg>
  );
};
