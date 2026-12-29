import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  X,
  ExternalLink,
  Trash2,
  GitBranch,
  List,
} from 'lucide-react';
import { weftApi } from '../lib/api';
import { formatCellValue, formatRelativeTime, formatTimestamp } from '../lib/format';
import type { EntityTimelineResponse, SharedEntity, Tracker, TrackerField } from '../types/weft';
import { StatusBadge } from './StatusBadge';
import { WeaveMapView } from './WeaveMapView';

interface EntitiesWorkspaceProps {
  entities: SharedEntity[];
  trackers: Tracker[];
  fieldsByTracker: Record<string, TrackerField[]>;
  onEntityCreated: (entity: SharedEntity) => void;
  onEntityUpdated: (entity: SharedEntity) => void;
  onEntityDeleted: (entityId: string) => void;
  onJumpToTracker: (slug: string) => void;
}

interface MetaPair {
  key: string;
  value: string;
}

function recordToMetaPairs(meta: Record<string, unknown>): MetaPair[] {
  const entries = Object.entries(meta);
  if (entries.length === 0) return [{ key: '', value: '' }];
  return entries.map(([key, val]) => ({
    key,
    value: typeof val === 'string' ? val : JSON.stringify(val),
  }));
}

function metaPairsToRecord(pairs: MetaPair[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const p of pairs) {
    const k = p.key.trim();
    if (!k) continue;
    const raw = p.value.trim();
    if (raw === 'true') out[k] = true;
    else if (raw === 'false') out[k] = false;
    else if (raw !== '' && !Number.isNaN(Number(raw)) && /^-?\d+(\.\d+)?$/.test(raw)) {
      out[k] = Number(raw);
    } else {
      out[k] = raw;
    }
  }
  return out;
}

function formatMetaSummary(meta: Record<string, unknown>): string {
  const entries = Object.entries(meta).slice(0, 2);
  if (entries.length === 0) return '—';
  return entries.map(([k, v]) => `${k}: ${formatCellValue(v)}`).join(' · ');
}

function pluraliseTypeLabel(t: string): string {
  if (t === 'staff') return 'Staff';
  if (t === 'partner') return 'Partners';
  if (t === 'device') return 'Devices';
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export const EntitiesWorkspace: React.FC<EntitiesWorkspaceProps> = ({
  entities,
  trackers,
  fieldsByTracker,
  onEntityCreated,
  onEntityUpdated,
  onEntityDeleted,
  onJumpToTracker,
}) => {
  const [viewMode, setViewMode] = useState<'directory' | 'weave_map'>('directory');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showInactive, setShowInactive] = useState(true);
  const [deletingEntity, setDeletingEntity] = useState(false);

  // Unified right drawer state (handles both viewing timeline & editing, or creating a new entity)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'timeline' | 'edit'>('timeline');
  const [activeEntity, setActiveEntity] = useState<SharedEntity | null>(null);

  const [formType, setFormType] = useState('staff');
  const [customType, setCustomType] = useState('');
  const [formName, setFormName] = useState('');
  const [formIsActive, setFormIsActive] = useState(true);
  const [metaPairs, setMetaPairs] = useState<MetaPair[]>([{ key: '', value: '' }]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [timelineData, setTimelineData] = useState<EntityTimelineResponse | null>(null);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelineError, setTimelineError] = useState<string | null>(null);

  const entityTypes = useMemo(() => {
    const discovered = new Set<string>();
    Object.values(fieldsByTracker).forEach((fields) => {
      fields.forEach((f) => {
        if (f.fieldType === 'entity_ref' && f.config?.entityType) {
          const clean = f.config.entityType.trim().toLowerCase();
          if (clean) discovered.add(clean);
        }
      });
    });
    entities.forEach((e) => {
      if (e.entityType) discovered.add(e.entityType);
    });
    return Array.from(discovered).sort();
  }, [entities, fieldsByTracker]);

  const filteredEntities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entities.filter((e) => {
      if (typeFilter !== 'all' && e.entityType !== typeFilter) return false;
      if (!showInactive && !e.isActive) return false;
      if (!q) return true;
      return (
        e.displayName.toLowerCase().includes(q) ||
        e.entityId.toLowerCase().includes(q) ||
        e.entityType.toLowerCase().includes(q) ||
        JSON.stringify(e.meta).toLowerCase().includes(q)
      );
    });
  }, [entities, typeFilter, showInactive, searchQuery]);

  const populateEditForm = (ent: SharedEntity | null) => {
    setFormError(null);
    if (!ent) {
      if (typeFilter !== 'all' && entityTypes.includes(typeFilter)) {
        setFormType(typeFilter);
        setCustomType('');
      } else if (entityTypes.length > 0) {
        setFormType(entityTypes[0]);
        setCustomType('');
      } else {
        setFormType('__custom__');
        setCustomType('');
      }
      setFormName('');
      setFormIsActive(true);
      setMetaPairs([{ key: '', value: '' }]);
      return;
    }
    if (entityTypes.includes(ent.entityType)) {
      setFormType(ent.entityType);
      setCustomType('');
    } else {
      setFormType('__custom__');
      setCustomType(ent.entityType);
    }
    setFormName(ent.displayName);
    setFormIsActive(ent.isActive);
    setMetaPairs(recordToMetaPairs(ent.meta));
  };

  const openCreateDrawer = () => {
    setActiveEntity(null);
    setTimelineData(null);
    populateEditForm(null);
    setDrawerTab('edit');
    setDrawerOpen(true);
  };

  const openEntityDrawer = async (ent: SharedEntity) => {
    setActiveEntity(ent);
    populateEditForm(ent);
    setDrawerTab('timeline');
    setDrawerOpen(true);
    setTimelineLoading(true);
    setTimelineError(null);
    setTimelineData({
      entity: ent,
      records: [],
      audit: [],
    });
    try {
      const res = await weftApi.getEntityTimeline(ent.entityId);
      setTimelineData(res);
    } catch (err) {
      setTimelineError(err instanceof Error ? err.message : 'Failed to load timeline');
    } finally {
      setTimelineLoading(false);
    }
  };

  const handleSaveEntity = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const resolvedType =
      formType === '__custom__' ? customType.trim().toLowerCase() : formType;
    if (!resolvedType) {
      setFormError('Entity type is required.');
      return;
    }
    if (!formName.trim()) {
      setFormError('Display name is required.');
      return;
    }
    const meta = metaPairsToRecord(metaPairs);
    setSaving(true);
    try {
      if (activeEntity) {
        const updated = await weftApi.updateEntity(activeEntity.entityId, {
          displayName: formName.trim(),
          entityType: resolvedType,
          meta,
          isActive: formIsActive,
        });
        onEntityUpdated(updated);
        setActiveEntity(updated);
        setTimelineData((prev) => (prev ? { ...prev, entity: updated } : prev));
        setDrawerTab('timeline');
      } else {
        const created = await weftApi.createEntity({
          entityType: resolvedType,
          displayName: formName.trim(),
          meta,
          isActive: formIsActive,
        });
        onEntityCreated(created);
        setDrawerOpen(false);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save entity');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEntity = async () => {
    if (!activeEntity || deletingEntity) return;
    const confirmed = window.confirm(
      `Permanently delete "${activeEntity.displayName}" (${activeEntity.entityType})?\n\nExisting tracker rows will keep their stored ID, but this entity will be removed from the shared directory.`,
    );
    if (!confirmed) return;
    setDeletingEntity(true);
    setFormError(null);
    try {
      await weftApi.deleteEntity(activeEntity.entityId);
      onEntityDeleted(activeEntity.entityId);
      setDrawerOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to delete entity');
    } finally {
      setDeletingEntity(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden">
      {/* Slim Left Rail (230px) */}
      <aside className="w-[230px] shrink-0 border-r border-hairline bg-surface flex flex-col p-3 gap-3 min-h-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search entities…"
            aria-label="Search shared entities"
            className="w-full h-8 pl-8 pr-6 rounded-md border border-hairline bg-canvas text-[12px] text-ink placeholder:text-ink-muted focus:border-accent"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
              aria-label="Clear search"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-0.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted px-2 pb-1">
            Entity Types
          </div>
          <button
            type="button"
            onClick={() => setTypeFilter('all')}
            className={`w-full h-8 px-2.5 rounded-md flex items-center justify-between text-[12.5px] transition-colors ${
              typeFilter === 'all'
                ? 'bg-elev text-ink font-medium border border-hairline-strong'
                : 'text-ink-secondary hover:bg-hover/60 hover:text-ink border border-transparent'
            }`}
          >
            <span>All</span>
            <span className="font-mono text-[11px] text-ink-muted">{entities.length}</span>
          </button>

          {entityTypes.length === 0 ? (
            <div className="px-2.5 py-3 mt-1 rounded-md border border-dashed border-hairline text-[11px] text-ink-muted leading-relaxed">
              No entity types yet. Build a tracker with an <span className="font-mono text-ink-secondary">Entity Ref</span> field (or click <strong>New Entity</strong>) to populate types here.
            </div>
          ) : (
            entityTypes.map((t) => {
              const count = entities.filter((e) => e.entityType === t).length;
              const active = typeFilter === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`w-full h-8 px-2.5 rounded-md flex items-center justify-between text-[12.5px] transition-colors ${
                    active
                      ? 'bg-elev text-ink font-medium border border-hairline-strong'
                      : 'text-ink-secondary hover:bg-hover/60 hover:text-ink border border-transparent'
                  }`}
                >
                  <span className="truncate">{pluraliseTypeLabel(t)}</span>
                  <span className="font-mono text-[11px] text-ink-muted">{count}</span>
                </button>
              );
            })
          )}
        </div>

        <div className="shrink-0 pt-2 border-t border-hairline space-y-2.5">
          <label className="flex items-center justify-between px-1 text-[12px] text-ink-secondary cursor-pointer">
            <span>Show inactive</span>
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="accent-[var(--accent-primary)]"
            />
          </label>

          <button
            type="button"
            onClick={openCreateDrawer}
            className="w-full h-8 px-3 rounded-md bg-accent text-surface text-[12.5px] font-semibold hover:opacity-90 inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Entity</span>
          </button>
        </div>
      </aside>

      {/* Right Pane: Directory Table or Visual Weave Map */}
      <section className="flex-1 min-w-0 flex flex-col min-h-0 bg-canvas" aria-label="Entities Workspace">
        <header className="h-[44px] px-4 border-b border-hairline bg-surface flex items-center justify-between gap-3 shrink-0">
          <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-canvas border border-hairline">
            <button
              type="button"
              onClick={() => setViewMode('directory')}
              className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded text-[12px] font-medium transition-colors ${
                viewMode === 'directory'
                  ? 'bg-elev text-ink border border-hairline-strong'
                  : 'text-ink-muted hover:text-ink border border-transparent'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Directory</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('weave_map')}
              className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded text-[12px] font-medium transition-colors ${
                viewMode === 'weave_map'
                  ? 'bg-elev text-ink border border-hairline-strong'
                  : 'text-ink-muted hover:text-ink border border-transparent'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>Weave Map</span>
            </button>
          </div>
          <span className="font-mono text-[11px] text-ink-muted">
            {viewMode === 'directory'
              ? `${filteredEntities.length} ${filteredEntities.length === 1 ? 'entity' : 'entities'}`
              : `${trackers.length} ${trackers.length === 1 ? 'tracker' : 'trackers'} · ${entityTypes.length} shared ${entityTypes.length === 1 ? 'type' : 'types'}`}
          </span>
        </header>

        {viewMode === 'weave_map' ? (
          <WeaveMapView
            trackers={trackers}
            fieldsByTracker={fieldsByTracker}
            entities={entities}
            onJumpToTracker={onJumpToTracker}
            onSelectEntityType={(t) => {
              setTypeFilter(t);
              setViewMode('directory');
            }}
          />
        ) : (
        <div className="flex-1 min-h-0 overflow-auto">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-surface border-b border-hairline">
              <tr className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                <th className="py-2 px-4 font-medium">Name</th>
                <th className="py-2 px-4 font-medium">Type</th>
                <th className="py-2 px-4 font-medium">Key Details</th>
                <th className="py-2 px-4 font-medium text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {filteredEntities.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-12 text-center text-[12.5px] text-ink-muted">
                    No matching entities in the canonical directory.
                  </td>
                </tr>
              ) : (
                filteredEntities.map((ent) => (
                  <tr
                    key={ent.entityId}
                    onClick={() => void openEntityDrawer(ent)}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        void openEntityDrawer(ent);
                      }
                    }}
                    className={`h-[34px] cursor-pointer transition-colors hover:bg-hover/65 ${
                      ent.isActive ? '' : 'opacity-55'
                    }`}
                  >
                    <td className="py-1.5 px-4 font-medium text-[12.5px] text-ink whitespace-nowrap">
                      {ent.displayName}
                    </td>
                    <td className="py-1.5 px-4 text-[12px] text-ink-muted capitalize whitespace-nowrap">
                      {ent.entityType}
                    </td>
                    <td className="py-1.5 px-4 font-mono text-[11.5px] text-ink-secondary truncate max-w-[420px]">
                      {formatMetaSummary(ent.meta)}
                    </td>
                    <td className="py-1.5 px-4 text-right whitespace-nowrap">
                      <StatusBadge
                        label={ent.isActive ? 'Active' : 'Inactive'}
                        tone={ent.isActive ? 'positive' : 'neutral'}
                        marker={ent.isActive ? 'circle' : 'square'}
                        compact
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        )}
      </section>

      {/* Unified Entity Right Drawer (w-440px): Cross-Tracker Timeline + Edit Entity */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/45"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <aside className="w-full max-w-[440px] h-full bg-surface border-l border-hairline-strong shadow-2xl flex flex-col">
            <div className="px-4 py-3 border-b border-hairline bg-surface flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h2 className="font-display text-[14.5px] font-semibold text-ink truncate">
                  {activeEntity ? activeEntity.displayName : 'Create Shared Entity'}
                </h2>
                {activeEntity && (
                  <div className="font-mono text-[10.5px] text-ink-muted truncate">
                    {activeEntity.entityType} · {activeEntity.entityId}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="w-7 h-7 rounded border border-hairline bg-canvas hover:bg-hover flex items-center justify-center text-ink-muted hover:text-ink"
                aria-label="Close entity drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeEntity && (
              <div className="px-4 py-2 border-b border-hairline flex items-center gap-1 bg-canvas/50 shrink-0">
                <button
                  type="button"
                  onClick={() => setDrawerTab('timeline')}
                  className={`h-7 px-3 rounded text-[12px] font-medium transition-colors ${
                    drawerTab === 'timeline'
                      ? 'bg-elev text-ink border border-hairline-strong'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Cross-Tracker Timeline
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerTab('edit')}
                  className={`h-7 px-3 rounded text-[12px] font-medium transition-colors ${
                    drawerTab === 'edit'
                      ? 'bg-elev text-ink border border-hairline-strong'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Edit Entity
                </button>
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto p-4">
              {drawerTab === 'timeline' && activeEntity ? (
                <div className="space-y-5">
                  {timelineLoading ? (
                    <div className="text-[12.5px] text-ink-muted">Loading cross-tracker timeline…</div>
                  ) : timelineError ? (
                    <div className="p-3 rounded border border-danger/40 bg-danger/10 text-[12px] font-mono text-danger">
                      {timelineError}
                    </div>
                  ) : timelineData ? (
                    <>
                      <section className="space-y-2">
                        <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                          Linked Records ({timelineData.records.length})
                        </div>
                        {timelineData.records.length === 0 ? (
                          <div className="p-4 rounded border border-dashed border-hairline text-[12px] text-ink-muted">
                            No tracker rows reference this entity yet.
                          </div>
                        ) : (
                          <div className="divide-y divide-[var(--border-hairline)] border border-hairline rounded-md bg-canvas">
                            {timelineData.records.map((rec) => (
                              <div key={rec.recordId} className="p-2.5 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[12px] font-semibold text-ink">
                                    {rec.trackerName}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDrawerOpen(false);
                                      onJumpToTracker(rec.trackerSlug);
                                    }}
                                    className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
                                  >
                                    <span>Open</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </button>
                                </div>
                                <div className="text-[11.5px] font-mono text-ink-secondary truncate">
                                  {Object.entries(rec.data)
                                    .slice(0, 3)
                                    .map(([k, v]) => `${k}: ${formatCellValue(v)}`)
                                    .join(' · ')}
                                </div>
                                <div
                                  className="font-mono text-[10.5px] text-ink-muted"
                                  title={formatTimestamp(rec.createdAt)}
                                >
                                  {rec.createdBy} · {formatRelativeTime(rec.createdAt)}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </section>

                      <section className="space-y-2 pt-3 border-t border-hairline">
                        <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                          Audit Events ({timelineData.audit.length})
                        </div>
                        {timelineData.audit.length === 0 ? (
                          <div className="text-[12px] text-ink-muted">No audit events recorded.</div>
                        ) : (
                          <div className="divide-y divide-[var(--border-hairline)] border border-hairline rounded-md bg-canvas">
                            {timelineData.audit.map((a) => (
                              <div key={a.auditId} className="px-2.5 py-2 font-mono text-[11px] space-y-0.5">
                                <div className="flex items-center justify-between">
                                  <span className="text-ink font-medium">
                                    {a.action} · {a.trackerName ?? a.trackerId}
                                  </span>
                                  <span className="text-ink-muted">
                                    {formatRelativeTime(a.changedAt)}
                                  </span>
                                </div>
                                <div className="text-ink-muted">
                                  {a.changedBy} · {a.recordId}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </section>
                    </>
                  ) : null}
                </div>
              ) : (
                <form onSubmit={handleSaveEntity} className="space-y-4">
                  <div className="space-y-3">
                    <div>
                      <label className="block font-mono text-[10.5px] uppercase tracking-wider text-ink-muted mb-1">
                        Entity Type
                      </label>
                      <select
                        value={formType}
                        onChange={(e) => setFormType(e.target.value)}
                        className="w-full h-8 px-2.5 rounded-md border border-hairline bg-canvas text-[12.5px] text-ink focus:border-accent"
                      >
                        {entityTypes.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                        <option value="__custom__">Custom type…</option>
                      </select>
                    </div>

                    {formType === '__custom__' && (
                      <div>
                        <label className="block font-mono text-[10.5px] uppercase tracking-wider text-ink-muted mb-1">
                          Custom Type Key
                        </label>
                        <input
                          type="text"
                          value={customType}
                          onChange={(e) => setCustomType(e.target.value)}
                          placeholder="e.g. site, bench"
                          className="w-full h-8 px-2.5 rounded-md border border-hairline bg-canvas font-mono text-[12px] text-ink"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block font-mono text-[10.5px] uppercase tracking-wider text-ink-muted mb-1">
                        Display Name <span className="text-danger">*</span>
                      </label>
                      <input
                        type="text"
                        value={formName}
                        onChange={(e) => setFormName(e.target.value)}
                        placeholder="e.g. Priya Nair"
                        required
                        className="w-full h-8 px-2.5 rounded-md border border-hairline bg-canvas text-[12.5px] text-ink focus:border-accent"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-[12.5px] text-ink cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={formIsActive}
                        onChange={(e) => setFormIsActive(e.target.checked)}
                        className="accent-[var(--accent-primary)]"
                      />
                      <span>Active (selectable in Quick-Log pickers)</span>
                    </label>
                  </div>

                  {/* Companion Attributes (meta JSON) */}
                  <div className="space-y-2 pt-3 border-t border-hairline">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                        Companion Attributes (meta)
                      </span>
                      <button
                        type="button"
                        onClick={() => setMetaPairs((prev) => [...prev, { key: '', value: '' }])}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-hairline bg-elev hover:bg-hover text-[11px] text-ink"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add</span>
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {metaPairs.map((pair, idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={pair.key}
                            onChange={(e) =>
                              setMetaPairs((prev) =>
                                prev.map((p, i) => (i === idx ? { ...p, key: e.target.value } : p)),
                              )
                            }
                            placeholder="key"
                            className="w-1/3 h-8 px-2 rounded-md border border-hairline bg-canvas font-mono text-[11.5px] text-ink"
                          />
                          <input
                            type="text"
                            value={pair.value}
                            onChange={(e) =>
                              setMetaPairs((prev) =>
                                prev.map((p, i) => (i === idx ? { ...p, value: e.target.value } : p)),
                              )
                            }
                            placeholder="value"
                            className="flex-1 h-8 px-2 rounded-md border border-hairline bg-canvas text-[12px] text-ink"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setMetaPairs((prev) =>
                                prev.length === 1
                                  ? [{ key: '', value: '' }]
                                  : prev.filter((_, i) => i !== idx),
                              )
                            }
                            className="p-1 rounded text-ink-muted hover:text-danger"
                            aria-label="Remove attribute row"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {formError && (
                    <div className="text-[12px] font-mono text-danger">{formError}</div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-hairline">
                    <div>
                      {activeEntity && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteEntity()}
                          disabled={deletingEntity}
                          className="inline-flex items-center gap-1 px-2.5 h-8 rounded-md border border-danger/40 bg-danger/10 text-danger text-[12px] font-medium hover:bg-danger/20 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{deletingEntity ? 'Deleting…' : 'Delete Entity'}</span>
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setDrawerOpen(false)}
                        className="px-3 h-8 rounded-md border border-hairline bg-elev text-[12px] text-ink-secondary"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={saving}
                        className="px-4 h-8 rounded-md bg-accent text-surface text-[12.5px] font-semibold hover:opacity-90 disabled:opacity-50"
                      >
                        {saving ? 'Saving…' : activeEntity ? 'Save Changes' : 'Create Entity'}
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
