import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Layers,
  Link2,
  Monitor,
  Redo2,
  RotateCcw,
  Table2,
  Undo2,
} from 'lucide-react';
import { useWorkbenchStore } from '../../store/useWorkbenchStore.js';

export const TopCommandBar: React.FC = () => {
  const compiledPack = useWorkbenchStore((s) => s.compiledPack);
  const activeLayer = useWorkbenchStore((s) => s.activeLayer);
  const activePeriodId = useWorkbenchStore((s) => s.activePeriodId);
  const activeSnapshotId = useWorkbenchStore((s) => s.activeSnapshotId);
  const theme = useWorkbenchStore((s) => s.theme);
  const viewMode = useWorkbenchStore((s) => s.viewMode);
  const pastCount = useWorkbenchStore((s) => s.past.length);
  const futureCount = useWorkbenchStore((s) => s.future.length);
  const turntableDirty = useWorkbenchStore((s) => s.turntableDirty);
  const turntableAzimuthDeg = useWorkbenchStore((s) => s.turntableAzimuthDeg);
  const morphActive = useWorkbenchStore((s) => s.morphState.active);

  const setPeriod = useWorkbenchStore((s) => s.setPeriod);
  const setSnapshot = useWorkbenchStore((s) => s.setSnapshot);
  const setTheme = useWorkbenchStore((s) => s.setTheme);
  const setViewMode = useWorkbenchStore((s) => s.setViewMode);
  const undo = useWorkbenchStore((s) => s.undo);
  const redo = useWorkbenchStore((s) => s.redo);
  const escapeBack = useWorkbenchStore((s) => s.escapeBack);
  const resetTurntable = useWorkbenchStore((s) => s.resetTurntable);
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
            title="按 Esc 逐级退回上一空间尺度层"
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
            title="复位正交工程轴测标准视角（也可双击画布空白处复位）"
          >
            <RotateCcw size={12} strokeWidth={1.6} />
            <span>视角复位</span>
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
        <div className="period-pill-group" role="tablist" aria-label="完整会计年度时间轴">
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
                    ? `残缺年拆分: ${stub.realized_label} (锁定实数) + ${stub.remaining_label} (沙盘推演)`
                    : isHist
                      ? `${fy} 历史锁定实数`
                      : `${fy} 沙盘预测年度`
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
            aria-label="独立只读快照切口"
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
                  title={`只读快照切口: ${sn.label} (截至 ${sn.period_end}，不混入年度 lag 链)`}
                >
                  <span>{sn.snapshot_id}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Dual-Skin Toggle | Stage/Table Flip | Undo/Redo | Share URL */}
      <div className="top-cmd-right">
        <button
          type="button"
          className="cmd-btn"
          data-testid="theme-toggle"
          onClick={() => setTheme(theme === 'studio' ? 'codex' : 'studio')}
          title="0ms 切换现代蓝白出片皮肤 / 达·芬奇典籍手稿皮肤"
        >
          {theme === 'studio' ? (
            <>
              <Monitor size={13} strokeWidth={1.5} />
              <span>现代蓝白</span>
            </>
          ) : (
            <>
              <BookOpen size={13} strokeWidth={1.5} />
              <span>典籍手稿</span>
            </>
          )}
        </button>

        <button
          type="button"
          className={`cmd-btn ${viewMode === 'table' ? 'active' : ''}`}
          data-testid="global-viewmode-toggle"
          onClick={() => setViewMode(viewMode === 'stage' ? 'table' : 'stage')}
          title="全局翻转解剖图舞台与底层公式数据表"
        >
          {viewMode === 'stage' ? (
            <>
              <Table2 size={13} strokeWidth={1.5} />
              <span>表与公式</span>
            </>
          ) : (
            <>
              <Layers size={13} strokeWidth={1.5} />
              <span>返回舞台</span>
            </>
          )}
        </button>

        <button
          type="button"
          className="cmd-btn"
          data-testid="undo-btn"
          disabled={pastCount === 0}
          onClick={undo}
          title="撤销上一步调参"
          aria-label="撤销"
        >
          <Undo2 size={13} strokeWidth={1.5} />
        </button>

        <button
          type="button"
          className="cmd-btn"
          data-testid="redo-btn"
          disabled={futureCount === 0}
          onClick={redo}
          title="重做调参"
          aria-label="重做"
        >
          <Redo2 size={13} strokeWidth={1.5} />
        </button>

        <button
          type="button"
          className={`cmd-btn ${copiedUrl ? 'active' : ''}`}
          data-testid="url-share-btn"
          onClick={handleCopyShareUrl}
          title="复制包含当前全部非默认滑块与表覆写的完整复现链接"
        >
          {copiedUrl ? (
            <>
              <Check size={13} strokeWidth={1.5} />
              <span>已同步链接</span>
            </>
          ) : (
            <>
              <Link2 size={13} strokeWidth={1.5} />
              <span>分享状态</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
};
