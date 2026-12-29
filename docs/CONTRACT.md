# Weft Architecture & API Contract

Shared source of truth for `weft-backend` (Rust / DuckDB / Tauri / MCP), `weft-frontend` (React / TypeScript / CSS), and `weft-qa` (Integration & Verification).

## 1. JSON Serialization & Naming Rules
- All Rust API DTOs use `#[serde(rename_all = "camelCase")]`.
- DuckDB table/column identifiers and tracker `field_key` / `slug` values use `snake_case` (`^[a-z][a-z0-9_]*$`).
- All timestamps in JSON are ISO-8601 UTC strings (`YYYY-MM-DDTHH:MM:SSZ`).

## 2. Core Data Types (TypeScript & Rust Equivalents)

```ts
export type TrackerStatus = 'draft' | 'active' | 'archived';
export type FieldType = 'text' | 'textarea' | 'number' | 'boolean' | 'date' | 'datetime' | 'select' | 'entity_ref';
export type InputStyle = 'auto' | 'combobox' | 'radio_pills' | 'checkbox' | 'text' | 'textarea';
export type StatusMarker = 'circle' | 'triangle' | 'square' | 'diamond' | 'cross' | 'none';

export interface SelectOption {
  value: string;
  label: string;
  tone?: 'neutral' | 'accent' | 'positive' | 'warning' | 'danger';
  marker?: StatusMarker;
}

export interface FieldConfig {
  options?: SelectOption[];       // for 'select'
  entityType?: string;            // for 'entity_ref' (e.g. 'staff' | 'partner' | 'device')
  stickyDefault?: boolean;        // whether pin defaults on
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
  viewSql: string;                // auto-generated CREATE OR REPLACE VIEW v_<slug> ...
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
  hotkey: string | null;          // e.g. '1'..'9' (Alt+1..9)
}

export interface SharedEntity {
  entityId: string;
  entityType: string;             // 'staff' | 'partner' | 'device' | custom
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

export interface WorkspaceBootstrap {
  trackers: Tracker[];
  fieldsByTracker: Record<string, TrackerField[]>;
  presetsByTracker: Record<string, TrackerPreset[]>;
  entities: SharedEntity[];
  serverInfo: {
    version: string;
    dbPath: string;
    mcpUrl: string;
    httpUrl: string;
    parallaxStagingDir: string;
    mcpConnected: boolean;
  };
}
```

## 3. DuckDB 6-Table Meta-Schema + Soft-Delete & Sequence
- `CREATE SEQUENCE IF NOT EXISTS seq_audit_id START 1;`
- Tables:
  1. `trackers (tracker_id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, description TEXT, status TEXT NOT NULL DEFAULT 'active', created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)`
  2. `tracker_fields (field_id TEXT PRIMARY KEY, tracker_id TEXT NOT NULL, field_key TEXT NOT NULL, label TEXT NOT NULL, field_type TEXT NOT NULL, input_style TEXT NOT NULL DEFAULT 'auto', config_json JSON NOT NULL DEFAULT '{}', is_required BOOLEAN NOT NULL DEFAULT FALSE, sort_order INTEGER NOT NULL DEFAULT 0, UNIQUE(tracker_id, field_key))`
  3. `shared_entities (entity_id TEXT PRIMARY KEY, entity_type TEXT NOT NULL, display_name TEXT NOT NULL, meta_json JSON NOT NULL DEFAULT '{}', is_active BOOLEAN NOT NULL DEFAULT TRUE)`
  4. `tracker_presets (preset_id TEXT PRIMARY KEY, tracker_id TEXT NOT NULL, label TEXT NOT NULL, default_values_json JSON NOT NULL, hotkey TEXT)`
  5. `records (record_id TEXT PRIMARY KEY, tracker_id TEXT NOT NULL, data_json JSON NOT NULL, created_by TEXT NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, deleted_at TIMESTAMP)`
  6. `record_audit_log (audit_id UBIGINT PRIMARY KEY DEFAULT nextval('seq_audit_id'), record_id TEXT NOT NULL, tracker_id TEXT NOT NULL, action TEXT NOT NULL, changed_by TEXT NOT NULL, diff_json JSON NOT NULL, changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)`
- Auto-generated views `v_<slug>`:
  - Uses `TRY_CAST(json_extract_string(r.data_json, '$.<key>') AS <TYPE>)` (`VARCHAR`, `DOUBLE`, `BOOLEAN`, `DATE`, `TIMESTAMP`).
  - For each `entity_ref` field `<key>`, left-joins `shared_entities e_<key> ON json_extract_string(r.data_json, '$.<key>') = e_<key>.entity_id` and exposes `<key>` (id), `<key>_name`, `<key>_meta`.
  - Filters `WHERE r.tracker_id = '<tracker_id>' AND r.deleted_at IS NULL`.
  - Never filters out `e.is_active = FALSE` so historical rows keep entity names.

## 4. Local HTTP REST Endpoints (`http://127.0.0.1:8788`) & Tauri IPC Commands
CORS allows `http://localhost:*`, `http://127.0.0.1:*`, `tauri://localhost`.
Errors return HTTP 4xx/5xx with JSON `{ "error": string }`.

| REST Endpoint | Tauri Command | Request Body / Params | Response |
| :--- | :--- | :--- | :--- |
| `GET /api/health` | `weft_get_server_info` | - | `WorkspaceBootstrap['serverInfo']` |
| `GET /api/workspace` | `weft_get_workspace` | - | `WorkspaceBootstrap` |
| `POST /api/trackers` | `weft_create_tracker` | `{ name, slug?, description?, status?, fields, presets? }` | `{ tracker, fields, presets }` |
| `PATCH /api/trackers/:slug` | `weft_update_tracker` | `{ name?, description?, status?, addFields?, updateFields?, presets? }` | `{ tracker, fields, presets }` |
| `GET /api/trackers/:slug/records` | `weft_list_records` | `?q=&limit=100&offset=0&includeDeleted=false` | `{ records: TrackerRecord[], total: number }` |
| `POST /api/trackers/:slug/records` | `weft_create_record` | `{ data, createdBy }` | `TrackerRecord` |
| `PATCH /api/records/:recordId` | `weft_update_record` | `{ data, changedBy }` | `TrackerRecord` |
| `DELETE /api/records/:recordId` | `weft_delete_record` | `{ changedBy }` (or query `?changedBy=`) | `{ ok: true, recordId }` |
| `POST /api/records/:recordId/restore` | `weft_restore_record` | `{ changedBy }` | `TrackerRecord` |
| `GET /api/entities` | `weft_list_entities` | `?entityType=&q=&includeInactive=true` | `SharedEntity[]` |
| `POST /api/entities` | `weft_create_entity` | `{ entityType, displayName, meta?, isActive? }` | `SharedEntity` |
| `PATCH /api/entities/:entityId` | `weft_update_entity` | `{ displayName?, entityType?, meta?, isActive? }` | `SharedEntity` |
| `GET /api/entities/:entityId/timeline` | `weft_get_entity_timeline` | - | `{ entity, records: Array<TrackerRecord & { trackerSlug, trackerName }>, audit: AuditLogEntry[] }` |
| `GET /api/audit` | `weft_list_audit` | `?trackerId=&recordId=&action=&limit=100&offset=0` | `{ entries: AuditLogEntry[], total: number }` |
| `GET /api/mcp/logs` | `weft_get_mcp_logs` | - | `McpActivityLog[]` |
| `POST /api/query` | `weft_query_readonly` | `{ sql }` | `{ columns: string[], rows: unknown[][], rowCount: number, durationMs: number }` |
| `POST /api/stage-parallax` | `weft_stage_parallax` | `{ sql, name }` | `{ path: string, rowCount: number, sizeBytes: number }` |
| `POST /api/import/preview` | `weft_import_preview` | `{ filename, contentBase64 }` | `{ detectedFields, sampleRows, totalRows, suggestedSlug, suggestedName }` |
| `POST /api/import/commit` | `weft_import_commit` | `{ name, slug, description?, fields, rows, existingTrackerSlug?, createdBy }` | `{ tracker, fields, importedCount }` |
| `GET /api/trackers/:slug/export` | `weft_export_csv` | `?format=csv` | `{ filename, csv }` (or `text/csv` over HTTP) |

## 5. Embedded MCP Server (`http://127.0.0.1:8788/mcp`)
Streamable HTTP JSON-RPC 2.0 endpoint supporting `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`.
7 Tools:
1. `get_workspace_catalog()`
2. `query_tracker_views(sql)` — strictly read-only (`SELECT`/`WITH` only, blocks file/system/write functions & statements, enforces row cap).
3. `get_entity_timeline(entity_id)`
4. `stage_parallax_dataset(sql, name)` — guarded SQL -> `.parquet` in `parallaxStagingDir`.
5. `create_tracker(name, fields, presets?, description?, status?)` — defaults `status` to `'active'` or `'draft'` if specified.
6. `update_tracker_schema(slug, changes)` — non-destructive additions/updates (`addFields`, `addOptions`, `addPresets`).
7. `ingest_spreadsheet_to_tracker(path, map?)` — reads local `.csv`/`.xlsx`, infers/maps fields & `shared_entities`, imports rows.
