import React, { useMemo } from 'react';
import { useWorkbenchStore } from '../store/useWorkbenchStore.js';
import { AnatomyPlateCard, PlateLedgerRow } from '../components/common/AnatomyPlateCard.js';
import {
  formatPeerCapacityValueText,
  formatPeerUnitEconText,
  formatSubjectModelConcise,
  isNegativeBenchmarkPeer,
  resolveS3ArenaLabels,
} from '../lib/s3ArenaLabels.js';

export const S3PeerArenaStage: React.FC = () => {
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const lang = useWorkbenchStore((s) => s.lang);
  const s3 = compiledPack.pack.scene.s3_peer_arena;
  const labels = useMemo(() => resolveS3ArenaLabels(s3, lang), [s3, lang]);
  const rulerUnit =
    lang === 'en' && s3.metric_ruler_unit === 'sqm' ? 'm²' : s3.metric_ruler_unit;

  const subjectPeers = s3.peers.filter((p) => p.is_subject_company);
  const externalPeers = s3.peers.filter((p) => !p.is_subject_company);
  const conciseSubject = formatSubjectModelConcise(subjectPeers[0], s3, lang);

  const peerRows: PlateLedgerRow[] = useMemo(
    () =>
      s3.peers.map((p) => {
        const capText = formatPeerCapacityValueText(p, s3, false, lang);
        const unitText = formatPeerUnitEconText(p, lang);
        return {
          id: p.id,
          label: `${p.company_name} · ${p.product_or_format_name}`,
          formula:
            lang === 'en'
              ? `1:1 Scale ${p.physical_height_or_area_m}${rulerUnit} × Width ${p.physical_width_or_diameter_m}m`
              : `1:1 尺寸 ${p.physical_height_or_area_m}${rulerUnit} × 宽 ${p.physical_width_or_diameter_m}m`,
          formattedValue: `${capText} · ${unitText}`,
          benchmarkOrShare: `${labels.ratioShareLabel} ${Math.round(
            p.reusable_or_self_owned_ratio * 100,
          )}% · ${p.annual_volume_note}`,
          tag: p.capacity_metric_value.tag,
          sourceId: p.capacity_metric_value.source_id,
        };
      }),
    [s3, labels, lang, rulerUnit],
  );

  return (
    <div data-testid="stage-S3">
      {/* Above-the-fold 520px 1:1 True Metric Scale 3D Lineup */}
      <div className="hero-stage-shell" style={{ background: 'transparent' }}>
        <div className="hero-kpis-overlay">
          <div className="hero-kpi-buoy">
            <div className="hero-kpi-label">
              {lang === 'en' ? '1:1 True Physical Scale Baseline' : '1:1 真实物理比例尺基准'}
            </div>
            <div className="hero-kpi-value tabular-nums-mono">
              <span style={{ whiteSpace: 'nowrap' }}>
                {lang === 'en' ? `${s3.peers.length} Peers 1:1` : `${s3.peers.length} 强同台`}
              </span>{' '}
              <span style={{ whiteSpace: 'nowrap', fontSize: '0.82em', fontWeight: 600 }}>
                ({labels.rulerBadgeLabel})
              </span>
            </div>
          </div>
          <div className="hero-kpi-buoy">
            <div className="hero-kpi-label">{labels.subjectModelHeading}</div>
            <div
              className="hero-kpi-value tabular-nums-mono"
              style={{
                color: 'var(--prussian)',
                fontSize: conciseSubject.length > 8 ? 'clamp(12px, 1.05vw, 15px)' : undefined,
                lineHeight: 1.24,
                whiteSpace: 'normal',
                overflowWrap: 'anywhere',
              }}
              title={subjectPeers[0]?.product_or_format_name}
            >
              <span>{conciseSubject}</span>{' '}
              <span style={{ whiteSpace: 'nowrap', fontSize: '0.84em' }}>
                ({subjectPeers[0]?.physical_height_or_area_m}
                {rulerUnit})
              </span>
            </div>
          </div>
          <div className="hero-kpi-buoy">
            <div className="hero-kpi-label">{labels.ratioKpiHeading}</div>
            <div className="hero-kpi-value tabular-nums-mono" style={{ color: 'var(--verdigris)' }}>
              <span style={{ whiteSpace: 'nowrap' }}>
                +{Math.round((subjectPeers[0]?.reusable_or_self_owned_ratio ?? 0) * 100)}%{' '}
                {lang === 'en' ? 'Solid Fill' : '实心编码'}
              </span>
            </div>
          </div>
          <div className="hero-kpi-buoy">
            <div className="hero-kpi-label">
              {lang === 'en'
                ? `Peer Counter-Examples (${externalPeers.length} Rivals)`
                : `对手反例对照 (${externalPeers.length} 家竞品)`}
            </div>
            <div
              className="hero-kpi-value tabular-nums-mono"
              style={{
                color: 'var(--danger)',
                fontSize: labels.negativeBenchmarkBadge.length > 6 ? 'clamp(12px, 1.08vw, 15.5px)' : undefined,
                lineHeight: 1.24,
              }}
            >
              <span style={{ whiteSpace: 'nowrap' }}>
                {lang === 'en' ? '45° Hatch' : '45°斜纹'}
              </span>{' '}
              <span style={{ whiteSpace: 'nowrap', fontSize: '0.84em' }}>
                {labels.negativeBenchmarkBadge}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Below-the-fold Peer Tri-Arena Matrix */}
      <div className="below-fold-plates">
        <AnatomyPlateCard
          plateId="s3-peer-tri-arena"
          title={
            lang === 'en'
              ? `Peer Tri-Arena Matrix: Physical Supply × Unit Cost / Price × Scale Moat (${s3.peers.length} Peers)`
              : `同业三联竞技台：物理供给结构 × 单位成本/价格带 × 规模护城河 (${s3.peers.length} 强同口径对照)`
          }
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
              const isNegExample = isNegativeBenchmarkPeer(peer, s3);
              const capDisplay = formatPeerCapacityValueText(peer, s3, false, lang);
              const unitDisplay = formatPeerUnitEconText(peer, lang);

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
                      {lang === 'en' ? 'Scale' : '尺寸'} {peer.physical_height_or_area_m}
                      {rulerUnit} · {labels.ratioShortLabel}{' '}
                      {Math.round(peer.reusable_or_self_owned_ratio * 100)}%
                    </div>
                  </div>

                  {/* Bar 1: Capacity / Scale */}
                  <div>
                    <div
                      className="tabular-nums-mono"
                      style={{ fontSize: 11, fontWeight: 600, marginBottom: 3 }}
                    >
                      {labels.capacityBarLabel}: {capDisplay}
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

                  {/* Bar 2: Unit Economics / Price Positioning */}
                  <div>
                    <div
                      className="tabular-nums-mono"
                      style={{ fontSize: 11, fontWeight: 600, marginBottom: 3 }}
                    >
                      {labels.unitEconomicsBarLabel}: {unitDisplay}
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
