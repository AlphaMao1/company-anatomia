import { z } from 'zod';
import { PeerPhysicalArenaEntry, S3PeerArenaSceneSchema } from '../../src/schema/scene.js';
import { formatFiniteNumber, formatMoneyInScale } from './formatters.js';
import type { UiLang } from '../i18n/uiStrings.js';

type S3SceneSpec = z.infer<typeof S3PeerArenaSceneSchema>;

export interface ResolvedS3ArenaLabels {
  readonly rulerBadgeLabel: string;
  readonly subjectModelHeading: string;
  readonly ratioKpiHeading: string;
  readonly negativeBenchmarkBadge: string;
  readonly capacityBarLabel: string;
  readonly unitEconomicsBarLabel: string;
  readonly ratioShortLabel: string;
  readonly ratioShareLabel: string;
  readonly capacityUnitFallback: string;
}

/**
 * Single source of truth resolving S3 Peer Arena domain labels from typed `scene.s3_peer_arena.arena_labels`,
 * falling back cleanly to compute-campus / aerospace / retail defaults in both `zh` (verbatim) and `en` (A-01).
 */
export function resolveS3ArenaLabels(
  s3: S3SceneSpec,
  lang: UiLang = 'zh',
): ResolvedS3ArenaLabels {
  const custom = s3.arena_labels;
  if (custom) {
    return {
      rulerBadgeLabel: custom.ruler_badge_label,
      subjectModelHeading: custom.subject_model_heading,
      ratioKpiHeading: custom.ratio_kpi_heading,
      negativeBenchmarkBadge: custom.negative_benchmark_badge,
      capacityBarLabel: custom.capacity_bar_label,
      unitEconomicsBarLabel: custom.unit_economics_bar_label,
      ratioShortLabel: custom.ratio_short_label,
      ratioShareLabel:
        lang === 'en' ? `${custom.ratio_short_label} Ratio` : `${custom.ratio_short_label}比`,
      capacityUnitFallback:
        s3.template_id === 'store_format_chessboard_1to1_3d'
          ? lang === 'en'
            ? ' stores'
            : '家'
          : '',
    };
  }

  if (s3.template_id === 'compute_campus_arena_1to1_3d') {
    if (lang === 'en') {
      return {
        rulerBadgeLabel: 'AI Module m²',
        subjectModelHeading: 'Flagship Architecture / Module',
        ratioKpiHeading: 'Full-Stack Owned & Liquid Ratio',
        negativeBenchmarkBadge: 'Heavy-Asset Low-GM',
        capacityBarLabel: 'Active AI Grid Scale',
        unitEconomicsBarLabel: 'Annual Rev / MW',
        ratioShortLabel: 'Full-Stack',
        ratioShareLabel: 'Full-Stack Ratio',
        capacityUnitFallback: '',
      };
    }
    return {
      rulerBadgeLabel: '智算模组 ㎡',
      subjectModelHeading: '本标的主力架构 / 模组',
      ratioKpiHeading: '全栈自建与绿电液冷比',
      negativeBenchmarkBadge: '重资产低毛利反例',
      capacityBarLabel: '智算并网规模',
      unitEconomicsBarLabel: '单 MW 年化产值',
      ratioShortLabel: '全栈自建',
      ratioShareLabel: '全栈自建比',
      capacityUnitFallback: '',
    };
  }

  if (s3.metric_ruler_unit === 'm') {
    if (lang === 'en') {
      return {
        rulerBadgeLabel: 'Metric m',
        subjectModelHeading: 'Subject Vehicle / Format',
        ratioKpiHeading: 'Reusability Ratio',
        negativeBenchmarkBadge: 'Expendable / High-Rent',
        capacityBarLabel: 'LEO Payload',
        unitEconomicsBarLabel: 'Launch Price',
        ratioShortLabel: 'Reuse',
        ratioShareLabel: 'Reusable Ratio',
        capacityUnitFallback: '',
      };
    }
    return {
      rulerBadgeLabel: '米制 m',
      subjectModelHeading: '本标的主力型号 / 店型',
      ratioKpiHeading: '可回收复用比例',
      negativeBenchmarkBadge: '报废/高租',
      capacityBarLabel: 'LEO 运力',
      unitEconomicsBarLabel: '入轨单价',
      ratioShortLabel: '复用',
      ratioShareLabel: '可复用比',
      capacityUnitFallback: '',
    };
  }

  if (lang === 'en') {
    return {
      rulerBadgeLabel: 'Standard Store m²',
      subjectModelHeading: 'Subject Format',
      ratioKpiHeading: 'In-House Ingredient Ratio',
      negativeBenchmarkBadge: 'Heavy-Rent Loss',
      capacityBarLabel: 'Global Stores',
      unitEconomicsBarLabel: 'Core Cup ASP',
      ratioShortLabel: 'In-House',
      ratioShareLabel: 'In-House Supply Ratio',
      capacityUnitFallback: ' stores',
    };
  }

  return {
    rulerBadgeLabel: '标准店 ㎡',
    subjectModelHeading: '本标的主力型号 / 店型',
    ratioKpiHeading: '核心食材自产率',
    negativeBenchmarkBadge: '报废/高租',
    capacityBarLabel: '全球门店',
    unitEconomicsBarLabel: '主力杯单价',
    ratioShortLabel: '自产',
    ratioShareLabel: '自产供应链比',
    capacityUnitFallback: '家',
  };
}

export function isNegativeBenchmarkPeer(
  peer: PeerPhysicalArenaEntry,
  s3: S3SceneSpec,
): boolean {
  if (s3.template_id === 'compute_campus_arena_1to1_3d') {
    return peer.reusable_or_self_owned_ratio <= 0.35 || peer.physical_height_or_area_m >= 120;
  }
  if (s3.metric_ruler_unit === 'm') {
    return peer.reusable_or_self_owned_ratio === 0;
  }
  return peer.reusable_or_self_owned_ratio === 0 || peer.physical_height_or_area_m >= 120;
}

export function formatPeerCapacityValueText(
  peer: PeerPhysicalArenaEntry,
  s3: S3SceneSpec,
  compact: boolean = false,
  lang: UiLang = 'zh',
): string {
  const capVal = peer.capacity_metric_value.value ?? 0;
  const rawUnit = peer.capacity_metric_value.unit;
  const numStr = formatFiniteNumber(capVal, capVal >= 100 ? 0 : 1);
  if (rawUnit === '1') {
    if (s3.template_id === 'store_format_chessboard_1to1_3d' && !s3.arena_labels) {
      if (lang === 'en') {
        return compact ? `${numStr} st.` : `${numStr} stores`;
      }
      return compact ? `${numStr}店` : `${numStr} 家门店`;
    }
    return numStr;
  }
  return compact ? `${numStr} ${rawUnit}` : `${numStr} ${rawUnit}`;
}

export function formatPeerUnitEconText(
  peer: PeerPhysicalArenaEntry,
  lang: UiLang = 'zh',
): string {
  const unitVal = peer.unit_price_or_cost_value.value ?? 0;
  if (peer.unit_price_or_cost_value.currency) {
    const decimals = peer.unit_price_or_cost_value.precision >= 2 && unitVal < 10 ? 2 : 1;
    return formatMoneyInScale(
      unitVal,
      peer.unit_price_or_cost_value.scale,
      peer.unit_price_or_cost_value.currency,
      decimals,
      false,
      lang,
    );
  }
  const unitClean = peer.unit_price_or_cost_value.unit.replace(/^USD\//i, '');
  return `$${formatFiniteNumber(unitVal, 0)}/${unitClean}`;
}

export function formatSubjectModelConcise(
  peer: PeerPhysicalArenaEntry | undefined,
  s3: S3SceneSpec,
  lang: UiLang = 'zh',
): string {
  const rawName = (peer?.product_or_format_name ?? '').trim();
  if (!rawName) return '—';
  if (s3.metric_ruler_unit === 'm') {
    if (lang === 'en') {
      return rawName.split(/\s+(?:Super-Heavy|Heavy-Lift|Workhorse|Tri-Core|Expendable)/i)[0]?.trim() || rawName.slice(0, 14);
    }
    return rawName.replace(/[\u4e00-\u9fff].*$/, '').trim() || rawName.slice(0, 12);
  }
  const strippedArea = rawName.replace(/^\d+(?:\.\d+)?\s*(?:㎡|m²)\s*/i, '').trim();
  const primaryClause = strippedArea.split(/\s*[+·/|]\s*/)[0]?.trim() || strippedArea;
  // For retail format names like "高频快取标准加盟档口店", keep concise phrase without awkward mid-word slice
  if (s3.template_id === 'store_format_chessboard_1to1_3d' && !s3.arena_labels) {
    if (lang === 'en') {
      return primaryClause.length > 22 ? `${primaryClause.slice(0, 20).trim()}` : primaryClause;
    }
    return primaryClause.length > 6 ? primaryClause.slice(0, 6) : primaryClause;
  }
  return primaryClause;
}
