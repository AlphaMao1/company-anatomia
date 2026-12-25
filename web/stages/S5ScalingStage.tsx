import React, { useCallback, useMemo } from 'react';
import { Crosshair } from 'lucide-react';
import { scaleLinear } from 'd3-scale';
import { cellNumericValue } from '../../src/engine/types.js';
import {
  CanvasScreenLayout,
  WORKBENCH_TOP_BAR_PX,
} from '../../src/stage2/s5Anchors.js';
import { useWorkbenchStore } from '../store/useWorkbenchStore.js';
import { evaluateSceneDslExpression } from '../lib/sceneDslEvaluator.js';
import { formatFiniteNumber, formatMoneyInScale } from '../lib/formatters.js';
import { AnatomyPlateCard, PlateLedgerRow } from '../components/common/AnatomyPlateCard.js';
import { useMediaMotion } from '../lib/hooks/useMediaMotion.js';
import { t, UiLang } from '../i18n/uiStrings.js';

export const S5ScalingStage: React.FC = () => {
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const evaluation = useWorkbenchStore((s) => s.evaluation);
  const activePeriodId = useWorkbenchStore((s) => s.activePeriodId);
  const lang = useWorkbenchStore((s) => s.lang);
  const triggerBlueprintMorphToS6 = useWorkbenchStore((s) => s.triggerBlueprintMorphToS6);
  const prefersReducedMotion = useMediaMotion();

  // Synchronously reset scrollTop to 0 and force fresh top-of-viewport 3D stage layout measurement before morphing (MAJ-5)
  const handleBelowFoldMorphToS6 = useCallback(
    (capsuleId: string) => {
      let measuredLayout: CanvasScreenLayout | undefined;
      if (typeof document !== 'undefined') {
        const scrollEl = document.querySelector('[data-testid="center-stage-scroll"]');
        if (scrollEl) scrollEl.scrollTop = 0;
        const hostEl = document.querySelector('[data-testid="persistent-3d-stage"]');
        const r = hostEl?.getBoundingClientRect();
        if (r && r.width > 0 && r.height > 0) {
          measuredLayout = {
            canvasLeftPx: Math.round(r.left),
            canvasTopPx: WORKBENCH_TOP_BAR_PX,
            canvasWidthPx: Math.round(r.width),
            canvasHeightPx: Math.round(r.height),
          };
        }
      }
      const aspect =
        measuredLayout && measuredLayout.canvasHeightPx > 0
          ? measuredLayout.canvasWidthPx / measuredLayout.canvasHeightPx
          : undefined;
      triggerBlueprintMorphToS6(capsuleId, {
        reducedMotion: prefersReducedMotion,
        viewportAspect: aspect,
        viewportWidth: measuredLayout?.canvasWidthPx,
        viewportHeight: measuredLayout?.canvasHeightPx,
        canvasLayout: measuredLayout,
      });
    },
    [prefersReducedMotion, triggerBlueprintMorphToS6],
  );

  const meta = compiledPack.pack.meta;
  const s5 = compiledPack.pack.scene.s5_scaling_bridge;
  const assetClasses = compiledPack.pack.model.accounting.asset_classes;
  const scale = compiledPack.pack.model.accounting.monetary_scale;
  const curr = meta.reporting_currency;

  const evaluatedBindings = useMemo(() => {
    return s5.visual_bindings.map((b) => {
      const res = evaluateSceneDslExpression(
        b.dsl_expression,
        evaluation.modelEval,
        meta.calendar,
        activePeriodId,
        { unitDisplay: b.unit_display, packMonetaryScale: scale },
      );
      return {
        binding: b,
        value: res.value ?? 0,
        cell: res.cell,
      };
    });
  }, [s5.visual_bindings, evaluation.modelEval, meta.calendar, activePeriodId, scale]);

  // Multi-period unified vintage() cohort series across all forecast years
  const vintageSeries = useMemo(() => {
    const forecastYears = meta.calendar.fiscal_years.filter(
      (_, idx) => idx > meta.calendar.fiscal_years.indexOf(meta.calendar.actual_through),
    );
    return forecastYears.map((fy) => {
      const pools = assetClasses.map((ac) => ({
        id: ac.id,
        label: ac.label,
        daVal: evaluation.modelEval.getNumberOrNull(ac.da_node_id, fy) ?? 0,
        capexVal: evaluation.modelEval.getNumberOrNull(ac.capex_node_id, fy) ?? 0,
      }));
      const pOut = evaluation.accounting.byPeriod[fy];
      const statementDaPpe = pOut ? cellNumericValue(pOut.incomeStatement.daPpe) ?? 0 : 0;
      return { periodId: fy, pools, statementDaPpe };
    });
  }, [meta.calendar, assetClasses, evaluation]);

  const tableRows: PlateLedgerRow[] = useMemo(() => {
    return assetClasses.map((ac) => {
      const daCell = evaluation.modelEval.getCell(ac.da_node_id, activePeriodId);
      const daVal = cellNumericValue(daCell) ?? 0;
      const capexVal = evaluation.modelEval.getNumberOrNull(ac.capex_node_id, activePeriodId) ?? 0;
      const lifeVal = evaluation.modelEval.getNumberOrNull(ac.useful_life_node_id, activePeriodId) ?? 0;
      return {
        id: ac.id,
        label: `${ac.label} ${t(lang, 's5.vintage_pool_suffix')}`,
        formula: `vintage(${ac.capex_node_id}, ${ac.useful_life_node_id}=${formatFiniteNumber(lifeVal, 1)}yr, anchor=${ac.anchor_net_book_value.value})`,
        formattedValue: formatMoneyInScale(daVal, scale, curr, 2, false, lang),
        benchmarkOrShare: `${t(lang, 's5.same_period_capex')} ${formatMoneyInScale(capexVal, scale, curr, 2, false, lang)}`,
        tag: 'modeled',
        sourceId: ac.anchor_net_book_value.source_id,
        cell: daCell,
        inspectNodeId: ac.da_node_id,
      };
    });
  }, [assetClasses, evaluation.modelEval, activePeriodId, scale, curr, lang]);

  return (
    <div data-testid="stage-S5">
      {/* Above-the-fold 520px Mechanical Loop + Vintage Pools 3D Stage */}
      <div className="hero-stage-shell" style={{ background: 'transparent' }}>
        <div className="hero-kpis-overlay">
          {evaluatedBindings.slice(0, 4).map((item) => {
            const nodeMeta = compiledPack.pack.allNodes.get(item.binding.dsl_expression);
            const cleanLabel = nodeMeta?.label ?? item.binding.visual_prop;
            return (
              <div key={item.binding.visual_prop} className="hero-kpi-buoy">
                <div className="hero-kpi-label">{cleanLabel}</div>
                <div className="hero-kpi-value tabular-nums-mono">
                  {formatFiniteNumber(item.value, item.value >= 200 ? 0 : 2)}{' '}
                  <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--ink-secondary)' }}>
                    {item.binding.unit_display ?? ''}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Below-the-fold S6 Blueprint Morph Launcher Strip + Multi-Asset Vintage Cohort Reconciliation */}
      <div className="below-fold-plates">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            padding: '12px 16px',
            backgroundColor: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-card)',
          }}
        >
          <div>
            <div style={{ fontWeight: 700, fontSize: 13.5, fontFamily: 'var(--font-heading)' }}>
              {t(lang, 's5.morph_title')}
            </div>
            <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
              {t(lang, 's5.morph_sub')}
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {s5.drilldown_hotspots.map((hs) => (
              <button
                key={hs.hotspot_id}
                type="button"
                className="cmd-btn active"
                data-testid={`s5-card-drilldown-${hs.target_s6_capsule_id}`}
                onClick={() => handleBelowFoldMorphToS6(hs.target_s6_capsule_id)}
              >
                <Crosshair size={13} strokeWidth={1.5} />
                <span>{hs.label}</span>
              </button>
            ))}
          </div>
        </div>

        <AnatomyPlateCard
          plateId="s5-vintage-cohorts"
          title={t(lang, 's5.vintage_title')}
          primaryTag="modeled"
          primarySourceId={assetClasses[0]?.anchor_net_book_value.source_id}
          tableRows={tableRows}
        >
          <VintageStackedChartSvg series={vintageSeries} scale={scale} currency={curr} lang={lang} />
        </AnatomyPlateCard>
      </div>
    </div>
  );
};

const VintageStackedChartSvg: React.FC<{
  readonly series: ReadonlyArray<{
    periodId: string;
    pools: ReadonlyArray<{ id: string; label: string; daVal: number; capexVal: number }>;
    statementDaPpe: number;
  }>;
  readonly scale: number;
  readonly currency: string;
  readonly lang: UiLang;
}> = ({ series, scale, currency, lang }) => {
  if (series.length === 0) return null;
  const w = 880;
  const h = 240;
  const padLeft = 68;
  const padBottom = 44;
  const padTop = 24;
  const plotH = h - padTop - padBottom;

  const totals = series.map((s) => s.pools.reduce((acc, p) => acc + Math.max(0, p.daVal), 0));
  const maxTotal = Math.max(1, ...totals) * 1.18;
  const yScale = scaleLinear().domain([0, maxTotal]).range([padTop + plotH, padTop]);
  const ticks = yScale.ticks(4);
  const colors = ['var(--prussian)', 'var(--ochre)', 'var(--verdigris)'];
  const colStep = (w - padLeft - 40) / series.length;

  return (
    <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: 'block' }}>
      {ticks.map((tk) => {
        const y = yScale(tk);
        return (
          <g key={tk}>
            <line
              x1={padLeft}
              y1={y}
              x2={w - 24}
              y2={y}
              stroke={tk === 0 ? 'var(--ink)' : 'var(--border)'}
              strokeDasharray={tk === 0 ? undefined : '4 3'}
            />
            <text
              x={padLeft - 8}
              y={y + 4}
              textAnchor="end"
              fontSize={11}
              fill="var(--ink-muted)"
              className="tabular-nums-mono"
            >
              {formatFiniteNumber(tk, 1)}
            </text>
          </g>
        );
      })}

      {series.map((col, ci) => {
        const cx = padLeft + ci * colStep + colStep * 0.5;
        const barW = Math.min(64, colStep * 0.55);
        let running = 0;

        return (
          <g key={col.periodId}>
            {col.pools.map((pool, pi) => {
              const v = Math.max(0, pool.daVal);
              const y0 = yScale(running);
              const y1 = yScale(running + v);
              running += v;
              return (
                <rect
                  key={pool.id}
                  x={cx - barW / 2}
                  y={y1}
                  width={barW}
                  height={Math.max(0, y0 - y1)}
                  fill={colors[pi % colors.length]}
                  opacity={0.88}
                />
              );
            })}
            <text
              x={cx}
              y={yScale(running) - 6}
              textAnchor="middle"
              fontSize={11.5}
              fontWeight={700}
              fill="var(--ink)"
              className="tabular-nums-mono"
            >
              {formatMoneyInScale(running, scale, currency, 2, false, lang)}
            </text>
            <text
              x={cx}
              y={padTop + plotH + 20}
              textAnchor="middle"
              fontSize={12}
              fontWeight={600}
              fill="var(--ink)"
              className="tabular-nums-mono"
            >
              {col.periodId}
            </text>
          </g>
        );
      })}

      {/* Pool Legend */}
      {series[0]?.pools.map((p, pi) => (
        <g key={p.id} transform={`translate(${padLeft + pi * 240}, ${h - 10})`}>
          <rect x={0} y={-9} width={10} height={10} fill={colors[pi % colors.length]} />
          <text x={15} y={0} fontSize={11.5} fill="var(--ink-secondary)" fontWeight={600}>
            {p.label}
          </text>
        </g>
      ))}
    </svg>
  );
};
