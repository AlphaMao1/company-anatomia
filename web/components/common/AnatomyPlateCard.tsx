import React, { useState } from 'react';
import { GitBranch, Layers, Table2 } from 'lucide-react';
import { EvidenceTag } from '../../../src/schema/cell.js';
import { TaggedCell } from '../../../src/engine/types.js';
import { EvidenceBadge, CellStateBadge } from './EvidenceBadge.js';
import { useWorkbenchStore } from '../../store/useWorkbenchStore.js';
import { t } from '../../i18n/uiStrings.js';

export interface PlateLedgerRow {
  readonly id: string;
  readonly label: string;
  readonly formula: string;
  readonly formattedValue: string;
  readonly benchmarkOrShare: string;
  readonly tag: EvidenceTag;
  readonly sourceId: string;
  readonly cell?: TaggedCell;
  /** Optional model/DAG nodeId enabling 1-click causal dependency inspection */
  readonly inspectNodeId?: string;
}

export interface AnatomyPlateCardProps {
  readonly plateId: string;
  readonly title: string;
  readonly primaryTag?: EvidenceTag;
  readonly primarySourceId?: string;
  readonly headerExtra?: React.ReactNode;
  readonly tableRows: readonly PlateLedgerRow[];
  readonly children: React.ReactNode;
}

/**
 * Mandatory wrapper card for every core 2D chart/diagram (`company-anatomia` Rule #3 & A-05):
 * Provides instant 0ms `[解剖图 ⇄ 表与公式]` flip revealing live formulas, values, ratios,
 * 4-tier evidence tags, primary sources, and row-level Causal DAG trace.
 */
export const AnatomyPlateCard: React.FC<AnatomyPlateCardProps> = ({
  plateId,
  title,
  primaryTag = 'official',
  primarySourceId,
  headerExtra,
  tableRows,
  children,
}) => {
  const globalViewMode = useWorkbenchStore((s) => s.viewMode);
  const lang = useWorkbenchStore((s) => s.lang);
  const openCausalModalForRow = useWorkbenchStore((s) => s.openCausalModalForRow);
  const sources = useWorkbenchStore((s) => s.compiledPack.pack.meta.sources);
  const [localOverrideMode, setLocalOverrideMode] = useState<'stage' | 'table' | null>(null);

  const effectiveMode = localOverrideMode ?? globalViewMode;
  const isTable = effectiveMode === 'table';

  const sourceTitleMap = new Map(sources.map((s) => [s.source_id, s.title]));

  return (
    <section
      className="anatomy-plate-card codex-double-frame"
      data-testid={`anatomy-plate-${plateId}`}
    >
      <header className="anatomy-plate-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <h3 className="anatomy-plate-title">{title}</h3>
          <EvidenceBadge tag={primaryTag} sourceId={primarySourceId} />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {headerExtra}
          <button
            type="button"
            className={`cmd-btn ${isTable ? 'active' : ''}`}
            data-testid={`plate-flip-${plateId}`}
            onClick={() => setLocalOverrideMode(isTable ? 'stage' : 'table')}
          >
            {isTable ? (
              <>
                <Layers size={13} strokeWidth={1.5} />
                <span>{t(lang, 'plate.stage_btn')}</span>
              </>
            ) : (
              <>
                <Table2 size={13} strokeWidth={1.5} />
                <span>{t(lang, 'plate.table_btn')}</span>
              </>
            )}
          </button>
        </div>
      </header>

      <div className="anatomy-plate-body">
        {!isTable ? (
          children
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>{t(lang, 'plate.col_metric')}</th>
                  <th>{t(lang, 'plate.col_formula')}</th>
                  <th className="num">{t(lang, 'plate.col_value')}</th>
                  <th className="num">{t(lang, 'plate.col_share')}</th>
                  <th>{t(lang, 'plate.col_evidence')}</th>
                </tr>
              </thead>
              <tbody>
                {tableRows.map((row) => {
                  const srcTitle = sourceTitleMap.get(row.sourceId) ?? row.sourceId;
                  const clickable = Boolean(row.inspectNodeId);
                  return (
                    <tr
                      key={row.id}
                      className={clickable ? 'clickable-row' : undefined}
                      onClick={() => {
                        if (row.inspectNodeId) {
                          openCausalModalForRow(row.inspectNodeId);
                        }
                      }}
                    >
                      <td style={{ fontWeight: 600 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <span>{row.label}</span>
                          {clickable && (
                            <GitBranch
                              size={12}
                              strokeWidth={1.5}
                              style={{ color: 'var(--prussian)', opacity: 0.75 }}
                            />
                          )}
                        </span>
                      </td>
                      <td className="tabular-nums-mono" style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                        {row.formula}
                      </td>
                      <td className="num tabular-nums-mono" style={{ fontWeight: 700 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          {row.cell && row.cell.status !== 'ok' && <CellStateBadge cell={row.cell} />}
                          <span>{row.formattedValue}</span>
                        </span>
                      </td>
                      <td className="num tabular-nums-mono" style={{ color: 'var(--ink-secondary)' }}>
                        {row.benchmarkOrShare}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <EvidenceBadge tag={row.tag} sourceId={row.sourceId} />
                          <span
                            style={{
                              fontSize: 11.5,
                              color: 'var(--ink-muted)',
                              maxWidth: 260,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={srcTitle}
                          >
                            {row.sourceId}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
