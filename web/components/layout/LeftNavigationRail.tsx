import React, { useMemo } from 'react';
import {
  BarChart3,
  Boxes,
  Calculator,
  Cpu,
  Globe2,
  GitFork,
  PanelLeftClose,
  PanelLeftOpen,
  Repeat,
} from 'lucide-react';
import { cellNumericValue } from '../../../src/engine/types.js';
import { StandardLayerId } from '../../../src/schema/meta.js';
import { listRegisteredCompanySummaries } from '../../packs/registry.js';
import { useWorkbenchStore } from '../../store/useWorkbenchStore.js';
import { getLocalizedCompanyShortName } from '../../i18n/packLocalizer.js';
import { t } from '../../i18n/uiStrings.js';
import {
  currencySymbol,
  formatFiniteNumber,
  formatMoneyInScale,
} from '../../lib/formatters.js';
import { evaluateSceneDslExpression } from '../../lib/sceneDslEvaluator.js';
import { captureS3NameplateBitmap } from '../../scene3d/PersistentCanvasHost.js';

const LAYER_ICONS: Record<StandardLayerId, typeof Globe2> = {
  S1: Globe2,
  S2: GitFork,
  S3: BarChart3,
  S4: Boxes,
  S5: Repeat,
  S6: Cpu,
  VALUATION: Calculator,
};

export interface LeftNavigationRailProps {
  readonly collapsed: boolean;
}

export const LeftNavigationRail: React.FC<LeftNavigationRailProps> = ({ collapsed }) => {
  const companySlug = useWorkbenchStore((s) => s.companySlug);
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const evaluation = useWorkbenchStore((s) => s.evaluation);
  const activeLayer = useWorkbenchStore((s) => s.activeLayer);
  const activePeriodId = useWorkbenchStore((s) => s.activePeriodId);
  const lang = useWorkbenchStore((s) => s.lang);
  const leftRailManualCollapsed = useWorkbenchStore((s) => s.leftRailManualCollapsed);

  const setCompany = useWorkbenchStore((s) => s.setCompany);
  const setLayer = useWorkbenchStore((s) => s.setLayer);
  const setLeftRailManualCollapsed = useWorkbenchStore((s) => s.setLeftRailManualCollapsed);

  const companies = useMemo(() => listRegisteredCompanySummaries(), []);
  const meta = compiledPack.pack.meta;
  const scene = compiledPack.pack.scene;
  const scale = compiledPack.pack.model.accounting.monetary_scale;
  const curr = meta.reporting_currency;

  // Live 1-line core metric readout for each of S1..S6 + VALUATION (60fps linked to sliders)
  const layerLiveReadouts = useMemo((): Record<StandardLayerId, string> => {
    const pOut =
      evaluation.accounting.byPeriod[activePeriodId] ??
      evaluation.accounting.periods[evaluation.accounting.periods.length - 1]!;

    const revVal = cellNumericValue(pOut.incomeStatement.revenue);
    const ebitVal = cellNumericValue(pOut.incomeStatement.operatingIncome);

    // S1 SOM funnel stage
    const somStage =
      scene.s1_market_space.funnel_stages[scene.s1_market_space.funnel_stages.length - 1];
    const somEval = somStage
      ? evaluateSceneDslExpression(
          somStage.dsl_expression,
          evaluation.modelEval,
          meta.calendar,
          activePeriodId,
          { packMonetaryScale: scale },
        )
      : null;

    // S2 Margin capture integrated unit cost
    const s2IntEval = evaluateSceneDslExpression(
      scene.s2_value_chain.margin_capture_comparison.integrated_cost_dsl_expression,
      evaluation.modelEval,
      meta.calendar,
      activePeriodId,
      { packMonetaryScale: scale },
    );

    // S5 Primary scaling binding
    const s5Bind0 = scene.s5_scaling_bridge.visual_bindings[0];
    const s5Eval = s5Bind0
      ? evaluateSceneDslExpression(
          s5Bind0.dsl_expression,
          evaluation.modelEval,
          meta.calendar,
          activePeriodId,
          { unitDisplay: s5Bind0.unit_display, packMonetaryScale: scale },
        )
      : null;

    // S6 First capsule primary summary metric
    const s6Cap0 = scene.s6_unit_economics.capsules[0];
    const s6Met0 = s6Cap0?.summary_metrics[0];
    const s6Eval = s6Met0
      ? evaluateSceneDslExpression(
          s6Met0.dsl_expression,
          evaluation.modelEval,
          meta.calendar,
          activePeriodId,
          { unitDisplay: s6Met0.unit_display, packMonetaryScale: scale },
        )
      : null;

    const sym = currencySymbol(meta.trading_currency);

    return {
      S1:
        somEval?.value !== null && somEval?.value !== undefined
          ? `${t(lang, 'rail.s1_som_prefix')} ${formatMoneyInScale(somEval.value, scale, curr, 1, false, lang)}`
          : t(lang, 'rail.s1_fallback'),
      S2:
        s2IntEval.value !== null
          ? `${scene.s2_value_chain.entities.length} ${t(lang, 'rail.s2_entities')} · ${t(lang, 'rail.s2_self')} ${formatFiniteNumber(s2IntEval.value, 2)}`
          : `${scene.s2_value_chain.entities.length} ${t(lang, 'rail.s2_fallback_nodes')}`,
      S3: `${scene.s3_peer_arena.peers.length} ${t(lang, 'rail.s3_peers')} (${scene.s3_peer_arena.metric_ruler_unit})`,
      S4: `${t(lang, 'rail.s4_rev')} ${formatMoneyInScale(revVal, scale, curr, 1, false, lang)} · EBIT ${formatMoneyInScale(ebitVal, scale, curr, 1, true, lang)}`,
      S5:
        s5Eval?.value !== null && s5Eval?.value !== undefined
          ? `${formatFiniteNumber(s5Eval.value, s5Eval.value > 100 ? 0 : 1)} ${s5Bind0?.unit_display ?? ''}`
          : t(lang, 'rail.s5_fallback'),
      S6:
        s6Eval?.value !== null && s6Eval?.value !== undefined
          ? `${formatFiniteNumber(s6Eval.value, 2)} ${s6Met0?.unit_display ?? ''}`
          : `${scene.s6_unit_economics.capsules.length} ${t(lang, 'rail.s6_fallback')}`,
      VALUATION: `${t(lang, 'rail.val_base')} ${sym}${formatFiniteNumber(evaluation.sotpValuation.fairValuePerShareTrading, 2)} · E[V] ${sym}${formatFiniteNumber(evaluation.jointValuation.expectedFairValuePerShare, 2)}`,
    };
  }, [evaluation, activePeriodId, scene, meta, scale, curr, lang]);

  // 5-Year forecast Revenue & FCF series for Mini Vital-Signs Sparkline (#1)
  const sparkSeries = useMemo(() => {
    const forecastPeriods = evaluation.accounting.periods.slice(-5);
    return forecastPeriods.map((p) => ({
      periodId: p.periodId,
      rev: cellNumericValue(p.incomeStatement.revenue) ?? 0,
      fcf: cellNumericValue(p.cashFlow.freeCashFlow) ?? 0,
    }));
  }, [evaluation.accounting.periods]);

  const sotp = evaluation.sotpValuation;
  const joint = evaluation.jointValuation;
  const tradeSym = currencySymbol(meta.trading_currency);
  const expectedUpsidePct =
    sotp.spotPriceTrading > 0
      ? ((joint.expectedFairValuePerShare - sotp.spotPriceTrading) / sotp.spotPriceTrading) * 100
      : 0;

  const spatialLayers: readonly StandardLayerId[] = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'];

  const handleSelectLayer = (lid: StandardLayerId) => {
    setLayer(lid, {
      captureS3Bitmap: captureS3NameplateBitmap,
    });
  };

  return (
    <aside
      className="left-rail"
      data-testid="left-navigation-rail"
      style={{ width: collapsed ? 60 : 228 }}
    >
      {/* Top Company Switcher (0ms SpaceX <-> Mixue) */}
      <div
        style={{
          padding: collapsed ? '10px 6px' : '10px 10px',
          borderBottom: '1px solid var(--border)',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: collapsed ? 'center' : 'space-between',
          }}
        >
          {!collapsed && (
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.04em',
                color: 'var(--ink-muted)',
              }}
            >
              COMPANY ANATOMIA v2.2
            </span>
          )}
          <button
            type="button"
            className="cmd-btn"
            style={{ height: 24, padding: '0 5px' }}
            onClick={() => setLeftRailManualCollapsed(!leftRailManualCollapsed)}
            title={collapsed ? t(lang, 'rail.expand') : t(lang, 'rail.collapse')}
            aria-label={t(lang, 'rail.toggle_aria')}
          >
            {collapsed ? (
              <PanelLeftOpen size={13} strokeWidth={1.5} />
            ) : (
              <PanelLeftClose size={13} strokeWidth={1.5} />
            )}
          </button>
        </div>

        {!collapsed ? (
          <div
            data-testid="company-switcher"
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${Math.min(3, Math.max(1, companies.length))}, minmax(0, 1fr))`,
              gap: 3,
              backgroundColor: 'var(--subtle)',
              padding: 3,
              borderRadius: 'var(--radius-control)',
              border: '1px solid var(--border)',
            }}
          >
            {companies.map((c) => {
              const active = c.slug === companySlug;
              return (
                <button
                  key={c.slug}
                  type="button"
                  data-testid={`company-option-${c.slug}`}
                  onClick={() => setCompany(c.slug)}
                  style={{
                    border: 'none',
                    borderRadius: 'calc(var(--radius-control) - 2px)',
                    padding: '5px 2px',
                    fontSize: companies.length >= 3 ? 10.5 : 11.5,
                    fontWeight: active ? 700 : 500,
                    backgroundColor: active ? 'var(--prussian)' : 'transparent',
                    color: active ? '#FFFFFF' : 'var(--ink-secondary)',
                    cursor: 'pointer',
                    textAlign: 'center',
                    minWidth: 0,
                  }}
                >
                  <div style={{ whiteSpace: 'nowrap' }}>
                    {getLocalizedCompanyShortName(c.slug, c.companyName, lang)}
                  </div>
                  <div className="tabular-nums-mono" style={{ fontSize: 9.5, opacity: 0.85, whiteSpace: 'nowrap' }}>
                    {c.ticker}
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <button
            type="button"
            data-testid="company-switcher"
            className="cmd-btn active"
            style={{ justifyContent: 'center', padding: 0, width: '100%' }}
            onClick={() => {
              const idx = companies.findIndex((c) => c.slug === companySlug);
              const next = companies[(idx + 1 + companies.length) % companies.length];
              if (next) setCompany(next.slug);
            }}
            title={`当前: ${meta.company_name} (${meta.ticker}) · 点击循环切换标杆公司`}
          >
            <span className="tabular-nums-mono" style={{ fontSize: 10.5, fontWeight: 700 }}>
              {meta.ticker.split('.')[0]}
            </span>
          </button>
        )}
      </div>

      {/* Middle 6-Layer Standard Directory + ∑ Valuation Hub */}
      <nav className="left-rail-scroll" aria-label={t(lang, 'rail.nav_aria')}>
        {spatialLayers.map((lid) => {
          const IconComp = LAYER_ICONS[lid];
          const isAct = activeLayer === lid;
          return (
            <button
              key={lid}
              type="button"
              data-testid={`layer-nav-${lid}`}
              className={`layer-nav-item ${isAct ? 'active' : ''}`}
              onClick={() => handleSelectLayer(lid)}
              style={{
                justifyContent: collapsed ? 'center' : 'flex-start',
                padding: collapsed ? '9px 0' : '8px 10px',
              }}
              title={`${meta.layer_titles[lid]} — ${layerLiveReadouts[lid]}`}
            >
              <IconComp size={16} strokeWidth={1.5} style={{ flexShrink: 0 }} />
              {!collapsed && (
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 12.5 }}>{meta.layer_titles[lid]}</div>
                  <div
                    className="tabular-nums-mono"
                    style={{
                      fontSize: 11,
                      opacity: 0.85,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {layerLiveReadouts[lid]}
                  </div>
                </div>
              )}
            </button>
          );
        })}

        <div
          style={{
            height: 1,
            backgroundColor: 'var(--border)',
            margin: '8px 4px',
          }}
        />

        {(() => {
          const IconVal = LAYER_ICONS.VALUATION;
          const isValAct = activeLayer === 'VALUATION';
          return (
            <button
              type="button"
              data-testid="layer-nav-VALUATION"
              className={`layer-nav-item ${isValAct ? 'active' : ''}`}
              onClick={() => handleSelectLayer('VALUATION')}
              style={{
                justifyContent: collapsed ? 'center' : 'flex-start',
                padding: collapsed ? '9px 0' : '9px 10px',
              }}
              title={`${meta.layer_titles.VALUATION} — ${layerLiveReadouts.VALUATION}`}
            >
              <IconVal size={16} strokeWidth={1.5} style={{ flexShrink: 0 }} />
              {!collapsed && (
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 12.5 }}>
                    {meta.layer_titles.VALUATION}
                  </div>
                  <div
                    className="tabular-nums-mono"
                    style={{
                      fontSize: 11,
                      opacity: 0.88,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {layerLiveReadouts.VALUATION}
                  </div>
                </div>
              )}
            </button>
          );
        })()}
      </nav>

      {/* Bottom 2 Always-On Mini Vital-Signs Perspectives (A-04) */}
      {!collapsed ? (
        <div className="vital-signs-dock" data-testid="mini-vital-signs-dock">
          {/* Vital Sign 1: 5-Year Revenue & FCF Sparkline */}
          <div
            className="vital-card"
            data-testid="vital-sparkline-card"
            onClick={() => handleSelectLayer('VALUATION')}
            title={t(lang, 'rail.jump_val_title')}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: 11,
                marginBottom: 4,
              }}
            >
              <span style={{ fontWeight: 600, color: 'var(--ink-secondary)' }}>
                {t(lang, 'rail.vital_pulse')}
              </span>
              <span
                className="tabular-nums-mono"
                style={{
                  fontWeight: 700,
                  color:
                    (sparkSeries[sparkSeries.length - 1]?.fcf ?? 0) >= 0
                      ? 'var(--verdigris)'
                      : 'var(--danger)',
                }}
              >
                FCF {formatMoneyInScale(sparkSeries[sparkSeries.length - 1]?.fcf ?? 0, scale, curr, 1, true, lang)}
              </span>
            </div>
            <MiniSparklineSvg data={sparkSeries} />
          </div>

          {/* Vital Sign 2: Fair Value Ruler vs Spot Price (with as-of date) */}
          <div
            className="vital-card"
            data-testid="vital-valuation-ruler-card"
            onClick={() => handleSelectLayer('VALUATION')}
            title={t(lang, 'rail.jump_val_title')}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: 11,
              }}
            >
              <span style={{ fontWeight: 600, color: 'var(--ink-secondary)' }}>
                {t(lang, 'rail.vital_ruler')}
              </span>
              <span
                className="tabular-nums-mono"
                style={{
                  fontWeight: 700,
                  color: expectedUpsidePct >= 0 ? 'var(--verdigris)' : 'var(--danger)',
                }}
              >
                {formatFiniteNumber(expectedUpsidePct, 1, { signed: true, suffix: '%' })}
              </span>
            </div>

            <div
              className="tabular-nums-mono"
              style={{
                display: 'flex',
                alignItems: 'baseline',
                justifyContent: 'space-between',
                gap: 6,
                marginTop: 3,
              }}
            >
              <span style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--prussian)', whiteSpace: 'nowrap' }}>
                {tradeSym}
                {formatFiniteNumber(joint.expectedFairValuePerShare, 2)}
              </span>
              <span style={{ fontSize: 10.5, color: 'var(--ink-muted)', whiteSpace: 'nowrap' }}>
                {t(lang, 'rail.spot_price')} {tradeSym}
                {formatFiniteNumber(sotp.spotPriceTrading, 2)}
              </span>
            </div>
            <div className="tabular-nums-mono" style={{ fontSize: 10, color: 'var(--ink-muted)', marginTop: 1 }}>
              {t(lang, 'rail.as_of_date')} {meta.as_of_price_date}
            </div>

            {/* Horizontal Relative Ruler Bar */}
            {(() => {
              const maxBar = Math.max(
                1,
                sotp.spotPriceTrading,
                sotp.fairValuePerShareTrading,
                joint.expectedFairValuePerShare,
              ) * 1.15;
              const spotPct = Math.min(100, (sotp.spotPriceTrading / maxBar) * 100);
              const evPct = Math.min(100, (joint.expectedFairValuePerShare / maxBar) * 100);
              return (
                <div
                  style={{
                    position: 'relative',
                    height: 7,
                    backgroundColor: 'var(--subtle)',
                    borderRadius: 3,
                    marginTop: 6,
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      bottom: 0,
                      width: `${Math.max(2, evPct)}%`,
                      backgroundColor:
                        expectedUpsidePct >= 0 ? 'var(--verdigris)' : 'var(--danger)',
                    }}
                  />
                  <div
                    title={`现价基准线 (${meta.as_of_price_date})`}
                    style={{
                      position: 'absolute',
                      left: `${spotPct}%`,
                      top: 0,
                      bottom: 0,
                      width: 2,
                      backgroundColor: 'var(--ink)',
                    }}
                  />
                </div>
              );
            })()}
          </div>
        </div>
      ) : (
        <div
          style={{
            borderTop: '1px solid var(--border)',
            padding: '8px 4px',
            textAlign: 'center',
            cursor: 'pointer',
          }}
          onClick={() => handleSelectLayer('VALUATION')}
          title={`E[V] ${tradeSym}${formatFiniteNumber(joint.expectedFairValuePerShare, 2)}`}
        >
          <div
            className="tabular-nums-mono"
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: expectedUpsidePct >= 0 ? 'var(--verdigris)' : 'var(--danger)',
            }}
          >
            {formatFiniteNumber(expectedUpsidePct, 0, { signed: true, suffix: '%' })}
          </div>
        </div>
      )}
    </aside>
  );
};

const MiniSparklineSvg: React.FC<{
  readonly data: ReadonlyArray<{ periodId: string; rev: number; fcf: number }>;
}> = ({ data }) => {
  if (data.length < 2) return null;
  const w = 184;
  const h = 34;
  const vals = data.flatMap((d) => [d.rev, d.fcf, 0]);
  const minV = Math.min(...vals);
  const maxV = Math.max(1, ...vals);
  const span = Math.max(1e-6, maxV - minV);

  const mapX = (i: number) => 4 + (i / (data.length - 1)) * (w - 8);
  const mapY = (v: number) => h - 4 - ((v - minV) / span) * (h - 8);

  const revPts = data.map((d, i) => `${mapX(i)},${mapY(d.rev)}`).join(' ');
  const fcfPts = data.map((d, i) => `${mapX(i)},${mapY(d.fcf)}`).join(' ');
  const zeroY = mapY(0);

  return (
    <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: 'block' }}>
      <line
        x1={2}
        y1={zeroY}
        x2={w - 2}
        y2={zeroY}
        stroke="var(--border-strong)"
        strokeDasharray="2 2"
        strokeWidth={1}
      />
      <polyline
        points={revPts}
        fill="none"
        stroke="var(--prussian)"
        strokeWidth={1.6}
      />
      <polyline
        points={fcfPts}
        fill="none"
        stroke={(data[data.length - 1]?.fcf ?? 0) >= 0 ? 'var(--verdigris)' : 'var(--danger)'}
        strokeWidth={1.6}
      />
    </svg>
  );
};
