import type { CompiledCompanyPack } from '../runtime/evaluatePack.js';
import type { StandardLayerId } from '../schema/meta.js';
import type { ComposableCadPrimitiveKind } from './composableCadSpec.js';

/**
 * Company Anatomia — 4-Law Business Physicalization Methodology Engine (商业物理具象化四定律)
 *
 * Solves the core modeling problem across tangible AND intangible enterprises:
 * How do we convert anything — from orbital launch fleets and beverage chains to
 * e-commerce marketplaces, enterprise SaaS, AI MaaS clouds, and payment clearing rails —
 * into an interactive, non-locked, conservation-obeying spatial & financial model?
 *
 * Strictly generic (A-01): ZERO company-slug hardcoding; derives live blueprints purely
 * by introspecting any CompiledCompanyPack's schemas, AST/IR graph, accounting kernel,
 * scene bindings, and joint-scenario valuation structure.
 */

export type MethodologyLang = 'zh' | 'en';
export type BusinessMedium = 'atoms' | 'bits' | 'hybrid_atoms_bits';

export type PhysicalSubstrateId =
  | 'kg_orbital_payload'
  | 'sqm_retail_footprint'
  | 'mw_liquid_compute'
  | 'million_inference_tokens'
  | 'hundred_ccy_cleared_gmv'
  | 'enterprise_seat_cohort'
  | 'fulfillment_parcel_flow';

export type SpatialMechanismId =
  | 'capacity_envelope_gauge'
  | 'flow_conduit_and_take_rate_gate'
  | 'proportional_apparatus_benchmark'
  | 'balanced_conservation_ledger'
  | 'vintage_cohort_flywheel_rig'
  | 'layered_cutaway_stack';

export interface BilingualText {
  readonly zh: string;
  readonly en: string;
}

export interface PhysicalSubstrateSpec {
  readonly id: PhysicalSubstrateId;
  readonly medium: BusinessMedium;
  readonly label: BilingualText;
  readonly conservationLaw: BilingualText;
  readonly bottleneckExample: BilingualText;
  readonly unitSignature: string;
  readonly recommendedPrimitives: readonly ComposableCadPrimitiveKind[];
}

export interface SpatialMechanismSpec {
  readonly id: SpatialMechanismId;
  readonly defaultLayer: StandardLayerId;
  readonly title: BilingualText;
  readonly corePrinciple: BilingualText;
  readonly tangibleRealization: BilingualText;
  readonly intangibleRealization: BilingualText;
  readonly recommendedPrimitives: readonly ComposableCadPrimitiveKind[];
}

export interface IntangiblePhysicalizationRecipe {
  readonly id: 'ecommerce_marketplace' | 'b2b_enterprise_saas' | 'ai_maas_cloud' | 'fintech_clearing';
  readonly title: BilingualText;
  readonly medium: BusinessMedium;
  readonly atomicUnit10_0: BilingualText;
  readonly cellularLoop10_5: BilingualText;
  readonly cohortPool10_8: BilingualText;
  readonly gaapBoundaryS4: BilingualText;
  readonly envelopeBottleneck10_11: BilingualText;
  readonly spatialPrimitives: readonly ComposableCadPrimitiveKind[];
}

export const PHYSICAL_SUBSTRATE_CATALOG: Readonly<Record<PhysicalSubstrateId, PhysicalSubstrateSpec>> = {
  kg_orbital_payload: {
    id: 'kg_orbital_payload',
    medium: 'atoms',
    label: {
      zh: '入轨载荷质量与复用架次 (kg / launch)',
      en: 'Orbital Payload Mass & Reuse Cadence (kg / launch)',
    },
    conservationLaw: {
      zh: '单箭推重比与火箭方程锁死运力；年发射次数受现役机队 × (365/周转天数) 与新建产能双钳位',
      en: 'Rocket equation fixes payload mass; annual launch throughput is double-clamped by fleet × (365 / turnaround) and factory build cap',
    },
    bottleneckExample: {
      zh: '发射工位窗口、助推器翻修天数、热防护复用极限',
      en: 'Pad turnaround windows, booster refurbishment days, and TPS reuse ceiling',
    },
    unitSignature: 'ton / launch / USD/kg',
    recommendedPrimitives: ['truss_gantry_tower', 'pressurized_vessel_column', 'vernier_capacity_gantry'],
  },
  sqm_retail_footprint: {
    id: 'sqm_retail_footprint',
    medium: 'atoms',
    label: {
      zh: '标准门店面积与单店杯量坪效 (m² / cups·day⁻¹)',
      en: 'Retail Store Footprint & Daily Throughput (m² / cups·day⁻¹)',
    },
    conservationLaw: {
      zh: '高租低效门店吞噬加盟商现金流，经 lag() 滞后回本飞轮反噬次年开闭店速率与商圈容量上限',
      en: 'High fixed-rent footprints compress franchisee payback, feeding back via lag() to curb next-year net store openings under city-tier ceilings',
    },
    bottleneckExample: {
      zh: '商圈最小保护距离、县乡冷链日配半径、单店 15 个月回本警戒线',
      en: 'Trade-area cannibalization radius, 12-hour cold-chain reach, and 15-month franchisee payback threshold',
    },
    unitSignature: 'sqm / stores / cups/day',
    recommendedPrimitives: ['sawtooth_factory_bay', 'fulfillment_dock_shed', 'stepped_survey_plinth'],
  },
  mw_liquid_compute: {
    id: 'mw_liquid_compute',
    medium: 'hybrid_atoms_bits',
    label: {
      zh: '液冷智算并网功耗与机柜密度 (MW / GW · PUE)',
      en: 'Liquid-Cooled Compute Power Envelope (MW / GW · PUE)',
    },
    conservationLaw: {
      zh: '软件与大模型算力最终守恒于变电站供电 MW、PUE 冷却上限与 GPU 4–6 年 vintage() 硬折旧池',
      en: 'Cloud & AI software ultimately conserves substation MW, PUE thermal dissipation, and 4–6 year GPU vintage() depreciation cohorts',
    },
    bottleneckExample: {
      zh: '220kV 变电并网指标、浸没液冷散热、GPU 芯片供给与经济寿命',
      en: 'Grid interconnection quotas, liquid-cooling thermal envelopes, and accelerator economic life',
    },
    unitSignature: 'MW / GW / PUE',
    recommendedPrimitives: ['liquid_compute_rack_pod', 'substation_transformer_yard', 'rooftop_chiller_array'],
  },
  million_inference_tokens: {
    id: 'million_inference_tokens',
    medium: 'bits',
    label: {
      zh: '百万 Token 推理吞吐与算力电耗单价 (Tokens / MW·yr)',
      en: 'Million-Token Inference Throughput & Unit Compute Cost',
    },
    conservationLaw: {
      zh: '每百万 Token 成本 = (机房绿电 + GPU vintage 折旧 + 调度运维) ÷ 年化有效推理吞吐',
      en: 'Cost per million tokens = (green power + GPU vintage D&A + orchestration ops) / annualized effective inference throughput',
    },
    bottleneckExample: {
      zh: 'FP8/MoE 算力利用率、峰谷负载削峰填谷、API 定价压缩',
      en: 'FP8/MoE cluster utilization, peak-to-trough load factor, and API price compression',
    },
    unitSignature: 'CCY / 1M Tokens',
    recommendedPrimitives: ['liquid_compute_rack_pod', 'conduit_busway_bridge', 'vernier_capacity_gantry'],
  },
  hundred_ccy_cleared_gmv: {
    id: 'hundred_ccy_cleared_gmv',
    medium: 'bits',
    label: {
      zh: '百元平台清分 GMV 与货币化闸门 (Take Rate % → CMR)',
      en: 'Per-100 Cleared GMV & Monetization Take-Rate Gate',
    },
    conservationLaw: {
      zh: '表外 GMV 严禁混入 GAAP 营收；每百元 GMV 必须穿过广告/佣金 Take-Rate 闸门并扣除算力风控与用户补贴后才沉淀为平台贡献毛利',
      en: 'Off-statement GMV is strictly quarantined from GAAP revenue; every 100 units of GMV pass through the Take-Rate gate minus compute/risk and subsidy leakage',
    },
    bottleneckExample: {
      zh: '商家 ROI 承受上限、即时零售补贴战、社会消费品线上渗透天花板',
      en: 'Merchant ad-ROI ceiling, quick-commerce subsidy intensity, and online retail penetration cap',
    },
    unitSignature: 'GMV × Take Rate %',
    recommendedPrimitives: ['bilateral_clearing_switchboard', 'fulfillment_dock_shed', 'conduit_busway_bridge'],
  },
  enterprise_seat_cohort: {
    id: 'enterprise_seat_cohort',
    medium: 'bits',
    label: {
      zh: '企业订阅席位批次与净留存池 (Seats × ARPU × NRR)',
      en: 'Enterprise Seat Cohort & Net Retention Pool (Seats × ARPU × NRR)',
    },
    conservationLaw: {
      zh: 'ARR 存量按批次滚动：ARR_t = lag(ARR_{t-1}) × NRR + New_Logos × ACV，获客成本 CAC 与云推理成本决定回本周期与 Rule-of-40 边界',
      en: 'Recurring stock rolls by cohort: ARR_t = lag(ARR_{t-1}) × NRR + New_Logos × ACV; CAC payback and inference COGS bound Rule-of-40 margins',
    },
    bottleneckExample: {
      zh: '大客户席位渗透上限、净留存衰减率、销售产能爬坡周期',
      en: 'Enterprise seat saturation, net dollar retention decay, and sales-rep ramp lag',
    },
    unitSignature: 'Seats / ARR / NRR %',
    recommendedPrimitives: ['saas_cohort_layer_cake', 'vernier_capacity_gantry', 'bilateral_clearing_switchboard'],
  },
  fulfillment_parcel_flow: {
    id: 'fulfillment_parcel_flow',
    medium: 'atoms',
    label: {
      zh: '干支线冷链与跨境履约包裹流 (Parcels / Warehouses)',
      en: 'Linehaul Cold-Chain & Cross-Border Fulfillment Flow',
    },
    conservationLaw: {
      zh: '高密度仓网摊薄单票/单杯干线履约成本；自控仓配截留第三方物流加价并提升库存周转',
      en: 'High-density hub networks amortize per-unit linehaul cost, capturing 3PL margin markup while tightening DIO turns',
    },
    bottleneckExample: {
      zh: '分拨中心自动化吞吐、冷链最后一公里密度、跨境清关时效',
      en: 'Hub sorting throughput, last-mile density, and cross-border customs latency',
    },
    unitSignature: 'hubs / cost/unit',
    recommendedPrimitives: ['fulfillment_dock_shed', 'conduit_busway_bridge', 'sawtooth_factory_bay'],
  },
};

export const SPATIAL_MECHANISM_TAXONOMY: readonly SpatialMechanismSpec[] = [
  {
    id: 'capacity_envelope_gauge',
    defaultLayer: 'S1',
    title: {
      zh: '01 · 容量包络与渗透游标 (Capacity Envelope Gauge)',
      en: '01 · Capacity Envelope & Penetration Vernier Gauge',
    },
    corePrinciple: {
      zh: '用物理或经济硬上限（轨道壳层、供电 MW、县乡点位、企业席位池）标定五轴去水分 TAM → SAM → SOM，拒绝拍脑袋大盘叙事。',
      en: 'Anchor the five-axis de-watered TAM → SAM → SOM funnel to physical or economic ceilings (orbital shells, MW grid, township density, or enterprise seat pools) rather than narrative totals.',
    },
    tangibleRealization: {
      zh: '近地轨道壳层卫星云 / 五级城市门店密度柱与容量游标标尺',
      en: 'LEO satellite shell cloud / multi-tier city store density pillars with vernier ceiling calipers',
    },
    intangibleRealization: {
      zh: '智算并网 MW 电网矩阵 / 电商线上渗透率游标 / SaaS 目标企业席位渗透包络',
      en: 'Compute MW grid matrix / e-commerce online penetration vernier / SaaS enterprise seat envelope',
    },
    recommendedPrimitives: ['stepped_survey_plinth', 'vernier_capacity_gantry', 'liquid_compute_rack_pod'],
  },
  {
    id: 'flow_conduit_and_take_rate_gate',
    defaultLayer: 'S2',
    title: {
      zh: '02 · 定向流网与价值截留闸门 (Flow Conduit & Take-Rate Gate)',
      en: '02 · Directed Flow Conduit & Value-Capture Gate',
    },
    corePrinciple: {
      zh: '以“上游要素 → 自控核心中枢 → 下游客户”三维等轴流网，显式量化垂直整合降本或双边平台抽佣/毛利截留机制。',
      en: 'Model upstream inputs → owned core hub → downstream offtake as a directed isometric conduit network quantifying vertical integration savings or platform take-rate capture.',
    },
    tangibleRealization: {
      zh: '上游芯片/材料/农产基地 → 超级工厂与冷链中枢 → 发射/门店终端',
      en: 'Upstream silicon/materials/farms → megafactory & cold-chain hub → launch/store endpoints',
    },
    intangibleRealization: {
      zh: '上游 GPU/绿电/商户供给 → 云 OS 与撮合交换机闸门 → 政企 MaaS 与消费者需求',
      en: 'Upstream GPUs/grid/merchants → cloud OS & bilateral clearing switchboard → enterprise MaaS & buyer demand',
    },
    recommendedPrimitives: ['bilateral_clearing_switchboard', 'conduit_busway_bridge', 'substation_transformer_yard'],
  },
  {
    id: 'proportional_apparatus_benchmark',
    defaultLayer: 'S3',
    title: {
      zh: '03 · 1:1 双轴比例尺竞技机构 (Proportional Apparatus Benchmark)',
      en: '03 · 1:1 Proportional Metric Apparatus Benchmark',
    },
    corePrinciple: {
      zh: '主轴编码真实物理/设施规模，副轴以颜色 + 45° 警示斜纹双编码效率、复用率、自产率或资本轻重（反例对照）。',
      en: 'Encode real scale/footprint on the primary axis and efficiency, reuse, self-production, or asset-heaviness on the secondary axis using color + 45° danger-hatch dual coding.',
    },
    tangibleRealization: {
      zh: '7 强火箭 1:1 米制高度立面 / 5 强茶饮 1:1 平方米标准店型棋盘',
      en: '7-vehicle 1:1 metric height elevation / 5-peer 1:1 square-meter store floorplan chessboard',
    },
    intangibleRealization: {
      zh: '5 强云与平台 1:1 智算/履约占地 × 货币化效率与自营重资产反例对比台',
      en: '5-peer cloud & marketplace 1:1 compute/fulfillment footprint vs. take-rate & 1P heavy-asset counter-example',
    },
    recommendedPrimitives: ['vernier_capacity_gantry', 'bilateral_clearing_switchboard', 'fulfillment_dock_shed'],
  },
  {
    id: 'balanced_conservation_ledger',
    defaultLayer: 'S4',
    title: {
      zh: '04 · 双槽零断裂流量守恒桑基 (Balanced Conservation Ledger)',
      en: '04 · Dual-Slot Zero-Break Conservation Ledger',
    },
    corePrinciple: {
      zh: '所有毛额流量严格 >= 0，亏损由底部 45° 斜纹缺口槽注入使每个汇流节点误差 <= 0.5px；表外 GMV / Backlog / ARR 严格画于虚线框外。',
      en: 'Enforce >= 0 gross flows with bottom-injected 45° hatched deficit slots (hub error <= 0.5px), quarantining off-statement GMV, Backlog/RPO, or ARR outside the dashed GAAP border.',
    },
    tangibleRealization: {
      zh: '航天/星链/SI 三板块合并与内部发射抵消 / 蜜雪 B2B 营收与 785 亿终端 GMV 隔离',
      en: 'Aerospace/Starlink/SI consolidated + intersegment launch elimination / B2B revenue isolated from retail GMV',
    },
    intangibleRealization: {
      zh: '电商 CMR 与 8 万亿表外 GMV 虚线隔离 / SaaS 确认收入与未履约 RPO 隔离',
      en: 'Marketplace CMR isolated from off-statement GMV / SaaS recognized revenue isolated from RPO backlog',
    },
    recommendedPrimitives: ['bilateral_clearing_switchboard', 'conduit_busway_bridge'],
  },
  {
    id: 'vintage_cohort_flywheel_rig',
    defaultLayer: 'S5',
    title: {
      zh: '05 · 多批次存量折旧与滞后飞轮机构 (Vintage Cohort & Lag Flywheel Rig)',
      en: '05 · Multi-Vintage Depreciation & Lag-Feedback Flywheel Rig',
    },
    corePrinciple: {
      zh: '用 5 参纯标识符 vintage() 将期初存量净值与逐年新增 CapEx/获客批次合为单一真相源，用 lag(..., 1) 显式刻画回本驱动扩产或留存衰减而绝不产生同期代数环。',
      en: 'Unify anchor book value and incremental CapEx/cohort tranches via 5-arg vintage(), and close payback/retention loops via lag(..., 1) with zero contemporaneous algebraic cycles.',
    },
    tangibleRealization: {
      zh: '助推器周转闭环 + 卫星/GPU 折旧池 / 单店 ROI 滞后开闭店飞轮 + 工厂冷链折旧池',
      en: 'Booster turnaround loop + satellite/GPU vintage pools / lagged store ROI opening flywheel + factory/cold-chain pools',
    },
    intangibleRealization: {
      zh: '3,800 亿 AI 算力 CapEx 6 年服务器折旧队列 + 回本滞后扩产 / SaaS 年度获客 NRR 留存层叠塔',
      en: 'AI CapEx 6-year server vintage depreciation pool + payback-lagged expansion / SaaS annual NRR cohort stack',
    },
    recommendedPrimitives: ['saas_cohort_layer_cake', 'liquid_compute_rack_pod', 'rooftop_chiller_array'],
  },
  {
    id: 'layered_cutaway_stack',
    defaultLayer: 'S6',
    title: {
      zh: '06 · 一镜爆炸分层价值切片 (Layered Cutaway Value Stack)',
      en: '06 · One-Shot Exploded Layered Cutaway Stack',
    },
    corePrinciple: {
      zh: '将最小经济原子沿主轴分层剖开：硬件拆物理 BOM 构件，软件/平台拆“底层算力基础设施 → 调度/撮合内核 → 变现与补贴闸门”三层价值切片。',
      en: 'Explode the 10^0 economic atom along a principal axis: hardware BOM assemblies for physical businesses, or Infrastructure Substrate → Matching/Kernel Engine → Monetization/Subsidy Gate for software & platforms.',
    },
    tangibleRealization: {
      zh: '单发火箭 / 单颗卫星 / 猛禽发动机 / 28㎡ 门店与 6.4 元单杯物理 BOM 爆炸图',
      en: 'Single launch / satellite / engine / 28m² store & single-cup BOM exploded cutaways',
    },
    intangibleRealization: {
      zh: '100MW 智算集群百万 Token 成本切片 + 百元电商 GMV → CMR 净贡献漏斗 / SaaS 单席位 ARR 价值分层',
      en: '100MW cluster per-million-token stack + per-100 GMV → CMR net contribution funnel / SaaS seat ARR layer stack',
    },
    recommendedPrimitives: ['liquid_compute_rack_pod', 'bilateral_clearing_switchboard', 'saas_cohort_layer_cake'],
  },
];

export const INTANGIBLE_PHYSICALIZATION_PLAYBOOK: readonly IntangiblePhysicalizationRecipe[] = [
  {
    id: 'ecommerce_marketplace',
    title: {
      zh: '双边电商平台 (E-Commerce Marketplace)',
      en: 'Bilateral E-Commerce Marketplace',
    },
    medium: 'hybrid_atoms_bits',
    atomicUnit10_0: {
      zh: '百元标准订单 GMV（穿过广告/佣金 Take-Rate 闸门 → 扣除算力风控与用户补贴 → 平台净贡献）',
      en: 'Per-100 GMV order atom (Take-Rate gate → minus search/risk compute & buyer subsidy → net platform contribution)',
    },
    cellularLoop10_5: {
      zh: '单商户广告 ROI 与即时零售单均履约亏盈闭环，决定 Take Rate 提升上限与补贴退坡弹性',
      en: 'Merchant ad-ROI and quick-commerce per-order unit economics bounding sustainable Take Rate & subsidy taper',
    },
    cohortPool10_8: {
      zh: '活跃消费群复购/会员留存池 + 干线履约设备与推荐算力集群 vintage() 折旧池',
      en: 'Active buyer/member retention cohorts + fulfillment automation & recommendation cluster vintage() D&A pools',
    },
    gaapBoundaryS4: {
      zh: '万亿生态 GMV 严格隔离于 S4 虚线框外；GAAP 仅按 CMR 与直营/履约确认营收并抵消生态内交易',
      en: 'Multi-trillion GMV strictly quarantined outside S4 dashed border; GAAP recognizes CMR & 1P revenue net of intersegment eliminations',
    },
    envelopeBottleneck10_11: {
      zh: '社会消费品零售总额 × 线上渗透上限 × 平台份额与商家 ROI 天花板',
      en: 'Total retail sales × online penetration cap × merchant ROI take-rate ceiling',
    },
    spatialPrimitives: ['bilateral_clearing_switchboard', 'fulfillment_dock_shed', 'conduit_busway_bridge', 'vernier_capacity_gantry'],
  },
  {
    id: 'b2b_enterprise_saas',
    title: {
      zh: '企业级软件与云订阅 (Enterprise B2B SaaS)',
      en: 'Enterprise B2B SaaS & Seat Subscriptions',
    },
    medium: 'bits',
    atomicUnit10_0: {
      zh: '单企业席位月度订阅分层（底层云托管/Token 推理成本 → 核心工作流内核 → 增购模块与席位净毛利）',
      en: 'Single enterprise seat layered stack (cloud/token COGS substrate → workflow kernel → expansion module gross profit)',
    },
    cellularLoop10_5: {
      zh: 'CAC 获客回本月数 × LTV/CAC 剪刀差，控制销售团队扩编速度与 Magic Number 效率',
      en: 'CAC payback months × LTV/CAC spread governing sales capacity ramp and Magic Number efficiency',
    },
    cohortPool10_8: {
      zh: '按年份分层堆叠的 ARR 客户批次层叠塔（lag() 驱动 NRR 扩缩与 Logo Churn 衰减）',
      en: 'Annual vintage ARR cohort layer cake rolled via lag() NRR expansion and logo churn decay',
    },
    gaapBoundaryS4: {
      zh: '合同 ARR 与未开票 RPO 置于虚线框外；表内追踪递延收入滚动、SBC 扣费与自由现金流转换',
      en: 'Contracted ARR & unbilled RPO quarantined outside GAAP border; ledger tracks deferred revenue roll, SBC charge, and FCF conversion',
    },
    envelopeBottleneck10_11: {
      zh: '目标行业中大型企业数 × 可覆盖知识岗位席位 × IT 预算占比上限',
      en: 'Target enterprise count × addressable knowledge-worker seats × IT budget share cap',
    },
    spatialPrimitives: ['saas_cohort_layer_cake', 'vernier_capacity_gantry', 'bilateral_clearing_switchboard', 'conduit_busway_bridge'],
  },
  {
    id: 'ai_maas_cloud',
    title: {
      zh: 'AI 基座模型与智算云 (AI Foundation & MaaS Cloud)',
      en: 'AI Foundation Models & MaaS Cloud',
    },
    medium: 'hybrid_atoms_bits',
    atomicUnit10_0: {
      zh: '100MW 液冷智算集群与每百万 Token 推理账本（绿电 PUE + 芯片折旧 + 调度带宽）',
      en: '100MW liquid-cooled compute cluster & per-million-token inference ledger (green power + silicon D&A + optical network)',
    },
    cellularLoop10_5: {
      zh: '单集群现金毛利回收期 → lag() 滞后反馈决定下一年度智算 MW 扩产与换代节奏',
      en: 'Cluster cash payback years → lag() feedback controlling next-year MW capacity expansion & refresh cadence',
    },
    cohortPool10_8: {
      zh: 'GPU 服务器（4–6年）与智算园区（15–20年）双轨 vintage() 折旧洪峰队列',
      en: 'Dual-track GPU server (4–6 yr) and datacenter campus (15–20 yr) vintage() depreciation queues',
    },
    gaapBoundaryS4: {
      zh: '多年期云承诺订单 RPO 隔离表外；表内显式剥离自研算力内部抵消与高强度 CapEx 折旧税盾',
      en: 'Multi-year cloud RPO quarantined off-statement; GAAP explicitly eliminates internal compute charges and tracks CapEx depreciation shield',
    },
    envelopeBottleneck10_11: {
      zh: '区域变电并网 MW 指标、先进制程芯片产能与推理单位电耗物理上限',
      en: 'Regional substation MW interconnection quotas, leading-edge wafer supply, and thermal power envelope',
    },
    spatialPrimitives: ['liquid_compute_rack_pod', 'substation_transformer_yard', 'rooftop_chiller_array', 'conduit_busway_bridge'],
  },
  {
    id: 'fintech_clearing',
    title: {
      zh: '金融科技与支付清分网络 (Fintech & Payment Clearing)',
      en: 'Fintech & Payment Clearing Rails',
    },
    medium: 'bits',
    atomicUnit10_0: {
      zh: '单笔清分交易价值流（基点抽佣 Take-Rate 闸门 − 发卡/通道清算成本 − 欺诈坏账拨备）',
      en: 'Single cleared payment transaction (bps Take-Rate gate − interchange/network fee − fraud/credit loss provision)',
    },
    cellularLoop10_5: {
      zh: '商户留存与单客交叉销售（支付→信贷/备付金息差）决定净货币化率与资本充足率约束',
      en: 'Merchant retention & cross-sell (payments → credit/float yield) bounded by capital adequacy and loss ratios',
    },
    cohortPool10_8: {
      zh: '商户 TPV 批次留存池 + 信贷资产逾期迁徙 vintage 拨备队列',
      en: 'Merchant TPV retention cohorts + credit-book vintage loss-provision migration pools',
    },
    gaapBoundaryS4: {
      zh: '表外总清分交易额 TPV 与客户备付金严格隔离；表内仅确认净手续费与利息净收入',
      en: 'Off-statement Total Payment Volume (TPV) and safeguarded client funds quarantined outside GAAP net fee & interest revenue',
    },
    envelopeBottleneck10_11: {
      zh: '监管牌照覆盖辖区 × 商户受理终端渗透率 × 法定费率上限',
      en: 'Licensed regulatory corridors × merchant acceptance penetration × statutory interchange/fee caps',
    },
    spatialPrimitives: ['bilateral_clearing_switchboard', 'vernier_capacity_gantry', 'saas_cohort_layer_cake', 'conduit_busway_bridge'],
  },
];

export interface ScaleRungBlueprint {
  readonly scaleOrder: '10^0' | '10^5' | '10^8' | 'S4' | '10^11';
  readonly layerId: StandardLayerId;
  readonly title: string;
  readonly summary: string;
  readonly extractedItems: readonly string[];
}

export interface MechanismBindingBlueprint {
  readonly mechanismId: SpatialMechanismId;
  readonly layerId: StandardLayerId;
  readonly title: string;
  readonly activeTemplateId: string;
  readonly liveMappingSummary: string;
  readonly recommendedPrimitives: readonly ComposableCadPrimitiveKind[];
}

export interface CausalClosureAuditSummary {
  readonly leafDriverCount: number;
  readonly valveCount: number;
  readonly allValvesBindLeafDrivers: boolean;
  readonly valveSemanticsBreakdown: {
    readonly ramp_target: number;
    readonly run_rate_level: number;
    readonly event_timing: number;
  };
  readonly constraintCount: number;
  readonly constraintLabels: readonly string[];
  readonly qualitativeRiskCount: number;
  readonly bridgeItemCount: number;
  readonly bridgeItemsWithMultiStatementLinks: number;
  readonly segmentSotpCount: number;
  readonly evBridgeSlotCount: number;
  readonly hasFxBridge: boolean;
  readonly fxPairLabel: string | null;
  readonly strategicFactorCount: number;
  readonly cartesianJointStates: number;
  readonly accountingProfile: string;
  readonly cashIsUniquePlug: true;
}

export interface CompanyMethodologyBlueprint {
  readonly slug: string;
  readonly companyName: string;
  readonly archetype: string;
  readonly lang: MethodologyLang;
  readonly businessMedium: BusinessMedium;
  readonly businessMediumLabel: string;
  readonly law1Substrates: readonly {
    readonly id: PhysicalSubstrateId;
    readonly label: string;
    readonly conservationLaw: string;
    readonly evidenceFound: string;
  }[];
  readonly law2ScaleLadder: readonly ScaleRungBlueprint[];
  readonly law3MechanismBindings: readonly MechanismBindingBlueprint[];
  readonly law4CausalClosure: CausalClosureAuditSummary;
}

function pickText(text: BilingualText, lang: MethodologyLang): string {
  return lang === 'en' ? text.en : text.zh;
}

function detectPackSubstratesAndMedium(
  compiledPack: CompiledCompanyPack,
): {
  readonly medium: BusinessMedium;
  readonly substrates: ReadonlyArray<{ readonly id: PhysicalSubstrateId; readonly evidenceZh: string; readonly evidenceEn: string }>;
} {
  const { meta, model, scene, allNodes } = compiledPack.pack;
  const found: Array<{ id: PhysicalSubstrateId; evidenceZh: string; evidenceEn: string }> = [];
  const pushUnique = (id: PhysicalSubstrateId, evidenceZh: string, evidenceEn: string) => {
    if (!found.some((x) => x.id === id)) {
      found.push({ id, evidenceZh, evidenceEn });
    }
  };

  const allNodesArr = Array.from(allNodes.values());
  const allUnits = new Set(
    allNodesArr
      .filter((n) => n.kind !== 'qualitative')
      .map((n) => (n.unit ?? '').toLowerCase()),
  );
  const allIdsAndLabels = allNodesArr.map((n) => `${n.id} ${n.label}`).join(' ').toLowerCase();
  const s3Unit = scene.s3_peer_arena.metric_ruler_unit;

  // Orbital payload / launch cadence
  if (
    meta.archetype === 'aerospace_and_ai_infra' ||
    s3Unit === 'm' ||
    allIdsAndLabels.includes('launch') ||
    allIdsAndLabels.includes('booster')
  ) {
    pushUnique(
      'kg_orbital_payload',
      `S3 米制立面 (${scene.s3_peer_arena.peers.length} 型载具) + 助推器机队周转与复用摊销节点`,
      `S3 1:1 metric elevation (${scene.s3_peer_arena.peers.length} vehicles) + booster turnaround & reuse amortization nodes`,
    );
  }

  // Retail footprint / store density
  if (
    meta.archetype === 'franchise_supply_chain_retail' ||
    (s3Unit === 'sqm' && (allIdsAndLabels.includes('store') || allIdsAndLabels.includes('cup')))
  ) {
    pushUnique(
      'sqm_retail_footprint',
      `S3 1:1 平方米店型 (${scene.s3_peer_arena.peers.length} 强) + 单店日出杯与滞后回本飞轮`,
      `S3 1:1 sqm store formats (${scene.s3_peer_arena.peers.length} peers) + daily cup throughput & lagged payback flywheel`,
    );
  }

  // Liquid compute MW / GW
  if (
    allUnits.has('gw') ||
    allUnits.has('mw') ||
    allIdsAndLabels.includes('_mw') ||
    allIdsAndLabels.includes('_gw') ||
    scene.s1_market_space.template_id === 'compute_grid_topology_3d'
  ) {
    pushUnique(
      'mw_liquid_compute',
      `模型含 MW/GW 智算装机驱动与 GPU vintage() 折旧池 (${model.accounting.asset_classes.length} 资产池)`,
      `Model binds MW/GW compute power drivers & GPU vintage() depreciation pools (${model.accounting.asset_classes.length} pools)`,
    );
  }

  // Token inference unit economics
  if (allIdsAndLabels.includes('token') || allIdsAndLabels.includes('maas')) {
    pushUnique(
      'million_inference_tokens',
      'S6 单点模型显式将集群电费与芯片折旧换算为百万 Token 单位推理成本',
      'S6 unit model explicitly converts cluster power & silicon D&A into cost per million inference tokens',
    );
  }

  // Cleared GMV / Take-Rate gate (digital two-sided marketplaces & clearing, excluding pure brick-and-mortar retail GMV)
  if (
    meta.archetype === 'platform_marketplace' ||
    allIdsAndLabels.includes('take_rate') ||
    allIdsAndLabels.includes('cmr') ||
    (meta.archetype !== 'franchise_supply_chain_retail' &&
      (allIdsAndLabels.includes('gmv') ||
        meta.off_statement_metrics.some((m) => m.id.toLowerCase().includes('gmv'))))
  ) {
    pushUnique(
      'hundred_ccy_cleared_gmv',
      'S4 虚线框严格隔离表外 GMV，经货币化率/采购占比闸门传导至表内 GAAP 营收',
      'S4 dashed border quarantines off-statement GMV, passing through Take-Rate / purchase-ratio gate into GAAP revenue',
    );
  }

  // Enterprise seat / subscriber cohort
  if (
    allIdsAndLabels.includes('subscriber') ||
    allIdsAndLabels.includes('arpu') ||
    allIdsAndLabels.includes('seat') ||
    allIdsAndLabels.includes('nrr')
  ) {
    pushUnique(
      'enterprise_seat_cohort',
      '活跃订阅用户/席位存量 × ARPU 月度经常性营收驱动链路',
      'Active subscriber/seat stock × monthly ARPU recurring revenue conversion chain',
    );
  }

  // Cold-chain / fulfillment logistics
  if (
    allIdsAndLabels.includes('cold_chain') ||
    allIdsAndLabels.includes('fulfillment') ||
    allIdsAndLabels.includes('logistics') ||
    allIdsAndLabels.includes('cainiao')
  ) {
    pushUnique(
      'fulfillment_parcel_flow',
      '自控仓配与冷链/履约资产池截留外部物流加价并支撑高密度网络',
      'Owned warehouse/cold-chain fulfillment asset pools capturing 3PL markup across dense delivery networks',
    );
  }

  if (found.length === 0) {
    pushUnique(
      'enterprise_seat_cohort',
      '通过标准化叶子物理驱动与三表存量滚动锚定商业守恒约束',
      'Anchored via leaf physical/contractual drivers and 3-statement stock-flow conservation',
    );
  }

  const hasAtoms = found.some((s) => PHYSICAL_SUBSTRATE_CATALOG[s.id].medium === 'atoms');
  const hasBits = found.some((s) => PHYSICAL_SUBSTRATE_CATALOG[s.id].medium === 'bits');
  const hasHybrid = found.some((s) => PHYSICAL_SUBSTRATE_CATALOG[s.id].medium === 'hybrid_atoms_bits');

  let medium: BusinessMedium;
  if (hasHybrid || (hasAtoms && hasBits)) {
    medium = 'hybrid_atoms_bits';
  } else if (hasBits) {
    medium = 'bits';
  } else {
    medium = 'atoms';
  }

  return { medium, substrates: found };
}

export function deriveCompanyMethodologyBlueprint(
  compiledPack: CompiledCompanyPack,
  lang: MethodologyLang = 'zh',
): CompanyMethodologyBlueprint {
  const { meta, model, scene } = compiledPack.pack;
  const { medium, substrates } = detectPackSubstratesAndMedium(compiledPack);

  const mediumLabels: Record<BusinessMedium, BilingualText> = {
    atoms: {
      zh: '原子实体型 (Atoms — 物理产能与履约网络主导)',
      en: 'Atoms-Dominant (Physical Capacity & Fulfillment Network)',
    },
    bits: {
      zh: '比特软件型 (Bits — 算力/清分/席位合约流主导)',
      en: 'Bits-Dominant (Compute, Clearing & Contractual Cohort Flows)',
    },
    hybrid_atoms_bits: {
      zh: '原子×比特混合型 (Hybrid Atoms + Bits — 重资产底座 × 软件/平台变现)',
      en: 'Hybrid Atoms × Bits (Physical Infrastructure Substrate × Software/Platform Monetization)',
    },
  };

  // Law 1
  const law1Substrates = substrates.map((s) => {
    const spec = PHYSICAL_SUBSTRATE_CATALOG[s.id];
    return {
      id: s.id,
      label: pickText(spec.label, lang),
      conservationLaw: pickText(spec.conservationLaw, lang),
      evidenceFound: lang === 'en' ? s.evidenceEn : s.evidenceZh,
    };
  });

  // Law 2: Powers-of-Ten Scale Ladder introspected directly from live CompiledCompanyPack
  const capsules = scene.s6_unit_economics.capsules;
  const s6AtomicItems = capsules.map((cap) => {
    const partNames = cap.parts.map((p) => p.label).join(' + ');
    return lang === 'en'
      ? `${cap.title} (${cap.parts.length} layers: ${partNames})`
      : `${cap.title}（${cap.parts.length} 层切片：${partNames}）`;
  });

  const unitNodes = model.unit.nodes.slice(0, 4).map((n) => `${n.label} [${n.id}]`);
  const s2Margin = scene.s2_value_chain.margin_capture_comparison;
  const cellularItems = [
    ...unitNodes,
    lang === 'en'
      ? `S2 Margin Capture: ${s2Margin.title} (DSL: ${s2Margin.integrated_cost_dsl_expression})`
      : `S2 价值截留对比：${s2Margin.title}（耦合表达式 ${s2Margin.integrated_cost_dsl_expression}）`,
    lang === 'en'
      ? `S3 1:1 Peer Arena: ${scene.s3_peer_arena.peers.length} peers on '${scene.s3_peer_arena.metric_ruler_unit}' metric ruler`
      : `S3 1:1 同业比例尺：${scene.s3_peer_arena.peers.length} 强实体，标尺量纲 ${scene.s3_peer_arena.metric_ruler_unit}`,
  ];

  const laggedEdges = compiledPack.ir.edges.filter((e) => e.kind === 'lagged');
  const assetClassItems = model.accounting.asset_classes.map((ac) =>
    lang === 'en'
      ? `${ac.label}: vintage(${ac.capex_node_id}, ${ac.useful_life_node_id}, span=${ac.max_span}) -> ${ac.da_node_id}`
      : `${ac.label}：vintage(${ac.capex_node_id}, ${ac.useful_life_node_id}, 跨度=${ac.max_span}) → ${ac.da_node_id}`,
  );
  if (laggedEdges.length > 0) {
    const sampleLags = laggedEdges
      .slice(0, 3)
      .map((e) => `${e.source} -> ${e.target}`)
      .join(', ');
    assetClassItems.push(
      lang === 'en'
        ? `Lag-feedback links (${laggedEdges.length} total, zero contemporaneous cycle): ${sampleLags}`
        : `显式跨期 lag() 反馈回路（共 ${laggedEdges.length} 条，零同期代数环）：${sampleLags}`,
    );
  }

  const offStmtItems = meta.off_statement_metrics.map((m) =>
    lang === 'en'
      ? `Off-Statement Isolated: ${m.label} (${m.id})`
      : `表外虚线隔离指标：${m.label} (${m.id})`,
  );
  const s4Items = [
    lang === 'en'
      ? `Profile: ${meta.accounting_profile} · Mode: ${model.accounting.profit_waterfall_mode} · ${model.accounting.segments.length} segments`
      : `准则档案：${meta.accounting_profile} · 瀑布口径：${model.accounting.profit_waterfall_mode} · ${model.accounting.segments.length} 个分部`,
    ...(model.accounting.eliminations.intersegment_revenue_elim_node_id
      ? [
          lang === 'en'
            ? `Intersegment Elimination: ${model.accounting.eliminations.intersegment_revenue_elim_node_id}`
            : `分部间内部抵消节点：${model.accounting.eliminations.intersegment_revenue_elim_node_id}`,
        ]
      : []),
    ...offStmtItems,
  ];

  const s1FunnelItems = scene.s1_market_space.funnel_stages.map((st) =>
    lang === 'en'
      ? `[${st.tier}] ${st.label} — Bottleneck: ${st.physical_bottleneck_note}`
      : `[${st.tier}] ${st.label} — 物理瓶颈：${st.physical_bottleneck_note}`,
  );

  const law2ScaleLadder: ScaleRungBlueprint[] = [
    {
      scaleOrder: '10^0',
      layerId: 'S6',
      title:
        lang === 'en'
          ? '10^0 Atomic Economic Unit (S6 Layered Cutaway)'
          : '10⁰ 最小经济原子（S6 一镜爆炸切片）',
      summary:
        lang === 'en'
          ? `${capsules.length} exploded unit capsules binding ${capsules.reduce((acc, c) => acc + c.parts.length, 0)} physical/value parts directly to the live AST engine.`
          : `共 ${capsules.length} 组单点爆炸胶囊，将 ${capsules.reduce((acc, c) => acc + c.parts.length, 0)} 个物理构件或价值切片直接绑定至实时公式引擎。`,
      extractedItems: s6AtomicItems,
    },
    {
      scaleOrder: '10^5',
      layerId: 'S2',
      title:
        lang === 'en'
          ? '10^5 Cellular Unit, Margin Capture & 1:1 Benchmark (S6/S2/S3)'
          : '10⁵ 单体盈利细胞、价值截留与 1:1 对照（S6/S2/S3）',
      summary:
        lang === 'en'
          ? `${model.unit.nodes.length} unit-economics formulas quantifying payback, vertical margin capture, and 1:1 peer structural advantage.`
          : `${model.unit.nodes.length} 个单点经济公式，精确量化回本周期、垂直整合降本与 1:1 同业结构差。`,
      extractedItems: cellularItems,
    },
    {
      scaleOrder: '10^8',
      layerId: 'S5',
      title:
        lang === 'en'
          ? '10^8 Multi-Vintage Stock Pools & Lagged Flywheels (S5)'
          : '10⁸ 多批次存量折旧/留存池与滞后飞轮（S5）',
      summary:
        lang === 'en'
          ? `${model.accounting.asset_classes.length} unified vintage() asset pools + ${laggedEdges.length} explicit lag() temporal feedback links + ${scene.s5_scaling_bridge.drilldown_hotspots.length} S6 drilldown stations.`
          : `${model.accounting.asset_classes.length} 个统一 vintage() 折旧池 + ${laggedEdges.length} 条跨期 lag() 反馈链 + ${scene.s5_scaling_bridge.drilldown_hotspots.length} 处 S6 蓝图钻取工位。`,
      extractedItems: assetClassItems,
    },
    {
      scaleOrder: 'S4',
      layerId: 'S4',
      title:
        lang === 'en'
          ? 'S4 Statutory GAAP Boundary vs. Off-Statement Isolation'
          : 'S4 法定三表守恒边界与表外指标隔离',
      summary:
        lang === 'en'
          ? `Dual-slot balanced Sankey (${meta.accounting_profile}) with ${meta.off_statement_metrics.length} off-statement metric(s) strictly quarantined outside GAAP.`
          : `盈亏双槽零断裂桑基（${meta.accounting_profile}），${meta.off_statement_metrics.length} 项非财报口径指标严格隔离于虚线框外。`,
      extractedItems: s4Items,
    },
    {
      scaleOrder: '10^11',
      layerId: 'S1',
      title:
        lang === 'en'
          ? '10^11 Five-Axis De-Watered Market Envelope (S1)'
          : '10¹¹ 五轴去水分市场容量包络（S1）',
      summary:
        lang === 'en'
          ? `5-axis boundary (${scene.s1_market_space.five_axis_boundary.unit_basis}) squeezing narrative TAM down to live DSL-coupled SOM.`
          : `五轴显式边界（${scene.s1_market_space.five_axis_boundary.unit_basis}），逐级挤出叙事水分至实时耦合 SOM。`,
      extractedItems: s1FunnelItems,
    },
  ];

  // Law 3: Active pack mapped onto the 6 Composable Spatial Mechanisms
  const activeTemplateByMechanism: Record<SpatialMechanismId, { tpl: string; zh: string; en: string }> = {
    capacity_envelope_gauge: {
      tpl: scene.s1_market_space.template_id,
      zh: `采用 ${scene.s1_market_space.template_id}，绑定 ${scene.s1_market_space.visual_bindings.length} 个实时容量游标与 ${scene.s1_market_space.funnel_stages.length} 阶去水分漏斗。`,
      en: `Uses ${scene.s1_market_space.template_id} with ${scene.s1_market_space.visual_bindings.length} live capacity verniers & ${scene.s1_market_space.funnel_stages.length}-stage de-watering funnel.`,
    },
    flow_conduit_and_take_rate_gate: {
      tpl: scene.s2_value_chain.template_id,
      zh: `连接 ${scene.s2_value_chain.entities.length} 家实名上下游实体与 ${scene.s2_value_chain.edges.length} 条双轴置信度流管，对照外包基准 vs 整合成本。`,
      en: `Connects ${scene.s2_value_chain.entities.length} named entities across ${scene.s2_value_chain.edges.length} dual-axis confidence conduits with margin-capture benchmark.`,
    },
    proportional_apparatus_benchmark: {
      tpl: scene.s3_peer_arena.template_id,
      zh: `按 1:1 标尺 (${scene.s3_peer_arena.metric_ruler_unit}) 同框呈现 ${scene.s3_peer_arena.peers.length} 强机构，颜色 + 45° 斜纹双编码效率与反例。`,
      en: `Renders ${scene.s3_peer_arena.peers.length} peers on a 1:1 '${scene.s3_peer_arena.metric_ruler_unit}' metric ruler with color + 45° hatched inefficiency counter-examples.`,
    },
    balanced_conservation_ledger: {
      tpl: scene.s4_company_ledger.template_id,
      zh: `确定性毛额流向守恒桑基（${model.accounting.segments.length} 分部，${scene.s4_company_ledger.supports_carveout_toggle ? '支持核心剥离切换' : '全口径合并'}，${meta.off_statement_metrics.length} 项表外隔离）。`,
      en: `Deterministic gross-flow conservation Sankey (${model.accounting.segments.length} segments, ${scene.s4_company_ledger.supports_carveout_toggle ? 'carveout toggle enabled' : 'consolidated view'}, ${meta.off_statement_metrics.length} off-BS isolated).`,
    },
    vintage_cohort_flywheel_rig: {
      tpl: scene.s5_scaling_bridge.template_id,
      zh: `${model.accounting.asset_classes.length} 个统一 vintage() 折旧池 + ${laggedEdges.length} 条 lag() 反馈回路，支持 ${scene.s5_scaling_bridge.drilldown_hotspots.length} 个 450ms Blueprint Morph 钻取点。`,
      en: `${model.accounting.asset_classes.length} unified vintage() pools + ${laggedEdges.length} lag() loops with ${scene.s5_scaling_bridge.drilldown_hotspots.length} 450ms Blueprint Morph drilldown rigs.`,
    },
    layered_cutaway_stack: {
      tpl: scene.s6_unit_economics.template_id,
      zh: `${capsules.length} 组一镜 100% 爆炸 2.5D 切片，每组含 >=3 配准关键点，支持 0%→100% 无级拉爆与 BOM 实时联动。`,
      en: `${capsules.length} one-shot 100% exploded 2.5D stacks (>=3 registration keypoints each) with continuous 0%→100% slider & live BOM ledger.`,
    },
  };

  const law3MechanismBindings: MechanismBindingBlueprint[] = SPATIAL_MECHANISM_TAXONOMY.map((mech) => {
    const active = activeTemplateByMechanism[mech.id];
    return {
      mechanismId: mech.id,
      layerId: mech.defaultLayer,
      title: pickText(mech.title, lang),
      activeTemplateId: active.tpl,
      liveMappingSummary: lang === 'en' ? active.en : active.zh,
      recommendedPrimitives: mech.recommendedPrimitives,
    };
  });

  // Law 4: Leaf-Valve -> 3-Statement -> Joint Valuation Causal Closure Audit
  const driverIdSet = new Set(model.drivers.drivers.map((d) => d.id));
  const valves = model.drivers.valves;
  const allValvesBindLeafDrivers = valves.every((v) => driverIdSet.has(v.target_driver_id));
  const valveSemanticsBreakdown = {
    ramp_target: valves.filter((v) => v.semantics.kind === 'ramp_target').length,
    run_rate_level: valves.filter((v) => v.semantics.kind === 'run_rate_level').length,
    event_timing: valves.filter((v) => v.semantics.kind === 'event_timing').length,
  };

  const bridgeEntries = Object.values(model.accounting.bridge_items);
  const bridgeItemsWithMultiStatementLinks = bridgeEntries.filter(
    (b) =>
      b.links.income_statement.length +
        b.links.balance_sheet.length +
        b.links.cash_flow_statement.length >=
      2,
  ).length;

  const cartesianJointStates = model.valuation.strategic_factors.reduce(
    (prod, f) => prod * f.outcomes.length,
    1,
  );
  const fx = model.valuation.fx_conversion;

  const law4CausalClosure: CausalClosureAuditSummary = {
    leafDriverCount: model.drivers.drivers.length,
    valveCount: valves.length,
    allValvesBindLeafDrivers,
    valveSemanticsBreakdown,
    constraintCount: model.drivers.constraints.length,
    constraintLabels: model.drivers.constraints.map((c) => c.label),
    qualitativeRiskCount: model.drivers.qualitative_nodes.length,
    bridgeItemCount: bridgeEntries.length,
    bridgeItemsWithMultiStatementLinks,
    segmentSotpCount: model.valuation.segments_sotp.length,
    evBridgeSlotCount: model.valuation.ev_to_equity_bridge.length,
    hasFxBridge: Boolean(fx),
    fxPairLabel: fx ? `${fx.source_currency}→${fx.target_currency}` : null,
    strategicFactorCount: model.valuation.strategic_factors.length,
    cartesianJointStates,
    accountingProfile: meta.accounting_profile,
    cashIsUniquePlug: true,
  };

  return {
    slug: meta.slug,
    companyName: lang === 'en' ? meta.company_name_en : meta.company_name,
    archetype: meta.archetype,
    lang,
    businessMedium: medium,
    businessMediumLabel: pickText(mediumLabels[medium], lang),
    law1Substrates,
    law2ScaleLadder,
    law3MechanismBindings,
    law4CausalClosure,
  };
}
