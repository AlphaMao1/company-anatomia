import { StandardLayerId, StandardLayerIdSchema } from '../schema/meta.js';
import { ThemeId } from './colorTokens.js';

/**
 * Pure generic full-state deterministic URL query codec (A-01, A-22):
 * Round-trips company identifier, layer, period, snapshot, theme, preset, viewMode,
 * carveout, active S6 capsule, explodeRatio, fadeExpanded, and all non-default valve & table overrides
 * with zero company-slug hardcoding and zero DOM dependency.
 */

export type StageViewMode = 'stage' | 'table';
export type WorkbenchLang = 'zh' | 'en';

export interface GenericSerializableWorkbenchState<TSlug extends string = string> {
  readonly companySlug: TSlug;
  readonly activeLayer: StandardLayerId;
  readonly activePeriodId: string;
  readonly activeSnapshotId: string | null;
  readonly theme: ThemeId;
  readonly lang?: WorkbenchLang;
  readonly activePresetId: string;
  readonly viewMode: StageViewMode;
  readonly s4CarveoutEnabled: boolean;
  readonly activeCapsuleId: string | null;
  readonly explodeRatio: number;
  readonly fadeExpanded: boolean;
  readonly valveOverrides: Readonly<Record<string, number>>;
  readonly tablePeriodOverrides: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

function formatCompactNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Number(n.toFixed(6)).toString();
}

export function serializeGenericWorkbenchQuery<TSlug extends string>(
  state: GenericSerializableWorkbenchState<TSlug>,
  defaultValves?: Readonly<Record<string, number>>,
): string {
  const params = new URLSearchParams();
  params.set('c', state.companySlug);
  params.set('l', state.activeLayer);
  params.set('p', state.activePeriodId);
  if (state.activeSnapshotId) {
    params.set('sn', state.activeSnapshotId);
  }
  params.set('th', state.theme);
  if (state.lang === 'en') {
    params.set('lang', 'en');
  }
  params.set('pr', state.activePresetId);
  if (state.viewMode !== 'stage') {
    params.set('vm', state.viewMode);
  }
  if (state.s4CarveoutEnabled) {
    params.set('cv', '1');
  }
  if (state.activeCapsuleId) {
    params.set('cap', state.activeCapsuleId);
  }
  if (Math.abs(state.explodeRatio - 0.25) > 1e-4) {
    params.set('ex', formatCompactNumber(Math.max(0, Math.min(1, state.explodeRatio))));
  }
  if (state.fadeExpanded) {
    params.set('fd', '1');
  }

  const valveEntries = Object.entries(state.valveOverrides)
    .filter(([vid, val]) => {
      if (!Number.isFinite(val)) return false;
      if (defaultValves && vid in defaultValves) {
        return Math.abs(val - defaultValves[vid]!) > 1e-9;
      }
      return true;
    })
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([vid, val]) => `${vid}:${formatCompactNumber(val)}`);

  if (valveEntries.length > 0) {
    params.set('v', valveEntries.join(';'));
  }

  const tableEntries: string[] = [];
  for (const nodeId of Object.keys(state.tablePeriodOverrides).sort()) {
    const byPeriod = state.tablePeriodOverrides[nodeId];
    if (!byPeriod) continue;
    for (const periodId of Object.keys(byPeriod).sort()) {
      const val = byPeriod[periodId];
      if (val !== undefined && Number.isFinite(val)) {
        tableEntries.push(`${nodeId}@${periodId}:${formatCompactNumber(val)}`);
      }
    }
  }
  if (tableEntries.length > 0) {
    params.set('to', tableEntries.join(';'));
  }

  return params.toString();
}

export function parseGenericWorkbenchQuery<TSlug extends string = string>(
  queryString: string,
  validateSlug?: (raw: string) => raw is TSlug,
): Partial<GenericSerializableWorkbenchState<TSlug>> {
  const clean = queryString.startsWith('?') ? queryString.slice(1) : queryString;
  if (!clean) return {};
  const params = new URLSearchParams(clean);
  const out: {
    companySlug?: TSlug;
    activeLayer?: StandardLayerId;
    activePeriodId?: string;
    activeSnapshotId?: string | null;
    theme?: ThemeId;
    lang?: WorkbenchLang;
    activePresetId?: string;
    viewMode?: StageViewMode;
    s4CarveoutEnabled?: boolean;
    activeCapsuleId?: string | null;
    explodeRatio?: number;
    fadeExpanded?: boolean;
    valveOverrides?: Record<string, number>;
    tablePeriodOverrides?: Record<string, Record<string, number>>;
  } = {};

  const c = params.get('c');
  if (c) {
    if (validateSlug) {
      if (validateSlug(c)) out.companySlug = c;
    } else if (/^[a-z0-9-]+$/.test(c)) {
      out.companySlug = c as TSlug;
    }
  }

  const l = params.get('l');
  if (l) {
    const parsedLayer = StandardLayerIdSchema.safeParse(l);
    if (parsedLayer.success) {
      out.activeLayer = parsedLayer.data;
    }
  }

  const p = params.get('p');
  if (p && /^[A-Za-z0-9_]+$/.test(p)) {
    out.activePeriodId = p;
  }

  const sn = params.get('sn');
  if (sn && /^[A-Za-z0-9_]+$/.test(sn)) {
    out.activeSnapshotId = sn;
  }

  const th = params.get('th');
  if (th === 'studio' || th === 'codex') {
    out.theme = th;
  }

  const lang = params.get('lang');
  if (lang === 'zh' || lang === 'en') {
    out.lang = lang;
  }

  const pr = params.get('pr');
  if (pr && /^[A-Za-z0-9_-]+$/.test(pr)) {
    out.activePresetId = pr;
  }

  const vm = params.get('vm');
  if (vm === 'stage' || vm === 'table') {
    out.viewMode = vm;
  }

  if (params.get('cv') === '1') {
    out.s4CarveoutEnabled = true;
  } else if (params.get('cv') === '0') {
    out.s4CarveoutEnabled = false;
  }

  const cap = params.get('cap');
  if (cap && /^[A-Za-z0-9_-]+$/.test(cap)) {
    out.activeCapsuleId = cap;
  }

  const ex = params.get('ex');
  if (ex !== null) {
    const exNum = Number(ex);
    if (Number.isFinite(exNum)) {
      out.explodeRatio = Math.max(0, Math.min(1, exNum));
    }
  }

  if (params.get('fd') === '1') {
    out.fadeExpanded = true;
  } else if (params.get('fd') === '0') {
    out.fadeExpanded = false;
  }

  const vRaw = params.get('v');
  if (vRaw) {
    const valves: Record<string, number> = {};
    for (const token of vRaw.split(';')) {
      const idx = token.indexOf(':');
      if (idx <= 0) continue;
      const vid = token.slice(0, idx).trim();
      const num = Number(token.slice(idx + 1));
      if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(vid) && Number.isFinite(num)) {
        valves[vid] = num;
      }
    }
    out.valveOverrides = valves;
  }

  const toRaw = params.get('to');
  if (toRaw) {
    const table: Record<string, Record<string, number>> = {};
    for (const token of toRaw.split(';')) {
      const colonIdx = token.indexOf(':');
      const atIdx = token.indexOf('@');
      if (atIdx <= 0 || colonIdx <= atIdx + 1) continue;
      const nodeId = token.slice(0, atIdx).trim();
      const periodId = token.slice(atIdx + 1, colonIdx).trim();
      const num = Number(token.slice(colonIdx + 1));
      if (
        /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(nodeId) &&
        /^[a-zA-Z0-9_]+$/.test(periodId) &&
        Number.isFinite(num)
      ) {
        const bucket = (table[nodeId] ??= {});
        bucket[periodId] = num;
      }
    }
    out.tablePeriodOverrides = table;
  }

  return out;
}
