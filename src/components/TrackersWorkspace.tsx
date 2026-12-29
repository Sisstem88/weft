import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Download,
  Pin,
  PinOff,
  Search,
  CornerDownLeft,
  Undo2,
  X,
  Eye,
  EyeOff,
  ChevronsLeft,
  ChevronsRight,
  Plus,
  Sparkles,
} from 'lucide-react';
import { weftApi } from '../lib/api';
import {
  downloadTextFile,
  formatCellValue,
  formatRelativeTime,
  formatTimestamp,
  nowIsoDateTimeLocal,
  pushRecentPick,
  todayIsoDate,
} from '../lib/format';
import type {
  SharedEntity,
  Tracker,
  TrackerField,
  TrackerPreset,
  TrackerRecord,
} from '../types/weft';
import { DynamicFieldInput } from './DynamicFieldInput';
import { StatusBadge } from './StatusBadge';
import { RecordDetailDrawer } from './RecordDetailDrawer';

interface TrackersWorkspaceProps {
  trackers: Tracker[];
  fieldsByTracker: Record<string, TrackerField[]>;
  presetsByTracker: Record<string, TrackerPreset[]>;
  entities: SharedEntity[];
  selectedSlug: string;
  onSelectSlug: (slug: string) => void;
  operator: string;
  onRecordCountDelta: (trackerId: string, delta: number) => void;
  onOpenBuilder: () => void;
  onLoadDemo: () => Promise<void>;
}

interface UndoToastState {
  id: number;
  kind: 'created' | 'deleted';
  recordId: string;
  message: string;
}

const RAIL_COLLAPSE_KEY = 'weft.trackers.railCollapsed.v1';

function loadRailCollapsed(): boolean {
  try {
    return localStorage.getItem(RAIL_COLLAPSE_KEY) === 'true';
  } catch {
    return false;
  }
}

function getDefaultFieldValue(field: TrackerField): unknown {
  if (field.config.defaultValue !== undefined && field.config.defaultValue !== null) {
    return field.config.defaultValue;
  }
  if (field.fieldType === 'boolean') return false;
  if (field.fieldType === 'date') return todayIsoDate();
  if (field.fieldType === 'datetime') return nowIsoDateTimeLocal();
  if (field.fieldType === 'select' && field.config.options && field.config.options.length > 0) {
    return '';
  }
  return '';
}

export const TrackersWorkspace: React.FC<TrackersWorkspaceProps> = ({
  trackers,
  fieldsByTracker,
  presetsByTracker,
  entities,
  selectedSlug,
  onSelectSlug,
  operator,
  onRecordCountDelta,
  onOpenBuilder,
  onLoadDemo,
}) => {
  const activeTrackers = useMemo(
    () => trackers.filter((t) => t.status !== 'archived'),
    [trackers],
  );

  const activeTracker = useMemo(
    () =>
      trackers.find((t) => t.slug === selectedSlug) ??
      activeTrackers[0] ??
      trackers[0] ??
      null,
    [trackers, activeTrackers, selectedSlug],
  );

  const activeTrackerId = activeTracker?.trackerId;
  const activeTrackerSlug = activeTracker?.slug;

  const fields = useMemo(() => {
    if (!activeTrackerId) return [];
    return [...(fieldsByTracker[activeTrackerId] ?? [])].sort(
      (a, b) => a.sortOrder - b.sortOrder,
    );
  }, [activeTrackerId, fieldsByTracker]);

  const presets = useMemo(() => {
    if (!activeTrackerId) return [];
    return presetsByTracker[activeTrackerId] ?? [];
  }, [activeTrackerId, presetsByTracker]);

  const entityById = useMemo(() => {
    const map = new Map<string, SharedEntity>();
    entities.forEach((e) => map.set(e.entityId, e));
    return map;
  }, [entities]);

  const [railCollapsed, setRailCollapsed] = useState<boolean>(loadRailCollapsed);
  const [records, setRecords] = useState<TrackerRecord[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [includeDeleted, setIncludeDeleted] = useState(false);

  const [formValues, setFormValues] = useState<Record<string, unknown>>({});
  const formValuesRef = useRef<Record<string, unknown>>({});
  formValuesRef.current = formValues;
  const [pinnedFields, setPinnedFields] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<TrackerRecord | null>(null);
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);

  const fieldInputRefs = useRef<Record<string, HTMLElement | null>>({});

  const toggleRailCollapsed = (next: boolean) => {
    setRailCollapsed(next);
    try {
      localStorage.setItem(RAIL_COLLAPSE_KEY, String(next));
    } catch {
      // Ignore storage error
    }
  };

  // Initialise form values & sticky pins when switching trackers
  useEffect(() => {
    if (!activeTrackerId) return;
    const initialVals: Record<string, unknown> = {};
    const initialPins: Record<string, boolean> = {};
    for (const f of fields) {
      initialVals[f.fieldKey] = getDefaultFieldValue(f);
      initialPins[f.fieldKey] = Boolean(f.config.stickyDefault);
    }
    formValuesRef.current = initialVals;
    setFormValues(initialVals);
    setPinnedFields(initialPins);
    setFormError(null);
    setSelectedRecord(null);
  }, [activeTrackerId, fields]);

  const fetchRecords = useCallback(async () => {
    if (!activeTrackerSlug) return;
    setLoadingRecords(true);
    try {
      const res = await weftApi.listRecords(activeTrackerSlug, {
        q: searchQuery.trim() || undefined,
        limit: 100,
        offset: 0,
        includeDeleted,
      });
      setRecords(res.records);
      setTotalRecords(res.total);
    } catch {
      // Keep previous list on transient error
    } finally {
      setLoadingRecords(false);
    }
  }, [activeTrackerSlug, searchQuery, includeDeleted]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchRecords();
    }, 90);
    return () => window.clearTimeout(timer);
  }, [fetchRecords]);

  // Auto-dismiss Undo Toast after 6 seconds
  useEffect(() => {
    if (!undoToast) return;
    const timer = window.setTimeout(() => {
      setUndoToast(null);
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [undoToast]);

  const focusFirstUnpinnedField = useCallback(() => {
    const target = fields.find((f) => !pinnedFields[f.fieldKey]) ?? fields[0];
    if (target) {
      requestAnimationFrame(() => {
        fieldInputRefs.current[target.fieldKey]?.focus();
      });
    }
  }, [fields, pinnedFields]);

  const focusNextField = useCallback(
    (currentIndex: number) => {
      for (let i = currentIndex + 1; i < fields.length; i++) {
        const candidate = fields[i];
        if (!pinnedFields[candidate.fieldKey]) {
          fieldInputRefs.current[candidate.fieldKey]?.focus();
          return;
        }
      }
      if (currentIndex + 1 < fields.length) {
        fieldInputRefs.current[fields[currentIndex + 1].fieldKey]?.focus();
      }
    },
    [fields, pinnedFields],
  );

  const applyPreset = useCallback(
    (preset: TrackerPreset) => {
      if (!activeTrackerId) return;
      setFormValues((prev) => {
        const next = {
          ...prev,
          ...preset.defaultValues,
        };
        formValuesRef.current = next;
        return next;
      });
      if (railCollapsed) {
        toggleRailCollapsed(false);
      }
      focusFirstUnpinnedField();
    },
    [activeTrackerId, railCollapsed, focusFirstUnpinnedField],
  );

  // Alt+1..9 global hotkeys for Quick-Log Presets
  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key >= '1' && e.key <= '9') {
        const match = presets.find((p) => p.hotkey === e.key);
        if (match) {
          e.preventDefault();
          applyPreset(match);
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, [presets, applyPreset]);

  const handleSubmitQuickLog = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeTracker || submitting) return;
    setFormError(null);

    const currentValues = formValuesRef.current;
    const payloadData: Record<string, unknown> = {};
    for (const f of fields) {
      const val = currentValues[f.fieldKey];
      if (f.isRequired && (val === undefined || val === null || val === '')) {
        setFormError(`"${f.label}" is required.`);
        fieldInputRefs.current[f.fieldKey]?.focus();
        return;
      }
      if (f.fieldType === 'number' && val !== '' && val !== null && val !== undefined) {
        const num = Number(val);
        if (Number.isNaN(num)) {
          setFormError(`"${f.label}" must be a valid number.`);
          fieldInputRefs.current[f.fieldKey]?.focus();
          return;
        }
        payloadData[f.fieldKey] = num;
      } else if (f.fieldType === 'boolean') {
        payloadData[f.fieldKey] = Boolean(val);
      } else if (val !== undefined && val !== '') {
        payloadData[f.fieldKey] = val;
      }
    }

    setSubmitting(true);
    try {
      const created = await weftApi.createRecord(activeTracker.slug, payloadData, operator);

      for (const f of fields) {
        const v = payloadData[f.fieldKey];
        if ((f.fieldType === 'entity_ref' || f.fieldType === 'select') && typeof v === 'string' && v) {
          pushRecentPick(`${activeTracker.slug}.${f.fieldKey}`, v);
        }
      }

      setRecords((prev) => [created, ...prev]);
      setTotalRecords((n) => n + 1);
      onRecordCountDelta(activeTracker.trackerId, 1);

      setFormValues((prev) => {
        const next: Record<string, unknown> = {};
        for (const f of fields) {
          next[f.fieldKey] = pinnedFields[f.fieldKey]
            ? prev[f.fieldKey]
            : getDefaultFieldValue(f);
        }
        formValuesRef.current = next;
        return next;
      });

      setUndoToast({
        id: Date.now(),
        kind: 'created',
        recordId: created.recordId,
        message: `Logged entry (${created.recordId})`,
      });

      focusFirstUnpinnedField();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to log record');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUndoToast = async () => {
    if (!undoToast || !activeTracker) return;
    const toast = undoToast;
    setUndoToast(null);
    try {
      if (toast.kind === 'created') {
        await weftApi.deleteRecord(toast.recordId, operator);
        setRecords((prev) => prev.filter((r) => r.recordId !== toast.recordId));
        setTotalRecords((n) => Math.max(0, n - 1));
        onRecordCountDelta(activeTracker.trackerId, -1);
      } else {
        const restored = await weftApi.restoreRecord(toast.recordId, operator);
        setRecords((prev) => [restored, ...prev]);
        setTotalRecords((n) => n + 1);
        onRecordCountDelta(activeTracker.trackerId, 1);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Undo failed');
    }
  };

  const handleExportCsv = async () => {
    if (!activeTracker) return;
    try {
      const res = await weftApi.exportCsv(activeTracker.slug);
      downloadTextFile(res.filename, res.csv);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'CSV export failed');
    }
  };

  const renderLedgerCell = (field: TrackerField, rawVal: unknown) => {
    if (rawVal === undefined || rawVal === null || rawVal === '') {
      return <span className="text-ink-muted">—</span>;
    }

    if (field.fieldType === 'entity_ref') {
      const ent = entityById.get(String(rawVal));
      if (!ent) {
        return <span className="font-mono text-[11.5px] text-ink-muted">{String(rawVal)}</span>;
      }
      return (
        <span className="inline-flex items-center gap-1.5 text-[12.5px] text-ink whitespace-nowrap">
          <span>{ent.displayName}</span>
          {!ent.isActive && (
            <span className="font-mono text-[10px] text-ink-muted">(archived)</span>
          )}
        </span>
      );
    }

    if (field.fieldType === 'select') {
      const opt = field.config.options?.find((o) => o.value === String(rawVal));
      if (opt) {
        return <StatusBadge option={opt} compact />;
      }
      return <StatusBadge label={String(rawVal)} tone="neutral" compact />;
    }

    if (field.fieldType === 'boolean') {
      const yes = Boolean(rawVal);
      return (
        <StatusBadge
          label={yes ? 'Yes' : 'No'}
          tone={yes ? 'positive' : 'neutral'}
          marker={yes ? 'circle' : 'none'}
          compact
        />
      );
    }

    if (field.fieldType === 'number' || field.fieldType === 'date' || field.fieldType === 'datetime') {
      return (
        <span className="font-mono text-[12px] text-ink-secondary whitespace-nowrap">
          {formatCellValue(rawVal)}
        </span>
      );
    }

    return (
      <span className="text-[12.5px] text-ink truncate block max-w-[240px]" title={formatCellValue(rawVal)}>
        {formatCellValue(rawVal)}
      </span>
    );
  };

  if (!activeTracker) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-6">
        <div className="weft-card p-6 max-w-md text-center space-y-4">
          <div className="space-y-1.5">
            <h2 className="font-display text-[16px] font-semibold text-ink">
              Your Weft Workspace Is Ready
            </h2>
            <p className="text-[12.5px] text-ink-muted leading-relaxed">
              Start with a 1-click starter template or custom schema in Builder, import a spreadsheet, or load the sample demo dataset to explore.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onOpenBuilder}
              className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md bg-accent text-surface text-[12.5px] font-semibold hover:opacity-90"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Open Builder</span>
            </button>
            <button
              type="button"
              onClick={() => void onLoadDemo()}
              className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md border border-hairline bg-elev hover:bg-hover text-[12.5px] font-medium text-ink"
            >
              <Sparkles className="w-3.5 h-3.5 text-accent" />
              <span>Load Demo Workspace</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden">
      {/* Left Quick-Log Zone (Collapsible 360px Rail) */}
      {!railCollapsed && (
        <aside
          className="w-[360px] shrink-0 border-r border-hairline bg-surface flex flex-col min-h-0"
          aria-label="Quick-Log Entry Rail"
        >
          {/* Rail Top Strip: Tracker Switcher + Collapse Toggle */}
          <div className="h-[44px] px-3 border-b border-hairline flex items-center gap-2 shrink-0">
            <label htmlFor="tracker-switcher" className="sr-only">
              Active Tracker
            </label>
            <select
              id="tracker-switcher"
              value={activeTracker.slug}
              onChange={(e) => onSelectSlug(e.target.value)}
              className="flex-1 min-w-0 h-8 px-2.5 rounded-md border border-hairline bg-canvas font-display text-[13px] font-semibold text-ink cursor-pointer focus:border-accent"
            >
              {trackers.map((t) => (
                <option key={t.trackerId} value={t.slug}>
                  {t.name} ({t.recordCount})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => toggleRailCollapsed(true)}
              className="w-7 h-7 rounded border border-hairline bg-canvas hover:bg-hover flex items-center justify-center text-ink-muted hover:text-ink shrink-0"
              title="Collapse Quick-Log rail"
              aria-label="Collapse Quick-Log rail"
            >
              <ChevronsLeft className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Slim Quick-Log Presets Strip */}
          {presets.length > 0 && (
            <div className="px-3 py-2 border-b border-hairline flex flex-wrap items-center gap-1.5 shrink-0">
              {presets.map((preset) => (
                <button
                  key={preset.presetId}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="inline-flex items-center gap-1 h-6 px-2 rounded border border-hairline bg-canvas hover:bg-hover hover:border-hairline-strong text-[11.5px] text-ink-secondary hover:text-ink transition-colors"
                  title={
                    preset.hotkey
                      ? `Apply preset "${preset.label}" (Alt+${preset.hotkey})`
                      : `Apply preset "${preset.label}"`
                  }
                >
                  {preset.hotkey && (
                    <span className="font-mono text-[9.5px] text-ink-muted">
                      ⌥{preset.hotkey}
                    </span>
                  )}
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>
          )}

          {/* Unboxed Scrollable Field Stack + Sticky Log Footer */}
          <form onSubmit={handleSubmitQuickLog} className="flex-1 min-h-0 flex flex-col">
            <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-2.5">
              {fields.map((field, idx) => {
                const pinned = Boolean(pinnedFields[field.fieldKey]);
                const isLast = idx === fields.length - 1;
                return (
                  <div key={field.fieldId} className="group space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`field-${field.fieldKey}`}
                        className="font-mono text-[10.5px] uppercase tracking-wider text-ink-muted truncate"
                      >
                        {field.label}
                        {field.isRequired && <span className="text-danger ml-0.5">*</span>}
                      </label>
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() =>
                          setPinnedFields((prev) => ({
                            ...prev,
                            [field.fieldKey]: !prev[field.fieldKey],
                          }))
                        }
                        aria-pressed={pinned}
                        title={
                          pinned
                            ? 'Unpin value (clears after logging)'
                            : 'Pin sticky value across submissions'
                        }
                        className={`inline-flex items-center gap-1 px-1 py-0.5 rounded font-mono text-[10px] transition-opacity ${
                          pinned
                            ? 'opacity-100 text-accent'
                            : 'opacity-0 group-hover:opacity-100 focus:opacity-100 text-ink-muted hover:text-ink'
                        }`}
                      >
                        {pinned ? <Pin className="w-3 h-3" /> : <PinOff className="w-3 h-3" />}
                        {pinned && <span>Pinned</span>}
                      </button>
                    </div>

                    <DynamicFieldInput
                      field={field}
                      value={formValues[field.fieldKey]}
                      onChange={(val) =>
                        setFormValues((prev) => {
                          const next = {
                            ...prev,
                            [field.fieldKey]: val,
                          };
                          formValuesRef.current = next;
                          return next;
                        })
                      }
                      entities={entities}
                      recentBucketKey={`${activeTracker.slug}.${field.fieldKey}`}
                      inputRef={(el) => {
                        fieldInputRefs.current[field.fieldKey] = el;
                      }}
                      onAdvanceFocus={
                        isLast ? () => void handleSubmitQuickLog() : () => focusNextField(idx)
                      }
                      onSubmitShortcut={() => void handleSubmitQuickLog()}
                    />
                  </div>
                );
              })}
            </div>

            <div className="shrink-0 p-3 border-t border-hairline bg-surface space-y-2">
              {formError && (
                <div className="text-[11.5px] font-mono text-danger" role="alert">
                  {formError}
                </div>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="w-full h-8 px-3 rounded-md bg-accent text-surface text-[12.5px] font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity inline-flex items-center justify-center gap-1.5"
              >
                <CornerDownLeft className="w-3.5 h-3.5" />
                <span>{submitting ? 'Logging…' : 'Log Entry'}</span>
              </button>
            </div>
          </form>
        </aside>
      )}

      {/* Right Ledger Zone */}
      <section className="flex-1 min-w-0 flex flex-col min-h-0 bg-canvas" aria-label="Entries Ledger">
        {/* Slim 44px Header Strip */}
        <div className="h-[44px] px-4 border-b border-hairline bg-surface flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {railCollapsed && (
              <>
                <button
                  type="button"
                  onClick={() => toggleRailCollapsed(false)}
                  className="inline-flex items-center gap-1 h-7 px-2 rounded border border-hairline bg-elev hover:bg-hover text-[11.5px] font-medium text-ink shrink-0"
                  title="Expand Quick-Log rail"
                >
                  <ChevronsRight className="w-3.5 h-3.5" />
                  <span>Quick-Log</span>
                </button>
                <select
                  aria-label="Active Tracker"
                  value={activeTracker.slug}
                  onChange={(e) => onSelectSlug(e.target.value)}
                  className="h-7 px-2 rounded border border-hairline bg-canvas font-display text-[12.5px] font-semibold text-ink cursor-pointer"
                >
                  {trackers.map((t) => (
                    <option key={t.trackerId} value={t.slug}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </>
            )}

            <div className="relative w-56">
              <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Filter ${activeTracker.name}…`}
                aria-label="Filter tracker records"
                className="w-full h-7 pl-8 pr-6 rounded-md border border-hairline bg-canvas text-[12px] text-ink placeholder:text-ink-muted focus:border-accent"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
                  aria-label="Clear search"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="font-mono text-[11px] text-ink-muted">
              {totalRecords} {totalRecords === 1 ? 'record' : 'records'}
            </span>

            <button
              type="button"
              onClick={() => setIncludeDeleted((v) => !v)}
              className={`w-7 h-7 rounded border flex items-center justify-center transition-colors ${
                includeDeleted
                  ? 'border-hairline-strong bg-elev text-ink'
                  : 'border-hairline bg-canvas text-ink-muted hover:text-ink'
              }`}
              title={includeDeleted ? 'Hide soft-deleted rows' : 'Show soft-deleted rows'}
              aria-label="Toggle deleted rows"
              aria-pressed={includeDeleted}
            >
              {includeDeleted ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded border border-hairline bg-elev hover:bg-hover text-[11.5px] text-ink-secondary hover:text-ink transition-colors"
              title="Export tracker to CSV"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>
          </div>
        </div>

        {/* Internally Scrolling Ledger Table */}
        <div className="flex-1 min-h-0 overflow-auto">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-surface border-b border-hairline">
              <tr className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                {fields.map((f) => (
                  <th key={f.fieldId} className="py-2 px-3 whitespace-nowrap font-medium">
                    {f.label}
                  </th>
                ))}
                <th className="py-2 px-3 whitespace-nowrap font-medium text-right">Logged</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {loadingRecords && records.length === 0 ? (
                <tr>
                  <td colSpan={fields.length + 1} className="py-10 text-center text-[12.5px] text-ink-muted">
                    Loading records…
                  </td>
                </tr>
              ) : records.length === 0 ? (
                <tr>
                  <td colSpan={fields.length + 1} className="py-12 text-center text-[12.5px] text-ink-muted">
                    No matching records found. Log a new entry on the left.
                  </td>
                </tr>
              ) : (
                records.map((rec) => {
                  const deleted = Boolean(rec.deletedAt);
                  return (
                    <tr
                      key={rec.recordId}
                      onClick={() => setSelectedRecord(rec)}
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedRecord(rec);
                        }
                      }}
                      className={`h-[34px] cursor-pointer transition-colors hover:bg-hover/65 ${
                        deleted ? 'opacity-50' : ''
                      }`}
                    >
                      {fields.map((f) => (
                        <td key={f.fieldId} className="py-1.5 px-3 align-middle">
                          {renderLedgerCell(f, rec.data[f.fieldKey])}
                        </td>
                      ))}
                      <td
                        className="py-1.5 px-3 align-middle whitespace-nowrap text-right font-mono text-[11px] text-ink-muted"
                        title={`${formatTimestamp(rec.createdAt)} · ${rec.createdBy} · ${rec.recordId}`}
                      >
                        {deleted ? (
                          <span className="text-danger mr-1.5 uppercase text-[9.5px]">deleted</span>
                        ) : null}
                        {formatRelativeTime(rec.createdAt)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Record Detail & Edit Drawer */}
      <RecordDetailDrawer
        record={selectedRecord}
        tracker={activeTracker}
        fields={fields}
        entities={entities}
        operator={operator}
        onClose={() => setSelectedRecord(null)}
        onUpdated={(updated) => {
          setRecords((prev) => prev.map((r) => (r.recordId === updated.recordId ? updated : r)));
        }}
        onDeleted={(recordId) => {
          setRecords((prev) =>
            includeDeleted
              ? prev.map((r) =>
                  r.recordId === recordId ? { ...r, deletedAt: new Date().toISOString() } : r,
                )
              : prev.filter((r) => r.recordId !== recordId),
          );
          if (!includeDeleted) {
            setTotalRecords((n) => Math.max(0, n - 1));
            onRecordCountDelta(activeTracker.trackerId, -1);
          }
          setUndoToast({
            id: Date.now(),
            kind: 'deleted',
            recordId,
            message: `Soft-deleted ${recordId}`,
          });
        }}
        onRestored={(restored) => {
          setRecords((prev) =>
            prev.map((r) => (r.recordId === restored.recordId ? restored : r)),
          );
          onRecordCountDelta(activeTracker.trackerId, 1);
        }}
      />

      {/* Non-blocking 6-second Undo Toast */}
      {undoToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex items-center gap-3 px-3.5 py-2 rounded-md bg-elev text-ink shadow-xl border border-hairline-strong"
        >
          <span className="font-mono text-[12px]">{undoToast.message}</span>
          <button
            type="button"
            onClick={() => void handleUndoToast()}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-accent text-surface text-[11.5px] font-semibold hover:opacity-90"
          >
            <Undo2 className="w-3 h-3" />
            <span>Undo</span>
          </button>
          <button
            type="button"
            onClick={() => setUndoToast(null)}
            className="text-ink-muted hover:text-ink"
            aria-label="Dismiss toast"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
