use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::Cursor;

use base64::Engine as _;
use calamine::{open_workbook_auto_from_rs, Data, Reader};
use chrono::{DateTime, NaiveDate, NaiveDateTime};
use serde_json::{Map, Value};

use crate::models::{
    DetectedField, FieldConfig, FieldType, ImportPreviewResponse, InputStyle, SelectOption,
    SelectTone, SharedEntity, StatusMarker, WeftError,
};
use crate::validation::slugify_snake_case;

pub struct ParsedTable {
    pub headers: Vec<String>,
    pub rows: Vec<Vec<String>>,
}

pub fn parse_spreadsheet_base64(filename: &str, content_base64: &str) -> Result<ParsedTable, WeftError> {
    let cleaned_b64: String = content_base64
        .split_once(',')
        .map(|(_, after)| after)
        .unwrap_or(content_base64)
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect();

    let bytes = base64::engine::general_purpose::STANDARD
        .decode(cleaned_b64)
        .map_err(|e| WeftError::BadRequest(format!("Invalid base64 content: {e}")))?;

    parse_spreadsheet_bytes(filename, &bytes)
}

pub fn parse_spreadsheet_bytes(filename: &str, bytes: &[u8]) -> Result<ParsedTable, WeftError> {
    let lower = filename.to_ascii_lowercase();
    if lower.ends_with(".xlsx")
        || lower.ends_with(".xls")
        || lower.ends_with(".xlsm")
        || lower.ends_with(".xlsb")
        || lower.ends_with(".ods")
    {
        parse_excel_bytes(bytes)
    } else if lower.ends_with(".tsv") {
        parse_csv_bytes(bytes, b'\t')
    } else {
        parse_csv_bytes(bytes, b',')
    }
}

fn parse_csv_bytes(bytes: &[u8], delimiter: u8) -> Result<ParsedTable, WeftError> {
    let mut rdr = csv::ReaderBuilder::new()
        .delimiter(delimiter)
        .flexible(true)
        .has_headers(false)
        .from_reader(Cursor::new(bytes));

    let mut all_rows: Vec<Vec<String>> = Vec::new();
    for rec in rdr.records() {
        let record = rec.map_err(|e| WeftError::BadRequest(format!("CSV parse error: {e}")))?;
        let row: Vec<String> = record.iter().map(|s| s.trim().to_string()).collect();
        if row.iter().all(|c| c.is_empty()) {
            continue;
        }
        all_rows.push(row);
    }

    if all_rows.is_empty() {
        return Err(WeftError::BadRequest(
            "Spreadsheet contains no rows or headers".to_string(),
        ));
    }

    let headers = all_rows.remove(0);
    if headers.is_empty() || headers.iter().all(|h| h.is_empty()) {
        return Err(WeftError::BadRequest(
            "Spreadsheet header row is empty".to_string(),
        ));
    }

    Ok(ParsedTable {
        headers,
        rows: all_rows,
    })
}

fn parse_excel_bytes(bytes: &[u8]) -> Result<ParsedTable, WeftError> {
    let mut workbook = open_workbook_auto_from_rs(Cursor::new(bytes))
        .map_err(|e| WeftError::BadRequest(format!("Failed to open Excel workbook: {e}")))?;

    let sheet_names = workbook.sheet_names();
    let first_sheet = sheet_names
        .first()
        .cloned()
        .ok_or_else(|| WeftError::BadRequest("Workbook has no sheets".to_string()))?;

    let range = workbook
        .worksheet_range(&first_sheet)
        .map_err(|e| WeftError::BadRequest(format!("Failed to read worksheet '{first_sheet}': {e}")))?;

    let mut all_rows: Vec<Vec<String>> = Vec::new();
    for row in range.rows() {
        let parsed: Vec<String> = row.iter().map(cell_to_string).collect();
        if parsed.iter().all(|c| c.is_empty()) {
            continue;
        }
        all_rows.push(parsed);
    }

    if all_rows.is_empty() {
        return Err(WeftError::BadRequest(
            "Worksheet contains no rows or headers".to_string(),
        ));
    }

    let headers = all_rows.remove(0);
    if headers.is_empty() || headers.iter().all(|h| h.is_empty()) {
        return Err(WeftError::BadRequest(
            "Worksheet header row is empty".to_string(),
        ));
    }

    Ok(ParsedTable {
        headers,
        rows: all_rows,
    })
}

fn cell_to_string(cell: &Data) -> String {
    match cell {
        Data::Empty => String::new(),
        Data::String(s) => s.trim().to_string(),
        Data::Int(i) => i.to_string(),
        Data::Float(f) => {
            if f.fract() == 0.0 && f.abs() < (i64::MAX as f64) {
                format!("{}", *f as i64)
            } else {
                f.to_string()
            }
        }
        Data::Bool(b) => b.to_string(),
        Data::DateTime(dt) => {
            if dt.is_datetime() {
                let (y, m, d, hh, mm, ss, _) = dt.to_ymd_hms_milli();
                if hh == 0 && mm == 0 && ss == 0 {
                    format!("{y:04}-{m:02}-{d:02}")
                } else {
                    format!("{y:04}-{m:02}-{d:02}T{hh:02}:{mm:02}:{ss:02}")
                }
            } else {
                dt.to_string()
            }
        }
        Data::DateTimeIso(s) => s.trim().to_string(),
        Data::DurationIso(s) => s.trim().to_string(),
        Data::Error(_) => String::new(),
    }
}

pub fn build_import_preview(
    filename: &str,
    table: &ParsedTable,
    entities: &[SharedEntity],
) -> ImportPreviewResponse {
    let mut used_keys = BTreeSet::new();
    let mut field_keys = Vec::with_capacity(table.headers.len());
    let mut labels = Vec::with_capacity(table.headers.len());

    for (idx, raw_header) in table.headers.iter().enumerate() {
        let label = if raw_header.trim().is_empty() {
            format!("Column {}", idx + 1)
        } else {
            raw_header.trim().to_string()
        };
        let base_key = slugify_snake_case(&label, &format!("col_{}", idx + 1));
        let mut key = base_key.clone();
        let mut suffix = 2usize;
        while used_keys.contains(&key) {
            key = format!("{base_key}_{suffix}");
            suffix += 1;
        }
        used_keys.insert(key.clone());
        field_keys.push(key);
        labels.push(label);
    }

    // Build lookup map for entity display_name / entity_id fuzzy matching
    let mut entity_lookup: HashMap<String, &SharedEntity> = HashMap::new();
    for ent in entities {
        entity_lookup.insert(ent.display_name.trim().to_ascii_lowercase(), ent);
        entity_lookup.insert(ent.entity_id.trim().to_ascii_lowercase(), ent);
    }

    let mut detected_fields = Vec::with_capacity(field_keys.len());
    for (col_idx, (key, label)) in field_keys.iter().zip(labels.iter()).enumerate() {
        let col_vals: Vec<&str> = table
            .rows
            .iter()
            .filter_map(|r| r.get(col_idx).map(|s| s.trim()))
            .filter(|s| !s.is_empty())
            .collect();

        let (field_type, input_style, config) = infer_column_type(&col_vals, &entity_lookup);
        let non_empty_count = col_vals.len();
        let is_required = !table.rows.is_empty() && non_empty_count == table.rows.len();

        detected_fields.push(DetectedField {
            field_key: key.clone(),
            label: label.clone(),
            field_type,
            input_style,
            config,
            is_required,
            sort_order: col_idx as i32,
        });
    }

    let total_rows = table.rows.len();
    let sample_rows = table
        .rows
        .iter()
        .take(500)
        .map(|row| {
            let mut obj = Map::new();
            for (idx, df) in detected_fields.iter().enumerate() {
                let raw = row.get(idx).map(|s| s.trim()).unwrap_or("");
                if raw.is_empty() {
                    continue;
                }
                let val = coerce_preview_value(raw, df.field_type, &entity_lookup);
                obj.insert(df.field_key.clone(), val);
            }
            obj
        })
        .collect();

    let stem = filename
        .rsplit('/')
        .next()
        .unwrap_or(filename)
        .rsplit('\\')
        .next()
        .unwrap_or(filename);
    let stem = stem
        .rsplit_once('.')
        .map(|(base, _)| base)
        .unwrap_or(stem);

    let suggested_name = if stem.trim().is_empty() {
        "Imported Tracker".to_string()
    } else {
        stem.replace(['_', '-'], " ").trim().to_string()
    };
    let suggested_slug = slugify_snake_case(stem, "imported_tracker");

    ImportPreviewResponse {
        detected_fields,
        sample_rows,
        total_rows,
        suggested_slug,
        suggested_name,
    }
}

fn infer_column_type(
    vals: &[&str],
    entity_lookup: &HashMap<String, &SharedEntity>,
) -> (FieldType, InputStyle, FieldConfig) {
    if vals.is_empty() {
        return (FieldType::Text, InputStyle::Auto, FieldConfig::default());
    }

    // 1. Boolean
    if vals.iter().all(|v| {
        matches!(
            v.to_ascii_lowercase().as_str(),
            "true" | "false" | "yes" | "no"
        )
    }) {
        return (FieldType::Boolean, InputStyle::Checkbox, FieldConfig::default());
    }

    // 2. Number
    if vals.iter().all(|v| v.parse::<f64>().map(|n| n.is_finite()).unwrap_or(false)) {
        return (FieldType::Number, InputStyle::Auto, FieldConfig::default());
    }

    // 3. Date
    if vals
        .iter()
        .all(|v| v.len() == 10 && NaiveDate::parse_from_str(v, "%Y-%m-%d").is_ok())
    {
        return (FieldType::Date, InputStyle::Auto, FieldConfig::default());
    }

    // 4. Datetime
    if vals.iter().all(|v| {
        DateTime::parse_from_rfc3339(v).is_ok()
            || NaiveDateTime::parse_from_str(v, "%Y-%m-%dT%H:%M:%S").is_ok()
            || NaiveDateTime::parse_from_str(v, "%Y-%m-%d %H:%M:%S").is_ok()
    }) {
        return (FieldType::Datetime, InputStyle::Auto, FieldConfig::default());
    }

    // 5. Entity ref (if >= 60% of values match existing shared entities)
    if !entity_lookup.is_empty() {
        let mut match_count = 0usize;
        let mut type_counts: BTreeMap<String, usize> = BTreeMap::new();
        for v in vals {
            if let Some(ent) = fuzzy_match_entity(v, entity_lookup) {
                match_count += 1;
                *type_counts.entry(ent.entity_type.clone()).or_insert(0) += 1;
            }
        }
        if match_count > 0 && (match_count * 100) / vals.len() >= 60 {
            let dominant_type = type_counts
                .into_iter()
                .max_by_key(|(_, c)| *c)
                .map(|(t, _)| t);
            return (
                FieldType::EntityRef,
                InputStyle::Combobox,
                FieldConfig {
                    entity_type: dominant_type,
                    ..Default::default()
                },
            );
        }
    }

    // 6. Select (low-cardinality categorical string)
    let distinct: BTreeSet<&str> = vals.iter().copied().collect();
    let max_len = vals.iter().map(|v| v.len()).max().unwrap_or(0);
    if distinct.len() >= 2
        && distinct.len() <= 8
        && max_len <= 40
        && (vals.len() >= 3 || distinct.len() <= 4)
        && distinct.len() < vals.len()
    {
        let options = distinct
            .into_iter()
            .map(|val| SelectOption {
                value: val.to_string(),
                label: val.to_string(),
                tone: Some(SelectTone::Neutral),
                marker: Some(StatusMarker::Circle),
            })
            .collect();
        return (
            FieldType::Select,
            InputStyle::RadioPills,
            FieldConfig {
                options: Some(options),
                ..Default::default()
            },
        );
    }

    // 7. Textarea vs Text
    if max_len > 120 {
        return (FieldType::Textarea, InputStyle::Textarea, FieldConfig::default());
    }

    (FieldType::Text, InputStyle::Auto, FieldConfig::default())
}

pub fn fuzzy_match_entity<'a>(
    raw: &str,
    entity_lookup: &HashMap<String, &'a SharedEntity>,
) -> Option<&'a SharedEntity> {
    let lower = raw.trim().to_ascii_lowercase();
    if let Some(exact) = entity_lookup.get(&lower) {
        return Some(*exact);
    }
    // Partial prefix/contains fallback when unambiguous and >= 4 chars
    if lower.len() >= 4 {
        let mut matches = entity_lookup
            .iter()
            .filter(|(k, _)| k.contains(&lower) || lower.contains(k.as_str()))
            .map(|(_, v)| *v)
            .collect::<Vec<_>>();
        matches.dedup_by(|a, b| a.entity_id == b.entity_id);
        if matches.len() == 1 {
            return Some(matches[0]);
        }
    }
    None
}

fn coerce_preview_value(
    raw: &str,
    ft: FieldType,
    entity_lookup: &HashMap<String, &SharedEntity>,
) -> Value {
    match ft {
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
            if let Some(ent) = fuzzy_match_entity(raw, entity_lookup) {
                Value::String(ent.entity_id.clone())
            } else {
                Value::String(raw.to_string())
            }
        }
        _ => Value::String(raw.to_string()),
    }
}
