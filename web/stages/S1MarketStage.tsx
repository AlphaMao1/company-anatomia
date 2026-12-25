import React, { useMemo } from 'react';
import { scaleLog } from 'd3-scale';
import { useWorkbenchStore } from '../store/useWorkbenchStore.js';
import { evaluateSceneDslExpression } from '../lib/sceneDslEvaluator.js';
import { formatMoneyInScale, scaleUnitLabel } from '../lib/formatters.js';
import { AnatomyPlateCard, PlateLedgerRow } from '../components/common/AnatomyPlateCard.js';
import { t, UiLang } from '../i18n/uiStrings.js';

export const S1MarketStage: React.FC = () => {
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const evaluation = useWorkbenchStore((s) => s.evaluation);
  const activePeriodId = useWorkbenchStore((s) => s.activePeriodId);
  const lang = useWorkbenchStore((s) => s.lang);
  const releasePulseTick = useWorkbenchStore((s) => s.releasePulseTick);

  const meta = compiledPack.pack.meta;
  const s1 = compiledPack.pack.scene.s1_market_space;
  const monetaryScale = compiledPack.pack.model.accounting.monetary_scale;
  const curr = meta.reporting_currency;
  const unitText = scaleUnitLabel(monetaryScale, curr, lang);

  const funnelEvaluated = useMemo(() => {
    return s1.funnel_stages.map((st) => {
      const res = evaluateSceneDslExpression(
        st.dsl_expression,
        evaluation.modelEval,
        meta.calendar,
        activePeriodId,
        { unitDisplay: unitText, packMonetaryScale: monetaryScale },
      );
      return {
        stage: st,
        value: res.value ?? 0,
        cell: res.cell,
      };
    });
  }, [s1.funnel_stages, evaluation.modelEval, meta.calendar, activePeriodId, unitText, monetaryScale]);

  const funnelRows: PlateLedgerRow[] = useMemo(() => {
    const topVal = Math.max(1e-6, funnelEvaluated[0]?.value ?? 1);
    return funnelEvaluated.map((f) => ({
      id: f.stage.id,
      label: f.stage.label,
      formula: f.stage.dsl_expression,
      formattedValue: formatMoneyInScale(f.value, monetaryScale, curr, 2, false, lang),
      benchmarkOrShare: `${((f.value / topVal) * 100).toFixed(2)}% ${t(lang, 's1.share_vs_top')}`,
      tag: f.stage.tier === 'SOM' ? 'modeled' : 'industry',
      sourceId: f.stage.source_id,
      cell: f.cell,
      inspectNodeId: compiledPack.pack.allNodes.has(f.stage.dsl_expression)
        ? f.stage.dsl_expression
        : undefined,
    }));
  }, [funnelEvaluated, monetaryScale, curr, compiledPack.pack.allNodes, lang]);

  const boundaryRows: PlateLedgerRow[] = useMemo(() => {
    const b = s1.five_axis_boundary;
    const defaultSrc = s1.funnel_stages[0]?.source_id ?? meta.sources[0]!.source_id;
    return [
      {
        id: 'ax_product',
        label: t(lang, 's1.ax_product'),
        formula: 'five_axis_boundary.product_scope',
        formattedValue: b.product_scope,
        benchmarkOrShare: t(lang, 's1.ax_product_note'),
        tag: 'official',
        sourceId: defaultSrc,
      },
      {
        id: 'ax_geo',
        label: t(lang, 's1.ax_geo'),
        formula: 'five_axis_boundary.geography',
        formattedValue: b.geography,
        benchmarkOrShare: t(lang, 's1.ax_geo_note'),
        tag: 'official',
        sourceId: defaultSrc,
      },
      {
        id: 'ax_customer',
        label: t(lang, 's1.ax_customer'),
        formula: 'five_axis_boundary.customer_segment',
        formattedValue: b.customer_segment,
        benchmarkOrShare: t(lang, 's1.ax_customer_note'),
        tag: 'official',
        sourceId: defaultSrc,
      },
      {
        id: 'ax_time',
        label: t(lang, 's1.ax_time'),
        formula: 'five_axis_boundary.time_basis',
        formattedValue: b.time_basis,
        benchmarkOrShare: activePeriodId,
        tag: 'official',
        sourceId: defaultSrc,
      },
      {
        id: 'ax_unit',
        label: t(lang, 's1.ax_unit'),
        formula: 'five_axis_boundary.unit_basis',
        formattedValue: b.unit_basis,
        benchmarkOrShare: unitText,
        tag: 'official',
        sourceId: defaultSrc,
      },
    ];
  }, [s1, meta.sources, activePeriodId, unitText, lang]);

  return (
    <div data-testid="stage-S1">
      {/* Above-the-fold 520px Transparent Hero Spacer (PersistentCanvasHost renders live 3D underneath) */}
      <div className="hero-stage-shell" style={{ background: 'transparent' }}>
        <div className="hero-kpis-overlay" key={releasePulseTick}>
          {funnelEvaluated.slice(0, 4).map((item) => {
            const conciseLabel = item.stage.label
              .replace(/[（(][^（）()]*[）)]/g, '')
              .trim();
            return (
              <div key={item.stage.id} className="hero-kpi-buoy" title={item.stage.label}>
                <div className="hero-kpi-label">
                  {item.stage.tier} · {conciseLabel || item.stage.label}
                </div>
                <div className="hero-kpi-value tabular-nums-mono">
                  {formatMoneyInScale(item.value, monetaryScale, curr, item.value >= 1000 ? 0 : 2, false, lang)}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Below-the-fold 2D Fermi De-watering Funnel & 5-Axis Market Scope */}
      <div className="below-fold-plates">
        <AnatomyPlateCard
          plateId="s1-fermi-funnel"
          title={`${t(lang, 's1.funnel_title')} (${activePeriodId} · ${t(lang, 's1.unit_label')} ${unitText})`}
          primaryTag="industry"
          primarySourceId={s1.funnel_stages[0]?.source_id}
          tableRows={funnelRows}
        >
          <FermiFunnelSvg items={funnelEvaluated} scale={monetaryScale} currency={curr} lang={lang} />
        </AnatomyPlateCard>

        <AnatomyPlateCard
          plateId="s1-five-axis-boundary"
          title={t(lang, 's1.five_axis_title')}
          primaryTag="official"
          primarySourceId={s1.funnel_stages[0]?.source_id}
          tableRows={boundaryRows}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
              gap: 12,
            }}
          >
            {boundaryRows.map((row) => (
              <div
                key={row.id}
                style={{
                  padding: '10px 12px',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-control)',
                  backgroundColor: 'var(--paper)',
                }}
              >
                <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--prussian)', marginBottom: 4 }}>
                  {row.label}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--ink)', fontWeight: 500 }}>
                  {row.formattedValue}
                </div>
              </div>
            ))}
          </div>
        </AnatomyPlateCard>
      </div>
    </div>
  );
};

const FermiFunnelSvg: React.FC<{
  readonly items: ReadonlyArray<{
    stage: { id: string; tier: string; label: string; physical_bottleneck_note: string };
    value: number;
  }>;
  readonly scale: number;
  readonly currency: string;
  readonly lang: UiLang;
}> = ({ items, scale, currency, lang }) => {
  const w = 900;
  const rowH = 58;
  const h = items.length * rowH + 46;
  const maxVal = Math.max(10, ...items.map((i) => Math.max(1, i.value)));
  const minVal = Math.max(0.5, Math.min(...items.map((i) => Math.max(0.5, i.value))) * 0.5);
  const logScale = scaleLog().domain([minVal, maxVal]).range([72, 520]).clamp(true);

  return (
    <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: 'block' }}>
      <defs>
        <pattern
          id="s1-dewater-hatch"
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <line x1="0" y1="0" x2="0" y2="6" stroke="var(--border-strong)" strokeWidth="1.2" />
        </pattern>
      </defs>

      {items.map((it, idx) => {
        const y = 16 + idx * rowH;
        const barW = logScale(Math.max(minVal, it.value));
        const prevW = idx > 0 ? logScale(Math.max(minVal, items[idx - 1]!.value)) : barW;
        const isSom = it.stage.tier === 'SOM';

        return (
          <g key={it.stage.id}>
            {/* Squeezed-out narrative water hatched region */}
            {idx > 0 && prevW > barW && (
              <rect
                x={28 + barW}
                y={y + 8}
                width={prevW - barW}
                height={28}
                fill="url(#s1-dewater-hatch)"
                stroke="var(--border)"
                strokeDasharray="3 2"
              />
            )}

            <rect
              x={28}
              y={y + 8}
              width={barW}
              height={28}
              rx={3}
              fill={isSom ? 'var(--prussian)' : idx === 2 ? 'var(--verdigris)' : 'var(--prussian-soft)'}
              stroke={isSom ? 'var(--prussian)' : 'var(--border-strong)'}
              strokeWidth={1.2}
            />

            <text
              x={36}
              y={y + 26}
              fill={isSom || idx === 2 ? '#FFFFFF' : 'var(--ink)'}
              fontSize={12}
              fontWeight={700}
            >
              {it.stage.tier} · {formatMoneyInScale(it.value, scale, currency, it.value >= 500 ? 0 : 2, false, lang)}
            </text>

            <text
              x={Math.max(barW, prevW) + 42}
              y={y + 20}
              fill="var(--ink)"
              fontSize={12}
              fontWeight={600}
            >
              {it.stage.label}
            </text>
            <text
              x={Math.max(barW, prevW) + 42}
              y={y + 36}
              fill="var(--ink-muted)"
              fontSize={11}
            >
              {t(lang, 's1.bottleneck_prefix')}{it.stage.physical_bottleneck_note}
            </text>
          </g>
        );
      })}
    </svg>
  );
};
