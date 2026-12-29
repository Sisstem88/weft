use std::collections::{BTreeMap, BTreeSet};

use chrono::{DateTime, NaiveDate, NaiveDateTime};
use regex::Regex;
use serde_json::{Map, Value};

use crate::models::{AuditDiffEntry, FieldType, TrackerField, WeftError};

pub fn validate_snake_identifier(ident: &str, label: &str) -> Result<(), WeftError> {
    if ident.is_empty() || ident.len() > 64 {
        return Err(WeftError::BadRequest(format!(
            "{label} '{ident}' must be 1..64 characters"
        )));
    }
    let mut chars = ident.chars();
    let first = chars.next().unwrap_or('\0');
    if !first.is_ascii_lowercase() {
        return Err(WeftError::BadRequest(format!(
            "{label} '{ident}' must start with a lowercase ASCII letter (^[a-z][a-z0-9_]*$)"
        )));
    }
    if !chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_') {
        return Err(WeftError::BadRequest(format!(
            "{label} '{ident}' must contain only lowercase ASCII letters, digits, and underscores (^[a-z][a-z0-9_]*$)"
        )));
    }
    Ok(())
}

pub fn slugify_snake_case(raw: &str, fallback_prefix: &str) -> String {
    let mut out = String::new();
    let mut prev_underscore = false;

    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_underscore = false;
        } else if !prev_underscore && !out.is_empty() {
            out.push('_');
            prev_underscore = true;
        }
    }

    let trimmed = out.trim_matches('_').to_string();
    let mut result = if trimmed.is_empty() {
        fallback_prefix.to_string()
    } else if !trimmed.chars().next().map(|c| c.is_ascii_lowercase()).unwrap_or(false) {
        format!("{fallback_prefix}_{trimmed}")
    } else {
        trimmed
    };

    if result.len() > 60 {
        result.truncate(60);
        result = result.trim_end_matches('_').to_string();
    }
    if result.is_empty() {
        fallback_prefix.to_string()
    } else {
        result
    }
}

pub fn sanitise_parallax_name(raw: &str) -> Result<String, WeftError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(WeftError::BadRequest(
            "Parallax dataset name cannot be empty".to_string(),
        ));
    }
    let stripped = trimmed
        .strip_suffix(".parquet")
        .or_else(|| trimmed.strip_suffix(".PARQUET"))
        .unwrap_or(trimmed);

    let mut out = String::new();
    let mut prev_us = false;
    for ch in stripped.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
            out.push(ch);
            prev_us = false;
        } else if !prev_us && !out.is_empty() {
            out.push('_');
            prev_us = true;
        }
    }
    let clean = out.trim_matches('_').to_string();
    if clean.is_empty() {
        return Err(WeftError::BadRequest(
            "Parallax dataset name must contain alphanumeric characters".to_string(),
        ));
    }
    Ok(clean)
}

pub trait RecordValidationContext {
    fn entity_exists(&self, entity_id: &str) -> Result<bool, WeftError>;
    fn unique_value_exists(
        &self,
        field_key: &str,
        string_value: &str,
        exclude_record_id: Option<&str>,
    ) -> Result<bool, WeftError>;
}

/// Validates and normalizes record `data` against tracker `fields`.
pub fn validate_and_normalize_record_data(
    fields: &[TrackerField],
    input: &Map<String, Value>,
    exclude_record_id: Option<&str>,
    ctx: &dyn RecordValidationContext,
) -> Result<Map<String, Value>, WeftError> {
    let mut normalized = input.clone();

    for field in fields {
        let key = &field.field_key;
        let raw_val = normalized.get(key).cloned();

        let is_missing = match &raw_val {
            None => true,
            Some(Value::Null) => true,
            Some(Value::String(s)) if s.trim().is_empty() => true,
            _ => false,
        };

        if is_missing {
            if field.is_required {
                return Err(WeftError::BadRequest(format!(
                    "Field '{}' ({}) is required",
                    field.label, field.field_key
                )));
            }
            // Normalize empty string on non-text or optional fields cleanly
            if matches!(raw_val, Some(Value::String(ref s)) if s.trim().is_empty()) {
                normalized.remove(key);
            } else if matches!(raw_val, Some(Value::Null)) {
                normalized.remove(key);
            }
            continue;
        }

        let val = raw_val.unwrap();
        let coerced = validate_single_field_value(field, val, ctx)?;

        if field.config.unique == Some(true) {
            let as_str = json_value_to_comparable_string(&coerced);
            if ctx.unique_value_exists(key, &as_str, exclude_record_id)? {
                return Err(WeftError::Conflict(format!(
                    "Duplicate value '{}' for unique field '{}' ({})",
                    as_str, field.label, field.field_key
                )));
            }
        }

        normalized.insert(key.clone(), coerced);
    }

    Ok(normalized)
}

fn validate_single_field_value(
    field: &TrackerField,
    val: Value,
    ctx: &dyn RecordValidationContext,
) -> Result<Value, WeftError> {
    match field.field_type {
        FieldType::Text | FieldType::Textarea => {
            let s = match val {
                Value::String(s) => s,
                other => other.to_string(),
            };
            if let Some(ref pattern) = field.config.pattern {
                if !pattern.trim().is_empty() {
                    let re = Regex::new(pattern).map_err(|e| {
                        WeftError::BadRequest(format!(
                            "Invalid regex pattern on field '{}': {e}",
                            field.field_key
                        ))
                    })?;
                    if !re.is_match(&s) {
                        return Err(WeftError::BadRequest(format!(
                            "Field '{}' value '{}' does not match required pattern '{}'",
                            field.label, s, pattern
                        )));
                    }
                }
            }
            Ok(Value::String(s))
        }
        FieldType::Number => {
            let num = match &val {
                Value::Number(n) => n.as_f64().ok_or_else(|| {
                    WeftError::BadRequest(format!("Field '{}' must be a valid number", field.label))
                })?,
                Value::String(s) => s.trim().parse::<f64>().map_err(|_| {
                    WeftError::BadRequest(format!(
                        "Field '{}' must be a valid number (got '{}')",
                        field.label, s
                    ))
                })?,
                _ => {
                    return Err(WeftError::BadRequest(format!(
                        "Field '{}' must be a number",
                        field.label
                    )))
                }
            };
            if !num.is_finite() {
                return Err(WeftError::BadRequest(format!(
                    "Field '{}' must be a finite number",
                    field.label
                )));
            }
            if let Some(min) = field.config.min {
                if num < min {
                    return Err(WeftError::BadRequest(format!(
                        "Field '{}' value {} is below minimum {}",
                        field.label, num, min
                    )));
                }
            }
            if let Some(max) = field.config.max {
                if num > max {
                    return Err(WeftError::BadRequest(format!(
                        "Field '{}' value {} exceeds maximum {}",
                        field.label, num, max
                    )));
                }
            }
            let json_num = serde_json::Number::from_f64(num).ok_or_else(|| {
                WeftError::BadRequest(format!("Field '{}' number out of JSON range", field.label))
            })?;
            Ok(Value::Number(json_num))
        }
        FieldType::Boolean => {
            let b = match &val {
                Value::Bool(b) => *b,
                Value::String(s) => match s.trim().to_ascii_lowercase().as_str() {
                    "true" | "1" | "yes" => true,
                    "false" | "0" | "no" => false,
                    _ => {
                        return Err(WeftError::BadRequest(format!(
                            "Field '{}' must be a boolean (got '{}')",
                            field.label, s
                        )))
                    }
                },
                Value::Number(n) => match n.as_i64() {
                    Some(1) => true,
                    Some(0) => false,
                    _ => {
                        return Err(WeftError::BadRequest(format!(
                            "Field '{}' must be a boolean",
                            field.label
                        )))
                    }
                },
                _ => {
                    return Err(WeftError::BadRequest(format!(
                        "Field '{}' must be a boolean",
                        field.label
                    )))
                }
            };
            Ok(Value::Bool(b))
        }
        FieldType::Date => {
            let s = val.as_str().ok_or_else(|| {
                WeftError::BadRequest(format!("Field '{}' must be a YYYY-MM-DD date string", field.label))
            })?;
            let trimmed = s.trim();
            let date_part = trimmed.get(..10).unwrap_or(trimmed);
            NaiveDate::parse_from_str(date_part, "%Y-%m-%d").map_err(|_| {
                WeftError::BadRequest(format!(
                    "Field '{}' must be a valid YYYY-MM-DD date (got '{}')",
                    field.label, s
                ))
            })?;
            Ok(Value::String(date_part.to_string()))
        }
        FieldType::Datetime => {
            let s = val.as_str().ok_or_else(|| {
                WeftError::BadRequest(format!("Field '{}' must be an ISO-8601 datetime string", field.label))
            })?;
            let trimmed = s.trim();
            let valid = DateTime::parse_from_rfc3339(trimmed).is_ok()
                || NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%dT%H:%M:%S").is_ok()
                || NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%dT%H:%M").is_ok()
                || NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S").is_ok();
            if !valid {
                return Err(WeftError::BadRequest(format!(
                    "Field '{}' must be a valid ISO-8601 datetime (got '{}')",
                    field.label, s
                )));
            }
            Ok(Value::String(trimmed.to_string()))
        }
        FieldType::Select => {
            let s = val.as_str().ok_or_else(|| {
                WeftError::BadRequest(format!("Field '{}' must be a string option", field.label))
            })?;
            let trimmed = s.trim();
            if let Some(ref opts) = field.config.options {
                if !opts.is_empty() && !opts.iter().any(|o| o.value == trimmed) {
                    let allowed: Vec<&str> = opts.iter().map(|o| o.value.as_str()).collect();
                    return Err(WeftError::BadRequest(format!(
                        "Field '{}' value '{}' is not in allowed options: [{}]",
                        field.label,
                        trimmed,
                        allowed.join(", ")
                    )));
                }
            }
            Ok(Value::String(trimmed.to_string()))
        }
        FieldType::EntityRef => {
            let s = val.as_str().ok_or_else(|| {
                WeftError::BadRequest(format!("Field '{}' must be an entity ID string", field.label))
            })?;
            let trimmed = s.trim();
            if !ctx.entity_exists(trimmed)? {
                return Err(WeftError::BadRequest(format!(
                    "Field '{}' references unknown shared entity '{}'",
                    field.label, trimmed
                )));
            }
            Ok(Value::String(trimmed.to_string()))
        }
    }
}

pub fn json_value_to_comparable_string(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Number(n) => {
            if let Some(f) = n.as_f64() {
                if f.fract() == 0.0 && f.abs() < (i64::MAX as f64) {
                    format!("{}", f as i64)
                } else {
                    n.to_string()
                }
            } else {
                n.to_string()
            }
        }
        Value::Bool(b) => b.to_string(),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

pub fn compute_create_diff(data: &Map<String, Value>) -> BTreeMap<String, AuditDiffEntry> {
    let mut diff = BTreeMap::new();
    for (k, v) in data {
        diff.insert(
            k.clone(),
            AuditDiffEntry {
                old: Value::Null,
                new: v.clone(),
            },
        );
    }
    diff
}

pub fn compute_update_diff(
    old_data: &Map<String, Value>,
    new_data: &Map<String, Value>,
) -> BTreeMap<String, AuditDiffEntry> {
    let mut keys: BTreeSet<&String> = BTreeSet::new();
    keys.extend(old_data.keys());
    keys.extend(new_data.keys());

    let mut diff = BTreeMap::new();
    for k in keys {
        let old_v = old_data.get(k).cloned().unwrap_or(Value::Null);
        let new_v = new_data.get(k).cloned().unwrap_or(Value::Null);
        if old_v != new_v {
            diff.insert(k.clone(), AuditDiffEntry { old: old_v, new: new_v });
        }
    }
    diff
}

pub fn compute_delete_diff(deleted: bool) -> BTreeMap<String, AuditDiffEntry> {
    let mut diff = BTreeMap::new();
    diff.insert(
        "_deleted".to_string(),
        AuditDiffEntry {
            old: Value::Bool(!deleted),
            new: Value::Bool(deleted),
        },
    );
    diff
}
