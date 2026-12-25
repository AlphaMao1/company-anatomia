#!/usr/bin/env python3
"""Deterministic Company Anatomia v2.2 Pack Scaffolder.

Generates a schema-valid, compiler-ready, zero-hardcoding starter Pack under
`<engine>/packs/<slug>/` (or `--out-dir`) plus a matching primary filing extract
template under `docs/primary_filings/` for all 5 industry archetypes.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
from pathlib import Path
from typing import Any

SLUG_RE = re.compile(r"^[a-z0-9-]+$")

CURRENCY_DEFAULTS: dict[str, dict[str, Any]] = {
    "USD": {
        "monetary_scale": 1_000_000_000,
        "monetary_label": "$B",
        "s6_cost_display_unit": "$M",
        "s6_unit_scale": 1_000_000,
        "default_exchange": "NASDAQ",
        "share_scale": 1_000_000_000,
        "unit_price_default": 16.0,
        "unit_price_min": 5.0,
        "unit_price_max": 48.0,
        "unit_cost_default": 9.2,
        "unit_cost_min": 3.0,
        "unit_cost_max": 28.0,
    },
    "CNY": {
        "monetary_scale": 100_000_000,
        "monetary_label": "亿元",
        "s6_cost_display_unit": "万元",
        "s6_unit_scale": 10_000,
        "default_exchange": "SSE",
        "share_scale": 100_000_000,
        "unit_price_default": 160.0,
        "unit_price_min": 50.0,
        "unit_price_max": 480.0,
        "unit_cost_default": 92.0,
        "unit_cost_min": 30.0,
        "unit_cost_max": 280.0,
    },
    "HKD": {
        "monetary_scale": 100_000_000,
        "monetary_label": "亿港元",
        "s6_cost_display_unit": "HK$M",
        "s6_unit_scale": 1_000_000,
        "default_exchange": "HKEX",
        "share_scale": 100_000_000,
        "unit_price_default": 1.6,
        "unit_price_min": 0.5,
        "unit_price_max": 4.8,
        "unit_cost_default": 0.92,
        "unit_cost_min": 0.3,
        "unit_cost_max": 2.8,
    },
}

ARCHETYPE_PRESETS: dict[str, dict[str, Any]] = {
    "aerospace-hardtech": {
        "meta_archetype": "aerospace_and_ai_infra",
        "subtitles": {
            "S1": "轨道与硬科技装备容量天花板",
            "S2": "特种材料·航电动力全栈供应链",
            "S3": "行业 4 强主力硬件 1:1 比例尺竞技",
            "S4": "核心装备与运营服务双引擎账本",
            "S5": "机队/产线周转与多资产折旧队列",
            "S6": "单件整机 BOM 与核心动力总成剖面",
            "VALUATION": "分部 SOTP + 衰减期 + 联合情景总台",
        },
        "s1_template": "orbital_globe_shells_3d",
        "s1_scale_label": "10^7 m 轨道与硬科技可服务空间壳层",
        "s1_terrain_zones": None,
        "s2_bands": {
            "upstream": "上游特种合金·复材与核心芯片",
            "midstream": "全栈垂直整合研发与总装中枢",
            "downstream": "下游主权客户与商业运营变现",
        },
        "s2_facilities": [
            ("semiconductor_cleanroom_fab", "上游射频与航电芯片商", "瑞士/美国"),
            ("composite_autoclave_plant", "上游航空复材预浸料商", "美国/日本"),
            ("metallurgic_foundry_tankfarm", "上游高温特种合金厂", "韩国/中国"),
            ("aerospace_megabay_campus", "全栈垂直整合总装中心", "主运营基地"),
            ("launch_command_tracking_complex", "下游主权与商业发射客户", "全球市场"),
            ("global_gateway_aviation_terminal", "下游高频通信与生态终端", "全球市场"),
        ],
        "s3_template": "metric_scale_lineup_1to1_3d",
        "s3_ruler_unit": "m",
        "s3_needs_cad": True,
        "s5_template": "fleet_turnaround_and_vintage_pool_3d",
        "s5_stations": [
            ("launch_catch_conveyor", "核心装备单发/整机剖面"),
            ("engine_test_cell", "核心动力总成单机剖面"),
        ],
        "s6_capsules": [
            (
                "cap_primary_system",
                "主力装备单件 2.5D 轴测爆炸剖面",
                "拆解复用结构件、核心总成与一次性耗材成本占比",
                [
                    ("part_booster_core", "可复用主结构与动力段", "rocket_stage1_booster", "reusable"),
                    ("part_interstage_ctrl", "级间控制与航电总线", "rocket_interstage_grid_fins", "reusable"),
                    ("part_upper_payload", "上段载荷与整流罩结构", "rocket_composite_fairing", "expendable"),
                ],
            ),
            (
                "cap_powertrain_unit",
                "核心动力/推进单机 2.5D 爆炸剖面",
                "拆解涡轮泵、燃烧室与喷管单台制造成本",
                [
                    ("part_turbopump_top", "双涡轮泵与高压阀组", "engine_dual_turbopumps", "reusable"),
                    ("part_chamber_mid", "再生冷却主燃烧室", "engine_regenerative_chamber", "reusable"),
                    ("part_nozzle_bot", "延伸喷管与隔热裙边", "engine_bell_nozzle", "reusable"),
                ],
            ),
        ],
        "core_seg_label": "核心装备与交付分部",
        "svc_seg_label": "高频运营与维保服务分部",
        "asset_pool_label": "总装产线与复用装备资产池",
    },
    "retail-franchise": {
        "meta_archetype": "franchise_supply_chain_retail",
        "subtitles": {
            "S1": "全国分线级商圈与海外开店容量天花板",
            "S2": "农产直采·中央工厂·冷链仓配护城河",
            "S3": "现制零售 4 强 1:1 标准店型竞技场",
            "S4": "B2B 供应链营收与表外终端流水隔离账本",
            "S5": "滞后回本开店飞轮与工厂冷链折旧队列",
            "S6": "标准加盟店账本与单品价值链分层剖面",
            "VALUATION": "供应链 SOTP + 衰减期 + 联合情景总台",
        },
        "s1_template": "city_tier_density_terrain_3d",
        "s1_scale_label": "10^6 m 全国高线·下沉县乡与海外门店网格",
        "s1_terrain_zones": [
            ("zone_tier12", "01 · TIER 1-2", "一二线高密商圈", "高流转快取店加密", "amber", "metro_towers"),
            ("zone_tier3", "02 · LOWER TIERS", "三线及县乡腹地", "冷链直配渗透护城河", "cobalt", "township_shophouses"),
            ("zone_overseas", "03 · OVERSEAS", "海外增量市场", "本地仓配第二曲线", "emerald", "overseas_archipelago"),
        ],
        "s2_bands": {
            "upstream": "上游农产直采与包装硬件",
            "midstream": "自建智能中央工厂与冷链仓网",
            "downstream": "全国加盟商与多品牌门店终端",
        },
        "s2_facilities": [
            ("agri_orchard_washing_pavilion", "上游核心原料直采产区", "主产区"),
            ("precision_electronics_smt", "上游智能收银与IoT硬件商", "国内制造"),
            ("chemical_fiber_kiln_plant", "上游食品级包材原料商", "国内制造"),
            ("smart_beverage_megafactory", "全资智能中央工厂基地", "核心基地"),
            ("cold_chain_logistics_hub", "自有数字化冷链物流中枢", "区域仓网"),
            ("franchise_streetfront_pavilion", "下游加盟商与终端门店网络", "全国与海外"),
        ],
        "s3_template": "compute_campus_arena_1to1_3d",
        "s3_ruler_unit": "sqm",
        "s3_needs_cad": False,
        "s3_arena_labels": {
            "ruler_badge_label": "平台架构 ㎡",
            "subject_model_heading": "本标的主力架构 / 模组",
            "ratio_kpi_heading": "自研全栈与轻资产比例",
            "negative_benchmark_badge": "重资产低毛利反例",
            "capacity_bar_label": "活跃生态规模",
            "unit_economics_bar_label": "单单元年化变现",
            "ratio_short_label": "全栈自研",
        },
        "s5_template": "city_tier_expansion_grid_3d",
        "s5_stations": [
            ("planetary_retail_flywheel", "标准加盟店单店账本剖面"),
            ("smart_syrup_megafactory", "核心单品价值链分层剖面"),
        ],
        "s6_capsules": [
            (
                "cap_store_unit",
                "标准加盟门店 2.5D 轴测爆炸剖面",
                "拆解门头硬装、总部设备包与冷链备货初始投入",
                [
                    ("part_store_awning", "标准化门头与快装硬装", "retail_storefront_awning", "capex"),
                    ("part_store_bar", "总部直供智能设备套装", "retail_fast_pickup_bar", "capex"),
                    ("part_store_cold", "首批冷链食材与后仓运营", "retail_cold_room_contrast", "recurring"),
                ],
            ),
            (
                "cap_single_item",
                "核心单品物理与价值链分层剖面",
                "拆解包材、核心原料与门店留存毛利切分",
                [
                    ("part_item_pack", "自产包材与封口耗材", "beverage_cup_lid_straw", "recurring"),
                    ("part_item_core", "中央工厂自产核心原料", "beverage_cup_fruit_core", "recurring"),
                    ("part_item_base", "冷链履约与门店毛利底座", "beverage_cup_base_value", "recurring"),
                ],
            ),
        ],
        "core_seg_label": "B2B 商品与设备供应链分部",
        "svc_seg_label": "加盟管理与数字化服务分部",
        "asset_pool_label": "智能中央工厂与冷链仓配资产池",
    },
    "ai-compute-maas": {
        "meta_archetype": "ai_foundation_and_cloud",
        "subtitles": {
            "S1": "全球算力电力装机与 Token 需求天花板",
            "S2": "芯片·HBM·液冷智算中心与 MaaS 全栈链",
            "S3": "AI 算力与大模型 4 强 1:1 设施标尺对比",
            "S4": "公有云 API 与私有化交付双引擎账本",
            "S5": "GPU 集群利用率与多批次算力折旧队列",
            "S6": "液冷智算集群与百万 Token 推理成本剖面",
            "VALUATION": "算力与模型 SOTP + 衰减期 + 联合情景总台",
        },
        "s1_template": "compute_grid_topology_3d",
        "s1_scale_label": "10^6 m 智算电力并网与推理负载拓扑",
        "s1_terrain_zones": [
            ("zone_core_ai_grid", "01 · AI COMPUTE", "主液冷智算枢纽", "高密 GPU 与绿电并网扩张", "amber", "metro_towers"),
            ("zone_region_infer", "02 · INFERENCE MESH", "区域推理与模型中枢", "政企 MaaS API 规模放量", "cobalt", "township_shophouses"),
            ("zone_edge_global", "03 · GLOBAL EDGE", "海外边缘算力节点", "跨境低时延节点布局", "emerald", "overseas_archipelago"),
        ],
        "s2_bands": {
            "upstream": "上游算力芯片·光模块与电力设备",
            "midstream": "液冷智算集群与基座模型中枢",
            "downstream": "下游 MaaS API 与企业私有化客户",
        },
        "s2_facilities": [
            ("semiconductor_cleanroom_fab", "上游 AI 加速芯片与 HBM 晶圆厂", "海外/国内"),
            ("precision_electronics_smt", "上游高速光模块与交换机厂商", "全球供应链"),
            ("metallurgic_foundry_tankfarm", "上游变电储能与液冷换热器厂", "区域电网"),
            ("ai_supercompute_datacenter_1gw", "自建/共管液冷智算与模型平台", "核心算力园区"),
            ("global_gateway_aviation_terminal", "下游公有云开发者与 Agent API", "全球开发者"),
            ("launch_command_tracking_complex", "下游政企与头部产业私有化大单", "重点行业客户"),
        ],
        "s3_template": "compute_campus_arena_1to1_3d",
        "s3_ruler_unit": "sqm",
        "s3_needs_cad": False,
        "s3_arena_labels": {
            "ruler_badge_label": "智算模组 ㎡",
            "subject_model_heading": "本标的主力架构 / 模组",
            "ratio_kpi_heading": "全栈自建与绿电液冷比",
            "negative_benchmark_badge": "重资产低毛利反例",
            "capacity_bar_label": "智算并网规模",
            "unit_economics_bar_label": "单单元年化产值",
            "ratio_short_label": "全栈自建",
        },
        "s5_template": "fleet_turnaround_and_vintage_pool_3d",
        "s5_stations": [
            ("liquid_ai_compute_hall", "智算液冷机柜集群剖面"),
            ("orbital_dispenser_rack", "百万 Token 推理单元剖面"),
        ],
        "s6_capsules": [
            (
                "cap_compute_cluster",
                "标准液冷智算中心模块 2.5D 爆炸剖面",
                "拆解变电储能、液冷 GPU 机柜与热管理运维单单位成本",
                [
                    ("part_power_substation", "变电与储能供电层", "datacenter_power_megapack", "capex"),
                    ("part_gpu_liquid_rack", "高密液冷加速计算集群", "datacenter_liquid_gpu_rack", "capex"),
                    ("part_thermal_network", "液冷换热与高速光互联网关", "datacenter_thermal_gateway", "recurring"),
                ],
            ),
            (
                "cap_token_unit",
                "单位推理/企业交付账本 2.5D 分层剖面",
                "拆解算力折旧、电费运维与交付工程成本",
                [
                    ("part_token_power", "推理电力与机房能耗", "datacenter_power_megapack", "recurring"),
                    ("part_token_silicon", "GPU 折旧摊销核心成本", "datacenter_liquid_gpu_rack", "capex"),
                    ("part_token_ops", "网关调度与企业服务留存", "datacenter_thermal_gateway", "recurring"),
                ],
            ),
        ],
        "core_seg_label": "MaaS 算力云与 API 分部",
        "svc_seg_label": "企业级私有化部署与定制分部",
        "asset_pool_label": "GPU 算力服务器与液冷机房资产池",
    },
    "heavy-manufacturing": {
        "meta_archetype": "heavy_manufacturing",
        "subtitles": {
            "S1": "全球产能渗透与终端需求容量天花板",
            "S2": "上游矿产材料·核心装备·超级工厂产业链",
            "S3": "全球重工制造 4 强 1:1 设施标尺对比",
            "S4": "核心制造交付与后市场维保双引擎账本",
            "S5": "产能爬坡稼动率与重资产产线折旧队列",
            "S6": "核心装备 BOM 拆解与超级产线回本剖面",
            "VALUATION": "制造周期 SOTP + 衰减期 + 联合情景总台",
        },
        "s1_template": "compute_grid_topology_3d",
        "s1_scale_label": "10^6 m 全球产能基地与区域需求网格",
        "s1_terrain_zones": None,
        "s2_bands": {
            "upstream": "上游矿产精炼·化工材料与精密部件",
            "midstream": "规模化超级工厂垂直制造中枢",
            "downstream": "下游整机 OEM 与全球工业客户",
        },
        "s2_facilities": [
            ("metallurgic_foundry_tankfarm", "上游关键金属与精炼材料商", "资源产区"),
            ("chemical_fiber_kiln_plant", "上游隔膜/正极/特种窑炉材料商", "国内/海外"),
            ("precision_electronics_smt", "上游控制系统与功率电子器件商", "全球供应链"),
            ("aerospace_megabay_campus", "规模化超级工厂垂直总装基地", "核心工业园"),
            ("cold_chain_logistics_hub", "全球区域仓储与港口交付枢纽", "全球干线"),
            ("global_gateway_aviation_terminal", "下游头部整机厂与能源客户", "全球客户"),
        ],
        "s3_template": "metric_scale_lineup_1to1_3d",
        "s3_ruler_unit": "m",
        "s3_needs_cad": True,
        "s5_template": "fleet_turnaround_and_vintage_pool_3d",
        "s5_stations": [
            ("launch_catch_conveyor", "单件核心装备 BOM 剖面"),
            ("liquid_ai_compute_hall", "单条超级产线投资回本剖面"),
        ],
        "s6_capsules": [
            (
                "cap_product_bom",
                "核心制造单件总成 2.5D 轴测爆炸剖面",
                "拆解核心原材料、精密机电模块与结构封装成本",
                [
                    ("part_bom_material", "核心主材与电化学/合金模块", "generic_machined_assembly", "recurring"),
                    ("part_bom_control", "精密电控与传感总成", "datacenter_liquid_gpu_rack", "recurring"),
                    ("part_bom_housing", "高强结构封装与热管理壳体", "datacenter_thermal_gateway", "capex"),
                ],
            ),
            (
                "cap_factory_line",
                "标准超级产线单元 2.5D 投资剖面",
                "拆解厂房基建、自动化主设备与良率爬坡折旧",
                [
                    ("part_line_power", "厂房公用工程与供电设施", "datacenter_power_megapack", "capex"),
                    ("part_line_equip", "高精度核心自动化产线设备", "generic_machined_assembly", "capex"),
                    ("part_line_qa", "在线检测与仓储物流接口", "datacenter_thermal_gateway", "recurring"),
                ],
            ),
        ],
        "core_seg_label": "核心制造产品交付分部",
        "svc_seg_label": "售后维保·备件与回收服务分部",
        "asset_pool_label": "超级工厂自动化产线与厂房资产池",
    },
    "saas-marketplace": {
        "meta_archetype": "platform_marketplace",
        "subtitles": {
            "S1": "核心商户/企业席位渗透与交易规模天花板",
            "S2": "云底座·支付履约·双边生态全链路图谱",
            "S3": "行业平台 4 强 1:1 生态模块对比",
            "S4": "交易佣金/订阅营收与表外 GMV 隔离账本",
            "S5": "NRR 留存扩张飞轮与云设施折旧队列",
            "S6": "单客户 LTV/CAC 与单笔订单分账剖面",
            "VALUATION": "平台 SOTP + 衰减期 + 联合情景总台",
        },
        "s1_template": "city_tier_density_terrain_3d",
        "s1_scale_label": "10^6 m 核心商户群体与区域生态渗透矩阵",
        "s1_terrain_zones": [
            ("zone_enterprise", "01 · ENTERPRISE", "头部大客户矩阵", "高客单多模块增购", "amber", "metro_towers"),
            ("zone_smb", "02 · CORE SMB", "腰部中小商户盘", "标准化自助订阅复购", "cobalt", "township_shophouses"),
            ("zone_intl", "03 · GLOBAL", "跨境与海外生态", "多币种本地支付拓展", "emerald", "overseas_archipelago"),
        ],
        "s2_bands": {
            "upstream": "上游公有云·支付清算与流量入口",
            "midstream": "核心交易撮合与 SaaS 平台中枢",
            "downstream": "下游入驻商户与终端消费买方",
        },
        "s2_facilities": [
            ("ai_supercompute_datacenter_1gw", "上游公有云与弹性算力基础设施", "全球云区"),
            ("precision_electronics_smt", "上游支付清算与风控网关接口", "金融通道"),
            ("rf_antenna_anechoic_lab", "上游移动终端与流量分发入口", "应用生态"),
            ("global_gateway_aviation_terminal", "核心交易撮合与订阅软件平台", "核心枢纽"),
            ("cold_chain_logistics_hub", "下游履约物流与仓储协作网络", "履约网"),
            ("franchise_streetfront_pavilion", "下游活跃入驻商户与企业客户", "多区域市场"),
        ],
        "s3_template": "compute_campus_arena_1to1_3d",
        "s3_ruler_unit": "sqm",
        "s3_needs_cad": False,
        "s3_arena_labels": {
            "ruler_badge_label": "平台架构 ㎡",
            "subject_model_heading": "本标的主力架构 / 模组",
            "ratio_kpi_heading": "自研全栈与轻资产比例",
            "negative_benchmark_badge": "重资产低毛利反例",
            "capacity_bar_label": "活跃生态规模",
            "unit_economics_bar_label": "单单元年化变现",
            "ratio_short_label": "全栈自研",
        },
        "s5_template": "city_tier_expansion_grid_3d",
        "s5_stations": [
            ("cold_chain_asrs_hub", "单客户 LTV/CAC 生命周期剖面"),
            ("planetary_retail_flywheel", "单笔交易分账与 Take Rate 剖面"),
        ],
        "s6_capsules": [
            (
                "cap_customer_ltv",
                "单企业客户年度 LTV vs CAC 2.5D 剖面",
                "拆解订阅 ARPU、云资源履约成本与获客回本周期",
                [
                    ("part_cust_acq", "获客投放与销售签约 CAC", "retail_storefront_awning", "capex"),
                    ("part_cust_core", "核心席位订阅与增值模块", "datacenter_thermal_gateway", "recurring"),
                    ("part_cust_infra", "云主机托管与客服运维底座", "retail_cold_room_contrast", "recurring"),
                ],
            ),
            (
                "cap_order_take",
                "单笔平台订单分账 2.5D 分层剖面",
                "拆解支付通道费、履约补贴与平台净 Take Rate",
                [
                    ("part_ord_pay", "第三方支付清算通道费", "generic_machined_assembly", "recurring"),
                    ("part_ord_match", "平台佣金与广告变现核心", "retail_fast_pickup_bar", "recurring"),
                    ("part_ord_fulfill", "风控合规与云带宽底座", "datacenter_thermal_gateway", "recurring"),
                ],
            ),
        ],
        "core_seg_label": "核心订阅与佣金变现分部",
        "svc_seg_label": "金融支付·广告与增值生态分部",
        "asset_pool_label": "自建服务器集群与平台研发设施池",
    },
}


def cell(
    value: float | None,
    unit: str,
    scale: float,
    currency: str | None,
    measure_kind: str,
    precision: int,
    source_id: str,
    tag: str,
    *,
    na_reason: str | None = None,
    is_backsolved: bool = False,
    derivation_formula: str | None = None,
    note: str | None = None,
) -> dict[str, Any]:
    obj: dict[str, Any] = {
        "value": value,
        "unit": unit,
        "scale": scale,
        "currency": currency,
        "measure_kind": measure_kind,
        "precision": precision,
        "source_id": source_id,
        "tag": tag,
    }
    if na_reason is not None:
        obj["na_reason"] = na_reason
    if is_backsolved:
        obj["is_backsolved"] = True
    if derivation_formula is not None:
        obj["derivation_formula"] = derivation_formula
    if note is not None:
        obj["note"] = note
    return obj


def slug_to_pascal(slug: str) -> str:
    return "".join(part.capitalize() for part in slug.split("-") if part)


def make_cad_profile(short_header: str, is_subject: bool, idx: int) -> dict[str, Any]:
    fairings = ["integrated_ogive", "bulbous_ogive", "hammerhead_ogive", "biconic_ogive"]
    finishes = ["machined_steel", "anodized", "paper", "anodized"]
    gears = ["tower_catch", "folded_aframe", "stowed_pods", "none"]
    return {
        "short_header": short_header,
        "fairing_profile": fairings[idx % len(fairings)],
        "core_diameter_m": round(7.0 - idx * 0.9, 2),
        "fairing_diameter_m": round(7.2 - idx * 0.7, 2),
        "core_count": 1,
        "strap_on_boosters": 0 if is_subject or idx < 3 else 2,
        "aero_surface": "delta_flaps" if is_subject else ("swept_strakes" if idx == 1 else "none"),
        "grid_fins": 4 if idx < 2 else 0,
        "landing_gear": gears[idx % len(gears)],
        "engine_bell_count": max(2, 9 - idx * 2),
        "hull_finish": finishes[idx % len(finishes)],
        "loupe_title": f"DETAIL · {short_header} PRIMARY ASSEMBLY",
        "loupe_subtitle": "1:1 METRIC SCALE · PARAMETRIC CAD PROFILE",
    }


def build_primary_filing_markdown(
    slug: str,
    name: str,
    ticker: str,
    exchange: str,
    currency: str,
    monetary_label: str,
    source_id: str,
) -> str:
    return f"""# {name} ({exchange}: {ticker}) Annual Report — Primary Regulatory Filing Extract

- **Primary Source ID**: `{source_id}`
- **Pack Slug**: `{slug}`
- **Filing**: Audited Annual Report (FY2023–FY2025) — Replace baseline starter rows below with verbatim audited figures from SEC EDGAR / HKEXnews / Exchange official filings before final sign-off.
- **Reporting Currency & Scale**: `{currency}` (`{monetary_label}`)
- **Tagging Policy**:
  - Audited Income Statement, Cash Flow, Balance Sheet & Segment Notes: `audited`
  - Unaudited Interim / Quarterly / Monthly Returns: `official`
  - Exact arithmetic differences or subtotals not printed verbatim: `derived (exact difference)`

---

## 1. Consolidated Income Statement ({monetary_label})

| Line Item | FY2023 ({monetary_label}) | FY2024 ({monetary_label}) | FY2025 ({monetary_label}) | Tag |
|---|---:|---:|---:|---|
| Core Product / Supply Segment Revenue | 11.200 | 13.600 | 16.000 | `audited` |
| Services / Platform Segment Revenue | 2.800 | 3.400 | 4.000 | `audited` |
| **Total Consolidated Revenue** | **14.000** | **17.000** | **20.000** | `audited` |
| Cost of Revenue (COGS) | 8.400 | 10.200 | 12.000 | `audited` |
| **Gross Profit** | **5.600** | **6.800** | **8.000** | `audited` |
| Research and Development | 1.400 | 1.700 | 2.000 | `audited` |
| Selling, General & Administrative | 1.700 | 2.000 | 2.200 | `audited` |
| **Operating Income (EBIT)** | **2.500** | **3.100** | **3.800** | `audited` |
| Income Tax Expense | 0.500 | 0.630 | 0.780 | `audited` |
| **Net Income** | **2.000** | **2.520** | **3.120** | `audited` |

---

## 2. Consolidated Balance Sheet Anchor as of 2025-12-31 ({monetary_label})

| Balance Sheet Line | 2025-12-31 ({monetary_label}) | Tag |
|---|---:|---|
| Cash and cash equivalents | 8.000 | `audited` |
| Short-term investments | 2.000 | `audited` |
| Accounts receivable, net | 2.500 | `audited` |
| Inventory | 1.500 | `audited` |
| Other current assets | 1.000 | `audited` |
| Property, plant and equipment, net | 10.000 | `audited` |
| Lease right-of-use assets | 1.000 | `audited` |
| Intangibles and goodwill | 2.000 | `audited` |
| Other non-current assets | 2.000 | `audited` |
| **Total Assets** | **30.000** | `audited` |
| Accounts payable | 2.000 | `audited` |
| Deferred revenue (on-BS contract liabilities) | 1.000 | `audited` |
| Other current liabilities | 1.000 | `audited` |
| Notes and bank debt | 4.000 | `audited` |
| Lease liabilities | 1.000 | `audited` |
| Other non-current liabilities | 1.000 | `audited` |
| **Total Liabilities** | **10.000** | `audited` |
| **Total Equity** | **20.000** | `audited` |

**Balance Sheet Identity Check (`2025-12-31`)**:
- `Total Assets (30.000) = Total Liabilities (10.000) + Total Equity (20.000)` (exact `0.000`).
"""


def generate_pack_payloads(args: argparse.Namespace) -> tuple[dict[str, Any], str]:
    slug: str = args.slug
    slug_pascal = slug_to_pascal(slug)
    slug_upper = slug.upper().replace("-", "_")
    name: str = args.name
    name_en: str = args.name_en or f"{slug_pascal} Corp."
    ticker: str = args.ticker
    reporting_ccy: str = args.currency.upper()
    trading_ccy: str = (args.trading_currency or reporting_ccy).upper()
    accounting_profile: str = args.accounting_profile
    archetype_key: str = args.archetype

    ccy_cfg = CURRENCY_DEFAULTS[reporting_ccy]
    arch_cfg = ARCHETYPE_PRESETS[archetype_key]
    exchange: str = args.exchange or ccy_cfg["default_exchange"]

    m_scale: float = float(ccy_cfg["monetary_scale"])
    m_label: str = str(ccy_cfg["monetary_label"])
    s6_unit: str = str(ccy_cfg["s6_cost_display_unit"])
    s6_scale: float = float(ccy_cfg["s6_unit_scale"])
    share_scale: float = float(ccy_cfg["share_scale"])
    unit_price_default: float = float(ccy_cfg["unit_price_default"])
    unit_price_min: float = float(ccy_cfg["unit_price_min"])
    unit_price_max: float = float(ccy_cfg["unit_price_max"])
    unit_cost_default: float = float(ccy_cfg["unit_cost_default"])
    unit_cost_min: float = float(ccy_cfg["unit_cost_min"])
    unit_cost_max: float = float(ccy_cfg["unit_cost_max"])

    fx_rate_default = 1.0 if reporting_ccy == trading_ccy else (1.10 if trading_ccy == "HKD" else 0.14)
    # 0.5 * share_scale shares -> FV/share ~ 85..100 in reporting currency
    spot_price_val = round(90.0 * fx_rate_default, 2)

    src_filing = f"SRC-{slug_upper}-FILING-2025AR"
    src_quote = f"SRC-{slug_upper}-MARKET-QUOTE"
    src_model = f"SRC-{slug_upper}-MODEL-FRAMEWORK"
    primary_doc_rel = f"docs/primary_filings/00_{slug_pascal}_PRIMARY.md"

    mcell = lambda val, mk="flow", tag="audited", src=src_filing, prec=3, **kw: cell(
        val, "currency", m_scale, reporting_ccy, mk, prec, src, tag, **kw
    )

    # 1. meta.json
    meta_json: dict[str, Any] = {
        "schema_version": "2.2.0",
        "slug": slug,
        "company_name": name,
        "company_name_en": name_en,
        "ticker": ticker,
        "exchange": exchange,
        "archetype": arch_cfg["meta_archetype"],
        "accounting_profile": accounting_profile,
        "reporting_currency": reporting_ccy,
        "trading_currency": trading_ccy,
        "as_of_price_date": "2026-01-15",
        "spot_price": cell(
            spot_price_val,
            f"{trading_ccy}/share",
            1,
            trading_ccy,
            "stock",
            2,
            src_quote,
            "official",
            note=f"{exchange} closing quote for {ticker} on 2026-01-15",
        ),
        "current_diluted_shares": cell(
            0.5,
            "share",
            share_scale,
            None,
            "stock",
            4,
            src_filing,
            "audited",
            note="Audited FY2025 fully diluted share count",
        ),
        "debt_status_statement": (
            f"截至 2025-12-31 账面计息票据与银行借款 {4.0:.2f} {m_label}，租赁负债 {1.0:.2f} {m_label}，"
            f"在手现金及短期理财合计 {10.0:.2f} {m_label}，净现金头寸稳健。"
        ),
        "layer_titles": {
            "S1": "01 市场空间",
            "S2": "02 产业链条",
            "S3": "03 同业对比",
            "S4": "04 公司财务",
            "S5": "05 规模运转",
            "S6": "06 单点模型",
            "VALUATION": "∑ 估值与三表",
        },
        "layer_subtitles": arch_cfg["subtitles"],
        "calendar": {
            "fiscal_years": ["FY23A", "FY24A", "FY25A", "FY26E", "FY27E", "FY28E", "FY29E", "FY30E"],
            "fiscal_year_numbers": [2023, 2024, 2025, 2026, 2027, 2028, 2029, 2030],
            "actual_through": "FY25A",
            "fiscal_year_end_mmdd": "12-31",
            "snapshots": [
                {
                    "snapshot_id": "FY25_SNAPSHOT",
                    "label": "FY25A 年报实数快照",
                    "kind": "YTD",
                    "period_end": "2025-12-31",
                    "metrics": {
                        "revenue": mcell(20.0, "flow", "audited"),
                        "unit_price": cell(
                            unit_price_default,
                            "currency",
                            s6_scale,
                            reporting_ccy,
                            "stock",
                            2,
                            src_model,
                            "industry",
                        ),
                    },
                }
            ],
        },
        "sources": [
            {
                "source_id": src_filing,
                "title": f"{name} ({ticker}) Audited Annual Report (FY2023–FY2025)",
                "provider": f"{exchange} Official Filing Repository",
                "authority_tier": "regulatory_filing",
                "published_at": "2026-03-31",
                "accessed_at": "2026-12-25",
                "url_or_locator": primary_doc_rel,
                "filing_form": "Annual Report (Form 10-K / HKEX AR)",
                "excerpt": f"Audited FY23A–FY25A revenue 14.0/17.0/20.0 {m_label}; 2025-12-31 total assets 30.0 = liabilities 10.0 + equity 20.0 {m_label}.",
            },
            {
                "source_id": src_quote,
                "title": f"{exchange} Official Closing Quote for {ticker}",
                "provider": f"{exchange} Market Data",
                "authority_tier": "company_official",
                "published_at": "2026-01-15",
                "accessed_at": "2026-12-25",
                "url_or_locator": "https://example.invalid/market-quote",
                "excerpt": f"Closing quote {spot_price_val} {trading_ccy}/share as of 2026-01-15.",
            },
            {
                "source_id": src_model,
                "title": f"{name} Quantitative Physics & SOTP DCF Calibration",
                "provider": "Company Anatomia Quantitative Modeling Framework",
                "authority_tier": "broker_research",
                "published_at": "2026-12-25",
                "accessed_at": "2026-12-25",
                "url_or_locator": "docs/MASTER_SPEC_AND_AUDIT_CHECKLIST.md",
                "excerpt": "Leaf physical drivers, fade steady-state assumptions, and strategic scenario factor probabilities.",
            },
        ],
        "off_statement_metrics": [
            {
                "id": "off_bs_backlog_or_gmv",
                "label": "表外在手订单 / 生态终端总流水",
                "boundary_warning": "表外非财报口径指标，严格绘制于 S4 财报虚线框外，不混入合并营业收入或表内合同负债。",
                "values_by_period": {
                    "FY25A": mcell(
                        42.0,
                        "flow",
                        "modeled",
                        src_model,
                        1,
                        is_backsolved=True,
                        derivation_formula="Core Revenue 16.0 / 38.1% capture ratio",
                    )
                },
            }
        ],
    }

    # 2. model/drivers.json
    # Active units = 1000 in FY25A; unit_price_default * 1000 * s6_scale / m_scale === 16.0 (USD: 16*1e6*1000/1e9=16; CNY: 160*1e4*1000/1e8=16; HKD: 1.6*1e6*1000/1e8=16)
    drivers_list: list[dict[str, Any]] = [
        {
            "id": "d_active_units_target",
            "kind": "driver",
            "label": "2030E 核心业务活跃单元目标规模",
            "layer": "S5",
            "unit": "1",
            "scale": 1,
            "currency": None,
            "measure_kind": "stock",
            "default_value": 1800,
            "tag": "modeled",
            "historical_cells": {
                "FY23A": cell(720, "1", 1, None, "stock", 0, src_model, "industry"),
                "FY24A": cell(860, "1", 1, None, "stock", 0, src_model, "industry"),
                "FY25A": cell(1000, "1", 1, None, "stock", 0, src_model, "industry"),
            },
            "mechanism": "由 2025 实数锚点向 2030E 目标规模爬坡，受物理产能天花板 c_active_units 约束。",
            "source_id": src_model,
        },
        {
            "id": "d_min_active_units",
            "kind": "driver",
            "label": "核心单元运营下限保护",
            "layer": "S5",
            "unit": "1",
            "scale": 1,
            "currency": None,
            "measure_kind": "stock",
            "default_value": 400,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "最低运营规模保护下限。",
            "source_id": src_model,
        },
        {
            "id": "d_capacity_ceiling",
            "kind": "driver",
            "label": "物理供给与市场容量天花板",
            "layer": "S1",
            "unit": "1",
            "scale": 1,
            "currency": None,
            "measure_kind": "stock",
            "default_value": 2600,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "S1 市场容量与物理产能上限，超限时点亮具名上限约束徽标。",
            "source_id": src_model,
        },
        {
            "id": "d_unit_price",
            "kind": "driver",
            "label": f"核心单点均价 ({s6_unit})",
            "layer": "S6",
            "unit": "currency",
            "scale": s6_scale,
            "currency": reporting_ccy,
            "measure_kind": "stock",
            "default_value": unit_price_default,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "最小经济单元的含税前实现单价，直接驱动 S6 单点毛利与核心分部营收。",
            "source_id": src_model,
        },
        {
            "id": "d_unit_cash_cost",
            "kind": "driver",
            "label": f"核心单点直接现金成本 ({s6_unit})",
            "layer": "S6",
            "unit": "currency",
            "scale": s6_scale,
            "currency": reporting_ccy,
            "measure_kind": "stock",
            "default_value": unit_cost_default,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "不含折旧摊销与 SBC 的单点直接材料与运营现金成本。",
            "source_id": src_model,
        },
        {
            "id": "d_services_attach_ratio_pct",
            "kind": "driver",
            "label": "高频服务分部附加营收占比 (%)",
            "layer": "S4",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "flow",
            "default_value": 25.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "服务与生态分部营收相对核心产品分部营收的附着比例。",
            "source_id": src_model,
        },
        {
            "id": "d_services_cash_cogs_pct",
            "kind": "driver",
            "label": "服务分部现金营业成本率 (%)",
            "layer": "S4",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "flow",
            "default_value": 32.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "服务与生态分部直接履约现金成本占该分部收入的比例。",
            "source_id": src_model,
        },
        {
            "id": "d_nextgen_launch_year",
            "kind": "driver",
            "label": "下一代平台规模商业化里程碑年份",
            "layer": "S5",
            "unit": "1",
            "scale": 1,
            "currency": None,
            "measure_kind": "stock",
            "default_value": 2028,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "通过 where(period_year >= d_nextgen_launch_year, ...) 触发下一代降本增效拐点。",
            "source_id": src_model,
        },
        {
            "id": "d_rd_intensity_pct",
            "kind": "driver",
            "label": "现金研发费用占总营收比 (%)",
            "layer": "S4",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "flow",
            "default_value": 9.5,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "不含 SBC 的集团现金研发投入强度。",
            "source_id": src_model,
        },
        {
            "id": "d_sga_intensity_pct",
            "kind": "driver",
            "label": "现金销售及管理费用占总营收比 (%)",
            "layer": "S4",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "flow",
            "default_value": 10.5,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "不含折旧摊销与 SBC 的现金销售及行政管理费用率。",
            "source_id": src_model,
        },
        {
            "id": "d_sbc_pct",
            "kind": "driver",
            "label": "股权激励费用 SBC 占总营收比 (%)",
            "layer": "S4",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "flow",
            "default_value": 2.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "GAAP 现金流加回但不计入估值 UFCF 加回（单次扣除原则）。",
            "source_id": src_model,
        },
        {
            "id": "d_capex_intensity_pct",
            "kind": "driver",
            "label": "核心资产资本开支占总营收比 (%)",
            "layer": "S5",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "flow",
            "default_value": 11.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "进入 vintage() 折旧池的新增年度资本开支强度。",
            "source_id": src_model,
        },
        {
            "id": "d_asset_life_years",
            "kind": "driver",
            "label": "核心资产折旧年限（年）",
            "layer": "S5",
            "unit": "year",
            "scale": 1,
            "currency": None,
            "measure_kind": "stock",
            "default_value": 10.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "统一驱动 vintage() 存量 PP&E 与新增 CapEx 队列折旧，联动三表与 EV。",
            "source_id": src_model,
        },
        {
            "id": "d_anchor_ppe_core",
            "kind": "driver",
            "label": "锚点时点核心资产池 PP&E 净值",
            "layer": "S5",
            "unit": "currency",
            "scale": m_scale,
            "currency": reporting_ccy,
            "measure_kind": "stock",
            "default_value": 10.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "与 accounting.anchor_balance_sheet.ppe_net 精确相等。",
            "source_id": src_model,
        },
        {
            "id": "d_anchor_rem_life_factor",
            "kind": "driver",
            "label": "存量 PP&E 剩余寿命折算系数",
            "layer": "S5",
            "unit": "1",
            "scale": 1,
            "currency": None,
            "measure_kind": "stock",
            "default_value": 0.65,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "vintage() 第 5 参纯标识符（区间 0.15..2.5），控制存量资产折旧节奏。",
            "source_id": src_model,
        },
        {
            "id": "d_dso_days",
            "kind": "driver",
            "label": "应收账款周转天数 (DSO)",
            "layer": "S4",
            "unit": "day",
            "scale": 1,
            "currency": None,
            "measure_kind": "stock",
            "default_value": 45.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "基于锚点 AR 2.5 / 年营收 20.0 × 365 校准。",
            "source_id": src_model,
        },
        {
            "id": "d_dio_days",
            "kind": "driver",
            "label": "存货周转天数 (DIO)",
            "layer": "S4",
            "unit": "day",
            "scale": 1,
            "currency": None,
            "measure_kind": "stock",
            "default_value": 45.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "基于锚点存货 1.5 / 年成本 12.0 × 365 校准。",
            "source_id": src_model,
        },
        {
            "id": "d_dpo_days",
            "kind": "driver",
            "label": "应付账款周转天数 (DPO)",
            "layer": "S4",
            "unit": "day",
            "scale": 1,
            "currency": None,
            "measure_kind": "stock",
            "default_value": 60.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "基于锚点 AP 2.0 / 年成本 12.0 × 365 校准。",
            "source_id": src_model,
        },
        {
            "id": "d_effective_tax_rate_pct",
            "kind": "driver",
            "label": "有效所得税率 (%)",
            "layer": "VALUATION",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "flow",
            "default_value": 20.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "用于利润表所得税（扣除 NOL 后）及 DCF NOPAT。",
            "source_id": src_model,
        },
        {
            "id": "d_cash_yield_rate_pct",
            "kind": "driver",
            "label": "期初现金及理财年化收益率 (%)",
            "layer": "S4",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "flow",
            "default_value": 3.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "按期初现金余额计息，切断同期循环。",
            "source_id": src_model,
        },
        {
            "id": "d_debt_interest_rate_pct",
            "kind": "driver",
            "label": "有息债务综合年利率 (%)",
            "layer": "S4",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "flow",
            "default_value": 5.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "按期初有息债务余额计息。",
            "source_id": src_model,
        },
        {
            "id": "d_penalty_overdraft_rate_pct",
            "kind": "driver",
            "label": "外部融资缺口惩罚透支利率 (%)",
            "layer": "S4",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "flow",
            "default_value": 12.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "极端压测下现金转负时按惩罚利率计息并点亮 funding_gap 徽标。",
            "source_id": src_model,
        },
        {
            "id": "d_wacc_pct",
            "kind": "driver",
            "label": "集团基准折现率 WACC (%)",
            "layer": "VALUATION",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "flow",
            "default_value": 9.5,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "SOTP 分部 DCF 基准加权平均资本成本。",
            "source_id": src_model,
        },
        {
            "id": "d_terminal_growth_pct",
            "kind": "driver",
            "label": "永续增长率 g (%)",
            "layer": "VALUATION",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "flow",
            "default_value": 3.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "受 g <= WACC - 1pp 联动约束保护。",
            "source_id": src_model,
        },
        {
            "id": "d_fade_years",
            "kind": "driver",
            "label": "透明衰减稳态期长度（年）",
            "layer": "VALUATION",
            "unit": "year",
            "scale": 1,
            "currency": None,
            "measure_kind": "stock",
            "default_value": 5,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "显式预测期后至稳态终值之间的透明可展开衰减期年数。",
            "source_id": src_model,
        },
        {
            "id": "d_core_steady_margin_pct",
            "kind": "driver",
            "label": "核心分部衰减期末稳态 EBIT 利润率 (%)",
            "layer": "VALUATION",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "flow",
            "default_value": 18.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "核心分部稳态含 SBC 营业利润率。",
            "source_id": src_model,
        },
        {
            "id": "d_core_steady_capex_pct",
            "kind": "driver",
            "label": "核心分部衰减期末稳态 CapEx 占比 (%)",
            "layer": "VALUATION",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "flow",
            "default_value": 7.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "核心分部进入成熟期后的资本开支强度。",
            "source_id": src_model,
        },
        {
            "id": "d_svc_steady_margin_pct",
            "kind": "driver",
            "label": "服务分部衰减期末稳态 EBIT 利润率 (%)",
            "layer": "VALUATION",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "flow",
            "default_value": 30.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "高毛利服务分部稳态含 SBC 营业利润率。",
            "source_id": src_model,
        },
        {
            "id": "d_svc_steady_capex_pct",
            "kind": "driver",
            "label": "服务分部衰减期末稳态 CapEx 占比 (%)",
            "layer": "VALUATION",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "flow",
            "default_value": 3.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "轻资产服务分部稳态维护性资本开支强度。",
            "source_id": src_model,
        },
        {
            "id": "d_prob_expansion_breakout",
            "kind": "driver",
            "label": "战略因子 1：第二曲线规模突破概率 (%)",
            "layer": "VALUATION",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "stock",
            "default_value": 35.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "绑定联合情景引擎战略因子 1 的非基准态概率（余量自动补齐至 100%）。",
            "source_id": src_model,
        },
        {
            "id": "d_prob_margin_compression",
            "kind": "driver",
            "label": "战略因子 2：行业价格战毛利承压概率 (%)",
            "layer": "VALUATION",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "measure_kind": "stock",
            "default_value": 25.0,
            "tag": "modeled",
            "historical_cells": {},
            "mechanism": "绑定联合情景引擎战略因子 2 的左尾风险概率。",
            "source_id": src_model,
        },
    ]

    if reporting_ccy != trading_ccy:
        drivers_list.append(
            {
                "id": "d_fx_rate",
                "kind": "driver",
                "label": f"报表币种转交易币种汇率 ({reporting_ccy} -> {trading_ccy})",
                "layer": "VALUATION",
                "unit": f"{trading_ccy}/{reporting_ccy}",
                "scale": 1,
                "currency": None,
                "measure_kind": "stock",
                "default_value": fx_rate_default,
                "tag": "modeled",
                "historical_cells": {},
                "mechanism": "跨币种估值强制经由 AST fx() 原语转换。",
                "source_id": src_model,
            }
        )

    valves_list: list[dict[str, Any]] = [
        {
            "id": "v_active_units_target",
            "target_driver_id": "d_active_units_target",
            "label": "2030E 核心活跃单元目标",
            "group_id": "grp_scale",
            "group_label": "规模扩张与供给约束",
            "unit": "单元",
            "scale": 1,
            "currency": None,
            "min": 600,
            "max": 3600,
            "default_value": 1800,
            "step": 50,
            "fine_step": 10,
            "semantics": {
                "kind": "ramp_target",
                "target_period_id": "FY30E",
                "ramp_shape": "s_curve",
                "start_anchor_value": 1000,
            },
            "piecewise_domain": {"hist_min": 1000, "hist_max": 2400, "center_track_ratio": 0.6},
            "reasonable_band": {"low": 1300, "high": 2400, "basis": "preset_span"},
            "anchors": {
                "logical_floor": 600,
                "base_anchor": 1800,
                "expansion_multiplier_k": 2.0,
                "guidance_values": [],
                "historical_values": {"FY23A": 720, "FY24A": 860, "FY25A": 1000},
            },
            "top_pins": [{"layer": "S1", "rank": 1}, {"layer": "S5", "rank": 1}],
            "source_id": src_model,
            "doc": {
                "meaning": "公司 2030E 在营核心物理交付单元总数目标。",
                "calibration": "锚定 FY25A 实数 1,000 单元，S 曲线爬坡至 2030E。",
                "formula": "c_active_units = clamp(raw_active_units, d_min_active_units, d_capacity_ceiling)",
                "transmission": "活跃单元 → 核心分部营收 → 经营现金流 → SOTP 企业价值。",
            },
        },
        {
            "id": "v_unit_price",
            "target_driver_id": "d_unit_price",
            "label": f"核心单点均价 ({s6_unit})",
            "group_id": "grp_unit",
            "group_label": "单点定价与成本结构",
            "unit": s6_unit,
            "scale": s6_scale,
            "currency": reporting_ccy,
            "min": unit_price_min,
            "max": unit_price_max,
            "default_value": unit_price_default,
            "step": round(unit_price_default * 0.05, 3),
            "fine_step": round(unit_price_default * 0.01, 3),
            "semantics": {
                "kind": "run_rate_level",
                "apply_to_stub_remainder": True,
                "annual_drift_pct": 0.0,
            },
            "piecewise_domain": {
                "hist_min": round(unit_price_default * 0.8, 3),
                "hist_max": round(unit_price_default * 1.25, 3),
                "center_track_ratio": 0.6,
            },
            "reasonable_band": {
                "low": round(unit_price_default * 0.85, 3),
                "high": round(unit_price_default * 1.2, 3),
                "basis": "preset_span",
            },
            "anchors": {
                "logical_floor": unit_price_min,
                "base_anchor": unit_price_default,
                "expansion_multiplier_k": 2.5,
                "guidance_values": [],
                "historical_values": {},
            },
            "top_pins": [{"layer": "S3", "rank": 1}, {"layer": "S6", "rank": 1}],
            "source_id": src_model,
            "doc": {
                "meaning": "最小经济单元对客户的净实现单价。",
                "calibration": "按 FY25A 核心分部收入与交付规模校准。",
                "formula": "rev_core_product = c_active_units * d_unit_price",
                "transmission": "单价 → 单点毛利 → 合并毛利与盈利能力 → 每股估值。",
            },
        },
        {
            "id": "v_unit_cash_cost",
            "target_driver_id": "d_unit_cash_cost",
            "label": f"核心单点直接现金成本 ({s6_unit})",
            "group_id": "grp_unit",
            "group_label": "单点定价与成本结构",
            "unit": s6_unit,
            "scale": s6_scale,
            "currency": reporting_ccy,
            "min": unit_cost_min,
            "max": unit_cost_max,
            "default_value": unit_cost_default,
            "step": round(unit_cost_default * 0.05, 3),
            "fine_step": round(unit_cost_default * 0.01, 3),
            "semantics": {
                "kind": "run_rate_level",
                "apply_to_stub_remainder": True,
                "annual_drift_pct": -1.5,
            },
            "piecewise_domain": {
                "hist_min": round(unit_cost_default * 0.75, 3),
                "hist_max": round(unit_cost_default * 1.25, 3),
                "center_track_ratio": 0.6,
            },
            "reasonable_band": {
                "low": round(unit_cost_default * 0.82, 3),
                "high": round(unit_cost_default * 1.18, 3),
                "basis": "preset_span",
            },
            "anchors": {
                "logical_floor": unit_cost_min,
                "base_anchor": unit_cost_default,
                "expansion_multiplier_k": 2.5,
                "guidance_values": [],
                "historical_values": {},
            },
            "top_pins": [{"layer": "S2", "rank": 1}, {"layer": "S6", "rank": 2}],
            "source_id": src_model,
            "doc": {
                "meaning": "剔除折旧摊销后的单点现金 BOM 成本。",
                "calibration": "按 FY25A 现金成本结构与年降 1.5% 学习曲线校准。",
                "formula": "unit_gross_profit = d_unit_price - d_unit_cash_cost",
                "transmission": "单点成本 → 垂直整合成本优势 → 分部毛利率与现金流。",
            },
        },
        {
            "id": "v_nextgen_launch_year",
            "target_driver_id": "d_nextgen_launch_year",
            "label": "下一代降本架构商业化年份",
            "group_id": "grp_scale",
            "group_label": "规模扩张与供给约束",
            "unit": "年",
            "scale": 1,
            "currency": None,
            "min": 2026,
            "max": 2032,
            "default_value": 2028,
            "step": 1,
            "fine_step": 1,
            "semantics": {"kind": "event_timing"},
            "piecewise_domain": {"hist_min": 2027, "hist_max": 2030, "center_track_ratio": 0.6},
            "reasonable_band": {"low": 2027, "high": 2030, "basis": "preset_span"},
            "anchors": {
                "logical_floor": 2026,
                "base_anchor": 2028,
                "expansion_multiplier_k": 1.5,
                "guidance_values": [],
                "historical_values": {},
            },
            "top_pins": [{"layer": "S5", "rank": 2}],
            "source_id": src_model,
            "doc": {
                "meaning": "新一代工艺或产品平台正式规模降本的里程碑年份。",
                "calibration": "基准假设 2028 年全面兑现 6% 成本台阶优化。",
                "formula": "where(period_year >= d_nextgen_launch_year, 0.94, 1.0)",
                "transmission": "里程碑年份 → 现金成本拐点 → 自由现金流爬坡。",
            },
        },
        {
            "id": "v_capex_intensity_pct",
            "target_driver_id": "d_capex_intensity_pct",
            "label": "资本开支占总营收比 (%)",
            "group_id": "grp_capex",
            "group_label": "资本开支与资产折旧",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "min": 3.0,
            "max": 30.0,
            "default_value": 11.0,
            "step": 0.5,
            "fine_step": 0.1,
            "semantics": {
                "kind": "run_rate_level",
                "apply_to_stub_remainder": True,
                "annual_drift_pct": 0.0,
            },
            "piecewise_domain": {"hist_min": 7.0, "hist_max": 16.0, "center_track_ratio": 0.6},
            "reasonable_band": {"low": 8.0, "high": 15.0, "basis": "preset_span"},
            "anchors": {
                "logical_floor": 3.0,
                "base_anchor": 11.0,
                "expansion_multiplier_k": 2.0,
                "guidance_values": [],
                "historical_values": {},
            },
            "top_pins": [{"layer": "S4", "rank": 1}],
            "source_id": src_model,
            "doc": {
                "meaning": "年度新增核心固定资产投入占合并营收的比例。",
                "calibration": "锚定 FY25A CapEx / Rev = 11.0%。",
                "formula": "capex_core_infra = consolidated_revenue * d_capex_intensity_pct",
                "transmission": "CapEx 强度 → vintage() 折旧池与自由现金流 → 企业价值。",
            },
        },
        {
            "id": "v_asset_life_years",
            "target_driver_id": "d_asset_life_years",
            "label": "核心资产折旧年限（年）",
            "group_id": "grp_capex",
            "group_label": "资本开支与资产折旧",
            "unit": "年",
            "scale": 1,
            "currency": None,
            "min": 5.0,
            "max": 20.0,
            "default_value": 10.0,
            "step": 1.0,
            "fine_step": 0.5,
            "semantics": {
                "kind": "run_rate_level",
                "apply_to_stub_remainder": True,
                "annual_drift_pct": 0.0,
            },
            "piecewise_domain": {"hist_min": 7.0, "hist_max": 14.0, "center_track_ratio": 0.6},
            "reasonable_band": {"low": 7.0, "high": 13.0, "basis": "preset_span"},
            "anchors": {
                "logical_floor": 5.0,
                "base_anchor": 10.0,
                "expansion_multiplier_k": 2.0,
                "guidance_values": [],
                "historical_values": {},
            },
            "top_pins": [{"layer": "S5", "rank": 3}],
            "source_id": src_model,
            "doc": {
                "meaning": "核心生产与基础设施资产池的直线法经济折旧年限。",
                "calibration": "按年报固定资产折旧政策中枢 10 年设定。",
                "formula": "vintage(capex_core_infra, d_asset_life_years, 20, d_anchor_ppe_core, d_anchor_rem_life_factor)",
                "transmission": "折旧年限 → 三表 PP&E 折旧与所得税盾 → 自由现金流与 EV。",
            },
        },
        {
            "id": "v_wacc_pct",
            "target_driver_id": "d_wacc_pct",
            "label": "基准折现率 WACC (%)",
            "group_id": "grp_val",
            "group_label": "估值参数与战略概率",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "min": 6.0,
            "max": 15.0,
            "default_value": 9.5,
            "step": 0.25,
            "fine_step": 0.1,
            "semantics": {
                "kind": "run_rate_level",
                "apply_to_stub_remainder": True,
                "annual_drift_pct": 0.0,
            },
            "piecewise_domain": {"hist_min": 8.0, "hist_max": 11.5, "center_track_ratio": 0.6},
            "reasonable_band": {"low": 8.5, "high": 11.0, "basis": "preset_span"},
            "anchors": {
                "logical_floor": 6.0,
                "base_anchor": 9.5,
                "expansion_multiplier_k": 1.5,
                "physical_cap_reason": "资本成本 WACC 合理估值上界封顶于 15%",
                "guidance_values": [],
                "historical_values": {},
            },
            "top_pins": [{"layer": "VALUATION", "rank": 1}],
            "source_id": src_model,
            "doc": {
                "meaning": "SOTP 分部 DCF 使用的基准加权平均资本成本。",
                "calibration": "按无风险利率与行业风险溢价校准为 9.5%。",
                "formula": "PV = sum(UFCF_t / (1 + WACC)^t)",
                "transmission": "WACC → 显式期/衰减期/终值折现因子 → 每股公允价值。",
            },
        },
        {
            "id": "v_terminal_growth_pct",
            "target_driver_id": "d_terminal_growth_pct",
            "label": "永续增长率 g (%)",
            "group_id": "grp_val",
            "group_label": "估值参数与战略概率",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "min": 1.0,
            "max": 6.5,
            "default_value": 3.0,
            "step": 0.25,
            "fine_step": 0.1,
            "semantics": {
                "kind": "run_rate_level",
                "apply_to_stub_remainder": True,
                "annual_drift_pct": 0.0,
            },
            "piecewise_domain": {"hist_min": 2.0, "hist_max": 4.0, "center_track_ratio": 0.6},
            "reasonable_band": {"low": 2.0, "high": 4.0, "basis": "preset_span"},
            "anchors": {
                "logical_floor": 1.0,
                "base_anchor": 3.0,
                "expansion_multiplier_k": 2.0,
                "physical_cap_reason": "长期名义 GDP 与 WACC - 1pp 经济上限约束",
                "guidance_values": [],
                "historical_values": {},
            },
            "top_pins": [{"layer": "VALUATION", "rank": 2}],
            "source_id": src_model,
            "doc": {
                "meaning": "衰减稳态期结束后的长期永续增长率。",
                "calibration": "锚定长期名义经济增长率 3.0%，自动受 WACC - 1pp 钳制。",
                "formula": "TV = UFCF_final * (1 + g) / (WACC - g)",
                "transmission": "g → 永续终值占比 → SOTP 企业价值。",
            },
        },
        {
            "id": "v_prob_expansion_breakout",
            "target_driver_id": "d_prob_expansion_breakout",
            "label": "战略概率：第二曲线规模突破 (%)",
            "group_id": "grp_val",
            "group_label": "估值参数与战略概率",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "min": 0.0,
            "max": 100.0,
            "default_value": 35.0,
            "step": 5.0,
            "fine_step": 1.0,
            "semantics": {
                "kind": "run_rate_level",
                "apply_to_stub_remainder": True,
                "annual_drift_pct": 0.0,
            },
            "piecewise_domain": {"hist_min": 15.0, "hist_max": 60.0, "center_track_ratio": 0.6},
            "reasonable_band": {"low": 15.0, "high": 55.0, "basis": "preset_span"},
            "anchors": {
                "logical_floor": 0.0,
                "base_anchor": 35.0,
                "expansion_multiplier_k": 2.0,
                "physical_cap_reason": "概率硬边界 0%–100%",
                "guidance_values": [],
                "historical_values": {},
            },
            "top_pins": [{"layer": "VALUATION", "rank": 3}],
            "source_id": src_model,
            "doc": {
                "meaning": "第二增长曲线提前突破并抬升 2030E 规模目标的概率。",
                "calibration": "初始概率 35%，基准稳态概率自动补齐为 65%。",
                "formula": "E[V] = sum(P_s * V_s)",
                "transmission": "战略因子概率 → 笛卡尔联合情景期望值与耦合交互项。",
            },
        },
        {
            "id": "v_prob_margin_compression",
            "target_driver_id": "d_prob_margin_compression",
            "label": "战略概率：行业价格战承压 (%)",
            "group_id": "grp_val",
            "group_label": "估值参数与战略概率",
            "unit": "%",
            "scale": 1,
            "currency": None,
            "min": 0.0,
            "max": 100.0,
            "default_value": 25.0,
            "tag_note": None,
            "step": 5.0,
            "fine_step": 1.0,
            "semantics": {
                "kind": "run_rate_level",
                "apply_to_stub_remainder": True,
                "annual_drift_pct": 0.0,
            },
            "piecewise_domain": {"hist_min": 10.0, "hist_max": 50.0, "center_track_ratio": 0.6},
            "reasonable_band": {"low": 10.0, "high": 45.0, "basis": "preset_span"},
            "anchors": {
                "logical_floor": 0.0,
                "base_anchor": 25.0,
                "expansion_multiplier_k": 2.0,
                "physical_cap_reason": "概率硬边界 0%–100%",
                "guidance_values": [],
                "historical_values": {},
            },
            "top_pins": [{"layer": "VALUATION", "rank": 4}],
            "source_id": src_model,
            "doc": {
                "meaning": "行业竞争加剧导致单点定价下探的左尾风险概率。",
                "calibration": "初始左尾概率 25%，基准稳态自动补齐 75%。",
                "formula": "E[V] = sum(P_s * V_s)",
                "transmission": "左尾风险概率 → 联合情景负向 ΔV 与耦合交互项。",
            },
        },
    ]
    # Remove any accidental helper key
    for v in valves_list:
        v.pop("tag_note", None)

    drivers_json: dict[str, Any] = {
        "shard": "drivers",
        "drivers": drivers_list,
        "constraints": [
            {
                "id": "c_active_units",
                "kind": "constraint",
                "label": "受物理产能上限约束的有效活跃单元数",
                "layer": "S5",
                "unit": "1",
                "scale": 1,
                "currency": None,
                "measure_kind": "stock",
                "historical_cells": {
                    "FY23A": cell(720, "1", 1, None, "stock", 0, src_model, "industry"),
                    "FY24A": cell(860, "1", 1, None, "stock", 0, src_model, "industry"),
                    "FY25A": cell(1000, "1", 1, None, "stock", 0, src_model, "industry"),
                },
                "target_expr": "raw_active_units",
                "min_expr": "d_min_active_units",
                "max_expr": "d_capacity_ceiling",
                "min_bound_kind": "min",
                "max_bound_kind": "max",
                "mechanism": "规模扩张触及 d_capacity_ceiling 时自动钳位并点亮产能触顶徽标。",
                "source_id": src_model,
            }
        ],
        "qualitative_nodes": [
            {
                "id": "q_competitive_moat_risk",
                "kind": "qualitative",
                "label": "核心壁垒与跨周期竞争格局演变",
                "layer": "S3",
                "depends_on": ["d_unit_price", "d_unit_cash_cost"],
                "affects": ["rev_core_product"],
                "mechanism": "跟踪同业产能扩张、技术替代与客户议价对单点价差的中长期影响。",
                "open_question": "核心成本领先优势能否在下一代产品周期继续维持 ≥15% 价差护城河？",
                "source_ids": [src_filing, src_model],
            }
        ],
        "valves": valves_list,
    }

    # 3. model/unit.json
    unit_json: dict[str, Any] = {
        "shard": "unit",
        "nodes": [
            {
                "id": "unit_effective_cash_cost",
                "kind": "series",
                "label": f"考虑技术代际后的有效单点现金成本 ({s6_unit})",
                "layer": "S6",
                "unit": "currency",
                "scale": s6_scale,
                "currency": reporting_ccy,
                "measure_kind": "stock",
                "historical_cells": {},
                "forecast_expr": "d_unit_cash_cost * where(period_year >= d_nextgen_launch_year, 0.94, 1.0)",
                "mechanism": "达到新一代平台里程碑年份后兑现 6% 单点现金成本台阶下降。",
                "source_id": src_model,
            },
            {
                "id": "unit_cash_gross_profit",
                "kind": "series",
                "label": f"单点现金毛利 ({s6_unit})",
                "layer": "S6",
                "unit": "currency",
                "scale": s6_scale,
                "currency": reporting_ccy,
                "measure_kind": "stock",
                "historical_cells": {},
                "forecast_expr": "d_unit_price - unit_effective_cash_cost",
                "mechanism": "单点售价减去直接现金成本，衡量最小经济原子的造血厚度。",
                "source_id": src_model,
            },
            {
                "id": "unit_payback_periods",
                "kind": "series",
                "label": "单点初始投入静态回本周期（年）",
                "layer": "S6",
                "unit": "1",
                "scale": 1,
                "currency": None,
                "measure_kind": "stock",
                "historical_cells": {},
                "forecast_expr": "where(unit_cash_gross_profit > 0, (unit_effective_cash_cost * 1.45) / unit_cash_gross_profit, fail(\"never_payback\"))",
                "mechanism": "单点毛利 <= 0 时显式返回 undefined(\"never_payback\")，杜绝假哨兵数。",
                "source_id": src_model,
            },
            {
                "id": "unit_cash_margin_pct",
                "kind": "series",
                "label": "单点现金毛利率 (%)",
                "layer": "S6",
                "unit": "%",
                "scale": 1,
                "currency": None,
                "measure_kind": "flow",
                "historical_cells": {},
                "forecast_expr": "where(d_unit_price > 0, unit_cash_gross_profit / d_unit_price, fail(\"zero_denominator\"))",
                "mechanism": "单点现金毛利占实现单价的比例。",
                "source_id": src_model,
            },
        ],
    }

    # 4. model/fleet.json
    fleet_json: dict[str, Any] = {
        "shard": "fleet",
        "nodes": [
            {
                "id": "lagged_unit_margin",
                "kind": "series",
                "label": "上一年度单点现金毛利率（跨期滞后反馈信号）",
                "layer": "S5",
                "unit": "%",
                "scale": 1,
                "currency": None,
                "measure_kind": "flow",
                "historical_cells": {},
                "forecast_expr": "lag(unit_cash_margin_pct, 1, initial=unit_cash_margin_pct)",
                "mechanism": "通过显式 1 期滞后反映上期盈利水平对当期扩张意愿的影响，杜绝同期环。",
                "source_id": src_model,
            },
            {
                "id": "expansion_momentum_mult",
                "kind": "series",
                "label": "滞后盈利驱动扩张意愿乘数",
                "layer": "S5",
                "unit": "1",
                "scale": 1,
                "currency": None,
                "measure_kind": "flow",
                "historical_cells": {},
                "forecast_expr": "clamp(0.85 + lagged_unit_margin * 0.4, 0.55, 1.15)",
                "mechanism": "上期单点盈利走弱时自动收敛扩张节奏。",
                "source_id": src_model,
            },
            {
                "id": "raw_active_units",
                "kind": "series",
                "label": "未受容量钳位前的有效活跃单元数",
                "layer": "S5",
                "unit": "1",
                "scale": 1,
                "currency": None,
                "measure_kind": "stock",
                "historical_cells": {
                    "FY23A": cell(720, "1", 1, None, "stock", 0, src_model, "industry"),
                    "FY24A": cell(860, "1", 1, None, "stock", 0, src_model, "industry"),
                    "FY25A": cell(1000, "1", 1, None, "stock", 0, src_model, "industry"),
                },
                "forecast_expr": "d_active_units_target * expansion_momentum_mult",
                "mechanism": "目标爬坡规模乘以滞后盈利乘数，输入具名约束节点 c_active_units。",
                "source_id": src_model,
            },
        ],
    }

    # 5. model/segments.json
    segments_json: dict[str, Any] = {
        "shard": "segments",
        "nodes": [
            {
                "id": "rev_core_product",
                "kind": "series",
                "label": f"{arch_cfg['core_seg_label']}营收 ({m_label})",
                "layer": "S4",
                "unit": "currency",
                "scale": m_scale,
                "currency": reporting_ccy,
                "measure_kind": "flow",
                "historical_cells": {
                    "FY23A": mcell(11.2),
                    "FY24A": mcell(13.6),
                    "FY25A": mcell(16.0),
                },
                "forecast_expr": "c_active_units * d_unit_price",
                "mechanism": "受约束活跃单元规模乘以核心单点实现均价。",
                "source_id": src_filing,
            },
            {
                "id": "rev_services_platform",
                "kind": "series",
                "label": f"{arch_cfg['svc_seg_label']}营收 ({m_label})",
                "layer": "S4",
                "unit": "currency",
                "scale": m_scale,
                "currency": reporting_ccy,
                "measure_kind": "flow",
                "historical_cells": {
                    "FY23A": mcell(2.8),
                    "FY24A": mcell(3.4),
                    "FY25A": mcell(4.0),
                },
                "forecast_expr": "rev_core_product * d_services_attach_ratio_pct",
                "mechanism": "核心业务装机/网络衍生的服务与平台经常性收入。",
                "source_id": src_filing,
            },
            {
                "id": "consolidated_revenue",
                "kind": "series",
                "label": f"合并营业总收入 ({m_label})",
                "layer": "S4",
                "unit": "currency",
                "scale": m_scale,
                "currency": reporting_ccy,
                "measure_kind": "flow",
                "historical_cells": {
                    "FY23A": mcell(14.0),
                    "FY24A": mcell(17.0),
                    "FY25A": mcell(20.0),
                },
                "forecast_expr": "rev_core_product + rev_services_platform",
                "mechanism": "两大业务分部表内营业收入加总。",
                "source_id": src_filing,
            },
            {
                "id": "core_cash_cogs",
                "kind": "series",
                "label": f"{arch_cfg['core_seg_label']}现金营业成本 ({m_label})",
                "layer": "S4",
                "unit": "currency",
                "scale": m_scale,
                "currency": reporting_ccy,
                "measure_kind": "flow",
                "historical_cells": {},
                "forecast_expr": "c_active_units * unit_effective_cash_cost",
                "mechanism": "不含折旧摊销与 SBC 的核心分部现金营业成本。",
                "source_id": src_model,
            },
            {
                "id": "svc_cash_cogs",
                "kind": "series",
                "label": f"{arch_cfg['svc_seg_label']}现金营业成本 ({m_label})",
                "layer": "S4",
                "unit": "currency",
                "scale": m_scale,
                "currency": reporting_ccy,
                "measure_kind": "flow",
                "historical_cells": {},
                "forecast_expr": "rev_services_platform * d_services_cash_cogs_pct",
                "mechanism": "服务分部直接现金履约成本。",
                "source_id": src_model,
            },
            {
                "id": "core_cash_rd",
                "kind": "series",
                "label": f"{arch_cfg['core_seg_label']}现金研发费用 ({m_label})",
                "layer": "S4",
                "unit": "currency",
                "scale": m_scale,
                "currency": reporting_ccy,
                "measure_kind": "flow",
                "historical_cells": {},
                "forecast_expr": "consolidated_revenue * d_rd_intensity_pct * 0.75",
                "mechanism": "核心技术与产品迭代现金研发支出。",
                "source_id": src_model,
            },
            {
                "id": "svc_cash_rd",
                "kind": "series",
                "label": f"{arch_cfg['svc_seg_label']}现金研发费用 ({m_label})",
                "layer": "S4",
                "unit": "currency",
                "scale": m_scale,
                "currency": reporting_ccy,
                "measure_kind": "flow",
                "historical_cells": {},
                "forecast_expr": "consolidated_revenue * d_rd_intensity_pct * 0.25",
                "mechanism": "软件平台与数字化服务研发支出。",
                "source_id": src_model,
            },
            {
                "id": "core_cash_sga",
                "kind": "series",
                "label": f"{arch_cfg['core_seg_label']}现金销管费用 ({m_label})",
                "layer": "S4",
                "unit": "currency",
                "scale": m_scale,
                "currency": reporting_ccy,
                "measure_kind": "flow",
                "historical_cells": {},
                "forecast_expr": "consolidated_revenue * d_sga_intensity_pct * 0.75",
                "mechanism": "核心分部现金销售及管理费用。",
                "source_id": src_model,
            },
            {
                "id": "svc_cash_sga",
                "kind": "series",
                "label": f"{arch_cfg['svc_seg_label']}现金销管费用 ({m_label})",
                "layer": "S4",
                "unit": "currency",
                "scale": m_scale,
                "currency": reporting_ccy,
                "measure_kind": "flow",
                "historical_cells": {},
                "forecast_expr": "consolidated_revenue * d_sga_intensity_pct * 0.25",
                "mechanism": "服务分部客户成功与管理费用。",
                "source_id": src_model,
            },
            {
                "id": "core_sbc",
                "kind": "series",
                "label": f"{arch_cfg['core_seg_label']}股权激励 SBC ({m_label})",
                "layer": "S4",
                "unit": "currency",
                "scale": m_scale,
                "currency": reporting_ccy,
                "measure_kind": "flow",
                "historical_cells": {},
                "forecast_expr": "consolidated_revenue * d_sbc_pct * 0.75",
                "mechanism": "核心团队股份支付费用。",
                "source_id": src_model,
            },
            {
                "id": "svc_sbc",
                "kind": "series",
                "label": f"{arch_cfg['svc_seg_label']}股权激励 SBC ({m_label})",
                "layer": "S4",
                "unit": "currency",
                "scale": m_scale,
                "currency": reporting_ccy,
                "measure_kind": "flow",
                "historical_cells": {},
                "forecast_expr": "consolidated_revenue * d_sbc_pct * 0.25",
                "mechanism": "服务平台团队股份支付费用。",
                "source_id": src_model,
            },
            {
                "id": "capex_core_infra",
                "kind": "series",
                "label": f"{arch_cfg['asset_pool_label']}年度资本开支 ({m_label})",
                "layer": "S5",
                "unit": "currency",
                "scale": m_scale,
                "currency": reporting_ccy,
                "measure_kind": "flow",
                "historical_cells": {
                    "FY23A": mcell(1.6),
                    "FY24A": mcell(1.9),
                    "FY25A": mcell(2.2),
                },
                "forecast_expr": "consolidated_revenue * d_capex_intensity_pct",
                "mechanism": "进入统一 vintage() 折旧池的新增年度资本开支。",
                "source_id": src_filing,
            },
            {
                "id": "vintage_da_core_infra",
                "kind": "series",
                "label": f"{arch_cfg['asset_pool_label']}多批次 vintage() 折旧 ({m_label})",
                "layer": "S5",
                "unit": "currency",
                "scale": m_scale,
                "currency": reporting_ccy,
                "measure_kind": "flow",
                "historical_cells": {},
                "forecast_expr": "vintage(capex_core_infra, d_asset_life_years, 20, d_anchor_ppe_core, d_anchor_rem_life_factor)",
                "mechanism": "S5 折旧队列与三表内核共用单一 5 参纯标识符 vintage() 折旧源。",
                "source_id": src_model,
            },
        ],
        "hierarchy_rules": [
            {
                "id": "rule_segments_eq_consolidated",
                "description": "两大业务分部收入之和精确等于合并总营收",
                "mode": "sum_plus_elim_eq_parent",
                "child_node_ids": ["rev_core_product", "rev_services_platform"],
                "parent_node_id": "consolidated_revenue",
                "tolerance": 0.02,
            }
        ],
    }

    # 6. model/scenarios.json
    scenarios_json: dict[str, Any] = {
        "shard": "scenarios",
        "default_preset_id": "base",
        "presets": [
            {
                "id": "base",
                "label": "基线稳健推演",
                "description": "锚定 FY25A 审计基线与中性扩张节奏。",
                "valve_overrides": {},
                "table_period_overrides": {},
            },
            {
                "id": "bear",
                "label": "竞争加剧与降速压力",
                "description": "目标规模收缩、单价下探、折现率上行至 11.0%。",
                "valve_overrides": {
                    "v_active_units_target": 1300,
                    "v_unit_price": round(unit_price_default * 0.88, 3),
                    "v_unit_cash_cost": round(unit_cost_default * 1.1, 3),
                    "v_wacc_pct": 11.0,
                },
                "table_period_overrides": {},
            },
            {
                "id": "bull",
                "label": "规模放量与效率跃升",
                "description": "目标规模扩张至 2,400 单元、新一代降本提前至 2027 年。",
                "valve_overrides": {
                    "v_active_units_target": 2400,
                    "v_unit_price": round(unit_price_default * 1.12, 3),
                    "v_unit_cash_cost": round(unit_cost_default * 0.9, 3),
                    "v_nextgen_launch_year": 2027,
                    "v_wacc_pct": 8.5,
                },
                "table_period_overrides": {},
            },
        ],
    }

    # 7. model/accounting.json
    accounting_json: dict[str, Any] = {
        "shard": "accounting",
        "monetary_unit": "currency",
        "monetary_scale": m_scale,
        "currency": reporting_ccy,
        "profit_waterfall_mode": "segment_ebit",
        "historical_segment_ebit_disclosed_periods": ["FY23A", "FY24A", "FY25A"],
        "historical_segment_operating_income": {
            "FY23A": {"core_product": mcell(1.7), "services_platform": mcell(0.8)},
            "FY24A": {"core_product": mcell(2.1), "services_platform": mcell(1.0)},
            "FY25A": {"core_product": mcell(2.6), "services_platform": mcell(1.2)},
        },
        "historical_product_line_gross_profits": {},
        "sbc_expense_split": {"cogs": 0.15, "rd": 0.55, "sga": 0.30},
        "segments": [
            {
                "id": "core_product",
                "label": arch_cfg["core_seg_label"],
                "revenue_node_id": "rev_core_product",
                "cash_cogs_node_id": "core_cash_cogs",
                "cash_rd_node_id": "core_cash_rd",
                "cash_sga_node_id": "core_cash_sga",
                "sbc_node_id": "core_sbc",
                "da_allocation_asset_ids": ["core_infra"],
                "is_intersegment_supplier": False,
                "include_in_carveout": True,
            },
            {
                "id": "services_platform",
                "label": arch_cfg["svc_seg_label"],
                "revenue_node_id": "rev_services_platform",
                "cash_cogs_node_id": "svc_cash_cogs",
                "cash_rd_node_id": "svc_cash_rd",
                "cash_sga_node_id": "svc_cash_sga",
                "sbc_node_id": "svc_sbc",
                "da_allocation_asset_ids": [],
                "is_intersegment_supplier": False,
                "include_in_carveout": True,
            },
        ],
        "eliminations": {},
        "asset_classes": [
            {
                "id": "core_infra",
                "label": arch_cfg["asset_pool_label"],
                "segment_id": "core_product",
                "capex_node_id": "capex_core_infra",
                "useful_life_node_id": "d_asset_life_years",
                "da_node_id": "vintage_da_core_infra",
                "anchor_nbv_driver_id": "d_anchor_ppe_core",
                "anchor_rem_factor_driver_id": "d_anchor_rem_life_factor",
                "anchor_net_book_value": mcell(
                    10.0,
                    "stock",
                    "modeled",
                    src_model,
                    3,
                    is_backsolved=True,
                    derivation_formula="Anchor BS PP&E Net 10.000 assigned 100% to core_infra pool",
                ),
                "max_span": 20,
                "in_cogs_ratio": 0.8,
            }
        ],
        "working_capital": {
            "dso_node_id": "d_dso_days",
            "dio_node_id": "d_dio_days",
            "dpo_node_id": "d_dpo_days",
        },
        "tax_and_interest": {
            "effective_tax_rate_node_id": "d_effective_tax_rate_pct",
            "opening_nol_balance": mcell(0.0, "stock", "modeled", src_model, 2),
            "nol_offset_cap_ratio": 0.8 if accounting_profile == "US_GAAP" else 1.0,
            "cash_yield_rate_node_id": "d_cash_yield_rate_pct",
            "debt_interest_rate_node_id": "d_debt_interest_rate_pct",
            "penalty_overdraft_rate_node_id": "d_penalty_overdraft_rate_pct",
        },
        "bridge_items": {
            "intangibles_goodwill": {
                "roll": {"mode": "flat"},
                "links": {
                    "income_statement": ["sgaExpense (amortIntangibles)"],
                    "balance_sheet": ["intangibles_and_goodwill"],
                    "cash_flow_statement": ["daAddBack"],
                    "disclosure_notes": ["商誉与无限寿命无形资产按 flat 口径结转"],
                },
            },
            "deferred_revenue": {
                "roll": {
                    "mode": "ratio_of",
                    "driver_node_id": "consolidated_revenue",
                    "anchor_ratio": 0.05,
                },
                "links": {
                    "income_statement": ["revenue"],
                    "balance_sheet": ["deferred_revenue"],
                    "cash_flow_statement": ["workingCapitalCashChange"],
                    "disclosure_notes": ["表内已收未确认合同负债随营收同比例结转"],
                },
            },
            "lease_rou_and_liab": {
                "roll": {"mode": "schedule"},
                "lease_interest_rate": 0.04,
                "annual_lease_principal_payment": 0.2,
                "annual_new_lease_additions": 0.2,
                "links": {
                    "income_statement": ["sgaExpense (amortRou)", "leaseFinanceInterest"],
                    "balance_sheet": ["lease_rou_assets", "lease_liabilities"],
                    "cash_flow_statement": [
                        "usGaapLeasePrincipalAdj"
                        if accounting_profile == "US_GAAP"
                        else "ifrsLeasePrincipalPaid"
                    ],
                    "disclosure_notes": [f"严格遵循 {accounting_profile} 租赁现金流分类准则"],
                },
            },
            "sbc": {
                "roll": {"mode": "schedule"},
                "links": {
                    "income_statement": ["cogs", "rdExpense", "sgaExpense", "sbcExpense"],
                    "balance_sheet": ["paid_in_capital_and_apic", "retained_earnings"],
                    "cash_flow_statement": ["sbcAddBack (GAAP OCF only; not added back in DCF UFCF)"],
                    "disclosure_notes": ["估值仅用当前完全稀释股本且 UFCF 不加回 SBC"],
                },
            },
            "financing_and_dividends": {
                "roll": {"mode": "schedule"},
                "links": {
                    "income_statement": ["interestExpense"],
                    "balance_sheet": ["notes_and_bank_debt", "retained_earnings"],
                    "cash_flow_statement": ["cffTotal"],
                    "disclosure_notes": ["期初余额计息，现金为唯一平衡项"],
                },
            },
            "other_buckets": {
                "roll": {"mode": "flat"},
                "links": {
                    "income_statement": [],
                    "balance_sheet": [
                        "other_current_assets",
                        "other_non_current_assets",
                        "other_current_liabilities",
                        "other_non_current_liabilities",
                        "other_equity_and_oci",
                    ],
                    "cash_flow_statement": ["workingCapitalCashChange"],
                    "disclosure_notes": ["余项桶显式可见，无隐藏 plug"],
                },
            },
        },
        "anchor_balance_sheet": {
            "anchor_date": "2025-12-31",
            "cash_and_equivalents": mcell(8.0, "stock"),
            "short_term_investments": mcell(2.0, "stock"),
            "accounts_receivable": mcell(2.5, "stock"),
            "inventory": mcell(1.5, "stock"),
            "other_current_assets": mcell(1.0, "stock"),
            "ppe_net": mcell(10.0, "stock"),
            "lease_rou_assets": mcell(1.0, "stock"),
            "intangibles_and_goodwill": mcell(2.0, "stock"),
            "other_non_current_assets": mcell(2.0, "stock"),
            "total_assets": mcell(30.0, "stock"),
            "accounts_payable": mcell(2.0, "stock"),
            "deferred_revenue": mcell(1.0, "stock"),
            "other_current_liabilities": mcell(1.0, "stock"),
            "notes_and_bank_debt": mcell(4.0, "stock"),
            "sale_leaseback_debt": mcell(0.0, "stock"),
            "lease_liabilities": mcell(1.0, "stock"),
            "other_non_current_liabilities": mcell(1.0, "stock"),
            "total_liabilities": mcell(10.0, "stock"),
            "paid_in_capital_and_apic": mcell(8.0, "stock"),
            "retained_earnings": mcell(12.0, "stock"),
            "other_equity_and_oci": mcell(0.0, "stock"),
            "total_equity": mcell(20.0, "stock"),
        },
        "historical_periods": {
            "FY23A": {
                "revenue": mcell(14.0),
                "cogs": mcell(8.4),
                "gross_profit": mcell(5.6),
                "rd_expense": mcell(1.4),
                "sga_expense": mcell(1.7),
                "impairment_expense": mcell(0.0),
                "operating_income": mcell(2.5),
                "interest_income": mcell(0.2),
                "interest_expense": mcell(0.2),
                "other_non_op_income": mcell(0.0),
                "income_tax_expense": mcell(0.5),
                "net_income": mcell(2.0),
                "da_total": mcell(1.0),
                "sbc_expense": mcell(0.3),
                "gaap_ocf": mcell(3.1),
                "capex": mcell(1.6),
                "fcf": mcell(1.5, "flow", "modeled", src_model, 3, is_backsolved=True, derivation_formula="gaap_ocf 3.1 - capex 1.6"),
                "cash_and_investments": mcell(7.0, "stock"),
                "total_debt": mcell(4.0, "stock"),
                "total_assets": mcell(24.0, "stock"),
                "total_liabilities": mcell(8.5, "stock"),
                "total_equity": mcell(15.5, "stock"),
            },
            "FY24A": {
                "revenue": mcell(17.0),
                "cogs": mcell(10.2),
                "gross_profit": mcell(6.8),
                "rd_expense": mcell(1.7),
                "sga_expense": mcell(2.0),
                "impairment_expense": mcell(0.0),
                "operating_income": mcell(3.1),
                "interest_income": mcell(0.25),
                "interest_expense": mcell(0.2),
                "other_non_op_income": mcell(0.0),
                "income_tax_expense": mcell(0.63),
                "net_income": mcell(2.52),
                "da_total": mcell(1.2),
                "sbc_expense": mcell(0.35),
                "gaap_ocf": mcell(3.9),
                "capex": mcell(1.9),
                "fcf": mcell(2.0, "flow", "modeled", src_model, 3, is_backsolved=True, derivation_formula="gaap_ocf 3.9 - capex 1.9"),
                "cash_and_investments": mcell(8.5, "stock"),
                "total_debt": mcell(4.0, "stock"),
                "total_assets": mcell(27.0, "stock"),
                "total_liabilities": mcell(9.2, "stock"),
                "total_equity": mcell(17.8, "stock"),
            },
            "FY25A": {
                "revenue": mcell(20.0),
                "cogs": mcell(12.0),
                "gross_profit": mcell(8.0),
                "rd_expense": mcell(2.0),
                "sga_expense": mcell(2.2),
                "impairment_expense": mcell(0.0),
                "operating_income": mcell(3.8),
                "interest_income": mcell(0.3),
                "interest_expense": mcell(0.2),
                "other_non_op_income": mcell(0.0),
                "income_tax_expense": mcell(0.78),
                "net_income": mcell(3.12),
                "da_total": mcell(1.4),
                "sbc_expense": mcell(0.4),
                "gaap_ocf": mcell(4.7),
                "capex": mcell(2.2),
                "fcf": mcell(2.5, "flow", "modeled", src_model, 3, is_backsolved=True, derivation_formula="gaap_ocf 4.7 - capex 2.2"),
                "cash_and_equivalents": mcell(8.0, "stock"),
                "short_term_investments": mcell(2.0, "stock"),
                "cash_and_investments": mcell(10.0, "stock"),
                "ppe_net": mcell(10.0, "stock"),
                "deferred_revenue": mcell(1.0, "stock"),
                "total_debt": mcell(5.0, "stock"),
                "total_assets": mcell(30.0, "stock"),
                "total_liabilities": mcell(10.0, "stock"),
                "total_equity": mcell(20.0, "stock"),
            },
        },
    }

    # 8. model/valuation.json
    valuation_json: dict[str, Any] = {
        "shard": "valuation",
        "wacc_node_id": "d_wacc_pct",
        "terminal_growth_node_id": "d_terminal_growth_pct",
        "fade_years_node_id": "d_fade_years",
        "max_fade_years": 15,
        "unlevered_tax_rate_node_id": "d_effective_tax_rate_pct",
        "intangibles_owner_segment_id": "core_product",
        "segments_sotp": [
            {
                "segment_id": "core_product",
                "label": arch_cfg["core_seg_label"],
                "wacc_delta_bps": 0,
                "steady_state_ebit_margin_node_id": "d_core_steady_margin_pct",
                "steady_state_capex_to_rev_node_id": "d_core_steady_capex_pct",
                "steady_state_da_to_capex_ratio": 0.95,
                "steady_state_nwc_to_delta_rev": 0.02,
            },
            {
                "segment_id": "services_platform",
                "label": arch_cfg["svc_seg_label"],
                "wacc_delta_bps": -40,
                "steady_state_ebit_margin_node_id": "d_svc_steady_margin_pct",
                "steady_state_capex_to_rev_node_id": "d_svc_steady_capex_pct",
                "steady_state_da_to_capex_ratio": 0.95,
                "steady_state_nwc_to_delta_rev": -0.01,
            },
        ],
        "ev_to_equity_bridge": [
            {
                "id": "bridge_cash_and_st_inv",
                "label": f"加：现金及短期理财投资 ({10.0:.2f} {m_label})",
                "balance_sheet_slot": "cash_and_investments",
                "sign": 1,
                "cell": mcell(10.0, "stock"),
            },
            {
                "id": "bridge_notes_bank_debt",
                "label": f"减：计息票据与银行借款 ({4.0:.2f} {m_label})",
                "balance_sheet_slot": "notes_and_bank_debt",
                "sign": -1,
                "cell": mcell(4.0, "stock"),
            },
            {
                "id": "bridge_lease_liabilities",
                "label": f"减：表内租赁负债 ({1.0:.2f} {m_label})",
                "balance_sheet_slot": "lease_liabilities",
                "sign": -1,
                "cell": mcell(1.0, "stock"),
            },
        ],
        "strategic_factors": [
            {
                "id": "factor_second_curve_scale",
                "label": "第二增长曲线规模突破",
                "mechanism": "若新一代产品/区域扩展超预期，2030E 目标规模提升至 2,350 单元。",
                "outcomes": [
                    {
                        "id": "steady_base",
                        "label": "基线稳步爬坡",
                        "description": "按 1,800 单元中性目标稳步推进。",
                        "is_baseline": True,
                        "default_probability": 0.65,
                        "valve_overrides": {},
                    },
                    {
                        "id": "scale_breakout",
                        "label": "第二曲线加速放量",
                        "description": "目标规模抬升至 2,350 单元且降本提前至 2027 年。",
                        "is_baseline": False,
                        "default_probability": 0.35,
                        "probability_valve_id": "v_prob_expansion_breakout",
                        "valve_overrides": {
                            "v_active_units_target": 2350,
                            "v_nextgen_launch_year": 2027,
                        },
                    },
                ],
            },
            {
                "id": "factor_pricing_pressure",
                "label": "行业价格战与毛利承压风险",
                "mechanism": "反映同业供给过剩触发单点售价下探的左尾负面冲击。",
                "outcomes": [
                    {
                        "id": "pricing_stable",
                        "label": "竞争格局平稳",
                        "description": "维持基准单点价差结构。",
                        "is_baseline": True,
                        "default_probability": 0.75,
                        "valve_overrides": {},
                    },
                    {
                        "id": "price_war_left_tail",
                        "label": "价格战左尾承压",
                        "description": "单点售价下探 12%，显著压缩单点毛利与扩张意愿。",
                        "is_baseline": False,
                        "default_probability": 0.25,
                        "probability_valve_id": "v_prob_margin_compression",
                        "valve_overrides": {
                            "v_unit_price": round(unit_price_default * 0.88, 3),
                        },
                    },
                ],
            },
        ],
    }
    if reporting_ccy != trading_ccy:
        valuation_json["fx_conversion"] = {
            "rate_node_id": "d_fx_rate",
            "source_currency": reporting_ccy,
            "target_currency": trading_ccy,
            "formula_expression": f'fx(fair_value_per_share_reporting, d_fx_rate, "{trading_ccy}")',
        }

    # 9. scene.json
    s1_bindings = [
        {"visual_prop": "primary_scale_count", "dsl_expression": "c_active_units", "unit_display": "单元"},
        {"visual_prop": "primary_capacity_ceiling", "dsl_expression": "d_capacity_ceiling", "unit_display": "上限"},
    ]
    s1_scene: dict[str, Any] = {
        "template_id": arch_cfg["s1_template"],
        "template_params": {
            "max_instanced_count": 12000,
            "primary_scale_label": arch_cfg["s1_scale_label"],
            "continuous_idle_rotation": True,
        },
        "five_axis_boundary": {
            "product_scope": f"{name}核心产品与衍生高频服务组合",
            "geography": "核心本土市场与高潜力国际市场",
            "customer_segment": "核心付费企业与终端消费客户群",
            "time_basis": "单年度营业收入口径（2026E–2030E）",
            "unit_basis": f"{reporting_ccy} ({m_label} / 年)",
        },
        "funnel_stages": [
            {
                "id": "tam_narrative",
                "tier": "NARRATIVE_TAM",
                "label": f"广义行业叙事总盘 (500 {m_label})",
                "dsl_expression": "500",
                "physical_bottleneck_note": "包含未细分边缘品类，需去水分",
                "source_id": src_model,
            },
            {
                "id": "tam_audited",
                "tier": "AUDITED_TAM",
                "label": f"去水分核心可触达市场 TAM (180 {m_label})",
                "dsl_expression": "180",
                "physical_bottleneck_note": "聚焦公司实际竞争价格带与技术规格",
                "source_id": src_model,
            },
            {
                "id": "sam_serviceable",
                "tier": "SAM",
                "label": "物理供给天花板对应可服务市场 SAM",
                "dsl_expression": "d_capacity_ceiling * d_unit_price",
                "physical_bottleneck_note": "受产能/网络覆盖天花板约束",
                "source_id": src_model,
            },
            {
                "id": "som_captured",
                "tier": "SOM",
                "label": f"{name}沙盘推演实际捕获营收 SOM",
                "dsl_expression": "consolidated_revenue",
                "physical_bottleneck_note": "由滞后扩张飞轮与单点定价实时耦合汇总",
                "source_id": src_filing,
            },
        ],
        "visual_bindings": s1_bindings,
    }
    if arch_cfg["s1_terrain_zones"] is not None:
        s1_scene["terrain_zones"] = [
            {
                "zone_id": zid,
                "code_label": code,
                "title": title,
                "subtitle": sub,
                "stores_visual_prop": "primary_scale_count",
                "ceiling_visual_prop": "primary_capacity_ceiling",
                "accent_tone": tone,
                "terrain_archetype": t_arch,
                "unit_label": "单元",
            }
            for (zid, code, title, sub, tone, t_arch) in arch_cfg["s1_terrain_zones"]
        ]

    # S2 Value Chain (6 entities: 3 upstream, 1 midstream_core, 2 downstream -> >=5 entities, >=4 edges)
    facs = arch_cfg["s2_facilities"]
    s2_entities = [
        {
            "id": f"ent_{slug}_up_1",
            "name": facs[0][1],
            "country_or_region": facs[0][2],
            "stage": "upstream",
            "role_summary": "上游核心材料与关键器件直供商",
            "contract_or_share_detail": "按一手披露替换具体上市供应商名称与采购占比",
            "leader_line_dock_side": "left",
            "anchor_slot_id": "up_slot_1",
            "facility_archetype": facs[0][0],
            "evidence_confidence": {"level": "medium", "score": 0.75, "source_refs": [src_model]},
        },
        {
            "id": f"ent_{slug}_up_2",
            "name": facs[1][1],
            "country_or_region": facs[1][2],
            "stage": "upstream",
            "role_summary": "上游核心模组与制造装备配套商",
            "contract_or_share_detail": "按年报或招股书补齐真实具名合作伙伴",
            "leader_line_dock_side": "left",
            "anchor_slot_id": "up_slot_2",
            "facility_archetype": facs[1][0],
            "evidence_confidence": {"level": "medium", "score": 0.75, "source_refs": [src_model]},
        },
        {
            "id": f"ent_{slug}_up_3",
            "name": facs[2][1],
            "country_or_region": facs[2][2],
            "stage": "upstream",
            "role_summary": "上游能源与基础辅材保障体系",
            "contract_or_share_detail": "按招股书或研报补齐产地与协议条款",
            "leader_line_dock_side": "left",
            "anchor_slot_id": "up_slot_3",
            "facility_archetype": facs[2][0],
            "evidence_confidence": {"level": "medium", "score": 0.7, "source_refs": [src_model]},
        },
        {
            "id": f"ent_{slug}_core",
            "name": f"{name}核心整合运营中枢",
            "ticker_or_code": ticker,
            "country_or_region": facs[3][2],
            "stage": "midstream_core",
            "role_summary": "核心自研自产、平台调度与全栈垂直整合中心",
            "contract_or_share_detail": "内部降本增效核心节点，连接上游直采与下游规模变现",
            "leader_line_dock_side": "top",
            "anchor_slot_id": "mid_core_hub",
            "facility_archetype": facs[3][0],
            "evidence_confidence": {"level": "verified", "score": 0.95, "source_refs": [src_filing]},
        },
        {
            "id": f"ent_{slug}_down_1",
            "name": facs[4][1],
            "country_or_region": facs[4][2],
            "stage": "downstream",
            "role_summary": "下游核心主力变现渠道与大客户集群",
            "contract_or_share_detail": "按财报前五大客户或渠道分布补齐实数",
            "leader_line_dock_side": "right",
            "anchor_slot_id": "down_slot_1",
            "facility_archetype": facs[4][0],
            "evidence_confidence": {"level": "high", "score": 0.85, "source_refs": [src_filing]},
        },
        {
            "id": f"ent_{slug}_down_2",
            "name": facs[5][1],
            "country_or_region": facs[5][2],
            "stage": "downstream",
            "role_summary": "下游高毛利增值服务与海外生态拓展通道",
            "contract_or_share_detail": "复用核心基础设施贡献第二增长曲线",
            "leader_line_dock_side": "right",
            "anchor_slot_id": "down_slot_2",
            "facility_archetype": facs[5][0],
            "evidence_confidence": {"level": "medium", "score": 0.75, "source_refs": [src_model]},
        },
    ]
    s2_edges = [
        {
            "id": f"edge_{slug}_u1_core",
            "from_entity_id": s2_entities[0]["id"],
            "to_entity_id": s2_entities[3]["id"],
            "relation_type": "direct_supply_contract",
            "label": "核心上游直供",
            "relation_strength": "tier1",
            "evidence_confidence": {"level": "medium", "score": 0.75, "source_refs": [src_model]},
        },
        {
            "id": f"edge_{slug}_u2_core",
            "from_entity_id": s2_entities[1]["id"],
            "to_entity_id": s2_entities[3]["id"],
            "relation_type": "certified_component",
            "label": "关键模组配套",
            "relation_strength": "tier1",
            "evidence_confidence": {"level": "medium", "score": 0.75, "source_refs": [src_model]},
        },
        {
            "id": f"edge_{slug}_u3_core",
            "from_entity_id": s2_entities[2]["id"],
            "to_entity_id": s2_entities[3]["id"],
            "relation_type": "foundry_or_processing",
            "label": "基础原料与能源保障",
            "relation_strength": "tier2",
            "evidence_confidence": {"level": "medium", "score": 0.7, "source_refs": [src_model]},
        },
        {
            "id": f"edge_{slug}_core_d1",
            "from_entity_id": s2_entities[3]["id"],
            "to_entity_id": s2_entities[4]["id"],
            "relation_type": "customer_offtake",
            "label": "主力产品与交付变现",
            "relation_strength": "tier1",
            "evidence_confidence": {"level": "verified", "score": 0.95, "source_refs": [src_filing]},
        },
        {
            "id": f"edge_{slug}_core_d2",
            "from_entity_id": s2_entities[3]["id"],
            "to_entity_id": s2_entities[5]["id"],
            "relation_type": "customer_offtake",
            "label": "高频服务与生态变现",
            "relation_strength": "tier1",
            "evidence_confidence": {"level": "high", "score": 0.85, "source_refs": [src_model]},
        },
    ]

    # S3 Peer Arena (4 peers)
    peer_specs = [
        (f"peer_{slug}_subject", name, f"{name}主力标准架构", ticker, True, 80.0 if arch_cfg["s3_ruler_unit"] == "m" else 35.0, 7.0 if arch_cfg["s3_ruler_unit"] == "m" else 5.0, 0.80, 1000, unit_price_default),
        (f"peer_{slug}_comp_a", "行业头部对手 A", "规模化传统领军架构", "PEER-A", False, 68.0 if arch_cfg["s3_ruler_unit"] == "m" else 48.0, 6.2 if arch_cfg["s3_ruler_unit"] == "m" else 6.0, 0.55, 780, round(unit_price_default * 1.15, 2)),
        (f"peer_{slug}_comp_b", "区域垂直对手 B", "细分高毛利聚焦方案", "PEER-B", False, 54.0 if arch_cfg["s3_ruler_unit"] == "m" else 40.0, 5.4 if arch_cfg["s3_ruler_unit"] == "m" else 5.2, 0.40, 520, round(unit_price_default * 1.25, 2)),
        (f"peer_{slug}_comp_c", "重资产外包对照 C", "外采组装一次性构型对照", "PEER-C", False, 44.0 if arch_cfg["s3_ruler_unit"] == "m" else 95.0, 4.6 if arch_cfg["s3_ruler_unit"] == "m" else 9.0, 0.15, 310, round(unit_price_default * 1.45, 2)),
    ]
    s3_peers = []
    for idx, (pid, cname, pform, pticker, is_sub, h_or_a, w_or_d, reuse, cap_v, price_v) in enumerate(peer_specs):
        p_entry: dict[str, Any] = {
            "id": pid,
            "company_name": cname,
            "product_or_format_name": pform,
            "ticker": pticker,
            "is_subject_company": is_sub,
            "physical_height_or_area_m": h_or_a,
            "physical_width_or_diameter_m": w_or_d,
            "reusable_or_self_owned_ratio": reuse,
            "capacity_metric_value": cell(cap_v, "1", 1, None, "stock", 0, src_model, "industry"),
            "unit_price_or_cost_value": cell(price_v, "currency", s6_scale, reporting_ccy, "stock", 2, src_model, "industry"),
            "annual_volume_note": "按最新年报与同业数据库补齐年度实绩与盈利口径",
            "moat_differentiation_note": "垂直整合与单位成本领先" if is_sub else "同业结构对照标杆",
        }
        if arch_cfg["s3_needs_cad"]:
            p_entry["cad_profile"] = make_cad_profile(pticker.upper(), is_sub, idx)
        s3_peers.append(p_entry)

    # S6 Capsules (2 capsules, 3 parts each, 31-deg isometric explode recipe for guaranteed 8-BFS separation)
    s6_capsules = []
    s5_hotspots = []
    part_offsets = [(-0.154, 0.093), (0.0, 0.0), (0.154, -0.093)]
    principal_deg = 31
    bom_weights = [0.45, 0.35, 0.20]
    anchor_uvs = [(0.41, 0.55), (0.50, 0.50), (0.59, 0.45)]

    for c_idx, (cap_id, cap_title, cap_sub, part_tuples) in enumerate(arch_cfg["s6_capsules"]):
        parts = []
        for p_idx, (p_id, p_label, ill_kind, r_tag) in enumerate(part_tuples):
            parts.append(
                {
                    "part_id": p_id,
                    "label": p_label,
                    "depth_sort_order": p_idx,
                    "explode_offset_uv": list(part_offsets[p_idx]),
                    "leader_anchor_uv": list(anchor_uvs[p_idx]),
                    "outline": True,
                    "illustration_kind": ill_kind,
                    "bom_cost_dsl_expression": f"unit_effective_cash_cost * {bom_weights[p_idx]}",
                    "reusable_tag": r_tag,
                    "supplier_entity_ids": [s2_entities[p_idx % 3]["id"]],
                }
            )
        s6_capsules.append(
            {
                "capsule_id": cap_id,
                "title": cap_title,
                "subtitle": cap_sub,
                "cost_display_unit": s6_unit,
                "master_exploded_sheet_asset": f"assets/{slug}/{cap_id}_exploded_master.png",
                "expected_connected_components": len(parts),
                "explode_principal_axis_deg": principal_deg,
                "bbox_norm": [0.10, 0.12, 0.80, 0.76],
                "registration_keypoints": [
                    {"keypoint_id": f"{cap_id}_kp_top", "label": "顶部结构基准点", "proxy_pos_3d": [1.2031, 0.04, 3.5274], "master_uv_2d": [0.24, 0.66]},
                    {"keypoint_id": f"{cap_id}_kp_mid", "label": "核心装配中心点", "proxy_pos_3d": [3.3631, 1.3, 2.4474], "master_uv_2d": [0.50, 0.5038]},
                    {"keypoint_id": f"{cap_id}_kp_bot", "label": "底部支撑基座点", "proxy_pos_3d": [5.5231, 2.56, 1.3674], "master_uv_2d": [0.76, 0.3476]},
                ],
                "fallback_dual_hotspots": {
                    "assembled_asset": f"assets/{slug}/{cap_id}_assembled.png",
                    "exploded_asset": f"assets/{slug}/{cap_id}_exploded.png",
                },
                "parts": parts,
                "summary_metrics": [
                    {"visual_prop": "unit_cash_gross_profit", "dsl_expression": "unit_cash_gross_profit", "unit_display": s6_unit},
                    {"visual_prop": "unit_payback_periods", "dsl_expression": "unit_payback_periods", "unit_display": "年回本"},
                ],
            }
        )
        station_arch, hs_label = arch_cfg["s5_stations"][c_idx]
        s5_hotspots.append(
            {
                "hotspot_id": f"hs_{cap_id}",
                "label": hs_label,
                "target_s6_capsule_id": cap_id,
                "anchor_part_id": parts[1]["part_id"],
                "station_archetype": station_arch,
                "pill_offset_uv": [-0.12 if c_idx == 0 else 0.08, 0.16 if c_idx == 0 else -0.12],
                "leader_target_offset_3d": [0.0, 0.25, 0.0],
            }
        )

    s3_scene_obj: dict[str, Any] = {
        "template_id": arch_cfg["s3_template"],
        "metric_ruler_unit": arch_cfg["s3_ruler_unit"],
        "peers": s3_peers,
        "visual_bindings": [],
    }
    if arch_cfg.get("s3_arena_labels"):
        s3_scene_obj["arena_labels"] = arch_cfg["s3_arena_labels"]

    scene_json: dict[str, Any] = {
        "schema_version": "2.2.0",
        "default_theme": "modern_blueprint",
        "min_desktop_viewport_px": 1280,
        "s1_market_space": s1_scene,
        "s2_value_chain": {
            "template_id": "ft_isometric_supply_chain_3d",
            "stage_band_labels": arch_cfg["s2_bands"],
            "entities": s2_entities,
            "edges": s2_edges,
            "margin_capture_comparison": {
                "title": f"传统外采组装模式 vs {name}垂直整合单点成本对比",
                "outsourced_benchmark_label": "传统多层外包行业基准",
                "outsourced_unit_cost": cell(
                    round(unit_cost_default * 1.28, 2),
                    "currency",
                    s6_scale,
                    reporting_ccy,
                    "stock",
                    2,
                    src_model,
                    "industry",
                ),
                "integrated_company_label": f"{name}垂直整合自控单点成本",
                "integrated_cost_dsl_expression": "unit_effective_cash_cost",
                "cost_saving_summary": "剔除中间层毛利截留，构筑约 22% 单点成本优势。",
            },
            "visual_bindings": [
                {"visual_prop": "unit_cash_margin", "dsl_expression": "unit_cash_margin_pct", "unit_display": "%"}
            ],
        },
        "s3_peer_arena": s3_scene_obj,
        "s4_company_ledger": {
            "template_id": "deterministic_balanced_sankey_2d",
            "supports_carveout_toggle": False,
            "off_statement_metric_ids": ["off_bs_backlog_or_gmv"],
            "visual_bindings": [
                {"visual_prop": "consolidated_rev_display", "dsl_expression": "consolidated_revenue", "unit_display": m_label}
            ],
        },
        "s5_scaling_bridge": {
            "template_id": arch_cfg["s5_template"],
            "template_params": {
                "active_sites_count": 3,
                "vintage_stack_categories": 1,
            },
            "drilldown_hotspots": s5_hotspots,
            "visual_bindings": [
                {"visual_prop": "active_scale_units", "dsl_expression": "c_active_units", "unit_display": "单元"},
                {"visual_prop": "core_vintage_da", "dsl_expression": "vintage_da_core_infra", "unit_display": f"{m_label}/年"},
            ],
        },
        "s6_unit_economics": {
            "template_id": "one_shot_exploded_25d_cutaway",
            "leader_line_safe_side": "left",
            "auto_collapse_left_rail_px": 60,
            "capsules": s6_capsules,
        },
        "due_diligence_prompts": [
            {
                "id": "dd_pricing_power",
                "title": "单点定价权与行业价格战压力测试",
                "risk_summary": "检验单点售价下探 12% 时滞后扩张飞轮与自由现金流抗压能力。",
                "linked_valve_ids": ["v_unit_price", "v_prob_margin_compression"],
                "linked_qualitative_node_id": "q_competitive_moat_risk",
                "source_id": src_model,
            },
            {
                "id": "dd_capex_payback",
                "title": "资本开支强度与折旧年限敏感度检验",
                "risk_summary": "评估高资本开支下 vintage() 折旧对利润率及长期 ROIC 的吞噬幅度。",
                "linked_valve_ids": ["v_capex_intensity_pct", "v_asset_life_years"],
                "source_id": src_model,
            },
            {
                "id": "dd_scale_ceiling",
                "title": "产能天花板与第二曲线商业化节奏",
                "risk_summary": "验证下一代平台推迟或提前落地对 SOTP 与联合情景交互项的影响。",
                "linked_valve_ids": ["v_active_units_target", "v_nextgen_launch_year", "v_prob_expansion_breakout"],
                "source_id": src_model,
            },
        ],
    }

    payloads = {
        "meta.json": meta_json,
        "scene.json": scene_json,
        "model/drivers.json": drivers_json,
        "model/unit.json": unit_json,
        "model/fleet.json": fleet_json,
        "model/segments.json": segments_json,
        "model/scenarios.json": scenarios_json,
        "model/accounting.json": accounting_json,
        "model/valuation.json": valuation_json,
    }
    primary_md = build_primary_filing_markdown(
        slug, name, ticker, exchange, reporting_ccy, m_label, src_filing
    )
    return payloads, primary_md


def write_json(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Scaffold a schema-valid Company Anatomia v2.2 Company Pack."
    )
    parser.add_argument("--engine", required=True, help="Path to the Company Anatomia v2.2 engine repo")
    parser.add_argument("--slug", required=True, help="Kebab-case company slug, e.g. acme-compute")
    parser.add_argument("--name", required=True, help="Chinese short display name")
    parser.add_argument("--ticker", required=True, help="Ticker symbol, e.g. ACME or 09999.HK")
    parser.add_argument("--currency", required=True, choices=("USD", "CNY", "HKD"), help="Reporting currency")
    parser.add_argument(
        "--accounting-profile",
        required=True,
        choices=("US_GAAP", "IFRS_HKFRS16"),
        help="Accounting standard profile",
    )
    parser.add_argument(
        "--archetype",
        required=True,
        choices=tuple(ARCHETYPE_PRESETS.keys()),
        help="Industry archetype preset",
    )
    parser.add_argument("--out-dir", default=None, help="Override packs root directory (defaults to <engine>/packs)")
    parser.add_argument("--primary-doc-out", default=None, help="Override path for starter primary filing markdown")
    parser.add_argument("--name-en", default=None, help="English company name")
    parser.add_argument("--exchange", default=None, help="Exchange code (NASDAQ/HKEX/SSE/SZSE/NYSE)")
    parser.add_argument("--trading-currency", default=None, choices=("USD", "CNY", "HKD"), help="Trading currency")
    parser.add_argument("--force", action="store_true", help="Overwrite existing pack directory if present")
    args = parser.parse_args(argv)

    if not SLUG_RE.fullmatch(args.slug):
        print(f"[FAIL] Invalid --slug '{args.slug}': must match ^[a-z0-9-]+$", file=sys.stderr)
        return 1

    engine_dir = Path(args.engine).resolve()
    packs_root = Path(args.out_dir).resolve() if args.out_dir else (engine_dir / "packs")
    pack_dir = packs_root / args.slug

    if pack_dir.exists() and not args.force:
        print(f"[FAIL] Pack directory already exists: {pack_dir} (pass --force to overwrite)", file=sys.stderr)
        return 1

    slug_pascal = slug_to_pascal(args.slug)
    if args.primary_doc_out:
        primary_doc_path = Path(args.primary_doc_out).resolve()
    else:
        primary_doc_path = packs_root.parent / "docs" / "primary_filings" / f"00_{slug_pascal}_PRIMARY.md"

    payloads, primary_md = generate_pack_payloads(args)

    for rel_path, obj in payloads.items():
        write_json(pack_dir / rel_path, obj)

    primary_doc_path.parent.mkdir(parents=True, exist_ok=True)
    if not primary_doc_path.exists() or args.force:
        primary_doc_path.write_text(primary_md, encoding="utf-8")

    print(f"[PASS] Scaffolded Company Anatomia v2.2 Pack at: {pack_dir}")
    print(f"[PASS] Wrote starter primary filing extract at: {primary_doc_path}")
    print("")
    print("Next steps to register and verify:")
    print(f"  1. Replace starter baseline numbers in {primary_doc_path.name} and packs/{args.slug}/ with primary filings.")
    print(f"  2. Register '{args.slug}' in {engine_dir / 'web' / 'packs' / 'registry.ts'}:")
    print("     - Import meta.json, scene.json, and 7 model/*.json shards")
    print("     - Extend BenchmarkCompanySlug, BENCHMARK_COMPANY_SLUGS, RAW_PACK_BUNDLES, isRegisteredCompanySlug()")
    print(f"  3. If >=3 companies are registered, update collapsed quick-toggle in {engine_dir / 'web' / 'components' / 'layout' / 'LeftNavigationRail.tsx'}.")
    print("  4. Run full-chain validation:")
    print(f'     python -X utf8 scripts/validate_pack.py --engine "{engine_dir}" --pack "{args.slug}" --port 4196')
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
