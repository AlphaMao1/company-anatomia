import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { scaleLinear } from 'd3-scale';
import { ArrowLeft, ArrowUpRight, ShieldAlert, SplitSquareHorizontal } from 'lucide-react';
import { cellNumericValue } from '../../src/engine/types.js';
import {
  BalancedSankeyLink,
  S4DeterministicLedgerLayout,
} from '../../src/accounting/sankey.js';
import { useWorkbenchStore } from '../store/useWorkbenchStore.js';
import {
  formatFiniteNumber,
  formatMoneyInScale,
  scaleUnitLabel,
} from '../lib/formatters.js';
import { AnatomyPlateCard, PlateLedgerRow } from '../components/common/AnatomyPlateCard.js';
import { isNegativeBenchmarkPeer, resolveS3ArenaLabels } from '../lib/s3ArenaLabels.js';
import { CellStateBadge } from '../components/common/EvidenceBadge.js';
import {
  CASHFLOW_BRIDGE_LABELS_I18N,
  SANKEY_NODE_LABELS_I18N,
  t,
  UiLang,
} from '../i18n/uiStrings.js';

export const S4CompanyLedgerStage: React.FC = () => {
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const evaluation = useWorkbenchStore((s) => s.evaluation);
  const activePeriodId = useWorkbenchStore((s) => s.activePeriodId);
  const activeSnapshotId = useWorkbenchStore((s) => s.activeSnapshotId);
  const lang = useWorkbenchStore((s) => s.lang);
  const s4CarveoutEnabled = useWorkbenchStore((s) => s.s4CarveoutEnabled);
  const setS4CarveoutEnabled = useWorkbenchStore((s) => s.setS4CarveoutEnabled);
  const s3FrozenStripDataUrl = useWorkbenchStore((s) => s.s3FrozenStripDataUrl);
  const setLayer = useWorkbenchStore((s) => s.setLayer);
  const escapeBack = useWorkbenchStore((s) => s.escapeBack);

  const handleDrillToS5 = useCallback(() => {
    setLayer('S5');
  }, [setLayer]);

  const meta = compiledPack.pack.meta;
  const s4Spec = compiledPack.pack.scene.s4_company_ledger;
  const scale = compiledPack.pack.model.accounting.monetary_scale;
  const curr = meta.reporting_currency;
  const unitText = scaleUnitLabel(scale, curr, lang);

  const periodOut =
    evaluation.accounting.byPeriod[activePeriodId] ??
    evaluation.accounting.periods[evaluation.accounting.periods.length - 1]!;
  const sankeyLayout =
    evaluation.sankeyByPeriod[periodOut.periodId] ??
    Object.values(evaluation.sankeyByPeriod)[0]!;

  const activeSnapshot = useMemo(
    () =>
      activeSnapshotId
        ? meta.calendar.snapshots.find((s) => s.snapshot_id === activeSnapshotId) ?? null
        : null,
    [activeSnapshotId, meta.calendar.snapshots],
  );

  // Off-statement metrics strictly isolated outside statement boundary (A-10: SpaceX $63B RPO, Mixue 785亿 GMV)
  const offStatementCards = useMemo(() => {
    return meta.off_statement_metrics
      .filter((m) => s4Spec.off_statement_metric_ids.includes(m.id))
      .map((m) => {
        const periodKey = activeSnapshotId ?? periodOut.periodId;
        const cell =
          m.values_by_period[periodKey] ??
          Object.values(m.values_by_period)[Object.values(m.values_by_period).length - 1];
        return { metric: m, cell, periodKey };
      });
  }, [meta.off_statement_metrics, s4Spec.off_statement_metric_ids, activeSnapshotId, periodOut.periodId]);

  const sankeyLedgerRows: PlateLedgerRow[] = useMemo(() => {
    return sankeyLayout.links
      .filter((l) => l.amount > 1e-9)
      .map((l) => ({
        id: l.id,
        label: `${prettySankeyNodeName(l.source, compiledPack, lang)} → ${prettySankeyNodeName(l.target, compiledPack, lang)}`,
        formula: `${t(lang, 's4.gross_flow_prefix')} (${l.secondEncoding.position}${l.secondEncoding.hatched ? t(lang, 's4.hatched_suffix') : ''})`,
        formattedValue: `${l.secondEncoding.signPrefix}${formatMoneyInScale(l.amount, scale, curr, 2, false, lang)}`,
        benchmarkOrShare: `${t(lang, 's4.ribbon_height')} ${formatFiniteNumber(l.heightPx, 1)} px`,
        tag: periodOut.isHistorical ? 'audited' : 'modeled',
        sourceId: meta.sources[0]!.source_id,
      }));
  }, [sankeyLayout.links, compiledPack, scale, curr, periodOut.isHistorical, meta.sources, lang]);

  const profitWfRows: PlateLedgerRow[] = useMemo(() => {
    if (sankeyLayout.segmentProfitWaterfallStatus === 'undisclosed') {
      return [
        {
          id: 'undisclosed_seg_ebit',
          label: t(lang, 's4.undisclosed_title'),
          formula: 'NA(undisclosed)',
          formattedValue: lang === 'en' ? 'Undisclosed' : '未披露',
          benchmarkOrShare: periodOut.periodId,
          tag: 'audited',
          sourceId: meta.sources[0]!.source_id,
        },
      ];
    }
    return sankeyLayout.segmentProfitWaterfall.map((bar) => ({
      id: bar.id,
      label: bar.label,
      formula: bar.isTotal ? 'Σ(Segments + Elim + HQ)' : lang === 'en' ? 'Segment / Line Contribution' : '分部/科目边际贡献',
      formattedValue: formatMoneyInScale(bar.value, scale, curr, 2, !bar.isTotal, lang),
      benchmarkOrShare: `[${formatFiniteNumber(bar.runningFrom, 2)} → ${formatFiniteNumber(bar.runningTo, 2)}]`,
      tag: periodOut.isHistorical ? 'audited' : 'modeled',
      sourceId: meta.sources[0]!.source_id,
      inspectNodeId: bar.isTotal ? 'acct_consolidated_ebit' : undefined,
    }));
  }, [sankeyLayout, periodOut, scale, curr, meta.sources, lang]);

  const cfWf = sankeyLayout.cashFlowWaterfall;
  const cfLabels = CASHFLOW_BRIDGE_LABELS_I18N[lang];
  const cfBars = useMemo(() => {
    if (cfWf.basis === 'full_fiscal_year' && cfWf.openingCash !== null && cfWf.closingCash !== null) {
      let cur = cfWf.openingCash;
      const items: Array<{ id: string; label: string; val: number; from: number; to: number; isTotal?: boolean }> = [
        { id: 'open_cash', label: cfLabels.open_cash!, val: cur, from: 0, to: cur, isTotal: true },
      ];
      const pushStep = (id: string, label: string, delta: number) => {
        if (Math.abs(delta) < 1e-9 && id === 'fx') return;
        items.push({ id, label, val: delta, from: cur, to: cur + delta });
        cur += delta;
      };
      pushStep('ocf', cfLabels.ocf!, cfWf.gaapOcf);
      pushStep('capex', cfLabels.capex!, -cfWf.capexOutflow);
      if (Math.abs(cfWf.otherInvesting) > 1e-6) {
        pushStep('other_inv', cfLabels.other_inv!, cfWf.otherInvesting);
      }
      pushStep('cff', cfLabels.cff!, cfWf.netFinancing ?? 0);
      pushStep('fx', cfLabels.fx!, cfWf.fxEffect);
      items.push({
        id: 'close_cash',
        label: cfLabels.close_cash!,
        val: cfWf.closingCash,
        from: 0,
        to: cfWf.closingCash,
        isTotal: true,
      });
      return items;
    }
    return [
      { id: 'ocf', label: cfLabels.ocf!, val: cfWf.gaapOcf, from: 0, to: cfWf.gaapOcf },
      {
        id: 'capex',
        label: cfLabels.capex!,
        val: -cfWf.capexOutflow,
        from: cfWf.gaapOcf,
        to: cfWf.gaapOcf - cfWf.capexOutflow,
      },
      {
        id: 'fcf',
        label: cfLabels.fcf!,
        val: cfWf.freeCashFlow,
        from: 0,
        to: cfWf.freeCashFlow,
        isTotal: true,
      },
    ];
  }, [cfWf, cfLabels]);

  const cfRows: PlateLedgerRow[] = useMemo(
    () =>
      cfBars.map((b) => ({
        id: b.id,
        label: b.label,
        formula:
          cfWf.basis === 'full_fiscal_year'
            ? 'Open + OCF − CapEx + OtherInv + CFF + FX = Close (< 1e-4)'
            : 'OCF − CapEx = FCF',
        formattedValue: formatMoneyInScale(b.val, scale, curr, 2, !b.isTotal, lang),
        benchmarkOrShare: `${t(lang, 's4.closure_err')} ${cfWf.closureErrorAbs.toExponential(2)}`,
        tag: periodOut.isHistorical ? 'audited' : 'modeled',
        sourceId: meta.sources[0]!.source_id,
        inspectNodeId: b.id === 'close_cash' ? 'acct_closing_cash' : b.id === 'fcf' ? 'acct_free_cash_flow' : undefined,
      })),
    [cfBars, cfWf, scale, curr, periodOut.isHistorical, meta.sources, lang],
  );

  const rulerRefUnits = Number((80 / Math.max(1e-6, sankeyLayout.pxPerCurrencyUnit)).toFixed(1));
  const rulerPx = Math.round(rulerRefUnits * sankeyLayout.pxPerCurrencyUnit);
  const maxHubErrPx = Math.max(...sankeyLayout.hubs.map((h) => h.balanceErrorPx));

  return (
    <div
      className="below-fold-plates"
      data-testid="stage-S4"
      data-period-id={periodOut.periodId}
      data-max-hub-error-px={maxHubErrPx.toFixed(4)}
      data-waterfall-status={sankeyLayout.segmentProfitWaterfallStatus}
      data-undisclosed-count={sankeyLayout.undisclosedSegmentPlaceholders.length}
      style={{ paddingTop: 14 }}
    >
      {/* S3 -> S4 Frozen Static High-DPR Wide Nameplate Strip + Interactive Peer Pills (MAJ-6, A-11: zero active WebGL!) */}
      {s3FrozenStripDataUrl && (
        <div
          data-testid="s3-frozen-bitmap-strip"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            padding: '8px 12px 10px',
            backgroundColor: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-card)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--ink-secondary)' }}>
              {t(lang, 's4.frozen_strip_title')} ({compiledPack.pack.scene.s3_peer_arena.peers.length})
            </span>
            <button
              type="button"
              className="cmd-btn"
              onClick={escapeBack}
              style={{ height: 24, padding: '0 8px', fontSize: 11 }}
            >
              <ArrowLeft size={11.5} strokeWidth={1.6} />
              <span>{t(lang, 's4.back_to_s3')}</span>
            </button>
          </div>
          <img
            src={s3FrozenStripDataUrl}
            alt="Frozen S3 Peer Nameplate"
            style={{
              width: '100%',
              height: 82,
              objectFit: 'contain',
              display: 'block',
              borderRadius: 4,
              border: '1px solid var(--border)',
              backgroundColor: 'var(--paper)',
            }}
          />
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 6,
            }}
          >
            {(() => {
              const s3Spec = compiledPack.pack.scene.s3_peer_arena;
              const s3Labels = resolveS3ArenaLabels(s3Spec, lang);
              const s3Unit =
                lang === 'en' && s3Spec.metric_ruler_unit === 'sqm'
                  ? 'm²'
                  : s3Spec.metric_ruler_unit;
              return s3Spec.peers.map((peer) => {
                const ratioPct = Math.round(peer.reusable_or_self_owned_ratio * 100);
                const isNeg = isNegativeBenchmarkPeer(peer, s3Spec);
                return (
                  <button
                    key={peer.id}
                    type="button"
                    onClick={escapeBack}
                    className="tabular-nums-mono"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '2px 7px',
                      borderRadius: 'var(--radius-control)',
                      border: `1px solid ${peer.is_subject_company ? 'var(--prussian)' : 'var(--border)'}`,
                      backgroundColor: peer.is_subject_company
                        ? 'var(--prussian-soft)'
                        : 'var(--paper)',
                      color: peer.is_subject_company ? 'var(--prussian)' : 'var(--ink-secondary)',
                      fontSize: 11,
                      fontWeight: peer.is_subject_company ? 700 : 500,
                      cursor: 'pointer',
                    }}
                  >
                    <span>{peer.company_name}</span>
                    <span>
                      {peer.physical_height_or_area_m}
                      {s3Unit}
                    </span>
                    <span
                      style={{
                        color: isNeg ? 'var(--danger)' : 'var(--verdigris)',
                        fontWeight: 700,
                      }}
                    >
                      {s3Labels.ratioShortLabel} {ratioPct}%
                    </span>
                  </button>
                );
              });
            })()}
          </div>
        </div>
      )}

      {/* Snapshot Read-Only Banner when viewing 2026Q3 / TTM / 2026H1 */}
      {activeSnapshot && (
        <div
          data-testid="s4-snapshot-banner"
          style={{
            padding: '10px 14px',
            backgroundColor: 'var(--prussian-soft)',
            border: '1px dashed var(--prussian)',
            borderRadius: 'var(--radius-control)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div style={{ fontWeight: 700, color: 'var(--prussian)' }}>
            {t(lang, 's4.snapshot_banner_prefix')}{activeSnapshot.label} ({t(lang, 's4.snapshot_banner_asof')} {activeSnapshot.period_end})
          </div>
          <div className="tabular-nums-mono" style={{ display: 'flex', gap: 14, fontSize: 12 }}>
            {Object.entries(activeSnapshot.metrics)
              .slice(0, 5)
              .map(([k, cell]) => (
                <span key={k}>
                  <strong>{k}:</strong>{' '}
                  {cell.currency
                    ? formatMoneyInScale(cell.value, cell.scale, cell.currency, 2, false, lang)
                    : formatFiniteNumber(cell.value, 2)}
                </span>
              ))}
          </div>
        </div>
      )}

      {/* Top S4 Controls: SpaceX Consolidated <-> Carveout Toggle + Session-Locked Scale Ruler + Funding Gap Alert */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="cmd-btn"
            data-testid="s4-esc-back-btn"
            onClick={escapeBack}
            title={t(lang, 'topbar.esc_title')}
          >
            <ArrowLeft size={13} strokeWidth={1.5} />
            <span>{t(lang, 's4.esc_back_03')}</span>
          </button>

          <button
            type="button"
            className="cmd-btn active"
            data-testid="s4-drilldown-to-s5-btn"
            onClick={handleDrillToS5}
            title={t(lang, 's4.drill_to_s5')}
          >
            <span>{t(lang, 's4.drill_to_s5')}</span>
            <ArrowUpRight size={13} strokeWidth={1.5} />
          </button>

          {s4Spec.supports_carveout_toggle && s4Spec.carveout_toggle_labels && (
            <button
              type="button"
              data-testid="s4-carveout-toggle"
              className={`cmd-btn ${s4CarveoutEnabled ? 'active' : ''}`}
              onClick={() => setS4CarveoutEnabled(!s4CarveoutEnabled)}
            >
              <SplitSquareHorizontal size={14} strokeWidth={1.5} />
              <span>
                {s4CarveoutEnabled
                  ? s4Spec.carveout_toggle_labels.carveout_label
                  : s4Spec.carveout_toggle_labels.consolidated_label}
              </span>
            </button>
          )}

          {s4CarveoutEnabled && (
            <span
              className="tabular-nums-mono"
              style={{
                padding: '4px 10px',
                borderRadius: 'var(--radius-control)',
                backgroundColor: 'var(--verdigris-soft)',
                border: '1px solid var(--verdigris)',
                color: 'var(--verdigris)',
                fontWeight: 700,
                fontSize: 12,
              }}
            >
              {t(lang, 's4.carveout_prefix')}{t(lang, 's4.carveout_rev')}{' '}
              {formatMoneyInScale(periodOut.carveoutSummary.revenue, scale, curr, 2, false, lang)} ·{' '}
              {t(lang, 's4.carveout_ebit')}{' '}
              {formatMoneyInScale(periodOut.carveoutSummary.operatingIncome, scale, curr, 2, true, lang)} ·
              CapEx {formatMoneyInScale(periodOut.carveoutSummary.capex, scale, curr, 2, false, lang)}
            </span>
          )}

          {periodOut.balanceSheet.cashAndEquivalents.status === 'constrained' && (
            <CellStateBadge cell={periodOut.balanceSheet.cashAndEquivalents} />
          )}
        </div>

        {/* Session-Locked Scale Ruler Bar */}
        <div
          className="tabular-nums-mono"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 11.5,
            color: 'var(--ink-secondary)',
            padding: '4px 10px',
            backgroundColor: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-control)',
          }}
        >
          <span>
            {t(lang, 's4.ruler_label')}{' '}
            {sankeyLayout.scaleInfo.reScaled ? t(lang, 's4.ruler_rescaled') : t(lang, 's4.ruler_locked')}:
          </span>
          <span
            style={{
              display: 'inline-block',
              width: Math.max(24, Math.min(110, rulerPx)),
              height: 6,
              backgroundColor: 'var(--prussian)',
              borderRadius: 2,
            }}
          />
          <strong>
            = {formatMoneyInScale(rulerRefUnits, scale, curr, 1, false, lang)}
          </strong>
          <span style={{ color: 'var(--verdigris)' }}>
            {t(lang, 's4.hub_err_prefix')} {maxHubErrPx.toFixed(4)} px ≤ 0.5px
          </span>
        </div>
      </div>

      {/* Primary Plate 1: Full-Width Deterministic Balanced Sankey + Isolated Off-Statement Box */}
      <AnatomyPlateCard
        plateId="s4-balanced-sankey"
        title={`${t(lang, 's4.sankey_title')} (${periodOut.periodId} · ${t(lang, 's1.unit_label')} ${unitText} · ${t(lang, 's4.sankey_subtitle')})`}
        primaryTag={periodOut.isHistorical ? 'audited' : 'modeled'}
        primarySourceId={meta.sources[0]?.source_id}
        tableRows={sankeyLedgerRows}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Statutory Statement Dashed Boundary */}
          <div
            style={{
              border: '1px dashed var(--border-strong)',
              borderRadius: 'var(--radius-control)',
              padding: '10px 12px 6px',
              position: 'relative',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                fontSize: 11,
                fontWeight: 700,
                color: 'var(--ink-muted)',
                marginBottom: 4,
              }}
            >
              <span>{t(lang, 's4.gaap_border_label')}</span>
              <span style={{ color: 'var(--prussian)' }}>
                {t(lang, 's4.drill_hint')}
              </span>
            </div>
            <DeterministicBalancedSankeySvg
              layout={sankeyLayout}
              scale={scale}
              currency={curr}
              carveoutHighlight={s4CarveoutEnabled}
              compiledPack={compiledPack}
              lang={lang}
              onDrillToS5={handleDrillToS5}
            />
          </div>

          {/* Strictly Outside Statement Boundary: Off-Statement Metrics (SpaceX $63B Backlog / Mixue 785亿 GMV) */}
          {offStatementCards.length > 0 && (
            <div
              data-testid="s4-off-statement-boundary-box"
              style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${offStatementCards.length}, minmax(0, 1fr))`,
                gap: 12,
              }}
            >
              {offStatementCards.map(({ metric, cell, periodKey }) => (
                <div
                  key={metric.id}
                  style={{
                    padding: '10px 14px',
                    borderRadius: 'var(--radius-control)',
                    border: '1.5px dashed var(--ochre)',
                    backgroundColor: 'color-mix(in srgb, var(--ochre-soft) 38%, var(--surface))',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 14,
                  }}
                >
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        fontWeight: 700,
                        fontSize: 12.5,
                        color: 'var(--ochre)',
                      }}
                    >
                      <ShieldAlert size={14} strokeWidth={1.5} />
                      <span>{t(lang, 's4.off_stmt_prefix')}{metric.label}</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 2 }}>
                      {metric.boundary_warning}
                    </div>
                  </div>

                  {cell && (
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div
                        className="tabular-nums-mono"
                        style={{ fontSize: 19, fontWeight: 700, color: 'var(--ochre)' }}
                      >
                        {formatMoneyInScale(cell.value, cell.scale, cell.currency, 2, false, lang)}
                      </div>
                      <div className="tabular-nums-mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                        {t(lang, 's4.as_of_point')} {periodKey}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </AnatomyPlateCard>

      {/* Below-the-fold Dual Waterfalls: Reconciled Segment Profit Waterfall + Closed Cash Flow Roll-Forward */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: 16,
        }}
      >
        <AnatomyPlateCard
          plateId="s4-segment-waterfall"
          title={`${t(lang, 's4.profit_wf_title')} (${periodOut.periodId})`}
          primaryTag={periodOut.isHistorical ? 'audited' : 'modeled'}
          primarySourceId={meta.sources[0]?.source_id}
          tableRows={profitWfRows}
        >
          {sankeyLayout.segmentProfitWaterfallStatus === 'undisclosed' ? (
            <div
              data-testid="s4-undisclosed-waterfall-placeholder"
              style={{
                height: 230,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1px dashed var(--border-strong)',
                borderRadius: 'var(--radius-control)',
                backgroundImage:
                  'repeating-linear-gradient(45deg, transparent, transparent 8px, var(--subtle) 8px, var(--subtle) 14px)',
                color: 'var(--ink-secondary)',
                fontWeight: 600,
                padding: 20,
                textAlign: 'center',
              }}
            >
              <div>{periodOut.periodId} {t(lang, 's4.undisclosed_title')}</div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 4 }}>
                {t(lang, 's4.undisclosed_sub')}
              </div>
            </div>
          ) : (
            <BridgeWaterfallSvg
              bars={sankeyLayout.segmentProfitWaterfall.map((b) => ({
                id: b.id,
                label: b.label,
                val: b.value,
                from: b.runningFrom,
                to: b.runningTo,
                isTotal: b.isTotal,
              }))}
              scale={scale}
              currency={curr}
              lang={lang}
            />
          )}
        </AnatomyPlateCard>

        <AnatomyPlateCard
          plateId="s4-cashflow-waterfall"
          title={`${t(lang, 's4.cf_wf_title')} (${periodOut.periodId}${periodOut.isStubPeriod ? t(lang, 's4.cf_wf_stub_tag') : ''})`}
          primaryTag={periodOut.isHistorical ? 'audited' : 'modeled'}
          primarySourceId={meta.sources[0]?.source_id}
          tableRows={cfRows}
        >
          <BridgeWaterfallSvg bars={cfBars} scale={scale} currency={curr} lang={lang} />
        </AnatomyPlateCard>
      </div>
    </div>
  );
};

function prettySankeyNodeName(
  rawId: string,
  cp: ReturnType<typeof useWorkbenchStore.getState>['compiledPack'],
  lang: UiLang = 'zh',
): string {
  if (rawId.startsWith('seg_')) {
    const segId = rawId.slice(4);
    const found = cp.pack.model.accounting.segments.find((s) => s.id === segId);
    return found ? found.label : segId;
  }
  return SANKEY_NODE_LABELS_I18N[lang][rawId] ?? rawId;
}

function estimateSvgLabelWidth(text: string, fontSize: number, lang: UiLang = 'zh'): number {
  let w = 0;
  const latinFactor = lang === 'en' ? 0.7 : 0.62;
  for (let i = 0; i < text.length; i++) {
    w += text.charCodeAt(i) > 0x2e80 ? fontSize * 1.04 : fontSize * latinFactor;
  }
  return Math.ceil(w + (lang === 'en' ? 8 : 0));
}

const DeterministicBalancedSankeySvg: React.FC<{
  readonly layout: S4DeterministicLedgerLayout;
  readonly scale: number;
  readonly currency: string;
  readonly carveoutHighlight: boolean;
  readonly compiledPack: ReturnType<typeof useWorkbenchStore.getState>['compiledPack'];
  readonly lang: UiLang;
  readonly onDrillToS5: () => void;
}> = ({ layout, scale, currency, carveoutHighlight, compiledPack, lang, onDrillToS5 }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState<number>(760);
  const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);

  // Measure actual CSS container width so SVG viewBox renders at exact 1:1 CSS pixels (MAJ-7: font >= 11.5px even at 1280px!)
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const sync = () => {
      const w = Math.floor(el.getBoundingClientRect().width);
      if (w >= 320) {
        setMeasuredWidth((prev) => (Math.abs(prev - w) <= 1 ? prev : w));
      }
    };
    sync();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => sync());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = Math.max(540, measuredWidth);
  const compactMode = W < 960;
  const labelFontSize = compactMode ? 11.5 : 12;
  const hubFontSize = compactMode ? 12 : 12.5;
  const lineGapPx = 14;
  const barHubW = compactMode ? 12 : 14;
  const barNodeW = compactMode ? 9 : 11;

  // Responsive horizontal column anchors preserving proportional spacing across 597px..1240px!
  const leftBarX = 8;
  const hub1X = Math.round(W * 0.295);
  const col2X = Math.round(W * 0.415);
  const hub2X = Math.round(W * 0.53);
  const col3X = Math.round(W * 0.64);
  const hub3X = Math.round(W * 0.745);
  const col4X = Math.round(W * 0.855);

  // Preserve Stage 1 exact proportional vertical hub heights (`balanceErrorPx <= 0.5px`)
  const maxHubTotal = Math.max(
    1,
    ...layout.hubs.map((h) => Math.max(h.totalInflow, h.totalOutflow)),
  );
  const renderPxPerUnit = Math.min(layout.pxPerCurrencyUnit, 158 / maxHubTotal);
  const activeLinks = layout.links.filter((l) => l.amount > 1e-9);

  const hubPos: Record<string, { x: number; yTop: number; totalH: number }> = {
    gross_balance_hub: {
      x: hub1X,
      yTop: 120,
      totalH: Math.max(8, layout.hubs[0]!.totalInflow * renderPxPerUnit),
    },
    operating_balance_hub: {
      x: hub2X,
      yTop: lang === 'en' ? 176 : 152,
      totalH: Math.max(8, layout.hubs[1]!.totalInflow * renderPxPerUnit),
    },
    net_income_balance_hub: {
      x: hub3X,
      yTop: lang === 'en' ? 278 : 184,
      totalH: Math.max(8, layout.hubs[2]!.totalInflow * renderPxPerUnit),
    },
  };

  const inCursor: Record<string, number> = {
    gross_balance_hub: hubPos.gross_balance_hub!.yTop,
    operating_balance_hub: hubPos.operating_balance_hub!.yTop,
    net_income_balance_hub: hubPos.net_income_balance_hub!.yTop,
  };
  const outCursor: Record<string, number> = {
    gross_balance_hub: hubPos.gross_balance_hub!.yTop,
    operating_balance_hub: hubPos.operating_balance_hub!.yTop,
    net_income_balance_hub: hubPos.net_income_balance_hub!.yTop,
  };

  let leftSourceY = 66;
  let midSinkCol2Y = 30;
  let midSinkCol3Y = lang === 'en' ? 14 : 26;
  let rightSinkCol4Y = 42;
  const subInflowCursor: Record<string, number> = {
    gross_balance_hub: hubPos.gross_balance_hub!.yTop + hubPos.gross_balance_hub!.totalH + 34,
    operating_balance_hub: hubPos.operating_balance_hub!.yTop + hubPos.operating_balance_hub!.totalH + 34,
    net_income_balance_hub: hubPos.net_income_balance_hub!.yTop + hubPos.net_income_balance_hub!.totalH + 34,
  };

  const nodeBoxes = new Map<
    string,
    {
      x: number;
      y: number;
      h: number;
      label: string;
      amount: number;
      encoding: BalancedSankeyLink['encoding'];
      colGroup: 'left' | 'hub' | 'col2' | 'col3' | 'col4' | 'below';
    }
  >();

  const hubDisplayLabel: Record<string, string> =
    lang === 'en'
      ? {
          gross_balance_hub: 'Total Revenue',
          operating_balance_hub: 'Gross Profit',
          net_income_balance_hub: 'EBIT / Pre-Tax',
        }
      : {
          gross_balance_hub: '总营收汇流',
          operating_balance_hub: '毛利分配',
          net_income_balance_hub: '营业利润/税前',
        };

  for (const h of layout.hubs) {
    const hp = hubPos[h.hubId]!;
    nodeBoxes.set(h.hubId, {
      x: hp.x,
      y: hp.yTop,
      h: hp.totalH,
      label: hubDisplayLabel[h.hubId] ?? h.label,
      amount: h.totalInflow,
      encoding: 'revenue_cobalt',
      colGroup: 'hub',
    });
  }

  const nodeVStep = compactMode ? 24 : 20;
  const subOffsetX = Math.max(82, Math.round(W * 0.12));

  const ribbons = activeLinks.map((lnk) => {
    const h = Math.max(2, lnk.amount * renderPxPerUnit);
    let x0 = leftBarX + barNodeW;
    let y0 = 66;
    let x1 = col4X;
    let y1 = 66;

    // Source endpoint
    if (lnk.source in hubPos) {
      x0 = hubPos[lnk.source]!.x + barHubW;
      y0 = outCursor[lnk.source]!;
      outCursor[lnk.source]! += h;
    } else if (lnk.secondEncoding.position === 'bottom_inject') {
      const targetHub = hubPos[lnk.target]!;
      x0 = Math.max(leftBarX + barNodeW + 12, targetHub.x - subOffsetX);
      y0 = subInflowCursor[lnk.target] ?? targetHub.yTop + targetHub.totalH + 34;
      subInflowCursor[lnk.target] = y0 + Math.max(h, 16) + nodeVStep;
      nodeBoxes.set(lnk.source, {
        x: x0 - barNodeW,
        y: y0,
        h,
        label: prettySankeyNodeName(lnk.source, compiledPack, lang),
        amount: lnk.amount,
        encoding: lnk.encoding,
        colGroup: 'below',
      });
    } else if (lnk.target === 'gross_balance_hub') {
      x0 = leftBarX + barNodeW;
      y0 = leftSourceY;
      leftSourceY += Math.max(h, 18) + nodeVStep;
      nodeBoxes.set(lnk.source, {
        x: leftBarX,
        y: y0,
        h,
        label: prettySankeyNodeName(lnk.source, compiledPack, lang),
        amount: lnk.amount,
        encoding: lnk.encoding,
        colGroup: 'left',
      });
    } else {
      const targetHub = hubPos[lnk.target]!;
      x0 = Math.max(leftBarX + barNodeW + 12, targetHub.x - subOffsetX);
      y0 = subInflowCursor[lnk.target] ?? targetHub.yTop + targetHub.totalH + 34;
      subInflowCursor[lnk.target] = y0 + Math.max(h, 16) + nodeVStep;
      nodeBoxes.set(lnk.source, {
        x: x0 - barNodeW,
        y: y0,
        h,
        label: prettySankeyNodeName(lnk.source, compiledPack, lang),
        amount: lnk.amount,
        encoding: lnk.encoding,
        colGroup: 'below',
      });
    }

    // Target endpoint
    if (lnk.target in hubPos) {
      x1 = hubPos[lnk.target]!.x;
      y1 = inCursor[lnk.target]!;
      inCursor[lnk.target]! += h;
    } else if (lnk.source === 'gross_balance_hub') {
      x1 = col2X;
      y1 = midSinkCol2Y;
      midSinkCol2Y += Math.max(h, 18) + nodeVStep;
      nodeBoxes.set(lnk.target, {
        x: x1,
        y: y1,
        h,
        label: prettySankeyNodeName(lnk.target, compiledPack, lang),
        amount: lnk.amount,
        encoding: lnk.encoding,
        colGroup: 'col2',
      });
    } else if (lnk.source === 'operating_balance_hub') {
      x1 = col3X;
      y1 = midSinkCol3Y;
      midSinkCol3Y += Math.max(h, 18) + nodeVStep;
      nodeBoxes.set(lnk.target, {
        x: x1,
        y: y1,
        h,
        label: prettySankeyNodeName(lnk.target, compiledPack, lang),
        amount: lnk.amount,
        encoding: lnk.encoding,
        colGroup: 'col3',
      });
    } else {
      x1 = col4X;
      y1 = rightSinkCol4Y;
      rightSinkCol4Y += Math.max(h, 18) + nodeVStep + 6;
      nodeBoxes.set(lnk.target, {
        x: x1,
        y: y1,
        h,
        label: prettySankeyNodeName(lnk.target, compiledPack, lang),
        amount: lnk.amount,
        encoding: lnk.encoding,
        colGroup: 'col4',
      });
    }

    const mx = (x0 + x1) * 0.5;
    const d = `M ${x0} ${y0} C ${mx} ${y0}, ${mx} ${y1}, ${x1} ${y1} L ${x1} ${
      y1 + h
    } C ${mx} ${y1 + h}, ${mx} ${y0 + h}, ${x0} ${y0 + h} Z`;

    const segId = lnk.source.startsWith('seg_') ? lnk.source.slice(4) : null;
    const segSpec = segId
      ? compiledPack.pack.model.accounting.segments.find((s) => s.id === segId)
      : null;
    const dimmedByCarveout =
      carveoutHighlight && segSpec !== undefined && segSpec !== null && !segSpec.include_in_carveout;

    return { lnk, d, dimmedByCarveout };
  });

  // Deterministic 2D label layout & AABB collision avoidance so ZERO labels overlap, clip, or cover hub bars (MAJ-7)!
  interface PlacedSankeyLabel {
    nid: string;
    x: number;
    yTop: number;
    anchor: 'start' | 'middle' | 'end';
    lines: readonly string[];
    valText: string;
    inlineSingleLine: boolean;
    fontSize: number;
    bboxX0: number;
    bboxX1: number;
    bboxH: number;
    maxYTop?: number;
  }

  const wrapLabelLines = (text: string, maxPx: number, fs: number): string[] => {
    if (estimateSvgLabelWidth(text, fs, lang) <= maxPx) return [text];
    const parenIdx = text.search(/[（(]/);
    if (parenIdx > 2 && estimateSvgLabelWidth(text.slice(0, parenIdx).trim(), fs, lang) <= maxPx) {
      const part1 = text.slice(0, parenIdx).trim();
      const part2 = text.slice(parenIdx).trim();
      if (estimateSvgLabelWidth(part2, fs, lang) <= maxPx * 1.15) {
        return [part1, part2];
      }
    }
    const mid = Math.ceil(text.length * 0.52);
    const spaceNear = text.lastIndexOf(' ', mid + 2);
    const splitAt = spaceNear > 3 ? spaceNear : mid;
    return [text.slice(0, splitAt).trim(), text.slice(splitAt).trim()].filter(Boolean);
  };

  const placedLabels: PlacedSankeyLabel[] = [];
  for (const [nid, box] of nodeBoxes.entries()) {
    const isHub = nid in hubPos;
    const signPrefix =
      box.encoding === 'deficit_red_hatched_up' || box.encoding === 'cost_slate_right'
        ? '−'
        : '+';
    // Card header explicitly states "Unit: 100M CNY"; omit repeated "(100M)" inside compact EN SVG labels for crisp legibility
    const rawMoneyText = formatMoneyInScale(box.amount, scale, currency, 2, false, lang);
    const compactMoneyText =
      lang === 'en' ? rawMoneyText.replace(/\s*\((?:100M|10K)\)$/, '') : rawMoneyText;
    const valText = `${isHub ? '' : signPrefix}${compactMoneyText}`;
    const fontSize = isHub ? hubFontSize : labelFontSize;

    const maxLabelColW =
      box.colGroup === 'left'
        ? Math.max(105, hub1X - (leftBarX + barNodeW + 10))
        : box.colGroup === 'col4'
          ? Math.max(82, W - (col4X + barNodeW + 10))
          : box.colGroup === 'col3' && lang === 'en'
            ? Math.min(155, Math.max(82, col4X - (col3X + barNodeW + 14)))
            : 155;

    const singleW = estimateSvgLabelWidth(`${box.label} ${valText}`, fontSize, lang);
    const inlineSingleLine = !compactMode && !isHub && box.colGroup !== 'col4' && singleW <= maxLabelColW;
    const lines = inlineSingleLine ? [box.label] : wrapLabelLines(box.label, maxLabelColW, fontSize);
    const estW = inlineSingleLine
      ? singleW
      : Math.max(
          ...lines.map((ln) => estimateSvgLabelWidth(ln, fontSize, lang)),
          estimateSvgLabelWidth(valText, fontSize, lang),
        );
    const totalLines = inlineSingleLine ? 1 : lines.length + 1;
    const bboxH = Math.ceil(fontSize + (totalLines - 1) * lineGapPx + (lang === 'en' ? 9 : 5));

    let x: number;
    let anchor: 'start' | 'middle' | 'end';
    let yTop: number;
    let maxYTop: number | undefined;

    if (isHub) {
      if (nid === 'net_income_balance_hub') {
        x = box.x + barHubW;
        anchor = 'end';
      } else {
        x = box.x + barHubW * 0.5;
        anchor = 'middle';
      }
      // Strictly ABOVE hub bar so hub label NEVER covers its own black bar!
      yTop = box.y - bboxH - 7;
      maxYTop = box.y - bboxH - 5;
    } else if (box.colGroup === 'col4') {
      const rightSpace = W - (box.x + barNodeW + 6) - 6;
      if (estW <= rightSpace) {
        x = box.x + barNodeW + 6;
        anchor = 'start';
      } else {
        x = W - 6;
        anchor = 'end';
      }
      yTop = box.y + Math.max(0, (box.h - bboxH) * 0.5);
    } else {
      x = box.x + barNodeW + 6;
      anchor = 'start';
      yTop = box.y + Math.max(0, (box.h - bboxH) * 0.5);
    }

    let bboxX0 = anchor === 'start' ? x : anchor === 'middle' ? x - estW * 0.5 : x - estW;
    let bboxX1 = bboxX0 + estW;
    if (bboxX0 < 6) {
      const shift = 6 - bboxX0;
      x += shift;
      bboxX0 += shift;
      bboxX1 += shift;
    } else if (bboxX1 > W - 6) {
      const shift = W - 6 - bboxX1;
      x += shift;
      bboxX0 += shift;
      bboxX1 += shift;
    }

    placedLabels.push({
      nid,
      x: Math.round(x),
      yTop: Math.max(4, Math.round(yTop)),
      anchor,
      lines,
      valText,
      inlineSingleLine,
      fontSize,
      bboxX0,
      bboxX1,
      bboxH,
      maxYTop,
    });
  }

  // Multi-pass pairwise AABB vertical de-overlap solver (respecting hub maxYTop ceiling so hubs stay clear of their bars!)
  const maxPasses = lang === 'en' ? 18 : 10;
  const oxThreshold = lang === 'en' ? -12 : -4;
  const gapNeeded = lang === 'en' ? 6 : 4;
  placedLabels.sort((a, b) => a.yTop - b.yTop);
  for (let pass = 0; pass < maxPasses; pass++) {
    if (lang === 'en') placedLabels.sort((a, b) => a.yTop - b.yTop);
    let moved = false;
    for (let i = 0; i < placedLabels.length; i++) {
      for (let j = i + 1; j < placedLabels.length; j++) {
        const a = placedLabels[i]!;
        const b = placedLabels[j]!;
        const ox = Math.min(a.bboxX1, b.bboxX1) - Math.max(a.bboxX0, b.bboxX0);
        if (ox <= oxThreshold) continue;
        const overlapY = a.yTop + a.bboxH + gapNeeded - b.yTop;
        if (overlapY > 0) {
          if (b.maxYTop !== undefined && b.yTop + overlapY > b.maxYTop) {
            const nextA = Math.max(4, a.yTop - overlapY);
            if (nextA < a.yTop) {
              a.yTop = nextA;
              moved = true;
            }
          } else if (a.maxYTop !== undefined && a.yTop - Math.ceil(overlapY * 0.5) >= 4) {
            const up = Math.ceil(overlapY * 0.5);
            a.yTop -= up;
            b.yTop += overlapY - up;
            moved = true;
          } else {
            b.yTop += overlapY;
            moved = true;
          }
        }
      }
    }
    if (!moved) break;
  }

  const labelByNid = new Map(placedLabels.map((l) => [l.nid, l]));
  const maxBoxBottom = Math.max(
    380,
    ...Array.from(nodeBoxes.values()).map((b) => b.y + b.h + 18),
    ...placedLabels.map((l) => l.yTop + l.bboxH + 14),
  );
  const H = Math.ceil(maxBoxBottom);

  const fillForEncoding = (enc: BalancedSankeyLink['encoding']): string => {
    switch (enc) {
      case 'revenue_cobalt':
        return 'var(--prussian)';
      case 'profit_green_right':
        return 'var(--verdigris)';
      case 'deficit_red_hatched_up':
        return 'url(#sankey-deficit-hatch)';
      case 'undisclosed_hatched_grey':
        return 'url(#sankey-undisclosed-hatch)';
      case 'cost_slate_right':
        return 'var(--ink-muted)';
    }
  };

  return (
    <div ref={containerRef} style={{ width: '100%' }}>
      <svg
        data-testid="s4-sankey-svg"
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        style={{ display: 'block', width: '100%', height: H }}
      >
        <defs>
          <pattern
            id="sankey-deficit-hatch"
            width="7"
            height="7"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="7" height="7" fill="var(--danger-soft)" />
            <line x1="0" y1="0" x2="0" y2="7" stroke="var(--danger)" strokeWidth="2" />
          </pattern>
          <pattern
            id="sankey-undisclosed-hatch"
            width="7"
            height="7"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="7" height="7" fill="var(--subtle)" />
            <line x1="0" y1="0" x2="0" y2="7" stroke="var(--ink-muted)" strokeWidth="1.6" />
          </pattern>
        </defs>

        {/* Ribbons */}
        {ribbons.map(({ lnk, d, dimmedByCarveout }) => {
          const isHi =
            hoveredItemId === lnk.id || hoveredItemId === lnk.source || hoveredItemId === lnk.target;
          return (
            <path
              key={lnk.id}
              data-testid={`s4-sankey-link-${lnk.id}`}
              d={d}
              fill={fillForEncoding(lnk.encoding)}
              opacity={
                dimmedByCarveout
                  ? 0.14
                  : isHi
                    ? 0.78
                    : lnk.secondEncoding.hatched
                      ? 0.92
                      : 0.36
              }
              stroke={
                isHi
                  ? 'var(--prussian)'
                  : lnk.encoding === 'deficit_red_hatched_up'
                    ? 'var(--danger)'
                    : lnk.encoding === 'undisclosed_hatched_grey'
                      ? 'var(--ink-muted)'
                      : 'none'
              }
              strokeWidth={isHi ? 1.2 : lnk.secondEncoding.hatched ? 0.8 : 0}
              style={{ cursor: 'pointer', transition: 'opacity 100ms ease' }}
              onMouseEnter={() => setHoveredItemId(lnk.id)}
              onMouseLeave={() => setHoveredItemId(null)}
              onClick={onDrillToS5}
            >
              <title>{`${prettySankeyNodeName(lnk.source, compiledPack, lang)} → ${prettySankeyNodeName(lnk.target, compiledPack, lang)} · ${lang === 'en' ? 'Click to drill into 05 Scaling' : '点击钻取 → 05 规模运转'}`}</title>
            </path>
          );
        })}

        {/* Node Bars & Crisp 1:1 CSS Pixel Tabular Labels (Zero Collisions, >= 11.5px!) */}
        {Array.from(nodeBoxes.entries()).map(([nid, box]) => {
          const isHub = nid in hubPos;
          const barW = isHub ? barHubW : barNodeW;
          const barColor =
            box.encoding === 'deficit_red_hatched_up'
              ? 'var(--danger)'
              : box.encoding === 'profit_green_right'
                ? 'var(--verdigris)'
                : box.encoding === 'undisclosed_hatched_grey'
                  ? 'var(--ink-muted)'
                  : isHub
                    ? 'var(--ink)'
                    : 'var(--prussian)';
          const isNodeHi = hoveredItemId === nid;
          const lbl = labelByNid.get(nid)!;
          const baselineY = lbl.yTop + lbl.fontSize;

          return (
            <g
              key={nid}
              data-testid={`s4-sankey-node-${nid}`}
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setHoveredItemId(nid)}
              onMouseLeave={() => setHoveredItemId(null)}
              onClick={onDrillToS5}
            >
              <title>{`${box.label} (${formatMoneyInScale(box.amount, scale, currency, 2, false, lang)}) · ${lang === 'en' ? 'Click to drill into 05 Scaling' : '点击钻取 → 05 规模运转'}`}</title>
              <rect
                x={Math.min(box.x - 4, lbl.bboxX0 - 2)}
                y={Math.min(box.y - 4, lbl.yTop - 2)}
                width={Math.max(barW + 8, Math.max(box.x + barW, lbl.bboxX1) - Math.min(box.x - 4, lbl.bboxX0 - 2) + 4)}
                height={Math.max(box.h + 8, Math.max(box.y + box.h, lbl.yTop + lbl.bboxH) - Math.min(box.y - 4, lbl.yTop - 2) + 4)}
                fill="rgba(0,0,0,0)"
              />
              <rect
                data-testid={`s4-sankey-bar-${nid}`}
                x={box.x}
                y={box.y}
                width={barW}
                height={Math.max(4, box.h)}
                rx={1.5}
                fill={
                  box.encoding === 'undisclosed_hatched_grey'
                    ? 'url(#sankey-undisclosed-hatch)'
                    : barColor
                }
                stroke={
                  isNodeHi
                    ? 'var(--prussian)'
                    : box.encoding === 'undisclosed_hatched_grey'
                      ? 'var(--ink-muted)'
                      : 'none'
                }
                strokeWidth={isNodeHi ? 1.6 : 1}
              />
              <text
                x={lbl.x}
                y={baselineY}
                textAnchor={lbl.anchor}
                fill="var(--ink)"
                fontSize={lbl.fontSize}
                fontWeight={isHub ? 700 : 600}
                style={{
                  paintOrder: 'stroke',
                  stroke: 'var(--surface)',
                  strokeWidth: 3.4,
                  strokeLinejoin: 'round',
                }}
              >
                {lbl.inlineSingleLine ? (
                  <>
                    {lbl.lines[0]}{' '}
                    <tspan className="tabular-nums-mono" fill={barColor} fontWeight={700}>
                      {lbl.valText}
                    </tspan>
                  </>
                ) : (
                  <>
                    {lbl.lines.map((ln, lnIdx) => (
                      <tspan key={lnIdx} x={lbl.x} dy={lnIdx === 0 ? 0 : lineGapPx}>
                        {ln}
                      </tspan>
                    ))}
                    <tspan
                      x={lbl.x}
                      dy={lineGapPx}
                      className="tabular-nums-mono"
                      fill={barColor}
                      fontWeight={700}
                    >
                      {lbl.valText}
                    </tspan>
                  </>
                )}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const BridgeWaterfallSvg: React.FC<{
  readonly bars: ReadonlyArray<{
    id: string;
    label: string;
    val: number;
    from: number;
    to: number;
    isTotal?: boolean;
  }>;
  readonly scale: number;
  readonly currency: string;
  readonly lang?: UiLang;
}> = ({ bars, scale, currency, lang = 'zh' }) => {
  if (bars.length === 0) return null;
  const w = 460;
  const h = 240;
  const padLeft = 52;
  const padRight = 16;
  const padTop = 24;
  const padBottom = 46; // >= 36px per design-system rule!
  const plotH = h - padTop - padBottom;

  const allY = bars.flatMap((b) => [0, b.from, b.to]);
  const minV = Math.min(0, ...allY);
  const maxV = Math.max(1, ...allY);
  const padSpan = Math.max(0.5, (maxV - minV) * 0.14);
  const yScale = scaleLinear()
    .domain([minV < 0 ? minV - padSpan : 0, maxV + padSpan])
    .range([padTop + plotH, padTop]);

  const ticks = yScale.ticks(4);
  const zeroY = yScale(0);
  const stepX = (w - padLeft - padRight) / bars.length;

  return (
    <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: 'block' }}>
      <defs>
        <pattern
          id="wf-neg-hatch"
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="6" height="6" fill="var(--danger-soft)" />
          <line x1="0" y1="0" x2="0" y2="6" stroke="var(--danger)" strokeWidth="1.8" />
        </pattern>
      </defs>

      {ticks.map((tk) => {
        const y = yScale(tk);
        return (
          <g key={tk}>
            <line
              x1={padLeft}
              y1={y}
              x2={w - padRight}
              y2={y}
              stroke="var(--border)"
              strokeDasharray="3 3"
            />
            <text
              x={padLeft - 6}
              y={y + 4}
              textAnchor="end"
              fontSize={10.5}
              fill="var(--ink-muted)"
              className="tabular-nums-mono"
            >
              {formatFiniteNumber(tk, 1)}
            </text>
          </g>
        );
      })}

      {/* Explicit Zero Baseline */}
      <line
        x1={padLeft}
        y1={zeroY}
        x2={w - padRight}
        y2={zeroY}
        stroke="var(--ink)"
        strokeWidth={1.25}
      />

      {bars.map((b, i) => {
        const cx = padLeft + i * stepX + stepX * 0.5;
        const bw = Math.min(44, stepX * 0.62);
        const yTop = yScale(Math.max(b.from, b.to));
        const yBot = yScale(Math.min(b.from, b.to));
        const barH = Math.max(2, yBot - yTop);
        const isNeg = !b.isTotal && b.val < 0;
        const fill = b.isTotal
          ? 'var(--prussian)'
          : isNeg
            ? 'url(#wf-neg-hatch)'
            : 'var(--verdigris)';
        const stroke = b.isTotal
          ? 'var(--prussian)'
          : isNeg
            ? 'var(--danger)'
            : 'var(--verdigris)';
        const next = bars[i + 1];

        return (
          <g key={b.id}>
            <rect
              x={cx - bw / 2}
              y={yTop}
              width={bw}
              height={barH}
              fill={fill}
              stroke={stroke}
              strokeWidth={1.1}
              rx={1.5}
            />
            {/* Horizontal Dashed Step Connector */}
            {next && (
              <line
                x1={cx + bw / 2}
                y1={yScale(b.to)}
                x2={padLeft + (i + 1) * stepX + stepX * 0.5 - bw / 2}
                y2={yScale(b.to)}
                stroke="var(--ink-muted)"
                strokeDasharray="3 2"
                strokeWidth={1}
              />
            )}
            <text
              x={cx}
              y={b.to >= b.from ? yTop - 5 : yBot + 12}
              textAnchor="middle"
              fontSize={10}
              fontWeight={700}
              fill={isNeg ? 'var(--danger)' : 'var(--ink)'}
              className="tabular-nums-mono"
            >
              {formatMoneyInScale(b.val, scale, currency, 1, !b.isTotal, lang)}
            </text>
            <text
              x={cx}
              y={padTop + plotH + 15}
              textAnchor="middle"
              fontSize={9.5}
              fill="var(--ink-secondary)"
              fontWeight={600}
            >
              {(() => {
                const maxUnits = Math.max(4.6, (stepX - 6) / 9.5);
                const tokenUnits = (s: string) => {
                  let u = 0;
                  for (let k = 0; k < s.length; k++) {
                    u += s.charCodeAt(k) > 0x2e80 ? 1.0 : 0.56;
                  }
                  return u;
                };
                if (tokenUnits(b.label) <= maxUnits) {
                  return b.label;
                }
                const tokens = b.label.match(/[A-Za-z0-9.[\]+\-]+|\s+|./gu) ?? [];
                let line1 = '';
                let u1 = 0;
                let idx = 0;
                while (idx < tokens.length) {
                  const tk = tokens[idx]!;
                  const tu = tokenUnits(tk);
                  if (u1 > 0 && u1 + tu > maxUnits) break;
                  line1 += tk;
                  u1 += tu;
                  idx++;
                }
                let line2 = '';
                let u2 = 0;
                while (idx < tokens.length) {
                  const tk = tokens[idx]!;
                  const tu = tokenUnits(tk);
                  if (u2 === 0 && /^\s+$/.test(tk)) {
                    idx++;
                    continue;
                  }
                  if (u2 > 0 && u2 + tu > maxUnits) break;
                  line2 += tk;
                  u2 += tu;
                  idx++;
                }
                const l1 = line1.trim();
                const l2 = line2.trim();
                if (!l2) return l1;
                return (
                  <>
                    <tspan x={cx} dy={0}>
                      {l1}
                    </tspan>
                    <tspan x={cx} dy={12}>
                      {l2}
                    </tspan>
                  </>
                );
              })()}
            </text>
          </g>
        );
      })}
    </svg>
  );
};
