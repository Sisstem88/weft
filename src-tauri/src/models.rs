use std::collections::BTreeMap;
use std::fmt;

use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone)]
pub enum WeftError {
    BadRequest(String),
    NotFound(String),
    Conflict(String),
    Internal(String),
}

impl fmt::Display for WeftError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            WeftError::BadRequest(msg)
            | WeftError::NotFound(msg)
            | WeftError::Conflict(msg)
            | WeftError::Internal(msg) => write!(f, "{msg}"),
        }
    }
}

impl std::error::Error for WeftError {}

impl From<WeftError> for String {
    fn from(err: WeftError) -> Self {
        err.to_string()
    }
}

impl IntoResponse for WeftError {
    fn into_response(self) -> Response {
        let (status, msg) = match self {
            WeftError::BadRequest(m) => (StatusCode::BAD_REQUEST, m),
            WeftError::NotFound(m) => (StatusCode::NOT_FOUND, m),
            WeftError::Conflict(m) => (StatusCode::CONFLICT, m),
            WeftError::Internal(m) => (StatusCode::INTERNAL_SERVER_ERROR, m),
        };
        (status, Json(ErrorResponse { error: msg })).into_response()
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ErrorResponse {
    pub error: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrackerStatus {
    Draft,
    Active,
    Archived,
}

impl TrackerStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            TrackerStatus::Draft => "draft",
            TrackerStatus::Active => "active",
            TrackerStatus::Archived => "archived",
        }
    }

    pub fn from_db(s: &str) -> Result<Self, WeftError> {
        match s {
            "draft" => Ok(TrackerStatus::Draft),
            "active" => Ok(TrackerStatus::Active),
            "archived" => Ok(TrackerStatus::Archived),
            other => Err(WeftError::BadRequest(format!("Invalid tracker status: {other}"))),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FieldType {
    Text,
    Textarea,
    Number,
    Boolean,
    Date,
    Datetime,
    Select,
    EntityRef,
}

impl FieldType {
    pub fn as_str(&self) -> &'static str {
        match self {
            FieldType::Text => "text",
            FieldType::Textarea => "textarea",
            FieldType::Number => "number",
            FieldType::Boolean => "boolean",
            FieldType::Date => "date",
            FieldType::Datetime => "datetime",
            FieldType::Select => "select",
            FieldType::EntityRef => "entity_ref",
        }
    }

    pub fn from_db(s: &str) -> Result<Self, WeftError> {
        match s {
            "text" => Ok(FieldType::Text),
            "textarea" => Ok(FieldType::Textarea),
            "number" => Ok(FieldType::Number),
            "boolean" => Ok(FieldType::Boolean),
            "date" => Ok(FieldType::Date),
            "datetime" => Ok(FieldType::Datetime),
            "select" => Ok(FieldType::Select),
            "entity_ref" => Ok(FieldType::EntityRef),
            other => Err(WeftError::BadRequest(format!("Invalid fieldType: {other}"))),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InputStyle {
    Auto,
    Combobox,
    RadioPills,
    Checkbox,
    Text,
    Textarea,
}

impl Default for InputStyle {
    fn default() -> Self {
        InputStyle::Auto
    }
}

impl InputStyle {
    pub fn as_str(&self) -> &'static str {
        match self {
            InputStyle::Auto => "auto",
            InputStyle::Combobox => "combobox",
            InputStyle::RadioPills => "radio_pills",
            InputStyle::Checkbox => "checkbox",
            InputStyle::Text => "text",
            InputStyle::Textarea => "textarea",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "combobox" => InputStyle::Combobox,
            "radio_pills" => InputStyle::RadioPills,
            "checkbox" => InputStyle::Checkbox,
            "text" => InputStyle::Text,
            "textarea" => InputStyle::Textarea,
            _ => InputStyle::Auto,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StatusMarker {
    Circle,
    Triangle,
    Square,
    Diamond,
    Cross,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SelectTone {
    Neutral,
    Accent,
    Positive,
    Warning,
    Danger,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SelectOption {
    pub value: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tone: Option<SelectTone>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub marker: Option<StatusMarker>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FieldConfig {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<SelectOption>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entity_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sticky_default: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_value: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub placeholder: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pattern: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unique: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tracker {
    pub tracker_id: String,
    pub slug: String,
    pub name: String,
    pub description: Option<String>,
    pub status: TrackerStatus,
    pub view_sql: String,
    pub record_count: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackerField {
    pub field_id: String,
    pub tracker_id: String,
    pub field_key: String,
    pub label: String,
    pub field_type: FieldType,
    pub input_style: InputStyle,
    pub config: FieldConfig,
    pub is_required: bool,
    pub sort_order: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackerPreset {
    pub preset_id: String,
    pub tracker_id: String,
    pub label: String,
    pub default_values: serde_json::Map<String, Value>,
    pub hotkey: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedEntity {
    pub entity_id: String,
    pub entity_type: String,
    pub display_name: String,
    pub meta: serde_json::Map<String, Value>,
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackerRecord {
    pub record_id: String,
    pub tracker_id: String,
    pub data: serde_json::Map<String, Value>,
    pub created_by: String,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AuditDiffEntry {
    pub old: Value,
    pub new: Value,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum AuditAction {
    Create,
    Update,
    Delete,
    Restore,
}

impl AuditAction {
    pub fn as_str(&self) -> &'static str {
        match self {
            AuditAction::Create => "CREATE",
            AuditAction::Update => "UPDATE",
            AuditAction::Delete => "DELETE",
            AuditAction::Restore => "RESTORE",
        }
    }

    pub fn from_db(s: &str) -> Result<Self, WeftError> {
        match s {
            "CREATE" => Ok(AuditAction::Create),
            "UPDATE" => Ok(AuditAction::Update),
            "DELETE" => Ok(AuditAction::Delete),
            "RESTORE" => Ok(AuditAction::Restore),
            other => Err(WeftError::Internal(format!("Unknown audit action: {other}"))),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditLogEntry {
    pub audit_id: u64,
    pub record_id: String,
    pub tracker_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tracker_slug: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tracker_name: Option<String>,
    pub action: AuditAction,
    pub changed_by: String,
    pub diff: BTreeMap<String, AuditDiffEntry>,
    pub changed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpActivityLog {
    pub id: u64,
    pub tool_name: String,
    pub summary: String,
    pub status: String,
    pub duration_ms: u64,
    pub called_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerInfo {
    pub version: String,
    pub db_path: String,
    pub mcp_url: String,
    pub http_url: String,
    pub parallax_staging_dir: String,
    pub http_listening: bool,
    pub mcp_connected: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceBootstrap {
    pub trackers: Vec<Tracker>,
    pub fields_by_tracker: BTreeMap<String, Vec<TrackerField>>,
    pub presets_by_tracker: BTreeMap<String, Vec<TrackerPreset>>,
    pub entities: Vec<SharedEntity>,
    pub server_info: ServerInfo,
}

// --- Request & Response DTOs ---

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateFieldInput {
    pub field_key: String,
    pub label: String,
    pub field_type: FieldType,
    #[serde(default)]
    pub input_style: InputStyle,
    #[serde(default)]
    pub config: FieldConfig,
    #[serde(default)]
    pub is_required: bool,
    pub sort_order: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatePresetInput {
    pub label: String,
    #[serde(default)]
    pub default_values: serde_json::Map<String, Value>,
    pub hotkey: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTrackerRequest {
    pub name: String,
    pub slug: Option<String>,
    pub description: Option<String>,
    pub status: Option<TrackerStatus>,
    pub fields: Vec<CreateFieldInput>,
    #[serde(default)]
    pub presets: Option<Vec<CreatePresetInput>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateFieldInput {
    pub field_id: Option<String>,
    pub field_key: Option<String>,
    pub label: Option<String>,
    pub field_type: Option<FieldType>,
    pub input_style: Option<InputStyle>,
    pub config: Option<FieldConfig>,
    pub is_required: Option<bool>,
    pub sort_order: Option<i32>,
    #[serde(default)]
    pub add_options: Option<Vec<SelectOption>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTrackerRequest {
    pub name: Option<String>,
    pub description: Option<String>,
    pub status: Option<TrackerStatus>,
    pub add_fields: Option<Vec<CreateFieldInput>>,
    pub update_fields: Option<Vec<UpdateFieldInput>>,
    pub presets: Option<Vec<CreatePresetInput>>,
    pub add_presets: Option<Vec<CreatePresetInput>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackerMutationResponse {
    pub tracker: Tracker,
    pub fields: Vec<TrackerField>,
    pub presets: Vec<TrackerPreset>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListRecordsQuery {
    pub q: Option<String>,
    pub limit: Option<usize>,
    pub offset: Option<usize>,
    pub include_deleted: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordsListResponse {
    pub records: Vec<TrackerRecord>,
    pub total: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateRecordRequest {
    pub data: serde_json::Map<String, Value>,
    #[serde(default = "default_actor")]
    pub created_by: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateRecordRequest {
    pub data: serde_json::Map<String, Value>,
    #[serde(default = "default_actor")]
    pub changed_by: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteRecordRequest {
    pub changed_by: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteRecordResponse {
    pub ok: bool,
    pub record_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreRecordRequest {
    #[serde(default = "default_actor")]
    pub changed_by: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListEntitiesQuery {
    pub entity_type: Option<String>,
    pub q: Option<String>,
    pub include_inactive: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateEntityRequest {
    pub entity_type: String,
    pub display_name: String,
    #[serde(default)]
    pub meta: serde_json::Map<String, Value>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateEntityRequest {
    pub display_name: Option<String>,
    pub entity_type: Option<String>,
    pub meta: Option<serde_json::Map<String, Value>>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntityTimelineRecord {
    pub record_id: String,
    pub tracker_id: String,
    pub data: serde_json::Map<String, Value>,
    pub created_by: String,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub tracker_slug: String,
    pub tracker_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntityTimelineResponse {
    pub entity: SharedEntity,
    pub records: Vec<EntityTimelineRecord>,
    pub audit: Vec<AuditLogEntry>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListAuditQuery {
    pub tracker_id: Option<String>,
    pub record_id: Option<String>,
    pub action: Option<String>,
    pub limit: Option<usize>,
    pub offset: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditListResponse {
    pub entries: Vec<AuditLogEntry>,
    pub total: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryReadonlyRequest {
    pub sql: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryReadonlyResponse {
    pub columns: Vec<String>,
    pub rows: Vec<Vec<Value>>,
    pub row_count: usize,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageParallaxRequest {
    pub sql: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageParallaxResponse {
    pub path: String,
    pub row_count: usize,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreviewRequest {
    pub filename: String,
    pub content_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedField {
    pub field_key: String,
    pub label: String,
    pub field_type: FieldType,
    pub input_style: InputStyle,
    pub config: FieldConfig,
    pub is_required: bool,
    pub sort_order: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreviewResponse {
    pub detected_fields: Vec<DetectedField>,
    pub sample_rows: Vec<serde_json::Map<String, Value>>,
    pub total_rows: usize,
    pub suggested_slug: String,
    pub suggested_name: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportCommitRequest {
    pub name: String,
    pub slug: Option<String>,
    pub description: Option<String>,
    pub fields: Vec<CreateFieldInput>,
    #[serde(default)]
    pub rows: Vec<serde_json::Map<String, Value>>,
    pub filename: Option<String>,
    pub content_base64: Option<String>,
    pub existing_tracker_slug: Option<String>,
    #[serde(default = "default_actor")]
    pub created_by: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportCommitResponse {
    pub tracker: Tracker,
    pub fields: Vec<TrackerField>,
    pub imported_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportCsvResponse {
    pub filename: String,
    pub csv: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportQuery {
    pub format: Option<String>,
    pub raw: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteTrackerResponse {
    pub ok: bool,
    pub slug: String,
    pub deleted_records: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteEntityResponse {
    pub ok: bool,
    pub entity_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceBackupBundle {
    pub schema: String,
    pub version: String,
    pub exported_at: String,
    pub trackers: Vec<Tracker>,
    pub fields: Vec<TrackerField>,
    pub presets: Vec<TrackerPreset>,
    pub entities: Vec<SharedEntity>,
    pub records: Vec<TrackerRecord>,
    pub audit: Vec<AuditLogEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceRestoreResponse {
    pub ok: bool,
    pub trackers_restored: usize,
    pub entities_restored: usize,
    pub records_restored: usize,
}

fn default_actor() -> String {
    "operator".to_string()
}
