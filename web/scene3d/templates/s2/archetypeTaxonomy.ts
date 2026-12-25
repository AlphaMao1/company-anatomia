import { z } from 'zod';
import { SupplyChainEntityNodeSchema } from '../../../../src/schema/scene.js';

export type SupplyChainEntityNode = z.infer<typeof SupplyChainEntityNodeSchema>;

/**
 * Generalizable Pack-Driven FT Visual Journalism Architectural Archetype Taxonomy (A-01, B-02):
 * Maps any company Pack's S2 supply-chain entity (`stage` + `anchor_slot_id` + `role_summary` + `name`)
 * into a multi-part isometric architectural cutaway complex WITHOUT requiring custom geometry in Pack JSON.
 * Supports SpaceX, Mixue, and any future Company #3 (Semiconductors, EV/Battery, Cloud/AI, Consumer/Retail, Bio/Pharma).
 */
export type S2ArchitecturalArchetypeId =
  | 'semiconductor_cleanroom_fab'
  | 'composite_autoclave_plant'
  | 'metallurgic_foundry_tankfarm'
  | 'precision_electronics_smt'
  | 'chemical_fiber_kiln_plant'
  | 'rf_antenna_anechoic_lab'
  | 'agri_orchard_washing_pavilion'
  | 'aerospace_megabay_campus'
  | 'smart_beverage_megafactory'
  | 'cold_chain_logistics_hub'
  | 'launch_command_tracking_complex'
  | 'ai_supercompute_datacenter_1gw'
  | 'global_gateway_aviation_terminal'
  | 'franchise_streetfront_pavilion'
  | 'dual_brand_coffee_taproom_pavilion';

const UPSTREAM_FALLBACK_CYCLE: readonly S2ArchitecturalArchetypeId[] = [
  'semiconductor_cleanroom_fab',
  'metallurgic_foundry_tankfarm',
  'precision_electronics_smt',
  'composite_autoclave_plant',
  'chemical_fiber_kiln_plant',
  'rf_antenna_anechoic_lab',
];

const MIDSTREAM_FALLBACK_CYCLE: readonly S2ArchitecturalArchetypeId[] = [
  'smart_beverage_megafactory',
  'cold_chain_logistics_hub',
];

const DOWNSTREAM_FALLBACK_CYCLE: readonly S2ArchitecturalArchetypeId[] = [
  'ai_supercompute_datacenter_1gw',
  'franchise_streetfront_pavilion',
  'global_gateway_aviation_terminal',
];

export function resolveEntityArchetype(
  entity: SupplyChainEntityNode,
  indexInStage: number,
): S2ArchitecturalArchetypeId {
  const corpus = `${entity.anchor_slot_id} ${entity.name} ${entity.role_summary} ${entity.contract_or_share_detail}`.toLowerCase();

  if (entity.stage === 'midstream_core') {
    if (
      /cold_chain|冷链|物流|仓网|仓储|配送|fulfillment|warehouse|shangdao|上岛/.test(corpus)
    ) {
      return 'cold_chain_logistics_hub';
    }
    if (
      /spacex|starbase|hawthorne|火箭|星舰|箭体|整星|航天|megabay|发射场|整车|ev_plant|aircraft/.test(
        corpus,
      )
    ) {
      return 'aerospace_megabay_campus';
    }
    if (
      /daka|大咖|糖浆|果酱|饮品|茶叶|奶浆|食品|基地|烘焙|制药|factory|beverage/.test(
        corpus,
      )
    ) {
      return 'smart_beverage_megafactory';
    }
    if (/ai|gpu|超算|算力|云|datacenter|数据中心/.test(corpus)) {
      return 'ai_supercompute_datacenter_1gw';
    }
    if (/芯片|晶圆|fab|foundry|半导体/.test(corpus)) {
      return 'semiconductor_cleanroom_fab';
    }
    return MIDSTREAM_FALLBACK_CYCLE[indexInStage % MIDSTREAM_FALLBACK_CYCLE.length]!;
  }

  if (entity.stage === 'upstream') {
    if (
      /agri|农|柠檬|百香果|椰|蔗糖|鲜果|原叶|茶|咖啡豆|生牛乳|果园|产区|orchard|farm/.test(
        corpus,
      )
    ) {
      return 'agri_orchard_washing_pavilion';
    }
    if (
      /silicon|rf|bicmos|stmicro|芯片|半导体|晶圆|射频前端|光刻|wafer|asic|hbm/.test(
        corpus,
      )
    ) {
      return 'semiconductor_cleanroom_fab';
    }
    if (/carbon|composite|hexcel|碳纤维|复材|预浸料|结构件|整流罩/.test(corpus)) {
      return 'composite_autoclave_plant';
    }
    if (
      /superalloy|alloy|seah|钢|合金|冶金|特种|锂|矿|精炼|smelt|chemical_raw/.test(
        corpus,
      )
    ) {
      return 'metallurgic_foundry_tankfarm';
    }
    if (
      /thermal|zaisheng|隔热|高硅氧|纤维|防热|陶瓷|材料|正极|隔膜|kiln/.test(corpus)
    ) {
      return 'chemical_fiber_kiln_plant';
    }
    if (/antenna|tongyu|天线|微波|macrowifi|光学|激光|radome|雷达/.test(corpus)) {
      return 'rf_antenna_anechoic_lab';
    }
    if (
      /connector|iot|pos|newcapec|sunway|连接器|收银|硬件|电子|数字化|模组|传感器/.test(
        corpus,
      )
    ) {
      return 'precision_electronics_smt';
    }
    return UPSTREAM_FALLBACK_CYCLE[indexInStage % UPSTREAM_FALLBACK_CYCLE.length]!;
  }

  // Downstream customer / distribution / monetization archetypes
  if (
    /ai_customer|anthropic|大模型|超算|算力|colossus|云租户|cloud|datacenter|数据中心/.test(
      corpus,
    )
  ) {
    return 'ai_supercompute_datacenter_1gw';
  }
  if (
    /gov|defense|nasa|ussf|太空军|星盾|starshield|国防|主权|登月/.test(corpus)
  ) {
    return 'launch_command_tracking_complex';
  }
  if (
    /telco|aviation|t-mobile|airline|美联航|客机|海事|运营商|mno|直连|164/.test(
      corpus,
    )
  ) {
    return 'global_gateway_aviation_terminal';
  }
  if (/multi_brand|幸运咖|福鹿|鲜啤|现磨咖啡|第二增长/.test(corpus)) {
    return 'dual_brand_coffee_taproom_pavilion';
  }
  if (/franchise|加盟|门店|零售|终端|store|茶饮|商超/.test(corpus)) {
    return 'franchise_streetfront_pavilion';
  }

  return DOWNSTREAM_FALLBACK_CYCLE[indexInStage % DOWNSTREAM_FALLBACK_CYCLE.length]!;
}
