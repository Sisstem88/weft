use std::convert::Infallible;
use std::pin::Pin;
use std::task::{Context, Poll};
use std::time::{Duration, Instant};

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::Json;
use futures_core::Stream;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::db::WeftEngine;
use crate::models::{
    CreateEntityRequest, CreateFieldInput, CreatePresetInput, CreateRecordRequest,
    CreateTrackerRequest, ListEntitiesQuery, ListRecordsQuery, RestoreRecordRequest, SelectOption,
    TrackerStatus, UpdateEntityRequest, UpdateFieldInput, UpdateRecordRequest,
    UpdateTrackerRequest, WeftError,
};

const PROTOCOL_VERSION: &str = "2025-03-26";

#[derive(Debug, Deserialize)]
pub struct JsonRpcRequest {
    #[serde(default)]
    pub jsonrpc: Option<String>,
    #[serde(default)]
    pub id: Option<Value>,
    pub method: String,
    #[serde(default)]
    pub params: Value,
}

#[derive(Debug, Serialize)]
pub struct JsonRpcResponse {
    pub jsonrpc: &'static str,
    pub id: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<JsonRpcError>,
}

#[derive(Debug, Serialize)]
pub struct JsonRpcError {
    pub code: i64,
    pub message: String,
}

impl JsonRpcResponse {
    fn ok(id: Value, result: Value) -> Self {
        Self {
            jsonrpc: "2.0",
            id,
            result: Some(result),
            error: None,
        }
    }

    fn err(id: Value, code: i64, message: impl Into<String>) -> Self {
        Self {
            jsonrpc: "2.0",
            id,
            result: None,
            error: Some(JsonRpcError {
                code,
                message: message.into(),
            }),
        }
    }
}

pub async fn mcp_get_handler(
    State(engine): State<WeftEngine>,
    headers: HeaderMap,
) -> Response {
    let accept = headers
        .get(axum::http::header::ACCEPT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");

    if accept.contains("text/event-stream") {
        let initial = Event::default()
            .event("ready")
            .data(json!({ "server": "weft-mcp", "protocolVersion": PROTOCOL_VERSION }).to_string());
        let stream = SseKeepAliveStream {
            initial: Some(initial),
            interval: tokio::time::interval(Duration::from_secs(30)),
        };
        Sse::new(stream)
            .keep_alive(KeepAlive::new().interval(Duration::from_secs(15)).text("keepalive"))
            .into_response()
    } else {
        let info = engine.get_server_info();
        Json(json!({
            "status": "ready",
            "server": "weft-mcp",
            "protocolVersion": PROTOCOL_VERSION,
            "transport": "streamable-http",
            "mcpUrl": info.mcp_url,
            "mcpConnected": info.mcp_connected
        }))
        .into_response()
    }
}

struct SseKeepAliveStream {
    initial: Option<Event>,
    interval: tokio::time::Interval,
}

impl Stream for SseKeepAliveStream {
    type Item = Result<Event, Infallible>;

    fn poll_next(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Self::Item>> {
        if let Some(ev) = self.initial.take() {
            return Poll::Ready(Some(Ok(ev)));
        }
        match self.interval.poll_tick(cx) {
            Poll::Ready(_) => Poll::Ready(Some(Ok(Event::default().comment("ping")))),
            Poll::Pending => Poll::Pending,
        }
    }
}

pub async fn mcp_post_handler(
    State(engine): State<WeftEngine>,
    Json(payload): Json<Value>,
) -> Response {
    if let Some(arr) = payload.as_array() {
        let mut responses = Vec::new();
        for item in arr {
            if let Some(resp) = dispatch_single_value(&engine, item).await {
                responses.push(resp);
            }
        }
        if responses.is_empty() {
            return StatusCode::ACCEPTED.into_response();
        }
        return Json(Value::Array(
            responses
                .into_iter()
                .filter_map(|r| serde_json::to_value(r).ok())
                .collect(),
        ))
        .into_response();
    }

    match dispatch_single_value(&engine, &payload).await {
        Some(resp) => Json(resp).into_response(),
        None => StatusCode::ACCEPTED.into_response(),
    }
}

async fn dispatch_single_value(engine: &WeftEngine, val: &Value) -> Option<JsonRpcResponse> {
    let req: JsonRpcRequest = match serde_json::from_value(val.clone()) {
        Ok(r) => r,
        Err(e) => {
            return Some(JsonRpcResponse::err(
                Value::Null,
                -32600,
                format!("Invalid JSON-RPC request: {e}"),
            ));
        }
    };

    let is_notification = req.id.is_none() || req.method.starts_with("notifications/");
    let id = req.id.clone().unwrap_or(Value::Null);

    match req.method.as_str() {
        "initialize" => {
            engine.mark_mcp_connected();
            Some(JsonRpcResponse::ok(
                id,
                json!({
                    "protocolVersion": PROTOCOL_VERSION,
                    "capabilities": {
                        "tools": { "listChanged": false }
                    },
                    "serverInfo": {
                        "name": "weft-mcp",
                        "version": env!("CARGO_PKG_VERSION")
                    }
                }),
            ))
        }
        "notifications/initialized" | "initialized" => {
            engine.mark_mcp_connected();
            if req.id.is_some() && !is_notification {
                Some(JsonRpcResponse::ok(id, json!({})))
            } else {
                None
            }
        }
        "ping" => Some(JsonRpcResponse::ok(id, json!({}))),
        "tools/list" => Some(JsonRpcResponse::ok(id, json!({ "tools": mcp_tools_schema() }))),
        "tools/call" => {
            let resp = handle_tool_call(engine, id, req.params);
            Some(resp)
        }
        other => {
            if is_notification {
                None
            } else {
                Some(JsonRpcResponse::err(
                    id,
                    -32601,
                    format!("Method not found: {other}"),
                ))
            }
        }
    }
}

fn handle_tool_call(engine: &WeftEngine, id: Value, params: Value) -> JsonRpcResponse {
    let Some(name) = params.get("name").and_then(|v| v.as_str()) else {
        return JsonRpcResponse::err(id, -32602, "Missing required 'name' parameter");
    };
    let args = params
        .get("arguments")
        .cloned()
        .unwrap_or_else(|| json!({}));

    let start = Instant::now();
    let result = execute_mcp_tool(engine, name, &args);
    let duration_ms = start.elapsed().as_millis() as u64;

    match result {
        Ok((summary, data)) => {
            engine.record_mcp_activity(name, summary, true, duration_ms);
            let text = serde_json::to_string_pretty(&data).unwrap_or_else(|_| data.to_string());
            JsonRpcResponse::ok(
                id,
                json!({
                    "content": [{ "type": "text", "text": text }],
                    "isError": false
                }),
            )
        }
        Err(err) => {
            let msg = err.to_string();
            engine.record_mcp_activity(name, msg.clone(), false, duration_ms);
            JsonRpcResponse::ok(
                id,
                json!({
                    "content": [{ "type": "text", "text": json!({ "error": msg }).to_string() }],
                    "isError": true
                }),
            )
        }
    }
}

fn execute_mcp_tool(
    engine: &WeftEngine,
    tool_name: &str,
    args: &Value,
) -> Result<(String, Value), WeftError> {
    match tool_name {
        "get_workspace_catalog" => {
            let ws = engine.get_workspace()?;
            let tracker_summary: Vec<Value> = ws
                .trackers
                .iter()
                .map(|t| {
                    let fields = ws.fields_by_tracker.get(&t.tracker_id).cloned().unwrap_or_default();
                    let presets = ws.presets_by_tracker.get(&t.tracker_id).cloned().unwrap_or_default();
                    json!({
                        "trackerId": t.tracker_id,
                        "slug": t.slug,
                        "viewName": format!("v_{}", t.slug),
                        "name": t.name,
                        "description": t.description,
                        "status": t.status,
                        "recordCount": t.record_count,
                        "viewSql": t.view_sql,
                        "fields": fields,
                        "presets": presets
                    })
                })
                .collect();

            let summary = format!(
                "Catalogued {} trackers, {} shared entities",
                ws.trackers.len(),
                ws.entities.len()
            );
            Ok((
                summary,
                json!({
                    "trackers": tracker_summary,
                    "entities": ws.entities,
                    "serverInfo": ws.server_info
                }),
            ))
        }
        "query_tracker_views" => {
            let sql = args
                .get("sql")
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'sql' string argument".to_string()))?;
            let res = engine.query_readonly(sql)?;
            let summary = format!("{} rows returned ({}ms)", res.row_count, res.duration_ms);
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        "get_entity_timeline" => {
            let entity_id = args
                .get("entity_id")
                .or_else(|| args.get("entityId"))
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'entity_id' argument".to_string()))?;
            let res = engine.get_entity_timeline(entity_id)?;
            let summary = format!(
                "{}: {} records, {} audit events",
                res.entity.display_name,
                res.records.len(),
                res.audit.len()
            );
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        "stage_parallax_dataset" => {
            let sql = args
                .get("sql")
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'sql' argument".to_string()))?;
            let name = args
                .get("name")
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'name' argument".to_string()))?;
            let res = engine.stage_parallax_dataset(sql, name)?;
            let summary = format!("Staged {} ({} rows, {} bytes)", res.path, res.row_count, res.size_bytes);
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        "create_tracker" => {
            let name = args
                .get("name")
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'name' argument".to_string()))?
                .to_string();
            let slug = args
                .get("slug")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let description = args
                .get("description")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let status: Option<TrackerStatus> = match args.get("status") {
                Some(v) if !v.is_null() => Some(serde_json::from_value(v.clone()).map_err(|e| {
                    WeftError::BadRequest(format!("Invalid 'status': {e}"))
                })?),
                _ => Some(TrackerStatus::Active),
            };
            let fields_val = args
                .get("fields")
                .ok_or_else(|| WeftError::BadRequest("Missing 'fields' array argument".to_string()))?;
            let fields: Vec<CreateFieldInput> = serde_json::from_value(fields_val.clone())
                .map_err(|e| WeftError::BadRequest(format!("Invalid 'fields' schema: {e}")))?;
            let presets: Option<Vec<CreatePresetInput>> = match args.get("presets") {
                Some(v) if !v.is_null() => Some(serde_json::from_value(v.clone()).map_err(|e| {
                    WeftError::BadRequest(format!("Invalid 'presets': {e}"))
                })?),
                _ => None,
            };

            let res = engine.create_tracker(CreateTrackerRequest {
                name,
                slug,
                description,
                status,
                fields,
                presets,
            })?;
            let summary = format!("Created tracker '{}' (v_{})", res.tracker.slug, res.tracker.slug);
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        "update_tracker_schema" => {
            let slug = args
                .get("slug")
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'slug' argument".to_string()))?;
            let changes = args
                .get("changes")
                .ok_or_else(|| WeftError::BadRequest("Missing 'changes' object argument".to_string()))?;

            let req = parse_mcp_schema_changes(changes)?;
            let res = engine.update_tracker(slug, req)?;
            let summary = format!(
                "Updated tracker '{}' ({} fields, {} presets)",
                res.tracker.slug,
                res.fields.len(),
                res.presets.len()
            );
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        "ingest_spreadsheet_to_tracker" => {
            let path = args
                .get("path")
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'path' argument".to_string()))?;
            let map = args.get("map").cloned();
            let res = engine.ingest_spreadsheet_file(path, map)?;
            let summary = format!(
                "Ingested {} rows into '{}' (v_{})",
                res.imported_count, res.tracker.slug, res.tracker.slug
            );
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        "list_records" => {
            let slug = args
                .get("slug")
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'slug' argument".to_string()))?;
            let query = ListRecordsQuery {
                q: args.get("q").and_then(|v| v.as_str()).map(|s| s.to_string()),
                limit: args
                    .get("limit")
                    .and_then(|v| v.as_u64())
                    .map(|n| n as usize),
                offset: args
                    .get("offset")
                    .and_then(|v| v.as_u64())
                    .map(|n| n as usize),
                include_deleted: args.get("includeDeleted").and_then(|v| v.as_bool()),
            };
            let res = engine.list_records(slug, query)?;
            let summary = format!("Listed {} of {} records in '{}'", res.records.len(), res.total, slug);
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        "create_record" => {
            let slug = args
                .get("slug")
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'slug' argument".to_string()))?;
            let data = args
                .get("data")
                .and_then(|v| v.as_object())
                .cloned()
                .ok_or_else(|| WeftError::BadRequest("Missing 'data' object argument".to_string()))?;
            let created_by = args
                .get("createdBy")
                .or_else(|| args.get("created_by"))
                .and_then(|v| v.as_str())
                .unwrap_or("mcp-agent")
                .to_string();
            let res = engine.create_record(slug, CreateRecordRequest { data, created_by })?;
            let summary = format!("Created record '{}' in '{}'", res.record_id, slug);
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        "update_record" => {
            let record_id = args
                .get("recordId")
                .or_else(|| args.get("record_id"))
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'recordId' argument".to_string()))?;
            let data = args
                .get("data")
                .and_then(|v| v.as_object())
                .cloned()
                .ok_or_else(|| WeftError::BadRequest("Missing 'data' object argument".to_string()))?;
            let changed_by = args
                .get("changedBy")
                .or_else(|| args.get("changed_by"))
                .and_then(|v| v.as_str())
                .unwrap_or("mcp-agent")
                .to_string();
            let res = engine.update_record(record_id, UpdateRecordRequest { data, changed_by })?;
            let summary = format!("Updated record '{}'", res.record_id);
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        "delete_record" => {
            let record_id = args
                .get("recordId")
                .or_else(|| args.get("record_id"))
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'recordId' argument".to_string()))?;
            let changed_by = args
                .get("changedBy")
                .or_else(|| args.get("changed_by"))
                .and_then(|v| v.as_str())
                .unwrap_or("mcp-agent");
            let res = engine.delete_record(record_id, changed_by)?;
            let summary = format!("Soft-deleted record '{}'", res.record_id);
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        "restore_record" => {
            let record_id = args
                .get("recordId")
                .or_else(|| args.get("record_id"))
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'recordId' argument".to_string()))?;
            let changed_by = args
                .get("changedBy")
                .or_else(|| args.get("changed_by"))
                .and_then(|v| v.as_str())
                .unwrap_or("mcp-agent")
                .to_string();
            let res = engine.restore_record(record_id, RestoreRecordRequest { changed_by })?;
            let summary = format!("Restored record '{}'", res.record_id);
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        "list_entities" => {
            let query = ListEntitiesQuery {
                entity_type: args
                    .get("entityType")
                    .or_else(|| args.get("entity_type"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string()),
                q: args.get("q").and_then(|v| v.as_str()).map(|s| s.to_string()),
                include_inactive: args
                    .get("includeInactive")
                    .or_else(|| args.get("include_inactive"))
                    .and_then(|v| v.as_bool()),
            };
            let res = engine.list_entities(query)?;
            let summary = format!("Listed {} shared entities", res.len());
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        "create_entity" => {
            let entity_type = args
                .get("entityType")
                .or_else(|| args.get("entity_type"))
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'entityType' argument".to_string()))?
                .to_string();
            let display_name = args
                .get("displayName")
                .or_else(|| args.get("display_name"))
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'displayName' argument".to_string()))?
                .to_string();
            let meta = args
                .get("meta")
                .and_then(|v| v.as_object())
                .cloned()
                .unwrap_or_default();
            let is_active = args
                .get("isActive")
                .or_else(|| args.get("is_active"))
                .and_then(|v| v.as_bool());
            let res = engine.create_entity(CreateEntityRequest {
                entity_type,
                display_name,
                meta,
                is_active,
            })?;
            let summary = format!("Created entity '{}' ({})", res.display_name, res.entity_id);
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        "update_entity" => {
            let entity_id = args
                .get("entityId")
                .or_else(|| args.get("entity_id"))
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'entityId' argument".to_string()))?;
            let req = UpdateEntityRequest {
                display_name: args
                    .get("displayName")
                    .or_else(|| args.get("display_name"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string()),
                entity_type: args
                    .get("entityType")
                    .or_else(|| args.get("entity_type"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string()),
                meta: args.get("meta").and_then(|v| v.as_object()).cloned(),
                is_active: args
                    .get("isActive")
                    .or_else(|| args.get("is_active"))
                    .and_then(|v| v.as_bool()),
            };
            let res = engine.update_entity(entity_id, req)?;
            let summary = format!("Updated entity '{}' ({})", res.display_name, res.entity_id);
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        "export_tracker_csv" => {
            let slug = args
                .get("slug")
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'slug' argument".to_string()))?;
            let res = engine.export_csv(slug)?;
            let summary = format!("Exported CSV '{}'", res.filename);
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        "delete_tracker" => {
            let slug = args
                .get("slug")
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'slug' argument".to_string()))?;
            let res = engine.delete_tracker(slug)?;
            let summary = format!("Deleted tracker '{}' ({} records)", res.slug, res.deleted_records);
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        "delete_field" => {
            let slug = args
                .get("slug")
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'slug' argument".to_string()))?;
            let field_key = args
                .get("fieldKey")
                .or_else(|| args.get("field_key"))
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'fieldKey' argument".to_string()))?;
            let res = engine.delete_field(slug, field_key)?;
            let summary = format!("Removed field '{}' from '{}'", field_key, res.tracker.slug);
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        "delete_entity" => {
            let entity_id = args
                .get("entityId")
                .or_else(|| args.get("entity_id"))
                .and_then(|v| v.as_str())
                .ok_or_else(|| WeftError::BadRequest("Missing 'entityId' argument".to_string()))?;
            let res = engine.delete_entity(entity_id)?;
            let summary = format!("Deleted entity '{}'", res.entity_id);
            Ok((summary, serde_json::to_value(res).map_err(|e| WeftError::Internal(e.to_string()))?))
        }
        other => Err(WeftError::BadRequest(format!("Unknown MCP tool '{other}'"))),
    }
}

fn parse_mcp_schema_changes(changes: &Value) -> Result<UpdateTrackerRequest, WeftError> {
    let obj = changes
        .as_object()
        .ok_or_else(|| WeftError::BadRequest("'changes' must be an object".to_string()))?;

    let name = obj.get("name").and_then(|v| v.as_str()).map(|s| s.to_string());
    let description = obj
        .get("description")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let status: Option<TrackerStatus> = match obj.get("status") {
        Some(v) if !v.is_null() => Some(
            serde_json::from_value(v.clone())
                .map_err(|e| WeftError::BadRequest(format!("Invalid status: {e}")))?,
        ),
        _ => None,
    };

    let add_fields: Option<Vec<CreateFieldInput>> = match obj.get("addFields") {
        Some(v) if !v.is_null() => Some(
            serde_json::from_value(v.clone())
                .map_err(|e| WeftError::BadRequest(format!("Invalid addFields: {e}")))?,
        ),
        _ => None,
    };

    let mut update_fields: Vec<UpdateFieldInput> = match obj.get("updateFields") {
        Some(v) if !v.is_null() => serde_json::from_value(v.clone())
            .map_err(|e| WeftError::BadRequest(format!("Invalid updateFields: {e}")))?,
        _ => Vec::new(),
    };

    // Also support shorthand `addOptions: { "<fieldKey>": [SelectOption...] }` or array
    if let Some(add_opts) = obj.get("addOptions") {
        if let Some(map) = add_opts.as_object() {
            for (fk, opts_val) in map {
                let opts: Vec<SelectOption> = serde_json::from_value(opts_val.clone())
                    .map_err(|e| WeftError::BadRequest(format!("Invalid addOptions for '{fk}': {e}")))?;
                update_fields.push(UpdateFieldInput {
                    field_id: None,
                    field_key: Some(fk.clone()),
                    label: None,
                    field_type: None,
                    input_style: None,
                    config: None,
                    is_required: None,
                    sort_order: None,
                    add_options: Some(opts),
                });
            }
        }
    }

    let presets: Option<Vec<CreatePresetInput>> = match obj.get("presets") {
        Some(v) if !v.is_null() => Some(
            serde_json::from_value(v.clone())
                .map_err(|e| WeftError::BadRequest(format!("Invalid presets: {e}")))?,
        ),
        _ => None,
    };

    let add_presets: Option<Vec<CreatePresetInput>> = match obj.get("addPresets") {
        Some(v) if !v.is_null() => Some(
            serde_json::from_value(v.clone())
                .map_err(|e| WeftError::BadRequest(format!("Invalid addPresets: {e}")))?,
        ),
        _ => None,
    };

    Ok(UpdateTrackerRequest {
        name,
        description,
        status,
        add_fields,
        update_fields: if update_fields.is_empty() {
            None
        } else {
            Some(update_fields)
        },
        presets,
        add_presets,
    })
}

fn mcp_tools_schema() -> Value {
    let select_option_schema = json!({
        "type": "object",
        "properties": {
            "value": { "type": "string" },
            "label": { "type": "string" },
            "tone": { "type": "string", "enum": ["neutral", "accent", "positive", "warning", "danger"] },
            "marker": { "type": "string", "enum": ["circle", "triangle", "square", "diamond", "cross", "none"] }
        },
        "required": ["value", "label"]
    });
    let field_config_schema = json!({
        "type": "object",
        "properties": {
            "options": {
                "type": "array",
                "description": "Category/status choices for fieldType='select'",
                "items": select_option_schema
            },
            "entityType": { "type": "string", "description": "Shared entity type for fieldType='entity_ref' (e.g. 'staff', 'partner', 'device')" },
            "stickyDefault": { "type": "boolean" },
            "defaultValue": {},
            "placeholder": { "type": "string" },
            "min": { "type": "number" },
            "max": { "type": "number" },
            "pattern": { "type": "string" },
            "unique": { "type": "boolean" }
        }
    });
    let create_field_schema = json!({
        "type": "object",
        "properties": {
            "fieldKey": { "type": "string", "description": "snake_case column key (e.g. 'category', 'priority')" },
            "label": { "type": "string", "description": "Human-readable heading label" },
            "fieldType": {
                "type": "string",
                "enum": ["text", "textarea", "number", "boolean", "date", "datetime", "select", "entity_ref"]
            },
            "inputStyle": {
                "type": "string",
                "enum": ["auto", "combobox", "radio_pills", "checkbox", "text", "textarea"]
            },
            "isRequired": { "type": "boolean" },
            "sortOrder": { "type": "integer" },
            "config": field_config_schema
        },
        "required": ["fieldKey", "label", "fieldType"]
    });
    let create_preset_schema = json!({
        "type": "object",
        "properties": {
            "label": { "type": "string" },
            "defaultValues": { "type": "object" },
            "hotkey": { "type": "string" }
        },
        "required": ["label", "defaultValues"]
    });

    Value::Array(vec![
        json!({
            "name": "get_workspace_catalog",
            "description": "Returns all trackers, field schemas, auto-generated DuckDB view names (v_<slug>) and SQL definitions, Quick-Log presets, and shared entities.",
            "inputSchema": {
                "type": "object",
                "properties": {},
                "additionalProperties": false
            }
        }),
        json!({
            "name": "query_tracker_views",
            "description": "Executes a read-only SELECT or WITH SQL query against DuckDB tracker views (v_<slug>) and shared_entities. Rejects writes, DDL/DML, comments, and file functions. Enforces a 500-row cap.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "sql": { "type": "string", "description": "Read-only SELECT or WITH query" }
                },
                "required": ["sql"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "get_entity_timeline",
            "description": "Retrieves cross-tracker records and audit log history referencing a shared entity ID (e.g., staff, partner, or device).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "entity_id": { "type": "string", "description": "Shared entity ID (e.g. ent_dev_lidar_01)" }
                },
                "required": ["entity_id"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "stage_parallax_dataset",
            "description": "Runs a guarded read-only SELECT/WITH SQL query and exports the result as a ZSTD-compressed .parquet file in Weft's Parallax staging directory.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "sql": { "type": "string", "description": "Read-only SELECT or WITH SQL query" },
                    "name": { "type": "string", "description": "Sanitised output dataset filename (without .parquet)" }
                },
                "required": ["sql", "name"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "create_tracker",
            "description": "Creates a new structured operational tracker with headings (fields), subheading/description, select categories (config.options), entity references, and optional Quick-Log presets, automatically generating its v_<slug> DuckDB relational view.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string", "description": "Display title of the tracker" },
                    "slug": { "type": "string", "description": "Optional snake_case identifier (auto-derived from name if omitted)" },
                    "description": { "type": "string", "description": "Tracker subheading or operational guidance" },
                    "status": { "type": "string", "enum": ["draft", "active", "archived"] },
                    "fields": {
                        "type": "array",
                        "description": "Ordered column/heading definitions for the tracker",
                        "items": create_field_schema
                    },
                    "presets": {
                        "type": "array",
                        "description": "Optional Quick-Log preset buttons with defaultValues and Alt+1..9 hotkeys",
                        "items": create_preset_schema
                    }
                },
                "required": ["name", "fields"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "update_tracker_schema",
            "description": "Non-destructively updates a tracker's metadata, adds fields/headings, merges select categories/options, or adds Quick-Log presets, refreshing its v_<slug> DuckDB view.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "slug": { "type": "string" },
                    "changes": {
                        "type": "object",
                        "properties": {
                            "name": { "type": "string" },
                            "description": { "type": "string" },
                            "status": { "type": "string", "enum": ["draft", "active", "archived"] },
                            "addFields": { "type": "array", "items": { "type": "object" } },
                            "updateFields": { "type": "array", "items": { "type": "object" } },
                            "addOptions": { "type": "object", "description": "Map of fieldKey -> SelectOption[] to append to a select field" },
                            "addPresets": { "type": "array", "items": { "type": "object" } },
                            "presets": { "type": "array", "items": { "type": "object" } }
                        }
                    }
                },
                "required": ["slug", "changes"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "ingest_spreadsheet_to_tracker",
            "description": "Reads a local .csv or .xlsx/.xls spreadsheet, infers field types and shared entity references, and imports rows into a new or existing tracker.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "Absolute path to local .csv/.xlsx/.xls file" },
                    "map": {
                        "type": "object",
                        "description": "Optional overrides: { name, slug, existingTrackerSlug, fieldTypeOverrides, columnMap, createdBy }"
                    }
                },
                "required": ["path"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "list_records",
            "description": "Lists records in a tracker with optional search query, pagination, and soft-deleted toggle.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "slug": { "type": "string", "description": "Tracker slug" },
                    "q": { "type": "string", "description": "Optional substring filter across record JSON" },
                    "limit": { "type": "integer", "description": "Max rows to return (default 100)" },
                    "offset": { "type": "integer", "description": "Pagination offset" },
                    "includeDeleted": { "type": "boolean", "description": "Include soft-deleted records" }
                },
                "required": ["slug"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "create_record",
            "description": "Creates a validated record inside a tracker and writes an audit log entry.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "slug": { "type": "string", "description": "Tracker slug" },
                    "data": { "type": "object", "description": "Map of fieldKey -> value matching the tracker schema" },
                    "createdBy": { "type": "string", "description": "Actor label for audit trail (defaults to 'mcp-agent')" }
                },
                "required": ["slug", "data"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "update_record",
            "description": "Updates fields on an existing tracker record and logs field-level audit diffs.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "recordId": { "type": "string", "description": "Target record ID" },
                    "data": { "type": "object", "description": "Partial or full map of fieldKey -> updated values" },
                    "changedBy": { "type": "string", "description": "Actor label for audit trail (defaults to 'mcp-agent')" }
                },
                "required": ["recordId", "data"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "delete_record",
            "description": "Soft-deletes a tracker record and writes a DELETE audit log entry.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "recordId": { "type": "string" },
                    "changedBy": { "type": "string" }
                },
                "required": ["recordId"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "restore_record",
            "description": "Restores a previously soft-deleted tracker record.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "recordId": { "type": "string" },
                    "changedBy": { "type": "string" }
                },
                "required": ["recordId"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "list_entities",
            "description": "Lists shared entities (staff, partners, devices, or custom types) available for entity_ref tracker fields.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "entityType": { "type": "string" },
                    "q": { "type": "string" },
                    "includeInactive": { "type": "boolean" }
                },
                "additionalProperties": false
            }
        }),
        json!({
            "name": "create_entity",
            "description": "Creates a new shared entity (e.g. staff member, partner, device, or custom category entity).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "entityType": { "type": "string", "description": "Entity type (e.g. 'staff', 'partner', 'device')" },
                    "displayName": { "type": "string", "description": "Display name" },
                    "meta": { "type": "object", "description": "Optional JSON metadata" },
                    "isActive": { "type": "boolean" }
                },
                "required": ["entityType", "displayName"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "update_entity",
            "description": "Updates a shared entity's display name, type, metadata, or active status.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "entityId": { "type": "string" },
                    "displayName": { "type": "string" },
                    "entityType": { "type": "string" },
                    "meta": { "type": "object" },
                    "isActive": { "type": "boolean" }
                },
                "required": ["entityId"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "export_tracker_csv",
            "description": "Exports all active rows of a tracker's DuckDB view (v_<slug>) as CSV text.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "slug": { "type": "string", "description": "Tracker slug" }
                },
                "required": ["slug"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "delete_tracker",
            "description": "Permanently deletes a tracker, its fields, presets, records, audit entries, and DuckDB view.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "slug": { "type": "string", "description": "Tracker slug to delete" }
                },
                "required": ["slug"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "delete_field",
            "description": "Removes a field from a tracker schema and rebuilds its v_<slug> view.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "slug": { "type": "string" },
                    "fieldKey": { "type": "string" }
                },
                "required": ["slug", "fieldKey"],
                "additionalProperties": false
            }
        }),
        json!({
            "name": "delete_entity",
            "description": "Permanently deletes a shared entity from the canonical directory.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "entityId": { "type": "string" }
                },
                "required": ["entityId"],
                "additionalProperties": false
            }
        }),
    ])
}
