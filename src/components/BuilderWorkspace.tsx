import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  UploadCloud,
  Play,
  Layers,
  Save,
  Check,
  Copy,
  Code2,
  Download,
  Upload,
  Sparkles,
  RotateCcw,
  ChevronRight,
} from 'lucide-react';
import { weftApi } from '../lib/api';
import {
  downloadTextFile,
  fileToBase64,
  formatCellValue,
  slugifySnakeCase,
  todayIsoDate,
} from '../lib/format';
import { TRACKER_STARTER_TEMPLATES, type TrackerStarterTemplate } from '../lib/templates';
import type {
  CreateTrackerFieldInput,
  CreateTrackerPresetInput,
  FieldType,
  ImportDetectedField,
  ImportPreviewResponse,
  InputStyle,
  ReadonlyQueryResponse,
  SelectOption,
  SelectTone,
  StageParallaxResponse,
  StatusMarker,
  Tracker,
  TrackerField,
  TrackerPreset,
  TrackerStatus,
  WorkspaceBackupBundle,
} from '../types/weft';

interface BuilderWorkspaceProps {
  trackers: Tracker[];
  fieldsByTracker: Record<string, TrackerField[]>;
  presetsByTracker: Record<string, TrackerPreset[]>;
  operator: string;
  onWorkspaceChanged: (focusSlug?: string) => Promise<void>;
}

interface DraftField {
  fieldId?: string;
  fieldKey: string;
  label: string;
  fieldType: FieldType;
  inputStyle: InputStyle;
  isRequired: boolean;
  stickyDefault: boolean;
  placeholder: string;
  entityType: string;
  min?: string;
  max?: string;
  pattern?: string;
  unique?: boolean;
  options: SelectOption[];
}

interface DraftPreset {
  label: string;
  hotkey: string;
  defaultValues: Record<string, unknown>;
  rawJsonMode?: boolean;
  rawJsonText?: string;
}

const FIELD_TYPES: FieldType[] = [
  'text',
  'textarea',
  'number',
  'boolean',
  'date',
  'datetime',
  'select',
  'entity_ref',
];

const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'Short Text',
  textarea: 'Long Text / Notes',
  number: 'Number',
  boolean: 'Yes / No',
  date: 'Date',
  datetime: 'Date & Time',
  select: 'Dropdown / Status',
  entity_ref: 'Linked Entity (Weave)',
};

const INPUT_STYLES: InputStyle[] = [
  'auto',
  'combobox',
  'radio_pills',
  'checkbox',
  'text',
  'textarea',
];

const INPUT_STYLE_LABELS: Record<InputStyle, string> = {
  auto: 'Auto (Recommended)',
  combobox: 'Searchable Dropdown',
  radio_pills: 'Pill Buttons',
  checkbox: 'Checkbox',
  text: 'Single-Line Input',
  textarea: 'Multi-Line Box',
};

const TONES: SelectTone[] = ['neutral', 'accent', 'positive', 'warning', 'danger'];
const MARKERS: StatusMarker[] = ['circle', 'triangle', 'square', 'diamond', 'cross', 'none'];

function emptyField(idx: number): DraftField {
  return {
    fieldKey: `field_${idx + 1}`,
    label: `Field ${idx + 1}`,
    fieldType: 'text',
    inputStyle: 'auto',
    isRequired: false,
    stickyDefault: false,
    placeholder: '',
    entityType: 'staff',
    min: '',
    max: '',
    pattern: '',
    unique: false,
    options: [
      { value: 'open', label: 'Open', tone: 'neutral', marker: 'circle' },
      { value: 'done', label: 'Done', tone: 'positive', marker: 'diamond' },
    ],
  };
}

export const BuilderWorkspace: React.FC<BuilderWorkspaceProps> = ({
  trackers,
  fieldsByTracker,
  presetsByTracker,
  operator,
  onWorkspaceChanged,
}) => {
  const [selectedSlug, setSelectedSlug] = useState<string>(() => trackers[0]?.slug ?? '__new__');
  const [activeTab, setActiveTab] = useState<
    'fields' | 'presets_import' | 'sql_parallax' | 'backup_data'
  >('fields');
  const [selectedFieldIdx, setSelectedFieldIdx] = useState<number>(0);
  const [deletingTracker, setDeletingTracker] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupStatus, setBackupStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<TrackerStatus>('active');
  const [fields, setFields] = useState<DraftField[]>([emptyField(0)]);
  const [presets, setPresets] = useState<DraftPreset[]>([]);
  const [savingTracker, setSavingTracker] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // Drag-and-drop CSV/XLSX Importer state
  const [dragOver, setDragOver] = useState(false);
  const [importingPreview, setImportingPreview] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPreviewResponse | null>(null);
  const [importSourceFile, setImportSourceFile] = useState<{
    filename: string;
    contentBase64: string;
  } | null>(null);
  const [importFields, setImportFields] = useState<ImportDetectedField[]>([]);
  const [importTargetMode, setImportTargetMode] = useState<'new' | 'existing'>('new');
  const [importName, setImportName] = useState('');
  const [importSlug, setImportSlug] = useState('');
  const [importExistingSlug, setImportExistingSlug] = useState('');
  const [committingImport, setCommittingImport] = useState(false);
  const [importStatus, setImportStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // SQL & Parallax state
  const [copiedSql, setCopiedSql] = useState(false);
  const [sqlQuery, setSqlQuery] = useState('');
  const [runningSql, setRunningSql] = useState(false);
  const [sqlResult, setSqlResult] = useState<ReadonlyQueryResponse | null>(null);
  const [sqlError, setSqlError] = useState<string | null>(null);
  const [stagingName, setStagingName] = useState('');
  const [stagingBusy, setStagingBusy] = useState(false);
  const [stagedInfo, setStagedInfo] = useState<StageParallaxResponse | null>(null);

  const selectedTracker = useMemo(
    () => trackers.find((t) => t.slug === selectedSlug) ?? null,
    [trackers, selectedSlug],
  );

  // Sync builder state when switching tracker
  useEffect(() => {
    setSaveMessage(null);
    setSelectedFieldIdx(0);
    if (selectedSlug === '__new__' || !selectedTracker) {
      setName('');
      setSlug('');
      setSlugManuallyEdited(false);
      setDescription('');
      setStatus('active');
      setFields([emptyField(0)]);
      setPresets([]);
      setSqlQuery('SELECT * FROM v_device_rma_dispatch LIMIT 25');
      setStagingName('weft_export');
      return;
    }

    setName(selectedTracker.name);
    setSlug(selectedTracker.slug);
    setSlugManuallyEdited(true);
    setDescription(selectedTracker.description ?? '');
    setStatus(selectedTracker.status);

    const existingFields = [...(fieldsByTracker[selectedTracker.trackerId] ?? [])].sort(
      (a, b) => a.sortOrder - b.sortOrder,
    );
    setFields(
      existingFields.map((f) => ({
        fieldId: f.fieldId,
        fieldKey: f.fieldKey,
        label: f.label,
        fieldType: f.fieldType,
        inputStyle: f.inputStyle,
        isRequired: f.isRequired,
        stickyDefault: Boolean(f.config.stickyDefault),
        placeholder: f.config.placeholder ?? '',
        entityType: f.config.entityType ?? 'staff',
        min: f.config.min !== undefined ? String(f.config.min) : '',
        max: f.config.max !== undefined ? String(f.config.max) : '',
        pattern: f.config.pattern ?? '',
        unique: Boolean(f.config.unique),
        options: f.config.options ?? [],
      })),
    );

    const existingPresets = presetsByTracker[selectedTracker.trackerId] ?? [];
    setPresets(
      existingPresets.map((p) => ({
        label: p.label,
        hotkey: p.hotkey ?? '',
        defaultValues: { ...p.defaultValues },
        rawJsonMode: false,
        rawJsonText: JSON.stringify(p.defaultValues, null, 2),
      })),
    );

    setSqlQuery(`SELECT * FROM v_${selectedTracker.slug} LIMIT 25`);
    setStagingName(selectedTracker.slug);
  }, [selectedSlug, selectedTracker, fieldsByTracker, presetsByTracker]);

  const activeField = fields[selectedFieldIdx] ?? null;

  const updateActiveField = (patch: Partial<DraftField>) => {
    setFields((prev) =>
      prev.map((f, i) => (i === selectedFieldIdx ? { ...f, ...patch } : f)),
    );
  };

  const toCreateFieldInput = (f: DraftField, index: number): CreateTrackerFieldInput => {
    const config: CreateTrackerFieldInput['config'] = {
      stickyDefault: f.stickyDefault || undefined,
      placeholder: f.placeholder.trim() || undefined,
      unique: f.unique || undefined,
    };
    if (f.min !== undefined && f.min !== '' && !Number.isNaN(Number(f.min))) {
      config.min = Number(f.min);
    }
    if (f.max !== undefined && f.max !== '' && !Number.isNaN(Number(f.max))) {
      config.max = Number(f.max);
    }
    if (f.pattern && f.pattern.trim()) {
      config.pattern = f.pattern.trim();
    }
    if (f.fieldType === 'entity_ref') {
      config.entityType = f.entityType.trim() || 'staff';
    }
    if (f.fieldType === 'select') {
      config.options = f.options.filter((o) => o.value.trim() && o.label.trim());
    }
    return {
      fieldKey: slugifySnakeCase(f.fieldKey || f.label),
      label: f.label.trim() || f.fieldKey,
      fieldType: f.fieldType,
      inputStyle: f.inputStyle,
      config,
      isRequired: f.isRequired,
      sortOrder: index,
    };
  };

  const toPresetInputs = (): CreateTrackerPresetInput[] => {
    return presets
      .filter((p) => p.label.trim())
      .map((p) => {
        let vals = p.defaultValues;
        if (p.rawJsonMode && p.rawJsonText !== undefined) {
          try {
            vals = JSON.parse(p.rawJsonText || '{}') as Record<string, unknown>;
          } catch {
            vals = p.defaultValues;
          }
        }
        return {
          label: p.label.trim(),
          hotkey: p.hotkey.trim() || null,
          defaultValues: vals,
        };
      });
  };

  const handleSaveTracker = async () => {
    setSaveMessage(null);
    if (!name.trim()) {
      setSaveMessage({ ok: false, text: 'Tracker name is required.' });
      return;
    }
    if (fields.length === 0) {
      setSaveMessage({ ok: false, text: 'Add at least one field.' });
      return;
    }

    setSavingTracker(true);
    try {
      const preparedFields = fields.map(toCreateFieldInput);
      const preparedPresets = toPresetInputs();

      if (!selectedTracker) {
        const finalSlug = slugifySnakeCase(slug || name);
        const res = await weftApi.createTracker({
          name: name.trim(),
          slug: finalSlug,
          description: description.trim() || null,
          status,
          fields: preparedFields,
          presets: preparedPresets,
        });
        await onWorkspaceChanged(res.tracker.slug);
        setSelectedSlug(res.tracker.slug);
        setSaveMessage({ ok: true, text: `Created "${res.tracker.name}"` });
      } else {
        const addFields: CreateTrackerFieldInput[] = [];
        const updateFields: NonNullable<Parameters<typeof weftApi.updateTracker>[1]['updateFields']> = [];
        preparedFields.forEach((pf, idx) => {
          const orig = fields[idx];
          if (orig.fieldId) {
            updateFields.push({
              fieldId: orig.fieldId,
              ...pf,
            });
          } else {
            addFields.push(pf);
          }
        });

        const res = await weftApi.updateTracker(selectedTracker.slug, {
          name: name.trim(),
          description: description.trim() || null,
          status,
          addFields: addFields.length > 0 ? addFields : undefined,
          updateFields: updateFields.length > 0 ? updateFields : undefined,
          presets: preparedPresets,
        });
        await onWorkspaceChanged(res.tracker.slug);
        setSaveMessage({ ok: true, text: `Saved "${res.tracker.name}"` });
      }
    } catch (err) {
      setSaveMessage({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to save tracker',
      });
    } finally {
      setSavingTracker(false);
    }
  };

  const moveField = (idx: number, dir: -1 | 1, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= fields.length) return;
    setFields((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
    if (selectedFieldIdx === idx) setSelectedFieldIdx(nextIdx);
    else if (selectedFieldIdx === nextIdx) setSelectedFieldIdx(idx);
  };

  const removeField = async (idx: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const target = fields[idx];
    if (!target) return;

    if (target.fieldId && selectedTracker) {
      const confirmed = window.confirm(
        `Permanently remove the column "${target.label}" from "${selectedTracker.name}"?\n\nExisting record values for this column will no longer appear in the ledger or SQL view.`,
      );
      if (!confirmed) return;
      try {
        await weftApi.deleteField(selectedTracker.slug, target.fieldKey);
        await onWorkspaceChanged(selectedTracker.slug);
        setSaveMessage({ ok: true, text: `Removed column "${target.label}"` });
      } catch (err) {
        setSaveMessage({
          ok: false,
          text: err instanceof Error ? err.message : 'Failed to remove column',
        });
      }
      return;
    }

    setFields((prev) => prev.filter((_, i) => i !== idx));
    setSelectedFieldIdx((cur) => Math.max(0, cur >= idx ? cur - 1 : cur));
  };

  const handleDeleteTracker = async () => {
    if (!selectedTracker || deletingTracker) return;
    const confirmed = window.confirm(
      `Permanently delete "${selectedTracker.name}" and all ${selectedTracker.recordCount} logged record(s)?\n\nThis removes its schema, presets, records, and SQL view. This cannot be undone.`,
    );
    if (!confirmed) return;
    setDeletingTracker(true);
    setSaveMessage(null);
    try {
      await weftApi.deleteTracker(selectedTracker.slug);
      setSelectedSlug('__new__');
      await onWorkspaceChanged();
      setSaveMessage({ ok: true, text: `Deleted "${selectedTracker.name}"` });
    } catch (err) {
      setSaveMessage({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to delete tracker',
      });
    } finally {
      setDeletingTracker(false);
    }
  };

  const applyStarterTemplate = (tpl: TrackerStarterTemplate) => {
    setSelectedSlug('__new__');
    setName(tpl.name);
    setSlug(tpl.slug);
    setSlugManuallyEdited(false);
    setDescription(tpl.description);
    setStatus('active');
    setFields(
      tpl.fields.map((f) => ({
        fieldKey: f.fieldKey,
        label: f.label,
        fieldType: f.fieldType,
        inputStyle: f.inputStyle ?? 'auto',
        isRequired: Boolean(f.isRequired),
        stickyDefault: Boolean(f.config?.stickyDefault),
        placeholder: f.config?.placeholder ?? '',
        entityType: f.config?.entityType ?? 'staff',
        min: f.config?.min !== undefined ? String(f.config.min) : '',
        max: f.config?.max !== undefined ? String(f.config.max) : '',
        pattern: f.config?.pattern ?? '',
        unique: Boolean(f.config?.unique),
        options: f.config?.options ?? [],
      })),
    );
    setPresets(
      tpl.presets.map((p) => ({
        label: p.label,
        hotkey: p.hotkey ?? '',
        defaultValues: { ...p.defaultValues },
        rawJsonMode: false,
        rawJsonText: JSON.stringify(p.defaultValues, null, 2),
      })),
    );
    setSelectedFieldIdx(0);
    setSaveMessage({
      ok: true,
      text: `Loaded "${tpl.name}" template — review columns and click Create Tracker.`,
    });
  };

  const handleExportBackup = async () => {
    setBackupBusy(true);
    setBackupStatus(null);
    try {
      const bundle = await weftApi.exportWorkspaceBundle();
      const json = JSON.stringify(bundle, null, 2);
      downloadTextFile(`weft-backup-${todayIsoDate()}.weft.json`, json, 'application/json');
      setBackupStatus({
        ok: true,
        text: `Exported ${bundle.trackers.length} tracker(s), ${bundle.entities.length} entity(ies), and ${bundle.records.length} record(s).`,
      });
    } catch (err) {
      setBackupStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Backup export failed',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreBackupFile = async (file: File) => {
    setBackupStatus(null);
    const confirmed = window.confirm(
      `Restore workspace from "${file.name}"?\n\nThis will replace all current trackers, entities, records, and audit entries in your workspace.`,
    );
    if (!confirmed) return;
    setBackupBusy(true);
    try {
      const text = await file.text();
      const bundle = JSON.parse(text) as WorkspaceBackupBundle;
      const res = await weftApi.importWorkspaceBundle(bundle);
      await onWorkspaceChanged();
      setSelectedSlug('__new__');
      setBackupStatus({
        ok: true,
        text: `Restored ${res.trackersRestored} tracker(s), ${res.entitiesRestored} entity(ies), and ${res.recordsRestored} record(s).`,
      });
    } catch (err) {
      setBackupStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to restore backup file',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleLoadDemo = async () => {
    setBackupStatus(null);
    setBackupBusy(true);
    try {
      await weftApi.loadDemoWorkspace();
      await onWorkspaceChanged();
      setBackupStatus({ ok: true, text: 'Demo workspace loaded.' });
    } catch (err) {
      setBackupStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to load demo workspace',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleResetWorkspace = async () => {
    const confirmed = window.confirm(
      'Wipe the entire Weft workspace back to a clean blank slate?\n\nAll trackers, entities, records, and audit entries will be permanently deleted. Export a .weft.json backup first if you want to keep your data.',
    );
    if (!confirmed) return;
    setBackupStatus(null);
    setBackupBusy(true);
    try {
      await weftApi.resetWorkspace();
      setSelectedSlug('__new__');
      await onWorkspaceChanged();
      setBackupStatus({ ok: true, text: 'Workspace reset to a clean blank slate.' });
    } catch (err) {
      setBackupStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to reset workspace',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImportFile = async (file: File) => {
    setImportStatus(null);
    setImportingPreview(true);
    try {
      const b64 = await fileToBase64(file);
      const preview = await weftApi.importPreview(file.name, b64);
      setImportSourceFile({ filename: file.name, contentBase64: b64 });
      setImportPreview(preview);
      setImportFields(preview.detectedFields);
      setImportName(preview.suggestedName);
      setImportSlug(preview.suggestedSlug);
      setImportTargetMode('new');
      if (trackers[0]) setImportExistingSlug(trackers[0].slug);
    } catch (err) {
      setImportStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Preview failed',
      });
    } finally {
      setImportingPreview(false);
    }
  };

  const handleCommitImport = async () => {
    if (!importPreview) return;
    setImportStatus(null);
    setCommittingImport(true);
    try {
      const fieldsPayload: CreateTrackerFieldInput[] = importFields.map((f, idx) => ({
        fieldKey: slugifySnakeCase(f.fieldKey),
        label: f.label,
        fieldType: f.fieldType,
        inputStyle: f.inputStyle ?? 'auto',
        config: f.config ?? (f.matchedEntityType ? { entityType: f.matchedEntityType } : {}),
        isRequired: Boolean(f.isRequired),
        sortOrder: idx,
      }));
      const res = await weftApi.importCommit({
        name: importName.trim() || importPreview.suggestedName,
        slug: slugifySnakeCase(importSlug || importPreview.suggestedSlug),
        fields: fieldsPayload,
        rows: importPreview.sampleRows,
        filename: importSourceFile?.filename,
        contentBase64: importSourceFile?.contentBase64,
        existingTrackerSlug:
          importTargetMode === 'existing' && importExistingSlug ? importExistingSlug : undefined,
        createdBy: operator,
      });
      await onWorkspaceChanged(res.tracker.slug);
      setSelectedSlug(res.tracker.slug);
      setImportStatus({
        ok: true,
        text: `Imported ${res.importedCount} rows into "${res.tracker.name}".`,
      });
      setImportPreview(null);
      setImportSourceFile(null);
    } catch (err) {
      setImportStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Import commit failed',
      });
    } finally {
      setCommittingImport(false);
    }
  };

  const handleRunQuery = async () => {
    if (!sqlQuery.trim()) return;
    setRunningSql(true);
    setSqlError(null);
    try {
      const res = await weftApi.queryReadonly(sqlQuery);
      setSqlResult(res);
    } catch (err) {
      setSqlError(err instanceof Error ? err.message : 'Query failed');
      setSqlResult(null);
    } finally {
      setRunningSql(false);
    }
  };

  const handleStageParallax = async () => {
    if (!sqlQuery.trim()) return;
    setStagingBusy(true);
    setSqlError(null);
    try {
      const res = await weftApi.stageParallax(
        sqlQuery,
        slugifySnakeCase(stagingName || selectedTracker?.slug || 'weft_export'),
      );
      setStagedInfo(res);
    } catch (err) {
      setSqlError(err instanceof Error ? err.message : 'Parallax staging failed');
    } finally {
      setStagingBusy(false);
    }
  };

  const handleCopySql = async () => {
    if (!selectedTracker) return;
    try {
      await navigator.clipboard.writeText(selectedTracker.viewSql);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden">
      {/* Slim Left Rail (240px): + New Tracker & Tracker List */}
      <aside className="w-[240px] shrink-0 border-r border-hairline bg-surface flex flex-col p-3 gap-2.5 min-h-0">
        <button
          type="button"
          onClick={() => setSelectedSlug('__new__')}
          className={`w-full h-8 px-3 rounded-md text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
            selectedSlug === '__new__'
              ? 'bg-accent text-surface'
              : 'bg-elev border border-hairline hover:bg-hover text-ink'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Tracker</span>
        </button>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-0.5 pt-1">
          <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted px-2 pb-1">
            Trackers ({trackers.length})
          </div>
          {trackers.map((t) => {
            const active = selectedSlug === t.slug;
            const dotColor =
              t.status === 'active'
                ? 'var(--tone-positive)'
                : t.status === 'draft'
                  ? 'var(--tone-warning)'
                  : 'var(--ink-muted)';
            return (
              <button
                key={t.trackerId}
                type="button"
                onClick={() => setSelectedSlug(t.slug)}
                className={`w-full h-8 px-2.5 rounded-md flex items-center justify-between gap-2 text-left text-[12.5px] transition-colors ${
                  active
                    ? 'bg-elev text-ink font-medium border border-hairline-strong'
                    : 'text-ink-secondary hover:bg-hover/60 hover:text-ink border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: dotColor }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{t.name}</span>
                </span>
                <span className="font-mono text-[10.5px] text-ink-muted shrink-0">
                  {t.recordCount}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Centre Main Pane */}
      <section className="flex-1 min-w-0 flex flex-col min-h-0 bg-canvas">
        {/* Slim Header Bar (h-11) */}
        <header className="h-11 px-4 border-b border-hairline bg-surface flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <input
              type="text"
              value={name}
              onChange={(e) => {
                const v = e.target.value;
                setName(v);
                if (!slugManuallyEdited && !selectedTracker) {
                  setSlug(slugifySnakeCase(v));
                }
              }}
              placeholder="Tracker name…"
              aria-label="Tracker Name"
              className="w-52 h-8 px-2.5 rounded-md border border-hairline bg-canvas font-display text-[13px] font-semibold text-ink focus:border-accent"
            />

            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as TrackerStatus)}
              aria-label="Tracker Status"
              className="h-8 px-2 rounded-md border border-hairline bg-canvas font-mono text-[11.5px] text-ink"
            >
              <option value="active">active</option>
              <option value="draft">draft</option>
              <option value="archived">archived</option>
            </select>

            <span className="w-px h-4 bg-hairline shrink-0" aria-hidden="true" />

            {/* 4 Clean Sub-Tabs */}
            <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-canvas border border-hairline">
              {(
                [
                  ['fields', 'Fields'],
                  ['presets_import', 'Presets & Import'],
                  ['sql_parallax', 'SQL & Parallax'],
                  ['backup_data', 'Backup & Data'],
                ] as const
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setActiveTab(tabId)}
                  className={`h-6 px-2.5 rounded text-[12px] font-medium transition-colors ${
                    activeTab === tabId
                      ? 'bg-elev text-ink border border-hairline-strong'
                      : 'text-ink-muted hover:text-ink border border-transparent'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {saveMessage && (
              <span
                className="font-mono text-[11px] max-w-[260px] truncate"
                title={saveMessage.text}
                style={{ color: saveMessage.ok ? 'var(--tone-positive)' : 'var(--tone-danger)' }}
              >
                {saveMessage.text}
              </span>
            )}
            {selectedTracker && (
              <button
                type="button"
                onClick={() => void handleDeleteTracker()}
                disabled={deletingTracker}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-danger/40 bg-danger/10 text-danger text-[12px] font-medium hover:bg-danger/20 disabled:opacity-50"
                title="Permanently delete this tracker and all its records"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingTracker ? 'Deleting…' : 'Delete'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleSaveTracker()}
              disabled={savingTracker}
              className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md bg-accent text-surface text-[12.5px] font-semibold hover:opacity-90 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {savingTracker
                  ? 'Saving…'
                  : selectedTracker
                    ? 'Save Changes'
                    : 'Create Tracker'}
              </span>
            </button>
          </div>
        </header>

        {/* Tab 1: Fields (2-pane list + 360px focused inspector) */}
        {activeTab === 'fields' && (
          <div className="flex-1 min-h-0 flex overflow-hidden">
            {/* Left Field List */}
            <div className="flex-1 min-w-0 flex flex-col min-h-0 bg-canvas">
              {/* Starter Templates Bar when creating a new tracker */}
              {!selectedTracker && (
                <div className="px-4 py-2.5 border-b border-hairline bg-surface/80 space-y-1.5 shrink-0">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                      <Sparkles className="w-3 h-3 text-accent" />
                      <span>1-Click Starter Templates (pre-wired to weave together)</span>
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {TRACKER_STARTER_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => applyStarterTemplate(tpl)}
                        title={`${tpl.description} (Weaves via: ${tpl.sharedEntities.join(', ')})`}
                        className="h-7 px-2.5 rounded-md border border-hairline bg-canvas hover:bg-hover hover:border-hairline-strong text-[12px] text-ink inline-flex items-center gap-1.5 transition-colors"
                      >
                        <span className="font-medium">{tpl.name}</span>
                        <span className="font-mono text-[10px] text-ink-muted">
                          {tpl.sharedEntities.join(' · ')}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="px-4 py-2 border-b border-hairline bg-surface/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="What does this tracker record? (optional)…"
                    aria-label="Tracker description"
                    className="flex-1 min-w-[180px] h-7 px-2.5 rounded border border-hairline bg-canvas text-[12px] text-ink placeholder:text-ink-muted"
                  />
                  <details className="relative">
                    <summary className="list-none cursor-pointer h-7 px-2 rounded border border-hairline bg-canvas hover:bg-hover inline-flex items-center gap-1 font-mono text-[10.5px] text-ink-muted hover:text-ink">
                      <ChevronRight className="w-3 h-3" />
                      <span>Advanced</span>
                    </summary>
                    <div className="absolute right-0 top-8 z-20 w-72 p-3 rounded-md border border-hairline-strong bg-surface shadow-lg space-y-2">
                      <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                        SQL View &amp; Technical Identifier
                      </div>
                      <p className="text-[11px] text-ink-muted leading-snug">
                        Weft automatically creates a read-only DuckDB view named{' '}
                        <code className="font-mono text-ink">v_{slug || 'slug'}</code> for SQL queries and Parallax exports.
                      </p>
                      {!selectedTracker && (
                        <div>
                          <label className="block font-mono text-[10px] text-ink-muted mb-1">
                            Tracker Slug (snake_case)
                          </label>
                          <input
                            type="text"
                            value={slug}
                            onChange={(e) => {
                              setSlugManuallyEdited(true);
                              setSlug(e.target.value);
                            }}
                            placeholder="snake_case_slug"
                            aria-label="Tracker slug"
                            className="w-full h-7 px-2 rounded border border-hairline bg-canvas font-mono text-[11.5px] text-ink"
                          />
                        </div>
                      )}
                    </div>
                  </details>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const nextIdx = fields.length;
                    setFields((prev) => [...prev, emptyField(prev.length)]);
                    setSelectedFieldIdx(nextIdx);
                  }}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-hairline bg-elev hover:bg-hover text-[12px] text-ink shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Column</span>
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--border-hairline)]">
                {fields.map((field, idx) => {
                  const selected = idx === selectedFieldIdx;
                  return (
                    <div
                      key={idx}
                      onClick={() => setSelectedFieldIdx(idx)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedFieldIdx(idx);
                        }
                      }}
                      className={`group h-[36px] px-4 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                        selected
                          ? 'bg-elev text-ink'
                          : 'hover:bg-hover/60 text-ink-secondary'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-medium text-[12.5px] text-ink truncate min-w-[110px]">
                          {field.label || 'Untitled'}
                        </span>
                        <span className="font-mono text-[11px] text-ink-muted truncate">
                          {field.fieldKey}
                        </span>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono text-[11px] text-ink-muted">
                          {FIELD_TYPE_LABELS[field.fieldType]}
                        </span>
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{
                            backgroundColor: field.isRequired
                              ? 'var(--tone-warning)'
                              : 'transparent',
                          }}
                          title={field.isRequired ? 'Required' : 'Optional'}
                        />
                        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                          <button
                            type="button"
                            onClick={(e) => moveField(idx, -1, e)}
                            disabled={idx === 0}
                            className="p-1 rounded text-ink-muted hover:text-ink disabled:opacity-30"
                            title="Move up"
                            aria-label="Move field up"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => moveField(idx, 1, e)}
                            disabled={idx === fields.length - 1}
                            className="p-1 rounded text-ink-muted hover:text-ink disabled:opacity-30"
                            title="Move down"
                            aria-label="Move field down"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          {fields.length > 1 && (
                            <button
                              type="button"
                              onClick={(e) => void removeField(idx, e)}
                              className="p-1 rounded text-ink-muted hover:text-danger"
                              title={field.fieldId ? 'Permanently remove column' : 'Remove draft column'}
                              aria-label="Remove column"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right Focused Field Inspector (360px) */}
            <aside className="w-[360px] shrink-0 border-l border-hairline bg-surface overflow-y-auto p-4 space-y-4">
              {!activeField ? (
                <div className="text-[12.5px] text-ink-muted">
                  Select a field on the left to inspect or configure it.
                </div>
              ) : (
                <>
                  <div className="pb-2 border-b border-hairline">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                      Field Inspector
                    </div>
                    <div className="font-display text-[14px] font-semibold text-ink truncate">
                      {activeField.label || activeField.fieldKey}
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-muted mb-1">
                        Column Label
                      </label>
                      <input
                        type="text"
                        value={activeField.label}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateActiveField({
                            label: val,
                            fieldKey: activeField.fieldId
                              ? activeField.fieldKey
                              : slugifySnakeCase(val),
                          });
                        }}
                        className="w-full h-8 px-2.5 rounded-md border border-hairline bg-canvas text-[12.5px] text-ink"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-muted mb-1">
                          Data Type
                        </label>
                        <select
                          value={activeField.fieldType}
                          onChange={(e) =>
                            updateActiveField({ fieldType: e.target.value as FieldType })
                          }
                          className="w-full h-8 px-2 rounded-md border border-hairline bg-canvas text-[12px] text-ink"
                        >
                          {FIELD_TYPES.map((ft) => (
                            <option key={ft} value={ft}>
                              {FIELD_TYPE_LABELS[ft]}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-muted mb-1">
                          Entry Control
                        </label>
                        <select
                          value={activeField.inputStyle}
                          onChange={(e) =>
                            updateActiveField({ inputStyle: e.target.value as InputStyle })
                          }
                          className="w-full h-8 px-2 rounded-md border border-hairline bg-canvas text-[12px] text-ink"
                        >
                          {INPUT_STYLES.map((st) => (
                            <option key={st} value={st}>
                              {INPUT_STYLE_LABELS[st]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-muted mb-1">
                        Input Hint (Placeholder)
                      </label>
                      <input
                        type="text"
                        value={activeField.placeholder}
                        onChange={(e) => updateActiveField({ placeholder: e.target.value })}
                        placeholder="Grey hint shown inside empty input…"
                        className="w-full h-8 px-2.5 rounded-md border border-hairline bg-canvas text-[12px] text-ink"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1 text-[12px] text-ink-secondary">
                      <label className="flex items-center gap-2 cursor-pointer" title="Block saving if left blank">
                        <input
                          type="checkbox"
                          checked={activeField.isRequired}
                          onChange={(e) => updateActiveField({ isRequired: e.target.checked })}
                          className="accent-[var(--accent-primary)]"
                        />
                        <span>Required</span>
                      </label>
                      <label
                        className="flex items-center gap-2 cursor-pointer"
                        title="Keep the last entered value pinned when logging multiple rows in a row"
                      >
                        <input
                          type="checkbox"
                          checked={activeField.stickyDefault}
                          onChange={(e) =>
                            updateActiveField({ stickyDefault: e.target.checked })
                          }
                          className="accent-[var(--accent-primary)]"
                        />
                        <span>Remember Value</span>
                      </label>
                      <label
                        className="flex items-center gap-2 cursor-pointer col-span-2"
                        title="Prevent duplicate values in this column (useful for SKUs or Ticket IDs)"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(activeField.unique)}
                          onChange={(e) => updateActiveField({ unique: e.target.checked })}
                          className="accent-[var(--accent-primary)]"
                        />
                        <span>Must Be Unique (no duplicates)</span>
                      </label>
                    </div>

                    {activeField.fieldType === 'entity_ref' && (
                      <div className="pt-2 border-t border-hairline space-y-1">
                        <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                          Linked Entity Type (Weave Key)
                        </label>
                        <input
                          type="text"
                          value={activeField.entityType}
                          onChange={(e) => updateActiveField({ entityType: e.target.value })}
                          placeholder="e.g. staff, customer, product, supplier"
                          className="w-full h-8 px-2.5 rounded-md border border-hairline bg-canvas font-mono text-[12px] text-ink"
                        />
                        <p className="text-[11px] text-ink-muted leading-snug">
                          Trackers sharing the same entity type automatically weave together in Entities &amp; Weave Map.
                        </p>
                      </div>
                    )}

                    {activeField.fieldType === 'number' && (
                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-hairline">
                        <div>
                          <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-muted mb-1">
                            Minimum
                          </label>
                          <input
                            type="number"
                            value={activeField.min ?? ''}
                            onChange={(e) => updateActiveField({ min: e.target.value })}
                            className="w-full h-8 px-2 rounded-md border border-hairline bg-canvas font-mono text-[12px] text-ink"
                          />
                        </div>
                        <div>
                          <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-muted mb-1">
                            Maximum
                          </label>
                          <input
                            type="number"
                            value={activeField.max ?? ''}
                            onChange={(e) => updateActiveField({ max: e.target.value })}
                            className="w-full h-8 px-2 rounded-md border border-hairline bg-canvas font-mono text-[12px] text-ink"
                          />
                        </div>
                      </div>
                    )}

                    {/* Collapsible Advanced Section: Field Key + Regex Pattern */}
                    <details className="pt-2 border-t border-hairline">
                      <summary className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-ink-muted hover:text-ink select-none">
                        Advanced (Column ID &amp; Validation Pattern)
                      </summary>
                      <div className="pt-2.5 space-y-2.5">
                        <div>
                          <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-muted mb-1">
                            Column ID (field_key)
                          </label>
                          <input
                            type="text"
                            value={activeField.fieldKey}
                            disabled={Boolean(activeField.fieldId)}
                            onChange={(e) => updateActiveField({ fieldKey: e.target.value })}
                            className="w-full h-8 px-2.5 rounded-md border border-hairline bg-canvas font-mono text-[12px] text-ink disabled:opacity-60"
                          />
                        </div>

                        {activeField.fieldType === 'text' && (
                          <div>
                            <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-muted mb-1">
                              Format Rule (Regex Pattern)
                            </label>
                            <input
                              type="text"
                              value={activeField.pattern ?? ''}
                              onChange={(e) => updateActiveField({ pattern: e.target.value })}
                              placeholder="e.g. ^RMA-[0-9]+$"
                              className="w-full h-8 px-2.5 rounded-md border border-hairline bg-canvas font-mono text-[11.5px] text-ink"
                            />
                            <p className="text-[10.5px] text-ink-muted mt-1">
                              Optional code rule to enforce an exact format such as RMA-001.
                            </p>
                          </div>
                        )}
                      </div>
                    </details>

                    {activeField.fieldType === 'select' && (
                      <div className="pt-2 border-t border-hairline space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                            Options ({activeField.options.length})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateActiveField({
                                options: [
                                  ...activeField.options,
                                  {
                                    value: `opt_${activeField.options.length + 1}`,
                                    label: `Option ${activeField.options.length + 1}`,
                                    tone: 'neutral',
                                    marker: 'circle',
                                  },
                                ],
                              })
                            }
                            className="text-[11px] text-accent hover:underline"
                          >
                            + Add option
                          </button>
                        </div>

                        <div className="space-y-1.5">
                          {activeField.options.map((opt, optIdx) => (
                            <div key={optIdx} className="grid grid-cols-12 gap-1 items-center">
                              <input
                                type="text"
                                value={opt.label}
                                placeholder="Label"
                                onChange={(e) => {
                                  const val = e.target.value;
                                  updateActiveField({
                                    options: activeField.options.map((o, oi) =>
                                      oi === optIdx
                                        ? { ...o, label: val, value: slugifySnakeCase(val) }
                                        : o,
                                    ),
                                  });
                                }}
                                className="col-span-5 h-7 px-2 rounded border border-hairline bg-canvas text-[11.5px] text-ink"
                              />
                              <select
                                value={opt.tone ?? 'neutral'}
                                onChange={(e) =>
                                  updateActiveField({
                                    options: activeField.options.map((o, oi) =>
                                      oi === optIdx
                                        ? { ...o, tone: e.target.value as SelectTone }
                                        : o,
                                    ),
                                  })
                                }
                                className="col-span-3 h-7 px-1 rounded border border-hairline bg-canvas text-[11px] text-ink"
                              >
                                {TONES.map((t) => (
                                  <option key={t} value={t}>
                                    {t}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={opt.marker ?? 'circle'}
                                onChange={(e) =>
                                  updateActiveField({
                                    options: activeField.options.map((o, oi) =>
                                      oi === optIdx
                                        ? { ...o, marker: e.target.value as StatusMarker }
                                        : o,
                                    ),
                                  })
                                }
                                className="col-span-3 h-7 px-1 rounded border border-hairline bg-canvas text-[11px] text-ink"
                              >
                                {MARKERS.map((m) => (
                                  <option key={m} value={m}>
                                    {m}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() =>
                                  updateActiveField({
                                    options: activeField.options.filter((_, oi) => oi !== optIdx),
                                  })
                                }
                                className="col-span-1 text-center text-ink-muted hover:text-danger"
                                aria-label="Remove option"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </aside>
          </div>
        )}

        {/* Tab 2: Presets & Import */}
        {activeTab === 'presets_import' && (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)] overflow-hidden">
            {/* Quick-Log Presets Builder */}
            <div className="min-h-0 overflow-y-auto p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-[14px] font-semibold text-ink">
                    Quick-Log Presets
                  </h3>
                  <p className="text-[11.5px] text-ink-muted">
                    One-click &amp; Alt+1..9 prefill templates for fast entry.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setPresets((prev) => [
                      ...prev,
                      {
                        label: `Preset ${prev.length + 1}`,
                        hotkey: String(Math.min(prev.length + 1, 9)),
                        defaultValues: {},
                        rawJsonMode: false,
                        rawJsonText: '{}',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-hairline bg-elev hover:bg-hover text-[12px] text-ink"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Preset</span>
                </button>
              </div>

              {presets.length === 0 ? (
                <div className="p-6 rounded-md border border-dashed border-hairline text-center text-[12px] text-ink-muted">
                  No presets configured yet. Add a preset to prefill common field values.
                </div>
              ) : (
                <div className="space-y-3">
                  {presets.map((p, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-md border border-hairline bg-surface space-y-2.5"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={p.label}
                          onChange={(e) =>
                            setPresets((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, label: e.target.value } : item,
                              ),
                            )
                          }
                          placeholder="Preset label"
                          className="flex-1 h-8 px-2.5 rounded-md border border-hairline bg-canvas text-[12.5px] text-ink"
                        />
                        <input
                          type="text"
                          maxLength={1}
                          value={p.hotkey}
                          onChange={(e) =>
                            setPresets((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, hotkey: e.target.value } : item,
                              ),
                            )
                          }
                          placeholder="1-9"
                          title="Alt+1..9 hotkey"
                          className="w-12 h-8 px-2 rounded-md border border-hairline bg-canvas font-mono text-[12px] text-center text-ink"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setPresets((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      rawJsonMode: !item.rawJsonMode,
                                      rawJsonText: JSON.stringify(item.defaultValues, null, 2),
                                    }
                                  : item,
                              ),
                            )
                          }
                          className={`h-8 px-2 rounded border text-[11px] font-mono inline-flex items-center gap-1 ${
                            p.rawJsonMode
                              ? 'border-hairline-strong bg-elev text-ink'
                              : 'border-hairline bg-canvas text-ink-muted hover:text-ink'
                          }`}
                          title="Toggle raw JSON editor"
                        >
                          <Code2 className="w-3 h-3" />
                          <span>JSON</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPresets((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 text-ink-muted hover:text-danger"
                          aria-label="Remove preset"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {p.rawJsonMode ? (
                        <textarea
                          rows={3}
                          value={p.rawJsonText ?? ''}
                          onChange={(e) => {
                            const txt = e.target.value;
                            let parsed = p.defaultValues;
                            try {
                              parsed = JSON.parse(txt) as Record<string, unknown>;
                            } catch {
                              // Allow intermediate invalid JSON while typing
                            }
                            setPresets((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, rawJsonText: txt, defaultValues: parsed }
                                  : item,
                              ),
                            );
                          }}
                          className="w-full p-2 rounded-md border border-hairline bg-canvas font-mono text-[11.5px] text-ink"
                        />
                      ) : (
                        <div className="grid grid-cols-2 gap-2">
                          {fields.slice(0, 6).map((f) => {
                            const cur = p.defaultValues[f.fieldKey];
                            return (
                              <div key={f.fieldKey}>
                                <label className="block font-mono text-[10px] text-ink-muted truncate mb-0.5">
                                  {f.label}
                                </label>
                                {f.fieldType === 'select' && f.options.length > 0 ? (
                                  <select
                                    value={typeof cur === 'string' ? cur : ''}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setPresets((prev) =>
                                        prev.map((item, i) => {
                                          if (i !== idx) return item;
                                          const nextVals = { ...item.defaultValues };
                                          if (val === '') delete nextVals[f.fieldKey];
                                          else nextVals[f.fieldKey] = val;
                                          return { ...item, defaultValues: nextVals };
                                        }),
                                      );
                                    }}
                                    className="w-full h-7 px-2 rounded border border-hairline bg-canvas text-[11.5px] text-ink"
                                  >
                                    <option value="">(unchanged)</option>
                                    {f.options.map((o) => (
                                      <option key={o.value} value={o.value}>
                                        {o.label}
                                      </option>
                                    ))}
                                  </select>
                                ) : f.fieldType === 'boolean' ? (
                                  <select
                                    value={cur === undefined ? '' : String(Boolean(cur))}
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      setPresets((prev) =>
                                        prev.map((item, i) => {
                                          if (i !== idx) return item;
                                          const nextVals = { ...item.defaultValues };
                                          if (v === '') delete nextVals[f.fieldKey];
                                          else nextVals[f.fieldKey] = v === 'true';
                                          return { ...item, defaultValues: nextVals };
                                        }),
                                      );
                                    }}
                                    className="w-full h-7 px-2 rounded border border-hairline bg-canvas text-[11.5px] text-ink"
                                  >
                                    <option value="">(unchanged)</option>
                                    <option value="true">Yes</option>
                                    <option value="false">No</option>
                                  </select>
                                ) : (
                                  <input
                                    type="text"
                                    value={cur === undefined ? '' : String(cur)}
                                    placeholder="(unchanged)"
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      setPresets((prev) =>
                                        prev.map((item, i) => {
                                          if (i !== idx) return item;
                                          const nextVals = { ...item.defaultValues };
                                          if (v === '') delete nextVals[f.fieldKey];
                                          else nextVals[f.fieldKey] = v;
                                          return { ...item, defaultValues: nextVals };
                                        }),
                                      );
                                    }}
                                    className="w-full h-7 px-2 rounded border border-hairline bg-canvas text-[11.5px] text-ink"
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Drag-and-Drop CSV/XLSX Importer */}
            <div className="min-h-0 overflow-y-auto p-4 space-y-3">
              <div>
                <h3 className="font-display text-[14px] font-semibold text-ink">
                  Spreadsheet Importer (.csv / .xlsx)
                </h3>
                <p className="text-[11.5px] text-ink-muted">
                  Infers column types, matches canonical entities, and imports rows directly.
                </p>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleImportFile(file);
                }}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`border border-dashed rounded-md p-5 text-center cursor-pointer transition-colors ${
                  dragOver
                    ? 'border-accent bg-elev'
                    : 'border-hairline-strong bg-surface hover:bg-hover/40'
                }`}
              >
                <UploadCloud className="w-5 h-5 text-accent mx-auto mb-1.5" />
                <div className="text-[12.5px] font-medium text-ink">
                  {importingPreview
                    ? 'Inspecting spreadsheet…'
                    : 'Drop a .csv or .xlsx file here, or click to browse'}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleImportFile(file);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </div>

              {importPreview && (
                <div className="p-3 rounded-md border border-hairline bg-surface space-y-3">
                  <div className="flex items-center justify-between text-[11.5px] font-mono">
                    <span className="text-ink-secondary">
                      {importPreview.detectedFields.length} columns · {importPreview.totalRows} rows
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setImportPreview(null);
                        setImportSourceFile(null);
                      }}
                      className="text-ink-muted hover:text-ink"
                    >
                      Discard
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={importTargetMode}
                      onChange={(e) => setImportTargetMode(e.target.value as 'new' | 'existing')}
                      className="h-8 px-2 rounded-md border border-hairline bg-canvas text-[12px] text-ink"
                    >
                      <option value="new">Create new tracker</option>
                      <option value="existing">Append to existing tracker</option>
                    </select>
                    {importTargetMode === 'new' ? (
                      <input
                        type="text"
                        value={importName}
                        onChange={(e) => {
                          setImportName(e.target.value);
                          setImportSlug(slugifySnakeCase(e.target.value));
                        }}
                        placeholder="Tracker name"
                        className="h-8 px-2 rounded-md border border-hairline bg-canvas text-[12px] text-ink"
                      />
                    ) : (
                      <select
                        value={importExistingSlug}
                        onChange={(e) => setImportExistingSlug(e.target.value)}
                        className="h-8 px-2 rounded-md border border-hairline bg-canvas text-[12px] text-ink"
                      >
                        {trackers.map((t) => (
                          <option key={t.trackerId} value={t.slug}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {importFields.map((f, idx) => (
                      <div key={f.fieldKey} className="grid grid-cols-12 gap-1.5 items-center text-[11.5px]">
                        <input
                          type="text"
                          value={f.label}
                          onChange={(e) =>
                            setImportFields((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, label: e.target.value } : item,
                              ),
                            )
                          }
                          className="col-span-5 h-7 px-2 rounded border border-hairline bg-canvas text-ink"
                        />
                        <select
                          value={f.fieldType}
                          onChange={(e) =>
                            setImportFields((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, fieldType: e.target.value as FieldType } : item,
                              ),
                            )
                          }
                          className="col-span-4 h-7 px-1.5 rounded border border-hairline bg-canvas font-mono text-[11px] text-ink"
                        >
                          {FIELD_TYPES.map((ft) => (
                            <option key={ft} value={ft}>
                              {ft}
                            </option>
                          ))}
                        </select>
                        <span className="col-span-3 font-mono text-[10.5px] text-ink-muted truncate">
                          {f.matchedEntityType ? `→ ${f.matchedEntityType}` : f.fieldKey}
                        </span>
                      </div>
                    ))}
                  </div>

                  {importPreview.sampleRows.length > 0 && (
                    <div className="overflow-x-auto rounded border border-hairline">
                      <table className="w-full text-left border-collapse text-[11px] font-mono">
                        <thead>
                          <tr className="bg-elev border-b border-hairline text-ink-muted">
                            {importFields.map((f) => (
                              <th key={f.fieldKey} className="px-2 py-1 whitespace-nowrap">
                                {f.fieldKey}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-hairline)]">
                          {importPreview.sampleRows.slice(0, 4).map((row, rIdx) => (
                            <tr key={rIdx}>
                              {importFields.map((f) => (
                                <td key={f.fieldKey} className="px-2 py-1 whitespace-nowrap text-ink-secondary">
                                  {formatCellValue(row[f.fieldKey])}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleCommitImport()}
                    disabled={committingImport}
                    className="w-full h-8 rounded-md bg-accent text-surface text-[12.5px] font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      {committingImport ? 'Importing…' : `Import ${importPreview.totalRows} Rows`}
                    </span>
                  </button>
                </div>
              )}

              {importStatus && (
                <div
                  className="text-[12px] font-mono"
                  style={{ color: importStatus.ok ? 'var(--tone-positive)' : 'var(--tone-danger)' }}
                >
                  {importStatus.text}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 3: SQL & Parallax */}
        {activeTab === 'sql_parallax' && (
          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
            {selectedTracker && (
              <section className="weft-card p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10.5px] uppercase tracking-wider text-ink-muted">
                    Auto-Generated DuckDB View (v_{selectedTracker.slug})
                  </span>
                  <button
                    type="button"
                    onClick={handleCopySql}
                    className="inline-flex items-center gap-1 h-6 px-2 rounded border border-hairline bg-elev hover:bg-hover text-[11px] text-ink"
                  >
                    {copiedSql ? <Check className="w-3 h-3 text-positive" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedSql ? 'Copied' : 'Copy SQL'}</span>
                  </button>
                </div>
                <pre className="p-2.5 rounded border border-hairline bg-canvas font-mono text-[11.5px] text-ink-secondary overflow-x-auto max-h-40">
                  {selectedTracker.viewSql}
                </pre>
              </section>
            )}

            <section className="weft-card p-3.5 space-y-3">
              <div className="font-mono text-[10.5px] uppercase tracking-wider text-ink-muted">
                Read-Only SQL Query Runner &amp; Parallax BI Bridge
              </div>

              <textarea
                rows={3}
                value={sqlQuery}
                onChange={(e) => setSqlQuery(e.target.value)}
                placeholder="SELECT * FROM v_device_rma_dispatch LIMIT 25"
                className="w-full p-2.5 rounded-md border border-hairline bg-canvas font-mono text-[12px] text-ink focus:border-accent"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void handleRunQuery()}
                  disabled={runningSql}
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md bg-accent text-surface text-[12px] font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{runningSql ? 'Running…' : 'Run SQL'}</span>
                </button>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={stagingName}
                    onChange={(e) => setStagingName(e.target.value)}
                    placeholder="dataset_name"
                    aria-label="Parallax dataset name"
                    className="w-52 h-8 px-2.5 rounded-md border border-hairline bg-canvas font-mono text-[11.5px] text-ink"
                  />
                  <button
                    type="button"
                    onClick={() => void handleStageParallax()}
                    disabled={stagingBusy}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-hairline bg-elev hover:bg-hover text-[12px] font-medium text-ink disabled:opacity-50"
                  >
                    <Layers className="w-3.5 h-3.5 text-accent" />
                    <span>{stagingBusy ? 'Staging…' : 'Stage to Parallax (.parquet)'}</span>
                  </button>
                </div>
              </div>

              {sqlError && (
                <div className="p-2.5 rounded border border-danger/40 bg-danger/10 font-mono text-[11.5px] text-danger">
                  {sqlError}
                </div>
              )}

              {stagedInfo && (
                <div className="p-2.5 rounded border border-positive/40 bg-positive/10 font-mono text-[11.5px] text-ink space-y-0.5">
                  <div className="font-semibold" style={{ color: 'var(--tone-positive)' }}>
                    Staged Parquet Snapshot
                  </div>
                  <div className="truncate">Path: {stagedInfo.path}</div>
                  <div>
                    Rows: {stagedInfo.rowCount} · Size: {stagedInfo.sizeBytes} bytes
                  </div>
                </div>
              )}

              {sqlResult && (
                <div className="space-y-1.5">
                  <div className="font-mono text-[11px] text-ink-muted">
                    {sqlResult.rowCount} rows in {sqlResult.durationMs}ms
                  </div>
                  <div className="overflow-x-auto rounded border border-hairline max-h-64">
                    <table className="w-full text-left border-collapse font-mono text-[11.5px]">
                      <thead className="sticky top-0 bg-elev border-b border-hairline text-ink-muted">
                        <tr>
                          {sqlResult.columns.map((c) => (
                            <th key={c} className="px-2.5 py-1.5 whitespace-nowrap">
                              {c}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-hairline)]">
                        {sqlResult.rows.map((row, ri) => (
                          <tr key={ri}>
                            {row.map((cell, ci) => (
                              <td key={ci} className="px-2.5 py-1.5 whitespace-nowrap text-ink-secondary">
                                {formatCellValue(cell)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
        {/* Tab 4: Backup & Data */}
        {activeTab === 'backup_data' && (
          <div className="flex-1 min-h-0 overflow-y-auto p-5">
            <div className="max-w-2xl space-y-4">
              <section className="weft-card p-4 space-y-3">
                <div>
                  <h3 className="font-display text-[14px] font-semibold text-ink">
                    Portable Workspace Backup (.weft.json)
                  </h3>
                  <p className="text-[12px] text-ink-muted mt-0.5">
                    Export or restore your entire Weft workspace — trackers, columns, presets, shared entities, records, and audit trail — as a single portable JSON file.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleExportBackup()}
                    disabled={backupBusy}
                    className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md bg-accent text-surface text-[12.5px] font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Backup (.weft.json)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => restoreInputRef.current?.click()}
                    disabled={backupBusy}
                    className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md border border-hairline bg-elev hover:bg-hover text-[12.5px] font-medium text-ink disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Restore Backup…</span>
                  </button>
                  <input
                    ref={restoreInputRef}
                    type="file"
                    accept=".json,.weft.json"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleRestoreBackupFile(file);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </div>
              </section>

              <section className="weft-card p-4 space-y-3">
                <div>
                  <h3 className="font-display text-[14px] font-semibold text-ink">
                    Workspace Lifecycle
                  </h3>
                  <p className="text-[12px] text-ink-muted mt-0.5">
                    Load a sample operational dataset to explore Weft, or wipe everything back to a clean blank slate.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleLoadDemo()}
                    disabled={backupBusy}
                    className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md border border-hairline bg-elev hover:bg-hover text-[12.5px] font-medium text-ink disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-accent" />
                    <span>Load Demo Workspace</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleResetWorkspace()}
                    disabled={backupBusy}
                    className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md border border-danger/40 bg-danger/10 text-danger text-[12.5px] font-medium hover:bg-danger/20 disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Wipe / Reset Workspace</span>
                  </button>
                </div>
              </section>

              {backupStatus && (
                <div
                  className="p-3 rounded-md border font-mono text-[12px]"
                  style={{
                    borderColor: backupStatus.ok ? 'var(--tone-positive)' : 'var(--tone-danger)',
                    color: backupStatus.ok ? 'var(--tone-positive)' : 'var(--tone-danger)',
                  }}
                >
                  {backupStatus.text}
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
