import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  FlaskConical,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import { EvidenceTag } from '../../../src/schema/cell.js';
import { TaggedCell } from '../../../src/engine/types.js';
import { useWorkbenchStore } from '../../store/useWorkbenchStore.js';
import { EVIDENCE_TAG_LABELS_I18N, localizeTaggedCellUi } from '../../i18n/uiStrings.js';

export const EvidenceBadge: React.FC<{
  readonly tag: EvidenceTag;
  readonly sourceId?: string;
}> = ({ tag, sourceId }) => {
  const lang = useWorkbenchStore((s) => s.lang);
  const stylesByTag: Record<
    EvidenceTag,
    { bg: string; border: string; color: string; Icon: typeof FileCheck2 }
  > = {
    audited: {
      bg: 'var(--verdigris-soft)',
      border: 'var(--verdigris)',
      color: 'var(--verdigris)',
      Icon: FileCheck2,
    },
    official: {
      bg: 'var(--prussian-soft)',
      border: 'var(--prussian)',
      color: 'var(--prussian)',
      Icon: CheckCircle2,
    },
    industry: {
      bg: 'var(--subtle)',
      border: 'var(--border-strong)',
      color: 'var(--ink-secondary)',
      Icon: Lock,
    },
    modeled: {
      bg: 'var(--ochre-soft)',
      border: 'var(--ochre)',
      color: 'var(--ochre)',
      Icon: FlaskConical,
    },
  };

  const st = stylesByTag[tag];
  const IconComp = st.Icon;

  return (
    <span
      title={sourceId ? `${lang === 'en' ? 'Source:' : '来源卡:'} ${sourceId}` : undefined}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        padding: '1px 6px',
        fontSize: 11,
        fontWeight: 600,
        borderRadius: 'var(--radius-pill)',
        backgroundColor: st.bg,
        border: `1px solid ${st.border}`,
        color: st.color,
        whiteSpace: 'nowrap',
      }}
    >
      <IconComp size={11} strokeWidth={1.5} />
      <span>{EVIDENCE_TAG_LABELS_I18N[lang][tag]}</span>
    </span>
  );
};

export const CellStateBadge: React.FC<{
  readonly cell: TaggedCell;
}> = ({ cell }) => {
  const lang = useWorkbenchStore((s) => s.lang);
  if (cell.status === 'ok') return null;
  const ui = localizeTaggedCellUi(cell, lang);

  if (cell.status === 'constrained') {
    const isFundingGap = cell.bound === 'funding_gap';
    return (
      <span
        title={ui.description}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 3,
          padding: '1px 6px',
          fontSize: 11,
          fontWeight: 600,
          borderRadius: 'var(--radius-pill)',
          backgroundColor: isFundingGap ? 'var(--danger-soft)' : 'var(--ochre-soft)',
          border: `1px solid ${isFundingGap ? 'var(--danger)' : 'var(--ochre)'}`,
          color: isFundingGap ? 'var(--danger)' : 'var(--ochre)',
          whiteSpace: 'nowrap',
        }}
      >
        {isFundingGap ? (
          <ShieldAlert size={11} strokeWidth={1.5} />
        ) : (
          <AlertTriangle size={11} strokeWidth={1.5} />
        )}
        <span>{ui.badge}</span>
      </span>
    );
  }

  // na or undefined
  const isUndisclosed = cell.status === 'na';
  return (
    <span
      title={ui.description}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 3,
        padding: '1px 6px',
        fontSize: 11,
        fontWeight: 600,
        borderRadius: 'var(--radius-pill)',
        backgroundColor: isUndisclosed ? 'var(--subtle)' : 'var(--danger-soft)',
        border: `1px dashed ${isUndisclosed ? 'var(--border-strong)' : 'var(--danger)'}`,
        color: isUndisclosed ? 'var(--ink-secondary)' : 'var(--danger)',
        whiteSpace: 'nowrap',
      }}
    >
      <AlertTriangle size={11} strokeWidth={1.5} />
      <span>{ui.badge}</span>
    </span>
  );
};
