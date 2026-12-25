import { z } from 'zod';
import { CellMetadataSchema } from './cell.js';
import { IdentifierSchema } from './model.js';

/**
 * scene.json contract for Stage 2/3 (A-01, A-11, A-12, A-20):
 * Strictly enforces the Abstraction Cutline (强抽象切线):
 * - INCLUDED: S1–S6 template selection & typed parameters, 5-axis market boundary,
 *   entity relationship graph with dual-axis (relation_strength × evidence_confidence),
 *   leader-line anchors by part_id, drill-down hotspots, data->visual bindings sharing
 *   the single whitelisted formula DSL, Tier 2 100% exploded master sheet & >=3 registration keypoints.
 * - FORBIDDEN (enforced by .strict() & explicit guards): raw geometry vertex/mesh descriptions,
 *   keyframe timelines, conditional UI logic, or any second expression language.
 */

export const DataVisualBindingSchema = z
  .object({
    visual_prop: z.string().min(1).describe('目标模板视觉属性名（如 density_count, bar_height_ratio, flow_width, badge_value）'),
    dsl_expression: z
      .string()
      .min(1)
      .describe('绑定到主引擎同一套白名单公式 DSL 的表达式或节点 ID（严禁第二套表达式语言）'),
    unit_display: z.string().optional(),
  })
  .strict();

// S1 · 市场空间 (Market Space) — 5-axis scope boundary + Fermi funnel
export const FiveAxisMarketBoundarySchema = z
  .object({
    product_scope: z.string().min(1),
    geography: z.string().min(1),
    customer_segment: z.string().min(1),
    time_basis: z.string().min(1),
    unit_basis: z.string().min(1),
  })
  .strict();

export const MarketFunnelStageSchema = z
  .object({
    id: z.string().min(1),
    tier: z.enum(['NARRATIVE_TAM', 'AUDITED_TAM', 'SAM', 'SOM']),
    label: z.string().min(1),
    dsl_expression: z.string().min(1),
    physical_bottleneck_note: z.string().min(1),
    source_id: z.string().min(1),
  })
  .strict();

export const S1TerrainZoneSchema = z
  .object({
    zone_id: z.string().min(1),
    code_label: z.string().min(1).optional(),
    title: z.string().min(1),
    subtitle: z.string().min(1),
    stores_visual_prop: z.string().min(1),
    ceiling_visual_prop: z.string().min(1),
    accent_tone: z.enum(['amber', 'cobalt', 'emerald']),
    terrain_archetype: z
      .enum(['metro_towers', 'township_shophouses', 'overseas_archipelago'])
      .optional(),
    unit_label: z.string().min(1).optional(),
  })
  .strict();

export const S1MarketSceneSchema = z
  .object({
    template_id: z.enum(['orbital_globe_shells_3d', 'city_tier_density_terrain_3d', 'compute_grid_topology_3d']),
    template_params: z
      .object({
        max_instanced_count: z.number().int().positive(),
        primary_scale_label: z.string().min(1),
        continuous_idle_rotation: z.boolean().default(true),
      })
      .strict(),
    five_axis_boundary: FiveAxisMarketBoundarySchema,
    funnel_stages: z.array(MarketFunnelStageSchema).min(3),
    visual_bindings: z.array(DataVisualBindingSchema).min(1),
    terrain_zones: z.array(S1TerrainZoneSchema).min(2).max(4).optional(),
  })
  .strict();

// S2 · 产业链条 (Value Chain) — technology-mapping dual-axis entity graph
export const EvidenceConfidenceSchema = z
  .object({
    level: z.enum(['verified', 'high', 'medium', 'low']),
    score: z.number().min(0).max(1),
    source_refs: z.array(z.string().min(1)).min(1),
  })
  .strict();

export const S2FacilityArchetypeSchema = z.enum([
  'semiconductor_cleanroom_fab',
  'composite_autoclave_plant',
  'metallurgic_foundry_tankfarm',
  'precision_electronics_smt',
  'chemical_fiber_kiln_plant',
  'rf_antenna_anechoic_lab',
  'agri_orchard_washing_pavilion',
  'aerospace_megabay_campus',
  'smart_beverage_megafactory',
  'cold_chain_logistics_hub',
  'launch_command_tracking_complex',
  'ai_supercompute_datacenter_1gw',
  'global_gateway_aviation_terminal',
  'franchise_streetfront_pavilion',
  'dual_brand_coffee_taproom_pavilion',
]);

export const SupplyChainEntityNodeSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    ticker_or_code: z.string().optional(),
    country_or_region: z.string().min(1),
    stage: z.enum(['upstream', 'midstream_core', 'downstream']),
    role_summary: z.string().min(1),
    contract_or_share_detail: z.string().min(1),
    leader_line_dock_side: z.enum(['left', 'right', 'top', 'bottom']),
    anchor_slot_id: z.string().min(1),
    facility_archetype: S2FacilityArchetypeSchema.optional(),
    evidence_confidence: EvidenceConfidenceSchema,
  })
  .strict();

export const SupplyChainRelationEdgeSchema = z
  .object({
    id: z.string().min(1),
    from_entity_id: z.string().min(1),
    to_entity_id: z.string().min(1),
    relation_type: z.enum([
      'direct_supply_contract',
      'certified_component',
      'foundry_or_processing',
      'vertical_self_manufacturing',
      'customer_offtake',
      'domestic_peer_benchmark',
    ]),
    label: z.string().min(1),
    relation_strength: z
      .enum(['tier1', 'tier2', 'tier3'])
      .describe('关系直接度（独立于证据充分度）：tier1 直接供应/自产 | tier2 认证配套 | tier3 行业潜在参照（不画连线）'),
    evidence_confidence: EvidenceConfidenceSchema,
  })
  .strict();

export const MarginCaptureComparisonSchema = z
  .object({
    title: z.string().min(1),
    outsourced_benchmark_label: z.string().min(1),
    outsourced_unit_cost: CellMetadataSchema,
    integrated_company_label: z.string().min(1),
    integrated_cost_dsl_expression: z.string().min(1),
    cost_saving_summary: z.string().min(1),
  })
  .strict();

export const S2ValueChainSceneSchema = z
  .object({
    template_id: z.literal('ft_isometric_supply_chain_3d'),
    stage_band_labels: z
      .object({
        upstream: z.string().min(1),
        midstream: z.string().min(1),
        downstream: z.string().min(1),
      })
      .strict()
      .optional(),
    entities: z.array(SupplyChainEntityNodeSchema).min(5),
    edges: z.array(SupplyChainRelationEdgeSchema).min(4),
    margin_capture_comparison: MarginCaptureComparisonSchema,
    visual_bindings: z.array(DataVisualBindingSchema).default([]),
  })
  .strict();

// S3 · 同业对比 (Peer Arena) — 1:1 physical metric scale lineup
export const S3CadProfileSchema = z
  .object({
    short_header: z.string().min(1).optional(),
    fairing_profile: z.enum([
      'integrated_ogive',
      'bulbous_ogive',
      'hammerhead_ogive',
      'biconic_ogive',
      'tapered_clamshell',
    ]),
    core_diameter_m: z.number().positive(),
    fairing_diameter_m: z.number().positive(),
    core_count: z.union([z.literal(1), z.literal(3)]).default(1),
    strap_on_boosters: z.union([z.literal(0), z.literal(2), z.literal(4)]).default(0),
    aero_surface: z.enum(['none', 'delta_flaps', 'swept_strakes', 'chines']).default('none'),
    grid_fins: z.union([z.literal(0), z.literal(4)]).default(0),
    landing_gear: z
      .enum(['none', 'folded_aframe', 'delta_legs', 'tower_catch', 'stowed_pods'])
      .default('none'),
    engine_bell_count: z.number().int().positive(),
    hull_finish: z.enum(['machined_steel', 'paper', 'anodized', 'carbon_tps']).default('anodized'),
    tps_half_shell: z.boolean().optional(),
    hot_stage_truss: z.boolean().optional(),
    launch_tower: z.boolean().optional(),
    companion_vehicle: z
      .object({
        label: z.string().min(1),
        height_m: z.number().positive(),
        diameter_m: z.number().positive(),
      })
      .strict()
      .optional(),
    loupe_title: z.string().min(1),
    loupe_subtitle: z.string().min(1),
  })
  .strict();

export const PeerPhysicalArenaEntrySchema = z
  .object({
    id: z.string().min(1),
    company_name: z.string().min(1),
    product_or_format_name: z.string().min(1),
    ticker: z.string().optional(),
    is_subject_company: z.boolean().default(false),
    physical_height_or_area_m: z.number().positive().describe('1:1 真实米制高度（m）或标准面积（m²）'),
    physical_width_or_diameter_m: z.number().positive(),
    reusable_or_self_owned_ratio: z.number().min(0).max(1).describe('可回收段或自产供应链编码比例（颜色+斜纹双编码）'),
    capacity_metric_value: CellMetadataSchema,
    unit_price_or_cost_value: CellMetadataSchema,
    annual_volume_note: z.string().min(1),
    moat_differentiation_note: z.string().min(1),
    cad_profile: S3CadProfileSchema.optional(),
  })
  .strict();

export const S3ArenaLabelsSchema = z
  .object({
    ruler_badge_label: z.string().min(1).max(32),
    subject_model_heading: z.string().min(1).max(32),
    ratio_kpi_heading: z.string().min(1).max(32),
    negative_benchmark_badge: z.string().min(1).max(32),
    capacity_bar_label: z.string().min(1).max(24),
    unit_economics_bar_label: z.string().min(1).max(24),
    ratio_short_label: z.string().min(1).max(16),
  })
  .strict();

export const S3PeerArenaSceneSchema = z
  .object({
    template_id: z.enum([
      'metric_scale_lineup_1to1_3d',
      'store_format_chessboard_1to1_3d',
      'compute_campus_arena_1to1_3d',
    ]),
    metric_ruler_unit: z.enum(['m', 'sqm']),
    arena_labels: S3ArenaLabelsSchema.optional(),
    peers: z.array(PeerPhysicalArenaEntrySchema).min(4),
    visual_bindings: z.array(DataVisualBindingSchema).default([]),
  })
  .strict();

// S4 · 公司财务 (Company Financial Ledger) — Deterministic 2D Balanced Sankey
export const S4CompanyLedgerSceneSchema = z
  .object({
    template_id: z.literal('deterministic_balanced_sankey_2d'),
    supports_carveout_toggle: z.boolean().default(false),
    carveout_toggle_labels: z
      .object({
        consolidated_label: z.string().min(1),
        carveout_label: z.string().min(1),
      })
      .strict()
      .optional(),
    off_statement_metric_ids: z
      .array(z.string().min(1))
      .default([])
      .describe('画在报表虚线框外的非财报口径指标 ID（如蜜雪 785亿 GMV、SpaceX $63B Backlog）'),
    visual_bindings: z.array(DataVisualBindingSchema).default([]),
  })
  .strict();

// S5 · 规模运转 (Scaling & Turnaround)
export const S5StationArchetypeSchema = z.enum([
  'launch_catch_conveyor',
  'engine_test_cell',
  'orbital_dispenser_rack',
  'liquid_ai_compute_hall',
  'planetary_retail_flywheel',
  'smart_syrup_megafactory',
  'cold_chain_asrs_hub',
]);

export const S5ScalingSceneSchema = z
  .object({
    template_id: z.enum(['fleet_turnaround_and_vintage_pool_3d', 'city_tier_expansion_grid_3d']),
    template_params: z.record(z.string(), z.union([z.number().finite(), z.string(), z.boolean()])),
    drilldown_hotspots: z
      .array(
        z
          .object({
            hotspot_id: z.string().min(1),
            label: z.string().min(1),
            target_s6_capsule_id: z.string().min(1),
            anchor_part_id: z.string().min(1),
            station_archetype: S5StationArchetypeSchema.optional(),
            pill_offset_uv: z.tuple([z.number().finite(), z.number().finite()]).optional(),
            leader_target_offset_3d: z
              .tuple([z.number().finite(), z.number().finite(), z.number().finite()])
              .optional(),
          })
          .strict(),
      )
      .min(1),
    visual_bindings: z.array(DataVisualBindingSchema).min(1),
  })
  .strict();

// S6 · 单点模型 (Unit Economics) — Tier 2 100% Exploded 2.5D Master Sheet + >=3 Registration Keypoints
export const RegistrationKeypointSchema = z
  .object({
    keypoint_id: z.string().min(1),
    label: z.string().min(1),
    proxy_pos_3d: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]),
    master_uv_2d: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
  })
  .strict();

export const S6IllustrationKindSchema = z.enum([
  'rocket_stage1_booster',
  'rocket_interstage_grid_fins',
  'rocket_stage2_vacuum_expendable',
  'rocket_composite_fairing',
  'satellite_phased_array_deck',
  'satellite_avionics_laser_bus',
  'satellite_solar_wing_rail',
  'engine_dual_turbopumps',
  'engine_regenerative_chamber',
  'engine_bell_nozzle',
  'datacenter_power_megapack',
  'datacenter_liquid_gpu_rack',
  'datacenter_thermal_gateway',
  'retail_storefront_awning',
  'retail_fast_pickup_bar',
  'retail_cold_room_contrast',
  'beverage_cup_lid_straw',
  'beverage_cup_fruit_core',
  'beverage_cup_base_value',
  'generic_machined_assembly',
]);

export const ExplodedPartSpecSchema = z
  .object({
    part_id: z.string().min(1),
    label: z.string().min(1),
    depth_sort_order: z.number().int().min(0),
    explode_offset_uv: z.tuple([z.number().finite(), z.number().finite()]),
    leader_anchor_uv: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
    outline: z
      .boolean()
      .default(true)
      .describe('细微天线/支杆零件可设 outline:false 防止 Inverted-Hull 描边吞没'),
    illustration_kind: S6IllustrationKindSchema.optional(),
    cost_unit_display: z.string().min(1).optional(),
    bom_cost_dsl_expression: z.string().min(1),
    reusable_tag: z.enum(['reusable', 'expendable', 'recurring', 'capex']),
    supplier_entity_ids: z.array(z.string().min(1)).default([]),
  })
  .strict();

export const S6UnitCapsuleSchema = z
  .object({
    capsule_id: z.string().min(1),
    title: z.string().min(1),
    tab_label: z.string().min(1).max(24).optional(),
    subtitle: z.string().min(1),
    cost_display_unit: z.string().min(1).optional(),
    master_exploded_sheet_asset: z.string().min(1),
    expected_connected_components: z.number().int().min(2),
    explode_principal_axis_deg: z.number().min(-180).max(180),
    bbox_norm: z.tuple([
      z.number().min(0).max(1),
      z.number().min(0).max(1),
      z.number().gt(0).lte(1),
      z.number().gt(0).lte(1),
    ]),
    registration_keypoints: z
      .array(RegistrationKeypointSchema)
      .min(3)
      .describe('A-20 Match-Cut 反向相机求解所需的 ≥3 个 3D↔2.5D 配准关键点'),
    fallback_dual_hotspots: z
      .object({
        assembled_asset: z.string().min(1),
        exploded_asset: z.string().min(1),
      })
      .strict()
      .describe('当连通域数 != 零件数时的自动降级双图热区资产路径'),
    glb_upgrade_slot: z.string().optional().describe('旗舰机械构件（如猎鹰/猛禽）预留真 3D .glb 升级槽位'),
    parts: z.array(ExplodedPartSpecSchema).min(2),
    summary_metrics: z.array(DataVisualBindingSchema).min(2),
  })
  .strict()
  .superRefine((cap, ctx) => {
    if (cap.expected_connected_components !== cap.parts.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `S6 胶囊 "${cap.capsule_id}" expected_connected_components (${cap.expected_connected_components}) 必须与 parts 数量 (${cap.parts.length}) 一致`,
        path: ['expected_connected_components'],
      });
    }
  });

export const S6UnitEconomicsSceneSchema = z
  .object({
    template_id: z.literal('one_shot_exploded_25d_cutaway'),
    leader_line_safe_side: z
      .enum(['left'])
      .default('left')
      .describe('A-21 S6 引出线仅停靠远离右侧 BOM 账本的一侧，确保 1280/1440px 下绘图区净宽 >= 360px'),
    auto_collapse_left_rail_px: z.literal(60),
    capsules: z.array(S6UnitCapsuleSchema).min(1).max(4),
  })
  .strict();

export const DueDiligencePromptSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    risk_summary: z.string().min(1),
    linked_valve_ids: z.array(IdentifierSchema).min(1),
    linked_qualitative_node_id: IdentifierSchema.optional(),
    source_id: z.string().min(1),
  })
  .strict();

export const SceneJsonSchema = z
  .object({
    schema_version: z.literal('2.2.0'),
    default_theme: z.enum(['modern_blueprint', 'codex_manuscript']).default('modern_blueprint'),
    min_desktop_viewport_px: z.literal(1280),
    s1_market_space: S1MarketSceneSchema,
    s2_value_chain: S2ValueChainSceneSchema,
    s3_peer_arena: S3PeerArenaSceneSchema,
    s4_company_ledger: S4CompanyLedgerSceneSchema,
    s5_scaling_bridge: S5ScalingSceneSchema,
    s6_unit_economics: S6UnitEconomicsSceneSchema,
    due_diligence_prompts: z.array(DueDiligencePromptSchema).min(3).max(8),
  })
  .strict();

export type SceneJson = z.infer<typeof SceneJsonSchema>;
export type S1TerrainZone = z.infer<typeof S1TerrainZoneSchema>;
export type S2FacilityArchetype = z.infer<typeof S2FacilityArchetypeSchema>;
export type S3CadProfile = z.infer<typeof S3CadProfileSchema>;
export type S3ArenaLabels = z.infer<typeof S3ArenaLabelsSchema>;
export type PeerPhysicalArenaEntry = z.infer<typeof PeerPhysicalArenaEntrySchema>;
export type S5StationArchetype = z.infer<typeof S5StationArchetypeSchema>;
export type S6IllustrationKind = z.infer<typeof S6IllustrationKindSchema>;
export type RegistrationKeypoint = z.infer<typeof RegistrationKeypointSchema>;
export type ExplodedPartSpec = z.infer<typeof ExplodedPartSpecSchema>;
export type S6UnitCapsule = z.infer<typeof S6UnitCapsuleSchema>;
