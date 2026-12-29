use serde_json::{Map, Value};
use tauri::State;

use crate::db::WeftEngine;
use crate::models::{
    AuditListResponse, CreateEntityRequest, CreateFieldInput, CreatePresetInput,
    CreateRecordRequest, CreateTrackerRequest, DeleteEntityResponse, DeleteRecordResponse,
    DeleteTrackerResponse, EntityTimelineResponse, ExportCsvResponse, ImportCommitRequest,
    ImportCommitResponse, ImportPreviewRequest, ImportPreviewResponse, ListAuditQuery,
    ListEntitiesQuery, ListRecordsQuery, McpActivityLog, QueryReadonlyResponse,
    RecordsListResponse, RestoreRecordRequest, ServerInfo, SharedEntity, StageParallaxResponse,
    TrackerMutationResponse, TrackerRecord, TrackerStatus, UpdateEntityRequest, UpdateFieldInput,
    UpdateRecordRequest, UpdateTrackerRequest, WorkspaceBackupBundle, WorkspaceBootstrap,
    WorkspaceRestoreResponse,
};

#[tauri::command]
pub fn weft_get_server_info(engine: State<'_, WeftEngine>) -> Result<ServerInfo, String> {
    Ok(engine.get_server_info())
}

#[tauri::command]
pub fn weft_get_workspace(engine: State<'_, WeftEngine>) -> Result<WorkspaceBootstrap, String> {
    engine.get_workspace().map_err(Into::into)
}

#[tauri::command]
pub fn weft_load_demo_workspace(engine: State<'_, WeftEngine>) -> Result<WorkspaceBootstrap, String> {
    engine.load_demo_workspace().map_err(Into::into)
}

#[tauri::command]
pub fn weft_reset_workspace(engine: State<'_, WeftEngine>) -> Result<WorkspaceBootstrap, String> {
    engine.reset_workspace().map_err(Into::into)
}

#[tauri::command]
pub fn weft_export_workspace_bundle(
    engine: State<'_, WeftEngine>,
) -> Result<WorkspaceBackupBundle, String> {
    engine.export_workspace_bundle().map_err(Into::into)
}

#[tauri::command]
pub fn weft_import_workspace_bundle(
    engine: State<'_, WeftEngine>,
    bundle: WorkspaceBackupBundle,
) -> Result<WorkspaceRestoreResponse, String> {
    engine.import_workspace_bundle(bundle).map_err(Into::into)
}

#[tauri::command]
pub fn weft_delete_tracker(
    engine: State<'_, WeftEngine>,
    slug: String,
) -> Result<DeleteTrackerResponse, String> {
    engine.delete_tracker(&slug).map_err(Into::into)
}

#[tauri::command]
pub fn weft_delete_field(
    engine: State<'_, WeftEngine>,
    slug: String,
    field_key: String,
) -> Result<TrackerMutationResponse, String> {
    engine.delete_field(&slug, &field_key).map_err(Into::into)
}

#[tauri::command]
pub fn weft_delete_entity(
    engine: State<'_, WeftEngine>,
    entity_id: String,
) -> Result<DeleteEntityResponse, String> {
    engine.delete_entity(&entity_id).map_err(Into::into)
}

#[tauri::command]
pub fn weft_create_tracker(
    engine: State<'_, WeftEngine>,
    name: String,
    slug: Option<String>,
    description: Option<String>,
    status: Option<TrackerStatus>,
    fields: Vec<CreateFieldInput>,
    presets: Option<Vec<CreatePresetInput>>,
) -> Result<TrackerMutationResponse, String> {
    engine
        .create_tracker(CreateTrackerRequest {
            name,
            slug,
            description,
            status,
            fields,
            presets,
        })
        .map_err(Into::into)
}

#[tauri::command]
pub fn weft_update_tracker(
    engine: State<'_, WeftEngine>,
    slug: String,
    name: Option<String>,
    description: Option<String>,
    status: Option<TrackerStatus>,
    add_fields: Option<Vec<CreateFieldInput>>,
    update_fields: Option<Vec<UpdateFieldInput>>,
    presets: Option<Vec<CreatePresetInput>>,
) -> Result<TrackerMutationResponse, String> {
    engine
        .update_tracker(
            &slug,
            UpdateTrackerRequest {
                name,
                description,
                status,
                add_fields,
                update_fields,
                presets,
                add_presets: None,
            },
        )
        .map_err(Into::into)
}

#[tauri::command]
pub fn weft_list_records(
    engine: State<'_, WeftEngine>,
    slug: String,
    q: Option<String>,
    limit: Option<usize>,
    offset: Option<usize>,
    include_deleted: Option<bool>,
) -> Result<RecordsListResponse, String> {
    engine
        .list_records(
            &slug,
            ListRecordsQuery {
                q,
                limit,
                offset,
                include_deleted,
            },
        )
        .map_err(Into::into)
}

#[tauri::command]
pub fn weft_create_record(
    engine: State<'_, WeftEngine>,
    slug: String,
    data: Map<String, Value>,
    created_by: Option<String>,
) -> Result<TrackerRecord, String> {
    engine
        .create_record(
            &slug,
            CreateRecordRequest {
                data,
                created_by: created_by.unwrap_or_else(|| "operator".to_string()),
            },
        )
        .map_err(Into::into)
}

#[tauri::command]
pub fn weft_update_record(
    engine: State<'_, WeftEngine>,
    record_id: String,
    data: Map<String, Value>,
    changed_by: Option<String>,
) -> Result<TrackerRecord, String> {
    engine
        .update_record(
            &record_id,
            UpdateRecordRequest {
                data,
                changed_by: changed_by.unwrap_or_else(|| "operator".to_string()),
            },
        )
        .map_err(Into::into)
}

#[tauri::command]
pub fn weft_delete_record(
    engine: State<'_, WeftEngine>,
    record_id: String,
    changed_by: Option<String>,
) -> Result<DeleteRecordResponse, String> {
    engine
        .delete_record(
            &record_id,
            changed_by.as_deref().unwrap_or("operator"),
        )
        .map_err(Into::into)
}

#[tauri::command]
pub fn weft_restore_record(
    engine: State<'_, WeftEngine>,
    record_id: String,
    changed_by: Option<String>,
) -> Result<TrackerRecord, String> {
    engine
        .restore_record(
            &record_id,
            RestoreRecordRequest {
                changed_by: changed_by.unwrap_or_else(|| "operator".to_string()),
            },
        )
        .map_err(Into::into)
}

#[tauri::command]
pub fn weft_list_entities(
    engine: State<'_, WeftEngine>,
    entity_type: Option<String>,
    q: Option<String>,
    include_inactive: Option<bool>,
) -> Result<Vec<SharedEntity>, String> {
    engine
        .list_entities(ListEntitiesQuery {
            entity_type,
            q,
            include_inactive,
        })
        .map_err(Into::into)
}

#[tauri::command]
pub fn weft_create_entity(
    engine: State<'_, WeftEngine>,
    entity_type: String,
    display_name: String,
    meta: Option<Map<String, Value>>,
    is_active: Option<bool>,
) -> Result<SharedEntity, String> {
    engine
        .create_entity(CreateEntityRequest {
            entity_type,
            display_name,
            meta: meta.unwrap_or_default(),
            is_active,
        })
        .map_err(Into::into)
}

#[tauri::command]
pub fn weft_update_entity(
    engine: State<'_, WeftEngine>,
    entity_id: String,
    display_name: Option<String>,
    entity_type: Option<String>,
    meta: Option<Map<String, Value>>,
    is_active: Option<bool>,
) -> Result<SharedEntity, String> {
    engine
        .update_entity(
            &entity_id,
            UpdateEntityRequest {
                display_name,
                entity_type,
                meta,
                is_active,
            },
        )
        .map_err(Into::into)
}

#[tauri::command]
pub fn weft_get_entity_timeline(
    engine: State<'_, WeftEngine>,
    entity_id: String,
) -> Result<EntityTimelineResponse, String> {
    engine.get_entity_timeline(&entity_id).map_err(Into::into)
}

#[tauri::command]
pub fn weft_list_audit(
    engine: State<'_, WeftEngine>,
    tracker_id: Option<String>,
    record_id: Option<String>,
    action: Option<String>,
    limit: Option<usize>,
    offset: Option<usize>,
) -> Result<AuditListResponse, String> {
    engine
        .list_audit(ListAuditQuery {
            tracker_id,
            record_id,
            action,
            limit,
            offset,
        })
        .map_err(Into::into)
}

#[tauri::command]
pub fn weft_get_mcp_logs(engine: State<'_, WeftEngine>) -> Result<Vec<McpActivityLog>, String> {
    Ok(engine.get_mcp_logs())
}

#[tauri::command]
pub fn weft_query_readonly(
    engine: State<'_, WeftEngine>,
    sql: String,
) -> Result<QueryReadonlyResponse, String> {
    engine.query_readonly(&sql).map_err(Into::into)
}

#[tauri::command]
pub fn weft_stage_parallax(
    engine: State<'_, WeftEngine>,
    sql: String,
    name: String,
) -> Result<StageParallaxResponse, String> {
    engine.stage_parallax_dataset(&sql, &name).map_err(Into::into)
}

#[tauri::command]
pub fn weft_import_preview(
    engine: State<'_, WeftEngine>,
    filename: String,
    content_base64: String,
) -> Result<ImportPreviewResponse, String> {
    engine
        .import_preview(ImportPreviewRequest {
            filename,
            content_base64,
        })
        .map_err(Into::into)
}

#[tauri::command]
pub fn weft_import_commit(
    engine: State<'_, WeftEngine>,
    name: String,
    slug: Option<String>,
    description: Option<String>,
    fields: Vec<CreateFieldInput>,
    rows: Option<Vec<Map<String, Value>>>,
    filename: Option<String>,
    content_base64: Option<String>,
    existing_tracker_slug: Option<String>,
    created_by: Option<String>,
) -> Result<ImportCommitResponse, String> {
    engine
        .import_commit(ImportCommitRequest {
            name,
            slug,
            description,
            fields,
            rows: rows.unwrap_or_default(),
            filename,
            content_base64,
            existing_tracker_slug,
            created_by: created_by.unwrap_or_else(|| "operator".to_string()),
        })
        .map_err(Into::into)
}

#[tauri::command]
pub fn weft_export_csv(
    engine: State<'_, WeftEngine>,
    slug: String,
    format: Option<String>,
) -> Result<ExportCsvResponse, String> {
    if let Some(ref fmt) = format {
        if !fmt.eq_ignore_ascii_case("csv") {
            return Err(format!("Unsupported export format '{fmt}'"));
        }
    }
    engine.export_csv(&slug).map_err(Into::into)
}
