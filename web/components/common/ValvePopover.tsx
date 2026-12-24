import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { GitBranch, X } from 'lucide-react';
import { ValveSpec } from '../../../src/schema/valves.js';
import { SourceCard } from '../../../src/schema/meta.js';

export interface ValvePopoverProps {
  readonly valve: ValveSpec;
  readonly sourceCard?: SourceCard;
  readonly anchorRect: DOMRect;
  readonly onClose: () => void;
  readonly onInspectCausalDag: (valveId: string) => void;
}

/**
 * Floating 4-line `[?]` Valve Popover (`A-06` & `A-08` Entry #1):
 * Rendered via Portal at fixed viewport coordinates so opening `[?]` NEVER pushes sliders down
 * or causes layout shift during screen recording.
 */
export const ValvePopover: React.FC<ValvePopoverProps> = ({
  valve,
  sourceCard,
  anchorRect,
  onClose,
  onInspectCausalDag,
}) => {
  const popRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [onClose]);

  if (typeof document === 'undefined') return null;

  const popWidth = 356;
  const estHeight = 290;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;

  // Position to the left of the right-rail slider by default so it never clips off right screen edge
  let left = anchorRect.left - popWidth - 12;
  if (left < 12) {
    left = Math.min(vw - popWidth - 12, anchorRect.right + 8);
  }
  let top = anchorRect.top - 24;
  if (top + estHeight > vh - 12) {
    top = Math.max(12, vh - estHeight - 12);
  }
  if (top < 12) top = 12;

  return createPortal(
    <div
      ref={popRef}
      role="dialog"
      aria-label={`${valve.label} 物理阀门溯源说明`}
      data-testid={`valve-popover-${valve.id}`}
      style={{
        position: 'fixed',
        top,
        left,
        width: popWidth,
        backgroundColor: 'var(--surface-elevated)',
        border: '1px solid var(--border-strong)',
        borderRadius: 'var(--radius-card)',
        boxShadow: 'var(--shadow-float)',
        padding: '12px 14px',
        zIndex: 120,
        color: 'var(--ink)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 8,
          paddingBottom: 8,
          marginBottom: 8,
          borderBottom: '1px solid var(--border)',
        }}
      >
        <div>
          <div style={{ fontWeight: 700, fontSize: 13 }}>{valve.label}</div>
          <div className="tabular-nums-mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
            绑定叶子驱动: {valve.target_driver_id} · 区间 [{valve.min}, {valve.max}] {valve.unit}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="cmd-btn"
          style={{ height: 24, padding: '0 6px' }}
          aria-label="关闭阀门说明"
        >
          <X size={13} strokeWidth={1.5} />
        </button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 7, fontSize: 12 }}>
        <div>
          <span style={{ fontWeight: 700, color: 'var(--prussian)' }}>物理含义：</span>
          <span>{valve.doc.meaning}</span>
        </div>
        <div>
          <span style={{ fontWeight: 700, color: 'var(--verdigris)' }}>校准依据：</span>
          <span>{valve.doc.calibration}</span>
          {sourceCard && (
            <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 2 }}>
              出处: {sourceCard.title} ({sourceCard.published_at})
            </div>
          )}
        </div>
        <div>
          <span style={{ fontWeight: 700, color: 'var(--ochre)' }}>耦合公式：</span>
          <span className="tabular-nums-mono" style={{ fontSize: 11.5 }}>
            {valve.doc.formula}
          </span>
        </div>
        <div>
          <span style={{ fontWeight: 700, color: 'var(--ink)' }}>传导链条：</span>
          <span>{valve.doc.transmission}</span>
        </div>
      </div>

      <div
        style={{
          marginTop: 10,
          paddingTop: 9,
          borderTop: '1px solid var(--border)',
          display: 'flex',
          justifyContent: 'flex-end',
        }}
      >
        <button
          type="button"
          className="cmd-btn active"
          data-testid={`valve-open-dag-${valve.id}`}
          onClick={() => {
            onClose();
            onInspectCausalDag(valve.id);
          }}
        >
          <GitBranch size={13} strokeWidth={1.5} />
          <span>查看传导因果图</span>
        </button>
      </div>
    </div>,
    document.body,
  );
};
