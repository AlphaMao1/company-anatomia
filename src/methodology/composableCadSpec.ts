import { z } from 'zod';

/**
 * Composable Parametric Engineering CAD Grammar (`ComposableCadAssemblySchema`):
 *
 * Ensures the 3D spatial engine is NEVER locked to hardcoded industry templates
 * and NEVER degrades into naked single-`BoxGeometry` toy blocks for unseen businesses
 * (such as Enterprise SaaS, E-Commerce Marketplaces, Semiconductor Fabs, or Fintech Rails).
 *
 * Every one of the 12 reusable parametric sub-primitives compiles into multi-element
 * Bartosz-grade mechanical/architectural BufferGeometry buckets + crisp `SeamCollector`
 * crease/vernier lines compatible with `DraftingMesh` and `TechnicalSeamLines`.
 */

export const COMPOSABLE_CAD_PRIMITIVE_KINDS = [
  'stepped_survey_plinth',
  'vernier_capacity_gantry',
  'liquid_compute_rack_pod',
  'rooftop_chiller_array',
  'substation_transformer_yard',
  'pressurized_vessel_column',
  'truss_gantry_tower',
  'sawtooth_factory_bay',
  'fulfillment_dock_shed',
  'bilateral_clearing_switchboard',
  'saas_cohort_layer_cake',
  'conduit_busway_bridge',
] as const;

export const ComposableCadPrimitiveKindSchema = z.enum(COMPOSABLE_CAD_PRIMITIVE_KINDS);
export type ComposableCadPrimitiveKind = z.infer<typeof ComposableCadPrimitiveKindSchema>;

export const CadToneRoleSchema = z.enum([
  'shell',
  'secondary',
  'accent',
  'accentSoft',
  'warmAccent',
  'cutaway',
  'truss',
]);
export type CadToneRole = z.infer<typeof CadToneRoleSchema>;

export const ComposableCadDimensionsSchema = z
  .object({
    width: z.number().positive().max(24).optional(),
    height: z.number().positive().max(24).optional(),
    depth: z.number().positive().max(24).optional(),
    radius: z.number().positive().max(10).optional(),
    tiers: z.number().int().min(1).max(12).optional(),
    bays: z.number().int().min(1).max(12).optional(),
    ratio: z.number().min(0.05).max(1.0).optional(),
  })
  .strict();

export type ComposableCadDimensions = z.infer<typeof ComposableCadDimensionsSchema>;

export const ComposableCadModuleSchema = z
  .object({
    id: z.string().min(1),
    primitive: ComposableCadPrimitiveKindSchema,
    label: z.string().min(1).optional(),
    position: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]),
    rotationY: z.number().finite().default(0),
    scale: z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]).optional(),
    dimensions: ComposableCadDimensionsSchema.optional(),
    tone: CadToneRoleSchema.optional(),
  })
  .strict();

export type ComposableCadModule = z.infer<typeof ComposableCadModuleSchema>;

export const ComposableCadAssemblySchema = z
  .object({
    assembly_id: z.string().regex(/^[a-zA-Z0-9_-]+$/),
    title: z.string().min(1),
    title_en: z.string().min(1).optional(),
    archetype: z.enum([
      'b2b_enterprise_saas',
      'ecommerce_marketplace',
      'semiconductor_fab',
      'hardtech_manufacturer',
      'ai_foundation_cloud',
      'fintech_clearing',
      'custom_composed',
    ]),
    mechanism: z.enum([
      'capacity_envelope_gauge',
      'flow_conduit_and_take_rate_gate',
      'proportional_apparatus_benchmark',
      'balanced_conservation_ledger',
      'vintage_cohort_flywheel_rig',
      'layered_cutaway_stack',
    ]),
    base_footprint: z.tuple([z.number().positive(), z.number().positive()]).optional(),
    modules: z.array(ComposableCadModuleSchema).min(1).max(48),
  })
  .strict();

export type ComposableCadAssemblySpec = z.infer<typeof ComposableCadAssemblySchema>;

export interface ComposablePrimitiveCatalogEntry {
  readonly kind: ComposableCadPrimitiveKind;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly mechanicalRoleZh: string;
  readonly mechanicalRoleEn: string;
  readonly fitBusinessTypesZh: string;
  readonly fitBusinessTypesEn: string;
}

export const COMPOSABLE_PRIMITIVE_CATALOG: readonly ComposablePrimitiveCatalogEntry[] = [
  {
    kind: 'stepped_survey_plinth',
    nameZh: '阶梯测绘基座 (Stepped Survey Plinth)',
    nameEn: 'Stepped Survey Plinth',
    mechanicalRoleZh: '三层倒角工程底盘 + 基准角标锚栓 + 坐标网格墨线',
    mechanicalRoleEn: 'Three-tier chamfered datum plinth with corner survey monuments and engraved coordinate grid',
    fitBusinessTypesZh: '全部行业的空间基准台与 S1/S2/S3/S5 测绘底板',
    fitBusinessTypesEn: 'Universal datum foundation for S1/S2/S3/S5 engineering plates',
  },
  {
    kind: 'vernier_capacity_gantry',
    nameZh: '游标容量门架 (Vernier Capacity Gantry)',
    nameEn: 'Vernier Capacity Gantry',
    mechanicalRoleZh: '双立柱工程龙门 + 游标滑块 + 刻度尺与物理天花板限位梁',
    mechanicalRoleEn: 'Twin-column precision gantry with vernier caliper carriage, engraved ruler ticks, and physical ceiling beam',
    fitBusinessTypesZh: '任何含 SAM/SOM 渗透上限、并网天花板或席位上限的行业',
    fitBusinessTypesEn: 'Any model with SAM/SOM penetration caps, power ceilings, or seat envelopes',
  },
  {
    kind: 'liquid_compute_rack_pod',
    nameZh: '液冷智算机柜舱 (Liquid Compute Rack Pod)',
    nameEn: 'Liquid Compute Rack Pod',
    mechanicalRoleZh: '高密刀片阵列 + 顶部冷热通道歧管 + 侧壁百叶与母线槽',
    mechanicalRoleEn: 'High-density blade rack array with overhead liquid cooling manifolds, louver fins, and busbar trunking',
    fitBusinessTypesZh: 'AI 智算云、公有云 IaaS、大模型 MaaS 与推荐算法集群',
    fitBusinessTypesEn: 'AI compute clouds, hyperscale IaaS, foundation MaaS, and recommendation clusters',
  },
  {
    kind: 'rooftop_chiller_array',
    nameZh: '屋面冷却塔阵列 (Rooftop Chiller Array)',
    nameEn: 'Rooftop Chiller Array',
    mechanicalRoleZh: '多联轴流风机护罩 + 散热翅片箱体 + 进出液循环总管',
    mechanicalRoleEn: 'Multi-cell axial fan shrouds, finned heat-exchanger plenums, and supply/return coolant headers',
    fitBusinessTypesZh: '数据中心 PUE 热管理、晶圆厂洁净室空调、冷链枢纽',
    fitBusinessTypesEn: 'Datacenter PUE cooling, semiconductor cleanroom HVAC, and cold-chain hubs',
  },
  {
    kind: 'substation_transformer_yard',
    nameZh: '变电开关站场 (Substation Transformer Yard)',
    nameEn: 'Substation Transformer Yard',
    mechanicalRoleZh: '双油浸变压器散热片组 + 高压陶瓷绝缘套管 + 架空汇流排门架',
    mechanicalRoleEn: 'Dual finned power transformers with angled HV ceramic bushings and overhead busbar portal',
    fitBusinessTypesZh: 'AI 超算电力并网瓶颈、重工业能耗、算力园区基础设施',
    fitBusinessTypesEn: 'AI datacenter grid bottlenecks, heavy industry power plants, and compute campuses',
  },
  {
    kind: 'pressurized_vessel_column',
    nameZh: '加压工艺塔与储罐 (Pressurized Vessel Column)',
    nameEn: 'Pressurized Vessel Column',
    mechanicalRoleZh: '半球封头立式压力容器 + 加强箍环 + 管廊扶梯与支座裙座',
    mechanicalRoleEn: 'Domed vertical pressure vessel with stiffening rings, structural skirt, and vertical access manifold',
    fitBusinessTypesZh: '商业航天低温推进剂、化工/半导体特气、食品饮料发酵原料罐',
    fitBusinessTypesEn: 'Aerospace cryo propellants, semiconductor ultra-pure gas, and beverage fermentation silos',
  },
  {
    kind: 'truss_gantry_tower',
    nameZh: '桁架门式塔架 (Truss Gantry Tower)',
    nameEn: 'Truss Gantry Tower',
    mechanicalRoleZh: '四柱交叉斜撑钢桁架塔 + 分层检修平台 + 悬臂捕获/吊装大梁',
    mechanicalRoleEn: 'Four-column X-braced steel lattice tower with tiered work decks and cantilevered catch/hoist beam',
    fitBusinessTypesZh: '航天发射塔、港口龙门吊、重型装备装配总装工位',
    fitBusinessTypesEn: 'Orbital launch towers, port gantry cranes, and heavy-equipment assembly bays',
  },
  {
    kind: 'sawtooth_factory_bay',
    nameZh: '锯齿天窗智造车间 (Sawtooth Factory Bay)',
    nameEn: 'Sawtooth Factory Bay',
    mechanicalRoleZh: '北向采光锯齿屋面 + 倾斜天窗玻璃带 + 车间立柱与侧壁通风百叶',
    mechanicalRoleEn: 'Extruded north-light sawtooth roof bays with angled skylight strips, perimeter pilasters, and wall louvers',
    fitBusinessTypesZh: '晶圆厂、汽车/机器人超级工厂、食品饮料自产基地',
    fitBusinessTypesEn: 'Semiconductor fabs, gigafactories, and vertically integrated food/beverage plants',
  },
  {
    kind: 'fulfillment_dock_shed',
    nameZh: '履约月台分拨库 (Fulfillment Dock Shed)',
    nameEn: 'Fulfillment Dock Shed',
    mechanicalRoleZh: '大跨悬挑装卸雨棚 + 多联液压月台门 + 自动化分拣缓冲垛位',
    mechanicalRoleEn: 'Cantilevered loading canopy with recessed dock levelers, bay bumpers, and staged parcel buffer bays',
    fitBusinessTypesZh: '电商自营/菜鸟履约仓、即时零售前置仓、茶饮冷链立体仓',
    fitBusinessTypesEn: 'E-commerce fulfillment hubs, quick-commerce dark stores, and cold-chain logistics centers',
  },
  {
    kind: 'bilateral_clearing_switchboard',
    nameZh: '双边清分与抽佣交换台 (Bilateral Clearing Switchboard)',
    nameEn: 'Bilateral Clearing Switchboard',
    mechanicalRoleZh: '左右双边供给/需求汇流母排 + 中央 Take-Rate 截留闸门仪 + 分流刻度槽',
    mechanicalRoleEn: 'Dual supply/demand busbars converging through a central Take-Rate monetization gate with calibrated flow slots',
    fitBusinessTypesZh: '双边电商平台 (GMV→CMR)、支付清分金融科技、广告竞价撮合平台',
    fitBusinessTypesEn: 'Bilateral marketplaces (GMV→CMR), payment clearing rails, and programmatic ad exchanges',
  },
  {
    kind: 'saas_cohort_layer_cake',
    nameZh: 'SaaS 批次留存层叠塔 (SaaS Cohort Layer Cake)',
    nameEn: 'SaaS Cohort Layer Cake',
    mechanicalRoleZh: '分年度错层圆盘/阶梯模块堆叠 + NRR 扩缩定位销 + 模块升级外环',
    mechanicalRoleEn: 'Multi-vintage tiered cohort plates with NRR expansion/contraction index pins and module add-on collar rings',
    fitBusinessTypesZh: '企业级 B2B SaaS、订阅制软件 ARR/NRR 留存、会员复购池',
    fitBusinessTypesEn: 'Enterprise B2B SaaS, recurring ARR/NRR subscription stacks, and membership retention pools',
  },
  {
    kind: 'conduit_busway_bridge',
    nameZh: '架空管廊与母线桥 (Conduit Busway Bridge)',
    nameEn: 'Conduit Busway Bridge',
    mechanicalRoleZh: 'A 型桁架桥墩 + 三联平行输送管/数据光缆槽 + 方向流向刻度标',
    mechanicalRoleEn: 'A-frame trestle piers carrying triple parallel conduit/busway trunks with directional flow chevrons',
    fitBusinessTypesZh: '跨工位物料流、算力光互联、平台资金/数据流向连接桥',
    fitBusinessTypesEn: 'Inter-station material flow, optical compute interconnects, and platform capital/data conduits',
  },
];

/**
 * 4 Ready-to-Render Composable CAD Preset Recipes for Unseen Archetypes
 * (Zero hardcoded industry templates required!)
 */
export const COMPOSABLE_CAD_PRESET_RECIPES: Readonly<
  Record<'b2b_saas' | 'ecommerce_marketplace' | 'semiconductor_fab' | 'hardtech_manufacturer', ComposableCadAssemblySpec>
> = {
  b2b_saas: ComposableCadAssemblySchema.parse({
    assembly_id: 'preset_b2b_saas_platform',
    title: '企业级 B2B SaaS 订阅留存与算力分层台',
    title_en: 'Enterprise B2B SaaS Cohort & Metering Station',
    archetype: 'b2b_enterprise_saas',
    mechanism: 'vintage_cohort_flywheel_rig',
    base_footprint: [7.6, 5.2],
    modules: [
      {
        id: 'saas_plinth',
        primitive: 'stepped_survey_plinth',
        label: 'ARR Cohort Datum Plinth',
        position: [0, 0, 0],
        dimensions: { width: 7.4, height: 0.24, depth: 5.0 },
      },
      {
        id: 'saas_cohorts',
        primitive: 'saas_cohort_layer_cake',
        label: 'FY23-FY28 NRR Cohort Stack',
        position: [-1.6, 0.24, 0],
        dimensions: { width: 2.2, height: 2.4, depth: 2.2, tiers: 5, ratio: 0.88 },
        tone: 'accent',
      },
      {
        id: 'saas_clearing_gate',
        primitive: 'bilateral_clearing_switchboard',
        label: 'Seat & Usage Billing Gate',
        position: [1.55, 0.24, -0.2],
        dimensions: { width: 2.1, height: 1.55, depth: 1.4, bays: 4, ratio: 0.78 },
        tone: 'accentSoft',
      },
      {
        id: 'saas_ceiling_gauge',
        primitive: 'vernier_capacity_gantry',
        label: 'Addressable Seat Penetration Vernier',
        position: [-1.6, 0.24, -1.65],
        dimensions: { width: 2.4, height: 2.8, depth: 0.65, ratio: 0.64 },
      },
      {
        id: 'saas_busway',
        primitive: 'conduit_busway_bridge',
        label: 'Telemetry & Billing Busway',
        position: [0, 0.24, 0],
        dimensions: { width: 2.6, height: 0.95, depth: 0.55, bays: 3 },
      },
    ],
  }),

  ecommerce_marketplace: ComposableCadAssemblySchema.parse({
    assembly_id: 'preset_ecommerce_marketplace',
    title: '双边电商平台清分闸门 × 履约仓 × 推荐智算台',
    title_en: 'Bilateral E-Commerce Clearing Gate × Fulfillment × Compute Rig',
    archetype: 'ecommerce_marketplace',
    mechanism: 'flow_conduit_and_take_rate_gate',
    base_footprint: [9.0, 5.6],
    modules: [
      {
        id: 'ecom_plinth',
        primitive: 'stepped_survey_plinth',
        label: 'Marketplace Datum Deck',
        position: [0, 0, 0],
        dimensions: { width: 8.8, height: 0.24, depth: 5.4 },
      },
      {
        id: 'ecom_switchboard',
        primitive: 'bilateral_clearing_switchboard',
        label: 'GMV -> CMR Take-Rate Clearing Switchboard',
        position: [0, 0.24, 0],
        dimensions: { width: 2.5, height: 1.85, depth: 1.6, bays: 5, ratio: 0.42 },
        tone: 'accent',
      },
      {
        id: 'ecom_compute',
        primitive: 'liquid_compute_rack_pod',
        label: 'Ad-Matching & Recommendation Compute Pod',
        position: [-2.8, 0.24, -0.35],
        dimensions: { width: 1.8, height: 1.65, depth: 1.5, bays: 4 },
      },
      {
        id: 'ecom_fulfillment',
        primitive: 'fulfillment_dock_shed',
        label: 'Automated Parcel Fulfillment Hub',
        position: [2.85, 0.24, 0.1],
        dimensions: { width: 2.2, height: 1.4, depth: 2.0, bays: 4 },
      },
      {
        id: 'ecom_busway_l',
        primitive: 'conduit_busway_bridge',
        label: 'Compute-to-Clearing Telemetry Bridge',
        position: [-1.4, 0.24, -0.2],
        dimensions: { width: 1.8, height: 0.85, depth: 0.45, bays: 2 },
      },
      {
        id: 'ecom_busway_r',
        primitive: 'conduit_busway_bridge',
        label: 'Order-to-Fulfillment Dispatch Bridge',
        position: [1.4, 0.24, 0.05],
        dimensions: { width: 1.8, height: 0.85, depth: 0.45, bays: 2 },
      },
      {
        id: 'ecom_gmv_vernier',
        primitive: 'vernier_capacity_gantry',
        label: 'Online Retail GMV Envelope Vernier',
        position: [0, 0.24, -1.95],
        dimensions: { width: 3.0, height: 2.6, depth: 0.6, ratio: 0.6 },
      },
    ],
  }),

  semiconductor_fab: ComposableCadAssemblySchema.parse({
    assembly_id: 'preset_semiconductor_fab',
    title: '先进制程晶圆厂洁净室 × 特气 × 变电冷却站',
    title_en: 'Leading-Edge Semiconductor Fab Campus',
    archetype: 'semiconductor_fab',
    mechanism: 'capacity_envelope_gauge',
    base_footprint: [9.2, 6.0],
    modules: [
      {
        id: 'fab_plinth',
        primitive: 'stepped_survey_plinth',
        label: 'Sub-Fab Vibration-Isolated Plinth',
        position: [0, 0, 0],
        dimensions: { width: 9.0, height: 0.28, depth: 5.8 },
      },
      {
        id: 'fab_cleanroom',
        primitive: 'sawtooth_factory_bay',
        label: 'EUV Cleanroom Lithography Hall',
        position: [-0.6, 0.28, -0.2],
        dimensions: { width: 4.2, height: 1.9, depth: 2.8, bays: 4 },
      },
      {
        id: 'fab_chillers',
        primitive: 'rooftop_chiller_array',
        label: 'Ultra-Pure Water & HVAC Chiller Deck',
        position: [-0.6, 2.22, -0.2],
        dimensions: { width: 3.4, height: 0.52, depth: 1.35, bays: 4 },
      },
      {
        id: 'fab_substation',
        primitive: 'substation_transformer_yard',
        label: '220kV Substation Transformer Yard',
        position: [2.95, 0.28, -1.1],
        dimensions: { width: 2.1, height: 1.35, depth: 1.8, bays: 2 },
      },
      {
        id: 'fab_gas_farm',
        primitive: 'pressurized_vessel_column',
        label: 'Ultra-Pure N2/Ar Gas Column',
        position: [2.95, 0.28, 1.35],
        dimensions: { radius: 0.42, height: 2.35, tiers: 3 },
      },
      {
        id: 'fab_pipe_bridge',
        primitive: 'conduit_busway_bridge',
        label: 'Sub-Fab Utility Pipe Rack',
        position: [1.65, 0.28, 0.4],
        dimensions: { width: 1.9, height: 1.05, depth: 0.52, bays: 3 },
      },
    ],
  }),

  hardtech_manufacturer: ComposableCadAssemblySchema.parse({
    assembly_id: 'preset_hardtech_manufacturer',
    title: '重资产硬科技总装厂 × 龙门塔架 × 加压储罐台',
    title_en: 'Hardtech Heavy Manufacturing & Test Complex',
    archetype: 'hardtech_manufacturer',
    mechanism: 'proportional_apparatus_benchmark',
    base_footprint: [9.0, 5.8],
    modules: [
      {
        id: 'ht_plinth',
        primitive: 'stepped_survey_plinth',
        label: 'Reinforced Test Apron',
        position: [0, 0, 0],
        dimensions: { width: 8.8, height: 0.26, depth: 5.6 },
      },
      {
        id: 'ht_tower',
        primitive: 'truss_gantry_tower',
        label: 'Heavy Assembly & Catch Gantry Tower',
        position: [-2.4, 0.26, -0.4],
        dimensions: { width: 1.1, height: 3.6, depth: 1.1, tiers: 6 },
      },
      {
        id: 'ht_vessel',
        primitive: 'pressurized_vessel_column',
        label: 'Cryogenic Propellant / Process Vessel',
        position: [-0.95, 0.26, 0.9],
        dimensions: { radius: 0.44, height: 2.4, tiers: 4 },
      },
      {
        id: 'ht_megabay',
        primitive: 'sawtooth_factory_bay',
        label: 'Vertical Integration Megabay',
        position: [1.55, 0.26, -0.35],
        dimensions: { width: 3.6, height: 1.75, depth: 2.6, bays: 3 },
      },
      {
        id: 'ht_vernier',
        primitive: 'vernier_capacity_gantry',
        label: '1:1 Metric Throughput Vernier',
        position: [1.55, 0.26, 1.75],
        dimensions: { width: 2.6, height: 2.2, depth: 0.55, ratio: 0.76 },
      },
      {
        id: 'ht_conduit',
        primitive: 'conduit_busway_bridge',
        label: 'Transfer Manifold Bridge',
        position: [-0.45, 0.26, -0.35],
        dimensions: { width: 2.1, height: 0.95, depth: 0.48, bays: 3 },
      },
    ],
  }),
};

/**
 * Exhaustive 12-Primitive Showcase Assembly validating every single parametric sub-primitive together.
 */
export const COMPOSABLE_CAD_ALL_12_SHOWCASE_SPEC: ComposableCadAssemblySpec =
  ComposableCadAssemblySchema.parse({
    assembly_id: 'showcase_all_12_primitives',
    title: '全 12 类可组合工程 CAD 原语联检样板台',
    title_en: 'All-12 Composable Parametric CAD Primitives Showcase',
    archetype: 'custom_composed',
    mechanism: 'layered_cutaway_stack',
    base_footprint: [14.0, 9.0],
    modules: [
      { id: 'm01', primitive: 'stepped_survey_plinth', position: [0, 0, 0], dimensions: { width: 13.5, height: 0.24, depth: 8.6 } },
      { id: 'm02', primitive: 'vernier_capacity_gantry', position: [-4.8, 0.24, -2.5], dimensions: { width: 2.2, height: 2.4, depth: 0.55, ratio: 0.72 } },
      { id: 'm03', primitive: 'liquid_compute_rack_pod', position: [-1.8, 0.24, -2.5], dimensions: { width: 1.9, height: 1.6, depth: 1.4, bays: 4 } },
      { id: 'm04', primitive: 'rooftop_chiller_array', position: [-1.8, 1.9, -2.5], dimensions: { width: 1.6, height: 0.46, depth: 1.0, bays: 3 } },
      { id: 'm05', primitive: 'substation_transformer_yard', position: [1.4, 0.24, -2.5], dimensions: { width: 2.0, height: 1.25, depth: 1.6, bays: 2 } },
      { id: 'm06', primitive: 'pressurized_vessel_column', position: [4.5, 0.24, -2.5], dimensions: { radius: 0.42, height: 2.2, tiers: 3 } },
      { id: 'm07', primitive: 'truss_gantry_tower', position: [-4.8, 0.24, 1.5], dimensions: { width: 1.0, height: 3.1, depth: 1.0, tiers: 5 } },
      { id: 'm08', primitive: 'sawtooth_factory_bay', position: [-1.8, 0.24, 1.5], dimensions: { width: 2.8, height: 1.45, depth: 2.0, bays: 3 } },
      { id: 'm09', primitive: 'fulfillment_dock_shed', position: [1.6, 0.24, 1.5], dimensions: { width: 2.3, height: 1.3, depth: 1.9, bays: 4 } },
      { id: 'm10', primitive: 'bilateral_clearing_switchboard', position: [4.7, 0.24, 1.5], dimensions: { width: 2.1, height: 1.65, depth: 1.4, bays: 4, ratio: 0.55 } },
      { id: 'm11', primitive: 'saas_cohort_layer_cake', position: [0, 0.24, -0.35], dimensions: { width: 1.9, height: 2.0, depth: 1.9, tiers: 5, ratio: 0.85 } },
      { id: 'm12', primitive: 'conduit_busway_bridge', position: [-3.2, 0.24, -0.35], dimensions: { width: 2.2, height: 0.9, depth: 0.48, bays: 3 } },
    ],
  });
