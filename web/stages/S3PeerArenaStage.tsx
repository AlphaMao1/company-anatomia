import React, { useMemo } from 'react';
import { useWorkbenchStore } from '../store/useWorkbenchStore.js';
import { formatFiniteNumber, formatMoneyInScale } from '../lib/formatters.js';
import { AnatomyPlateCard, PlateLedgerRow } from '../components/common/AnatomyPlateCard.js';

export const S3PeerArenaStage: React.FC = () => {
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const s3 = compiledPack.pack.scene.s3_peer_arena;
  const isRocket = s3.metric_ruler_unit === 'm';

  const subjectPeers = s3.peers.filter((p) => p.is_subject_company);
  const externalPeers = s3.peers.filter((p) => !p.is_subject_company);

  const peerRows: PlateLedgerRow[] = useMemo(
    () =>
      s3.peers.map((p) => {
        const capVal = p.capacity_metric_value.value ?? 0;
        const unitVal = p.unit_price_or_cost_value.value ?? 0;
        const unitText = p.unit_price_or_cost_value.currency
          ? formatMoneyInScale(
              unitVal,
              p.unit_price_or_cost_value.scale,
              p.unit_price_or_cost_value.currency,
              1,
            )
          : `${formatFiniteNumber(unitVal, 0)} ${p.unit_price_or_cost_value.unit}`;
        return {
          id: p.id,
          label: `${p.company_name} · ${p.product_or_format_name}`,
          formula: `1:1 尺寸 ${p.physical_height_or_area_m}${s3.metric_ruler_unit} × 宽 ${p.physical_width_or_diameter_m}m`,
          formattedValue: `${formatFiniteNumber(capVal, capVal >= 100 ? 0 : 1)} ${
            p.capacity_metric_value.unit === '1' ? '家门店' : p.capacity_metric_value.unit
          } · ${unitText}`,
          benchmarkOrShare: `${isRocket ? '可复用比' : '自产供应链比'} ${Math.round(
            p.reusable_or_self_owned_ratio * 100,
          )}% · ${p.annual_volume_note}`,
          tag: p.capacity_metric_value.tag,
          sourceId: p.capacity_metric_value.source_id,
        };
      }),
    [s3, isRocket],
  );

  return (
    <div data-testid="stage-S3">
      {/* Above-the-fold 520px 1:1 True Metric Scale 3D Lineup */}
      <div className="hero-stage-shell" style={{ background: 'transparent' }}>
        <div className="hero-kpis-overlay">
          <div className="hero-kpi-buoy">
            <div className="hero-kpi-label">1:1 真实物理比例尺基准</div>
            <div className="hero-kpi-value tabular-nums-mono">
              <span style={{ whiteSpace: 'nowrap' }}>{s3.peers.length} 强同台</span>{' '}
              <span style={{ whiteSpace: 'nowrap', fontSize: '0.82em', fontWeight: 600 }}>
                ({isRocket ? '米制 m' : '标准店 ㎡'})
              </span>
            </div>
          </div>
          <div className="hero-kpi-buoy">
            <div className="hero-kpi-label">本标的主力型号 / 店型</div>
            <div className="hero-kpi-value tabular-nums-mono" style={{ color: 'var(--prussian)' }}>
              {(() => {
                const rawName = subjectPeers[0]?.product_or_format_name ?? '';
                const concise = isRocket
                  ? rawName.replace(/[\u4e00-\u9fff].*$/, '').trim() || rawName.slice(0, 12)
                  : rawName.replace(/^\d+\s*㎡\s*/, '').slice(0, 6) || rawName.slice(0, 8);
                return (
                  <>
                    <span>{concise}</span>{' '}
                    <span style={{ whiteSpace: 'nowrap', fontSize: '0.84em' }}>
                      ({subjectPeers[0]?.physical_height_or_area_m}
                      {s3.metric_ruler_unit})
                    </span>
                  </>
                );
              })()}
            </div>
          </div>
          <div className="hero-kpi-buoy">
            <div className="hero-kpi-label">{isRocket ? '可回收复用比例' : '核心食材自产率'}</div>
            <div className="hero-kpi-value tabular-nums-mono" style={{ color: 'var(--verdigris)' }}>
              <span style={{ whiteSpace: 'nowrap' }}>
                +{Math.round((subjectPeers[0]?.reusable_or_self_owned_ratio ?? 0) * 100)}% 实心编码
              </span>
            </div>
          </div>
          <div className="hero-kpi-buoy">
            <div className="hero-kpi-label">对手反例对照 ({externalPeers.length} 家竞品)</div>
            <div className="hero-kpi-value tabular-nums-mono" style={{ color: 'var(--danger)' }}>
              <span style={{ whiteSpace: 'nowrap' }}>45°斜纹</span>{' '}
              <span style={{ whiteSpace: 'nowrap', fontSize: '0.84em' }}>报废/高租</span>
            </div>
          </div>
        </div>
      </div>

      {/* Below-the-fold Peer Tri-Arena Matrix */}
      <div className="below-fold-plates">
        <AnatomyPlateCard
          plateId="s3-peer-tri-arena"
          title={`同业三联竞技台：物理供给结构 × 单位成本/价格带 × 规模护城河 (${s3.peers.length} 强同口径对照)`}
          primaryTag="industry"
          primarySourceId={s3.peers[0]?.capacity_metric_value.source_id}
          tableRows={peerRows}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {s3.peers.map((peer) => {
              const maxCap = Math.max(
                1,
                ...s3.peers.map((x) => x.capacity_metric_value.value ?? 0),
              );
              const maxPrice = Math.max(
                1,
                ...s3.peers.map((x) => x.unit_price_or_cost_value.value ?? 0),
              );
              const capVal = peer.capacity_metric_value.value ?? 0;
              const priceVal = peer.unit_price_or_cost_value.value ?? 0;
              const isNegExample =
                peer.reusable_or_self_owned_ratio === 0 ||
                (!isRocket && peer.physical_height_or_area_m >= 120);

              return (
                <div
                  key={peer.id}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '220px 1fr 1fr 270px',
                    alignItems: 'center',
                    gap: 14,
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-control)',
                    border: `1px solid ${
                      peer.is_subject_company ? 'var(--prussian)' : 'var(--border)'
                    }`,
                    backgroundColor: peer.is_subject_company
                      ? 'color-mix(in srgb, var(--prussian-soft) 28%, var(--surface))'
                      : 'var(--paper)',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 12.5 }}>
                      {peer.company_name} · {peer.product_or_format_name}
                    </div>
                    <div className="tabular-nums-mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                      尺寸 {peer.physical_height_or_area_m}
                      {s3.metric_ruler_unit} · {isRocket ? '复用' : '自产'}{' '}
                      {Math.round(peer.reusable_or_self_owned_ratio * 100)}%
                    </div>
                  </div>

                  {/* Bar 1: Capacity / Store Scale */}
                  <div>
                    <div
                      className="tabular-nums-mono"
                      style={{ fontSize: 11, fontWeight: 600, marginBottom: 3 }}
                    >
                      {isRocket ? 'LEO 运力' : '全球门店'}:{' '}
                      {formatFiniteNumber(capVal, capVal >= 100 ? 0 : 1)}{' '}
                      {peer.capacity_metric_value.unit === '1'
                        ? '家'
                        : peer.capacity_metric_value.unit}
                    </div>
                    <div
                      style={{
                        height: 8,
                        backgroundColor: 'var(--subtle)',
                        borderRadius: 3,
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${Math.max(3, (capVal / maxCap) * 100)}%`,
                          height: '100%',
                          backgroundColor: peer.is_subject_company
                            ? 'var(--prussian)'
                            : 'var(--verdigris)',
                        }}
                      />
                    </div>
                  </div>

                  {/* Bar 2: Unit Cost / Price Positioning */}
                  <div>
                    <div
                      className="tabular-nums-mono"
                      style={{ fontSize: 11, fontWeight: 600, marginBottom: 3 }}
                    >
                      {isRocket ? '入轨单价' : '主力杯单价'}:{' '}
                      {peer.unit_price_or_cost_value.currency
                        ? formatMoneyInScale(
                            priceVal,
                            peer.unit_price_or_cost_value.scale,
                            peer.unit_price_or_cost_value.currency,
                            1,
                          )
                        : `$${formatFiniteNumber(priceVal, 0)}/kg`}
                    </div>
                    <div
                      style={{
                        height: 8,
                        backgroundColor: 'var(--subtle)',
                        borderRadius: 3,
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${Math.max(4, (priceVal / maxPrice) * 100)}%`,
                          height: '100%',
                          backgroundColor: isNegExample ? 'var(--danger)' : 'var(--ochre)',
                        }}
                      />
                    </div>
                  </div>

                  <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                    <div>{peer.annual_volume_note}</div>
                    <div style={{ color: isNegExample ? 'var(--danger)' : 'var(--ink-muted)' }}>
                      {peer.moat_differentiation_note}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </AnatomyPlateCard>
      </div>
    </div>
  );
};
