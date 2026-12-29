use std::net::SocketAddr;

use axum::extract::{DefaultBodyLimit, Path, Query, State};
use axum::http::header::{ACCEPT, CONTENT_DISPOSITION, CONTENT_TYPE};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, patch, post};
use axum::{Json, Router};
use tower_http::cors::{AllowOrigin, Any, CorsLayer};

use crate::db::WeftEngine;
use crate::mcp::{mcp_get_handler, mcp_post_handler};
use crate::models::{
    AuditListResponse, CreateEntityRequest, CreateRecordRequest, CreateTrackerRequest,
    DeleteEntityResponse, DeleteRecordRequest, DeleteRecordResponse, DeleteTrackerResponse,
    EntityTimelineResponse, ExportQuery, ImportCommitRequest, ImportCommitResponse,
    ImportPreviewRequest, ImportPreviewResponse, ListAuditQuery, ListEntitiesQuery,
    ListRecordsQuery, McpActivityLog, QueryReadonlyRequest, QueryReadonlyResponse,
    RecordsListResponse, RestoreRecordRequest, ServerInfo, SharedEntity, StageParallaxRequest,
    StageParallaxResponse, TrackerMutationResponse, TrackerRecord, UpdateEntityRequest,
    UpdateRecordRequest, UpdateTrackerRequest, WeftError, WorkspaceBackupBundle,
    WorkspaceBootstrap, WorkspaceRestoreResponse,
};

pub fn build_router(engine: WeftEngine) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(|origin: &HeaderValue, _| {
            let s = origin.to_str().unwrap_or("");
            s.starts_with("http://localhost:")
                || s == "http://localhost"
                || s.starts_with("http://127.0.0.1:")
                || s == "http://127.0.0.1"
                || s == "tauri://localhost"
                || s == "http://tauri.localhost"
                || s == "https://tauri.localhost"
        }))
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PATCH,
            Method::PUT,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers(Any);

    Router::new()
        .route("/api/health", get(health_handler))
        .route("/api/workspace", get(workspace_handler))
        .route("/api/workspace/demo", post(load_demo_workspace_handler))
        .route("/api/workspace/reset", post(reset_workspace_handler))
        .route("/api/workspace/backup", get(export_workspace_bundle_handler))
        .route("/api/workspace/restore", post(import_workspace_bundle_handler))
        .route("/api/trackers", post(create_tracker_handler))
        .route(
            "/api/trackers/{slug}",
            patch(update_tracker_handler).delete(delete_tracker_handler),
        )
        .route(
            "/api/trackers/{slug}/fields/{fieldKey}",
            delete(delete_field_handler),
        )
        .route(
            "/api/trackers/{slug}/records",
            get(list_records_handler).post(create_record_handler),
        )
        .route("/api/trackers/{slug}/export", get(export_csv_handler))
        .route(
            "/api/records/{recordId}",
            patch(update_record_handler).delete(delete_record_handler),
        )
        .route(
            "/api/records/{recordId}/restore",
            post(restore_record_handler),
        )
        .route(
            "/api/entities",
            get(list_entities_handler).post(create_entity_handler),
        )
        .route(
            "/api/entities/{entityId}",
            patch(update_entity_handler).delete(delete_entity_handler),
        )
        .route(
            "/api/entities/{entityId}/timeline",
            get(entity_timeline_handler),
        )
        .route("/api/audit", get(list_audit_handler))
        .route("/api/mcp/logs", get(mcp_logs_handler))
        .route("/api/query", post(query_readonly_handler))
        .route("/api/stage-parallax", post(stage_parallax_handler))
        .route("/api/import/preview", post(import_preview_handler))
        .route("/api/import/commit", post(import_commit_handler))
        .route("/mcp", get(mcp_get_handler).post(mcp_post_handler))
        .layer(DefaultBodyLimit::max(32 * 1024 * 1024))
        .layer(cors)
        .with_state(engine)
}

pub async fn serve(engine: WeftEngine) -> Result<(), String> {
    let addr = SocketAddr::from(([127, 0, 0, 1], engine.http_port()));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .map_err(|e| format!("Failed to bind HTTP/MCP server on {addr}: {e}"))?;
    engine.mark_http_listening();
    log::info!("Weft REST + MCP server listening on http://{addr}");
    axum::serve(listener, build_router(engine))
        .await
        .map_err(|e| format!("Axum server error: {e}"))
}

async fn health_handler(State(engine): State<WeftEngine>) -> Json<ServerInfo> {
    Json(engine.get_server_info())
}

async fn workspace_handler(
    State(engine): State<WeftEngine>,
) -> Result<Json<WorkspaceBootstrap>, WeftError> {
    Ok(Json(engine.get_workspace()?))
}

async fn load_demo_workspace_handler(
    State(engine): State<WeftEngine>,
) -> Result<Json<WorkspaceBootstrap>, WeftError> {
    Ok(Json(engine.load_demo_workspace()?))
}

async fn reset_workspace_handler(
    State(engine): State<WeftEngine>,
) -> Result<Json<WorkspaceBootstrap>, WeftError> {
    Ok(Json(engine.reset_workspace()?))
}

async fn export_workspace_bundle_handler(
    State(engine): State<WeftEngine>,
) -> Result<Json<WorkspaceBackupBundle>, WeftError> {
    Ok(Json(engine.export_workspace_bundle()?))
}

async fn import_workspace_bundle_handler(
    State(engine): State<WeftEngine>,
    Json(bundle): Json<WorkspaceBackupBundle>,
) -> Result<Json<WorkspaceRestoreResponse>, WeftError> {
    Ok(Json(engine.import_workspace_bundle(bundle)?))
}

async fn delete_tracker_handler(
    State(engine): State<WeftEngine>,
    Path(slug): Path<String>,
) -> Result<Json<DeleteTrackerResponse>, WeftError> {
    Ok(Json(engine.delete_tracker(&slug)?))
}

async fn delete_field_handler(
    State(engine): State<WeftEngine>,
    Path((slug, field_key)): Path<(String, String)>,
) -> Result<Json<TrackerMutationResponse>, WeftError> {
    Ok(Json(engine.delete_field(&slug, &field_key)?))
}

async fn delete_entity_handler(
    State(engine): State<WeftEngine>,
    Path(entity_id): Path<String>,
) -> Result<Json<DeleteEntityResponse>, WeftError> {
    Ok(Json(engine.delete_entity(&entity_id)?))
}

async fn create_tracker_handler(
    State(engine): State<WeftEngine>,
    Json(req): Json<CreateTrackerRequest>,
) -> Result<(StatusCode, Json<TrackerMutationResponse>), WeftError> {
    let res = engine.create_tracker(req)?;
    Ok((StatusCode::CREATED, Json(res)))
}

async fn update_tracker_handler(
    State(engine): State<WeftEngine>,
    Path(slug): Path<String>,
    Json(req): Json<UpdateTrackerRequest>,
) -> Result<Json<TrackerMutationResponse>, WeftError> {
    Ok(Json(engine.update_tracker(&slug, req)?))
}

async fn list_records_handler(
    State(engine): State<WeftEngine>,
    Path(slug): Path<String>,
    Query(query): Query<ListRecordsQuery>,
) -> Result<Json<RecordsListResponse>, WeftError> {
    Ok(Json(engine.list_records(&slug, query)?))
}

async fn create_record_handler(
    State(engine): State<WeftEngine>,
    Path(slug): Path<String>,
    Json(req): Json<CreateRecordRequest>,
) -> Result<(StatusCode, Json<TrackerRecord>), WeftError> {
    let res = engine.create_record(&slug, req)?;
    Ok((StatusCode::CREATED, Json(res)))
}

async fn update_record_handler(
    State(engine): State<WeftEngine>,
    Path(record_id): Path<String>,
    Json(req): Json<UpdateRecordRequest>,
) -> Result<Json<TrackerRecord>, WeftError> {
    Ok(Json(engine.update_record(&record_id, req)?))
}

#[derive(Debug, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeleteQuery {
    changed_by: Option<String>,
}

async fn delete_record_handler(
    State(engine): State<WeftEngine>,
    Path(record_id): Path<String>,
    Query(query): Query<DeleteQuery>,
    body: Option<Json<DeleteRecordRequest>>,
) -> Result<Json<DeleteRecordResponse>, WeftError> {
    let actor = body
        .and_then(|b| b.0.changed_by)
        .or(query.changed_by)
        .unwrap_or_else(|| "operator".to_string());
    Ok(Json(engine.delete_record(&record_id, &actor)?))
}

async fn restore_record_handler(
    State(engine): State<WeftEngine>,
    Path(record_id): Path<String>,
    body: Option<Json<RestoreRecordRequest>>,
) -> Result<Json<TrackerRecord>, WeftError> {
    let req = body
        .map(|b| b.0)
        .unwrap_or(RestoreRecordRequest {
            changed_by: "operator".to_string(),
        });
    Ok(Json(engine.restore_record(&record_id, req)?))
}

async fn list_entities_handler(
    State(engine): State<WeftEngine>,
    Query(query): Query<ListEntitiesQuery>,
) -> Result<Json<Vec<SharedEntity>>, WeftError> {
    Ok(Json(engine.list_entities(query)?))
}

async fn create_entity_handler(
    State(engine): State<WeftEngine>,
    Json(req): Json<CreateEntityRequest>,
) -> Result<(StatusCode, Json<SharedEntity>), WeftError> {
    let res = engine.create_entity(req)?;
    Ok((StatusCode::CREATED, Json(res)))
}

async fn update_entity_handler(
    State(engine): State<WeftEngine>,
    Path(entity_id): Path<String>,
    Json(req): Json<UpdateEntityRequest>,
) -> Result<Json<SharedEntity>, WeftError> {
    Ok(Json(engine.update_entity(&entity_id, req)?))
}

async fn entity_timeline_handler(
    State(engine): State<WeftEngine>,
    Path(entity_id): Path<String>,
) -> Result<Json<EntityTimelineResponse>, WeftError> {
    Ok(Json(engine.get_entity_timeline(&entity_id)?))
}

async fn list_audit_handler(
    State(engine): State<WeftEngine>,
    Query(query): Query<ListAuditQuery>,
) -> Result<Json<AuditListResponse>, WeftError> {
    Ok(Json(engine.list_audit(query)?))
}

async fn mcp_logs_handler(State(engine): State<WeftEngine>) -> Json<Vec<McpActivityLog>> {
    Json(engine.get_mcp_logs())
}

async fn query_readonly_handler(
    State(engine): State<WeftEngine>,
    Json(req): Json<QueryReadonlyRequest>,
) -> Result<Json<QueryReadonlyResponse>, WeftError> {
    Ok(Json(engine.query_readonly(&req.sql)?))
}

async fn stage_parallax_handler(
    State(engine): State<WeftEngine>,
    Json(req): Json<StageParallaxRequest>,
) -> Result<Json<StageParallaxResponse>, WeftError> {
    Ok(Json(engine.stage_parallax_dataset(&req.sql, &req.name)?))
}

async fn import_preview_handler(
    State(engine): State<WeftEngine>,
    Json(req): Json<ImportPreviewRequest>,
) -> Result<Json<ImportPreviewResponse>, WeftError> {
    Ok(Json(engine.import_preview(req)?))
}

async fn import_commit_handler(
    State(engine): State<WeftEngine>,
    Json(req): Json<ImportCommitRequest>,
) -> Result<Json<ImportCommitResponse>, WeftError> {
    Ok(Json(engine.import_commit(req)?))
}

async fn export_csv_handler(
    State(engine): State<WeftEngine>,
    Path(slug): Path<String>,
    Query(query): Query<ExportQuery>,
    headers: HeaderMap,
) -> Result<Response, WeftError> {
    if let Some(ref fmt) = query.format {
        if !fmt.eq_ignore_ascii_case("csv") {
            return Err(WeftError::BadRequest(format!(
                "Unsupported export format '{fmt}' (only 'csv' is supported)"
            )));
        }
    }

    let resp = engine.export_csv(&slug)?;
    let wants_raw = query.raw.unwrap_or(false)
        || headers
            .get(ACCEPT)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.contains("text/csv"))
            .unwrap_or(false);

    if wants_raw {
        let mut out_headers = HeaderMap::new();
        out_headers.insert(
            CONTENT_TYPE,
            HeaderValue::from_static("text/csv; charset=utf-8"),
        );
        if let Ok(disp) = HeaderValue::from_str(&format!("attachment; filename=\"{}\"", resp.filename)) {
            out_headers.insert(CONTENT_DISPOSITION, disp);
        }
        Ok((StatusCode::OK, out_headers, resp.csv).into_response())
    } else {
        Ok(Json(resp).into_response())
    }
}
