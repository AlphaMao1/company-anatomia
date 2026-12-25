import { z } from 'zod';
import {
  S2FacilityArchetype,
  SupplyChainEntityNodeSchema,
} from '../../../../src/schema/scene.js';

export type SupplyChainEntityNode = z.infer<typeof SupplyChainEntityNodeSchema>;

/**
 * Generalizable Pack-Driven FT Visual Journalism Architectural Archetype Taxonomy (A-01, B-02):
 * 1. Primary path: strictly reads typed `entity.facility_archetype` from `scene.json` (zero company-ID lock-in!).
 * 2. Fallback path (for unseen Company #3 packs omitting `facility_archetype`): deterministic
 *    stage + domain-category keyword classification + cyclic industrial archetype assignment.
 */
export type S2ArchitecturalArchetypeId = S2FacilityArchetype;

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
  // 1. Explicit typed Pack declaration ALWAYS wins (A-01 zero ID hardcoding!)
  if (entity.facility_archetype) {
    return entity.facility_archetype;
  }

  // 2. Domain-category fallback (strictly generic industry vocabulary, zero company-ID locks)
  const corpus = `${entity.role_summary} ${entity.contract_or_share_detail}`.toLowerCase();

  if (entity.stage === 'midstream_core') {
    if (/冷链|物流|仓网|仓储|配送|fulfillment|warehouse|logistics/.test(corpus)) {
      return 'cold_chain_logistics_hub';
    }
    if (/火箭|箭体|整星|航天|发射场|整车|aircraft|launch|aerospace/.test(corpus)) {
      return 'aerospace_megabay_campus';
    }
    if (/糖浆|果酱|饮品|茶叶|奶浆|食品|烘焙|制药|beverage|food/.test(corpus)) {
      return 'smart_beverage_megafactory';
    }
    if (/超算|算力|数据中心|datacenter|compute/.test(corpus)) {
      return 'ai_supercompute_datacenter_1gw';
    }
    if (/芯片|晶圆|fab|foundry|半导体|semiconductor/.test(corpus)) {
      return 'semiconductor_cleanroom_fab';
    }
    return MIDSTREAM_FALLBACK_CYCLE[indexInStage % MIDSTREAM_FALLBACK_CYCLE.length]!;
  }

  if (entity.stage === 'upstream') {
    if (/鲜果|原叶|生牛乳|蔗糖|农产|产区|果园|orchard|farm|agri/.test(corpus)) {
      return 'agri_orchard_washing_pavilion';
    }
    if (/芯片|半导体|晶圆|射频前端|光刻|bicmos|wafer|asic|hbm/.test(corpus)) {
      return 'semiconductor_cleanroom_fab';
    }
    if (/碳纤维|复材|预浸料|整流罩|composite|autoclave/.test(corpus)) {
      return 'composite_autoclave_plant';
    }
    if (/合金|钢材|冶金|精炼|矿|smelt|alloy|metallurg/.test(corpus)) {
      return 'metallurgic_foundry_tankfarm';
    }
    if (/隔热|高硅氧|纤维|防热|陶瓷|kiln|thermal/.test(corpus)) {
      return 'chemical_fiber_kiln_plant';
    }
    if (/天线|微波|雷达|光学|激光|antenna|radome/.test(corpus)) {
      return 'rf_antenna_anechoic_lab';
    }
    if (/连接器|收银|硬件|电子|数字化|模组|传感器|connector|pos/.test(corpus)) {
      return 'precision_electronics_smt';
    }
    return UPSTREAM_FALLBACK_CYCLE[indexInStage % UPSTREAM_FALLBACK_CYCLE.length]!;
  }

  // Downstream customer / distribution / monetization archetypes
  if (/大模型|超算|算力|云租户|cloud|datacenter|数据中心/.test(corpus)) {
    return 'ai_supercompute_datacenter_1gw';
  }
  if (/载人航天|登月|国防|主权|专网|defense|command/.test(corpus)) {
    return 'launch_command_tracking_complex';
  }
  if (/客机|海事|运营商|mno|航空|宽带|直连|aviation|telco/.test(corpus)) {
    return 'global_gateway_aviation_terminal';
  }
  if (/咖啡|鲜啤|第二增长|taproom|coffee/.test(corpus)) {
    return 'dual_brand_coffee_taproom_pavilion';
  }
  if (/加盟|门店|零售|终端|store|franchise/.test(corpus)) {
    return 'franchise_streetfront_pavilion';
  }

  return DOWNSTREAM_FALLBACK_CYCLE[indexInStage % DOWNSTREAM_FALLBACK_CYCLE.length]!;
}
