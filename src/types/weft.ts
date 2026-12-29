export type TrackerStatus = 'draft' | 'active' | 'archived';
export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'select'
  | 'entity_ref';
export type InputStyle =
  | 'auto'
  | 'combobox'
  | 'radio_pills'
  | 'checkbox'
  | 'text'
  | 'textarea';
export type StatusMarker =
  | 'circle'
  | 'triangle'
  | 'square'
  | 'diamond'
  | 'cross'
  | 'none';
export type SelectTone =
  | 'neutral'
  | 'accent'
  | 'positive'
  | 'warning'
  | 'danger';

export interface SelectOption {
  value: string;
  label: string;
  tone?: SelectTone;
  marker?: StatusMarker;
}

export interface FieldConfig {
  options?: SelectOption[];
  entityType?: string;
  stickyDefault?: boolean;
  defaultValue?: unknown;
  placeholder?: string;
  min?: number;
  max?: number;
  pattern?: string;
  unique?: boolean;
}

export interface Tracker {
  trackerId: string;
  slug: string;
  name: string;
  description: string | null;
  status: TrackerStatus;
  viewSql: string;
  recordCount: number;
  createdAt: string;
}

export interface TrackerField {
  fieldId: string;
  trackerId: string;
  fieldKey: string;
  label: string;
  fieldType: FieldType;
  inputStyle: InputStyle;
  config: FieldConfig;
  isRequired: boolean;
  sortOrder: number;
}

export interface TrackerPreset {
  presetId: string;
  trackerId: string;
  label: string;
  defaultValues: Record<string, unknown>;
  hotkey: string | null;
}

export interface SharedEntity {
  entityId: string;
  entityType: string;
  displayName: string;
  meta: Record<string, unknown>;
  isActive: boolean;
}

export interface TrackerRecord {
  recordId: string;
  trackerId: string;
  data: Record<string, unknown>;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface AuditDiffEntry {
  old: unknown;
  new: unknown;
}

export interface AuditLogEntry {
  auditId: number;
  recordId: string;
  trackerId: string;
  trackerSlug?: string;
  trackerName?: string;
  action: 'CREATE' | 'UPDATE' | 'DELETE' | 'RESTORE';
  changedBy: string;
  diff: Record<string, AuditDiffEntry>;
  changedAt: string;
}

export interface McpActivityLog {
  id: number;
  toolName: string;
  summary: string;
  status: 'ok' | 'error';
  durationMs: number;
  calledAt: string;
}

export interface ServerInfo {
  version: string;
  dbPath: string;
  mcpUrl: string;
  httpUrl: string;
  parallaxStagingDir: string;
  httpListening?: boolean;
  mcpConnected: boolean;
}

export interface WorkspaceBootstrap {
  trackers: Tracker[];
  fieldsByTracker: Record<string, TrackerField[]>;
  presetsByTracker: Record<string, TrackerPreset[]>;
  entities: SharedEntity[];
  serverInfo: ServerInfo;
}

export interface CreateTrackerFieldInput {
  fieldKey: string;
  label: string;
  fieldType: FieldType;
  inputStyle?: InputStyle;
  config?: FieldConfig;
  isRequired?: boolean;
  sortOrder?: number;
}

export interface CreateTrackerPresetInput {
  label: string;
  defaultValues: Record<string, unknown>;
  hotkey?: string | null;
}

export interface CreateTrackerRequest {
  name: string;
  slug?: string;
  description?: string | null;
  status?: TrackerStatus;
  fields: CreateTrackerFieldInput[];
  presets?: CreateTrackerPresetInput[];
}

export interface UpdateTrackerRequest {
  name?: string;
  description?: string | null;
  status?: TrackerStatus;
  addFields?: CreateTrackerFieldInput[];
  updateFields?: Array<{
    fieldId?: string;
    fieldKey: string;
    label?: string;
    fieldType?: FieldType;
    inputStyle?: InputStyle;
    config?: FieldConfig;
    isRequired?: boolean;
    sortOrder?: number;
  }>;
  presets?: CreateTrackerPresetInput[];
}

export interface TrackerMutationResponse {
  tracker: Tracker;
  fields: TrackerField[];
  presets: TrackerPreset[];
}

export interface ListRecordsResponse {
  records: TrackerRecord[];
  total: number;
}

export interface EntityTimelineResponse {
  entity: SharedEntity;
  records: Array<
    TrackerRecord & {
      trackerSlug: string;
      trackerName: string;
    }
  >;
  audit: AuditLogEntry[];
}

export interface ListAuditResponse {
  entries: AuditLogEntry[];
  total: number;
}

export interface ReadonlyQueryResponse {
  columns: string[];
  rows: unknown[][];
  rowCount: number;
  durationMs: number;
}

export interface StageParallaxResponse {
  path: string;
  rowCount: number;
  sizeBytes: number;
}

export interface ImportDetectedField {
  fieldKey: string;
  label: string;
  fieldType: FieldType;
  inputStyle?: InputStyle;
  config?: FieldConfig;
  isRequired?: boolean;
  sampleValues?: unknown[];
  matchedEntityType?: string | null;
}

export interface ImportPreviewResponse {
  detectedFields: ImportDetectedField[];
  sampleRows: Record<string, unknown>[];
  totalRows: number;
  suggestedSlug: string;
  suggestedName: string;
}

export interface ImportCommitRequest {
  name: string;
  slug: string;
  description?: string | null;
  fields: CreateTrackerFieldInput[];
  rows: Record<string, unknown>[];
  filename?: string;
  contentBase64?: string;
  existingTrackerSlug?: string;
  createdBy: string;
}

export interface ImportCommitResponse {
  tracker: Tracker;
  fields: TrackerField[];
  importedCount: number;
}

export interface CsvExportResponse {
  filename: string;
  csv: string;
}

export interface DeleteTrackerResponse {
  ok: boolean;
  slug: string;
  deletedRecords: number;
}

export interface DeleteEntityResponse {
  ok: boolean;
  entityId: string;
}

export interface WorkspaceBackupBundle {
  schema: string;
  version: string;
  exportedAt: string;
  trackers: Tracker[];
  fields: TrackerField[];
  presets: TrackerPreset[];
  entities: SharedEntity[];
  records: TrackerRecord[];
  audit: AuditLogEntry[];
}

export interface WorkspaceRestoreResponse {
  ok: boolean;
  trackersRestored: number;
  entitiesRestored: number;
  recordsRestored: number;
}

export type AppMode = 'trackers' | 'entities' | 'builder' | 'audit';
