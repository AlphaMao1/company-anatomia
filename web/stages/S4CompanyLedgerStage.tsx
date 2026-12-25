import React, { useCallback, useMemo, useState } from 'react';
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
import { CellStateBadge } from '../components/common/EvidenceBadge.js';

export const S4CompanyLedgerStage: React.FC = () => {
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const evaluation = useWorkbenchStore((s) => s.evaluation);
  const activePeriodId = useWorkbenchStore((s) => s.activePeriodId);
  const activeSnapshotId = useWorkbenchStore((s) => s.activeSnapshotId);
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
  const unitText = scaleUnitLabel(scale, curr);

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
        label: `${prettySankeyNodeName(l.source, compiledPack)} → ${prettySankeyNodeName(l.target, compiledPack)}`,
        formula: `毛额流量 >= 0 (${l.secondEncoding.position}${l.secondEncoding.hatched ? ' + 45°斜纹' : ''})`,
        formattedValue: `${l.secondEncoding.signPrefix}${formatMoneyInScale(l.amount, scale, curr, 2)}`,
        benchmarkOrShare: `色带高 ${formatFiniteNumber(l.heightPx, 1)} px`,
        tag: periodOut.isHistorical ? 'audited' : 'modeled',
        sourceId: meta.sources[0]!.source_id,
      }));
  }, [sankeyLayout.links, compiledPack, scale, curr, periodOut.isHistorical, meta.sources]);

  const profitWfRows: PlateLedgerRow[] = useMemo(() => {
    if (sankeyLayout.segmentProfitWaterfallStatus === 'undisclosed') {
      return [
        {
          id: 'undisclosed_seg_ebit',
          label: '历史未披露分部营业利润口径',
          formula: 'NA(undisclosed) — 严禁填 0 伪造分部历史损益',
          formattedValue: '未披露',
          benchmarkOrShare: periodOut.periodId,
          tag: 'audited',
          sourceId: meta.sources[0]!.source_id,
        },
      ];
    }
    return sankeyLayout.segmentProfitWaterfall.map((bar) => ({
      id: bar.id,
      label: bar.label,
      formula: bar.isTotal ? 'Σ(分部贡献 + 内部抵消 + 总部未分配)' : '分部/科目边际贡献',
      formattedValue: formatMoneyInScale(bar.value, scale, curr, 2, !bar.isTotal),
      benchmarkOrShare: `[${formatFiniteNumber(bar.runningFrom, 2)} → ${formatFiniteNumber(bar.runningTo, 2)}]`,
      tag: periodOut.isHistorical ? 'audited' : 'modeled',
      sourceId: meta.sources[0]!.source_id,
      inspectNodeId: bar.isTotal ? 'acct_consolidated_ebit' : undefined,
    }));
  }, [sankeyLayout, periodOut, scale, curr, meta.sources]);

  const cfWf = sankeyLayout.cashFlowWaterfall;
  const cfBars = useMemo(() => {
    if (cfWf.basis === 'full_fiscal_year' && cfWf.openingCash !== null && cfWf.closingCash !== null) {
      let cur = cfWf.openingCash;
      const items: Array<{ id: string; label: string; val: number; from: number; to: number; isTotal?: boolean }> = [
        { id: 'open_cash', label: '期初现金', val: cur, from: 0, to: cur, isTotal: true },
      ];
      const pushStep = (id: string, label: string, delta: number) => {
        if (Math.abs(delta) < 1e-9 && id === 'fx') return;
        items.push({ id, label, val: delta, from: cur, to: cur + delta });
        cur += delta;
      };
      pushStep('ocf', '经营现金流 OCF', cfWf.gaapOcf);
      pushStep('capex', '资本开支 −CapEx', -cfWf.capexOutflow);
      if (Math.abs(cfWf.otherInvesting) > 1e-6) {
        pushStep('other_inv', '其他投资/理财', cfWf.otherInvesting);
      }
      pushStep('cff', '筹资与股息 CFF', cfWf.netFinancing ?? 0);
      pushStep('fx', '汇率影响', cfWf.fxEffect);
      items.push({
        id: 'close_cash',
        label: '期末现金',
        val: cfWf.closingCash,
        from: 0,
        to: cfWf.closingCash,
        isTotal: true,
      });
      return items;
    }
    return [
      { id: 'ocf', label: '经营现金流 OCF', val: cfWf.gaapOcf, from: 0, to: cfWf.gaapOcf },
      {
        id: 'capex',
        label: '资本开支 −CapEx',
        val: -cfWf.capexOutflow,
        from: cfWf.gaapOcf,
        to: cfWf.gaapOcf - cfWf.capexOutflow,
      },
      {
        id: 'fcf',
        label: '自由现金流 FCF',
        val: cfWf.freeCashFlow,
        from: 0,
        to: cfWf.freeCashFlow,
        isTotal: true,
      },
    ];
  }, [cfWf]);

  const cfRows: PlateLedgerRow[] = useMemo(
    () =>
      cfBars.map((b) => ({
        id: b.id,
        label: b.label,
        formula:
          cfWf.basis === 'full_fiscal_year'
            ? '期初 + OCF − CapEx + 其他投资 + 筹资 + FX = 期末 (闭合误差 < 1e-4)'
            : 'OCF − CapEx = FCF',
        formattedValue: formatMoneyInScale(b.val, scale, curr, 2, !b.isTotal),
        benchmarkOrShare: `闭合误差 ${cfWf.closureErrorAbs.toExponential(2)}`,
        tag: periodOut.isHistorical ? 'audited' : 'modeled',
        sourceId: meta.sources[0]!.source_id,
        inspectNodeId: b.id === 'close_cash' ? 'acct_closing_cash' : b.id === 'fcf' ? 'acct_free_cash_flow' : undefined,
      })),
    [cfBars, cfWf, scale, curr, periodOut.isHistorical, meta.sources],
  );

  const rulerRefUnits = Number((80 / Math.max(1e-6, sankeyLayout.pxPerCurrencyUnit)).toFixed(1));
  const rulerPx = Math.round(rulerRefUnits * sankeyLayout.pxPerCurrencyUnit);
  const maxHubErrPx = Math.max(...sankeyLayout.hubs.map((h) => h.balanceErrorPx));

  return (
    <div className="below-fold-plates" data-testid="stage-S4" style={{ paddingTop: 14 }}>
      {/* S3 -> S4 Frozen Static Nameplate Strip (A-11: zero active WebGL view on S4!) */}
      {s3FrozenStripDataUrl && (
        <div
          data-testid="s3-frozen-bitmap-strip"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '6px 12px',
            backgroundColor: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-control)',
          }}
        >
          <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink-secondary)' }}>
            03 同业比例尺静态冻结铭牌（WebGL 已自动休眠停帧）
          </span>
          <img
            src={s3FrozenStripDataUrl}
            alt="Frozen S3 Peer Nameplate"
            style={{ height: 34, width: 180, objectFit: 'cover', borderRadius: 4, border: '1px solid var(--border)' }}
          />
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
            当前查看独立只读快照切口：{activeSnapshot.label}（截至 {activeSnapshot.period_end}，不混入年度 lag 链）
          </div>
          <div className="tabular-nums-mono" style={{ display: 'flex', gap: 14, fontSize: 12 }}>
            {Object.entries(activeSnapshot.metrics)
              .slice(0, 5)
              .map(([k, cell]) => (
                <span key={k}>
                  <strong>{k}:</strong>{' '}
                  {cell.currency
                    ? formatMoneyInScale(cell.value, cell.scale, cell.currency, 2)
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
            title="按 Esc 退回 03 同业对比"
          >
            <ArrowLeft size={13} strokeWidth={1.5} />
            <span>Esc 返回 03</span>
          </button>

          <button
            type="button"
            className="cmd-btn active"
            data-testid="s4-drilldown-to-s5-btn"
            onClick={handleDrillToS5}
            title="钻取进入 05 规模运转（周转闭环与多资产折旧队列）"
          >
            <span>钻取 05 规模运转</span>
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
              剥离口径：营收 {formatMoneyInScale(periodOut.carveoutSummary.revenue, scale, curr, 2)} ·
              营业利润 {formatMoneyInScale(periodOut.carveoutSummary.operatingIncome, scale, curr, 2, true)} ·
              CapEx {formatMoneyInScale(periodOut.carveoutSummary.capex, scale, curr, 2)}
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
          <span>比例尺 {sankeyLayout.scaleInfo.reScaled ? '(极端压测自适应缩放)' : '(会话锁定)'}:</span>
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
            = {formatMoneyInScale(rulerRefUnits, scale, curr, 1)}
          </strong>
          <span style={{ color: 'var(--verdigris)' }}>
            · 节点最大平衡误差 {maxHubErrPx.toFixed(4)} px ≤ 0.5px
          </span>
        </div>
      </div>

      {/* Primary Plate 1: Full-Width Deterministic Balanced Sankey + Isolated Off-Statement Box */}
      <AnatomyPlateCard
        plateId="s4-balanced-sankey"
        title={`确定性平衡损益桑基流图 (${periodOut.periodId} · 单位: ${unitText} · 盈亏双槽零断裂)`}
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
              <span>法定合并利润表边界内（严格毛额流向 · 亏损由底部 45° 红斜纹缺口槽注入）</span>
              <span style={{ color: 'var(--prussian)' }}>
                点击任一分部流带或节点 → 钻取 05 规模运转
              </span>
            </div>
            <DeterministicBalancedSankeySvg
              layout={sankeyLayout}
              scale={scale}
              currency={curr}
              carveoutHighlight={s4CarveoutEnabled}
              compiledPack={compiledPack}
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
                      <span>财报边界外隔离指标：{metric.label}</span>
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
                        {formatMoneyInScale(cell.value, cell.scale, cell.currency, 2)}
                      </div>
                      <div className="tabular-nums-mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                        口径时点: {periodKey}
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
          title={`分部营业利润 / 毛利闭合瀑布桥 (${periodOut.periodId})`}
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
              <div>{periodOut.periodId} 法定财报原件未披露分部营业利润拆分</div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 4 }}>
                严格遵循 A-02 / A-16 防伪铁律：显式标注「未披露分部口径」，绝不填 0 伪造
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
            />
          )}
        </AnatomyPlateCard>

        <AnatomyPlateCard
          plateId="s4-cashflow-waterfall"
          title={`闭合现金流滚动瀑布桥 (${periodOut.periodId}${periodOut.isStubPeriod ? ' · 含已实现锁定+推演双闭合' : ''})`}
          primaryTag={periodOut.isHistorical ? 'audited' : 'modeled'}
          primarySourceId={meta.sources[0]?.source_id}
          tableRows={cfRows}
        >
          <BridgeWaterfallSvg bars={cfBars} scale={scale} currency={curr} />
        </AnatomyPlateCard>
      </div>
    </div>
  );
};

function prettySankeyNodeName(
  rawId: string,
  cp: ReturnType<typeof useWorkbenchStore.getState>['compiledPack'],
): string {
  if (rawId.startsWith('seg_')) {
    const segId = rawId.slice(4);
    const found = cp.pack.model.accounting.segments.find((s) => s.id === segId);
    return found ? found.label : segId;
  }
  const map: Record<string, string> = {
    undisclosed_segments_source: '未披露分部口径',
    gross_balance_hub: '总营收汇流',
    operating_balance_hub: '毛利分配节点',
    net_income_balance_hub: '营业利润/税前',
    gross_deficit_injector: '毛亏缺口注入',
    operating_deficit_injector: '营业亏损缺口',
    net_loss_deficit_injector: '净亏损缺口',
    cogs_sink: '营业成本 COGS',
    rd_node: '研发(不含SBC)',
    sga_node: '销管(不含SBC)',
    sbc_node: '股权激励 SBC',
    impairment_node: '资产减值',
    restructuring_and_other_op_node: '重组与其他经营支出',
    other_op_income_source: '其他经营净收益',
    interest_income_source: '利息收入',
    other_income_source: '非经常净收益',
    tax_benefit_source: '所得税抵免',
    interest_expense_sink: '利息支出',
    other_non_op_sink: '营业外净支出',
    tax_expense_sink: '所得税费用',
    minority_interest_nci_sink: '少数股东损益 NCI',
    minority_interest_nci_source: '少数股东分担亏损',
    net_profit_retained_sink: '归母净利润',
    operating_loss_absorption: '结转营业亏损',
    gross_loss_absorption: '结转毛亏损',
  };
  return map[rawId] ?? rawId;
}

const DeterministicBalancedSankeySvg: React.FC<{
  readonly layout: S4DeterministicLedgerLayout;
  readonly scale: number;
  readonly currency: string;
  readonly carveoutHighlight: boolean;
  readonly compiledPack: ReturnType<typeof useWorkbenchStore.getState>['compiledPack'];
  readonly onDrillToS5: () => void;
}> = ({ layout, scale, currency, carveoutHighlight, compiledPack, onDrillToS5 }) => {
  const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);
  const W = 1120;
  const H = 395;

  // Compute compressed visual px scale so extreme 2030E flows still fit cleanly inside 395px SVG while preserving exact hub proportions!
  const maxHubTotal = Math.max(
    1,
    ...layout.hubs.map((h) => Math.max(h.totalInflow, h.totalOutflow)),
  );
  const renderPxPerUnit = Math.min(layout.pxPerCurrencyUnit, 180 / maxHubTotal);

  const activeLinks = layout.links.filter((l) => l.amount > 1e-9);

  // Fixed X columns with generous right margin (>= 270px) so right-edge labels never clip!
  const hubPos: Record<string, { x: number; yTop: number; totalH: number }> = {
    gross_balance_hub: {
      x: 245,
      yTop: 88,
      totalH: Math.max(8, layout.hubs[0]!.totalInflow * renderPxPerUnit),
    },
    operating_balance_hub: {
      x: 495,
      yTop: 112,
      totalH: Math.max(8, layout.hubs[1]!.totalInflow * renderPxPerUnit),
    },
    net_income_balance_hub: {
      x: 745,
      yTop: 132,
      totalH: Math.max(8, layout.hubs[2]!.totalInflow * renderPxPerUnit),
    },
  };

  // Assign vertical intervals on hubs and external source/sink columns deterministically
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

  let leftSourceY = 56;
  let midSinkCol2Y = 28;
  let midSinkCol3Y = 24;
  let rightSinkCol4Y = 44;
  const subInflowCursor: Record<string, number> = {
    gross_balance_hub: hubPos.gross_balance_hub!.yTop + hubPos.gross_balance_hub!.totalH + 28,
    operating_balance_hub: hubPos.operating_balance_hub!.yTop + hubPos.operating_balance_hub!.totalH + 28,
    net_income_balance_hub: hubPos.net_income_balance_hub!.yTop + hubPos.net_income_balance_hub!.totalH + 28,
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

  const hubDisplayLabel: Record<string, string> = {
    gross_balance_hub: '总营收汇流',
    operating_balance_hub: '毛利分配',
    net_income_balance_hub: '营业利润 / 税前',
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

  const ribbons = activeLinks.map((lnk) => {
    const h = Math.max(2, lnk.amount * renderPxPerUnit);
    let x0 = 30;
    let y0 = 60;
    let x1 = 865;
    let y1 = 60;

    // Source endpoint
    if (lnk.source in hubPos) {
      x0 = hubPos[lnk.source]!.x + 14;
      y0 = outCursor[lnk.source]!;
      outCursor[lnk.source]! += h;
    } else if (lnk.secondEncoding.position === 'bottom_inject') {
      const targetHub = hubPos[lnk.target]!;
      x0 = targetHub.x - 132;
      y0 = Math.min(H - h - 18, subInflowCursor[lnk.target] ?? (targetHub.yTop + targetHub.totalH + 28));
      subInflowCursor[lnk.target] = y0 + Math.max(h, 14) + 14;
      nodeBoxes.set(lnk.source, {
        x: x0 - 11,
        y: y0,
        h,
        label: prettySankeyNodeName(lnk.source, compiledPack),
        amount: lnk.amount,
        encoding: lnk.encoding,
        colGroup: 'below',
      });
    } else if (lnk.target === 'gross_balance_hub') {
      x0 = 30;
      y0 = leftSourceY;
      leftSourceY += Math.max(h, 14) + 16;
      nodeBoxes.set(lnk.source, {
        x: x0 - 11,
        y: y0,
        h,
        label: prettySankeyNodeName(lnk.source, compiledPack),
        amount: lnk.amount,
        encoding: lnk.encoding,
        colGroup: 'left',
      });
    } else {
      // Non-op or other operating income source placed cleanly BELOW target hub (zero overlap with upper cost ribbons!)
      const targetHub = hubPos[lnk.target]!;
      x0 = targetHub.x - 132;
      y0 = Math.min(H - h - 18, subInflowCursor[lnk.target] ?? (targetHub.yTop + targetHub.totalH + 28));
      subInflowCursor[lnk.target] = y0 + Math.max(h, 14) + 14;
      nodeBoxes.set(lnk.source, {
        x: x0 - 11,
        y: y0,
        h,
        label: prettySankeyNodeName(lnk.source, compiledPack),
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
      x1 = 370;
      y1 = midSinkCol2Y;
      midSinkCol2Y += Math.max(h, 14) + 14;
      nodeBoxes.set(lnk.target, {
        x: x1,
        y: y1,
        h,
        label: prettySankeyNodeName(lnk.target, compiledPack),
        amount: lnk.amount,
        encoding: lnk.encoding,
        colGroup: 'col2',
      });
    } else if (lnk.source === 'operating_balance_hub') {
      x1 = 612;
      y1 = midSinkCol3Y;
      midSinkCol3Y += Math.max(h, 14) + 15;
      nodeBoxes.set(lnk.target, {
        x: x1,
        y: y1,
        h,
        label: prettySankeyNodeName(lnk.target, compiledPack),
        amount: lnk.amount,
        encoding: lnk.encoding,
        colGroup: 'col3',
      });
    } else {
      x1 = 855;
      y1 = rightSinkCol4Y;
      rightSinkCol4Y += Math.max(h, 14) + 18;
      nodeBoxes.set(lnk.target, {
        x: x1,
        y: y1,
        h,
        label: prettySankeyNodeName(lnk.target, compiledPack),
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
    <svg
      data-testid="s4-sankey-svg"
      width="100%"
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      style={{ display: 'block' }}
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
        const isHi = hoveredItemId === lnk.id || hoveredItemId === lnk.source || hoveredItemId === lnk.target;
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
            <title>{`${prettySankeyNodeName(lnk.source, compiledPack)} → ${prettySankeyNodeName(lnk.target, compiledPack)} · 点击钻取 → 05 规模运转`}</title>
          </path>
        );
      })}

      {/* Node Bars & Crisp Tabular Labels */}
      {Array.from(nodeBoxes.entries()).map(([nid, box]) => {
        const isHub = nid in hubPos;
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
        const signPrefix =
          box.encoding === 'deficit_red_hatched_up' || box.encoding === 'cost_slate_right'
            ? '−'
            : '+';

        const isNodeHi = hoveredItemId === nid;

        return (
          <g
            key={nid}
            data-testid={`s4-sankey-node-${nid}`}
            style={{ cursor: 'pointer' }}
            onMouseEnter={() => setHoveredItemId(nid)}
            onMouseLeave={() => setHoveredItemId(null)}
            onClick={onDrillToS5}
          >
            <title>{`${box.label} (${formatMoneyInScale(box.amount, scale, currency, 2)}) · 点击钻取 → 05 规模运转`}</title>
            {/* Full node+label hit target so clicking anywhere in the node bar or text bounding box triggers drilldown */}
            <rect
              x={box.x - 4}
              y={isHub ? box.y - 20 : box.y - 4}
              width={185}
              height={Math.max(24, box.h + (isHub ? 24 : 8))}
              fill="rgba(0,0,0,0)"
            />
            <rect
              data-testid={`s4-sankey-bar-${nid}`}
              x={box.x}
              y={box.y}
              width={isHub ? 14 : 11}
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
              x={box.x < 120 ? box.x + 16 : box.x + 17}
              y={isHub ? box.y - 6 : box.y + Math.min(13, Math.max(9, box.h * 0.5 + 4))}
              fill="var(--ink)"
              fontSize={11}
              fontWeight={isHub ? 700 : 600}
            >
              {box.label}{' '}
              <tspan className="tabular-nums-mono" fill={barColor} fontWeight={700}>
                {isHub ? '' : signPrefix}
                {formatMoneyInScale(box.amount, scale, currency, 2)}
              </tspan>
            </text>
          </g>
        );
      })}
    </svg>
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
}> = ({ bars, scale, currency }) => {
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
              {formatMoneyInScale(b.val, scale, currency, 1, !b.isTotal)}
            </text>
            <text
              x={cx}
              y={padTop + plotH + 15}
              textAnchor="middle"
              fontSize={9.5}
              fill="var(--ink-secondary)"
              fontWeight={600}
            >
              {b.label.length > 7 ? (
                <>
                  <tspan x={cx} dy={0}>
                    {b.label.slice(0, 6)}
                  </tspan>
                  <tspan x={cx} dy={12}>
                    {b.label.slice(6, 12)}
                  </tspan>
                </>
              ) : (
                b.label
              )}
            </text>
          </g>
        );
      })}
    </svg>
  );
};
