use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use chrono::{DateTime, Duration, NaiveDate, Utc};
use duckdb::types::{TimeUnit, ValueRef};
use duckdb::Connection;
use serde_json::{Map, Value};
use uuid::Uuid;

use crate::importer::{build_import_preview, fuzzy_match_entity, parse_spreadsheet_base64, parse_spreadsheet_bytes};
use crate::models::{
    AuditAction, AuditDiffEntry, AuditListResponse, AuditLogEntry, CreateEntityRequest,
    CreateFieldInput, CreateRecordRequest, CreateTrackerRequest, DeleteEntityResponse,
    DeleteRecordResponse, DeleteTrackerResponse, EntityTimelineRecord, EntityTimelineResponse,
    ExportCsvResponse, FieldConfig, FieldType, ImportCommitRequest, ImportCommitResponse,
    ImportPreviewRequest, ImportPreviewResponse, InputStyle, ListAuditQuery, ListEntitiesQuery,
    ListRecordsQuery, McpActivityLog, QueryReadonlyResponse, RecordsListResponse,
    RestoreRecordRequest, ServerInfo, SharedEntity, StageParallaxResponse, Tracker, TrackerField,
    TrackerMutationResponse, TrackerPreset, TrackerRecord, TrackerStatus, UpdateEntityRequest,
    UpdateRecordRequest, UpdateTrackerRequest, WeftError, WorkspaceBackupBundle,
    WorkspaceBootstrap, WorkspaceRestoreResponse,
};
use crate::seed::{seed_demo_workspace, seed_initial_workspace};
use crate::sql_guard::{validate_readonly_sql, wrap_with_row_limit};
use crate::validation::{
    compute_create_diff, compute_delete_diff, compute_update_diff, json_value_to_comparable_string,
    sanitise_parallax_name, slugify_snake_case, validate_and_normalize_record_data,
    validate_snake_identifier, RecordValidationContext,
};

const MAX_MCP_LOGS: usize = 250;
const DEFAULT_QUERY_LIMIT: usize = 500;

#[derive(Clone)]
pub struct WeftEngine {
    conn: Arc<Mutex<Connection>>,
    db_path: PathBuf,
    staging_dir: PathBuf,
    http_port: u16,
    mcp_logs: Arc<Mutex<VecDeque<McpActivityLog>>>,
    mcp_log_seq: Arc<AtomicU64>,
    http_listening: Arc<AtomicBool>,
    mcp_connected: Arc<AtomicBool>,
}

impl WeftEngine {
    pub fn from_env() -> Result<Self, WeftError> {
        let home = std::env::var_os("HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."));

        let db_path = match std::env::var("WEFT_DB_PATH") {
            Ok(v) if !v.trim().is_empty() => PathBuf::from(v.trim()),
            _ => home.join(".local/share/sisstem88/weft/trackers.duckdb"),
        };

        let staging_dir = match std::env::var("WEFT_PARALLAX_STAGING_DIR") {
            Ok(v) if !v.trim().is_empty() => PathBuf::from(v.trim()),
            _ => home.join(".local/share/sisstem88/parallax-staging"),
        };

        let http_port = std::env::var("WEFT_PORT")
            .ok()
            .and_then(|v| v.trim().parse::<u16>().ok())
            .unwrap_or(8788);

        Self::open(&db_path, &staging_dir, http_port)
    }

    pub fn open(db_path: &Path, staging_dir: &Path, http_port: u16) -> Result<Self, WeftError> {
        if let Some(parent) = db_path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent).map_err(|e| {
                    WeftError::Internal(format!(
                        "Failed to create DB parent directory '{}': {e}",
                        parent.display()
                    ))
                })?;
            }
        }
        std::fs::create_dir_all(staging_dir).map_err(|e| {
            WeftError::Internal(format!(
                "Failed to create Parallax staging directory '{}': {e}",
                staging_dir.display()
            ))
        })?;

        let conn = Connection::open(db_path).map_err(|e| {
            WeftError::Internal(format!("Failed to open DuckDB at '{}': {e}", db_path.display()))
        })?;

        let engine = Self {
            conn: Arc::new(Mutex::new(conn)),
            db_path: db_path.to_path_buf(),
            staging_dir: staging_dir.to_path_buf(),
            http_port,
            mcp_logs: Arc::new(Mutex::new(VecDeque::with_capacity(MAX_MCP_LOGS))),
            mcp_log_seq: Arc::new(AtomicU64::new(1)),
            http_listening: Arc::new(AtomicBool::new(false)),
            mcp_connected: Arc::new(AtomicBool::new(false)),
        };

        engine.init_schema_and_seed()?;
        Ok(engine)
    }

    fn lock_conn(&self) -> Result<std::sync::MutexGuard<'_, Connection>, WeftError> {
        self.conn
            .lock()
            .map_err(|e| WeftError::Internal(format!("Database mutex poisoned: {e}")))
    }

    fn init_schema_and_seed(&self) -> Result<(), WeftError> {
        let conn = self.lock_conn()?;
        conn.execute_batch(
            "
            CREATE SEQUENCE IF NOT EXISTS seq_audit_id START 1;

            CREATE TABLE IF NOT EXISTS trackers (
                tracker_id TEXT PRIMARY KEY,
                slug TEXT UNIQUE NOT NULL,
                name TEXT NOT NULL,
                description TEXT,
                status TEXT NOT NULL DEFAULT 'active',
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS tracker_fields (
                field_id TEXT PRIMARY KEY,
                tracker_id TEXT NOT NULL,
                field_key TEXT NOT NULL,
                label TEXT NOT NULL,
                field_type TEXT NOT NULL,
                input_style TEXT NOT NULL DEFAULT 'auto',
                config_json JSON NOT NULL DEFAULT '{}',
                is_required BOOLEAN NOT NULL DEFAULT FALSE,
                sort_order INTEGER NOT NULL DEFAULT 0,
                UNIQUE(tracker_id, field_key)
            );

            CREATE TABLE IF NOT EXISTS shared_entities (
                entity_id TEXT PRIMARY KEY,
                entity_type TEXT NOT NULL,
                display_name TEXT NOT NULL,
                meta_json JSON NOT NULL DEFAULT '{}',
                is_active BOOLEAN NOT NULL DEFAULT TRUE
            );

            CREATE TABLE IF NOT EXISTS tracker_presets (
                preset_id TEXT PRIMARY KEY,
                tracker_id TEXT NOT NULL,
                label TEXT NOT NULL,
                default_values_json JSON NOT NULL,
                hotkey TEXT
            );

            CREATE TABLE IF NOT EXISTS records (
                record_id TEXT PRIMARY KEY,
                tracker_id TEXT NOT NULL,
                data_json JSON NOT NULL,
                created_by TEXT NOT NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                deleted_at TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS record_audit_log (
                audit_id UBIGINT PRIMARY KEY DEFAULT nextval('seq_audit_id'),
                record_id TEXT NOT NULL,
                tracker_id TEXT NOT NULL,
                action TEXT NOT NULL,
                changed_by TEXT NOT NULL,
                diff_json JSON NOT NULL,
                changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS weft_meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            ",
        )
        .map_err(|e| WeftError::Internal(format!("Schema initialisation failed: {e}")))?;

        seed_initial_workspace(&conn)?;

        // Refresh all tracker relational views
        let trackers = load_all_trackers_raw(&conn)?;
        let mut all_fields = load_all_fields_grouped(&conn)?;
        for (tracker_id, slug, _, _, _, _) in trackers {
            let fields = all_fields.remove(&tracker_id).unwrap_or_default();
            let view_sql = build_view_sql(&tracker_id, &slug, &fields)?;
            conn.execute_batch(&view_sql).map_err(|e| {
                WeftError::Internal(format!("Failed to create view v_{slug}: {e}"))
            })?;
        }

        Ok(())
    }

    pub fn http_port(&self) -> u16 {
        self.http_port
    }

    pub fn get_server_info(&self) -> ServerInfo {
        ServerInfo {
            version: env!("CARGO_PKG_VERSION").to_string(),
            db_path: self.db_path.to_string_lossy().to_string(),
            mcp_url: format!("http://127.0.0.1:{}/mcp", self.http_port),
            http_url: format!("http://127.0.0.1:{}", self.http_port),
            parallax_staging_dir: self.staging_dir.to_string_lossy().to_string(),
            http_listening: self.http_listening.load(Ordering::Relaxed),
            mcp_connected: self.mcp_connected.load(Ordering::Relaxed),
        }
    }

    pub fn mark_http_listening(&self) {
        self.http_listening.store(true, Ordering::Relaxed);
    }

    pub fn mark_mcp_connected(&self) {
        self.mcp_connected.store(true, Ordering::Relaxed);
    }

    pub fn record_mcp_activity(
        &self,
        tool_name: &str,
        summary: String,
        ok: bool,
        duration_ms: u64,
    ) {
        self.mcp_connected.store(true, Ordering::Relaxed);
        let id = self.mcp_log_seq.fetch_add(1, Ordering::Relaxed);
        let called_at = Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
        let entry = McpActivityLog {
            id,
            tool_name: tool_name.to_string(),
            summary,
            status: if ok { "ok".to_string() } else { "error".to_string() },
            duration_ms,
            called_at,
        };
        if let Ok(mut guard) = self.mcp_logs.lock() {
            if guard.len() >= MAX_MCP_LOGS {
                guard.pop_back();
            }
            guard.push_front(entry);
        }
    }

    pub fn get_mcp_logs(&self) -> Vec<McpActivityLog> {
        match self.mcp_logs.lock() {
            Ok(guard) => guard.iter().cloned().collect(),
            Err(_) => Vec::new(),
        }
    }

    pub fn get_workspace(&self) -> Result<WorkspaceBootstrap, WeftError> {
        let conn = self.lock_conn()?;
        let raw_trackers = load_all_trackers_raw(&conn)?;
        let mut all_fields = load_all_fields_grouped(&conn)?;
        let mut all_presets = load_all_presets_grouped(&conn)?;
        let record_counts = load_active_record_counts_grouped(&conn)?;

        let mut trackers = Vec::with_capacity(raw_trackers.len());
        let mut fields_by_tracker = BTreeMap::new();
        let mut presets_by_tracker = BTreeMap::new();

        for (tracker_id, slug, name, description, status, created_at) in raw_trackers {
            let fields = all_fields.remove(&tracker_id).unwrap_or_default();
            let presets = all_presets.remove(&tracker_id).unwrap_or_default();
            let view_sql = build_view_sql(&tracker_id, &slug, &fields)?;
            let record_count = record_counts.get(&tracker_id).copied().unwrap_or(0);

            trackers.push(Tracker {
                tracker_id: tracker_id.clone(),
                slug,
                name,
                description,
                status,
                view_sql,
                record_count,
                created_at,
            });
            fields_by_tracker.insert(tracker_id.clone(), fields);
            presets_by_tracker.insert(tracker_id, presets);
        }

        let entities = load_entities_internal(&conn, None, None, true)?;

        Ok(WorkspaceBootstrap {
            trackers,
            fields_by_tracker,
            presets_by_tracker,
            entities,
            server_info: self.get_server_info(),
        })
    }

    pub fn create_tracker(
        &self,
        req: CreateTrackerRequest,
    ) -> Result<TrackerMutationResponse, WeftError> {
        let name = req.name.trim().to_string();
        if name.is_empty() {
            return Err(WeftError::BadRequest("Tracker name cannot be empty".to_string()));
        }
        let slug = match req.slug {
            Some(s) if !s.trim().is_empty() => s.trim().to_string(),
            _ => slugify_snake_case(&name, "tracker"),
        };
        validate_snake_identifier(&slug, "Tracker slug")?;

        if req.fields.is_empty() {
            return Err(WeftError::BadRequest(
                "Tracker must define at least one field".to_string(),
            ));
        }

        let mut seen_keys = BTreeSet::new();
        for f in &req.fields {
            validate_snake_identifier(&f.field_key, "Field key")?;
            if f.label.trim().is_empty() {
                return Err(WeftError::BadRequest(format!(
                    "Field '{}' label cannot be empty",
                    f.field_key
                )));
            }
            if !seen_keys.insert(f.field_key.clone()) {
                return Err(WeftError::BadRequest(format!(
                    "Duplicate field key '{}' in tracker definition",
                    f.field_key
                )));
            }
        }

        let status = req.status.unwrap_or(TrackerStatus::Active);
        let tracker_id = format!("trk_{}", Uuid::new_v4().simple());

        let conn = self.lock_conn()?;
        let exists: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM trackers WHERE slug = ?",
                duckdb::params![&slug],
                |r| r.get(0),
            )
            .map_err(|e| WeftError::Internal(format!("Slug check failed: {e}")))?;
        if exists > 0 {
            return Err(WeftError::Conflict(format!(
                "Tracker with slug '{slug}' already exists"
            )));
        }

        conn.execute("BEGIN TRANSACTION", [])
            .map_err(|e| WeftError::Internal(format!("Begin tx failed: {e}")))?;

        let tx_res = (|| -> Result<TrackerMutationResponse, WeftError> {
            conn.execute(
                "INSERT INTO trackers (tracker_id, slug, name, description, status) VALUES (?, ?, ?, ?, ?)",
                duckdb::params![
                    &tracker_id,
                    &slug,
                    &name,
                    req.description.as_deref(),
                    status.as_str()
                ],
            )
            .map_err(|e| WeftError::Internal(format!("Insert tracker failed: {e}")))?;

            let mut created_fields = Vec::with_capacity(req.fields.len());
            for (idx, f) in req.fields.iter().enumerate() {
                let field_id = format!("fld_{}", Uuid::new_v4().simple());
                let sort_order = f.sort_order.unwrap_or(idx as i32);
                let cfg_json = serde_json::to_string(&f.config)
                    .map_err(|e| WeftError::Internal(format!("Config serialize failed: {e}")))?;
                conn.execute(
                    "INSERT INTO tracker_fields (field_id, tracker_id, field_key, label, field_type, input_style, config_json, is_required, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    duckdb::params![
                        &field_id,
                        &tracker_id,
                        &f.field_key,
                        f.label.trim(),
                        f.field_type.as_str(),
                        f.input_style.as_str(),
                        &cfg_json,
                        f.is_required,
                        sort_order
                    ],
                )
                .map_err(|e| WeftError::Internal(format!("Insert field failed: {e}")))?;

                created_fields.push(TrackerField {
                    field_id,
                    tracker_id: tracker_id.clone(),
                    field_key: f.field_key.clone(),
                    label: f.label.trim().to_string(),
                    field_type: f.field_type,
                    input_style: f.input_style,
                    config: f.config.clone(),
                    is_required: f.is_required,
                    sort_order,
                });
            }

            let mut created_presets = Vec::new();
            if let Some(presets) = req.presets {
                for p in presets {
                    let preset_id = format!("prs_{}", Uuid::new_v4().simple());
                    let vals_json = Value::Object(p.default_values.clone()).to_string();
                    conn.execute(
                        "INSERT INTO tracker_presets (preset_id, tracker_id, label, default_values_json, hotkey) VALUES (?, ?, ?, ?, ?)",
                        duckdb::params![
                            &preset_id,
                            &tracker_id,
                            p.label.trim(),
                            &vals_json,
                            p.hotkey.as_deref()
                        ],
                    )
                    .map_err(|e| WeftError::Internal(format!("Insert preset failed: {e}")))?;

                    created_presets.push(TrackerPreset {
                        preset_id,
                        tracker_id: tracker_id.clone(),
                        label: p.label.trim().to_string(),
                        default_values: p.default_values,
                        hotkey: p.hotkey,
                    });
                }
            }

            let view_sql = build_view_sql(&tracker_id, &slug, &created_fields)?;
            conn.execute_batch(&view_sql)
                .map_err(|e| WeftError::Internal(format!("Create view failed: {e}")))?;

            let tracker = load_tracker_by_id(&conn, &tracker_id, &view_sql)?;
            Ok(TrackerMutationResponse {
                tracker,
                fields: created_fields,
                presets: created_presets,
            })
        })();

        match tx_res {
            Ok(resp) => {
                conn.execute("COMMIT", [])
                    .map_err(|e| WeftError::Internal(format!("Commit tx failed: {e}")))?;
                Ok(resp)
            }
            Err(e) => {
                let _ = conn.execute("ROLLBACK", []);
                Err(e)
            }
        }
    }

    pub fn update_tracker(
        &self,
        slug: &str,
        req: UpdateTrackerRequest,
    ) -> Result<TrackerMutationResponse, WeftError> {
        let conn = self.lock_conn()?;
        let (tracker_id, existing_slug, existing_name, existing_desc, existing_status, _) =
            load_tracker_raw_by_slug(&conn, slug)?;

        conn.execute("BEGIN TRANSACTION", [])
            .map_err(|e| WeftError::Internal(format!("Begin tx failed: {e}")))?;

        let tx_res = (|| -> Result<TrackerMutationResponse, WeftError> {
            let new_name = req
                .name
                .as_deref()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or(existing_name);
            let new_desc = match req.description {
                Some(d) => Some(d),
                None => existing_desc,
            };
            let new_status = req.status.unwrap_or(existing_status);

            conn.execute(
                "UPDATE trackers SET name = ?, description = ?, status = ? WHERE tracker_id = ?",
                duckdb::params![&new_name, new_desc.as_deref(), new_status.as_str(), &tracker_id],
            )
            .map_err(|e| WeftError::Internal(format!("Update tracker failed: {e}")))?;

            let mut current_fields = load_fields_for_tracker(&conn, &tracker_id)?;
            let mut max_order = current_fields.iter().map(|f| f.sort_order).max().unwrap_or(-1);

            if let Some(add_fields) = req.add_fields {
                for f in add_fields {
                    validate_snake_identifier(&f.field_key, "Field key")?;
                    if current_fields.iter().any(|ef| ef.field_key == f.field_key) {
                        return Err(WeftError::Conflict(format!(
                            "Field '{}' already exists on tracker '{}'",
                            f.field_key, existing_slug
                        )));
                    }
                    if f.label.trim().is_empty() {
                        return Err(WeftError::BadRequest(format!(
                            "Field '{}' label cannot be empty",
                            f.field_key
                        )));
                    }
                    max_order += 1;
                    let sort_order = f.sort_order.unwrap_or(max_order);
                    let field_id = format!("fld_{}", Uuid::new_v4().simple());
                    let cfg_json = serde_json::to_string(&f.config)
                        .map_err(|e| WeftError::Internal(format!("Serialize config failed: {e}")))?;
                    conn.execute(
                        "INSERT INTO tracker_fields (field_id, tracker_id, field_key, label, field_type, input_style, config_json, is_required, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        duckdb::params![
                            &field_id,
                            &tracker_id,
                            &f.field_key,
                            f.label.trim(),
                            f.field_type.as_str(),
                            f.input_style.as_str(),
                            &cfg_json,
                            f.is_required,
                            sort_order
                        ],
                    )
                    .map_err(|e| WeftError::Internal(format!("Add field failed: {e}")))?;
                }
                current_fields = load_fields_for_tracker(&conn, &tracker_id)?;
            }

            if let Some(update_fields) = req.update_fields {
                for uf in update_fields {
                    let target = current_fields
                        .iter()
                        .find(|ef| {
                            uf.field_id.as_deref() == Some(ef.field_id.as_str())
                                || uf.field_key.as_deref() == Some(ef.field_key.as_str())
                        })
                        .cloned()
                        .ok_or_else(|| {
                            WeftError::NotFound(format!(
                                "Field to update not found on tracker '{}'",
                                existing_slug
                            ))
                        })?;

                    let new_label = uf
                        .label
                        .as_deref()
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .unwrap_or(target.label);
                    let new_ftype = uf.field_type.unwrap_or(target.field_type);
                    let new_istyle = uf.input_style.unwrap_or(target.input_style);
                    let mut new_cfg = uf.config.unwrap_or(target.config);
                    if let Some(extra_opts) = uf.add_options {
                        let mut opts = new_cfg.options.unwrap_or_default();
                        for opt in extra_opts {
                            if !opts.iter().any(|existing| existing.value == opt.value) {
                                opts.push(opt);
                            }
                        }
                        new_cfg.options = Some(opts);
                    }
                    let new_req = uf.is_required.unwrap_or(target.is_required);
                    let new_order = uf.sort_order.unwrap_or(target.sort_order);
                    let cfg_json = serde_json::to_string(&new_cfg)
                        .map_err(|e| WeftError::Internal(format!("Serialize config failed: {e}")))?;

                    conn.execute(
                        "UPDATE tracker_fields SET label = ?, field_type = ?, input_style = ?, config_json = ?, is_required = ?, sort_order = ? WHERE field_id = ?",
                        duckdb::params![
                            &new_label,
                            new_ftype.as_str(),
                            new_istyle.as_str(),
                            &cfg_json,
                            new_req,
                            new_order,
                            &target.field_id
                        ],
                    )
                    .map_err(|e| WeftError::Internal(format!("Update field failed: {e}")))?;
                }
            }

            if let Some(presets) = req.presets {
                conn.execute(
                    "DELETE FROM tracker_presets WHERE tracker_id = ?",
                    duckdb::params![&tracker_id],
                )
                .map_err(|e| WeftError::Internal(format!("Clear presets failed: {e}")))?;

                for p in presets {
                    let preset_id = format!("prs_{}", Uuid::new_v4().simple());
                    let vals_json = Value::Object(p.default_values).to_string();
                    conn.execute(
                        "INSERT INTO tracker_presets (preset_id, tracker_id, label, default_values_json, hotkey) VALUES (?, ?, ?, ?, ?)",
                        duckdb::params![
                            &preset_id,
                            &tracker_id,
                            p.label.trim(),
                            &vals_json,
                            p.hotkey.as_deref()
                        ],
                    )
                    .map_err(|e| WeftError::Internal(format!("Insert preset failed: {e}")))?;
                }
            }

            if let Some(add_presets) = req.add_presets {
                for p in add_presets {
                    let preset_id = format!("prs_{}", Uuid::new_v4().simple());
                    let vals_json = Value::Object(p.default_values).to_string();
                    conn.execute(
                        "INSERT INTO tracker_presets (preset_id, tracker_id, label, default_values_json, hotkey) VALUES (?, ?, ?, ?, ?)",
                        duckdb::params![
                            &preset_id,
                            &tracker_id,
                            p.label.trim(),
                            &vals_json,
                            p.hotkey.as_deref()
                        ],
                    )
                    .map_err(|e| WeftError::Internal(format!("Add preset failed: {e}")))?;
                }
            }

            let fields = load_fields_for_tracker(&conn, &tracker_id)?;
            let presets = load_presets_for_tracker(&conn, &tracker_id)?;
            let view_sql = build_view_sql(&tracker_id, &existing_slug, &fields)?;
            conn.execute_batch(&view_sql)
                .map_err(|e| WeftError::Internal(format!("Refresh view failed: {e}")))?;

            let tracker = load_tracker_by_id(&conn, &tracker_id, &view_sql)?;
            Ok(TrackerMutationResponse {
                tracker,
                fields,
                presets,
            })
        })();

        match tx_res {
            Ok(resp) => {
                conn.execute("COMMIT", [])
                    .map_err(|e| WeftError::Internal(format!("Commit tx failed: {e}")))?;
                Ok(resp)
            }
            Err(e) => {
                let _ = conn.execute("ROLLBACK", []);
                Err(e)
            }
        }
    }

    pub fn list_records(
        &self,
        slug: &str,
        query: ListRecordsQuery,
    ) -> Result<RecordsListResponse, WeftError> {
        let conn = self.lock_conn()?;
        let (tracker_id, _, _, _, _, _) = load_tracker_raw_by_slug(&conn, slug)?;

        let include_deleted = query.include_deleted.unwrap_or(false);
        let limit = query.limit.unwrap_or(100).clamp(1, 1000);
        let offset = query.offset.unwrap_or(0);
        let search = query
            .q
            .as_deref()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty());

        let sql = if include_deleted {
            "SELECT record_id, tracker_id, CAST(data_json AS VARCHAR), created_by,
                    strftime(created_at, '%Y-%m-%dT%H:%M:%SZ'),
                    strftime(updated_at, '%Y-%m-%dT%H:%M:%SZ'),
                    CASE WHEN deleted_at IS NULL THEN NULL ELSE strftime(deleted_at, '%Y-%m-%dT%H:%M:%SZ') END
             FROM records
             WHERE tracker_id = ?
             ORDER BY updated_at DESC, created_at DESC"
        } else {
            "SELECT record_id, tracker_id, CAST(data_json AS VARCHAR), created_by,
                    strftime(created_at, '%Y-%m-%dT%H:%M:%SZ'),
                    strftime(updated_at, '%Y-%m-%dT%H:%M:%SZ'),
                    NULL
             FROM records
             WHERE tracker_id = ? AND deleted_at IS NULL
             ORDER BY updated_at DESC, created_at DESC"
        };

        let mut stmt = conn
            .prepare(sql)
            .map_err(|e| WeftError::Internal(format!("Prepare list records failed: {e}")))?;
        let mut rows = stmt
            .query(duckdb::params![&tracker_id])
            .map_err(|e| WeftError::Internal(format!("Query records failed: {e}")))?;

        let mut all = Vec::new();
        while let Some(row) = rows
            .next()
            .map_err(|e| WeftError::Internal(format!("Iterate records failed: {e}")))?
        {
            let record_id: String = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
            let tid: String = row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?;
            let data_str: String = row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?;
            let created_by: String = row.get(3).map_err(|e| WeftError::Internal(e.to_string()))?;
            let created_at: String = row.get(4).map_err(|e| WeftError::Internal(e.to_string()))?;
            let updated_at: String = row.get(5).map_err(|e| WeftError::Internal(e.to_string()))?;
            let deleted_at: Option<String> = row.get(6).ok().flatten();

            let data: Map<String, Value> = serde_json::from_str(&data_str).unwrap_or_default();
            if let Some(ref q_str) = search {
                let hay = format!(
                    "{} {} {}",
                    record_id.to_ascii_lowercase(),
                    created_by.to_ascii_lowercase(),
                    data_str.to_ascii_lowercase()
                );
                if !hay.contains(q_str) {
                    continue;
                }
            }

            all.push(TrackerRecord {
                record_id,
                tracker_id: tid,
                data,
                created_by,
                created_at,
                updated_at,
                deleted_at,
            });
        }

        let total = all.len();
        let records = all.into_iter().skip(offset).take(limit).collect();

        Ok(RecordsListResponse { records, total })
    }

    pub fn create_record(
        &self,
        slug: &str,
        req: CreateRecordRequest,
    ) -> Result<TrackerRecord, WeftError> {
        let conn = self.lock_conn()?;
        let (tracker_id, _, _, _, _, _) = load_tracker_raw_by_slug(&conn, slug)?;
        let fields = load_fields_for_tracker(&conn, &tracker_id)?;
        let entity_ids = load_entity_id_set_if_needed(&conn, &fields)?;

        let ctx = DuckDbValidationContext {
            conn: &conn,
            tracker_id: &tracker_id,
            entity_ids: entity_ids.as_ref(),
        };
        let normalized = validate_and_normalize_record_data(&fields, &req.data, None, &ctx)?;
        let diff = compute_create_diff(&normalized);

        let record_id = format!("rec_{}", Uuid::new_v4().simple());
        let data_json = Value::Object(normalized.clone()).to_string();
        let diff_json = serde_json::to_string(&diff)
            .map_err(|e| WeftError::Internal(format!("Serialize diff failed: {e}")))?;
        let actor = if req.created_by.trim().is_empty() {
            "operator".to_string()
        } else {
            req.created_by.trim().to_string()
        };
        let now_ts = Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();

        conn.execute("BEGIN TRANSACTION", [])
            .map_err(|e| WeftError::Internal(format!("Begin tx failed: {e}")))?;
        let tx_res = (|| -> Result<TrackerRecord, WeftError> {
            conn.execute(
                "INSERT INTO records (record_id, tracker_id, data_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, CAST(? AS TIMESTAMP), CAST(? AS TIMESTAMP))",
                duckdb::params![&record_id, &tracker_id, &data_json, &actor, &now_ts, &now_ts],
            )
            .map_err(|e| WeftError::Internal(format!("Insert record failed: {e}")))?;

            conn.execute(
                "INSERT INTO record_audit_log (record_id, tracker_id, action, changed_by, diff_json, changed_at) VALUES (?, ?, 'CREATE', ?, ?, CAST(? AS TIMESTAMP))",
                duckdb::params![&record_id, &tracker_id, &actor, &diff_json, &now_ts],
            )
            .map_err(|e| WeftError::Internal(format!("Insert audit log failed: {e}")))?;

            Ok(TrackerRecord {
                record_id,
                tracker_id,
                data: normalized,
                created_by: actor,
                created_at: now_ts.clone(),
                updated_at: now_ts,
                deleted_at: None,
            })
        })();

        match tx_res {
            Ok(rec) => {
                conn.execute("COMMIT", [])
                    .map_err(|e| WeftError::Internal(format!("Commit tx failed: {e}")))?;
                Ok(rec)
            }
            Err(e) => {
                let _ = conn.execute("ROLLBACK", []);
                Err(e)
            }
        }
    }

    pub fn update_record(
        &self,
        record_id: &str,
        req: UpdateRecordRequest,
    ) -> Result<TrackerRecord, WeftError> {
        let conn = self.lock_conn()?;
        let existing = load_record_by_id(&conn, record_id)?;
        if existing.deleted_at.is_some() {
            return Err(WeftError::BadRequest(format!(
                "Cannot edit deleted record '{record_id}'. Restore it first."
            )));
        }

        let fields = load_fields_for_tracker(&conn, &existing.tracker_id)?;
        let entity_ids = load_entity_id_set_if_needed(&conn, &fields)?;

        // Merge incoming patch over existing data; explicit null removes key
        let mut merged = existing.data.clone();
        for (k, v) in req.data {
            if v.is_null() {
                merged.remove(&k);
            } else {
                merged.insert(k, v);
            }
        }

        let ctx = DuckDbValidationContext {
            conn: &conn,
            tracker_id: &existing.tracker_id,
            entity_ids: entity_ids.as_ref(),
        };
        let normalized =
            validate_and_normalize_record_data(&fields, &merged, Some(record_id), &ctx)?;
        let diff = compute_update_diff(&existing.data, &normalized);

        let data_json = Value::Object(normalized.clone()).to_string();
        let diff_json = serde_json::to_string(&diff)
            .map_err(|e| WeftError::Internal(format!("Serialize diff failed: {e}")))?;
        let actor = if req.changed_by.trim().is_empty() {
            "operator"
        } else {
            req.changed_by.trim()
        };
        let now_ts = Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();

        conn.execute("BEGIN TRANSACTION", [])
            .map_err(|e| WeftError::Internal(format!("Begin tx failed: {e}")))?;
        let tx_res = (|| -> Result<TrackerRecord, WeftError> {
            conn.execute(
                "UPDATE records SET data_json = ?, updated_at = CAST(? AS TIMESTAMP) WHERE record_id = ?",
                duckdb::params![&data_json, &now_ts, record_id],
            )
            .map_err(|e| WeftError::Internal(format!("Update record failed: {e}")))?;

            if !diff.is_empty() {
                conn.execute(
                    "INSERT INTO record_audit_log (record_id, tracker_id, action, changed_by, diff_json, changed_at) VALUES (?, ?, 'UPDATE', ?, ?, CAST(? AS TIMESTAMP))",
                    duckdb::params![record_id, &existing.tracker_id, actor, &diff_json, &now_ts],
                )
                .map_err(|e| WeftError::Internal(format!("Insert audit log failed: {e}")))?;
            }

            Ok(TrackerRecord {
                record_id: existing.record_id,
                tracker_id: existing.tracker_id,
                data: normalized,
                created_by: existing.created_by,
                created_at: existing.created_at,
                updated_at: now_ts,
                deleted_at: None,
            })
        })();

        match tx_res {
            Ok(rec) => {
                conn.execute("COMMIT", [])
                    .map_err(|e| WeftError::Internal(format!("Commit tx failed: {e}")))?;
                Ok(rec)
            }
            Err(e) => {
                let _ = conn.execute("ROLLBACK", []);
                Err(e)
            }
        }
    }

    pub fn delete_record(
        &self,
        record_id: &str,
        changed_by: &str,
    ) -> Result<DeleteRecordResponse, WeftError> {
        let conn = self.lock_conn()?;
        let existing = load_record_by_id(&conn, record_id)?;
        if existing.deleted_at.is_some() {
            return Err(WeftError::BadRequest(format!(
                "Record '{record_id}' is already deleted"
            )));
        }

        let actor = if changed_by.trim().is_empty() {
            "operator"
        } else {
            changed_by.trim()
        };
        let diff_json = serde_json::to_string(&compute_delete_diff(true))
            .map_err(|e| WeftError::Internal(e.to_string()))?;

        conn.execute("BEGIN TRANSACTION", [])
            .map_err(|e| WeftError::Internal(format!("Begin tx failed: {e}")))?;
        let tx_res = (|| -> Result<(), WeftError> {
            conn.execute(
                "UPDATE records SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE record_id = ?",
                duckdb::params![record_id],
            )
            .map_err(|e| WeftError::Internal(format!("Soft delete failed: {e}")))?;

            conn.execute(
                "INSERT INTO record_audit_log (record_id, tracker_id, action, changed_by, diff_json) VALUES (?, ?, 'DELETE', ?, ?)",
                duckdb::params![record_id, &existing.tracker_id, actor, &diff_json],
            )
            .map_err(|e| WeftError::Internal(format!("Insert audit failed: {e}")))?;
            Ok(())
        })();

        match tx_res {
            Ok(()) => {
                conn.execute("COMMIT", [])
                    .map_err(|e| WeftError::Internal(format!("Commit tx failed: {e}")))?;
                Ok(DeleteRecordResponse {
                    ok: true,
                    record_id: record_id.to_string(),
                })
            }
            Err(e) => {
                let _ = conn.execute("ROLLBACK", []);
                Err(e)
            }
        }
    }

    pub fn restore_record(
        &self,
        record_id: &str,
        req: RestoreRecordRequest,
    ) -> Result<TrackerRecord, WeftError> {
        let conn = self.lock_conn()?;
        let existing = load_record_by_id(&conn, record_id)?;
        if existing.deleted_at.is_none() {
            return Err(WeftError::BadRequest(format!(
                "Record '{record_id}' is not deleted"
            )));
        }

        // Re-validate unique constraints before restoring
        let fields = load_fields_for_tracker(&conn, &existing.tracker_id)?;
        let ctx = DuckDbValidationContext {
            conn: &conn,
            tracker_id: &existing.tracker_id,
            entity_ids: None,
        };
        for f in &fields {
            if f.config.unique == Some(true) {
                if let Some(val) = existing.data.get(&f.field_key) {
                    let s = json_value_to_comparable_string(val);
                    if !s.is_empty() && ctx.unique_value_exists(&f.field_key, &s, Some(record_id))? {
                        return Err(WeftError::Conflict(format!(
                            "Cannot restore record: unique field '{}' value '{}' conflicts with an active record",
                            f.label, s
                        )));
                    }
                }
            }
        }

        let actor = if req.changed_by.trim().is_empty() {
            "operator"
        } else {
            req.changed_by.trim()
        };
        let diff_json = serde_json::to_string(&compute_delete_diff(false))
            .map_err(|e| WeftError::Internal(e.to_string()))?;
        let now_ts = Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();

        conn.execute("BEGIN TRANSACTION", [])
            .map_err(|e| WeftError::Internal(format!("Begin tx failed: {e}")))?;
        let tx_res = (|| -> Result<TrackerRecord, WeftError> {
            conn.execute(
                "UPDATE records SET deleted_at = NULL, updated_at = CAST(? AS TIMESTAMP) WHERE record_id = ?",
                duckdb::params![&now_ts, record_id],
            )
            .map_err(|e| WeftError::Internal(format!("Restore record failed: {e}")))?;

            conn.execute(
                "INSERT INTO record_audit_log (record_id, tracker_id, action, changed_by, diff_json, changed_at) VALUES (?, ?, 'RESTORE', ?, ?, CAST(? AS TIMESTAMP))",
                duckdb::params![record_id, &existing.tracker_id, actor, &diff_json, &now_ts],
            )
            .map_err(|e| WeftError::Internal(format!("Insert audit failed: {e}")))?;

            Ok(TrackerRecord {
                record_id: existing.record_id,
                tracker_id: existing.tracker_id,
                data: existing.data,
                created_by: existing.created_by,
                created_at: existing.created_at,
                updated_at: now_ts,
                deleted_at: None,
            })
        })();

        match tx_res {
            Ok(rec) => {
                conn.execute("COMMIT", [])
                    .map_err(|e| WeftError::Internal(format!("Commit tx failed: {e}")))?;
                Ok(rec)
            }
            Err(e) => {
                let _ = conn.execute("ROLLBACK", []);
                Err(e)
            }
        }
    }

    pub fn list_entities(&self, query: ListEntitiesQuery) -> Result<Vec<SharedEntity>, WeftError> {
        let conn = self.lock_conn()?;
        load_entities_internal(
            &conn,
            query.entity_type.as_deref(),
            query.q.as_deref(),
            query.include_inactive.unwrap_or(true),
        )
    }

    pub fn create_entity(&self, req: CreateEntityRequest) -> Result<SharedEntity, WeftError> {
        let entity_type = req.entity_type.trim().to_ascii_lowercase();
        let display_name = req.display_name.trim().to_string();
        if entity_type.is_empty() {
            return Err(WeftError::BadRequest("entityType cannot be empty".to_string()));
        }
        if display_name.is_empty() {
            return Err(WeftError::BadRequest("displayName cannot be empty".to_string()));
        }

        let entity_id = format!("ent_{}", Uuid::new_v4().simple());
        let is_active = req.is_active.unwrap_or(true);
        let meta_json = Value::Object(req.meta.clone()).to_string();

        let conn = self.lock_conn()?;
        conn.execute(
            "INSERT INTO shared_entities (entity_id, entity_type, display_name, meta_json, is_active) VALUES (?, ?, ?, ?, ?)",
            duckdb::params![&entity_id, &entity_type, &display_name, &meta_json, is_active],
        )
        .map_err(|e| WeftError::Internal(format!("Insert entity failed: {e}")))?;

        Ok(SharedEntity {
            entity_id,
            entity_type,
            display_name,
            meta: req.meta,
            is_active,
        })
    }

    pub fn update_entity(
        &self,
        entity_id: &str,
        req: UpdateEntityRequest,
    ) -> Result<SharedEntity, WeftError> {
        let conn = self.lock_conn()?;
        let existing = load_entity_by_id(&conn, entity_id)?;

        let new_type = req
            .entity_type
            .as_deref()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty())
            .unwrap_or(existing.entity_type);
        let new_name = req
            .display_name
            .as_deref()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or(existing.display_name);
        let new_meta = req.meta.unwrap_or(existing.meta);
        let new_active = req.is_active.unwrap_or(existing.is_active);
        let meta_json = Value::Object(new_meta.clone()).to_string();

        conn.execute(
            "UPDATE shared_entities SET entity_type = ?, display_name = ?, meta_json = ?, is_active = ? WHERE entity_id = ?",
            duckdb::params![&new_type, &new_name, &meta_json, new_active, entity_id],
        )
        .map_err(|e| WeftError::Internal(format!("Update entity failed: {e}")))?;

        Ok(SharedEntity {
            entity_id: entity_id.to_string(),
            entity_type: new_type,
            display_name: new_name,
            meta: new_meta,
            is_active: new_active,
        })
    }

    pub fn get_entity_timeline(&self, entity_id: &str) -> Result<EntityTimelineResponse, WeftError> {
        let conn = self.lock_conn()?;
        let entity = load_entity_by_id(&conn, entity_id)?;

        // Single JOIN query instead of 1 + N queries
        let mut meta_stmt = conn
            .prepare(
                "SELECT t.tracker_id, t.slug, t.name, f.field_key
                 FROM trackers t
                 JOIN tracker_fields f ON t.tracker_id = f.tracker_id
                 WHERE f.field_type = 'entity_ref'",
            )
            .map_err(|e| WeftError::Internal(format!("Prepare entity_ref metadata failed: {e}")))?;
        let mut meta_rows = meta_stmt
            .query([])
            .map_err(|e| WeftError::Internal(format!("Query entity_ref metadata failed: {e}")))?;

        let mut tracker_meta: HashMap<String, (String, String, Vec<String>)> = HashMap::new();
        while let Some(row) = meta_rows
            .next()
            .map_err(|e| WeftError::Internal(e.to_string()))?
        {
            let tid: String = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
            let slug: String = row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?;
            let tname: String = row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?;
            let fkey: String = row.get(3).map_err(|e| WeftError::Internal(e.to_string()))?;
            tracker_meta
                .entry(tid)
                .or_insert_with(|| (slug, tname, Vec::new()))
                .2
                .push(fkey);
        }

        let mut matched_records = Vec::new();
        let mut matched_record_ids = Vec::new();

        if !tracker_meta.is_empty() {
            let mut stmt = conn
                .prepare(
                    "SELECT record_id, tracker_id, CAST(data_json AS VARCHAR), created_by,
                            strftime(created_at, '%Y-%m-%dT%H:%M:%SZ'),
                            strftime(updated_at, '%Y-%m-%dT%H:%M:%SZ'),
                            CASE WHEN deleted_at IS NULL THEN NULL ELSE strftime(deleted_at, '%Y-%m-%dT%H:%M:%SZ') END
                     FROM records
                     WHERE contains(CAST(data_json AS VARCHAR), ?)
                     ORDER BY updated_at DESC",
                )
                .map_err(|e| WeftError::Internal(format!("Prepare timeline query failed: {e}")))?;

            let mut rows = stmt
                .query(duckdb::params![entity_id])
                .map_err(|e| WeftError::Internal(format!("Query timeline failed: {e}")))?;

            while let Some(row) = rows
                .next()
                .map_err(|e| WeftError::Internal(format!("Iterate timeline failed: {e}")))?
            {
                let record_id: String = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
                let tracker_id: String = row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?;
                let data_str: String = row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?;
                let created_by: String = row.get(3).map_err(|e| WeftError::Internal(e.to_string()))?;
                let created_at: String = row.get(4).map_err(|e| WeftError::Internal(e.to_string()))?;
                let updated_at: String = row.get(5).map_err(|e| WeftError::Internal(e.to_string()))?;
                let deleted_at: Option<String> = row.get(6).ok().flatten();

                let Some((slug, tname, ref_keys)) = tracker_meta.get(&tracker_id) else {
                    continue;
                };
                let data: Map<String, Value> = serde_json::from_str(&data_str).unwrap_or_default();
                let references_entity = ref_keys.iter().any(|k| {
                    data.get(k)
                        .and_then(|v| v.as_str())
                        .map(|id| id == entity_id)
                        .unwrap_or(false)
                });
                if !references_entity {
                    continue;
                }

                matched_record_ids.push(record_id.clone());
                matched_records.push(EntityTimelineRecord {
                    record_id,
                    tracker_id,
                    data,
                    created_by,
                    created_at,
                    updated_at,
                    deleted_at,
                    tracker_slug: slug.clone(),
                    tracker_name: tname.clone(),
                });
            }
        }

        let audit = if matched_record_ids.is_empty() {
            Vec::new()
        } else {
            query_audit_entries_for_records(&conn, &matched_record_ids, 200)?
        };

        Ok(EntityTimelineResponse {
            entity,
            records: matched_records,
            audit,
        })
    }

    pub fn list_audit(&self, query: ListAuditQuery) -> Result<AuditListResponse, WeftError> {
        let conn = self.lock_conn()?;
        let all = query_audit_entries(
            &conn,
            query.tracker_id.as_deref(),
            query.record_id.as_deref(),
            query.action.as_deref(),
        )?;
        let total = all.len();
        let limit = query.limit.unwrap_or(100).clamp(1, 1000);
        let offset = query.offset.unwrap_or(0);
        let entries = all.into_iter().skip(offset).take(limit).collect();

        Ok(AuditListResponse { entries, total })
    }

    pub fn query_readonly(&self, sql: &str) -> Result<QueryReadonlyResponse, WeftError> {
        let cleaned = validate_readonly_sql(sql)?;
        let wrapped = wrap_with_row_limit(&cleaned, DEFAULT_QUERY_LIMIT);

        let start = Instant::now();
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(&wrapped)
            .map_err(|e| WeftError::BadRequest(format!("SQL prepare error: {e}")))?;
        let mut rows_iter = stmt
            .query([])
            .map_err(|e| WeftError::BadRequest(format!("SQL execution error: {e}")))?;

        let columns = rows_iter
            .as_ref()
            .map(|s| s.column_names())
            .unwrap_or_default();
        let col_count = columns.len();
        let mut rows = Vec::new();

        while let Some(row) = rows_iter
            .next()
            .map_err(|e| WeftError::BadRequest(format!("SQL row error: {e}")))?
        {
            let mut vals = Vec::with_capacity(col_count);
            for idx in 0..col_count {
                let vref = row
                    .get_ref(idx)
                    .map_err(|e| WeftError::Internal(format!("Column read error: {e}")))?;
                vals.push(value_ref_to_json(vref));
            }
            rows.push(vals);
        }

        let row_count = rows.len();
        let duration_ms = start.elapsed().as_millis() as u64;

        Ok(QueryReadonlyResponse {
            columns,
            rows,
            row_count,
            duration_ms,
        })
    }

    pub fn stage_parallax_dataset(
        &self,
        sql: &str,
        name: &str,
    ) -> Result<StageParallaxResponse, WeftError> {
        let cleaned = validate_readonly_sql(sql)?;
        let safe_name = sanitise_parallax_name(name)?;
        let target_path = self.staging_dir.join(format!("{safe_name}.parquet"));
        let escaped_path = target_path.to_string_lossy().replace('\'', "''");

        let conn = self.lock_conn()?;
        let count_sql = format!("SELECT COUNT(*) FROM ({cleaned}) AS _weft_cnt");
        let row_count_i64: i64 = conn
            .query_row(&count_sql, [], |r| r.get(0))
            .map_err(|e| WeftError::BadRequest(format!("SQL staging query error: {e}")))?;

        let copy_sql = format!(
            "COPY ({cleaned}) TO '{escaped_path}' (FORMAT PARQUET, COMPRESSION ZSTD);"
        );
        conn.execute_batch(&copy_sql)
            .map_err(|e| WeftError::Internal(format!("Parquet export failed: {e}")))?;

        let size_bytes = std::fs::metadata(&target_path)
            .map(|m| m.len())
            .map_err(|e| WeftError::Internal(format!("Failed to stat staged parquet: {e}")))?;

        Ok(StageParallaxResponse {
            path: target_path.to_string_lossy().to_string(),
            row_count: row_count_i64.max(0) as usize,
            size_bytes,
        })
    }

    pub fn import_preview(&self, req: ImportPreviewRequest) -> Result<ImportPreviewResponse, WeftError> {
        let table = parse_spreadsheet_base64(&req.filename, &req.content_base64)?;
        let conn = self.lock_conn()?;
        let entities = load_entities_internal(&conn, None, None, true)?;
        Ok(build_import_preview(&req.filename, &table, &entities))
    }

    pub fn import_commit(&self, req: ImportCommitRequest) -> Result<ImportCommitResponse, WeftError> {
        let actor = if req.created_by.trim().is_empty() {
            "operator".to_string()
        } else {
            req.created_by.trim().to_string()
        };

        let target_slug = if let Some(ref existing_slug) = req.existing_tracker_slug {
            let trimmed = existing_slug.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        } else {
            None
        };

        let parsed_rows_from_file = if let Some(ref b64) = req.content_base64 {
            if !b64.trim().is_empty() {
                let fname = req.filename.as_deref().unwrap_or("import.csv");
                let table = parse_spreadsheet_base64(fname, b64)?;
                let mut out_rows = Vec::with_capacity(table.rows.len());
                for raw_row in &table.rows {
                    let mut obj = Map::new();
                    for (idx, field) in req.fields.iter().enumerate() {
                        let raw = raw_row.get(idx).map(|s| s.trim()).unwrap_or("");
                        if raw.is_empty() {
                            continue;
                        }
                        let val = match field.field_type {
                            FieldType::Number => raw
                                .parse::<f64>()
                                .ok()
                                .and_then(serde_json::Number::from_f64)
                                .map(Value::Number)
                                .unwrap_or_else(|| Value::String(raw.to_string())),
                            FieldType::Boolean => match raw.to_ascii_lowercase().as_str() {
                                "true" | "yes" | "1" => Value::Bool(true),
                                "false" | "no" | "0" => Value::Bool(false),
                                _ => Value::String(raw.to_string()),
                            },
                            _ => Value::String(raw.to_string()),
                        };
                        obj.insert(field.field_key.clone(), val);
                    }
                    out_rows.push(obj);
                }
                Some(out_rows)
            } else {
                None
            }
        } else {
            None
        };

        let effective_rows = parsed_rows_from_file.unwrap_or(req.rows);

        let (tracker, fields) = if let Some(slug) = target_slug {
            let conn = self.lock_conn()?;
            let (tid, eslug, _, _, _, _) = load_tracker_raw_by_slug(&conn, &slug)?;
            let fields = load_fields_for_tracker(&conn, &tid)?;
            let view_sql = build_view_sql(&tid, &eslug, &fields)?;
            let trk = load_tracker_by_id(&conn, &tid, &view_sql)?;
            (trk, fields)
        } else {
            let resp = self.create_tracker(CreateTrackerRequest {
                name: req.name,
                slug: req.slug,
                description: req.description,
                status: Some(TrackerStatus::Active),
                fields: req.fields,
                presets: None,
            })?;
            (resp.tracker, resp.fields)
        };

        let conn = self.lock_conn()?;
        let entities = load_entities_internal(&conn, None, None, true)?;
        let mut entity_lookup: HashMap<String, &SharedEntity> = HashMap::new();
        let mut entity_id_set: HashSet<String> = HashSet::with_capacity(entities.len());
        for ent in &entities {
            entity_id_set.insert(ent.entity_id.clone());
            entity_lookup.insert(ent.display_name.trim().to_ascii_lowercase(), ent);
            entity_lookup.insert(ent.entity_id.trim().to_ascii_lowercase(), ent);
        }

        let entity_ref_keys: BTreeSet<String> = fields
            .iter()
            .filter(|f| f.field_type == FieldType::EntityRef)
            .map(|f| f.field_key.clone())
            .collect();

        conn.execute("BEGIN TRANSACTION", [])
            .map_err(|e| WeftError::Internal(format!("Begin import tx failed: {e}")))?;

        let tx_res = (|| -> Result<usize, WeftError> {
            let ctx = DuckDbValidationContext {
                conn: &conn,
                tracker_id: &tracker.tracker_id,
                entity_ids: Some(&entity_id_set),
            };

            let mut count = 0usize;
            for mut row_map in effective_rows {
                // Resolve entity display_name -> entity_id if needed
                for k in &entity_ref_keys {
                    if let Some(Value::String(raw_val)) = row_map.get(k).cloned() {
                        if let Some(ent) = fuzzy_match_entity(&raw_val, &entity_lookup) {
                            row_map.insert(k.clone(), Value::String(ent.entity_id.clone()));
                        }
                    }
                }

                let normalized =
                    validate_and_normalize_record_data(&fields, &row_map, None, &ctx)?;
                let diff = compute_create_diff(&normalized);
                let record_id = format!("rec_{}", Uuid::new_v4().simple());
                let data_json = Value::Object(normalized).to_string();
                let diff_json = serde_json::to_string(&diff)
                    .map_err(|e| WeftError::Internal(e.to_string()))?;

                conn.execute(
                    "INSERT INTO records (record_id, tracker_id, data_json, created_by) VALUES (?, ?, ?, ?)",
                    duckdb::params![&record_id, &tracker.tracker_id, &data_json, &actor],
                )
                .map_err(|e| WeftError::Internal(format!("Import insert record failed: {e}")))?;

                conn.execute(
                    "INSERT INTO record_audit_log (record_id, tracker_id, action, changed_by, diff_json) VALUES (?, ?, 'CREATE', ?, ?)",
                    duckdb::params![&record_id, &tracker.tracker_id, &actor, &diff_json],
                )
                .map_err(|e| WeftError::Internal(format!("Import insert audit failed: {e}")))?;

                count += 1;
            }
            Ok(count)
        })();

        let imported_count = match tx_res {
            Ok(c) => {
                conn.execute("COMMIT", [])
                    .map_err(|e| WeftError::Internal(format!("Commit import tx failed: {e}")))?;
                c
            }
            Err(e) => {
                let _ = conn.execute("ROLLBACK", []);
                return Err(e);
            }
        };

        let refreshed_tracker = load_tracker_by_id(&conn, &tracker.tracker_id, &tracker.view_sql)?;
        Ok(ImportCommitResponse {
            tracker: refreshed_tracker,
            fields,
            imported_count,
        })
    }

    pub fn ingest_spreadsheet_file(
        &self,
        path: &str,
        map: Option<Value>,
    ) -> Result<ImportCommitResponse, WeftError> {
        let path_obj = Path::new(path);
        let bytes = std::fs::read(path_obj).map_err(|e| {
            WeftError::BadRequest(format!("Failed to read spreadsheet '{}': {e}", path))
        })?;
        let filename = path_obj
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("import.csv");
        let table = parse_spreadsheet_bytes(filename, &bytes)?;

        let entities = {
            let conn = self.lock_conn()?;
            load_entities_internal(&conn, None, None, true)?
        };
        let preview = build_import_preview(filename, &table, &entities);

        let mut entity_lookup: HashMap<String, &SharedEntity> = HashMap::new();
        for ent in &entities {
            entity_lookup.insert(ent.display_name.trim().to_ascii_lowercase(), ent);
            entity_lookup.insert(ent.entity_id.trim().to_ascii_lowercase(), ent);
        }

        let map_obj = map.as_ref().and_then(|v| v.as_object());
        let name = map_obj
            .and_then(|m| m.get("name"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .unwrap_or(preview.suggested_name);
        let slug = map_obj
            .and_then(|m| m.get("slug"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .or(Some(preview.suggested_slug));
        let description = map_obj
            .and_then(|m| m.get("description"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let existing_tracker_slug = map_obj
            .and_then(|m| m.get("existingTrackerSlug"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let created_by = map_obj
            .and_then(|m| m.get("createdBy"))
            .and_then(|v| v.as_str())
            .unwrap_or("mcp-agent")
            .to_string();

        let type_overrides = map_obj
            .and_then(|m| m.get("fieldTypeOverrides"))
            .and_then(|v| v.as_object());
        let col_renames = map_obj
            .and_then(|m| m.get("columnMap"))
            .and_then(|v| v.as_object());

        let mut fields: Vec<CreateFieldInput> = Vec::with_capacity(preview.detected_fields.len());
        for df in &preview.detected_fields {
            let mapped_key = col_renames
                .and_then(|cm| cm.get(&df.field_key))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .unwrap_or_else(|| df.field_key.clone());

            let ftype = if let Some(override_str) = type_overrides
                .and_then(|ov| ov.get(&df.field_key).or_else(|| ov.get(&mapped_key)))
                .and_then(|v| v.as_str())
            {
                FieldType::from_db(override_str)?
            } else {
                df.field_type
            };

            fields.push(CreateFieldInput {
                field_key: mapped_key,
                label: df.label.clone(),
                field_type: ftype,
                input_style: df.input_style,
                config: df.config.clone(),
                is_required: df.is_required,
                sort_order: Some(df.sort_order),
            });
        }

        let mut rows: Vec<Map<String, Value>> = Vec::with_capacity(table.rows.len());
        for raw_row in &table.rows {
            let mut obj = Map::new();
            for (idx, field) in fields.iter().enumerate() {
                let raw = raw_row.get(idx).map(|s| s.trim()).unwrap_or("");
                if raw.is_empty() {
                    continue;
                }
                let val = match field.field_type {
                    FieldType::Number => raw
                        .parse::<f64>()
                        .ok()
                        .and_then(serde_json::Number::from_f64)
                        .map(Value::Number)
                        .unwrap_or_else(|| Value::String(raw.to_string())),
                    FieldType::Boolean => match raw.to_ascii_lowercase().as_str() {
                        "true" | "yes" | "1" => Value::Bool(true),
                        "false" | "no" | "0" => Value::Bool(false),
                        _ => Value::String(raw.to_string()),
                    },
                    FieldType::EntityRef => {
                        if let Some(ent) = fuzzy_match_entity(raw, &entity_lookup) {
                            Value::String(ent.entity_id.clone())
                        } else {
                            Value::String(raw.to_string())
                        }
                    }
                    _ => Value::String(raw.to_string()),
                };
                obj.insert(field.field_key.clone(), val);
            }
            rows.push(obj);
        }

        self.import_commit(ImportCommitRequest {
            name,
            slug,
            description,
            fields,
            rows,
            filename: None,
            content_base64: None,
            existing_tracker_slug,
            created_by,
        })
    }

    pub fn export_csv(&self, slug: &str) -> Result<ExportCsvResponse, WeftError> {
        let conn = self.lock_conn()?;
        let (tracker_id, clean_slug, _, _, _, _) = load_tracker_raw_by_slug(&conn, slug)?;
        let fields = load_fields_for_tracker(&conn, &tracker_id)?;
        let entities = load_entities_internal(&conn, None, None, true)?;
        let entity_names: HashMap<String, String> = entities
            .into_iter()
            .map(|e| (e.entity_id, e.display_name))
            .collect();

        let mut stmt = conn
            .prepare(
                "SELECT record_id, CAST(data_json AS VARCHAR), created_by,
                        strftime(created_at, '%Y-%m-%dT%H:%M:%SZ'),
                        strftime(updated_at, '%Y-%m-%dT%H:%M:%SZ')
                 FROM records
                 WHERE tracker_id = ? AND deleted_at IS NULL
                 ORDER BY created_at ASC",
            )
            .map_err(|e| WeftError::Internal(format!("Export query failed: {e}")))?;
        let mut rows = stmt
            .query(duckdb::params![&tracker_id])
            .map_err(|e| WeftError::Internal(format!("Export execute failed: {e}")))?;

        let mut wtr = csv::Writer::from_writer(Vec::new());
        let mut header = vec![
            "record_id".to_string(),
            "created_by".to_string(),
            "created_at".to_string(),
            "updated_at".to_string(),
        ];
        for f in &fields {
            header.push(f.field_key.clone());
            if f.field_type == FieldType::EntityRef {
                header.push(format!("{}_name", f.field_key));
            }
        }
        wtr.write_record(&header)
            .map_err(|e| WeftError::Internal(format!("CSV header write failed: {e}")))?;

        while let Some(row) = rows
            .next()
            .map_err(|e| WeftError::Internal(format!("Export row read failed: {e}")))?
        {
            let record_id: String = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
            let data_str: String = row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?;
            let created_by: String = row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?;
            let created_at: String = row.get(3).map_err(|e| WeftError::Internal(e.to_string()))?;
            let updated_at: String = row.get(4).map_err(|e| WeftError::Internal(e.to_string()))?;

            let data: Map<String, Value> = serde_json::from_str(&data_str).unwrap_or_default();
            let mut csv_row = vec![record_id, created_by, created_at, updated_at];

            for f in &fields {
                let val_str = data
                    .get(&f.field_key)
                    .map(json_value_to_comparable_string)
                    .unwrap_or_default();
                csv_row.push(val_str.clone());
                if f.field_type == FieldType::EntityRef {
                    let name = entity_names.get(&val_str).cloned().unwrap_or_default();
                    csv_row.push(name);
                }
            }
            wtr.write_record(&csv_row)
                .map_err(|e| WeftError::Internal(format!("CSV row write failed: {e}")))?;
        }

        let bytes = wtr
            .into_inner()
            .map_err(|e| WeftError::Internal(format!("CSV flush failed: {e}")))?;
        let csv_text = String::from_utf8(bytes)
            .map_err(|e| WeftError::Internal(format!("CSV UTF-8 error: {e}")))?;

        Ok(ExportCsvResponse {
            filename: format!("{clean_slug}.csv"),
            csv: csv_text,
        })
    }

    pub fn delete_tracker(&self, slug: &str) -> Result<DeleteTrackerResponse, WeftError> {
        let clean_slug = slug.trim().to_ascii_lowercase();
        let conn = self.lock_conn()?;
        let (tracker_id, db_slug, _, _, _, _) = load_tracker_row_by_slug(&conn, &clean_slug)?;

        let deleted_records: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM records WHERE tracker_id = ?",
                duckdb::params![&tracker_id],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let drop_view_sql = format!("DROP VIEW IF EXISTS v_{db_slug};");
        let _ = conn.execute_batch(&drop_view_sql);

        conn.execute("BEGIN TRANSACTION", [])
            .map_err(|e| WeftError::Internal(format!("Begin tx failed: {e}")))?;
        let res = (|| -> Result<(), WeftError> {
            conn.execute(
                "DELETE FROM record_audit_log WHERE tracker_id = ?",
                duckdb::params![&tracker_id],
            )
            .map_err(|e| WeftError::Internal(format!("Delete audit failed: {e}")))?;
            conn.execute(
                "DELETE FROM records WHERE tracker_id = ?",
                duckdb::params![&tracker_id],
            )
            .map_err(|e| WeftError::Internal(format!("Delete records failed: {e}")))?;
            conn.execute(
                "DELETE FROM tracker_presets WHERE tracker_id = ?",
                duckdb::params![&tracker_id],
            )
            .map_err(|e| WeftError::Internal(format!("Delete presets failed: {e}")))?;
            conn.execute(
                "DELETE FROM tracker_fields WHERE tracker_id = ?",
                duckdb::params![&tracker_id],
            )
            .map_err(|e| WeftError::Internal(format!("Delete fields failed: {e}")))?;
            conn.execute(
                "DELETE FROM trackers WHERE tracker_id = ?",
                duckdb::params![&tracker_id],
            )
            .map_err(|e| WeftError::Internal(format!("Delete tracker failed: {e}")))?;
            Ok(())
        })();

        match res {
            Ok(()) => {
                conn.execute("COMMIT", [])
                    .map_err(|e| WeftError::Internal(format!("Commit failed: {e}")))?;
                Ok(DeleteTrackerResponse {
                    ok: true,
                    slug: db_slug,
                    deleted_records: deleted_records.max(0) as usize,
                })
            }
            Err(e) => {
                let _ = conn.execute("ROLLBACK", []);
                Err(e)
            }
        }
    }

    pub fn delete_field(
        &self,
        slug: &str,
        field_key: &str,
    ) -> Result<TrackerMutationResponse, WeftError> {
        let clean_slug = slug.trim().to_ascii_lowercase();
        let clean_key = field_key.trim().to_ascii_lowercase();
        let conn = self.lock_conn()?;
        let (tracker_id, db_slug, name, description, status_str, created_at) =
            load_tracker_row_by_slug(&conn, &clean_slug)?;

        let existing_fields = load_fields_for_tracker(&conn, &tracker_id)?;
        if existing_fields.len() <= 1 {
            return Err(WeftError::BadRequest(
                "A tracker must retain at least one field.".to_string(),
            ));
        }
        if !existing_fields.iter().any(|f| f.field_key == clean_key) {
            return Err(WeftError::NotFound(format!(
                "Field '{clean_key}' not found on tracker '{db_slug}'"
            )));
        }

        conn.execute(
            "DELETE FROM tracker_fields WHERE tracker_id = ? AND field_key = ?",
            duckdb::params![&tracker_id, &clean_key],
        )
        .map_err(|e| WeftError::Internal(format!("Failed to delete field: {e}")))?;

        let fields = load_fields_for_tracker(&conn, &tracker_id)?;
        let presets = load_presets_for_tracker(&conn, &tracker_id)?;
        let view_sql = build_view_sql(&tracker_id, &db_slug, &fields)?;
        conn.execute_batch(&view_sql)
            .map_err(|e| WeftError::Internal(format!("Failed to rebuild view v_{db_slug}: {e}")))?;
        let record_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM records WHERE tracker_id = ? AND deleted_at IS NULL",
                duckdb::params![&tracker_id],
                |r| r.get(0),
            )
            .unwrap_or(0);

        Ok(TrackerMutationResponse {
            tracker: Tracker {
                tracker_id,
                slug: db_slug,
                name,
                description,
                status: TrackerStatus::from_db(&status_str)?,
                view_sql,
                record_count,
                created_at,
            },
            fields,
            presets,
        })
    }

    pub fn delete_entity(&self, entity_id: &str) -> Result<DeleteEntityResponse, WeftError> {
        let conn = self.lock_conn()?;
        let affected = conn
            .execute(
                "DELETE FROM shared_entities WHERE entity_id = ?",
                duckdb::params![entity_id],
            )
            .map_err(|e| WeftError::Internal(format!("Failed to delete entity: {e}")))?;
        if affected == 0 {
            return Err(WeftError::NotFound(format!("Entity '{entity_id}' not found")));
        }
        Ok(DeleteEntityResponse {
            ok: true,
            entity_id: entity_id.to_string(),
        })
    }

    pub fn load_demo_workspace(&self) -> Result<WorkspaceBootstrap, WeftError> {
        {
            let conn = self.lock_conn()?;
            seed_demo_workspace(&conn)?;
            let trackers = load_all_trackers_raw(&conn)?;
            let mut all_fields = load_all_fields_grouped(&conn)?;
            for (tracker_id, slug, _, _, _, _) in trackers {
                let fields = all_fields.remove(&tracker_id).unwrap_or_default();
                let view_sql = build_view_sql(&tracker_id, &slug, &fields)?;
                conn.execute_batch(&view_sql).map_err(|e| {
                    WeftError::Internal(format!("Failed to create view v_{slug}: {e}"))
                })?;
            }
        }
        self.get_workspace()
    }

    pub fn reset_workspace(&self) -> Result<WorkspaceBootstrap, WeftError> {
        {
            let conn = self.lock_conn()?;
            let trackers = load_all_trackers_raw(&conn)?;
            for (_, slug, _, _, _, _) in trackers {
                let _ = conn.execute_batch(&format!("DROP VIEW IF EXISTS v_{slug};"));
            }
            conn.execute_batch(
                "
                DELETE FROM record_audit_log;
                DELETE FROM records;
                DELETE FROM tracker_presets;
                DELETE FROM tracker_fields;
                DELETE FROM trackers;
                DELETE FROM shared_entities;
                DELETE FROM weft_meta;
                ",
            )
            .map_err(|e| WeftError::Internal(format!("Workspace reset failed: {e}")))?;
        }
        self.get_workspace()
    }

    pub fn export_workspace_bundle(&self) -> Result<WorkspaceBackupBundle, WeftError> {
        let ws = self.get_workspace()?;
        let conn = self.lock_conn()?;

        let mut fields = Vec::new();
        for list in ws.fields_by_tracker.values() {
            fields.extend(list.iter().cloned());
        }
        let mut presets = Vec::new();
        for list in ws.presets_by_tracker.values() {
            presets.extend(list.iter().cloned());
        }

        let mut rec_stmt = conn
            .prepare(
                "SELECT record_id, tracker_id, CAST(data_json AS VARCHAR), created_by, \
                 strftime(created_at, '%Y-%m-%dT%H:%M:%SZ'), strftime(updated_at, '%Y-%m-%dT%H:%M:%SZ'), \
                 CASE WHEN deleted_at IS NULL THEN NULL ELSE strftime(deleted_at, '%Y-%m-%dT%H:%M:%SZ') END \
                 FROM records ORDER BY created_at ASC",
            )
            .map_err(|e| WeftError::Internal(format!("Backup records query failed: {e}")))?;
        let mut rec_rows = rec_stmt
            .query([])
            .map_err(|e| WeftError::Internal(format!("Backup records exec failed: {e}")))?;
        let mut records = Vec::new();
        while let Some(row) = rec_rows
            .next()
            .map_err(|e| WeftError::Internal(format!("Backup records read failed: {e}")))?
        {
            let data_str: String = row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?;
            records.push(TrackerRecord {
                record_id: row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?,
                tracker_id: row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?,
                data: serde_json::from_str(&data_str).unwrap_or_default(),
                created_by: row.get(3).map_err(|e| WeftError::Internal(e.to_string()))?,
                created_at: row.get(4).map_err(|e| WeftError::Internal(e.to_string()))?,
                updated_at: row.get(5).map_err(|e| WeftError::Internal(e.to_string()))?,
                deleted_at: row.get(6).map_err(|e| WeftError::Internal(e.to_string()))?,
            });
        }

        let mut aud_stmt = conn
            .prepare(
                "SELECT audit_id, record_id, tracker_id, action, changed_by, CAST(diff_json AS VARCHAR), \
                 strftime(changed_at, '%Y-%m-%dT%H:%M:%SZ') FROM record_audit_log ORDER BY audit_id ASC",
            )
            .map_err(|e| WeftError::Internal(format!("Backup audit query failed: {e}")))?;
        let mut aud_rows = aud_stmt
            .query([])
            .map_err(|e| WeftError::Internal(format!("Backup audit exec failed: {e}")))?;
        let mut audit = Vec::new();
        while let Some(row) = aud_rows
            .next()
            .map_err(|e| WeftError::Internal(format!("Backup audit read failed: {e}")))?
        {
            let action_str: String = row.get(3).map_err(|e| WeftError::Internal(e.to_string()))?;
            let diff_str: String = row.get(5).map_err(|e| WeftError::Internal(e.to_string()))?;
            audit.push(AuditLogEntry {
                audit_id: row.get::<_, i64>(0).map_err(|e| WeftError::Internal(e.to_string()))? as u64,
                record_id: row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?,
                tracker_id: row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?,
                tracker_slug: None,
                tracker_name: None,
                action: AuditAction::from_db(&action_str)?,
                changed_by: row.get(4).map_err(|e| WeftError::Internal(e.to_string()))?,
                diff: serde_json::from_str(&diff_str).unwrap_or_default(),
                changed_at: row.get(6).map_err(|e| WeftError::Internal(e.to_string()))?,
            });
        }

        Ok(WorkspaceBackupBundle {
            schema: "weft.workspace.v1".to_string(),
            version: env!("CARGO_PKG_VERSION").to_string(),
            exported_at: Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string(),
            trackers: ws.trackers,
            fields,
            presets,
            entities: ws.entities,
            records,
            audit,
        })
    }

    pub fn import_workspace_bundle(
        &self,
        bundle: WorkspaceBackupBundle,
    ) -> Result<WorkspaceRestoreResponse, WeftError> {
        if bundle.schema != "weft.workspace.v1" {
            return Err(WeftError::BadRequest(format!(
                "Unsupported backup schema '{}'; expected 'weft.workspace.v1'",
                bundle.schema
            )));
        }

        let conn = self.lock_conn()?;
        let existing_trackers = load_all_trackers_raw(&conn)?;
        for (_, slug, _, _, _, _) in existing_trackers {
            let _ = conn.execute_batch(&format!("DROP VIEW IF EXISTS v_{slug};"));
        }

        conn.execute("BEGIN TRANSACTION", [])
            .map_err(|e| WeftError::Internal(format!("Begin restore tx failed: {e}")))?;

        let res = (|| -> Result<(), WeftError> {
            conn.execute_batch(
                "
                DELETE FROM record_audit_log;
                DELETE FROM records;
                DELETE FROM tracker_presets;
                DELETE FROM tracker_fields;
                DELETE FROM trackers;
                DELETE FROM shared_entities;
                DELETE FROM weft_meta;
                ",
            )
            .map_err(|e| WeftError::Internal(format!("Clear tables failed: {e}")))?;

            for t in &bundle.trackers {
                validate_snake_identifier(&t.slug, "Tracker slug")?;
                conn.execute(
                    "INSERT INTO trackers (tracker_id, slug, name, description, status, created_at) VALUES (?, ?, ?, ?, ?, CAST(? AS TIMESTAMP))",
                    duckdb::params![
                        &t.tracker_id,
                        &t.slug,
                        &t.name,
                        &t.description,
                        t.status.as_str(),
                        &t.created_at
                    ],
                )
                .map_err(|e| WeftError::Internal(format!("Restore tracker '{}' failed: {e}", t.slug)))?;
            }

            for f in &bundle.fields {
                validate_snake_identifier(&f.field_key, "Field key")?;
                let cfg_str = serde_json::to_string(&f.config).unwrap_or_else(|_| "{}".to_string());
                conn.execute(
                    "INSERT INTO tracker_fields (field_id, tracker_id, field_key, label, field_type, input_style, config_json, is_required, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    duckdb::params![
                        &f.field_id,
                        &f.tracker_id,
                        &f.field_key,
                        &f.label,
                        f.field_type.as_str(),
                        f.input_style.as_str(),
                        &cfg_str,
                        f.is_required,
                        f.sort_order
                    ],
                )
                .map_err(|e| WeftError::Internal(format!("Restore field '{}' failed: {e}", f.field_key)))?;
            }

            for p in &bundle.presets {
                let def_str = serde_json::to_string(&p.default_values).unwrap_or_else(|_| "{}".to_string());
                conn.execute(
                    "INSERT INTO tracker_presets (preset_id, tracker_id, label, default_values_json, hotkey) VALUES (?, ?, ?, ?, ?)",
                    duckdb::params![&p.preset_id, &p.tracker_id, &p.label, &def_str, &p.hotkey],
                )
                .map_err(|e| WeftError::Internal(format!("Restore preset '{}' failed: {e}", p.label)))?;
            }

            for e in &bundle.entities {
                let meta_str = serde_json::to_string(&e.meta).unwrap_or_else(|_| "{}".to_string());
                conn.execute(
                    "INSERT INTO shared_entities (entity_id, entity_type, display_name, meta_json, is_active) VALUES (?, ?, ?, ?, ?)",
                    duckdb::params![&e.entity_id, &e.entity_type, &e.display_name, &meta_str, e.is_active],
                )
                .map_err(|err| WeftError::Internal(format!("Restore entity '{}' failed: {err}", e.entity_id)))?;
            }

            for r in &bundle.records {
                let data_str = serde_json::to_string(&r.data).unwrap_or_else(|_| "{}".to_string());
                conn.execute(
                    "INSERT INTO records (record_id, tracker_id, data_json, created_by, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, CAST(? AS TIMESTAMP), CAST(? AS TIMESTAMP), CAST(? AS TIMESTAMP))",
                    duckdb::params![
                        &r.record_id,
                        &r.tracker_id,
                        &data_str,
                        &r.created_by,
                        &r.created_at,
                        &r.updated_at,
                        &r.deleted_at
                    ],
                )
                .map_err(|err| WeftError::Internal(format!("Restore record '{}' failed: {err}", r.record_id)))?;
            }

            for a in &bundle.audit {
                let diff_str = serde_json::to_string(&a.diff).unwrap_or_else(|_| "{}".to_string());
                conn.execute(
                    "INSERT INTO record_audit_log (record_id, tracker_id, action, changed_by, diff_json, changed_at) VALUES (?, ?, ?, ?, ?, CAST(? AS TIMESTAMP))",
                    duckdb::params![
                        &a.record_id,
                        &a.tracker_id,
                        a.action.as_str(),
                        &a.changed_by,
                        &diff_str,
                        &a.changed_at
                    ],
                )
                .map_err(|err| WeftError::Internal(format!("Restore audit failed: {err}")))?;
            }

            Ok(())
        })();

        match res {
            Ok(()) => {
                conn.execute("COMMIT", [])
                    .map_err(|e| WeftError::Internal(format!("Commit restore failed: {e}")))?;
                let trackers = load_all_trackers_raw(&conn)?;
                let mut all_fields = load_all_fields_grouped(&conn)?;
                for (tracker_id, slug, _, _, _, _) in trackers {
                    let fields = all_fields.remove(&tracker_id).unwrap_or_default();
                    let view_sql = build_view_sql(&tracker_id, &slug, &fields)?;
                    conn.execute_batch(&view_sql).map_err(|e| {
                        WeftError::Internal(format!("Failed to rebuild view v_{slug}: {e}"))
                    })?;
                }
                Ok(WorkspaceRestoreResponse {
                    ok: true,
                    trackers_restored: bundle.trackers.len(),
                    entities_restored: bundle.entities.len(),
                    records_restored: bundle.records.len(),
                })
            }
            Err(e) => {
                let _ = conn.execute("ROLLBACK", []);
                Err(e)
            }
        }
    }
}

struct DuckDbValidationContext<'a> {
    conn: &'a Connection,
    tracker_id: &'a str,
    entity_ids: Option<&'a HashSet<String>>,
}

impl<'a> RecordValidationContext for DuckDbValidationContext<'a> {
    fn entity_exists(&self, entity_id: &str) -> Result<bool, WeftError> {
        if let Some(set) = self.entity_ids {
            return Ok(set.contains(entity_id));
        }
        let count: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM shared_entities WHERE entity_id = ?",
                duckdb::params![entity_id],
                |r| r.get(0),
            )
            .map_err(|e| WeftError::Internal(format!("Entity lookup failed: {e}")))?;
        Ok(count > 0)
    }

    fn unique_value_exists(
        &self,
        field_key: &str,
        string_value: &str,
        exclude_record_id: Option<&str>,
    ) -> Result<bool, WeftError> {
        validate_snake_identifier(field_key, "Field key")?;
        let json_path = format!("$.{field_key}");
        let count: i64 = if let Some(excl) = exclude_record_id {
            self.conn
                .query_row(
                    "SELECT COUNT(*) FROM records WHERE tracker_id = ? AND deleted_at IS NULL AND record_id <> ? AND json_extract_string(data_json, ?) = ?",
                    duckdb::params![self.tracker_id, excl, &json_path, string_value],
                    |r| r.get(0),
                )
                .map_err(|e| WeftError::Internal(format!("Unique check failed: {e}")))?
        } else {
            self.conn
                .query_row(
                    "SELECT COUNT(*) FROM records WHERE tracker_id = ? AND deleted_at IS NULL AND json_extract_string(data_json, ?) = ?",
                    duckdb::params![self.tracker_id, &json_path, string_value],
                    |r| r.get(0),
                )
                .map_err(|e| WeftError::Internal(format!("Unique check failed: {e}")))?
        };
        Ok(count > 0)
    }
}

pub fn build_view_sql(
    tracker_id: &str,
    slug: &str,
    fields: &[TrackerField],
) -> Result<String, WeftError> {
    validate_snake_identifier(slug, "Tracker slug")?;

    let mut select_cols = vec![
        "r.record_id".to_string(),
        "r.created_by".to_string(),
        "r.created_at".to_string(),
        "r.updated_at".to_string(),
    ];
    let mut joins = Vec::new();

    for f in fields {
        validate_snake_identifier(&f.field_key, "Field key")?;
        let key = &f.field_key;
        let cast_type = match f.field_type {
            FieldType::Text | FieldType::Textarea | FieldType::Select | FieldType::EntityRef => {
                "VARCHAR"
            }
            FieldType::Number => "DOUBLE",
            FieldType::Boolean => "BOOLEAN",
            FieldType::Date => "DATE",
            FieldType::Datetime => "TIMESTAMP",
        };
        select_cols.push(format!(
            "TRY_CAST(json_extract_string(r.data_json, '$.{key}') AS {cast_type}) AS {key}"
        ));

        if f.field_type == FieldType::EntityRef {
            let alias = format!("e_{key}");
            select_cols.push(format!("{alias}.display_name AS {key}_name"));
            select_cols.push(format!("{alias}.meta_json AS {key}_meta"));
            joins.push(format!(
                "LEFT JOIN shared_entities {alias} ON json_extract_string(r.data_json, '$.{key}') = {alias}.entity_id"
            ));
        }
    }

    let escaped_tid = tracker_id.replace('\'', "''");
    let join_clause = if joins.is_empty() {
        String::new()
    } else {
        format!("\n{}", joins.join("\n"))
    };

    Ok(format!(
        "CREATE OR REPLACE VIEW v_{slug} AS\nSELECT\n  {}\nFROM records r{join_clause}\nWHERE r.tracker_id = '{escaped_tid}' AND r.deleted_at IS NULL;",
        select_cols.join(",\n  ")
    ))
}

fn load_entity_id_set_if_needed(
    conn: &Connection,
    fields: &[TrackerField],
) -> Result<Option<HashSet<String>>, WeftError> {
    if !fields.iter().any(|f| f.field_type == FieldType::EntityRef) {
        return Ok(None);
    }
    let mut stmt = conn
        .prepare("SELECT entity_id FROM shared_entities")
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let mut rows = stmt
        .query([])
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let mut set = HashSet::new();
    while let Some(row) = rows.next().map_err(|e| WeftError::Internal(e.to_string()))? {
        let id: String = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
        set.insert(id);
    }
    Ok(Some(set))
}

fn load_all_fields_grouped(
    conn: &Connection,
) -> Result<HashMap<String, Vec<TrackerField>>, WeftError> {
    let mut stmt = conn
        .prepare(
            "SELECT field_id, tracker_id, field_key, label, field_type, input_style, CAST(config_json AS VARCHAR), is_required, sort_order
             FROM tracker_fields
             ORDER BY sort_order ASC, field_key ASC",
        )
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let mut rows = stmt
        .query([])
        .map_err(|e| WeftError::Internal(e.to_string()))?;

    let mut grouped: HashMap<String, Vec<TrackerField>> = HashMap::new();
    while let Some(row) = rows.next().map_err(|e| WeftError::Internal(e.to_string()))? {
        let field_id: String = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
        let tid: String = row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?;
        let field_key: String = row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?;
        let label: String = row.get(3).map_err(|e| WeftError::Internal(e.to_string()))?;
        let ftype_str: String = row.get(4).map_err(|e| WeftError::Internal(e.to_string()))?;
        let istyle_str: String = row.get(5).map_err(|e| WeftError::Internal(e.to_string()))?;
        let cfg_str: String = row.get(6).map_err(|e| WeftError::Internal(e.to_string()))?;
        let is_required: bool = row.get(7).map_err(|e| WeftError::Internal(e.to_string()))?;
        let sort_order: i32 = row.get(8).map_err(|e| WeftError::Internal(e.to_string()))?;

        let field_type = FieldType::from_db(&ftype_str)?;
        let input_style = InputStyle::from_db(&istyle_str);
        let config: FieldConfig = serde_json::from_str(&cfg_str).unwrap_or_default();

        grouped.entry(tid.clone()).or_default().push(TrackerField {
            field_id,
            tracker_id: tid,
            field_key,
            label,
            field_type,
            input_style,
            config,
            is_required,
            sort_order,
        });
    }
    Ok(grouped)
}

fn load_all_presets_grouped(
    conn: &Connection,
) -> Result<HashMap<String, Vec<TrackerPreset>>, WeftError> {
    let mut stmt = conn
        .prepare(
            "SELECT preset_id, tracker_id, label, CAST(default_values_json AS VARCHAR), hotkey
             FROM tracker_presets
             ORDER BY hotkey ASC NULLS LAST, label ASC",
        )
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let mut rows = stmt
        .query([])
        .map_err(|e| WeftError::Internal(e.to_string()))?;

    let mut grouped: HashMap<String, Vec<TrackerPreset>> = HashMap::new();
    while let Some(row) = rows.next().map_err(|e| WeftError::Internal(e.to_string()))? {
        let preset_id: String = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
        let tid: String = row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?;
        let label: String = row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?;
        let vals_str: String = row.get(3).map_err(|e| WeftError::Internal(e.to_string()))?;
        let hotkey: Option<String> = row.get(4).ok().flatten();
        let default_values: Map<String, Value> = serde_json::from_str(&vals_str).unwrap_or_default();
        grouped.entry(tid.clone()).or_default().push(TrackerPreset {
            preset_id,
            tracker_id: tid,
            label,
            default_values,
            hotkey,
        });
    }
    Ok(grouped)
}

fn load_active_record_counts_grouped(conn: &Connection) -> Result<HashMap<String, i64>, WeftError> {
    let mut stmt = conn
        .prepare("SELECT tracker_id, COUNT(*) FROM records WHERE deleted_at IS NULL GROUP BY tracker_id")
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let mut rows = stmt
        .query([])
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let mut counts = HashMap::new();
    while let Some(row) = rows.next().map_err(|e| WeftError::Internal(e.to_string()))? {
        let tid: String = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
        let cnt: i64 = row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?;
        counts.insert(tid, cnt);
    }
    Ok(counts)
}

fn query_audit_entries_for_records(
    conn: &Connection,
    record_ids: &[String],
    limit: usize,
) -> Result<Vec<AuditLogEntry>, WeftError> {
    if record_ids.is_empty() {
        return Ok(Vec::new());
    }
    let placeholders = vec!["?"; record_ids.len()].join(", ");
    let sql = format!(
        "SELECT a.audit_id, a.record_id, a.tracker_id, t.slug, t.name, a.action, a.changed_by,
                CAST(a.diff_json AS VARCHAR), strftime(a.changed_at, '%Y-%m-%dT%H:%M:%SZ')
         FROM record_audit_log a
         LEFT JOIN trackers t ON a.tracker_id = t.tracker_id
         WHERE a.record_id IN ({placeholders})
         ORDER BY a.audit_id DESC
         LIMIT {limit}"
    );
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let params = duckdb::params_from_iter(record_ids.iter());
    let mut rows = stmt
        .query(params)
        .map_err(|e| WeftError::Internal(e.to_string()))?;

    let mut out = Vec::new();
    while let Some(row) = rows.next().map_err(|e| WeftError::Internal(e.to_string()))? {
        let audit_id: u64 = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
        let rid: String = row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?;
        let tid: String = row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?;
        let tracker_slug: Option<String> = row.get(3).ok().flatten();
        let tracker_name: Option<String> = row.get(4).ok().flatten();
        let action_str: String = row.get(5).map_err(|e| WeftError::Internal(e.to_string()))?;
        let changed_by: String = row.get(6).map_err(|e| WeftError::Internal(e.to_string()))?;
        let diff_str: String = row.get(7).map_err(|e| WeftError::Internal(e.to_string()))?;
        let changed_at: String = row.get(8).map_err(|e| WeftError::Internal(e.to_string()))?;

        let action = AuditAction::from_db(&action_str)?;
        let diff: BTreeMap<String, AuditDiffEntry> =
            serde_json::from_str(&diff_str).unwrap_or_default();

        out.push(AuditLogEntry {
            audit_id,
            record_id: rid,
            tracker_id: tid,
            tracker_slug,
            tracker_name,
            action,
            changed_by,
            diff,
            changed_at,
        });
    }
    Ok(out)
}

fn load_all_trackers_raw(
    conn: &Connection,
) -> Result<Vec<(String, String, String, Option<String>, TrackerStatus, String)>, WeftError> {
    let mut stmt = conn
        .prepare(
            "SELECT tracker_id, slug, name, description, status, strftime(created_at, '%Y-%m-%dT%H:%M:%SZ')
             FROM trackers
             ORDER BY created_at ASC, name ASC",
        )
        .map_err(|e| WeftError::Internal(format!("Prepare trackers query failed: {e}")))?;

    let mut rows = stmt
        .query([])
        .map_err(|e| WeftError::Internal(format!("Query trackers failed: {e}")))?;

    let mut out = Vec::new();
    while let Some(row) = rows
        .next()
        .map_err(|e| WeftError::Internal(format!("Iterate trackers failed: {e}")))?
    {
        let tracker_id: String = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
        let slug: String = row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?;
        let name: String = row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?;
        let description: Option<String> = row.get(3).ok().flatten();
        let status_str: String = row.get(4).map_err(|e| WeftError::Internal(e.to_string()))?;
        let created_at: String = row.get(5).map_err(|e| WeftError::Internal(e.to_string()))?;
        let status = TrackerStatus::from_db(&status_str)?;
        out.push((tracker_id, slug, name, description, status, created_at));
    }
    Ok(out)
}

fn load_tracker_raw_by_slug(
    conn: &Connection,
    slug: &str,
) -> Result<(String, String, String, Option<String>, TrackerStatus, String), WeftError> {
    let mut stmt = conn
        .prepare(
            "SELECT tracker_id, slug, name, description, status, strftime(created_at, '%Y-%m-%dT%H:%M:%SZ')
             FROM trackers WHERE slug = ?",
        )
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let mut rows = stmt
        .query(duckdb::params![slug])
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let row = rows
        .next()
        .map_err(|e| WeftError::Internal(e.to_string()))?
        .ok_or_else(|| WeftError::NotFound(format!("Tracker '{slug}' not found")))?;

    let tracker_id: String = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
    let slug_db: String = row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?;
    let name: String = row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?;
    let description: Option<String> = row.get(3).ok().flatten();
    let status_str: String = row.get(4).map_err(|e| WeftError::Internal(e.to_string()))?;
    let created_at: String = row.get(5).map_err(|e| WeftError::Internal(e.to_string()))?;
    let status = TrackerStatus::from_db(&status_str)?;
    Ok((tracker_id, slug_db, name, description, status, created_at))
}

fn load_tracker_row_by_slug(
    conn: &Connection,
    slug: &str,
) -> Result<(String, String, String, Option<String>, String, String), WeftError> {
    let mut stmt = conn
        .prepare(
            "SELECT tracker_id, slug, name, description, status, \
             strftime(created_at, '%Y-%m-%dT%H:%M:%SZ') FROM trackers WHERE slug = ?",
        )
        .map_err(|e| WeftError::Internal(format!("Tracker lookup prepare failed: {e}")))?;
    let mut rows = stmt
        .query(duckdb::params![slug])
        .map_err(|e| WeftError::Internal(format!("Tracker lookup failed: {e}")))?;
    if let Some(row) = rows
        .next()
        .map_err(|e| WeftError::Internal(format!("Tracker read failed: {e}")))?
    {
        Ok((
            row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?,
            row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?,
            row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?,
            row.get(3).map_err(|e| WeftError::Internal(e.to_string()))?,
            row.get(4).map_err(|e| WeftError::Internal(e.to_string()))?,
            row.get(5).map_err(|e| WeftError::Internal(e.to_string()))?,
        ))
    } else {
        Err(WeftError::NotFound(format!("Tracker '{slug}' not found")))
    }
}

fn load_tracker_by_id(
    conn: &Connection,
    tracker_id: &str,
    view_sql: &str,
) -> Result<Tracker, WeftError> {
    let mut stmt = conn
        .prepare(
            "SELECT tracker_id, slug, name, description, status, strftime(created_at, '%Y-%m-%dT%H:%M:%SZ')
             FROM trackers WHERE tracker_id = ?",
        )
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let mut rows = stmt
        .query(duckdb::params![tracker_id])
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let row = rows
        .next()
        .map_err(|e| WeftError::Internal(e.to_string()))?
        .ok_or_else(|| WeftError::NotFound(format!("Tracker '{tracker_id}' not found")))?;

    let tid: String = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
    let slug: String = row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?;
    let name: String = row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?;
    let description: Option<String> = row.get(3).ok().flatten();
    let status_str: String = row.get(4).map_err(|e| WeftError::Internal(e.to_string()))?;
    let created_at: String = row.get(5).map_err(|e| WeftError::Internal(e.to_string()))?;
    let status = TrackerStatus::from_db(&status_str)?;
    let record_count = count_active_records(conn, &tid)?;

    Ok(Tracker {
        tracker_id: tid,
        slug,
        name,
        description,
        status,
        view_sql: view_sql.to_string(),
        record_count,
        created_at,
    })
}

fn count_active_records(conn: &Connection, tracker_id: &str) -> Result<i64, WeftError> {
    conn.query_row(
        "SELECT COUNT(*) FROM records WHERE tracker_id = ? AND deleted_at IS NULL",
        duckdb::params![tracker_id],
        |r| r.get(0),
    )
    .map_err(|e| WeftError::Internal(format!("Count records failed: {e}")))
}

fn load_fields_for_tracker(
    conn: &Connection,
    tracker_id: &str,
) -> Result<Vec<TrackerField>, WeftError> {
    let mut stmt = conn
        .prepare(
            "SELECT field_id, tracker_id, field_key, label, field_type, input_style, CAST(config_json AS VARCHAR), is_required, sort_order
             FROM tracker_fields
             WHERE tracker_id = ?
             ORDER BY sort_order ASC, field_key ASC",
        )
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let mut rows = stmt
        .query(duckdb::params![tracker_id])
        .map_err(|e| WeftError::Internal(e.to_string()))?;

    let mut out = Vec::new();
    while let Some(row) = rows.next().map_err(|e| WeftError::Internal(e.to_string()))? {
        let field_id: String = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
        let tid: String = row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?;
        let field_key: String = row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?;
        let label: String = row.get(3).map_err(|e| WeftError::Internal(e.to_string()))?;
        let ftype_str: String = row.get(4).map_err(|e| WeftError::Internal(e.to_string()))?;
        let istyle_str: String = row.get(5).map_err(|e| WeftError::Internal(e.to_string()))?;
        let cfg_str: String = row.get(6).map_err(|e| WeftError::Internal(e.to_string()))?;
        let is_required: bool = row.get(7).map_err(|e| WeftError::Internal(e.to_string()))?;
        let sort_order: i32 = row.get(8).map_err(|e| WeftError::Internal(e.to_string()))?;

        let field_type = FieldType::from_db(&ftype_str)?;
        let input_style = InputStyle::from_db(&istyle_str);
        let config: FieldConfig = serde_json::from_str(&cfg_str).unwrap_or_default();

        out.push(TrackerField {
            field_id,
            tracker_id: tid,
            field_key,
            label,
            field_type,
            input_style,
            config,
            is_required,
            sort_order,
        });
    }
    Ok(out)
}

fn load_presets_for_tracker(
    conn: &Connection,
    tracker_id: &str,
) -> Result<Vec<TrackerPreset>, WeftError> {
    let mut stmt = conn
        .prepare(
            "SELECT preset_id, tracker_id, label, CAST(default_values_json AS VARCHAR), hotkey
             FROM tracker_presets
             WHERE tracker_id = ?
             ORDER BY hotkey ASC NULLS LAST, label ASC",
        )
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let mut rows = stmt
        .query(duckdb::params![tracker_id])
        .map_err(|e| WeftError::Internal(e.to_string()))?;

    let mut out = Vec::new();
    while let Some(row) = rows.next().map_err(|e| WeftError::Internal(e.to_string()))? {
        let preset_id: String = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
        let tid: String = row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?;
        let label: String = row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?;
        let vals_str: String = row.get(3).map_err(|e| WeftError::Internal(e.to_string()))?;
        let hotkey: Option<String> = row.get(4).ok().flatten();
        let default_values: Map<String, Value> = serde_json::from_str(&vals_str).unwrap_or_default();
        out.push(TrackerPreset {
            preset_id,
            tracker_id: tid,
            label,
            default_values,
            hotkey,
        });
    }
    Ok(out)
}

fn load_record_by_id(conn: &Connection, record_id: &str) -> Result<TrackerRecord, WeftError> {
    let mut stmt = conn
        .prepare(
            "SELECT record_id, tracker_id, CAST(data_json AS VARCHAR), created_by,
                    strftime(created_at, '%Y-%m-%dT%H:%M:%SZ'),
                    strftime(updated_at, '%Y-%m-%dT%H:%M:%SZ'),
                    CASE WHEN deleted_at IS NULL THEN NULL ELSE strftime(deleted_at, '%Y-%m-%dT%H:%M:%SZ') END
             FROM records WHERE record_id = ?",
        )
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let mut rows = stmt
        .query(duckdb::params![record_id])
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let row = rows
        .next()
        .map_err(|e| WeftError::Internal(e.to_string()))?
        .ok_or_else(|| WeftError::NotFound(format!("Record '{record_id}' not found")))?;

    let rid: String = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
    let tid: String = row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?;
    let data_str: String = row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?;
    let created_by: String = row.get(3).map_err(|e| WeftError::Internal(e.to_string()))?;
    let created_at: String = row.get(4).map_err(|e| WeftError::Internal(e.to_string()))?;
    let updated_at: String = row.get(5).map_err(|e| WeftError::Internal(e.to_string()))?;
    let deleted_at: Option<String> = row.get(6).ok().flatten();
    let data: Map<String, Value> = serde_json::from_str(&data_str).unwrap_or_default();

    Ok(TrackerRecord {
        record_id: rid,
        tracker_id: tid,
        data,
        created_by,
        created_at,
        updated_at,
        deleted_at,
    })
}

fn load_entities_internal(
    conn: &Connection,
    entity_type: Option<&str>,
    q: Option<&str>,
    include_inactive: bool,
) -> Result<Vec<SharedEntity>, WeftError> {
    let mut stmt = conn
        .prepare(
            "SELECT entity_id, entity_type, display_name, CAST(meta_json AS VARCHAR), is_active
             FROM shared_entities
             ORDER BY entity_type ASC, display_name ASC",
        )
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let mut rows = stmt
        .query([])
        .map_err(|e| WeftError::Internal(e.to_string()))?;

    let type_filter = entity_type
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty());
    let q_filter = q
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty());

    let mut out = Vec::new();
    while let Some(row) = rows.next().map_err(|e| WeftError::Internal(e.to_string()))? {
        let entity_id: String = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
        let etype: String = row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?;
        let display_name: String = row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?;
        let meta_str: String = row.get(3).map_err(|e| WeftError::Internal(e.to_string()))?;
        let is_active: bool = row.get(4).map_err(|e| WeftError::Internal(e.to_string()))?;

        if !include_inactive && !is_active {
            continue;
        }
        if let Some(ref tf) = type_filter {
            if etype.to_ascii_lowercase() != *tf {
                continue;
            }
        }
        if let Some(ref qf) = q_filter {
            let hay = format!(
                "{} {} {}",
                entity_id.to_ascii_lowercase(),
                display_name.to_ascii_lowercase(),
                meta_str.to_ascii_lowercase()
            );
            if !hay.contains(qf) {
                continue;
            }
        }

        let meta: Map<String, Value> = serde_json::from_str(&meta_str).unwrap_or_default();
        out.push(SharedEntity {
            entity_id,
            entity_type: etype,
            display_name,
            meta,
            is_active,
        });
    }
    Ok(out)
}

fn load_entity_by_id(conn: &Connection, entity_id: &str) -> Result<SharedEntity, WeftError> {
    let mut stmt = conn
        .prepare(
            "SELECT entity_id, entity_type, display_name, CAST(meta_json AS VARCHAR), is_active
             FROM shared_entities WHERE entity_id = ?",
        )
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let mut rows = stmt
        .query(duckdb::params![entity_id])
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let row = rows
        .next()
        .map_err(|e| WeftError::Internal(e.to_string()))?
        .ok_or_else(|| WeftError::NotFound(format!("Shared entity '{entity_id}' not found")))?;

    let eid: String = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
    let etype: String = row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?;
    let display_name: String = row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?;
    let meta_str: String = row.get(3).map_err(|e| WeftError::Internal(e.to_string()))?;
    let is_active: bool = row.get(4).map_err(|e| WeftError::Internal(e.to_string()))?;
    let meta: Map<String, Value> = serde_json::from_str(&meta_str).unwrap_or_default();

    Ok(SharedEntity {
        entity_id: eid,
        entity_type: etype,
        display_name,
        meta,
        is_active,
    })
}

fn query_audit_entries(
    conn: &Connection,
    tracker_id: Option<&str>,
    record_id: Option<&str>,
    action: Option<&str>,
) -> Result<Vec<AuditLogEntry>, WeftError> {
    let mut stmt = conn
        .prepare(
            "SELECT a.audit_id, a.record_id, a.tracker_id, t.slug, t.name, a.action, a.changed_by,
                    CAST(a.diff_json AS VARCHAR), strftime(a.changed_at, '%Y-%m-%dT%H:%M:%SZ')
             FROM record_audit_log a
             LEFT JOIN trackers t ON a.tracker_id = t.tracker_id
             ORDER BY a.audit_id DESC",
        )
        .map_err(|e| WeftError::Internal(e.to_string()))?;
    let mut rows = stmt
        .query([])
        .map_err(|e| WeftError::Internal(e.to_string()))?;

    let tid_filter = tracker_id.map(str::trim).filter(|s| !s.is_empty());
    let rid_filter = record_id.map(str::trim).filter(|s| !s.is_empty());
    let act_filter = action
        .map(|s| s.trim().to_ascii_uppercase())
        .filter(|s| !s.is_empty());

    let mut out = Vec::new();
    while let Some(row) = rows.next().map_err(|e| WeftError::Internal(e.to_string()))? {
        let audit_id: u64 = row.get(0).map_err(|e| WeftError::Internal(e.to_string()))?;
        let rid: String = row.get(1).map_err(|e| WeftError::Internal(e.to_string()))?;
        let tid: String = row.get(2).map_err(|e| WeftError::Internal(e.to_string()))?;
        let tracker_slug: Option<String> = row.get(3).ok().flatten();
        let tracker_name: Option<String> = row.get(4).ok().flatten();
        let action_str: String = row.get(5).map_err(|e| WeftError::Internal(e.to_string()))?;
        let changed_by: String = row.get(6).map_err(|e| WeftError::Internal(e.to_string()))?;
        let diff_str: String = row.get(7).map_err(|e| WeftError::Internal(e.to_string()))?;
        let changed_at: String = row.get(8).map_err(|e| WeftError::Internal(e.to_string()))?;

        if let Some(tf) = tid_filter {
            if tid != tf && tracker_slug.as_deref() != Some(tf) {
                continue;
            }
        }
        if let Some(rf) = rid_filter {
            if rid != rf {
                continue;
            }
        }
        if let Some(ref af) = act_filter {
            if action_str.to_ascii_uppercase() != *af {
                continue;
            }
        }

        let action = AuditAction::from_db(&action_str)?;
        let diff: BTreeMap<String, AuditDiffEntry> =
            serde_json::from_str(&diff_str).unwrap_or_default();

        out.push(AuditLogEntry {
            audit_id,
            record_id: rid,
            tracker_id: tid,
            tracker_slug,
            tracker_name,
            action,
            changed_by,
            diff,
            changed_at,
        });
    }
    Ok(out)
}

fn value_ref_to_json(vref: ValueRef<'_>) -> Value {
    match vref {
        ValueRef::Null => Value::Null,
        ValueRef::Boolean(b) => Value::Bool(b),
        ValueRef::TinyInt(i) => Value::Number(i.into()),
        ValueRef::SmallInt(i) => Value::Number(i.into()),
        ValueRef::Int(i) => Value::Number(i.into()),
        ValueRef::BigInt(i) => Value::Number(i.into()),
        ValueRef::HugeInt(i) => match i64::try_from(i) {
            Ok(v) => Value::Number(v.into()),
            Err(_) => Value::String(i.to_string()),
        },
        ValueRef::UTinyInt(u) => Value::Number(u.into()),
        ValueRef::USmallInt(u) => Value::Number(u.into()),
        ValueRef::UInt(u) => Value::Number(u.into()),
        ValueRef::UBigInt(u) => Value::Number(u.into()),
        ValueRef::Float(f) => serde_json::Number::from_f64(f as f64)
            .map(Value::Number)
            .unwrap_or(Value::Null),
        ValueRef::Double(d) => serde_json::Number::from_f64(d)
            .map(Value::Number)
            .unwrap_or(Value::Null),
        ValueRef::Decimal(d) => Value::String(d.to_string()),
        ValueRef::Text(bytes) => Value::String(String::from_utf8_lossy(bytes).to_string()),
        ValueRef::Blob(bytes) => Value::String(format!("<blob {} bytes>", bytes.len())),
        ValueRef::Date32(days) => {
            if let Some(base) = NaiveDate::from_ymd_opt(1970, 1, 1) {
                let d = base + Duration::days(days as i64);
                Value::String(d.format("%Y-%m-%d").to_string())
            } else {
                Value::Number(days.into())
            }
        }
        ValueRef::Timestamp(unit, val) => {
            let dt = match unit {
                TimeUnit::Second => DateTime::from_timestamp(val, 0),
                TimeUnit::Millisecond => DateTime::from_timestamp_millis(val),
                TimeUnit::Microsecond => DateTime::from_timestamp_micros(val),
                TimeUnit::Nanosecond => {
                    let secs = val.div_euclid(1_000_000_000);
                    let nanos = val.rem_euclid(1_000_000_000) as u32;
                    DateTime::from_timestamp(secs, nanos)
                }
            };
            match dt {
                Some(d) => Value::String(d.format("%Y-%m-%dT%H:%M:%SZ").to_string()),
                None => Value::Number(val.into()),
            }
        }
        other => Value::String(format!("{:?}", other.to_owned())),
    }
}
