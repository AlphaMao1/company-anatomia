import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Boxes, CheckCircle2, Compass, Cpu, Layers, ShieldCheck, X } from 'lucide-react';
import {
  COMPOSABLE_CAD_PRESET_RECIPES,
  COMPOSABLE_PRIMITIVE_CATALOG,
} from '../../../src/methodology/composableCadSpec.js';
import {
  deriveCompanyMethodologyBlueprint,
  INTANGIBLE_PHYSICALIZATION_PLAYBOOK,
  SPATIAL_MECHANISM_TAXONOMY,
} from '../../../src/methodology/physicalizationEngine.js';
import { useWorkbenchStore } from '../../store/useWorkbenchStore.js';
import { t } from '../../i18n/uiStrings.js';

/**
 * Museum-Grade Modeling Methodology & Composable CAD Grammar Modal:
 * - Tab 1: Live 4-Law Physicalization Blueprint auto-derived from the active CompiledCompanyPack;
 * - Tab 2: Universal Intangible Business (E-Commerce / SaaS / AI / Fintech) Physicalization Playbook
 *   + 12 Bartosz-grade Composable Parametric CAD Primitives + 4 Unseen-Archetype Recipes.
 */
export const MethodologyDrawerModal: React.FC = () => {
  const open = useWorkbenchStore((s) => s.methodologyModalOpen);
  const closeMethodologyModal = useWorkbenchStore((s) => s.closeMethodologyModal);
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const lang = useWorkbenchStore((s) => s.lang);
  const setLayer = useWorkbenchStore((s) => s.setLayer);

  const [activeTab, setActiveTab] = useState<'active' | 'grammar'>('active');

  const blueprint = useMemo(
    () => deriveCompanyMethodologyBlueprint(compiledPack, lang),
    [compiledPack, lang],
  );

  if (!open || typeof document === 'undefined') return null;

  const isEn = lang === 'en';
  const presetList = Object.values(COMPOSABLE_CAD_PRESET_RECIPES);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t(lang, 'meth.modal_title')}
      data-testid="methodology-modal"
      onClick={closeMethodologyModal}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.42)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        zIndex: 145,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(1120px, 95vw)',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: 'var(--surface)',
          border: '1px solid var(--border-strong)',
          borderRadius: 'var(--radius-card)',
          boxShadow: 'var(--shadow-float)',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '14px 20px',
            borderBottom: '1px solid var(--border)',
            backgroundColor: 'var(--surface)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
            <Compass size={17} strokeWidth={1.5} style={{ color: 'var(--prussian)', flexShrink: 0 }} />
            <div>
              <div
                style={{
                  fontWeight: 700,
                  fontSize: 15,
                  fontFamily: 'var(--font-heading)',
                  color: 'var(--ink)',
                }}
              >
                {t(lang, 'meth.modal_title')}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                {isEn
                  ? `${blueprint.companyName} · ${blueprint.businessMediumLabel} · Press Esc to close`
                  : `${blueprint.companyName} · ${blueprint.businessMediumLabel} · 按 Esc 返回舞台`}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="cmd-btn"
            data-testid="methodology-modal-close-btn"
            onClick={closeMethodologyModal}
          >
            <X size={14} strokeWidth={1.5} />
            <span>{t(lang, 'dag.close')}</span>
          </button>
        </div>

        {/* Tab Strip */}
        <div
          role="tablist"
          style={{
            display: 'flex',
            gap: 8,
            padding: '10px 20px',
            borderBottom: '1px solid var(--border)',
            backgroundColor: 'var(--subtle)',
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'active'}
            data-testid="methodology-tab-active"
            className={`cmd-btn ${activeTab === 'active' ? 'active' : ''}`}
            onClick={() => setActiveTab('active')}
          >
            <Layers size={13} strokeWidth={1.5} />
            <span>
              {t(lang, 'meth.tab_active')} ({blueprint.companyName})
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'grammar'}
            data-testid="methodology-tab-grammar"
            className={`cmd-btn ${activeTab === 'grammar' ? 'active' : ''}`}
            onClick={() => setActiveTab('grammar')}
          >
            <Boxes size={13} strokeWidth={1.5} />
            <span>{t(lang, 'meth.tab_grammar')}</span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '18px 20px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          {activeTab === 'active' ? (
            <>
              {/* Law 1: Conserved Substrates */}
              <section
                data-testid="methodology-law1-section"
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-control)',
                  padding: '14px 16px',
                  backgroundColor: 'var(--paper)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                    marginBottom: 10,
                  }}
                >
                  <h4 style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: 'var(--prussian)' }}>
                    {t(lang, 'meth.law1_title')}
                  </h4>
                  <span
                    className="tabular-nums-mono"
                    style={{
                      padding: '2px 8px',
                      borderRadius: 'var(--radius-pill)',
                      backgroundColor: 'var(--prussian-soft)',
                      color: 'var(--prussian)',
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  >
                    {t(lang, 'meth.medium_label')}: {blueprint.businessMedium}
                  </span>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                    gap: 10,
                  }}
                >
                  {blueprint.law1Substrates.map((sub) => (
                    <div
                      key={sub.id}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 'var(--radius-control)',
                        border: '1px solid var(--border)',
                        backgroundColor: 'var(--surface)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: 12.5, color: 'var(--ink)' }}>
                        {sub.label}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', lineHeight: 1.45 }}>
                        {sub.conservationLaw}
                      </div>
                      <div
                        className="tabular-nums-mono"
                        style={{
                          fontSize: 11,
                          color: 'var(--verdigris)',
                          marginTop: 2,
                        }}
                      >
                        {sub.evidenceFound}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Law 2: Powers-of-Ten Scale Ladder */}
              <section
                data-testid="methodology-law2-section"
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-control)',
                  padding: '14px 16px',
                  backgroundColor: 'var(--paper)',
                }}
              >
                <h4 style={{ margin: '0 0 10px', fontSize: 13.5, fontWeight: 700, color: 'var(--prussian)' }}>
                  {t(lang, 'meth.law2_title')}
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                  {blueprint.law2ScaleLadder.map((rung) => (
                    <div
                      key={rung.scaleOrder}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 'var(--radius-control)',
                        border: '1px solid var(--border)',
                        backgroundColor: 'var(--surface)',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          marginBottom: 4,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span
                            className="tabular-nums-mono"
                            style={{
                              padding: '1px 7px',
                              borderRadius: 4,
                              backgroundColor: 'var(--prussian)',
                              color: '#FFFFFF',
                              fontSize: 11,
                              fontWeight: 700,
                            }}
                          >
                            {rung.scaleOrder}
                          </span>
                          <span style={{ fontWeight: 700, fontSize: 12.5, color: 'var(--ink)' }}>
                            {rung.title}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="cmd-btn"
                          style={{ height: 22, padding: '0 7px', fontSize: 11 }}
                          onClick={() => {
                            setLayer(rung.layerId);
                            closeMethodologyModal();
                          }}
                        >
                          {isEn ? `Jump ${rung.layerId}` : `跳转 ${rung.layerId}`}
                        </button>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginBottom: 6 }}>
                        {rung.summary}
                      </div>
                      <ul
                        style={{
                          margin: 0,
                          paddingLeft: 18,
                          fontSize: 11.5,
                          color: 'var(--ink-muted)',
                          lineHeight: 1.5,
                        }}
                      >
                        {rung.extractedItems.slice(0, 4).map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>

              {/* Law 3: 6 Spatial Mechanisms */}
              <section
                data-testid="methodology-law3-section"
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-control)',
                  padding: '14px 16px',
                  backgroundColor: 'var(--paper)',
                }}
              >
                <h4 style={{ margin: '0 0 10px', fontSize: 13.5, fontWeight: 700, color: 'var(--prussian)' }}>
                  {t(lang, 'meth.law3_title')}
                </h4>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
                    gap: 10,
                  }}
                >
                  {blueprint.law3MechanismBindings.map((m) => (
                    <div
                      key={m.mechanismId}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 'var(--radius-control)',
                        border: '1px solid var(--border)',
                        backgroundColor: 'var(--surface)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 5,
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: 12, color: 'var(--ink)' }}>
                        {m.title}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', lineHeight: 1.45 }}>
                        {m.liveMappingSummary}
                      </div>
                      <div
                        className="tabular-nums-mono"
                        style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}
                      >
                        CAD: {m.recommendedPrimitives.join(' · ')}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Law 4: Causal Closure Audit */}
              <section
                data-testid="methodology-law4-section"
                style={{
                  border: '1px solid var(--prussian)',
                  borderRadius: 'var(--radius-control)',
                  padding: '14px 16px',
                  backgroundColor: 'color-mix(in srgb, var(--prussian-soft) 28%, var(--surface))',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 10 }}>
                  <ShieldCheck size={15} strokeWidth={1.6} style={{ color: 'var(--prussian)' }} />
                  <h4 style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: 'var(--prussian)' }}>
                    {t(lang, 'meth.law4_title')}
                  </h4>
                </div>
                <div
                  className="tabular-nums-mono"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                    gap: 10,
                    fontSize: 12,
                  }}
                >
                  <div style={{ padding: '8px 10px', backgroundColor: 'var(--surface)', borderRadius: 4, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                      {isEn ? 'Leaf Drivers / Bound Valves' : '叶子驱动 / 绑定滑块阀门'}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--ink)' }}>
                      {blueprint.law4CausalClosure.leafDriverCount} / {blueprint.law4CausalClosure.valveCount}
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--verdigris)' }}>
                      ramp={blueprint.law4CausalClosure.valveSemanticsBreakdown.ramp_target} · run=
                      {blueprint.law4CausalClosure.valveSemanticsBreakdown.run_rate_level} · timing=
                      {blueprint.law4CausalClosure.valveSemanticsBreakdown.event_timing}
                    </div>
                  </div>
                  <div style={{ padding: '8px 10px', backgroundColor: 'var(--surface)', borderRadius: 4, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                      {isEn ? 'Accounting Kernel & Bridge' : '内置三表核与具名桥接'}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--ink)' }}>
                      {blueprint.law4CausalClosure.accountingProfile} ·{' '}
                      {blueprint.law4CausalClosure.bridgeItemsWithMultiStatementLinks}/
                      {blueprint.law4CausalClosure.bridgeItemCount}
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--verdigris)' }}>
                      {isEn ? 'Cash = Unique BS Plug · SBC Deducted Once' : '现金唯一平衡项 · SBC 只扣一次'}
                    </div>
                  </div>
                  <div style={{ padding: '8px 10px', backgroundColor: 'var(--surface)', borderRadius: 4, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                      {isEn ? 'Named Constraints & Qual Risks' : '具名硬约束 / 定性风险节点'}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--ink)' }}>
                      {blueprint.law4CausalClosure.constraintCount} / {blueprint.law4CausalClosure.qualitativeRiskCount}
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--ink-secondary)' }}>
                      {blueprint.law4CausalClosure.allValvesBindLeafDrivers
                        ? isEn
                          ? '100% Leaf-Only Valve Binding'
                          : '100% 纯叶子物理阀门校验通过'
                        : 'Check bindings'}
                    </div>
                  </div>
                  <div style={{ padding: '8px 10px', backgroundColor: 'var(--surface)', borderRadius: 4, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                      {isEn ? 'SOTP & Cartesian Joint States' : '分部 SOTP 与笛卡尔联合状态'}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--ink)' }}>
                      {blueprint.law4CausalClosure.segmentSotpCount} segs ·{' '}
                      {blueprint.law4CausalClosure.cartesianJointStates} states
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--prussian)' }}>
                      {blueprint.law4CausalClosure.fxPairLabel
                        ? `FX: ${blueprint.law4CausalClosure.fxPairLabel} · ${blueprint.law4CausalClosure.evBridgeSlotCount} EV slots`
                        : `Single-CCY · ${blueprint.law4CausalClosure.evBridgeSlotCount} EV slots`}
                    </div>
                  </div>
                </div>
              </section>
            </>
          ) : (
            <>
              {/* Tab 2 Section 1: Universal Intangible Business Playbook */}
              <section data-testid="methodology-intangible-playbook">
                <h4 style={{ margin: '0 0 10px', fontSize: 14, fontWeight: 700, color: 'var(--prussian)' }}>
                  {t(lang, 'meth.playbook_title')}
                </h4>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(460px, 1fr))',
                    gap: 12,
                  }}
                >
                  {INTANGIBLE_PHYSICALIZATION_PLAYBOOK.map((rec) => (
                    <div
                      key={rec.id}
                      style={{
                        padding: '12px 14px',
                        borderRadius: 'var(--radius-control)',
                        border: '1px solid var(--border)',
                        backgroundColor: 'var(--paper)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <span style={{ fontWeight: 700, fontSize: 13, color: 'var(--ink)' }}>
                          {isEn ? rec.title.en : rec.title.zh}
                        </span>
                        <span
                          className="tabular-nums-mono"
                          style={{
                            fontSize: 10.5,
                            padding: '1px 6px',
                            borderRadius: 4,
                            backgroundColor: 'var(--prussian-soft)',
                            color: 'var(--prussian)',
                            fontWeight: 600,
                          }}
                        >
                          {rec.medium}
                        </span>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', lineHeight: 1.48 }}>
                        <strong>10⁰:</strong> {isEn ? rec.atomicUnit10_0.en : rec.atomicUnit10_0.zh}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', lineHeight: 1.48 }}>
                        <strong>10⁵:</strong> {isEn ? rec.cellularLoop10_5.en : rec.cellularLoop10_5.zh}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', lineHeight: 1.48 }}>
                        <strong>10⁸:</strong> {isEn ? rec.cohortPool10_8.en : rec.cohortPool10_8.zh}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', lineHeight: 1.48 }}>
                        <strong>S4:</strong> {isEn ? rec.gaapBoundaryS4.en : rec.gaapBoundaryS4.zh}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', lineHeight: 1.48 }}>
                        <strong>10¹¹:</strong> {isEn ? rec.envelopeBottleneck10_11.en : rec.envelopeBottleneck10_11.zh}
                      </div>
                      <div
                        className="tabular-nums-mono"
                        style={{
                          fontSize: 10.5,
                          color: 'var(--verdigris)',
                          paddingTop: 4,
                          borderTop: '1px dashed var(--border)',
                        }}
                      >
                        Primitives: {rec.spatialPrimitives.join(' + ')}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Tab 2 Section 2: 6 Spatial Mechanism Taxonomy Table */}
              <section>
                <h4 style={{ margin: '0 0 10px', fontSize: 13.5, fontWeight: 700, color: 'var(--prussian)' }}>
                  {isEn
                    ? '6 Composable Spatial Mechanisms (Tangible vs. Intangible Mapping)'
                    : '六类可组合空间机构语法（有形硬件 vs 无形电商/软件对照）'}
                </h4>
                <div style={{ overflowX: 'auto' }}>
                  <table className="ledger-table">
                    <thead>
                      <tr>
                        <th>{isEn ? 'Mechanism' : '空间机构'}</th>
                        <th>{isEn ? 'Tangible Realization' : '有形实业落地'}</th>
                        <th>{isEn ? 'Intangible (SaaS / E-Commerce / AI)' : '无形软件 / 电商 / 算力映射'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {SPATIAL_MECHANISM_TAXONOMY.map((m) => (
                        <tr key={m.id}>
                          <td style={{ fontWeight: 700, fontSize: 12 }}>
                            {isEn ? m.title.en : m.title.zh}
                          </td>
                          <td style={{ fontSize: 11.5 }}>
                            {isEn ? m.tangibleRealization.en : m.tangibleRealization.zh}
                          </td>
                          <td style={{ fontSize: 11.5, color: 'var(--prussian)' }}>
                            {isEn ? m.intangibleRealization.en : m.intangibleRealization.zh}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Tab 2 Section 3: 12 Composable CAD Primitives */}
              <section data-testid="methodology-cad-primitives">
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 10 }}>
                  <Cpu size={15} strokeWidth={1.5} style={{ color: 'var(--prussian)' }} />
                  <h4 style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: 'var(--prussian)' }}>
                    {t(lang, 'meth.primitives_title')}
                  </h4>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
                    gap: 9,
                  }}
                >
                  {COMPOSABLE_PRIMITIVE_CATALOG.map((p, idx) => (
                    <div
                      key={p.kind}
                      style={{
                        padding: '9px 11px',
                        borderRadius: 'var(--radius-control)',
                        border: '1px solid var(--border)',
                        backgroundColor: 'var(--paper)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 3,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span
                          className="tabular-nums-mono"
                          style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--prussian)' }}
                        >
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span style={{ fontWeight: 700, fontSize: 12, color: 'var(--ink)' }}>
                          {isEn ? p.nameEn : p.nameZh}
                        </span>
                      </div>
                      <div className="tabular-nums-mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                        {p.kind}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', lineHeight: 1.4 }}>
                        {isEn ? p.mechanicalRoleEn : p.mechanicalRoleZh}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--verdigris)' }}>
                        {isEn ? p.fitBusinessTypesEn : p.fitBusinessTypesZh}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Tab 2 Section 4: 4 Unseen-Archetype Recipes */}
              <section>
                <h4 style={{ margin: '0 0 8px', fontSize: 13.5, fontWeight: 700, color: 'var(--prussian)' }}>
                  {t(lang, 'meth.presets_title')}
                </h4>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                    gap: 9,
                  }}
                >
                  {presetList.map((pr) => (
                    <div
                      key={pr.assembly_id}
                      style={{
                        padding: '9px 11px',
                        borderRadius: 'var(--radius-control)',
                        border: '1px solid var(--border)',
                        backgroundColor: 'var(--surface)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontWeight: 700, fontSize: 12 }}>
                        <CheckCircle2 size={12} strokeWidth={1.6} style={{ color: 'var(--verdigris)' }} />
                        <span>{isEn ? pr.title_en ?? pr.title : pr.title}</span>
                      </div>
                      <div className="tabular-nums-mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)', marginTop: 4 }}>
                        {pr.modules.length} modules · {pr.modules.map((m) => m.primitive).join(' + ')}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
