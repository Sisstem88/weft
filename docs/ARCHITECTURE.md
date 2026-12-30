# Weft Architecture & API Reference

Technical overview for contributors building on `weft-desktop`, `weft-server`, DuckDB, and the embedded MCP bridge.

## 1. JSON Serialisation & Naming Rules
- All Rust API DTOs use `#[serde(rename_all = "camelCase")]`.
- DuckDB identifiers, tracker `slug` values, and `field_key` names use `snake_case` (`^[a-z][a-z0-9_]*$`).
- All timestamps in JSON are ISO-8601 UTC strings (`YYYY-MM-DDTHH:MM:SSZ`).

## 2. Core Data Model

- `TrackerStatus`: `'draft' | 'active' | 'archived'`
- `FieldType`: `'text' | 'textarea' | 'number' | 'boolean' | 'date' | 'datetime' | 'select' | 'entity_ref'`
- `InputStyle`: `'auto' | 'combobox' | 'radio_pills' | 'checkbox' | 'text' | 'textarea'`
- `StatusMarker`: `'circle' | 'triangle' | 'square' | 'diamond' | 'cross' | 'none'`
- `SelectTone`: `'neutral' | 'accent' | 'positive' | 'warning' | 'danger'`

### DuckDB Tables & Auto-Generated Views
1. `trackers (tracker_id, slug, name, description, status, created_at)`
2. `tracker_fields (field_id, tracker_id, field_key, label, field_type, input_style, config_json, is_required, sort_order)`
3. `shared_entities (entity_id, entity_type, display_name, meta_json, is_active)`
4. `tracker_presets (preset_id, tracker_id, label, default_values_json, hotkey)`
5. `records (record_id, tracker_id, data_json, created_by, created_at, updated_at, deleted_at)`
6. `record_audit_log (audit_id, record_id, tracker_id, action, changed_by, diff_json, changed_at)`

Every tracker compiles a typed SQL view `v_<slug>` using `TRY_CAST` on JSON fields, left-joining `shared_entities` for every `entity_ref` column to expose `<key>`, `<key>_name`, and `<key>_meta` while preserving inactive/archived entity names on historical rows.

## 3. Local HTTP REST (`127.0.0.1:8788`) & Tauri IPC Commands

| REST Endpoint | Tauri Command | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | `weft_get_server_info` | Server ports, DB path, Parallax staging dir, MCP connection status |
| `GET /api/workspace` | `weft_get_workspace` | Bootstrap trackers, fields, presets, entities, and server info |
| `POST /api/workspace/demo` | `weft_load_demo_workspace` | Load sample demo workspace |
| `POST /api/workspace/reset` | `weft_reset_workspace` | Reset workspace to clean blank slate |
| `GET /api/workspace/backup` | `weft_export_workspace_bundle` | Export portable `weft.workspace.v1` JSON bundle |
| `POST /api/workspace/restore` | `weft_import_workspace_bundle` | Restore workspace from portable `.weft.json` bundle |
| `POST /api/trackers` | `weft_create_tracker` | Create tracker, fields, presets, and `v_<slug>` view |
| `PATCH /api/trackers/:slug` | `weft_update_tracker` | Update tracker metadata, add/update columns, presets |
| `DELETE /api/trackers/:slug` | `weft_delete_tracker` | Permanently delete tracker, rows, audit entries, and view |
| `DELETE /api/trackers/:slug/fields/:fieldKey` | `weft_delete_field` | Permanently delete a column and rebuild `v_<slug>` |
| `GET/POST /api/trackers/:slug/records` | `weft_list_records` / `weft_create_record` | Query or insert validated tracker rows |
| `PATCH/DELETE /api/records/:recordId` | `weft_update_record` / `weft_delete_record` | Update or soft-delete record with field-level audit diff |
| `POST /api/records/:recordId/restore` | `weft_restore_record` | Restore soft-deleted record |
| `GET/POST /api/entities` | `weft_list_entities` / `weft_create_entity` | List or create shared entities |
| `PATCH/DELETE /api/entities/:entityId` | `weft_update_entity` / `weft_delete_entity` | Edit or permanently delete shared entities |
| `GET /api/entities/:entityId/timeline` | `weft_get_entity_timeline` | Cross-tracker rows and audit events referencing an entity |
| `GET /api/audit` | `weft_list_audit` | Paginated audit log |
| `GET /api/mcp/logs` | `weft_get_mcp_logs` | Recent MCP tool call activity |
| `POST /api/query` | `weft_query_readonly` | Read-only SQL query runner (`SELECT`/`WITH` only) |
| `POST /api/stage-parallax` | `weft_stage_parallax` | Export ZSTD Parquet snapshot into Parallax staging dir |
| `POST /api/import/preview` | `weft_import_preview` | Inspect `.csv`/`.xlsx` columns and match entities |
| `POST /api/import/commit` | `weft_import_commit` | Import rows into a new or existing tracker |
| `GET /api/trackers/:slug/export` | `weft_export_csv` | Export active rows as CSV |

## 4. Embedded MCP Server (`http://127.0.0.1:8788/mcp`)

Streamable HTTP JSON-RPC 2.0 endpoint supporting `initialize`, `notifications/initialized`, `ping`, `tools/list`, and `tools/call` across **19 local tools**:

1. `get_workspace_catalog`
2. `query_tracker_views`
3. `get_entity_timeline`
4. `stage_parallax_dataset`
5. `create_tracker`
6. `update_tracker_schema`
7. `ingest_spreadsheet_to_tracker`
8. `list_records`
9. `create_record`
10. `update_record`
11. `delete_record`
12. `restore_record`
13. `list_entities`
14. `create_entity`
15. `update_entity`
16. `export_tracker_csv`
17. `delete_tracker`
18. `delete_field`
19. `delete_entity`
