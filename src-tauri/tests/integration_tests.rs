use std::path::Path;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use base64::Engine as _;
use serde_json::{json, Map, Value};
use tempfile::TempDir;
use tower::ServiceExt;

use weft_lib::models::{
    AuditAction, CreateEntityRequest, CreateFieldInput, CreateRecordRequest, CreateTrackerRequest,
    FieldConfig, FieldType, ImportCommitRequest, ImportPreviewRequest, InputStyle, ListAuditQuery,
    ListRecordsQuery, RestoreRecordRequest, SelectOption, SelectTone, StatusMarker,
    UpdateEntityRequest, UpdateRecordRequest, WeftError,
};
use weft_lib::server::build_router;
use weft_lib::WeftEngine;

fn setup_engine() -> (TempDir, WeftEngine) {
    let tmp = TempDir::new().expect("create temp dir");
    let db_path = tmp.path().join("nested/weft/trackers.duckdb");
    let staging_dir = tmp.path().join("parallax-staging");
    let engine = WeftEngine::open(&db_path, &staging_dir, 8788).expect("open WeftEngine");
    engine
        .load_demo_workspace()
        .expect("load demo workspace for test fixture");
    (tmp, engine)
}

#[test]
fn test_blank_slate_boot_delete_lifecycle_and_backup_restore() {
    let tmp = TempDir::new().expect("create temp dir");
    let db_path = tmp.path().join("blank/trackers.duckdb");
    let staging_dir = tmp.path().join("staging");
    let engine = WeftEngine::open(&db_path, &staging_dir, 8790).expect("open blank WeftEngine");

    // Blank slate on first launch
    let blank_ws = engine.get_workspace().expect("blank workspace");
    assert_eq!(blank_ws.trackers.len(), 0);
    assert_eq!(blank_ws.entities.len(), 0);

    // Explicit demo load
    let demo_ws = engine.load_demo_workspace().expect("load demo workspace");
    assert_eq!(demo_ws.trackers.len(), 3);
    assert!(demo_ws.entities.len() >= 12);

    // Export portable .weft.json backup bundle
    let backup = engine.export_workspace_bundle().expect("export backup");
    assert_eq!(backup.schema, "weft.workspace.v1");
    assert_eq!(backup.trackers.len(), 3);
    assert_eq!(backup.records.len(), 18);

    // Delete field, tracker, and entity
    let after_field_del = engine
        .delete_field("device_rma_dispatch", "fault_notes")
        .expect("delete fault_notes field");
    assert!(!after_field_del.fields.iter().any(|f| f.field_key == "fault_notes"));

    let del_tracker = engine
        .delete_tracker("shift_handover_log")
        .expect("delete shift_handover_log tracker");
    assert!(del_tracker.ok);
    assert_eq!(engine.get_workspace().unwrap().trackers.len(), 2);

    let del_ent = engine
        .delete_entity("ent_staff_legacy")
        .expect("delete entity");
    assert!(del_ent.ok);

    // Reset workspace back to blank
    let reset_ws = engine.reset_workspace().expect("reset workspace");
    assert_eq!(reset_ws.trackers.len(), 0);
    assert_eq!(reset_ws.entities.len(), 0);

    // Restore from exported backup bundle
    let restored = engine
        .import_workspace_bundle(backup)
        .expect("restore backup");
    assert_eq!(restored.trackers_restored, 3);
    assert_eq!(restored.records_restored, 18);
    let restored_ws = engine.get_workspace().expect("post-restore workspace");
    assert_eq!(restored_ws.trackers.len(), 3);
    let q = engine
        .query_readonly("SELECT COUNT(*) FROM v_device_rma_dispatch")
        .expect("query restored view");
    assert_eq!(q.rows[0][0], json!(7));
}

#[test]
fn test_schema_init_and_realistic_seed() {
    let (_tmp, engine) = setup_engine();
    let ws = engine.get_workspace().expect("bootstrap workspace");

    assert_eq!(ws.trackers.len(), 3);
    let slugs: Vec<&str> = ws.trackers.iter().map(|t| t.slug.as_str()).collect();
    assert!(slugs.contains(&"device_rma_dispatch"));
    assert!(slugs.contains(&"shift_handover_log"));
    assert!(slugs.contains(&"lab_equipment_calibration"));

    let total_records: i64 = ws.trackers.iter().map(|t| t.record_count).sum();
    assert_eq!(total_records, 18);
    assert!(ws.entities.len() >= 12);

    // Presets with hotkeys exist
    let rma_tracker = ws
        .trackers
        .iter()
        .find(|t| t.slug == "device_rma_dispatch")
        .unwrap();
    let rma_presets = ws
        .presets_by_tracker
        .get(&rma_tracker.tracker_id)
        .unwrap();
    assert_eq!(rma_presets.len(), 3);
    assert!(rma_presets.iter().any(|p| p.hotkey.as_deref() == Some("1")));

    // Audit log seeded
    let audit = engine
        .list_audit(ListAuditQuery::default())
        .expect("list audit");
    assert_eq!(audit.total, 18);
    assert!(audit.entries.iter().all(|e| e.action == AuditAction::Create));
}

#[test]
fn test_views_multiple_entity_refs_inactive_preservation_and_dirty_try_cast() {
    let (_tmp, engine) = setup_engine();

    // 1. Multiple entity_ref aliases in v_shift_handover_log
    let shift_q = engine
        .query_readonly(
            "SELECT shift_date, outgoing_lead_name, incoming_lead_name, line_status FROM v_shift_handover_log ORDER BY shift_date ASC, created_at ASC",
        )
        .expect("query v_shift_handover_log");
    assert_eq!(shift_q.row_count, 6);
    assert_eq!(shift_q.columns, vec!["shift_date", "outgoing_lead_name", "incoming_lead_name", "line_status"]);
    assert_eq!(shift_q.rows[0][1], json!("Elena Vance"));
    assert_eq!(shift_q.rows[0][2], json!("Tobias Reed"));

    // 2. Inactive entity historical preservation (ent_staff_legacy = Arthur Pendelton, is_active = false)
    let rma_q = engine
        .query_readonly(
            "SELECT rma_code, assigned_tech, assigned_tech_name FROM v_device_rma_dispatch WHERE rma_code = 'RMA-2046'",
        )
        .expect("query historical inactive entity row");
    assert_eq!(rma_q.row_count, 1);
    assert_eq!(rma_q.rows[0][1], json!("ent_staff_legacy"));
    assert_eq!(rma_q.rows[0][2], json!("Arthur Pendelton"));

    // Deactivate Elena Vance and verify view still shows her name on historical records
    engine
        .update_entity(
            "ent_staff_elena",
            UpdateEntityRequest {
                display_name: None,
                entity_type: None,
                meta: None,
                is_active: Some(false),
            },
        )
        .expect("deactivate entity");
    let after_deact = engine
        .query_readonly(
            "SELECT rma_code, assigned_tech_name FROM v_device_rma_dispatch WHERE rma_code = 'RMA-2041'",
        )
        .expect("query after deactivation");
    assert_eq!(after_deact.rows[0][1], json!("Elena Vance"));

    // 3. TRY_CAST resilience on dirty data injected directly into records
    let tmp2 = TempDir::new().unwrap();
    let db_path = tmp2.path().join("dirty.duckdb");
    let stg = tmp2.path().join("stg");
    let eng2 = WeftEngine::open(&db_path, &stg, 8789).unwrap();
    let created = eng2
        .create_tracker(CreateTrackerRequest {
            name: "Dirty Resilience".to_string(),
            slug: Some("dirty_resilience".to_string()),
            description: None,
            status: None,
            fields: vec![
                CreateFieldInput {
                    field_key: "qty".to_string(),
                    label: "Qty".to_string(),
                    field_type: FieldType::Number,
                    input_style: InputStyle::Auto,
                    config: FieldConfig::default(),
                    is_required: false,
                    sort_order: Some(0),
                },
                CreateFieldInput {
                    field_key: "due_date".to_string(),
                    label: "Due Date".to_string(),
                    field_type: FieldType::Date,
                    input_style: InputStyle::Auto,
                    config: FieldConfig::default(),
                    is_required: false,
                    sort_order: Some(1),
                },
                CreateFieldInput {
                    field_key: "ok".to_string(),
                    label: "OK".to_string(),
                    field_type: FieldType::Boolean,
                    input_style: InputStyle::Checkbox,
                    config: FieldConfig::default(),
                    is_required: false,
                    sort_order: Some(2),
                },
            ],
            presets: None,
        })
        .unwrap();

    // Inject dirty uncastable data directly via DuckDB Connection
    {
        let raw_conn = duckdb::Connection::open(&db_path);
        // Note: WeftEngine already holds a lockless/open handle, so let's test via query after inserting on a separate conn?
        // Actually DuckDB file lock prevents opening a second write connection to the same file concurrently.
        // Instead let's drop eng2, insert dirty row via duckdb::Connection, reopen eng2, and query v_dirty_resilience!
        drop(raw_conn);
    }
    let tid = created.tracker.tracker_id;
    drop(eng2);
    {
        let raw_conn = duckdb::Connection::open(&db_path).unwrap();
        raw_conn
            .execute(
                "INSERT INTO records (record_id, tracker_id, data_json, created_by) VALUES ('rec_dirty', ?, '{\"qty\":\"not_a_number\",\"due_date\":\"31-99-2026\",\"ok\":\"maybe\"}', 'raw')",
                duckdb::params![tid],
            )
            .unwrap();
    }
    let eng2_reopened = WeftEngine::open(&db_path, &stg, 8789).unwrap();
    let dirty_q = eng2_reopened
        .query_readonly("SELECT qty, due_date, ok FROM v_dirty_resilience")
        .expect("TRY_CAST view should not error on dirty data");
    assert_eq!(dirty_q.row_count, 1);
    assert_eq!(dirty_q.rows[0], vec![Value::Null, Value::Null, Value::Null]);
}

#[test]
fn test_validation_audit_diffing_soft_delete_and_restore() {
    let (_tmp, engine) = setup_engine();

    // Reject missing required field
    let mut bad = Map::new();
    bad.insert("rma_code".to_string(), json!("RMA-9999"));
    assert!(matches!(
        engine.create_record(
            "device_rma_dispatch",
            CreateRecordRequest {
                data: bad,
                created_by: "qa".to_string()
            }
        ),
        Err(WeftError::BadRequest(_))
    ));

    // Reject regex pattern mismatch
    let mut bad_pat = Map::new();
    bad_pat.insert("rma_code".to_string(), json!("BAD-CODE"));
    bad_pat.insert("device".to_string(), json!("ent_dev_lidar_01"));
    bad_pat.insert("partner".to_string(), json!("ent_partner_nordic"));
    bad_pat.insert("severity".to_string(), json!("low"));
    bad_pat.insert("rma_status".to_string(), json!("intake"));
    bad_pat.insert("received_date".to_string(), json!("2026-12-24"));
    assert!(matches!(
        engine.create_record(
            "device_rma_dispatch",
            CreateRecordRequest {
                data: bad_pat,
                created_by: "qa".to_string()
            }
        ),
        Err(WeftError::BadRequest(_))
    ));

    // Reject duplicate unique rma_code (RMA-2041 already exists)
    let mut dup = Map::new();
    dup.insert("rma_code".to_string(), json!("RMA-2041"));
    dup.insert("device".to_string(), json!("ent_dev_lidar_01"));
    dup.insert("partner".to_string(), json!("ent_partner_nordic"));
    dup.insert("severity".to_string(), json!("low"));
    dup.insert("rma_status".to_string(), json!("intake"));
    dup.insert("received_date".to_string(), json!("2026-12-24"));
    assert!(matches!(
        engine.create_record(
            "device_rma_dispatch",
            CreateRecordRequest {
                data: dup,
                created_by: "qa".to_string()
            }
        ),
        Err(WeftError::Conflict(_))
    ));

    // Create valid record
    let mut good = Map::new();
    good.insert("rma_code".to_string(), json!("RMA-3001"));
    good.insert("device".to_string(), json!("ent_dev_lidar_01"));
    good.insert("partner".to_string(), json!("ent_partner_nordic"));
    good.insert("severity".to_string(), json!("medium"));
    good.insert("rma_status".to_string(), json!("intake"));
    good.insert("repair_cost_usd".to_string(), json!(150.0));
    good.insert("received_date".to_string(), json!("2026-12-24"));
    let created = engine
        .create_record(
            "device_rma_dispatch",
            CreateRecordRequest {
                data: good,
                created_by: "qa_tester".to_string(),
            },
        )
        .expect("create valid record");

    // Update record and verify field-level diff
    let mut patch = Map::new();
    patch.insert("rma_status".to_string(), json!("repaired"));
    patch.insert("repair_cost_usd".to_string(), json!(275.5));
    let updated = engine
        .update_record(
            &created.record_id,
            UpdateRecordRequest {
                data: patch,
                changed_by: "qa_editor".to_string(),
            },
        )
        .expect("update record");
    assert_eq!(updated.data.get("rma_status"), Some(&json!("repaired")));

    let audit = engine
        .list_audit(ListAuditQuery {
            record_id: Some(created.record_id.clone()),
            ..Default::default()
        })
        .expect("list record audit");
    assert_eq!(audit.entries.len(), 2);
    assert_eq!(audit.entries[0].action, AuditAction::Update);
    assert_eq!(audit.entries[0].diff.len(), 2);
    assert_eq!(audit.entries[0].diff["rma_status"].old, json!("intake"));
    assert_eq!(audit.entries[0].diff["rma_status"].new, json!("repaired"));

    // Soft-delete hides record from v_device_rma_dispatch and default list_records
    engine
        .delete_record(&created.record_id, "qa_deleter")
        .expect("soft delete");
    let view_check = engine
        .query_readonly("SELECT * FROM v_device_rma_dispatch WHERE rma_code = 'RMA-3001'")
        .unwrap();
    assert_eq!(view_check.row_count, 0);

    let list_with_del = engine
        .list_records(
            "device_rma_dispatch",
            ListRecordsQuery {
                include_deleted: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
    assert!(list_with_del
        .records
        .iter()
        .any(|r| r.record_id == created.record_id && r.deleted_at.is_some()));

    // Restore makes record visible again
    let restored = engine
        .restore_record(
            &created.record_id,
            RestoreRecordRequest {
                changed_by: "qa_restorer".to_string(),
            },
        )
        .expect("restore record");
    assert!(restored.deleted_at.is_none());

    let view_check_after = engine
        .query_readonly("SELECT rma_code FROM v_device_rma_dispatch WHERE rma_code = 'RMA-3001'")
        .unwrap();
    assert_eq!(view_check_after.row_count, 1);
}

#[test]
fn test_sql_guardrail_and_parquet_staging() {
    let (_tmp, engine) = setup_engine();

    let blocked = [
        "DROP TABLE trackers",
        "COPY v_device_rma_dispatch TO '/tmp/leak.parquet'",
        "PRAGMA database_list",
        "SELECT * FROM read_csv('/etc/passwd')",
        "SELECT * FROM read_csv_auto('/etc/passwd')",
        "SELECT * FROM read_parquet('/tmp/a.parquet')",
        "SELECT * FROM read_json('/tmp/a.json')",
        "SELECT * FROM read_text('/etc/hosts')",
        "SELECT * FROM read_blob('/etc/hosts')",
        "SELECT * FROM glob('*')",
        "SELECT http_get('http://127.0.0.1:8788/api/health')",
        "SELECT 1; DROP TABLE trackers",
        "/* hide */ SELECT 1",
        "SELECT 1 -- comment",
        "ATTACH '/tmp/x.db' AS x",
        "EXPORT DATABASE '/tmp/exp'",
    ];

    for bad_sql in blocked {
        assert!(
            engine.query_readonly(bad_sql).is_err(),
            "Expected guardrail to block: {bad_sql}"
        );
        assert!(
            engine.stage_parallax_dataset(bad_sql, "blocked").is_err(),
            "Expected stage_parallax to block: {bad_sql}"
        );
    }

    // Valid stage_parallax_dataset
    let staged = engine
        .stage_parallax_dataset(
            "SELECT rma_code, severity, repair_cost_usd, device_name FROM v_device_rma_dispatch ORDER BY rma_code",
            "RMA Summary / 2026!",
        )
        .expect("stage parquet");
    assert_eq!(staged.row_count, 7);
    assert!(staged.size_bytes > 0);
    assert!(Path::new(&staged.path).exists());
    assert!(staged.path.ends_with(".parquet"));
}

#[test]
fn test_csv_and_xlsx_preview_and_import() {
    let (_tmp, engine) = setup_engine();

    // CSV with entity matching ("Elena Vance", "LidarRig-X4 #001"), numbers, booleans, dates, select
    let csv_data = "\
Ticket ID,Technician,Unit,Priority,Score,Passed,Logged Date
TKT-101,Elena Vance,LidarRig-X4 #001,high,98.5,true,2026-12-20
TKT-102,Marcus Chen,LidarRig-X4 #002,low,87.0,false,2026-12-21
TKT-103,Elena Vance,SpecSense-Pro #009,high,91.2,true,2026-12-22
TKT-104,Priya Nair,ThermoProbe-M2 #004,medium,94.0,true,2026-12-23
";
    let b64 = base64::engine::general_purpose::STANDARD.encode(csv_data.as_bytes());
    let preview = engine
        .import_preview(ImportPreviewRequest {
            filename: "bench_tickets.csv".to_string(),
            content_base64: b64.clone(),
        })
        .expect("csv preview");

    assert_eq!(preview.total_rows, 4);
    assert_eq!(preview.suggested_slug, "bench_tickets");
    let tech_field = preview
        .detected_fields
        .iter()
        .find(|f| f.field_key == "technician")
        .unwrap();
    assert_eq!(tech_field.field_type, FieldType::EntityRef);
    assert_eq!(tech_field.config.entity_type.as_deref(), Some("staff"));

    let score_field = preview
        .detected_fields
        .iter()
        .find(|f| f.field_key == "score")
        .unwrap();
    assert_eq!(score_field.field_type, FieldType::Number);

    let passed_field = preview
        .detected_fields
        .iter()
        .find(|f| f.field_key == "passed")
        .unwrap();
    assert_eq!(passed_field.field_type, FieldType::Boolean);

    let priority_field = preview
        .detected_fields
        .iter()
        .find(|f| f.field_key == "priority")
        .unwrap();
    assert_eq!(priority_field.field_type, FieldType::Select);

    // Commit via rows
    let commit_fields: Vec<CreateFieldInput> = preview
        .detected_fields
        .iter()
        .map(|d| CreateFieldInput {
            field_key: d.field_key.clone(),
            label: d.label.clone(),
            field_type: d.field_type,
            input_style: d.input_style,
            config: d.config.clone(),
            is_required: d.is_required,
            sort_order: Some(d.sort_order),
        })
        .collect();

    let committed = engine
        .import_commit(ImportCommitRequest {
            name: "Bench Tickets".to_string(),
            slug: Some("bench_tickets".to_string()),
            description: Some("Imported from CSV".to_string()),
            fields: commit_fields,
            rows: preview.sample_rows,
            filename: None,
            content_base64: None,
            existing_tracker_slug: None,
            created_by: "qa_importer".to_string(),
        })
        .expect("csv commit");
    assert_eq!(committed.imported_count, 4);

    let view_res = engine
        .query_readonly("SELECT ticket_id, technician_name, unit_name, score FROM v_bench_tickets ORDER BY ticket_id")
        .expect("query imported csv view");
    assert_eq!(view_res.row_count, 4);
    assert_eq!(view_res.rows[0][1], json!("Elena Vance"));
    assert_eq!(view_res.rows[0][2], json!("LidarRig-X4 #001"));

    // Now test .xlsx parsing using a minimal valid XLSX (uncompressed ZIP archive)
    let xlsx_bytes = build_minimal_xlsx();
    let xlsx_b64 = base64::engine::general_purpose::STANDARD.encode(&xlsx_bytes);
    let xlsx_preview = engine
        .import_preview(ImportPreviewRequest {
            filename: "excel_inspections.xlsx".to_string(),
            content_base64: xlsx_b64.clone(),
        })
        .expect("xlsx preview");
    assert_eq!(xlsx_preview.total_rows, 2);
    assert_eq!(xlsx_preview.detected_fields.len(), 3);
    assert_eq!(xlsx_preview.detected_fields[0].field_key, "batch");
    assert_eq!(xlsx_preview.detected_fields[1].field_type, FieldType::Number);
}

#[tokio::test]
async fn test_http_rest_and_mcp_streamable_endpoints() {
    let (tmp, engine) = setup_engine();
    let app = build_router(engine.clone());

    // 1. GET /api/health
    let resp = app
        .clone()
        .oneshot(Request::builder().uri("/api/health").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body_bytes = axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    let health: Value = serde_json::from_slice(&body_bytes).unwrap();
    assert_eq!(health["mcpConnected"], json!(false));

    // 2. MCP initialize
    let init_req = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2025-03-26",
            "capabilities": {},
            "clientInfo": { "name": "qa-client", "version": "1.0" }
        }
    });
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/mcp")
                .header("content-type", "application/json")
                .body(Body::from(init_req.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let init_json: Value =
        serde_json::from_slice(&axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap())
            .unwrap();
    assert_eq!(init_json["result"]["serverInfo"]["name"], json!("weft-mcp"));

    // 3. MCP tools/list -> 19 tools
    let list_req = json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {} });
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/mcp")
                .header("content-type", "application/json")
                .body(Body::from(list_req.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let list_json: Value =
        serde_json::from_slice(&axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap())
            .unwrap();
    assert_eq!(list_json["result"]["tools"].as_array().unwrap().len(), 19);

    // 4. MCP tools/call -> create_tracker + update_tracker_schema + ingest_spreadsheet_to_tracker + query_tracker_views
    let create_call = json!({
        "jsonrpc": "2.0",
        "id": 3,
        "method": "tools/call",
        "params": {
            "name": "create_tracker",
            "arguments": {
                "name": "Thermal Chamber Runs",
                "description": "Created by MCP agent",
                "fields": [
                    {
                        "fieldKey": "run_id",
                        "label": "Run ID",
                        "fieldType": "text",
                        "isRequired": true,
                        "config": { "unique": true }
                    },
                    {
                        "fieldKey": "status",
                        "label": "Status",
                        "fieldType": "select",
                        "inputStyle": "radio_pills",
                        "isRequired": true,
                        "config": {
                            "options": [
                                { "value": "queued", "label": "Queued", "tone": "neutral", "marker": "square" }
                            ]
                        }
                    }
                ]
            }
        }
    });
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/mcp")
                .header("content-type", "application/json")
                .body(Body::from(create_call.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let call_json: Value =
        serde_json::from_slice(&axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap())
            .unwrap();
    assert_eq!(call_json["result"]["isError"], json!(false));

    // Update schema via MCP
    let update_call = json!({
        "jsonrpc": "2.0",
        "id": 4,
        "method": "tools/call",
        "params": {
            "name": "update_tracker_schema",
            "arguments": {
                "slug": "thermal_chamber_runs",
                "changes": {
                    "addFields": [
                        { "fieldKey": "peak_temp_c", "label": "Peak Temp (C)", "fieldType": "number" }
                    ],
                    "addOptions": {
                        "status": [
                            { "value": "complete", "label": "Complete", "tone": "positive", "marker": "circle" }
                        ]
                    }
                }
            }
        }
    });
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/mcp")
                .header("content-type", "application/json")
                .body(Body::from(update_call.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let upd_json: Value =
        serde_json::from_slice(&axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap())
            .unwrap();
    assert_eq!(upd_json["result"]["isError"], json!(false));

    // Ingest spreadsheet via MCP
    let csv_file = tmp.path().join("mcp_ingest.csv");
    std::fs::write(&csv_file, "Asset,Owner,TempC\nChiller-1,Elena Vance,22.4\nChiller-2,Marcus Chen,24.1\n").unwrap();
    let ingest_call = json!({
        "jsonrpc": "2.0",
        "id": 5,
        "method": "tools/call",
        "params": {
            "name": "ingest_spreadsheet_to_tracker",
            "arguments": {
                "path": csv_file.to_string_lossy()
            }
        }
    });
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/mcp")
                .header("content-type", "application/json")
                .body(Body::from(ingest_call.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let ing_json: Value =
        serde_json::from_slice(&axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap())
            .unwrap();
    assert_eq!(ing_json["result"]["isError"], json!(false));

    // Create record & entity via MCP, then list records and export CSV
    let create_rec_call = json!({
        "jsonrpc": "2.0",
        "id": 6,
        "method": "tools/call",
        "params": {
            "name": "create_record",
            "arguments": {
                "slug": "thermal_chamber_runs",
                "data": { "run_id": "TC-001", "status": "complete", "peak_temp_c": 85.5 }
            }
        }
    });
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/mcp")
                .header("content-type", "application/json")
                .body(Body::from(create_rec_call.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let cr_json: Value =
        serde_json::from_slice(&axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap())
            .unwrap();
    assert_eq!(cr_json["result"]["isError"], json!(false));

    let create_ent_call = json!({
        "jsonrpc": "2.0",
        "id": 7,
        "method": "tools/call",
        "params": {
            "name": "create_entity",
            "arguments": {
                "entityType": "device",
                "displayName": "Thermal Chamber B"
            }
        }
    });
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/mcp")
                .header("content-type", "application/json")
                .body(Body::from(create_ent_call.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let ce_json: Value =
        serde_json::from_slice(&axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap())
            .unwrap();
    assert_eq!(ce_json["result"]["isError"], json!(false));

    // Check /api/mcp/logs & /api/entities/:id/timeline & /api/trackers/:slug/export
    let logs_resp = app
        .clone()
        .oneshot(Request::builder().uri("/api/mcp/logs").body(Body::empty()).unwrap())
        .await
        .unwrap();
    let logs_json: Value = serde_json::from_slice(
        &axum::body::to_bytes(logs_resp.into_body(), usize::MAX)
            .await
            .unwrap(),
    )
    .unwrap();
    assert_eq!(logs_json.as_array().unwrap().len(), 5);

    let tl_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/entities/ent_staff_elena/timeline")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(tl_resp.status(), StatusCode::OK);
    let tl_json: Value = serde_json::from_slice(
        &axum::body::to_bytes(tl_resp.into_body(), usize::MAX)
            .await
            .unwrap(),
    )
    .unwrap();
    assert!(tl_json["records"].as_array().unwrap().len() >= 5);

    let exp_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/trackers/device_rma_dispatch/export?format=csv")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(exp_resp.status(), StatusCode::OK);
    let exp_json: Value = serde_json::from_slice(
        &axum::body::to_bytes(exp_resp.into_body(), usize::MAX)
            .await
            .unwrap(),
    )
    .unwrap();
    assert_eq!(exp_json["filename"], json!("device_rma_dispatch.csv"));
    assert!(exp_json["csv"].as_str().unwrap().contains("RMA-2041"));

    // Create entity via REST
    let ent_resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/entities")
                .header("content-type", "application/json")
                .body(Body::from(
                    serde_json::to_string(&CreateEntityRequest {
                        entity_type: "device".to_string(),
                        display_name: "Oscilloscope-Z8".to_string(),
                        meta: Map::new(),
                        is_active: Some(true),
                    })
                    .unwrap(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ent_resp.status(), StatusCode::CREATED);
    let _ = SelectOption {
        value: "ok".to_string(),
        label: "OK".to_string(),
        tone: Some(SelectTone::Positive),
        marker: Some(StatusMarker::Circle),
    };
}

/// Constructs a minimal valid uncompressed `.xlsx` workbook in memory for calamine testing.
fn build_minimal_xlsx() -> Vec<u8> {
    let content_types = br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
</Types>"#;

    let rels = br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>"#;

    let workbook = br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Inspections" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>"#;

    let wb_rels = br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>"#;

    let shared_strings = br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="6" uniqueCount="6">
  <si><t>Batch</t></si>
  <si><t>Voltage</t></si>
  <si><t>Verified</t></si>
  <si><t>B-100</t></si>
  <si><t>B-101</t></si>
  <si><t>true</t></si>
</sst>"#;

    let sheet1 = br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">
      <c r="A1" t="s"><v>0</v></c>
      <c r="B1" t="s"><v>1</v></c>
      <c r="C1" t="s"><v>2</v></c>
    </row>
    <row r="2">
      <c r="A2" t="s"><v>3</v></c>
      <c r="B2"><v>12.5</v></c>
      <c r="C2" t="b"><v>1</v></c>
    </row>
    <row r="3">
      <c r="A3" t="s"><v>4</v></c>
      <c r="B3"><v>13.1</v></c>
      <c r="C3" t="b"><v>0</v></c>
    </row>
  </sheetData>
</worksheet>"#;

    build_store_zip(&[
        ("[Content_Types].xml", content_types),
        ("_rels/.rels", rels),
        ("xl/workbook.xml", workbook),
        ("xl/_rels/workbook.xml.rels", wb_rels),
        ("xl/sharedStrings.xml", shared_strings),
        ("xl/worksheets/sheet1.xml", sheet1),
    ])
}

fn build_store_zip(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut central = Vec::new();

    for (name, data) in files {
        let offset = out.len() as u32;
        let crc = crc32(data);
        let size = data.len() as u32;
        let name_bytes = name.as_bytes();
        let name_len = name_bytes.len() as u16;

        // Local file header
        out.extend_from_slice(&0x04034b50u32.to_le_bytes());
        out.extend_from_slice(&20u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes()); // STORE
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&crc.to_le_bytes());
        out.extend_from_slice(&size.to_le_bytes());
        out.extend_from_slice(&size.to_le_bytes());
        out.extend_from_slice(&name_len.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(name_bytes);
        out.extend_from_slice(data);

        // Central directory header
        central.extend_from_slice(&0x02014b50u32.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&crc.to_le_bytes());
        central.extend_from_slice(&size.to_le_bytes());
        central.extend_from_slice(&size.to_le_bytes());
        central.extend_from_slice(&name_len.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u32.to_le_bytes());
        central.extend_from_slice(&offset.to_le_bytes());
        central.extend_from_slice(name_bytes);
    }

    let cd_offset = out.len() as u32;
    let cd_size = central.len() as u32;
    let count = files.len() as u16;
    out.extend_from_slice(&central);

    // End of central directory
    out.extend_from_slice(&0x06054b50u32.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&cd_size.to_le_bytes());
    out.extend_from_slice(&cd_offset.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &b in data {
        crc ^= b as u32;
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
        }
    }
    !crc
}
