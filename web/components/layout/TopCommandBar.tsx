import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Compass,
  Layers,
  Link2,
  Monitor,
  Redo2,
  RotateCcw,
  Table2,
  Undo2,
} from 'lucide-react';
import { useWorkbenchStore } from '../../store/useWorkbenchStore.js';
import { t } from '../../i18n/uiStrings.js';

export const TopCommandBar: React.FC = () => {
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const activeLayer = useWorkbenchStore((s) => s.activeLayer);
  const activePeriodId = useWorkbenchStore((s) => s.activePeriodId);
  const activeSnapshotId = useWorkbenchStore((s) => s.activeSnapshotId);
  const theme = useWorkbenchStore((s) => s.theme);
  const lang = useWorkbenchStore((s) => s.lang);
  const viewMode = useWorkbenchStore((s) => s.viewMode);
  const pastCount = useWorkbenchStore((s) => s.past.length);
  const futureCount = useWorkbenchStore((s) => s.future.length);
  const turntableDirty = useWorkbenchStore((s) => s.turntableDirty);
  const turntableAzimuthDeg = useWorkbenchStore((s) => s.turntableAzimuthDeg);
  const morphActive = useWorkbenchStore((s) => s.morphState.active);
  const methodologyModalOpen = useWorkbenchStore((s) => s.methodologyModalOpen);

  const setPeriod = useWorkbenchStore((s) => s.setPeriod);
  const setSnapshot = useWorkbenchStore((s) => s.setSnapshot);
  const setTheme = useWorkbenchStore((s) => s.setTheme);
  const setLang = useWorkbenchStore((s) => s.setLang);
  const setViewMode = useWorkbenchStore((s) => s.setViewMode);
  const undo = useWorkbenchStore((s) => s.undo);
  const redo = useWorkbenchStore((s) => s.redo);
  const escapeBack = useWorkbenchStore((s) => s.escapeBack);
  const resetTurntable = useWorkbenchStore((s) => s.resetTurntable);
  const openMethodologyModal = useWorkbenchStore((s) => s.openMethodologyModal);
  const syncUrlNow = useWorkbenchStore((s) => s.syncUrlNow);

  const [copiedUrl, setCopiedUrl] = useState<boolean>(false);
  const periodScrollRef = useRef<HTMLDivElement | null>(null);

  const meta = compiledPack.pack.meta;
  const cal = meta.calendar;
  const actualIdx = cal.fiscal_years.indexOf(cal.actual_through);
  const stub = cal.stub_period;

  const is3DLayer =
    activeLayer === 'S1' ||
    activeLayer === 'S2' ||
    activeLayer === 'S3' ||
    activeLayer === 'S5';

  // Keep active period pill scrolled cleanly into view inside the horizontal timeline without shifting page scroll
  useEffect(() => {
    const container = periodScrollRef.current;
    if (!container) return;
    const activeSelector = activeSnapshotId
      ? `[data-testid="snapshot-pill-${activeSnapshotId}"]`
      : `[data-testid="period-pill-${activePeriodId}"]`;
    const activeEl = container.querySelector(activeSelector) as HTMLElement | null;
    if (!activeEl) return;
    const cRect = container.getBoundingClientRect();
    const eRect = activeEl.getBoundingClientRect();
    if (eRect.left < cRect.left) {
      container.scrollLeft += eRect.left - cRect.left - 8;
    } else if (eRect.right > cRect.right) {
      container.scrollLeft += eRect.right - cRect.right + 8;
    }
  }, [activePeriodId, activeSnapshotId, turntableDirty]);

  const handleCopyShareUrl = () => {
    const fullUrl = syncUrlNow();
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(fullUrl).catch(() => {});
    }
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1800);
  };

  return (
    <header className="top-command-bar" data-testid="top-command-bar">
      {/* Left: Esc Reverse Step-Back + Un-Occluded Turntable Reset Pill (MAJ-1) + Non-Overlapping Title (MAJ-2) */}
      <div className="top-cmd-left">
        {activeLayer !== 'S1' && (
          <button
            type="button"
            data-testid="hero-esc-back-btn"
            className="cmd-btn top-cmd-compact-btn"
            onClick={escapeBack}
            title={t(lang, 'topbar.esc_title')}
          >
            <ArrowLeft size={12} strokeWidth={1.6} />
            <span>Esc</span>
          </button>
        )}
        {is3DLayer && !morphActive && turntableDirty && (
          <button
            type="button"
            data-testid="turntable-reset-btn"
            className="cmd-btn active top-cmd-compact-btn"
            onClick={resetTurntable}
            title={t(lang, 'topbar.reset_view_title')}
          >
            <RotateCcw size={12} strokeWidth={1.6} />
            <span>{t(lang, 'topbar.reset_view')}</span>
            <span className="tabular-nums-mono" style={{ fontSize: 10.5, opacity: 0.92 }}>
              {turntableAzimuthDeg}°
            </span>
          </button>
        )}
        <span className="top-cmd-title">
          {meta.layer_titles[activeLayer]}
        </span>
        <span className="top-cmd-subtitle" title={meta.layer_subtitles[activeLayer]}>
          {meta.layer_subtitles[activeLayer]}
        </span>
      </div>

      {/* Center: Pure Full Fiscal Year Timeline + Isolated Read-Only Snapshots (A-13) */}
      <div className="period-timeline-scroll" ref={periodScrollRef}>
        <div className="period-pill-group" role="tablist" aria-label={t(lang, 'topbar.timeline_aria')}>
          {cal.fiscal_years.map((fy, idx) => {
            const isActive = activeSnapshotId === null && activePeriodId === fy;
            const isHist = idx <= actualIdx;
            const isStub = stub?.period_id === fy;
            return (
              <button
                key={fy}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`period-pill-${fy}`}
                className={`period-pill tabular-nums-mono ${isActive ? 'active' : ''} ${
                  isHist ? 'historical' : ''
                }`}
                onClick={() => setPeriod(fy)}
                title={
                  isStub
                    ? `${t(lang, 'topbar.stub_prefix')} ${stub.realized_label} (${t(lang, 'topbar.stub_realized')}) + ${stub.remaining_label} (${t(lang, 'topbar.stub_remaining')})`
                    : isHist
                      ? `${fy} ${t(lang, 'topbar.period_hist_suffix')}`
                      : `${fy} ${t(lang, 'topbar.period_fcst_suffix')}`
                }
              >
                <span>{fy}</span>
                {isStub && (
                  <span className="stub-tag">
                    {stub.realized_label}+{stub.remaining_label}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Isolated Snapshot Cutouts (strictly outside lag() period chain) */}
        {cal.snapshots.length > 0 && (
          <div
            className="period-pill-group"
            aria-label={t(lang, 'topbar.snapshot_aria')}
            style={{ borderStyle: 'dashed' }}
          >
            {cal.snapshots.map((sn) => {
              const isSnapActive = activeSnapshotId === sn.snapshot_id;
              return (
                <button
                  key={sn.snapshot_id}
                  type="button"
                  data-testid={`snapshot-pill-${sn.snapshot_id}`}
                  className={`period-pill tabular-nums-mono ${isSnapActive ? 'active' : ''}`}
                  onClick={() =>
                    setSnapshot(isSnapActive ? null : sn.snapshot_id)
                  }
                  title={`${t(lang, 'topbar.snapshot_prefix')} ${sn.label} (${sn.period_end}, ${t(lang, 'topbar.snapshot_tail')})`}
                >
                  <span>{sn.snapshot_id}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Methodology | Bilingual zh/EN | Dual-Skin | Stage/Table Flip | Undo/Redo | Share */}
      <div className="top-cmd-right">
        <button
          type="button"
          className={`cmd-btn ${methodologyModalOpen ? 'active' : ''}`}
          data-testid="methodology-modal-btn"
          onClick={openMethodologyModal}
          title={t(lang, 'topbar.methodology_title')}
        >
          <Compass size={13} strokeWidth={1.5} />
          <span>{t(lang, 'topbar.methodology')}</span>
        </button>

        <button
          type="button"
          className="cmd-btn tabular-nums-mono"
          data-testid="lang-toggle-btn"
          onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
          title={t(lang, 'topbar.lang_toggle_title')}
          style={{ fontWeight: 700 }}
        >
          <span>{lang === 'zh' ? '中/EN' : 'EN/中'}</span>
        </button>

        <button
          type="button"
          className="cmd-btn"
          data-testid="theme-toggle"
          onClick={() => setTheme(theme === 'studio' ? 'codex' : 'studio')}
          title={t(lang, 'topbar.theme_title')}
        >
          {theme === 'studio' ? (
            <>
              <Monitor size={13} strokeWidth={1.5} />
              <span>{t(lang, 'topbar.theme_studio')}</span>
            </>
          ) : (
            <>
              <BookOpen size={13} strokeWidth={1.5} />
              <span>{t(lang, 'topbar.theme_codex')}</span>
            </>
          )}
        </button>

        <button
          type="button"
          className={`cmd-btn ${viewMode === 'table' ? 'active' : ''}`}
          data-testid="global-viewmode-toggle"
          onClick={() => setViewMode(viewMode === 'stage' ? 'table' : 'stage')}
          title={t(lang, 'topbar.flip_title')}
        >
          {viewMode === 'stage' ? (
            <>
              <Table2 size={13} strokeWidth={1.5} />
              <span>{t(lang, 'topbar.flip_table')}</span>
            </>
          ) : (
            <>
              <Layers size={13} strokeWidth={1.5} />
              <span>{t(lang, 'topbar.flip_stage')}</span>
            </>
          )}
        </button>

        <button
          type="button"
          className="cmd-btn"
          data-testid="undo-btn"
          disabled={pastCount === 0}
          onClick={undo}
          title={t(lang, 'topbar.undo_title')}
          aria-label={t(lang, 'topbar.undo_aria')}
        >
          <Undo2 size={13} strokeWidth={1.5} />
        </button>

        <button
          type="button"
          className="cmd-btn"
          data-testid="redo-btn"
          disabled={futureCount === 0}
          onClick={redo}
          title={t(lang, 'topbar.redo_title')}
          aria-label={t(lang, 'topbar.redo_aria')}
        >
          <Redo2 size={13} strokeWidth={1.5} />
        </button>

        <button
          type="button"
          className={`cmd-btn ${copiedUrl ? 'active' : ''}`}
          data-testid="url-share-btn"
          onClick={handleCopyShareUrl}
          title={t(lang, 'topbar.share_title')}
        >
          {copiedUrl ? (
            <>
              <Check size={13} strokeWidth={1.5} />
              <span>{t(lang, 'topbar.share_copied')}</span>
            </>
          ) : (
            <>
              <Link2 size={13} strokeWidth={1.5} />
              <span>{t(lang, 'topbar.share')}</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
};
