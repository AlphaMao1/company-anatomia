import { z } from 'zod';
import type { CompiledCompanyPack, CorePackEvaluation, FullPackEvaluation } from '../runtime/evaluatePack.js';
import type { LoadedCompanyPack } from '../schema/browserLoader.js';
import type { StandardLayerId } from '../schema/meta.js';
import type { AnyModelNode } from '../schema/model.js';

/**
 * Non-Invasive Bilingual Sidecar Pack Localizer (Zero-Regression Guardrail):
 * - Default language is `'zh'`. When `lang === 'zh'`, `localizeCompiledPackWithSidecar`
 *   immediately returns the EXACT input object reference (`===`), guaranteeing 0% mutation
 *   of any Chinese copy, math evaluation, or layout.
 * - When `lang === 'en'`, constructs a WeakMap-memoized localized view over display text
 *   while delegating ALL numerical evaluation directly to the original compiled IR closures
 *   & `Float64Array` buffers (bit-exact valuation & accounting identity guaranteed).
 * - Strictly A-01 generic: ZERO company-specific slugs inside `src/`.
 */

export type UiLang = 'zh' | 'en';

export const STANDARD_LAYER_TITLES_EN: Readonly<Record<StandardLayerId, string>> = {
  S1: '01 Market Space',
  S2: '02 Value Chain',
  S3: '03 Peer Arena',
  S4: '04 Financial Ledger',
  S5: '05 Scaling & Pools',
  S6: '06 Unit Model',
  VALUATION: '∑ Valuation & 3-Stmts',
};

const NodeTranslationSchema = z
  .object({
    label: z.string().min(1).optional(),
    mechanism: z.string().min(1).optional(),
    open_question: z.string().min(1).optional(),
  })
  .strict();

const ValveTranslationSchema = z
  .object({
    label: z.string().min(1).optional(),
    group_label: z.string().min(1).optional(),
    doc: z
      .object({
        meaning: z.string().min(1).optional(),
        calibration: z.string().min(1).optional(),
        formula: z.string().min(1).optional(),
        transmission: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const PackTranslationSidecarSchema = z
  .object({
    locale: z.literal('en').default('en'),
    company_name: z.string().min(1).optional(),
    debt_status_statement: z.string().min(1).optional(),
    layer_titles: z
      .object({
        S1: z.string().min(1).optional(),
        S2: z.string().min(1).optional(),
        S3: z.string().min(1).optional(),
        S4: z.string().min(1).optional(),
        S5: z.string().min(1).optional(),
        S6: z.string().min(1).optional(),
        VALUATION: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
    layer_subtitles: z
      .object({
        S1: z.string().min(1).optional(),
        S2: z.string().min(1).optional(),
        S3: z.string().min(1).optional(),
        S4: z.string().min(1).optional(),
        S5: z.string().min(1).optional(),
        S6: z.string().min(1).optional(),
        VALUATION: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
    snapshots: z.record(z.string(), z.string().min(1)).optional(),
    off_statement_metrics: z
      .record(
        z.string(),
        z
          .object({
            label: z.string().min(1).optional(),
            boundary_warning: z.string().min(1).optional(),
          })
          .strict(),
      )
      .optional(),
    sources: z
      .record(
        z.string(),
        z
          .object({
            title: z.string().min(1).optional(),
            provider: z.string().min(1).optional(),
            excerpt: z.string().min(1).optional(),
          })
          .strict(),
      )
      .optional(),
    nodes: z.record(z.string(), NodeTranslationSchema).optional(),
    valves: z.record(z.string(), ValveTranslationSchema).optional(),
    scenarios: z
      .record(
        z.string(),
        z
          .object({
            label: z.string().min(1).optional(),
            description: z.string().min(1).optional(),
          })
          .strict(),
      )
      .optional(),
    segments: z.record(z.string(), z.string().min(1)).optional(),
    segments_sotp: z.record(z.string(), z.string().min(1)).optional(),
    asset_classes: z.record(z.string(), z.string().min(1)).optional(),
    bridge_items: z.record(z.string(), z.array(z.string().min(1))).optional(),
    ev_to_equity_bridge: z.record(z.string(), z.string().min(1)).optional(),
    strategic_factors: z
      .record(
        z.string(),
        z
          .object({
            label: z.string().min(1).optional(),
            mechanism: z.string().min(1).optional(),
            outcomes: z
              .record(
                z.string(),
                z
                  .object({
                    label: z.string().min(1).optional(),
                    description: z.string().min(1).optional(),
                  })
                  .strict(),
              )
              .optional(),
          })
          .strict(),
      )
      .optional(),
    scene: z
      .object({
        s1_primary_scale_label: z.string().min(1).optional(),
        five_axis_boundary: z
          .object({
            product_scope: z.string().min(1).optional(),
            geography: z.string().min(1).optional(),
            customer_segment: z.string().min(1).optional(),
            time_basis: z.string().min(1).optional(),
            unit_basis: z.string().min(1).optional(),
          })
          .strict()
          .optional(),
        funnel_stages: z
          .record(
            z.string(),
            z
              .object({
                label: z.string().min(1).optional(),
                physical_bottleneck_note: z.string().min(1).optional(),
              })
              .strict(),
          )
          .optional(),
        s1_visual_bindings: z.record(z.string(), z.string()).optional(),
        terrain_zones: z
          .record(
            z.string(),
            z
              .object({
                title: z.string().min(1).optional(),
                subtitle: z.string().min(1).optional(),
                unit_label: z.string().optional(),
              })
              .strict(),
          )
          .optional(),
        stage_band_labels: z
          .object({
            upstream: z.string().min(1).optional(),
            midstream: z.string().min(1).optional(),
            downstream: z.string().min(1).optional(),
          })
          .strict()
          .nullable()
          .optional(),
        entities: z
          .record(
            z.string(),
            z
              .object({
                name: z.string().min(1).optional(),
                ticker_or_code: z.string().min(1).optional(),
                country_or_region: z.string().min(1).optional(),
                role_summary: z.string().min(1).optional(),
                contract_or_share_detail: z.string().min(1).optional(),
              })
              .strict(),
          )
          .optional(),
        edges: z.record(z.string(), z.string().min(1)).optional(),
        margin_capture_comparison: z
          .object({
            title: z.string().min(1).optional(),
            outsourced_benchmark_label: z.string().min(1).optional(),
            integrated_company_label: z.string().min(1).optional(),
            cost_saving_summary: z.string().min(1).optional(),
          })
          .strict()
          .optional(),
        arena_labels: z
          .object({
            ruler_badge_label: z.string().min(1).optional(),
            subject_model_heading: z.string().min(1).optional(),
            ratio_kpi_heading: z.string().min(1).optional(),
            negative_benchmark_badge: z.string().min(1).optional(),
            capacity_bar_label: z.string().min(1).optional(),
            unit_economics_bar_label: z.string().min(1).optional(),
            ratio_short_label: z.string().min(1).optional(),
          })
          .strict()
          .optional(),
        peers: z
          .record(
            z.string(),
            z
              .object({
                company_name: z.string().min(1).optional(),
                product_or_format_name: z.string().min(1).optional(),
                annual_volume_note: z.string().min(1).optional(),
                moat_differentiation_note: z.string().min(1).optional(),
                short_header: z.string().min(1).optional(),
              })
              .strict(),
          )
          .optional(),
        carveout_toggle_labels: z
          .object({
            consolidated_label: z.string().min(1).optional(),
            carveout_label: z.string().min(1).optional(),
          })
          .strict()
          .nullable()
          .optional(),
        drilldown_hotspots: z.record(z.string(), z.string().min(1)).optional(),
        s5_visual_bindings: z.record(z.string(), z.string()).optional(),
        capsules: z
          .record(
            z.string(),
            z
              .object({
                title: z.string().min(1).optional(),
                tab_label: z.string().min(1).optional(),
                subtitle: z.string().min(1).optional(),
                cost_display_unit: z.string().optional(),
                parts: z.record(z.string(), z.string().min(1)).optional(),
                summary_metrics: z.record(z.string(), z.string()).optional(),
              })
              .strict(),
          )
          .optional(),
        due_diligence_prompts: z
          .record(
            z.string(),
            z
              .object({
                title: z.string().min(1).optional(),
                risk_summary: z.string().min(1).optional(),
              })
              .strict(),
          )
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type PackTranslationSidecar = z.infer<typeof PackTranslationSidecarSchema>;

const TERMINAL_DAG_LABELS_EN: Readonly<Record<string, string>> = {
  acct_consolidated_revenue: 'Consolidated Revenue (3-Stmt)',
  acct_da_total: 'Total D&A (3-Stmt)',
  acct_consolidated_ebit: 'Consolidated EBIT (3-Stmt)',
  acct_net_income: 'Net Income (3-Stmt)',
  acct_gaap_ocf: 'GAAP Operating Cash Flow',
  acct_total_capex: 'Total Capital Expenditures',
  acct_free_cash_flow: 'Free Cash Flow (FCF)',
  acct_closing_cash: 'Closing Cash Balance',
  val_enterprise_value: 'Total Enterprise Value (EV)',
  val_equity_value: 'Equity Value (Reporting)',
  val_fair_value_per_share: 'Baseline SOTP Fair Value / Share',
  val_expected_fair_value_per_share: 'Joint-Scenario Expected Value E[V]',
};

const WATERFALL_STANDARD_LABELS_EN: Readonly<Record<string, string>> = {
  baseline_sotp: 'Baseline SOTP Fair Value',
  coupling_interaction: 'Multi-Factor Coupling Interaction',
  expected_total: 'Joint-Scenario Expected E[V]',
  intersegment_elim: 'Intersegment Eliminations',
  intersegment_eliminations: 'Intersegment Eliminations',
  hq_unallocated_opex: 'HQ OpEx & Unallocated',
  corporate_unallocated_amort_and_lease: 'Unallocated HQ Amort & Lease',
  opex_selling_and_admin: 'SG&A & Admin Expenses',
  opex_rd: 'R&D Expenses',
  opex_impairment: 'Asset & Credit Impairment',
  other_operating_income: 'Other Operating Income / (Charges)',
  other_operating_income_net: 'Other Operating Income (Net)',
  consolidated_ebit: 'Consolidated EBIT',
  consolidated_operating_income: 'Consolidated Operating Income (EBIT)',
};

function localizeNode<T extends AnyModelNode>(
  node: T,
  sidecar: PackTranslationSidecar,
): T {
  const tr = sidecar.nodes?.[node.id];
  if (!tr) return node;
  if (node.kind === 'qualitative') {
    return {
      ...node,
      label: tr.label ?? node.label,
      mechanism: tr.mechanism ?? node.mechanism,
      open_question: tr.open_question ?? node.open_question,
    };
  }
  return {
    ...node,
    label: tr.label ?? node.label,
    mechanism: tr.mechanism ?? node.mechanism,
  };
}

function localizeLoadedPack(
  pack: LoadedCompanyPack,
  sidecar: PackTranslationSidecar,
): LoadedCompanyPack {
  const meta = pack.meta;
  const model = pack.model;
  const scene = pack.scene;
  const scScene = sidecar.scene;

  const localizedMeta: LoadedCompanyPack['meta'] = {
    ...meta,
    company_name: sidecar.company_name ?? meta.company_name_en ?? meta.company_name,
    debt_status_statement: sidecar.debt_status_statement ?? meta.debt_status_statement,
    layer_titles: {
      S1: (sidecar.layer_titles?.S1 ?? STANDARD_LAYER_TITLES_EN.S1) as LoadedCompanyPack['meta']['layer_titles']['S1'],
      S2: (sidecar.layer_titles?.S2 ?? STANDARD_LAYER_TITLES_EN.S2) as LoadedCompanyPack['meta']['layer_titles']['S2'],
      S3: (sidecar.layer_titles?.S3 ?? STANDARD_LAYER_TITLES_EN.S3) as LoadedCompanyPack['meta']['layer_titles']['S3'],
      S4: (sidecar.layer_titles?.S4 ?? STANDARD_LAYER_TITLES_EN.S4) as LoadedCompanyPack['meta']['layer_titles']['S4'],
      S5: (sidecar.layer_titles?.S5 ?? STANDARD_LAYER_TITLES_EN.S5) as LoadedCompanyPack['meta']['layer_titles']['S5'],
      S6: (sidecar.layer_titles?.S6 ?? STANDARD_LAYER_TITLES_EN.S6) as LoadedCompanyPack['meta']['layer_titles']['S6'],
      VALUATION: (sidecar.layer_titles?.VALUATION ??
        STANDARD_LAYER_TITLES_EN.VALUATION) as LoadedCompanyPack['meta']['layer_titles']['VALUATION'],
    },
    layer_subtitles: {
      S1: sidecar.layer_subtitles?.S1 ?? meta.layer_subtitles.S1,
      S2: sidecar.layer_subtitles?.S2 ?? meta.layer_subtitles.S2,
      S3: sidecar.layer_subtitles?.S3 ?? meta.layer_subtitles.S3,
      S4: sidecar.layer_subtitles?.S4 ?? meta.layer_subtitles.S4,
      S5: sidecar.layer_subtitles?.S5 ?? meta.layer_subtitles.S5,
      S6: sidecar.layer_subtitles?.S6 ?? meta.layer_subtitles.S6,
      VALUATION: sidecar.layer_subtitles?.VALUATION ?? meta.layer_subtitles.VALUATION,
    },
    calendar: {
      ...meta.calendar,
      snapshots: meta.calendar.snapshots.map((sn) => ({
        ...sn,
        label: sidecar.snapshots?.[sn.snapshot_id] ?? sn.label,
      })),
    },
    sources: meta.sources.map((src) => {
      const tr = sidecar.sources?.[src.source_id];
      if (!tr) return src;
      return {
        ...src,
        title: tr.title ?? src.title,
        provider: tr.provider ?? src.provider,
        excerpt: tr.excerpt ?? src.excerpt,
      };
    }),
    off_statement_metrics: meta.off_statement_metrics.map((m) => {
      const tr = sidecar.off_statement_metrics?.[m.id];
      if (!tr) return m;
      return {
        ...m,
        label: tr.label ?? m.label,
        boundary_warning: tr.boundary_warning ?? m.boundary_warning,
      };
    }),
  };

  const localizedDrivers = model.drivers.drivers.map((d) => localizeNode(d, sidecar));
  const localizedConstraints = model.drivers.constraints.map((c) => localizeNode(c, sidecar));
  const localizedQual = model.drivers.qualitative_nodes.map((q) => localizeNode(q, sidecar));
  const localizedUnitNodes = model.unit.nodes.map((n) => localizeNode(n, sidecar));
  const localizedFleetNodes = model.fleet.nodes.map((n) => localizeNode(n, sidecar));
  const localizedSegNodes = model.segments.nodes.map((n) => localizeNode(n, sidecar));

  const localizedValves = model.drivers.valves.map((v) => {
    const tr = sidecar.valves?.[v.id];
    if (!tr) return v;
    return {
      ...v,
      label: tr.label ?? v.label,
      group_label: tr.group_label ?? v.group_label,
      doc: tr.doc
        ? {
            meaning: tr.doc.meaning ?? v.doc.meaning,
            calibration: tr.doc.calibration ?? v.doc.calibration,
            formula: tr.doc.formula ?? v.doc.formula,
            transmission: tr.doc.transmission ?? v.doc.transmission,
          }
        : v.doc,
    };
  });

  const localizedPresets = model.scenarios.presets.map((p) => {
    const tr = sidecar.scenarios?.[p.id];
    if (!tr) return p;
    return {
      ...p,
      label: tr.label ?? p.label,
      description: tr.description ?? p.description,
    };
  });

  const mapBridgeNotes = <T extends { readonly links: { readonly disclosure_notes: readonly string[] } }>(
    key: string,
    item: T,
  ): T => {
    const trNotes = sidecar.bridge_items?.[key];
    if (!trNotes || trNotes.length === 0) return item;
    return {
      ...item,
      links: {
        ...item.links,
        disclosure_notes: [...trNotes],
      },
    };
  };

  const localizedModel: LoadedCompanyPack['model'] = {
    unit: { ...model.unit, nodes: localizedUnitNodes },
    fleet: { ...model.fleet, nodes: localizedFleetNodes },
    segments: { ...model.segments, nodes: localizedSegNodes },
    drivers: {
      ...model.drivers,
      drivers: localizedDrivers,
      constraints: localizedConstraints,
      qualitative_nodes: localizedQual,
      valves: localizedValves,
    },
    scenarios: {
      ...model.scenarios,
      presets: localizedPresets,
    },
    accounting: {
      ...model.accounting,
      segments: model.accounting.segments.map((seg) => ({
        ...seg,
        label: sidecar.segments?.[seg.id] ?? seg.label,
      })),
      asset_classes: model.accounting.asset_classes.map((ac) => ({
        ...ac,
        label: sidecar.asset_classes?.[ac.id] ?? ac.label,
      })),
      bridge_items: {
        intangibles_goodwill: mapBridgeNotes('intangibles_goodwill', model.accounting.bridge_items.intangibles_goodwill),
        deferred_revenue: mapBridgeNotes('deferred_revenue', model.accounting.bridge_items.deferred_revenue),
        lease_rou_and_liab: mapBridgeNotes('lease_rou_and_liab', model.accounting.bridge_items.lease_rou_and_liab),
        sbc: mapBridgeNotes('sbc', model.accounting.bridge_items.sbc),
        financing_and_dividends: mapBridgeNotes('financing_and_dividends', model.accounting.bridge_items.financing_and_dividends),
        other_buckets: mapBridgeNotes('other_buckets', model.accounting.bridge_items.other_buckets),
      },
    },
    valuation: {
      ...model.valuation,
      segments_sotp: model.valuation.segments_sotp.map((seg) => ({
        ...seg,
        label: sidecar.segments_sotp?.[seg.segment_id] ?? sidecar.segments?.[seg.segment_id] ?? seg.label,
      })),
      ev_to_equity_bridge: model.valuation.ev_to_equity_bridge.map((b) => ({
        ...b,
        label: sidecar.ev_to_equity_bridge?.[b.id] ?? b.label,
      })),
      strategic_factors: model.valuation.strategic_factors.map((f) => {
        const fTr = sidecar.strategic_factors?.[f.id];
        if (!fTr) return f;
        return {
          ...f,
          label: fTr.label ?? f.label,
          mechanism: fTr.mechanism ?? f.mechanism,
          outcomes: f.outcomes.map((o) => {
            const oTr = fTr.outcomes?.[o.id];
            if (!oTr) return o;
            return {
              ...o,
              label: oTr.label ?? o.label,
              description: oTr.description ?? o.description,
            };
          }),
        };
      }),
    },
  };

  const localizedScene: LoadedCompanyPack['scene'] = {
    ...scene,
    s1_market_space: {
      ...scene.s1_market_space,
      template_params: {
        ...scene.s1_market_space.template_params,
        primary_scale_label:
          scScene?.s1_primary_scale_label ?? scene.s1_market_space.template_params.primary_scale_label,
      },
      five_axis_boundary: {
        product_scope:
          scScene?.five_axis_boundary?.product_scope ?? scene.s1_market_space.five_axis_boundary.product_scope,
        geography:
          scScene?.five_axis_boundary?.geography ?? scene.s1_market_space.five_axis_boundary.geography,
        customer_segment:
          scScene?.five_axis_boundary?.customer_segment ?? scene.s1_market_space.five_axis_boundary.customer_segment,
        time_basis:
          scScene?.five_axis_boundary?.time_basis ?? scene.s1_market_space.five_axis_boundary.time_basis,
        unit_basis:
          scScene?.five_axis_boundary?.unit_basis ?? scene.s1_market_space.five_axis_boundary.unit_basis,
      },
      funnel_stages: scene.s1_market_space.funnel_stages.map((f) => {
        const tr = scScene?.funnel_stages?.[f.id];
        if (!tr) return f;
        return {
          ...f,
          label: tr.label ?? f.label,
          physical_bottleneck_note: tr.physical_bottleneck_note ?? f.physical_bottleneck_note,
        };
      }),
      visual_bindings: scene.s1_market_space.visual_bindings.map((b) => {
        const u = scScene?.s1_visual_bindings?.[b.visual_prop];
        return u ? { ...b, unit_display: u } : b;
      }),
      terrain_zones: scene.s1_market_space.terrain_zones?.map((z) => {
        const tr = scScene?.terrain_zones?.[z.zone_id];
        if (!tr) return z;
        return {
          ...z,
          title: tr.title ?? z.title,
          subtitle: tr.subtitle ?? z.subtitle,
          unit_label: tr.unit_label || z.unit_label,
        };
      }),
    },
    s2_value_chain: {
      ...scene.s2_value_chain,
      stage_band_labels: scene.s2_value_chain.stage_band_labels
        ? {
            upstream:
              scScene?.stage_band_labels?.upstream ?? scene.s2_value_chain.stage_band_labels.upstream,
            midstream:
              scScene?.stage_band_labels?.midstream ?? scene.s2_value_chain.stage_band_labels.midstream,
            downstream:
              scScene?.stage_band_labels?.downstream ?? scene.s2_value_chain.stage_band_labels.downstream,
          }
        : undefined,
      entities: scene.s2_value_chain.entities.map((e) => {
        const tr = scScene?.entities?.[e.id];
        if (!tr) return e;
        return {
          ...e,
          name: tr.name ?? e.name,
          ticker_or_code: tr.ticker_or_code ?? e.ticker_or_code,
          country_or_region: tr.country_or_region ?? e.country_or_region,
          role_summary: tr.role_summary ?? e.role_summary,
          contract_or_share_detail: tr.contract_or_share_detail ?? e.contract_or_share_detail,
        };
      }),
      edges: scene.s2_value_chain.edges.map((ed) => {
        const lbl = scScene?.edges?.[ed.id];
        return lbl ? { ...ed, label: lbl } : ed;
      }),
      margin_capture_comparison: {
        ...scene.s2_value_chain.margin_capture_comparison,
        title:
          scScene?.margin_capture_comparison?.title ?? scene.s2_value_chain.margin_capture_comparison.title,
        outsourced_benchmark_label:
          scScene?.margin_capture_comparison?.outsourced_benchmark_label ??
          scene.s2_value_chain.margin_capture_comparison.outsourced_benchmark_label,
        integrated_company_label:
          scScene?.margin_capture_comparison?.integrated_company_label ??
          scene.s2_value_chain.margin_capture_comparison.integrated_company_label,
        cost_saving_summary:
          scScene?.margin_capture_comparison?.cost_saving_summary ??
          scene.s2_value_chain.margin_capture_comparison.cost_saving_summary,
      },
    },
    s3_peer_arena: {
      ...scene.s3_peer_arena,
      arena_labels: scene.s3_peer_arena.arena_labels
        ? {
            ruler_badge_label:
              scScene?.arena_labels?.ruler_badge_label ??
              scene.s3_peer_arena.arena_labels.ruler_badge_label,
            subject_model_heading:
              scScene?.arena_labels?.subject_model_heading ??
              scene.s3_peer_arena.arena_labels.subject_model_heading,
            ratio_kpi_heading:
              scScene?.arena_labels?.ratio_kpi_heading ??
              scene.s3_peer_arena.arena_labels.ratio_kpi_heading,
            negative_benchmark_badge:
              scScene?.arena_labels?.negative_benchmark_badge ??
              scene.s3_peer_arena.arena_labels.negative_benchmark_badge,
            capacity_bar_label:
              scScene?.arena_labels?.capacity_bar_label ??
              scene.s3_peer_arena.arena_labels.capacity_bar_label,
            unit_economics_bar_label:
              scScene?.arena_labels?.unit_economics_bar_label ??
              scene.s3_peer_arena.arena_labels.unit_economics_bar_label,
            ratio_short_label:
              scScene?.arena_labels?.ratio_short_label ??
              scene.s3_peer_arena.arena_labels.ratio_short_label,
          }
        : undefined,
      peers: scene.s3_peer_arena.peers.map((p) => {
        const tr = scScene?.peers?.[p.id];
        if (!tr) return p;
        return {
          ...p,
          company_name: tr.company_name ?? p.company_name,
          product_or_format_name: tr.product_or_format_name ?? p.product_or_format_name,
          annual_volume_note: tr.annual_volume_note ?? p.annual_volume_note,
          moat_differentiation_note: tr.moat_differentiation_note ?? p.moat_differentiation_note,
          cad_profile:
            p.cad_profile && tr.short_header
              ? { ...p.cad_profile, short_header: tr.short_header }
              : p.cad_profile,
        };
      }),
    },
    s4_company_ledger: {
      ...scene.s4_company_ledger,
      carveout_toggle_labels: scene.s4_company_ledger.carveout_toggle_labels
        ? {
            consolidated_label:
              scScene?.carveout_toggle_labels?.consolidated_label ??
              scene.s4_company_ledger.carveout_toggle_labels.consolidated_label,
            carveout_label:
              scScene?.carveout_toggle_labels?.carveout_label ??
              scene.s4_company_ledger.carveout_toggle_labels.carveout_label,
          }
        : undefined,
    },
    s5_scaling_bridge: {
      ...scene.s5_scaling_bridge,
      drilldown_hotspots: scene.s5_scaling_bridge.drilldown_hotspots.map((h) => {
        const lbl = scScene?.drilldown_hotspots?.[h.hotspot_id];
        return lbl ? { ...h, label: lbl } : h;
      }),
      visual_bindings: scene.s5_scaling_bridge.visual_bindings.map((b) => {
        const u = scScene?.s5_visual_bindings?.[b.visual_prop];
        return u ? { ...b, unit_display: u } : b;
      }),
    },
    s6_unit_economics: {
      ...scene.s6_unit_economics,
      capsules: scene.s6_unit_economics.capsules.map((cap) => {
        const tr = scScene?.capsules?.[cap.capsule_id];
        if (!tr) return cap;
        return {
          ...cap,
          title: tr.title ?? cap.title,
          tab_label: tr.tab_label ?? cap.tab_label,
          subtitle: tr.subtitle ?? cap.subtitle,
          cost_display_unit: tr.cost_display_unit || cap.cost_display_unit,
          parts: cap.parts.map((pt) => {
            const pLbl = tr.parts?.[pt.part_id];
            return pLbl ? { ...pt, label: pLbl } : pt;
          }),
          summary_metrics: cap.summary_metrics.map((sm) => {
            const u = tr.summary_metrics?.[sm.visual_prop];
            return u ? { ...sm, unit_display: u } : sm;
          }),
        };
      }),
    },
    due_diligence_prompts: scene.due_diligence_prompts.map((dd) => {
      const tr = scScene?.due_diligence_prompts?.[dd.id];
      if (!tr) return dd;
      return {
        ...dd,
        title: tr.title ?? dd.title,
        risk_summary: tr.risk_summary ?? dd.risk_summary,
      };
    }),
  };

  const localizedAllNodes = new Map<string, AnyModelNode>();
  for (const n of localizedDrivers) localizedAllNodes.set(n.id, n);
  for (const n of localizedConstraints) localizedAllNodes.set(n.id, n);
  for (const n of localizedQual) localizedAllNodes.set(n.id, n);
  for (const n of localizedUnitNodes) localizedAllNodes.set(n.id, n);
  for (const n of localizedFleetNodes) localizedAllNodes.set(n.id, n);
  for (const n of localizedSegNodes) localizedAllNodes.set(n.id, n);

  return {
    ...pack,
    meta: localizedMeta,
    model: localizedModel,
    scene: localizedScene,
    allNodes: localizedAllNodes,
  };
}

function localizeCoreEvaluation(
  core: CorePackEvaluation,
  sidecar: PackTranslationSidecar,
): CorePackEvaluation {
  const segLabel = (segId: string, fallback: string) =>
    sidecar.segments?.[segId] ?? sidecar.segments_sotp?.[segId] ?? fallback;
  const sotpSegLabel = (segId: string, fallback: string) =>
    sidecar.segments_sotp?.[segId] ?? sidecar.segments?.[segId] ?? fallback;

  const localizedPeriods = core.accounting.periods.map((p) => ({
    ...p,
    segments: p.segments.map((s) => ({
      ...s,
      label: segLabel(s.segmentId, s.label),
    })),
  }));
  const localizedByPeriod: Record<string, (typeof localizedPeriods)[number]> = {};
  for (const p of localizedPeriods) {
    localizedByPeriod[p.periodId] = p;
  }

  return {
    modelEval: core.modelEval,
    accounting: {
      ...core.accounting,
      periods: localizedPeriods,
      byPeriod: localizedByPeriod,
    },
    sotpValuation: {
      ...core.sotpValuation,
      segments: core.sotpValuation.segments.map((s) => ({
        ...s,
        label: sotpSegLabel(s.segmentId, s.label),
      })),
      evToEquityBridge: core.sotpValuation.evToEquityBridge.map((b) => ({
        ...b,
        label: sidecar.ev_to_equity_bridge?.[b.id] ?? b.label,
      })),
    },
  };
}

function localizeFullEvaluation(
  full: FullPackEvaluation,
  sidecar: PackTranslationSidecar,
): FullPackEvaluation {
  const localizedCore = localizeCoreEvaluation(full, sidecar);

  const factorLabel = (fid: string, fallback: string) =>
    sidecar.strategic_factors?.[fid]?.label ?? fallback;
  const outcomeLabel = (fid: string, oid: string, fallback: string) =>
    sidecar.strategic_factors?.[fid]?.outcomes?.[oid]?.label ?? fallback;

  const localizedJoint: FullPackEvaluation['jointValuation'] = {
    ...full.jointValuation,
    resolvedFactors: full.jointValuation.resolvedFactors.map((rf) => ({
      ...rf,
      label: factorLabel(rf.factorId, rf.label),
      outcomes: rf.outcomes.map((o) => ({
        ...o,
        label: outcomeLabel(rf.factorId, o.outcomeId, o.label),
      })),
    })),
    factorMarginalContributions: full.jointValuation.factorMarginalContributions.map((fc) => ({
      ...fc,
      label: factorLabel(fc.factorId, fc.label),
    })),
    states: full.jointValuation.states.map((st) => ({
      ...st,
      outcomeLabels: st.outcomeIds.map((oid, idx) => {
        const fid = full.jointValuation.resolvedFactors[idx]?.factorId ?? '';
        return outcomeLabel(fid, oid, st.outcomeLabels[idx] ?? oid);
      }),
    })),
    waterfallBars: full.jointValuation.waterfallBars.map((bar) => {
      if (bar.kind === 'baseline_sotp') {
        return { ...bar, label: WATERFALL_STANDARD_LABELS_EN.baseline_sotp! };
      }
      if (bar.kind === 'coupling_interaction') {
        return { ...bar, label: WATERFALL_STANDARD_LABELS_EN.coupling_interaction! };
      }
      if (bar.kind === 'expected_total') {
        return { ...bar, label: WATERFALL_STANDARD_LABELS_EN.expected_total! };
      }
      const fid = bar.id.startsWith('marginal_')
        ? bar.id.slice('marginal_'.length)
        : bar.id.startsWith('factor_')
          ? bar.id.slice('factor_'.length)
          : bar.id;
      return {
        ...bar,
        label: factorLabel(fid, sidecar.strategic_factors?.[bar.id]?.label ?? bar.label),
      };
    }),
  };

  const localizedSankeyByPeriod: Record<string, FullPackEvaluation['sankeyByPeriod'][string]> = {};
  for (const [pid, layout] of Object.entries(full.sankeyByPeriod)) {
    localizedSankeyByPeriod[pid] = {
      ...layout,
      segmentProfitWaterfall: layout.segmentProfitWaterfall.map((bar) => {
        const std = WATERFALL_STANDARD_LABELS_EN[bar.id];
        if (std) return { ...bar, label: std };
        if (bar.id.startsWith('gp_')) {
          const segId = bar.id.slice(3);
          const segTr = sidecar.segments?.[segId] ?? sidecar.segments_sotp?.[segId];
          return segTr ? { ...bar, label: `${segTr} GP` } : bar;
        }
        const segId = bar.id.startsWith('seg_') ? bar.id.slice(4) : bar.id;
        const segTr = sidecar.segments?.[segId] ?? sidecar.segments_sotp?.[segId];
        return segTr ? { ...bar, label: segTr } : bar;
      }),
    };
  }

  return {
    ...localizedCore,
    jointValuation: localizedJoint,
    sessionLockedSankeyPxPerUnit: full.sessionLockedSankeyPxPerUnit,
    sankeyByPeriod: localizedSankeyByPeriod,
    identityReport: full.identityReport,
  };
}

const localizedPackCache = new WeakMap<
  CompiledCompanyPack,
  WeakMap<PackTranslationSidecar, CompiledCompanyPack>
>();

/**
 * Returns a localized view of a `CompiledCompanyPack`:
 * - When `lang === 'zh'`, returns `compiled` verbatim (`===`), zero cloning or mutation;
 * - When `lang === 'en'` with a validated sidecar, returns a memoized localized wrapper
 *   preserving every `Float64Array`, AST closure, scale, currency, and valuation number bit-for-bit.
 */
export function localizeCompiledPackWithSidecar(
  compiled: CompiledCompanyPack,
  lang: UiLang,
  sidecar?: PackTranslationSidecar,
): CompiledCompanyPack {
  if (lang === 'zh' || !sidecar) {
    return compiled;
  }

  let bySidecar = localizedPackCache.get(compiled);
  if (!bySidecar) {
    bySidecar = new WeakMap();
    localizedPackCache.set(compiled, bySidecar);
  }
  const hit = bySidecar.get(sidecar);
  if (hit) return hit;

  const localizedPack = localizeLoadedPack(compiled.pack, sidecar);
  const localizedCausalDag: CompiledCompanyPack['causalDag'] = {
    ...compiled.causalDag,
    nodes: compiled.causalDag.nodes.map((n) => {
      const nodeTr = localizedPack.allNodes.get(n.id);
      if (nodeTr) {
        return { ...n, label: nodeTr.label };
      }
      if (n.id.startsWith('val_segment_ev_')) {
        const segId = n.id.slice('val_segment_ev_'.length);
        const segTr = sidecar.segments_sotp?.[segId] ?? sidecar.segments?.[segId];
        if (segTr) return { ...n, label: `${segTr} EV` };
      }
      const termTr = TERMINAL_DAG_LABELS_EN[n.id];
      if (termTr) return { ...n, label: termTr };
      return n;
    }),
  };

  const wrapped: CompiledCompanyPack = {
    pack: localizedPack,
    ir: compiled.ir,
    causalDag: localizedCausalDag,
    sessionLockedSankeyPxPerUnit: compiled.sessionLockedSankeyPxPerUnit,
    valveUnitsById: compiled.valveUnitsById,
    evaluateCore(valveOverrides, tablePeriodOverrides, reuseWorkspace) {
      const raw = compiled.evaluateCore(valveOverrides, tablePeriodOverrides, reuseWorkspace);
      return localizeCoreEvaluation(raw, sidecar);
    },
    evaluateFull(options) {
      const raw = compiled.evaluateFull(options);
      return localizeFullEvaluation(raw, sidecar);
    },
    runTornadoOnFairValue(valveOverrides, tablePeriodOverrides) {
      const raw = compiled.runTornadoOnFairValue(valveOverrides, tablePeriodOverrides);
      return {
        ...raw,
        targetLabel: `${localizedPack.meta.company_name} Baseline SOTP Fair Value / Share`,
        items: raw.items.map((it) => ({
          ...it,
          label: sidecar.valves?.[it.valveId]?.label ?? it.label,
          groupLabel: sidecar.valves?.[it.valveId]?.group_label ?? it.groupLabel,
        })),
      };
    },
    run5x5OnFairValue(xValveId, yValveId, valveOverrides, tablePeriodOverrides) {
      const raw = compiled.run5x5OnFairValue(
        xValveId,
        yValveId,
        valveOverrides,
        tablePeriodOverrides,
      );
      return {
        ...raw,
        targetLabel: `${localizedPack.meta.company_name} Baseline SOTP Fair Value / Share`,
        xAxis: {
          ...raw.xAxis,
          label: sidecar.valves?.[xValveId]?.label ?? raw.xAxis.label,
        },
        yAxis: {
          ...raw.yAxis,
          label: sidecar.valves?.[yValveId]?.label ?? raw.yAxis.label,
        },
      };
    },
    getTopCausalPaths(valveId, targetNodeId, topN, periodId) {
      return compiled.getTopCausalPaths(valveId, targetNodeId, topN, periodId);
    },
    inspectNodeDependencies(nodeId) {
      return compiled.inspectNodeDependencies(nodeId);
    },
  };

  bySidecar.set(sidecar, wrapped);
  return wrapped;
}
