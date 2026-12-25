import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Edit3,
  GitBranch,
  Layers,
  ShieldCheck,
  Sliders,
  Table2,
} from 'lucide-react';
import { TaggedCell } from '../../src/engine/types.js';
import { useWorkbenchStore } from '../store/useWorkbenchStore.js';
import {
  currencySymbol,
  formatFiniteNumber,
  formatMoneyInScale,
  formatTaggedCellText,
  scaleUnitLabel,
} from '../lib/formatters.js';
import { AnatomyPlateCard, PlateLedgerRow } from '../components/common/AnatomyPlateCard.js';
import { CellStateBadge } from '../components/common/EvidenceBadge.js';
import { CausalDagExplorerView } from '../components/common/CausalDagModal.js';
import { BridgeWaterfallSvg } from './S4CompanyLedgerStage.js';

function formatJointWaterfallFactorLabel(raw: string): string {
  const cleaned = raw
    .replace(/[“”"「」『』]/g, '')
    .replace(
      /^[0-9,]+(?:\.[0-9]+)?\s*(?:万亿|千亿|百亿|亿|万|\$[BM])?\s*(?=[\u4e00-\u9fffA-Za-z])/u,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || raw.trim();
}

export const ValuationHubStage: React.FC = () => {
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const evaluation = useWorkbenchStore((s) => s.evaluation);
  const lang = useWorkbenchStore((s) => s.lang);
  const valuationSubTab = useWorkbenchStore((s) => s.valuationSubTab);
  const fadeExpanded = useWorkbenchStore((s) => s.fadeExpanded);
  const tablePeriodOverrides = useWorkbenchStore((s) => s.tablePeriodOverrides);
  const tornadoResult = useWorkbenchStore((s) => s.tornadoResult);
  const matrix5x5Result = useWorkbenchStore((s) => s.matrix5x5Result);
  const sensitivityXValveId = useWorkbenchStore((s) => s.sensitivityXValveId);
  const sensitivityYValveId = useWorkbenchStore((s) => s.sensitivityYValveId);
  const workerMs = useWorkbenchStore((s) => s.diagnostics.workerMs);

  const setValuationSubTab = useWorkbenchStore((s) => s.setValuationSubTab);
  const setFadeExpanded = useWorkbenchStore((s) => s.setFadeExpanded);
  const setTableOverride = useWorkbenchStore((s) => s.setTableOverride);
  const setSensitivityAxes = useWorkbenchStore((s) => s.setSensitivityAxes);
  const openCausalModalForRow = useWorkbenchStore((s) => s.openCausalModalForRow);
  const setRightSandboxCollapsed = useWorkbenchStore((s) => s.setRightSandboxCollapsed);

  const [editingCell, setEditingCell] = useState<{
    driverId: string;
    periodId: string;
    draft: string;
  } | null>(null);

  const meta = compiledPack.pack.meta;
  const sotp = evaluation.sotpValuation;
  const joint = evaluation.jointValuation;
  const acc = evaluation.accounting;
  const scale = acc.scale;
  const repCurr = meta.reporting_currency;
  const tradeCurr = meta.trading_currency;
  const tradeSym = currencySymbol(tradeCurr);
  const repUnit = scaleUnitLabel(scale, repCurr, lang);
  const isEn = lang === 'en';

  const expectedUpsidePct =
    sotp.spotPriceTrading > 0
      ? ((joint.expectedFairValuePerShare - sotp.spotPriceTrading) / sotp.spotPriceTrading) * 100
      : 0;

  const jointWfRows: PlateLedgerRow[] = useMemo(
    () =>
      joint.waterfallBars.map((b) => ({
        id: b.id,
        label: b.label,
        formula:
          b.kind === 'baseline_sotp'
            ? isEn
              ? 'Segment SOTP DCF Baseline Fair Value / Share'
              : '分部 SOTP DCF 基线每股价值'
            : b.kind === 'coupling_interaction'
              ? isEn
                ? 'E[V] − V(base) − Σ P_i·ΔV_i (Multi-Factor Non-Linear Coupling Residual)'
                : 'E[V] − V(base) − Σ P_i·ΔV_i (多因子非线性物理耦合余项)'
              : b.kind === 'expected_total'
                ? isEn
                  ? 'Σ_{s ∈ Cartesian States} P(s) × V(s)'
                  : 'Σ_{s ∈ 笛卡尔积状态} P(s) × V(s)'
                : isEn
                  ? 'Σ_{j != base} p_{i,j} × (V(Factor Outcome) − V(Base))'
                  : 'Σ_{j != base} p_{i,j} × (V(单因子突破/左尾) − V(基准))',
        formattedValue: `${tradeSym}${formatFiniteNumber(b.valuePerShare, 2, {
          signed: b.kind !== 'baseline_sotp' && b.kind !== 'expected_total',
        })}`,
        benchmarkOrShare: `[${formatFiniteNumber(b.runningFrom, 2)} → ${formatFiniteNumber(
          b.runningTo,
          2,
        )}]`,
        tag: 'modeled',
        sourceId: meta.sources[meta.sources.length - 1]!.source_id,
        inspectNodeId:
          b.kind === 'expected_total'
            ? 'val_expected_fair_value_per_share'
            : b.kind === 'baseline_sotp'
              ? 'val_fair_value_per_share'
              : undefined,
      })),
    [joint.waterfallBars, tradeSym, meta.sources, isEn],
  );

  return (
    <div className="below-fold-plates" data-testid="stage-VALUATION" style={{ paddingTop: 14 }}>
      {/* Executive Valuation Header Banner (A-17: always displays EV decomposition, TV share, Single-SBC audit, FX & Joint E[V]) */}
      <section
        style={{
          backgroundColor: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-card)',
          padding: '14px 18px',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: 14,
          }}
        >
          <div>
            <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', fontWeight: 600 }}>
              {isEn ? 'Baseline SOTP Fair Value / Share' : '分部 SOTP 基线每股价值'}
            </div>
            <div
              className="tabular-nums-mono"
              data-testid="val-sotp-per-share"
              style={{ fontSize: 23, fontWeight: 700, color: 'var(--ink)' }}
            >
              {tradeSym}
              {formatFiniteNumber(sotp.fairValuePerShareTrading, 2)}
            </div>
            <div className="tabular-nums-mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
              {isEn ? 'vs Spot ' : '较现价 '}
              {formatFiniteNumber(sotp.upsideVsSpotPct, 1, { signed: true, suffix: '%' })}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 11.5, color: 'var(--prussian)', fontWeight: 700 }}>
              {isEn
                ? `Joint-Scenario Expected E[V] (${joint.totalCartesianStates} States)`
                : `联合情景概率加权期望 E[V] (${joint.totalCartesianStates} 态)`}
            </div>
            <div
              className="tabular-nums-mono"
              data-testid="val-expected-per-share"
              style={{ fontSize: 23, fontWeight: 700, color: 'var(--prussian)' }}
            >
              {tradeSym}
              {formatFiniteNumber(joint.expectedFairValuePerShare, 2)}
            </div>
            <div
              className="tabular-nums-mono"
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: expectedUpsidePct >= 0 ? 'var(--verdigris)' : 'var(--danger)',
              }}
            >
              {isEn ? 'vs Spot ' : '较现价 '}
              {formatFiniteNumber(expectedUpsidePct, 1, { signed: true, suffix: '%' })} ·{' '}
              {isEn ? 'Coupling ' : '耦合项 '}
              {formatFiniteNumber(joint.couplingInteractionPerShare, 2, { signed: true })}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', fontWeight: 600 }}>
              {isEn
                ? `Anchor Spot Price (as-of ${sotp.asOfPriceDate})`
                : `锚定现价 (as-of ${sotp.asOfPriceDate})`}
            </div>
            <div className="tabular-nums-mono" style={{ fontSize: 23, fontWeight: 700 }}>
              {tradeSym}
              {formatFiniteNumber(sotp.spotPriceTrading, 2)}
            </div>
            <div className="tabular-nums-mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
              {isEn ? 'Diluted Shares ' : '完全稀释股本 '}
              {formatFiniteNumber(sotp.currentDilutedSharesBillions, 4)}B
              {isEn ? ' sh' : ' 股'}
              {repCurr !== tradeCurr
                ? ` · ${isEn ? 'FX ' : '汇率 '}${formatFiniteNumber(sotp.fxRateApplied, 4)}`
                : ''}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', fontWeight: 600 }}>
              {isEn
                ? `EV 3-Stage PV Split (${repUnit}) & Terminal Share`
                : `EV 三段现值拆分 (${repUnit}) & 终值占比`}
            </div>
            <div className="tabular-nums-mono" style={{ fontSize: 14, fontWeight: 700, marginTop: 4 }}>
              {isEn ? 'Explicit ' : '显式 '}
              {formatFiniteNumber(sotp.pvExplicitTotal, 1)} +{' '}
              {isEn ? `Fade(${sotp.fadeYears}y) ` : `衰减(${sotp.fadeYears}年) `}
              {formatFiniteNumber(sotp.pvFadeTotal, 1)} + {isEn ? 'Terminal ' : '终值 '}
              {formatFiniteNumber(sotp.pvTerminalTotal, 1)} ={' '}
              <span style={{ color: 'var(--prussian)' }}>
                {formatFiniteNumber(sotp.enterpriseValueTotal, 1)}
              </span>
            </div>
            <div className="tabular-nums-mono" style={{ fontSize: 11, color: 'var(--ochre)', fontWeight: 600, marginTop: 2 }}>
              {isEn ? 'Terminal Share of EV: ' : '终值占 EV 比重：'}
              {sotp.terminalValueShareOfEv !== null
                ? `${formatFiniteNumber(sotp.terminalValueShareOfEv * 100, 1)}%`
                : isEn
                  ? 'N/A (Terminal UFCF ≤ 0)'
                  : '不适用 (末期 UFCF≤0)'}
            </div>
          </div>
        </div>

        {/* Valuation Integrity Guardrail Strip */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            paddingTop: 10,
            borderTop: '1px solid var(--border)',
            fontSize: 11.5,
            color: 'var(--ink-secondary)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <ShieldCheck size={14} strokeWidth={1.5} style={{ color: 'var(--verdigris)' }} />
            <span>
              {isEn ? 'SBC Single-Deduction Audit: Explicit Period SBC Deducted ' : 'SBC 只扣一次审计：显式期已扣 SBC '}
              <strong className="tabular-nums-mono">
                {formatMoneyInScale(sotp.sbcDeductedOnceAudit.totalExplicitSbcDeducted, scale, repCurr, 2, false, lang)}
              </strong>{' '}
              {isEn
                ? '(Never added back in DCF UFCF · Current fully diluted share count only)'
                : '（DCF UFCF 绝不加回 SBC · 股本仅用当前完全稀释股数）'}
            </span>
          </div>
          <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{meta.debt_status_statement}</div>
        </div>
      </section>

      {/* Sub-Tab Navigation */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          data-testid="valuation-tab-sotp"
          className={`cmd-btn ${valuationSubTab === 'sotp' ? 'active' : ''}`}
          onClick={() => setValuationSubTab('sotp')}
        >
          <Layers size={13} strokeWidth={1.5} />
          <span>{isEn ? 'SOTP + Joint Scenarios + Fade' : 'SOTP + 联合情景 + 衰减期'}</span>
        </button>
        <button
          type="button"
          data-testid="valuation-tab-statements"
          className={`cmd-btn ${valuationSubTab === 'statements' ? 'active' : ''}`}
          onClick={() => setValuationSubTab('statements')}
        >
          <Table2 size={13} strokeWidth={1.5} />
          <span>{isEn ? '3-Statements Kernel & Year Overrides' : '多期完整三表与逐年覆写'}</span>
        </button>
        <button
          type="button"
          data-testid="valuation-tab-dag"
          className={`cmd-btn ${valuationSubTab === 'dag' ? 'active' : ''}`}
          onClick={() => setValuationSubTab('dag')}
        >
          <GitBranch size={13} strokeWidth={1.5} />
          <span>{isEn ? 'Causal Formula DAG' : '公式因果逻辑图 DAG'}</span>
        </button>
        <button
          type="button"
          data-testid="valuation-tab-sensitivity"
          className={`cmd-btn ${valuationSubTab === 'sensitivity' ? 'active' : ''}`}
          onClick={() => setValuationSubTab('sensitivity')}
        >
          <Activity size={13} strokeWidth={1.5} />
          <span>
            {isEn
              ? `Tornado & 5×5 Survival Matrix (Worker ${workerMs.toFixed(0)}ms)`
              : `龙卷风 & 5×5 生死矩阵 (Worker ${workerMs.toFixed(0)}ms)`}
          </span>
        </button>
      </div>

      {/* SUB-TAB 1: SOTP + Joint Scenario Waterfall + Expandable Fade Period + EV->Equity Bridge */}
      {valuationSubTab === 'sotp' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1.15fr 1fr', gap: 16 }}>
            <AnatomyPlateCard
              plateId="val-joint-scenario-waterfall"
              title={
                isEn
                  ? `Joint-Scenario Probability-Weighted Fair Value Bridge (${tradeCurr}/sh · Explicit Coupling Bar)`
                  : `联合情景概率加权公允价值桥 (${tradeCurr}/股 · 含显式耦合交互项柱)`
              }
              primaryTag="modeled"
              primarySourceId={meta.sources[meta.sources.length - 1]?.source_id}
              tableRows={jointWfRows}
            >
              <BridgeWaterfallSvg
                bars={joint.waterfallBars.map((b) => ({
                  id: b.id,
                  label:
                    b.kind === 'baseline_sotp'
                      ? isEn
                        ? 'Base SOTP'
                        : 'SOTP基线'
                      : b.kind === 'coupling_interaction'
                        ? isEn
                          ? 'Coupling'
                          : '耦合交互项'
                        : b.kind === 'expected_total'
                          ? isEn
                            ? 'Expected E[V]'
                            : '期望E[V]'
                          : formatJointWaterfallFactorLabel(b.label),
                  val: b.valuePerShare,
                  from: b.runningFrom,
                  to: b.runningTo,
                  isTotal: b.kind === 'baseline_sotp' || b.kind === 'expected_total',
                }))}
                scale={1}
                currency={tradeCurr}
                lang={lang}
              />
            </AnatomyPlateCard>

            {/* Strategic Factors Mutually Exclusive Probability & Single-Factor Delta Cards */}
            <div
              className="anatomy-plate-card"
              style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <div style={{ fontWeight: 700, fontSize: 14, fontFamily: 'var(--font-heading)' }}>
                {isEn
                  ? `Mutually Exclusive Strategic Factor Probabilities (${joint.totalCartesianStates} Cartesian States ≤ 64)`
                  : `战略不确定性因子互斥概率分布 (${joint.totalCartesianStates} 笛卡尔联合态 ≤ 64)`}
              </div>
              {joint.resolvedFactors.map((rf) => (
                <div
                  key={rf.factorId}
                  style={{
                    padding: '9px 11px',
                    borderRadius: 'var(--radius-control)',
                    border: '1px solid var(--border)',
                    backgroundColor: 'var(--paper)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 6,
                    }}
                  >
                    <span style={{ fontWeight: 700, fontSize: 12.5 }}>{rf.label}</span>
                    {rf.probabilityConstraintCell.status === 'constrained' ? (
                      <CellStateBadge cell={rf.probabilityConstraintCell} />
                    ) : (
                      <span className="tabular-nums-mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                        ΣP = {(rf.probabilitySum * 100).toFixed(1)}%
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {rf.outcomes.map((out) => (
                      <div
                        key={out.outcomeId}
                        className="tabular-nums-mono"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: 11.5,
                        }}
                      >
                        <span style={{ fontFamily: 'var(--font-sans)' }}>
                          {out.label} {out.isBaseline ? (isEn ? '(Residual Base)' : '(自动余量基准)') : ''}
                        </span>
                        <span>
                          <strong>{(out.probability * 100).toFixed(1)}%</strong>
                          {!out.isBaseline && (
                            <span
                              style={{
                                marginLeft: 8,
                                fontWeight: 700,
                                color:
                                  out.singleFactorDeltaPerShare >= 0
                                    ? 'var(--verdigris)'
                                    : 'var(--danger)',
                              }}
                            >
                              ΔV {formatFiniteNumber(out.singleFactorDeltaPerShare, 2, { signed: true })}
                            </span>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Segment SOTP + Expandable Fade Period DCF Schedule */}
          <div className="anatomy-plate-card" style={{ padding: '14px 16px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
                marginBottom: 12,
              }}
            >
              <div>
                <h3 className="anatomy-plate-title">
                  {isEn
                    ? `Segment SOTP Enterprise Value & Transparent Fade Schedule (Unit: ${repUnit})`
                    : `分部 SOTP 企业价值与透明衰减稳态期明细表 (单位: ${repUnit})`}
                </h3>
              </div>
              <button
                type="button"
                data-testid="valuation-fade-toggle"
                className={`cmd-btn ${fadeExpanded ? 'active' : ''}`}
                onClick={() => setFadeExpanded(!fadeExpanded)}
              >
                {fadeExpanded ? (
                  <ChevronDown size={14} strokeWidth={1.5} />
                ) : (
                  <ChevronRight size={14} strokeWidth={1.5} />
                )}
                <span>
                  {(() => {
                    const fadeRows = sotp.segments[0]?.fadeSchedule ?? [];
                    const firstFade = fadeRows[0]?.periodLabel ?? (isEn ? 'Fade Yr 1' : '衰减第1年');
                    const lastFade =
                      fadeRows[fadeRows.length - 1]?.periodLabel ??
                      (isEn ? `Fade Yr ${sotp.fadeYears}` : `衰减第${sotp.fadeYears}年`);
                    if (isEn) {
                      return fadeExpanded
                        ? `Collapse ${sotp.fadeYears}-Yr Fade Schedule`
                        : `Expand ${firstFade}–${lastFade} (${sotp.fadeYears}-Yr) Fade Schedule`;
                    }
                    return fadeExpanded
                      ? `收起 ${sotp.fadeYears} 年衰减稳态期明细列`
                      : `展开 ${firstFade}–${lastFade} (${sotp.fadeYears}年) 衰减稳态期明细列`;
                  })()}
                </span>
              </button>
            </div>

            <div style={{ overflowX: 'auto' }} data-testid="sotp-segment-table-scroll">
              <table className="ledger-table ledger-table-sotp">
                <thead>
                  <tr>
                    <th style={{ minWidth: 112 }}>{isEn ? 'Segment (SOTP)' : '业务分部 (SOTP)'}</th>
                    <th className="num">{isEn ? 'WACC' : '分部 WACC'}</th>
                    <th className="num" title={isEn ? 'Perpetual growth g (≤ WACC − 1pp)' : '永续增长率 g (≤ WACC − 1pp)'}>
                      {isEn ? 'Term. g' : '永续 g'}
                      <br />
                      <span style={{ fontSize: 10, fontWeight: 500 }}>(≤WACC−1pp)</span>
                    </th>
                    <th className="num">{isEn ? 'PV(Explicit)' : 'PV(显式期)'}</th>
                    <th className="num">
                      {isEn ? (
                        <>
                          PV({sotp.fadeYears}-Yr
                          <br />
                          Fade)
                        </>
                      ) : (
                        <>
                          PV({sotp.fadeYears}年
                          <br />
                          衰减期)
                        </>
                      )}
                    </th>
                    <th className="num">{isEn ? 'PV(Terminal)' : 'PV(终值)'}</th>
                    <th className="num">{isEn ? 'Segment EV' : '分部 EV 合计'}</th>
                    <th className="num">{isEn ? 'TV / Seg EV' : '终值占分部 EV'}</th>
                  </tr>
                </thead>
                <tbody>
                  {sotp.segments.map((seg) => (
                    <tr
                      key={seg.segmentId}
                      className="clickable-row"
                      onClick={() => openCausalModalForRow(`val_segment_ev_${seg.segmentId}`)}
                    >
                      <td style={{ fontWeight: 700 }}>{seg.label}</td>
                      <td className="num tabular-nums-mono">
                        {formatFiniteNumber(seg.segmentWaccPct, 2)}%
                        {seg.effectiveWaccCell.status !== 'ok' && (
                          <CellStateBadge cell={seg.effectiveWaccCell} />
                        )}
                      </td>
                      <td className="num tabular-nums-mono">
                        {formatTaggedCellText(seg.effectiveTerminalGrowthCell, {
                          decimals: 2,
                          suffix: '%',
                          lang,
                        }).text}{' '}
                        {seg.effectiveTerminalGrowthCell.status !== 'ok' && (
                          <CellStateBadge cell={seg.effectiveTerminalGrowthCell} />
                        )}
                      </td>
                      <td className="num tabular-nums-mono">{formatFiniteNumber(seg.pvExplicit, 2)}</td>
                      <td className="num tabular-nums-mono">{formatFiniteNumber(seg.pvFade, 2)}</td>
                      <td className="num tabular-nums-mono">
                        {seg.terminalMethodStatus.status !== 'ok' ? (
                          <CellStateBadge cell={seg.terminalMethodStatus} />
                        ) : (
                          formatFiniteNumber(seg.pvTerminal, 2)
                        )}
                      </td>
                      <td className="num tabular-nums-mono" style={{ fontWeight: 700, color: 'var(--prussian)' }}>
                        {formatFiniteNumber(seg.segmentEnterpriseValue, 2)}
                      </td>
                      <td className="num tabular-nums-mono">
                        {seg.terminalShareOfSegmentEv !== null
                          ? `${formatFiniteNumber(seg.terminalShareOfSegmentEv * 100, 1)}%`
                          : '0.0%'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Expanded Year-by-Year Fade Period UFCF Schedule */}
            {fadeExpanded && sotp.segments.length > 0 && (
              <div
                data-testid="expanded-fade-schedule-table"
                style={{ marginTop: 14, overflowX: 'auto' }}
              >
                {sotp.segments.map((seg) => (
                  <div key={`fade-${seg.segmentId}`} style={{ marginBottom: 14 }}>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: 12.5,
                        color: 'var(--prussian)',
                        marginBottom: 6,
                      }}
                    >
                      {isEn
                        ? `${seg.label} — Explicit to ${sotp.fadeYears}-Year Steady-State Fade UFCF (Ex-SBC) Full Schedule`
                        : `${seg.label} — 显式期至 ${sotp.fadeYears} 年衰减稳态期无杠杆自由现金流 (UFCF ex-SBC) 全程展开`}
                    </div>
                    <table className="ledger-table">
                      <thead>
                        <tr>
                          <th>{isEn ? `DCF Metric (${repUnit})` : `DCF 指标 (${repUnit})`}</th>
                          {seg.explicitRows.map((er) => (
                            <th key={er.periodId} className="num tabular-nums-mono">
                              {er.periodId}
                            </th>
                          ))}
                          {seg.fadeSchedule.map((fr) => (
                            <th
                              key={fr.periodLabel}
                              className="num tabular-nums-mono"
                              style={{ backgroundColor: 'var(--prussian-soft)', color: 'var(--prussian)' }}
                            >
                              {fr.periodLabel}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>{isEn ? 'Segment External Revenue' : '分部外部营收'}</td>
                          {seg.explicitRows.map((er) => (
                            <td key={er.periodId} className="num tabular-nums-mono">
                              {formatFiniteNumber(er.revenue, 2)}
                            </td>
                          ))}
                          {seg.fadeSchedule.map((fr) => (
                            <td key={fr.periodLabel} className="num tabular-nums-mono">
                              {formatFiniteNumber(fr.revenue, 2)}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td>{isEn ? 'EBIT (After SBC)' : '扣除 SBC 后 EBIT'}</td>
                          {seg.explicitRows.map((er) => (
                            <td key={er.periodId} className="num tabular-nums-mono">
                              {formatFiniteNumber(er.ebitAfterSbc, 2)}
                            </td>
                          ))}
                          {seg.fadeSchedule.map((fr) => (
                            <td key={fr.periodLabel} className="num tabular-nums-mono">
                              {formatFiniteNumber(fr.ebitAfterSbc, 2)}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td>{isEn ? 'Unlevered FCF (UFCF)' : '无杠杆自由现金流 UFCF'}</td>
                          {seg.explicitRows.map((er) => (
                            <td key={er.periodId} className="num tabular-nums-mono" style={{ fontWeight: 600 }}>
                              {formatFiniteNumber(er.ufcf, 2)}
                            </td>
                          ))}
                          {seg.fadeSchedule.map((fr) => (
                            <td key={fr.periodLabel} className="num tabular-nums-mono" style={{ fontWeight: 600 }}>
                              {formatFiniteNumber(fr.ufcf, 2)}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td>{isEn ? 'Discounted PV(UFCF)' : '折现现值 PV(UFCF)'}</td>
                          {seg.explicitRows.map((er) => (
                            <td key={er.periodId} className="num tabular-nums-mono" style={{ color: 'var(--prussian)' }}>
                              {formatFiniteNumber(er.pvUfcf, 2)}
                            </td>
                          ))}
                          {seg.fadeSchedule.map((fr) => (
                            <td key={fr.periodLabel} className="num tabular-nums-mono" style={{ color: 'var(--prussian)' }}>
                              {formatFiniteNumber(fr.pvUfcf, 2)}
                            </td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Itemized EV -> Equity Bridge Table */}
          <div className="anatomy-plate-card" style={{ padding: '14px 16px' }}>
            <h3 className="anatomy-plate-title" style={{ marginBottom: 10 }}>
              {isEn
                ? `Enterprise Value (EV) → Attributable Equity Bridge (Anchor: ${acc.anchorDate} · Unit: ${repUnit})`
                : `企业价值 EV → 归母股权价值逐项桥接表 (锚点日: ${acc.anchorDate} · 单位: ${repUnit})`}
            </h3>
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>{isEn ? 'Bridge Line Item' : '桥接科目'}</th>
                  <th>{isEn ? 'Sign' : '方向'}</th>
                  <th className="num">
                    {isEn ? `Reporting Amount (${repUnit})` : `报表币种金额 (${repUnit})`}
                  </th>
                  <th>{isEn ? 'Primary Filing Source' : '法定一手来源卡'}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="clickable-row" onClick={() => openCausalModalForRow('val_enterprise_value')}>
                  <td style={{ fontWeight: 700 }}>
                    {isEn ? 'Consolidated Enterprise Value (SOTP EV)' : '集团合计企业价值 (SOTP Enterprise Value)'}
                  </td>
                  <td className="tabular-nums-mono">{isEn ? 'Base' : '基数'}</td>
                  <td className="num tabular-nums-mono" style={{ fontWeight: 700 }}>
                    {formatFiniteNumber(sotp.enterpriseValueTotal, 2)}
                  </td>
                  <td className="tabular-nums-mono">{isEn ? 'SOTP DCF Sum' : 'SOTP DCF 汇总'}</td>
                </tr>
                {sotp.evToEquityBridge.map((br) => (
                  <tr key={br.id}>
                    <td>{br.label}</td>
                    <td
                      className="tabular-nums-mono"
                      style={{
                        fontWeight: 700,
                        color: br.sign > 0 ? 'var(--verdigris)' : 'var(--danger)',
                      }}
                    >
                      {br.sign > 0 ? (isEn ? '+ Add' : '+ 加回') : isEn ? '− Less' : '− 扣减'}
                    </td>
                    <td
                      className="num tabular-nums-mono"
                      style={{
                        fontWeight: 600,
                        color: br.sign > 0 ? 'var(--verdigris)' : 'var(--danger)',
                      }}
                    >
                      {formatFiniteNumber(br.signedContribution, 2, { signed: true })}
                    </td>
                    <td className="tabular-nums-mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                      {br.sourceId}
                    </td>
                  </tr>
                ))}
                <tr className="clickable-row" onClick={() => openCausalModalForRow('val_equity_value')}>
                  <td style={{ fontWeight: 700 }}>
                    {isEn
                      ? `Attributable Equity Value (${repCurr})`
                      : `归母股权总价值 (Equity Value, ${repCurr})`}
                  </td>
                  <td className="tabular-nums-mono">=</td>
                  <td className="num tabular-nums-mono" style={{ fontWeight: 700, color: 'var(--prussian)' }}>
                    {formatFiniteNumber(sotp.equityValueReporting, 2)}
                  </td>
                  <td className="tabular-nums-mono">
                    ÷ {formatFiniteNumber(sotp.currentDilutedSharesBillions, 4)}B{' '}
                    {isEn ? 'diluted sh = ' : '稀释股 = '}
                    {currencySymbol(repCurr)}
                    {formatFiniteNumber(sotp.fairValuePerShareReporting, 2)}
                    {isEn ? '/sh' : '/股'}
                    {repCurr !== tradeCurr
                      ? ` → fx() = ${tradeSym}${formatFiniteNumber(sotp.fairValuePerShareTrading, 2)}${isEn ? '/sh' : '/股'}`
                      : ''}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* SUB-TAB 2: Full Multi-Period 3-Statements + Forecast Cell Double-Click Year-by-Year Override */}
      {valuationSubTab === 'statements' && (
        <>
          {/* Forecast Leaf-Driver Year-by-Year Override Matrix (Priority > Right Sandbox Sliders!) */}
          <div className="anatomy-plate-card" style={{ padding: '14px 16px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 10,
              }}
            >
              <div>
                <h3 className="anatomy-plate-title">
                  {isEn
                    ? 'Leaf Physical Driver Schedule & Forecast Cell Overrides (Double-click forecast cells; Priority > Sliders)'
                    : '核心叶子物理驱动逐年明细与单元格覆写台（预测期双击单元格可直接逐年覆写，优先级 > 滑块）'}
                </h3>
              </div>
              <span style={{ fontSize: 11.5, color: 'var(--ochre)', fontWeight: 600 }}>
                <Edit3 size={12} strokeWidth={1.5} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                {isEn
                  ? 'Double-click any forecast cell to override a single year'
                  : '双击 FY26E–FY30E 任意单元格覆写单年数值'}
              </span>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table className="ledger-table" data-testid="driver-override-table">
                <thead>
                  <tr>
                    <th>{isEn ? 'Physical Driver Node (Click for DAG)' : '物理驱动节点 (点击行查因果)'}</th>
                    <th>{isEn ? 'Unit' : '单位'}</th>
                    {meta.calendar.fiscal_years.map((fy, idx) => {
                      const isHist = idx <= meta.calendar.fiscal_years.indexOf(meta.calendar.actual_through);
                      return (
                        <th key={fy} className="num tabular-nums-mono">
                          {fy} {isHist ? (isEn ? '(Lock)' : '(锁)') : ''}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {compiledPack.pack.model.drivers.valves.map((valve) => {
                    const driverId = valve.target_driver_id;
                    const actualIdx = meta.calendar.fiscal_years.indexOf(meta.calendar.actual_through);
                    return (
                      <tr key={driverId}>
                        <td
                          className="clickable-row"
                          style={{ fontWeight: 600 }}
                          onClick={() => openCausalModalForRow(driverId)}
                        >
                          {valve.label}
                        </td>
                        <td className="tabular-nums-mono" style={{ color: 'var(--ink-muted)' }}>
                          {valve.unit}
                        </td>
                        {meta.calendar.fiscal_years.map((fy, idx) => {
                          const isHist = idx <= actualIdx;
                          const isOverridden =
                            !isHist &&
                            tablePeriodOverrides[driverId] !== undefined &&
                            fy in tablePeriodOverrides[driverId]!;
                          const val = evaluation.modelEval.getNumberOrNull(driverId, fy);
                          const isEditing =
                            editingCell?.driverId === driverId && editingCell?.periodId === fy;

                          return (
                            <td
                              key={fy}
                              data-testid={`driver-cell-${driverId}-${fy}`}
                              className={`num tabular-nums-mono ${isOverridden ? 'overridden-cell' : ''}`}
                              style={{ cursor: isHist ? 'not-allowed' : 'cell' }}
                              title={
                                isHist
                                  ? isEn
                                    ? 'Historical actuals are locked'
                                    : '历史锁定期间不可覆写'
                                  : isEn
                                    ? 'Double-click to override this year (submit blank to restore slider trajectory)'
                                    : '双击覆写本年度驱动值（清空回车可恢复滑块轨迹）'
                              }
                              onDoubleClick={() => {
                                if (isHist) return;
                                setEditingCell({
                                  driverId,
                                  periodId: fy,
                                  draft: val !== null ? String(Number(val.toFixed(4))) : '',
                                });
                              }}
                            >
                              {isEditing ? (
                                <input
                                  type="number"
                                  autoFocus
                                  data-testid={`driver-override-input-${driverId}-${fy}`}
                                  value={editingCell.draft}
                                  onChange={(e) =>
                                    setEditingCell({ ...editingCell, draft: e.target.value })
                                  }
                                  onBlur={() => {
                                    const trimmed = editingCell.draft.trim();
                                    if (trimmed === '') {
                                      setTableOverride(driverId, fy, null);
                                    } else {
                                      const num = Number(trimmed);
                                      if (Number.isFinite(num)) {
                                        setTableOverride(driverId, fy, num);
                                      }
                                    }
                                    setEditingCell(null);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.currentTarget.blur();
                                    } else if (e.key === 'Escape') {
                                      setEditingCell(null);
                                    }
                                  }}
                                  style={{
                                    width: 68,
                                    height: 22,
                                    textAlign: 'right',
                                    fontSize: 11.5,
                                    border: '1px solid var(--prussian)',
                                  }}
                                />
                              ) : (
                                formatFiniteNumber(val, Math.abs(val ?? 0) >= 100 ? 1 : 2)
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Complete Multi-Period 3-Statement Tables (IS / BS / CF + Isolated Snapshot Columns) */}
          <ThreeStatementsMasterTable />
        </>
      )}

      {/* SUB-TAB 3: Full Compiled IR Causal DAG */}
      {valuationSubTab === 'dag' && (
        <div className="anatomy-plate-card" style={{ padding: '14px 16px' }}>
          <CausalDagExplorerView />
        </div>
      )}

      {/* SUB-TAB 4: Web Worker Reasonable-Band Absolute-Delta Tornado + 5×5 Survival Matrix + Due Diligence Prompts */}
      {valuationSubTab === 'sensitivity' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1.08fr 1fr', gap: 16 }}>
            {/* Tornado Chart (Strictly Absolute Delta, never % elasticity!) */}
            <div className="anatomy-plate-card" style={{ padding: '14px 16px' }} data-testid="tornado-card">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 10,
                }}
              >
                <h3 className="anatomy-plate-title">
                  {isEn
                    ? `Reasonable-Band Absolute-Delta Tornado (${tradeCurr}/sh · Click row to open sandbox)`
                    : `合理带绝对差龙卷风图 (${tradeCurr}/股 · 点击条目定位右栏阀门)`}
                </h3>
                <span className="tabular-nums-mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                  Worker {workerMs.toFixed(1)}ms &lt; 200ms
                </span>
              </div>

              {tornadoResult ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  {(() => {
                    const actualIdx = meta.calendar.fiscal_years.indexOf(meta.calendar.actual_through);
                    const forecastYears = meta.calendar.fiscal_years.slice(actualIdx + 1);
                    const isValveFullyOverridden = (valveId: string): boolean => {
                      const vo = compiledPack.pack.model.drivers.valves.find((v) => v.id === valveId);
                      const drvOv = vo ? tablePeriodOverrides[vo.target_driver_id] : undefined;
                      return (
                        Boolean(drvOv) &&
                        forecastYears.length > 0 &&
                        forecastYears.every((fy) => fy in drvOv!)
                      );
                    };
                    const top10 = tornadoResult.items.slice(0, 10);
                    const extraOverridden = tornadoResult.items
                      .slice(10)
                      .filter((x) => isValveFullyOverridden(x.valveId));
                    const visibleItems = [...top10, ...extraOverridden];
                    const maxSwing = Math.max(1, ...visibleItems.map((x) => x.swingAbs));

                    return visibleItems.map((item) => {
                      const dLow = item.deltaLowAbs ?? 0;
                      const dHigh = item.deltaHighAbs ?? 0;
                      const negDelta = Math.min(0, dLow, dHigh);
                      const posDelta = Math.max(0, dLow, dHigh);
                      const negW = Math.min(48, (Math.abs(negDelta) / maxSwing) * 48);
                      const posW = Math.min(48, (Math.abs(posDelta) / maxSwing) * 48);
                      const isFullyOverridden = isValveFullyOverridden(item.valveId);

                      return (
                        <div
                          key={item.valveId}
                          onClick={() => setRightSandboxCollapsed(false)}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '165px 1fr 96px',
                            alignItems: 'center',
                            gap: 8,
                            cursor: 'pointer',
                            fontSize: 11.5,
                          }}
                        >
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              fontWeight: 600,
                            }}
                            title={`${item.label} [${item.lowInput} .. ${item.highInput}]`}
                          >
                            {item.rank}. {item.label}
                          </span>

                          <div
                            style={{
                              position: 'relative',
                              height: 14,
                              backgroundColor: 'var(--subtle)',
                              borderRadius: 3,
                            }}
                          >
                            <div
                              style={{
                                position: 'absolute',
                                left: '50%',
                                top: 0,
                                bottom: 0,
                                width: 1,
                                backgroundColor: 'var(--ink)',
                              }}
                            />
                            {negW > 0.2 && (
                              <div
                                style={{
                                  position: 'absolute',
                                  right: '50%',
                                  top: 2,
                                  bottom: 2,
                                  width: `${negW}%`,
                                  backgroundColor: 'var(--danger)',
                                  borderRadius: '2px 0 0 2px',
                                }}
                              />
                            )}
                            {posW > 0.2 && (
                              <div
                                style={{
                                  position: 'absolute',
                                  left: '50%',
                                  top: 2,
                                  bottom: 2,
                                  width: `${posW}%`,
                                  backgroundColor: 'var(--verdigris)',
                                  borderRadius: '0 2px 2px 0',
                                }}
                              />
                            )}
                          </div>

                          <span
                            className="tabular-nums-mono"
                            style={{
                              textAlign: 'right',
                              fontWeight: 700,
                              color: isFullyOverridden ? 'var(--ochre)' : 'var(--prussian)',
                              fontSize: isFullyOverridden ? 10.5 : 11.5,
                            }}
                          >
                            {isFullyOverridden
                              ? isEn
                                ? 'Overridden'
                                : '已被覆写'
                              : `Δ ${tradeSym}${formatFiniteNumber(item.swingAbs, 2)}`}
                          </span>
                        </div>
                      );
                    });
                  })()}
                </div>
              ) : (
                <div style={{ padding: 24, color: 'var(--ink-muted)' }}>
                  {isEn ? 'Scanning Tornado sensitivity asynchronously...' : '正在异步扫描龙卷风敏感性…'}
                </div>
              )}
            </div>

            {/* Dual-Axis 5×5 Valuation Survival Matrix */}
            <div className="anatomy-plate-card" style={{ padding: '14px 16px' }} data-testid="matrix-5x5-card">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 6,
                  marginBottom: 10,
                }}
              >
                <h3 className="anatomy-plate-title">
                  {isEn
                    ? `5×5 Dual-Axis Survival Matrix (Pivot: Spot ${tradeSym}${formatFiniteNumber(sotp.spotPriceTrading, 1)})`
                    : `5×5 双轴估值生死矩阵 (分水岭: 现价 ${tradeSym}${formatFiniteNumber(sotp.spotPriceTrading, 1)})`}
                </h3>
                <div style={{ display: 'flex', gap: 6 }}>
                  <select
                    aria-label={isEn ? '5x5 X-Axis Valve' : '5x5 X轴阀门'}
                    value={sensitivityXValveId}
                    onChange={(e) => {
                      if (e.target.value !== sensitivityYValveId) {
                        setSensitivityAxes(e.target.value, sensitivityYValveId);
                      }
                    }}
                    style={{ fontSize: 11, height: 24, maxWidth: 130 }}
                  >
                    {compiledPack.pack.model.drivers.valves.map((v) => (
                      <option key={v.id} value={v.id} disabled={v.id === sensitivityYValveId}>
                        X: {v.label.slice(0, isEn ? 18 : 12)}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={isEn ? '5x5 Y-Axis Valve' : '5x5 Y轴阀门'}
                    value={sensitivityYValveId}
                    onChange={(e) => {
                      if (e.target.value !== sensitivityXValveId) {
                        setSensitivityAxes(sensitivityXValveId, e.target.value);
                      }
                    }}
                    style={{ fontSize: 11, height: 24, maxWidth: 130 }}
                  >
                    {compiledPack.pack.model.drivers.valves.map((v) => (
                      <option key={v.id} value={v.id} disabled={v.id === sensitivityXValveId}>
                        Y: {v.label.slice(0, isEn ? 18 : 12)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {matrix5x5Result ? (
                <table className="ledger-table">
                  <thead>
                    <tr>
                      <th>Y \ X</th>
                      {matrix5x5Result.xAxis.steps.map((xs, xi) => (
                        <th key={xi} className="num tabular-nums-mono">
                          {formatFiniteNumber(xs, Math.abs(xs) >= 100 ? 0 : 2)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matrix5x5Result.grid.map((row, yi) => (
                      <tr key={yi}>
                        <td className="tabular-nums-mono" style={{ fontWeight: 700, backgroundColor: 'var(--subtle)' }}>
                          {formatFiniteNumber(
                            matrix5x5Result.yAxis.steps[yi]!,
                            Math.abs(matrix5x5Result.yAxis.steps[yi]!) >= 100 ? 0 : 2,
                          )}
                        </td>
                        {row.map((cell, xi) => {
                          const isCenter = xi === 2 && yi === 2;
                          const formatted = formatTaggedCellText(cell, { decimals: 1, lang });
                          const numVal =
                            cell.status === 'ok' || cell.status === 'constrained'
                              ? cell.value
                              : null;
                          const aboveSpot =
                            numVal !== null && numVal >= sotp.spotPriceTrading;
                          const vsSpotPct =
                            numVal !== null && sotp.spotPriceTrading > 0
                              ? ((numVal - sotp.spotPriceTrading) / sotp.spotPriceTrading) * 100
                              : null;
                          return (
                            <td
                              key={xi}
                              className="num tabular-nums-mono"
                              style={{
                                fontWeight: isCenter ? 800 : 600,
                                border: isCenter ? '2px solid var(--prussian)' : undefined,
                                backgroundColor:
                                  numVal === null
                                    ? 'var(--subtle)'
                                    : aboveSpot
                                      ? 'var(--verdigris-soft)'
                                      : 'var(--danger-soft)',
                                backgroundImage:
                                  numVal !== null && !aboveSpot
                                    ? 'repeating-linear-gradient(45deg, transparent, transparent 5px, rgba(185,28,28,0.09) 5px, rgba(185,28,28,0.09) 8px)'
                                    : undefined,
                                color:
                                  numVal === null
                                    ? 'var(--ink-muted)'
                                    : aboveSpot
                                      ? 'var(--verdigris)'
                                      : 'var(--danger)',
                              }}
                            >
                              <div>
                                {tradeSym}
                                {formatted.text}
                              </div>
                              {vsSpotPct !== null && (
                                <div style={{ fontSize: 9.5, opacity: 0.85, fontWeight: 600 }}>
                                  {formatFiniteNumber(vsSpotPct, 1, { signed: true, suffix: '%' })}
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div style={{ padding: 24, color: 'var(--ink-muted)' }}>
                  {isEn ? 'Computing 5×5 matrix...' : '正在计算 5×5 矩阵…'}
                </div>
              )}
            </div>
          </div>

          {/* Due Diligence 5 Prompts */}
          <div className="anatomy-plate-card" style={{ padding: '14px 16px' }}>
            <h3 className="anatomy-plate-title" style={{ marginBottom: 10 }}>
              {isEn
                ? 'Institutional Buy-Side Due-Diligence Stress Prompts'
                : '买方尽调核心拷问与联动压力测试 (Due Diligence Prompts)'}
            </h3>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
                gap: 12,
              }}
            >
              {compiledPack.pack.scene.due_diligence_prompts.map((dd) => (
                <div
                  key={dd.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-control)',
                    border: '1px solid var(--border)',
                    backgroundColor: 'var(--paper)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontWeight: 700, fontSize: 12.5 }}>
                      <AlertCircle size={14} strokeWidth={1.5} style={{ color: 'var(--ochre)', flexShrink: 0, marginTop: 2 }} />
                      <span>{dd.title}</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 5 }}>
                      {dd.risk_summary}
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {dd.linked_valve_ids.map((vid) => (
                      <button
                        key={vid}
                        type="button"
                        className="cmd-btn"
                        style={{ height: 22, padding: '0 7px', fontSize: 11 }}
                        onClick={() => setRightSandboxCollapsed(false)}
                      >
                        <Sliders size={10} strokeWidth={1.5} />
                        <span>{vid}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

const ThreeStatementsMasterTable: React.FC = () => {
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const evaluation = useWorkbenchStore((s) => s.evaluation);
  const lang = useWorkbenchStore((s) => s.lang);
  const openCausalModalForRow = useWorkbenchStore((s) => s.openCausalModalForRow);
  const isEn = lang === 'en';

  const meta = compiledPack.pack.meta;
  const acc = evaluation.accounting;
  const periods = acc.periods;
  const snapshots = meta.calendar.snapshots;
  const stub = meta.calendar.stub_period;
  const repUnit = scaleUnitLabel(acc.scale, acc.currency, lang);

  interface StatementRowDef {
    readonly section: string;
    readonly label: string;
    readonly bold?: boolean;
    readonly dagNodeId?: string;
    readonly snapshotKey?: string;
    readonly getter: (p: (typeof periods)[number]) => TaggedCell;
  }

  const secIS = isEn ? 'Consolidated Income Statement (IS)' : '合并利润表 (IS)';
  const secBS = isEn ? 'Consolidated Balance Sheet (BS)' : '合并资产负债表 (BS)';
  const secCF = isEn ? 'Consolidated Cash Flow Statement (CF)' : '合并现金流量表 (CF)';

  const rows: readonly StatementRowDef[] = [
    {
      section: secIS,
      label: isEn ? 'Total Revenue' : '营业总收入 (Revenue)',
      bold: true,
      dagNodeId: 'acct_consolidated_revenue',
      snapshotKey: 'revenue',
      getter: (p) => p.incomeStatement.revenue,
    },
    {
      section: secIS,
      label: isEn ? 'Cost of Revenue (GAAP COGS)' : '营业成本 (GAAP COGS)',
      getter: (p) => p.incomeStatement.cogs,
    },
    {
      section: secIS,
      label: isEn ? 'Gross Profit' : '毛利润 (Gross Profit)',
      bold: true,
      snapshotKey: 'gross_profit',
      getter: (p) => p.incomeStatement.grossProfit,
    },
    {
      section: secIS,
      label: isEn ? 'Research & Development (R&D)' : '研发费用 (R&D)',
      snapshotKey: 'rd_expense',
      getter: (p) => p.incomeStatement.rdExpense,
    },
    {
      section: secIS,
      label: isEn ? 'Selling, General & Admin (SG&A)' : '销售及管理费用 (SG&A)',
      snapshotKey: 'sga_expense',
      getter: (p) => p.incomeStatement.sgaExpense,
    },
    {
      section: secIS,
      label: isEn ? 'Operating Income (EBIT)' : '营业利润 (Operating Income / EBIT)',
      bold: true,
      dagNodeId: 'acct_consolidated_ebit',
      snapshotKey: 'operating_income',
      getter: (p) => p.incomeStatement.operatingIncome,
    },
    {
      section: secIS,
      label: isEn ? 'Memo: Total Depreciation & Amortization (D&A)' : '其中：折旧与摊销合计 (D&A)',
      dagNodeId: 'acct_da_total',
      snapshotKey: 'da_total',
      getter: (p) => p.incomeStatement.daTotal,
    },
    {
      section: secIS,
      label: isEn ? 'Memo: Share-Based Compensation (SBC)' : '其中：股权激励费用 (SBC)',
      snapshotKey: 'sbc_total',
      getter: (p) => p.incomeStatement.sbcExpense,
    },
    {
      section: secIS,
      label: isEn ? 'Consolidated Net Income' : '合并期内净利润 (Net Income)',
      bold: true,
      dagNodeId: 'acct_net_income',
      snapshotKey: 'net_income',
      getter: (p) => p.incomeStatement.netIncome,
    },
    {
      section: secBS,
      label: isEn ? 'Cash & Cash Equivalents (Unique Balancing Plug)' : '账面现金及现金等价物 (唯一平衡项)',
      bold: true,
      dagNodeId: 'acct_closing_cash',
      getter: (p) => p.balanceSheet.cashAndEquivalents,
    },
    {
      section: secBS,
      label: isEn ? 'Total Cash & Short-Term Investments' : '广义现金及理财储备合计',
      snapshotKey: 'cash_and_investments',
      getter: (p) => p.balanceSheet.totalCashAndInvestments,
    },
    {
      section: secBS,
      label: isEn ? 'Property, Plant & Equipment, Net (PP&E)' : '物业厂房及设备净值 (PP&E Net)',
      getter: (p) => p.balanceSheet.ppeNet,
    },
    {
      section: secBS,
      label: isEn ? 'Total Assets' : '资产总计 (Total Assets)',
      bold: true,
      getter: (p) => p.balanceSheet.totalAssets,
    },
    {
      section: secBS,
      label: isEn ? 'On-BS Deferred Revenue (Excl. Off-BS RPO)' : '表内合同负债 (Deferred Revenue，不含表外 RPO)',
      getter: (p) => p.balanceSheet.deferredRevenue,
    },
    {
      section: secBS,
      label: isEn ? 'Total Interest-Bearing Debt Principal' : '有息债务本金合计',
      getter: (p) => p.balanceSheet.totalDebtPrincipal,
    },
    {
      section: secBS,
      label: isEn ? 'Total Liabilities' : '负债总计 (Total Liabilities)',
      bold: true,
      getter: (p) => p.balanceSheet.totalLiabilities,
    },
    {
      section: secBS,
      label: isEn ? 'Total Shareholders Equity' : '股东权益合计 (Total Equity)',
      bold: true,
      getter: (p) => p.balanceSheet.totalEquity,
    },
    {
      section: secCF,
      label: isEn ? 'Operating Cash Flow (GAAP OCF, incl. SBC add-back)' : '经营活动现金流净额 (GAAP OCF，含 SBC 加回)',
      bold: true,
      dagNodeId: 'acct_gaap_ocf',
      snapshotKey: 'gaap_ocf',
      getter: (p) => p.cashFlow.gaapOcf,
    },
    {
      section: secCF,
      label: isEn ? 'Capital Expenditures (CapEx Outflow)' : '资本开支流出 (CapEx)',
      dagNodeId: 'acct_total_capex',
      snapshotKey: 'capex',
      getter: (p) => p.cashFlow.capex,
    },
    {
      section: secCF,
      label: isEn ? 'Net Financing Cash Flow (CFF)' : '筹资活动现金流净额 (CFF)',
      getter: (p) => p.cashFlow.cffTotal,
    },
    {
      section: secCF,
      label: isEn ? 'Free Cash Flow (FCF = OCF − CapEx)' : '企业自由现金流 (FCF = OCF − CapEx)',
      bold: true,
      dagNodeId: 'acct_free_cash_flow',
      snapshotKey: 'fcf',
      getter: (p) => p.cashFlow.freeCashFlow,
    },
  ];

  return (
    <div className="anatomy-plate-card" style={{ padding: '14px 16px' }} data-testid="three-statements-table">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 10,
        }}
      >
        <h3 className="anatomy-plate-title">
          {isEn
            ? `Built-In 3-Statement Reconciled Ledger (${acc.profile} · Unit: ${repUnit} · A=L+E Tol ≤ 1e-6×Rev)`
            : `内置标准三表勾稽总账 (${acc.profile} · 单位: ${repUnit} · 资产=负债+权益 容差 ≤ 1e-6×营收)`}
        </h3>
        <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
          {isEn
            ? 'Click any branched row to inspect direct upstream/downstream DAG & source valves'
            : '点击带因果分支的行可展开上下游直接依赖与源头叶子阀门'}
        </span>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table className="ledger-table">
          <thead>
            <tr>
              <th>{isEn ? 'Statement Line Item' : '报表科目'}</th>
              {periods.map((p) => (
                <th key={p.periodId} className="num tabular-nums-mono">
                  <div>{p.periodId}</div>
                  {p.isStubPeriod && stub && (
                    <div style={{ fontSize: 10, color: 'var(--prussian)' }}>
                      {stub.realized_label}+{stub.remaining_label}
                    </div>
                  )}
                </th>
              ))}
              {snapshots.map((sn, sIdx) => (
                <th
                  key={sn.snapshot_id}
                  className={`num tabular-nums-mono ${sIdx === 0 ? 'snapshot-divider' : ''}`}
                >
                  <div>{sn.snapshot_id}</div>
                  <div style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                    {isEn ? 'Snapshot' : '快照(隔离)'}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, rIdx) => {
              const prevSection = rIdx > 0 ? rows[rIdx - 1]!.section : null;
              const showSectionHeader = r.section !== prevSection;
              return (
                <React.Fragment key={`${r.section}-${r.label}`}>
                  {showSectionHeader && (
                    <tr>
                      <td
                        colSpan={1 + periods.length + snapshots.length}
                        style={{
                          backgroundColor: 'var(--subtle)',
                          fontWeight: 700,
                          color: 'var(--prussian)',
                          fontSize: 12,
                        }}
                      >
                        {r.section}
                      </td>
                    </tr>
                  )}
                  <tr
                    className={r.dagNodeId ? 'clickable-row' : undefined}
                    onClick={() => {
                      if (r.dagNodeId) openCausalModalForRow(r.dagNodeId);
                    }}
                  >
                    <td style={{ fontWeight: r.bold ? 700 : 500 }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span>{r.label}</span>
                        {r.dagNodeId && (
                          <GitBranch size={11} strokeWidth={1.5} style={{ color: 'var(--prussian)' }} />
                        )}
                      </span>
                    </td>
                    {periods.map((p) => {
                      const cell = r.getter(p);
                      const formatted = formatTaggedCellText(cell, { decimals: 2, lang });
                      return (
                        <td
                          key={p.periodId}
                          className="num tabular-nums-mono"
                          style={{
                            fontWeight: r.bold ? 700 : 400,
                            color:
                              cell.status === 'constrained' && cell.bound === 'funding_gap'
                                ? 'var(--danger)'
                                : formatted.isNonNumeric
                                  ? 'var(--ink-muted)'
                                  : undefined,
                          }}
                        >
                          {cell.status === 'constrained' && cell.bound === 'funding_gap' && (
                            <div style={{ marginBottom: 2 }}>
                              <CellStateBadge cell={cell} />
                            </div>
                          )}
                          <span>{formatted.text}</span>
                        </td>
                      );
                    })}
                    {snapshots.map((sn, sIdx) => {
                      const snapCell = r.snapshotKey ? sn.metrics[r.snapshotKey] : undefined;
                      return (
                        <td
                          key={sn.snapshot_id}
                          className={`num tabular-nums-mono ${sIdx === 0 ? 'snapshot-divider' : ''}`}
                          style={{ color: 'var(--ink-secondary)' }}
                        >
                          {snapCell && snapCell.value !== null
                            ? formatFiniteNumber(snapCell.value, 2)
                            : '—'}
                        </td>
                      );
                    })}
                  </tr>
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
