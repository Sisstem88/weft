use crate::models::WeftError;

const FORBIDDEN_KEYWORDS: &[&str] = &[
    "CREATE",
    "DROP",
    "ALTER",
    "INSERT",
    "UPDATE",
    "DELETE",
    "REPLACE",
    "MERGE",
    "UPSERT",
    "TRUNCATE",
    "COPY",
    "ATTACH",
    "DETACH",
    "PRAGMA",
    "CALL",
    "INSTALL",
    "LOAD",
    "EXPORT",
    "IMPORT",
    "SET",
    "RESET",
    "USE",
    "VACUUM",
    "CHECKPOINT",
    "BEGIN",
    "COMMIT",
    "ROLLBACK",
    "GRANT",
    "REVOKE",
    "EXECUTE",
    "PREPARE",
    "DEALLOCATE",
    "DESCRIBE",
    "SHOW",
    "SUMMARIZE",
    "EXPLAIN",
];

const FORBIDDEN_FUNCTIONS: &[&str] = &[
    "read_csv",
    "read_csv_auto",
    "read_parquet",
    "parquet_scan",
    "read_json",
    "read_json_auto",
    "read_json_objects",
    "read_ndjson",
    "read_ndjson_auto",
    "read_ndjson_objects",
    "read_text",
    "read_blob",
    "read_xlsx",
    "glob",
    "http",
    "https",
    "httpfs",
    "http_get",
    "http_post",
    "duckdb_secrets",
    "duckdb_settings",
    "current_setting",
    "set_config",
    "pg_read_file",
    "getenv",
    "system",
    "sqlite_scan",
    "postgres_scan",
    "mysql_scan",
    "iceberg_scan",
    "delta_scan",
];

/// Validates that `sql` is a single read-only `SELECT` or `WITH` query without
/// comments hiding statements, DDL/DML statements, or file/network functions.
/// Returns the cleaned SQL (single trailing semicolon stripped).
pub fn validate_readonly_sql(sql: &str) -> Result<String, WeftError> {
    let trimmed = sql.trim();
    if trimmed.is_empty() {
        return Err(WeftError::BadRequest("SQL query cannot be empty".to_string()));
    }

    let chars: Vec<char> = trimmed.chars().collect();
    let len = chars.len();
    let mut i = 0usize;
    let mut cleaned = String::with_capacity(len);
    let mut tokens: Vec<(String, bool)> = Vec::new(); // (upper_or_lower_word, followed_by_paren)
    let mut semicolon_positions: Vec<usize> = Vec::new();

    while i < len {
        let ch = chars[i];

        // Single-quoted string literal: '...'
        if ch == '\'' {
            cleaned.push(ch);
            i += 1;
            let mut closed = false;
            while i < len {
                let c = chars[i];
                cleaned.push(c);
                i += 1;
                if c == '\'' {
                    if i < len && chars[i] == '\'' {
                        cleaned.push('\'');
                        i += 1;
                    } else {
                        closed = true;
                        break;
                    }
                }
            }
            if !closed {
                return Err(WeftError::BadRequest(
                    "Unterminated single-quoted string literal in SQL".to_string(),
                ));
            }
            continue;
        }

        // Double-quoted identifier: "..."
        if ch == '"' {
            let mut ident = String::new();
            cleaned.push(ch);
            i += 1;
            let mut closed = false;
            while i < len {
                let c = chars[i];
                cleaned.push(c);
                i += 1;
                if c == '"' {
                    if i < len && chars[i] == '"' {
                        cleaned.push('"');
                        ident.push('"');
                        i += 1;
                    } else {
                        closed = true;
                        break;
                    }
                } else {
                    ident.push(c);
                }
            }
            if !closed {
                return Err(WeftError::BadRequest(
                    "Unterminated double-quoted identifier in SQL".to_string(),
                ));
            }
            let followed_by_paren = next_non_ws(&chars, i) == Some('(');
            tokens.push((ident, followed_by_paren));
            continue;
        }

        // Reject SQL comments outside string literals to prevent comment-hidden payloads
        if ch == '-' && i + 1 < len && chars[i + 1] == '-' {
            return Err(WeftError::BadRequest(
                "SQL line comments (--) are not permitted in read-only queries".to_string(),
            ));
        }
        if ch == '/' && i + 1 < len && chars[i + 1] == '*' {
            return Err(WeftError::BadRequest(
                "SQL block comments (/* ... */) are not permitted in read-only queries".to_string(),
            ));
        }

        if ch == ';' {
            semicolon_positions.push(cleaned.len());
            cleaned.push(ch);
            i += 1;
            continue;
        }

        if ch.is_ascii_alphabetic() || ch == '_' {
            let start = i;
            while i < len && (chars[i].is_ascii_alphanumeric() || chars[i] == '_') {
                cleaned.push(chars[i]);
                i += 1;
            }
            let word: String = chars[start..i].iter().collect();
            let followed_by_paren = next_non_ws(&chars, i) == Some('(');
            tokens.push((word, followed_by_paren));
            continue;
        }

        cleaned.push(ch);
        i += 1;
    }

    // Semicolon handling: allow at most one trailing semicolon
    if semicolon_positions.len() > 1 {
        return Err(WeftError::BadRequest(
            "Multiple SQL statements are not permitted".to_string(),
        ));
    }
    if let Some(&semi_idx) = semicolon_positions.first() {
        let after = cleaned[semi_idx + 1..].trim();
        if !after.is_empty() {
            return Err(WeftError::BadRequest(
                "Multiple SQL statements are not permitted".to_string(),
            ));
        }
        cleaned = cleaned[..semi_idx].trim().to_string();
    }

    if cleaned.trim().is_empty() {
        return Err(WeftError::BadRequest("SQL query cannot be empty".to_string()));
    }

    let first = tokens
        .first()
        .map(|(w, _)| w.to_ascii_uppercase())
        .unwrap_or_default();
    if first != "SELECT" && first != "WITH" {
        return Err(WeftError::BadRequest(format!(
            "Only read-only SELECT or WITH queries are permitted (got '{first}')"
        )));
    }

    for (word, followed_by_paren) in &tokens {
        let upper = word.to_ascii_uppercase();
        if FORBIDDEN_KEYWORDS.contains(&upper.as_str()) {
            return Err(WeftError::BadRequest(format!(
                "Forbidden SQL keyword '{upper}' in read-only query"
            )));
        }

        let lower = word.to_ascii_lowercase();
        if FORBIDDEN_FUNCTIONS.contains(&lower.as_str()) {
            return Err(WeftError::BadRequest(format!(
                "Forbidden function or identifier '{lower}' in read-only query"
            )));
        }
        if *followed_by_paren
            && (lower.starts_with("read_")
                || lower.starts_with("http")
                || lower.ends_with("_scan"))
        {
            return Err(WeftError::BadRequest(format!(
                "Forbidden external scan/network function '{lower}()' in read-only query"
            )));
        }
    }

    Ok(cleaned)
}

fn next_non_ws(chars: &[char], mut idx: usize) -> Option<char> {
    while idx < chars.len() {
        if !chars[idx].is_whitespace() {
            return Some(chars[idx]);
        }
        idx += 1;
    }
    None
}

/// Wraps a validated SELECT/WITH query with a hard `LIMIT 500` cap.
pub fn wrap_with_row_limit(validated_sql: &str, max_rows: usize) -> String {
    format!("SELECT * FROM ({validated_sql}) AS _weft_q LIMIT {max_rows}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_valid_select_and_with() {
        assert!(validate_readonly_sql("SELECT * FROM v_device_rma_dispatch;").is_ok());
        assert!(validate_readonly_sql(
            "WITH x AS (SELECT rma_code, severity FROM v_device_rma_dispatch WHERE fault_notes LIKE '%drop; table%') SELECT * FROM x"
        )
        .is_ok());
    }

    #[test]
    fn rejects_ddl_dml_and_multi_statements() {
        assert!(validate_readonly_sql("DROP TABLE trackers").is_err());
        assert!(validate_readonly_sql("COPY v_device_rma_dispatch TO '/tmp/out.csv'").is_err());
        assert!(validate_readonly_sql("PRAGMA table_info('trackers')").is_err());
        assert!(validate_readonly_sql("SELECT 1; DROP TABLE trackers").is_err());
        assert!(validate_readonly_sql("SELECT 1; SELECT 2").is_err());
        assert!(validate_readonly_sql("INSERT INTO trackers VALUES ('a')").is_err());
        assert!(validate_readonly_sql("UPDATE records SET deleted_at = NULL").is_err());
        assert!(validate_readonly_sql("DELETE FROM records").is_err());
    }

    #[test]
    fn rejects_comments_and_file_functions() {
        assert!(validate_readonly_sql("/* hidden */ SELECT 1").is_err());
        assert!(validate_readonly_sql("SELECT 1 -- comment").is_err());
        assert!(validate_readonly_sql("SELECT * FROM read_csv('/etc/passwd')").is_err());
        assert!(validate_readonly_sql("SELECT * FROM read_csv_auto('foo.csv')").is_err());
        assert!(validate_readonly_sql("SELECT * FROM read_parquet('foo.parquet')").is_err());
        assert!(validate_readonly_sql("SELECT * FROM read_json('foo.json')").is_err());
        assert!(validate_readonly_sql("SELECT * FROM read_text('/etc/hosts')").is_err());
        assert!(validate_readonly_sql("SELECT * FROM read_blob('/etc/hosts')").is_err());
        assert!(validate_readonly_sql("SELECT * FROM glob('*')").is_err());
        assert!(validate_readonly_sql("SELECT http_get('http://localhost')").is_err());
    }
}
