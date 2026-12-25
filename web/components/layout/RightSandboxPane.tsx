import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  HelpCircle,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Search,
  Sliders,
  X,
} from 'lucide-react';
import {
  sliderTrackToValue,
  ValveOverrideReport,
  valueToSliderTrack,
} from '../../../src/engine/valves.js';
import { ValveSpec } from '../../../src/schema/valves.js';
import { useWorkbenchStore } from '../../store/useWorkbenchStore.js';
import { formatFiniteNumber, formatValveValue } from '../../lib/formatters.js';
import { ValvePopover } from '../common/ValvePopover.js';
import { CellStateBadge } from '../common/EvidenceBadge.js';
import { t, UiLang } from '../../i18n/uiStrings.js';

export const RightSandboxPane: React.FC = () => {
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const evaluation = useWorkbenchStore((s) => s.evaluation);
  const activeLayer = useWorkbenchStore((s) => s.activeLayer);
  const activePeriodId = useWorkbenchStore((s) => s.activePeriodId);
  const lang = useWorkbenchStore((s) => s.lang);
  const activePresetId = useWorkbenchStore((s) => s.activePresetId);
  const pendingPresetConfirmId = useWorkbenchStore((s) => s.pendingPresetConfirmId);
  const rightSandboxCollapsed = useWorkbenchStore((s) => s.rightSandboxCollapsed);
  const isDraggingSlider = useWorkbenchStore((s) => s.isDraggingSlider);
  const sandboxNotice = useWorkbenchStore((s) => s.sandboxNotice);

  const setRightSandboxCollapsed = useWorkbenchStore((s) => s.setRightSandboxCollapsed);
  const requestPresetSwitch = useWorkbenchStore((s) => s.requestPresetSwitch);
  const confirmPresetSwitch = useWorkbenchStore((s) => s.confirmPresetSwitch);
  const cancelPresetSwitch = useWorkbenchStore((s) => s.cancelPresetSwitch);
  const resetAll = useWorkbenchStore((s) => s.resetAll);
  const setValve = useWorkbenchStore((s) => s.setValve);
  const setSliderDragging = useWorkbenchStore((s) => s.setSliderDragging);
  const clearTableOverridesForDriver = useWorkbenchStore((s) => s.clearTableOverridesForDriver);
  const openCausalModalForValve = useWorkbenchStore((s) => s.openCausalModalForValve);
  const clearSandboxNotice = useWorkbenchStore((s) => s.clearSandboxNotice);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [popoverState, setPopoverState] = useState<{
    valve: ValveSpec;
    rect: DOMRect;
  } | null>(null);

  const valves = compiledPack.pack.model.drivers.valves;
  const presets = compiledPack.pack.model.scenarios.presets;
  const meta = compiledPack.pack.meta;
  const cal = meta.calendar;
  const actualIdx = cal.fiscal_years.indexOf(cal.actual_through);
  const periodIdx = cal.fiscal_years.indexOf(activePeriodId);
  const isHistoricalView = periodIdx >= 0 && periodIdx <= actualIdx;

  const reportByValveId = useMemo(() => {
    const map = new Map<string, ValveOverrideReport>();
    for (const r of evaluation.modelEval.driverInputs.valveReports) {
      map.set(r.valveId, r);
    }
    return map;
  }, [evaluation.modelEval.driverInputs.valveReports]);

  const sourceById = useMemo(
    () => new Map(meta.sources.map((s) => [s.source_id, s])),
    [meta.sources],
  );

  // Modified valves list (frozen during active pointer drag so cards NEVER jump under user's cursor, B4!)
  const modifiedValvesLive = useMemo(
    () =>
      valves.filter((v) => {
        const rep = reportByValveId.get(v.id);
        return Boolean(rep?.isModifiedFromDefault || (rep?.overriddenYearCount ?? 0) > 0);
      }),
    [valves, reportByValveId],
  );
  const frozenModifiedRef = useRef<ValveSpec[]>(modifiedValvesLive);
  if (!isDraggingSlider) {
    frozenModifiedRef.current = modifiedValvesLive;
  }
  const modifiedValves = isDraggingSlider ? frozenModifiedRef.current : modifiedValvesLive;

  // Static Top 3-5 pinned valves declared by Pack for current activeLayer (A-06: never re-sorted during drag!)
  const staticTopPinnedValves = useMemo(() => {
    return valves
      .map((v) => {
        const pin = v.top_pins.find((tp) => tp.layer === activeLayer);
        return pin ? { valve: v, rank: pin.rank } : null;
      })
      .filter((x): x is { valve: ValveSpec; rank: number } => x !== null)
      .sort((a, b) => a.rank - b.rank)
      .map((x) => x.valve);
  }, [valves, activeLayer]);

  const topPinnedIds = useMemo(
    () => new Set(staticTopPinnedValves.map((v) => v.id)),
    [staticTopPinnedValves],
  );

  // Remaining valves grouped by group_id
  const remainingGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const groups = new Map<
      string,
      { groupId: string; groupLabel: string; items: ValveSpec[]; modCount: number }
    >();

    for (const v of valves) {
      if (!q && topPinnedIds.has(v.id)) continue;
      if (
        q &&
        !v.label.toLowerCase().includes(q) &&
        !v.group_label.toLowerCase().includes(q) &&
        !v.target_driver_id.toLowerCase().includes(q)
      ) {
        continue;
      }
      const g = groups.get(v.group_id) ?? {
        groupId: v.group_id,
        groupLabel: v.group_label,
        items: [],
        modCount: 0,
      };
      g.items.push(v);
      const rep = reportByValveId.get(v.id);
      if (rep?.isModifiedFromDefault || (rep?.overriddenYearCount ?? 0) > 0) {
        g.modCount++;
      }
      groups.set(v.group_id, g);
    }
    return Array.from(groups.values());
  }, [valves, topPinnedIds, searchQuery, reportByValveId]);

  if (rightSandboxCollapsed) {
    return (
      <aside
        className="right-sandbox-collapsed-strip"
        data-testid="sandbox-pane"
        onClick={() => setRightSandboxCollapsed(false)}
        title={t(lang, 'sandbox.expand_title')}
      >
        <PanelRightOpen size={16} strokeWidth={1.5} style={{ color: 'var(--prussian)' }} />
        <div
          style={{
            writingMode: 'vertical-rl',
            fontWeight: 700,
            fontSize: 12,
            letterSpacing: '0.12em',
            color: 'var(--ink-secondary)',
          }}
        >
          {t(lang, 'sandbox.collapsed_strip')} ({valves.length})
        </div>
        {modifiedValves.length > 0 && (
          <span
            className="tabular-nums-mono"
            style={{
              padding: '2px 5px',
              borderRadius: 'var(--radius-pill)',
              backgroundColor: 'var(--prussian)',
              color: '#FFFFFF',
              fontSize: 10.5,
              fontWeight: 700,
            }}
          >
            {modifiedValves.length}
          </span>
        )}
      </aside>
    );
  }

  return (
    <aside className="right-sandbox" data-testid="sandbox-pane" style={{ width: 340 }}>
      {/* Sandbox Header */}
      <div
        style={{
          padding: '10px 12px',
          borderBottom: '1px solid var(--border)',
          backgroundColor: 'var(--surface)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Sliders size={15} strokeWidth={1.5} style={{ color: 'var(--prussian)' }} />
            <span style={{ fontWeight: 700, fontSize: 13.5, fontFamily: 'var(--font-heading)' }}>
              {t(lang, 'sandbox.title')}
            </span>
            <span
              className="tabular-nums-mono"
              style={{ fontSize: 11, color: 'var(--ink-muted)' }}
            >
              ({valves.length} {t(lang, 'sandbox.leaf_valves')})
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              className="cmd-btn"
              data-testid="sandbox-reset-btn"
              style={{ height: 26, padding: '0 8px', fontSize: 11.5 }}
              onClick={resetAll}
              title={t(lang, 'sandbox.reset_title')}
            >
              <RotateCcw size={12} strokeWidth={1.5} />
              <span>{t(lang, 'sandbox.reset')}</span>
            </button>
            <button
              type="button"
              className="cmd-btn"
              style={{ height: 26, padding: '0 6px' }}
              onClick={() => setRightSandboxCollapsed(true)}
              title={t(lang, 'sandbox.collapse_title')}
              aria-label={t(lang, 'sandbox.collapse_aria')}
            >
              <PanelRightClose size={13} strokeWidth={1.5} />
            </button>
          </div>
        </div>

        {/* Scenario Presets Row */}
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${presets.length}, 1fr)`, gap: 4 }}>
          {presets.map((pr) => {
            const isAct = activePresetId === pr.id;
            return (
              <button
                key={pr.id}
                type="button"
                data-testid={`preset-btn-${pr.id}`}
                className={`cmd-btn ${isAct ? 'active' : ''}`}
                style={{
                  justifyContent: 'center',
                  height: 27,
                  padding: '0 4px',
                  fontSize: 11.5,
                  overflow: 'hidden',
                }}
                onClick={() => requestPresetSwitch(pr.id)}
                title={pr.description}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{pr.label}</span>
              </button>
            );
          })}
        </div>

        {/* Secondary Confirmation Banner when switching presets with unsaved manual edits */}
        {pendingPresetConfirmId && (
          <div
            data-testid="preset-switch-confirm-banner"
            style={{
              padding: '8px 10px',
              borderRadius: 'var(--radius-control)',
              backgroundColor: 'var(--ochre-soft)',
              border: '1px solid var(--ochre)',
              fontSize: 11.5,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
            }}
          >
            <span style={{ color: 'var(--ink)', fontWeight: 600 }}>
              {t(lang, 'sandbox.preset_confirm_msg')}
            </span>
            <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
              <button
                type="button"
                className="cmd-btn active"
                style={{ height: 23, padding: '0 7px', fontSize: 11 }}
                onClick={confirmPresetSwitch}
              >
                {t(lang, 'sandbox.confirm')}
              </button>
              <button
                type="button"
                className="cmd-btn"
                style={{ height: 23, padding: '0 7px', fontSize: 11 }}
                onClick={cancelPresetSwitch}
              >
                {t(lang, 'sandbox.cancel')}
              </button>
            </div>
          </div>
        )}

        {/* Search Filter */}
        <div style={{ position: 'relative' }}>
          <Search
            size={13}
            strokeWidth={1.5}
            style={{
              position: 'absolute',
              left: 9,
              top: 8,
              color: 'var(--ink-muted)',
              pointerEvents: 'none',
            }}
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t(lang, 'sandbox.search_placeholder')}
            data-testid="sandbox-search-input"
            style={{
              width: '100%',
              height: 29,
              padding: '0 26px 0 28px',
              fontSize: 12,
              borderRadius: 'var(--radius-control)',
              border: '1px solid var(--border)',
              backgroundColor: 'var(--paper)',
              color: 'var(--ink)',
            }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              style={{
                position: 'absolute',
                right: 6,
                top: 6,
                border: 'none',
                background: 'transparent',
                cursor: 'pointer',
                color: 'var(--ink-muted)',
              }}
            >
              <X size={13} strokeWidth={1.5} />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Valve Stack */}
      <div className="sandbox-scroll">
        {/* Historical Lock Auto-Clone Toast (A-07) */}
        {sandboxNotice && (
          <div
            data-testid="historical-lock-notice"
            style={{
              padding: '7px 10px',
              marginBottom: 10,
              borderRadius: 'var(--radius-control)',
              backgroundColor: 'var(--prussian-soft)',
              border: '1px solid var(--prussian)',
              fontSize: 11.5,
              color: 'var(--prussian)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
            }}
          >
            <span>{sandboxNotice}</span>
            <button
              type="button"
              onClick={clearSandboxNotice}
              style={{
                border: 'none',
                background: 'transparent',
                cursor: 'pointer',
                color: 'var(--prussian)',
                padding: 0,
              }}
            >
              <X size={13} strokeWidth={1.5} />
            </button>
          </div>
        )}

        {/* Current Layer Static Top 3-5 Pinned Core Valves (ALWAYS anchored at top; NEVER jumps during drag, B4!) */}
        {!searchQuery && staticTopPinnedValves.length > 0 && (
          <div style={{ marginBottom: 14 }} data-testid="top-pinned-valves-group">
            <div
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                color: 'var(--ink-secondary)',
                marginBottom: 6,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span>{t(lang, 'sandbox.top_pinned')} ({meta.layer_titles[activeLayer]})</span>
              <span className="tabular-nums-mono" style={{ fontSize: 10.5, color: 'var(--ink-muted)' }}>
                {t(lang, 'sandbox.static_sort')}
              </span>
            </div>
            {staticTopPinnedValves.map((v) => (
              <ValveSliderCard
                key={v.id}
                lang={lang}
                valve={v}
                report={reportByValveId.get(v.id)}
                activePeriodId={activePeriodId}
                isHistoricalView={isHistoricalView}
                interpolatedCurrentPeriodVal={evaluation.modelEval.getNumberOrNull(
                  v.target_driver_id,
                  activePeriodId,
                )}
                onSetValve={setValve}
                onSetDragging={setSliderDragging}
                onClearTableOverride={clearTableOverridesForDriver}
                onOpenPopover={(valve, rect) => setPopoverState({ valve, rect })}
              />
            ))}
          </div>
        )}

        {/* Dynamic [已改动 (N)] Group (docked below pinned group & frozen during active drag so pointer never shifts!) */}
        {!searchQuery && modifiedValves.length > 0 && (
          <div style={{ marginBottom: 12 }} data-testid="modified-valves-group">
            <div
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                color: 'var(--prussian)',
                marginBottom: 6,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span>{t(lang, 'sandbox.modified_group')} ({modifiedValves.length})</span>
            </div>
            {modifiedValves.map((v) => (
              <ValveSliderCard
                key={`mod-${v.id}`}
                lang={lang}
                valve={v}
                report={reportByValveId.get(v.id)}
                activePeriodId={activePeriodId}
                isHistoricalView={isHistoricalView}
                interpolatedCurrentPeriodVal={evaluation.modelEval.getNumberOrNull(
                  v.target_driver_id,
                  activePeriodId,
                )}
                onSetValve={setValve}
                onSetDragging={setSliderDragging}
                onClearTableOverride={clearTableOverridesForDriver}
                onOpenPopover={(valve, rect) => setPopoverState({ valve, rect })}
              />
            ))}
          </div>
        )}

        {/* Remaining Collapsible Valve Groups */}
        {remainingGroups.map((grp) => {
          const isOpen = Boolean(searchQuery) || (openGroups[grp.groupId] ?? false);
          return (
            <div key={grp.groupId} style={{ marginBottom: 8 }}>
              <button
                type="button"
                onClick={() =>
                  setOpenGroups((prev) => ({ ...prev, [grp.groupId]: !isOpen }))
                }
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '7px 9px',
                  borderRadius: 'var(--radius-control)',
                  border: '1px solid var(--border)',
                  backgroundColor: 'var(--surface)',
                  color: 'var(--ink)',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  marginBottom: isOpen ? 6 : 0,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {isOpen ? (
                    <ChevronDown size={13} strokeWidth={1.5} />
                  ) : (
                    <ChevronRight size={13} strokeWidth={1.5} />
                  )}
                  <span>{grp.groupLabel}</span>
                </span>
                <span className="tabular-nums-mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                  {grp.modCount > 0 ? `${grp.modCount}/` : ''}
                  {grp.items.length}
                </span>
              </button>

              {isOpen &&
                grp.items.map((v) => (
                  <ValveSliderCard
                    key={v.id}
                    lang={lang}
                    valve={v}
                    report={reportByValveId.get(v.id)}
                    activePeriodId={activePeriodId}
                    isHistoricalView={isHistoricalView}
                    interpolatedCurrentPeriodVal={evaluation.modelEval.getNumberOrNull(
                      v.target_driver_id,
                      activePeriodId,
                    )}
                    onSetValve={setValve}
                    onSetDragging={setSliderDragging}
                    onClearTableOverride={clearTableOverridesForDriver}
                    onOpenPopover={(valve, rect) => setPopoverState({ valve, rect })}
                  />
                ))}
            </div>
          );
        })}
      </div>

      {/* Floating Portal [?] Popover */}
      {popoverState && (
        <ValvePopover
          valve={popoverState.valve}
          sourceCard={sourceById.get(popoverState.valve.source_id)}
          anchorRect={popoverState.rect}
          onClose={() => setPopoverState(null)}
          onInspectCausalDag={(vid) => openCausalModalForValve(vid)}
        />
      )}
    </aside>
  );
};

interface ValveSliderCardProps {
  readonly lang: UiLang;
  readonly valve: ValveSpec;
  readonly report?: ValveOverrideReport;
  readonly activePeriodId: string;
  readonly isHistoricalView: boolean;
  readonly interpolatedCurrentPeriodVal: number | null;
  readonly onSetValve: (valveId: string, val: number) => void;
  readonly onSetDragging: (dragging: boolean, releasedValveId?: string) => void;
  readonly onClearTableOverride: (driverId: string) => void;
  readonly onOpenPopover: (valve: ValveSpec, rect: DOMRect) => void;
}

const ValveSliderCard: React.FC<ValveSliderCardProps> = ({
  lang,
  valve,
  report,
  activePeriodId,
  isHistoricalView,
  interpolatedCurrentPeriodVal,
  onSetValve,
  onSetDragging,
  onClearTableOverride,
  onOpenPopover,
}) => {
  // When viewing a historical year, echo the historical calibrated reading on display;
  // dragging immediately clones to sandbox and jumps to FY26E (A-07)!
  const currentSliderValue = isHistoricalView
    ? valve.anchors.historical_values[activePeriodId] ?? report?.sliderValue ?? valve.default_value
    : report?.sliderValue ?? valve.default_value;

  const [draftText, setDraftText] = useState<string | null>(null);
  const [clampHint, setClampHint] = useState<string | null>(null);
  const draftTextRef = useRef<string | null>(null);
  const skipNextBlurCommitRef = useRef<boolean>(false);
  const shiftHeldRef = useRef<boolean>(false);

  const updateDraft = (next: string | null) => {
    draftTextRef.current = next;
    setDraftText(next);
  };

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Shift') shiftHeldRef.current = true;
    };
    const onKeyUp = (ev: KeyboardEvent) => {
      if (ev.key === 'Shift') shiftHeldRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const commitDraftInput = (source: 'enter' | 'blur' = 'blur') => {
    if (source === 'blur' && skipNextBlurCommitRef.current) {
      skipNextBlurCommitRef.current = false;
      return;
    }
    if (source === 'enter') {
      skipNextBlurCommitRef.current = false;
    }
    const rawDraft = draftTextRef.current;
    if (rawDraft === null) return;
    updateDraft(null);
    const trimmed = rawDraft.trim();
    if (trimmed === '') return;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setClampHint(null);
      return;
    }
    const clamped = Math.max(valve.min, Math.min(valve.max, parsed));
    if (clamped !== parsed) {
      setClampHint(`${t(lang, 'sandbox.clamped_prefix')} [${valve.min}, ${valve.max}]`);
      setTimeout(() => setClampHint(null), 2200);
    } else {
      setClampHint(null);
    }
    if (Math.abs(clamped - currentSliderValue) > 1e-9) {
      onSetValve(valve.id, clamped);
    }
  };

  const trackRatio = valueToSliderTrack(valve, currentSliderValue);
  const anchorRatio = valueToSliderTrack(valve, valve.anchors.base_anchor);
  const isModified = Boolean(report?.isModifiedFromDefault);

  const semanticsBadge =
    valve.semantics.kind === 'ramp_target'
      ? `${valve.semantics.target_period_id} ${t(lang, 'sandbox.sem_target')}`
      : valve.semantics.kind === 'run_rate_level'
        ? t(lang, 'sandbox.sem_run_rate')
        : t(lang, 'sandbox.sem_milestone');

  const snapToStep = (raw: number, fine: boolean): number => {
    if (valve.semantics.kind === 'event_timing') {
      return Math.round(raw);
    }
    const st = fine ? valve.fine_step : valve.step;
    const stepped = valve.min + Math.round((raw - valve.min) / st) * st;
    return Number(Math.min(valve.max, Math.max(valve.min, stepped)).toFixed(6));
  };

  return (
    <div className={`valve-card ${isModified ? 'modified' : ''}`}>
      {/* Top Title + [?] Button */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 6,
          marginBottom: 4,
        }}
      >
        <div style={{ fontWeight: 600, fontSize: 12, color: 'var(--ink)', lineHeight: 1.3 }}>
          {valve.label}
        </div>
        <button
          type="button"
          data-testid={`valve-help-${valve.id}`}
          onClick={(e) => onOpenPopover(valve, e.currentTarget.getBoundingClientRect())}
          style={{
            border: 'none',
            background: 'transparent',
            padding: 0,
            cursor: 'pointer',
            color: 'var(--ink-muted)',
            flexShrink: 0,
          }}
          title={t(lang, 'sandbox.help_title')}
          aria-label={valve.label}
        >
          <HelpCircle size={14} strokeWidth={1.5} />
        </button>
      </div>

      {/* Explicit 3-Semantics Tag + Current Year Interpolated Reading + Table Override Badge */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 4,
          marginBottom: 5,
          fontSize: 10.5,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
          <span
            style={{
              padding: '0 5px',
              borderRadius: 3,
              backgroundColor: 'var(--subtle)',
              border: '1px solid var(--border)',
              color: 'var(--ink-secondary)',
              fontWeight: 600,
            }}
          >
            {semanticsBadge}
          </span>

          {valve.semantics.kind === 'ramp_target' && interpolatedCurrentPeriodVal !== null && (
            <span className="tabular-nums-mono" style={{ color: 'var(--ink-muted)' }}>
              {activePeriodId}: {formatFiniteNumber(interpolatedCurrentPeriodVal, 2)}
            </span>
          )}

          {isHistoricalView && (
            <span style={{ color: 'var(--ink-muted)' }}>{t(lang, 'sandbox.hist_echo')}</span>
          )}
        </div>

        {/* Table Period Override Priority Badge ("N 年被覆写") */}
        {report?.overrideBadgeText && (
          <span
            data-testid={`valve-override-badge-${valve.id}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '0 5px',
              borderRadius: 3,
              backgroundColor: 'var(--ochre-soft)',
              border: '1px solid var(--ochre)',
              color: 'var(--ochre)',
              fontWeight: 700,
            }}
          >
            <span>
              {lang === 'en'
                ? `${report.overriddenYearCount} yr${report.overriddenYearCount > 1 ? 's' : ''} overridden`
                : report.overrideBadgeText}
            </span>
            <button
              type="button"
              onClick={() => onClearTableOverride(valve.target_driver_id)}
              style={{
                border: 'none',
                background: 'transparent',
                padding: 0,
                cursor: 'pointer',
                color: 'var(--ochre)',
                fontWeight: 700,
                fontSize: 10,
              }}
              title={t(lang, 'sandbox.clear_table_ov')}
            >
              ×
            </button>
          </span>
        )}

        {report?.wasClampedToBounds && <CellStateBadge cell={report.sliderCell} />}
      </div>

      {/* Piecewise-Linear Track (Center 60% Historical Fine Band) + Direct Numeric Input */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div className="piecewise-track-wrap" style={{ flex: 1 }}>
          <div className="piecewise-band-bg" title={t(lang, 'sandbox.band_title')} />
          <div
            className="base-anchor-tick"
            style={{ left: `${anchorRatio * 100}%` }}
            title={`${t(lang, 'sandbox.anchor_prefix')} ${valve.anchors.base_anchor}`}
          />
          <input
            type="range"
            className="valve-range-input"
            data-testid={`valve-slider-${valve.id}`}
            min={0}
            max={1000}
            step={1}
            value={Math.round(trackRatio * 1000)}
            aria-label={valve.label}
            onPointerDown={(e) => {
              shiftHeldRef.current = e.shiftKey;
              onSetDragging(true);
            }}
            onPointerUp={() => onSetDragging(false, valve.id)}
            onPointerCancel={() => onSetDragging(false, valve.id)}
            onChange={(e) => {
              const nextTrack = Number(e.target.value) / 1000;
              const rawVal = sliderTrackToValue(valve, nextTrack);
              const fine =
                shiftHeldRef.current ||
                (e.nativeEvent instanceof MouseEvent ? e.nativeEvent.shiftKey : false);
              onSetValve(valve.id, snapToStep(rawVal, fine));
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                e.preventDefault();
                const delta = e.shiftKey ? valve.fine_step : valve.step;
                onSetValve(valve.id, snapToStep(currentSliderValue - delta, e.shiftKey));
              } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                e.preventDefault();
                const delta = e.shiftKey ? valve.fine_step : valve.step;
                onSetValve(valve.id, snapToStep(currentSliderValue + delta, e.shiftKey));
              }
            }}
          />
        </div>

        <input
          type="text"
          inputMode="decimal"
          className="tabular-nums-mono"
          data-testid={`valve-input-${valve.id}`}
          aria-label={lang === 'en' ? `${valve.label} direct input` : `${valve.label} 数值直输`}
          value={draftText !== null ? draftText : String(Number(currentSliderValue.toFixed(4)))}
          onFocus={(e) => {
            skipNextBlurCommitRef.current = false;
            updateDraft(String(Number(currentSliderValue.toFixed(4))));
            e.currentTarget.select();
          }}
          onChange={(e) => {
            skipNextBlurCommitRef.current = false;
            updateDraft(e.target.value);
          }}
          onBlur={() => commitDraftInput('blur')}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitDraftInput('enter');
              skipNextBlurCommitRef.current = true;
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              skipNextBlurCommitRef.current = true;
              updateDraft(null);
              setClampHint(null);
              e.currentTarget.blur();
            }
          }}
          style={{
            width: 68,
            height: 24,
            padding: '0 5px',
            textAlign: 'right',
            fontSize: 11.5,
            fontWeight: 700,
            borderRadius: 4,
            border: `1px solid ${clampHint ? 'var(--ochre)' : 'var(--border-strong)'}`,
            backgroundColor: 'var(--paper)',
            color: 'var(--ink)',
          }}
        />
      </div>
      {clampHint && (
        <div
          data-testid={`valve-clamp-hint-${valve.id}`}
          className="tabular-nums-mono"
          style={{ fontSize: 10, color: 'var(--ochre)', textAlign: 'right', marginTop: 2 }}
        >
          {clampHint}
        </div>
      )}

      {/* Bottom Scale Endpoints & Formatted Value Readout */}
      <div
        className="tabular-nums-mono"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 10,
          color: 'var(--ink-muted)',
          marginTop: 2,
        }}
      >
        <span>{valve.min}</span>
        <span style={{ color: 'var(--prussian)', fontWeight: 600 }}>
          {formatValveValue(currentSliderValue, valve.unit, valve.currency, valve.scale, lang)}
        </span>
        <span>{valve.max}</span>
      </div>
    </div>
  );
};
