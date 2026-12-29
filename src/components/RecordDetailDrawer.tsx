import React, { useEffect, useState } from 'react';
import { X, Save, Trash2, RotateCcw, History } from 'lucide-react';
import { weftApi } from '../lib/api';
import { formatCellValue, formatRelativeTime, formatTimestamp } from '../lib/format';
import type {
  AuditLogEntry,
  SharedEntity,
  Tracker,
  TrackerField,
  TrackerRecord,
} from '../types/weft';
import { DynamicFieldInput } from './DynamicFieldInput';

interface RecordDetailDrawerProps {
  record: TrackerRecord | null;
  tracker: Tracker | null;
  fields: TrackerField[];
  entities: SharedEntity[];
  operator: string;
  onClose: () => void;
  onUpdated: (updated: TrackerRecord) => void;
  onDeleted: (recordId: string) => void;
  onRestored: (restored: TrackerRecord) => void;
}

export const RecordDetailDrawer: React.FC<RecordDetailDrawerProps> = ({
  record,
  tracker,
  fields,
  entities,
  operator,
  onClose,
  onUpdated,
  onDeleted,
  onRestored,
}) => {
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [audit, setAudit] = useState<AuditLogEntry[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!record) return;
    setDraft({ ...record.data });
    setError(null);
    setLoadingAudit(true);
    weftApi
      .listAudit({ recordId: record.recordId, limit: 50 })
      .then((res) => setAudit(res.entries))
      .catch(() => setAudit([]))
      .finally(() => setLoadingAudit(false));
  }, [record]);

  if (!record || !tracker) return null;

  const isDeleted = Boolean(record.deletedAt);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    for (const f of fields) {
      if (f.isRequired) {
        const val = draft[f.fieldKey];
        if (val === undefined || val === null || val === '') {
          setError(`Field "${f.label}" is required.`);
          return;
        }
      }
    }
    setSaving(true);
    try {
      const updated = await weftApi.updateRecord(record.recordId, draft, operator);
      onUpdated(updated);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save changes');
    } finally {
      setSaving(false);
    }
  };

  const handleSoftDelete = async () => {
    setSaving(true);
    setError(null);
    try {
      await weftApi.deleteRecord(record.recordId, operator);
      onDeleted(record.recordId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete record');
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = async () => {
    setSaving(true);
    setError(null);
    try {
      const restored = await weftApi.restoreRecord(record.recordId, operator);
      onRestored(restored);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore record');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/35"
      role="dialog"
      aria-modal="true"
      aria-labelledby="record-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="w-full max-w-xl h-full bg-surface border-l border-hairline-strong shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-hairline bg-elev/60">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span id="record-drawer-title" className="font-display text-[15px] font-semibold text-ink">
                {tracker.name}
              </span>
              {isDeleted && (
                <span className="px-1.5 py-0.5 rounded font-mono text-[10.5px] bg-danger/15 text-danger border border-danger/30">
                  SOFT-DELETED
                </span>
              )}
            </div>
            <div className="font-mono text-[11px] text-ink-muted truncate">
              {record.recordId} · logged by {record.createdBy} · {formatTimestamp(record.createdAt)}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded border border-hairline bg-surface hover:bg-hover flex items-center justify-center text-ink-secondary hover:text-ink"
            aria-label="Close record drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {fields.map((field) => (
                <div
                  key={field.fieldId}
                  className={field.fieldType === 'textarea' ? 'sm:col-span-2' : ''}
                >
                  <label className="block text-[11.5px] font-medium text-ink-secondary mb-1">
                    {field.label}
                    {field.isRequired && <span className="text-danger ml-0.5">*</span>}
                  </label>
                  <DynamicFieldInput
                    field={field}
                    value={draft[field.fieldKey]}
                    onChange={(val) =>
                      setDraft((prev) => ({
                        ...prev,
                        [field.fieldKey]: val,
                      }))
                    }
                    entities={entities}
                    recentBucketKey={`${tracker.slug}.${field.fieldKey}`}
                  />
                </div>
              ))}
            </div>

            {error && (
              <div className="p-2.5 rounded border border-danger/40 bg-danger/10 text-[12px] font-mono text-danger">
                {error}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-hairline">
              {isDeleted ? (
                <button
                  type="button"
                  onClick={handleRestore}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3 h-8 rounded border border-positive/50 bg-positive/10 text-positive text-[12.5px] font-medium hover:bg-positive/20 disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restore Record</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSoftDelete}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3 h-8 rounded border border-danger/40 text-danger hover:bg-danger/10 text-[12.5px] font-medium disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Soft-Delete</span>
                </button>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 h-8 rounded border border-hairline bg-elev hover:bg-hover text-[12.5px] text-ink-secondary"
                >
                  Cancel
                </button>
                {!isDeleted && (
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-3.5 h-8 rounded bg-accent text-surface text-[12.5px] font-medium hover:opacity-90 disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{saving ? 'Saving...' : 'Save Changes'}</span>
                  </button>
                )}
              </div>
            </div>
          </form>

          {/* Record Audit History */}
          <section className="space-y-2.5 pt-4 border-t border-hairline">
            <div className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-ink-muted">
              <History className="w-3.5 h-3.5" />
              <span>Record Audit History ({audit.length})</span>
            </div>

            {loadingAudit ? (
              <div className="text-[12px] text-ink-muted">Loading audit trail...</div>
            ) : audit.length === 0 ? (
              <div className="text-[12px] text-ink-muted">No audit events recorded for this row.</div>
            ) : (
              <div className="space-y-2">
                {audit.map((entry) => (
                  <div
                    key={entry.auditId}
                    className="p-2.5 rounded border border-hairline bg-canvas space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[11.5px] font-mono">
                      <span className="font-semibold text-ink">{entry.action}</span>
                      <span className="text-ink-muted" title={formatTimestamp(entry.changedAt)}>
                        {entry.changedBy} · {formatRelativeTime(entry.changedAt)}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {Object.entries(entry.diff).map(([k, d]) => (
                        <div key={k} className="text-[11.5px] font-mono flex flex-wrap items-center gap-1.5">
                          <span className="text-ink-secondary">{k}:</span>
                          <span className="text-ink-muted line-through">
                            {formatCellValue(d.old)}
                          </span>
                          <span className="text-ink-muted">→</span>
                          <span className="text-ink">{formatCellValue(d.new)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
};
