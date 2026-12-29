import React, { useEffect, useState, useCallback } from 'react';
import { RefreshCw, Search, X } from 'lucide-react';
import { weftApi } from '../lib/api';
import { formatCellValue, formatRelativeTime, formatTimestamp } from '../lib/format';
import type { AuditLogEntry, Tracker } from '../types/weft';
import { StatusBadge } from './StatusBadge';

interface AuditWorkspaceProps {
  trackers: Tracker[];
}

export const AuditWorkspace: React.FC<AuditWorkspaceProps> = ({ trackers }) => {
  const [trackerFilter, setTrackerFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [searchText, setSearchText] = useState('');

  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<AuditLogEntry | null>(null);

  const loadAudit = useCallback(async () => {
    setLoadingAudit(true);
    try {
      const res = await weftApi.listAudit({
        trackerId: trackerFilter || undefined,
        action: actionFilter || undefined,
        limit: 150,
        offset: 0,
      });
      setEntries(res.entries);
      setTotal(res.total);
    } catch {
      // Keep existing
    } finally {
      setLoadingAudit(false);
    }
  }, [trackerFilter, actionFilter]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  const visibleEntries = entries.filter((entry) => {
    const q = searchText.trim().toLowerCase();
    if (!q) return true;
    return (
      entry.recordId.toLowerCase().includes(q) ||
      entry.changedBy.toLowerCase().includes(q) ||
      (entry.trackerName ?? '').toLowerCase().includes(q) ||
      JSON.stringify(entry.diff).toLowerCase().includes(q)
    );
  });

  const actionTone = (action: AuditLogEntry['action']) => {
    if (action === 'CREATE') return 'positive';
    if (action === 'UPDATE') return 'accent';
    if (action === 'RESTORE') return 'warning';
    return 'danger';
  };

  const summariseDiff = (diff: AuditLogEntry['diff']): string => {
    const keys = Object.keys(diff ?? {});
    if (keys.length === 0) return '—';
    const preview = keys.slice(0, 3).map((k) => `${k}: ${formatCellValue(diff[k]?.new)}`);
    const suffix = keys.length > 3 ? ` (+${keys.length - 3})` : '';
    return preview.join(' · ') + suffix;
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-canvas">
      {/* Slim Filter Toolbar */}
      <div className="h-[44px] px-4 border-b border-hairline bg-surface flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="relative w-60">
            <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search record, actor, field…"
              aria-label="Search audit ledger"
              className="w-full h-7 pl-8 pr-6 rounded-md border border-hairline bg-canvas text-[12px] text-ink placeholder:text-ink-muted focus:border-accent"
            />
            {searchText && (
              <button
                type="button"
                onClick={() => setSearchText('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
                aria-label="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <select
            value={trackerFilter}
            onChange={(e) => setTrackerFilter(e.target.value)}
            className="h-7 px-2 rounded-md border border-hairline bg-canvas text-[12px] text-ink"
            aria-label="Filter by tracker"
          >
            <option value="">All Trackers</option>
            {trackers.map((t) => (
              <option key={t.trackerId} value={t.trackerId}>
                {t.name}
              </option>
            ))}
          </select>

          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="h-7 px-2 rounded-md border border-hairline bg-canvas text-[12px] text-ink"
            aria-label="Filter by action"
          >
            <option value="">All Actions</option>
            <option value="CREATE">CREATE</option>
            <option value="UPDATE">UPDATE</option>
            <option value="DELETE">DELETE</option>
            <option value="RESTORE">RESTORE</option>
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-[11px] text-ink-muted">
            {total} {total === 1 ? 'event' : 'events'}
          </span>
          <button
            type="button"
            onClick={() => void loadAudit()}
            disabled={loadingAudit}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded border border-hairline bg-elev hover:bg-hover text-[11.5px] text-ink-secondary hover:text-ink"
          >
            <RefreshCw className={`w-3 h-3 ${loadingAudit ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Internally Scrolling Compact Table */}
      <div className="flex-1 min-h-0 overflow-auto">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-surface border-b border-hairline">
            <tr className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              <th className="py-2 px-4 font-medium">Timestamp</th>
              <th className="py-2 px-4 font-medium">Action</th>
              <th className="py-2 px-4 font-medium">Tracker</th>
              <th className="py-2 px-4 font-medium">Changed Fields Summary</th>
              <th className="py-2 px-4 font-medium text-right">Actor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)]">
            {visibleEntries.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-12 text-center text-[12.5px] text-ink-muted">
                  No audit events match the selected filters.
                </td>
              </tr>
            ) : (
              visibleEntries.map((entry) => (
                <tr
                  key={entry.auditId}
                  onClick={() => setSelectedEntry(entry)}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedEntry(entry);
                    }
                  }}
                  className="h-[34px] cursor-pointer transition-colors hover:bg-hover/65"
                >
                  <td
                    className="py-1.5 px-4 font-mono text-[11.5px] text-ink-muted whitespace-nowrap"
                    title={formatTimestamp(entry.changedAt)}
                  >
                    {formatRelativeTime(entry.changedAt)}
                  </td>
                  <td className="py-1.5 px-4 whitespace-nowrap">
                    <StatusBadge label={entry.action} tone={actionTone(entry.action)} compact />
                  </td>
                  <td className="py-1.5 px-4 text-[12.5px] font-medium text-ink whitespace-nowrap">
                    {entry.trackerName ?? entry.trackerId}
                  </td>
                  <td className="py-1.5 px-4 font-mono text-[11.5px] text-ink-secondary truncate max-w-[460px]">
                    {summariseDiff(entry.diff)}
                  </td>
                  <td className="py-1.5 px-4 font-mono text-[11.5px] text-ink-muted text-right whitespace-nowrap">
                    {entry.changedBy}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Audit Diff Detail Drawer */}
      {selectedEntry && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/45"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedEntry(null);
          }}
        >
          <aside className="w-full max-w-[440px] h-full bg-surface border-l border-hairline-strong shadow-2xl flex flex-col">
            <div className="px-4 py-3 border-b border-hairline flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <StatusBadge
                    label={selectedEntry.action}
                    tone={actionTone(selectedEntry.action)}
                    variant="pill"
                    compact
                  />
                  <h2 className="font-display text-[14px] font-semibold text-ink truncate">
                    {selectedEntry.trackerName ?? selectedEntry.trackerId}
                  </h2>
                </div>
                <div className="font-mono text-[10.5px] text-ink-muted truncate mt-0.5">
                  {selectedEntry.recordId} · {selectedEntry.changedBy} ·{' '}
                  {formatTimestamp(selectedEntry.changedAt)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                className="w-7 h-7 rounded border border-hairline bg-canvas hover:bg-hover flex items-center justify-center text-ink-muted hover:text-ink"
                aria-label="Close audit detail drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                Field-Level Diff ({Object.keys(selectedEntry.diff ?? {}).length})
              </div>
              {Object.entries(selectedEntry.diff ?? {}).length === 0 ? (
                <div className="text-[12px] text-ink-muted">No field diffs recorded.</div>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)] border border-hairline rounded-md bg-canvas">
                  {Object.entries(selectedEntry.diff).map(([fieldKey, d]) => (
                    <div key={fieldKey} className="p-2.5 space-y-1 font-mono text-[11.5px]">
                      <div className="text-ink-muted text-[10.5px] uppercase">{fieldKey}</div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="p-1.5 rounded bg-surface border border-hairline text-ink-muted line-through break-words">
                          {formatCellValue(d.old)}
                        </div>
                        <div className="p-1.5 rounded bg-elev border border-hairline-strong text-ink break-words">
                          {formatCellValue(d.new)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
