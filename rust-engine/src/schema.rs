use chrono::Utc;
use rust_decimal::Decimal;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::str::FromStr;
use uuid::Uuid;

pub const CONTRACT_VERSION: &str = "1.1";
pub const SUPPORTED_CONTRACT_VERSIONS: &[&str] = &["1.0", "1.1"];

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct JobSpec {
    pub contract_version: String,
    #[serde(default = "default_tenant_id")]
    pub tenant_id: String,
    pub run_id: Uuid,
    pub source_id: String,
    pub payload_sha256: String,
    pub raw_object_uri: String,
    pub input: InputSpec,
    pub target: TargetSpec,
    pub schema: SchemaSpec,
}

fn default_tenant_id() -> String {
    "default".to_string()
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputSpec {
    pub file_path: String,
    pub format: InputFormat,
    #[serde(default)]
    pub csv_options: CsvOptions,
    #[serde(default = "default_batch_size")]
    pub batch_size: usize,
}

fn default_batch_size() -> usize {
    500
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum InputFormat {
    Csv,
    Xlsx,
    Json,
    Jsonl,
    Xml,
    Txt,
    Zip,
    Pdf,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct CsvOptions {
    #[serde(default = "default_delimiter")]
    pub delimiter: String,
    #[serde(default = "default_true")]
    pub has_headers: bool,
    #[serde(default = "default_true")]
    pub trim_fields: bool,
}

impl Default for CsvOptions {
    fn default() -> Self {
        Self {
            delimiter: default_delimiter(),
            has_headers: true,
            trim_fields: true,
        }
    }
}

fn default_delimiter() -> String {
    ",".to_string()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct TargetSpec {
    pub postgres_dsn: String,
    pub table: String,
    #[serde(default = "default_quarantine_table")]
    pub quarantine_table: String,
    pub conflict_columns: Vec<String>,
    pub update_columns: Vec<String>,
}

fn default_quarantine_table() -> String {
    "quarantine_rows".to_string()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum DriftPolicy {
    Strict,
    IgnoreExtra,
    Flex,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct QualityGateSpec {
    #[serde(default = "default_max_quarantine_pct")]
    pub max_quarantine_pct: f64,
    #[serde(default)]
    pub min_rows: u64,
    #[serde(default = "default_duplicate_strategy")]
    pub duplicate_strategy: String,
}

fn default_max_quarantine_pct() -> f64 {
    100.0
}

fn default_duplicate_strategy() -> String {
    "last_wins".to_string()
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct SchemaSpec {
    pub required_columns: Vec<String>,
    #[serde(default)]
    pub column_mapping: BTreeMap<String, String>,
    #[serde(default)]
    pub drift_policy: Option<DriftPolicy>,
    #[serde(default)]
    pub quality_gate: Option<QualityGateSpec>,
    pub rules: Vec<FieldRule>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct FieldRule {
    pub field: String,
    #[serde(rename = "type")]
    pub field_type: FieldType,
    #[serde(default)]
    pub min_len: Option<usize>,
    #[serde(default)]
    pub max_len: Option<usize>,
    #[serde(default, deserialize_with = "deserialize_opt_decimal")]
    pub gt: Option<Decimal>,
    #[serde(default, deserialize_with = "deserialize_opt_decimal")]
    pub gte: Option<Decimal>,
    #[serde(default, deserialize_with = "deserialize_opt_decimal")]
    pub lt: Option<Decimal>,
    #[serde(default, deserialize_with = "deserialize_opt_decimal")]
    pub lte: Option<Decimal>,
    #[serde(default)]
    pub format: Option<String>,
}

fn deserialize_opt_decimal<'de, D>(deserializer: D) -> Result<Option<Decimal>, D::Error>
where
    D: Deserializer<'de>,
{
    let opt = Option::<Value>::deserialize(deserializer)?;
    match opt {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => Decimal::from_str(s.trim())
            .map(Some)
            .map_err(serde::de::Error::custom),
        Some(Value::Number(n)) => Decimal::from_str(&n.to_string())
            .map(Some)
            .map_err(serde::de::Error::custom),
        Some(other) => Err(serde::de::Error::custom(format!(
            "expected decimal number or string, got {}",
            other
        ))),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum FieldType {
    String,
    Decimal,
    Integer,
    Date,
    Timestamp,
    Boolean,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum RunStatus {
    Success,
    Partial,
    Failed,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct EngineErrorDetail {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct EngineReport {
    pub contract_version: String,
    pub run_id: Uuid,
    pub source_id: String,
    pub status: RunStatus,
    pub rows_read: u64,
    pub rows_valid: u64,
    pub rows_quarantined: u64,
    pub rows_upserted: u64,
    pub batches_executed: u64,
    pub duration_ms: u64,
    pub error: Option<EngineErrorDetail>,
}

/// Validates SQL table/column identifiers against a strict safe ASCII allowlist.
pub fn validate_sql_identifier(ident: &str) -> Result<(), String> {
    if ident.is_empty() || ident.len() > 63 {
        return Err(format!("invalid SQL identifier length: '{}'", ident));
    }
    let mut chars = ident.chars();
    let Some(first) = chars.next() else {
        return Err(format!("invalid SQL identifier length: '{}'", ident));
    };
    if !(first.is_ascii_lowercase() || first == '_') {
        return Err(format!("invalid SQL identifier start: '{}'", ident));
    }
    if !chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_') {
        return Err(format!("invalid SQL identifier characters: '{}'", ident));
    }
    Ok(())
}

impl JobSpec {
    pub fn validate_contract(&self) -> Result<(), String> {
        if !SUPPORTED_CONTRACT_VERSIONS.contains(&self.contract_version.as_str()) {
            return Err(format!(
                "unsupported contract_version '{}', expected one of {:?}",
                self.contract_version, SUPPORTED_CONTRACT_VERSIONS
            ));
        }
        if self.source_id.trim().is_empty() {
            return Err("source_id must not be empty".to_string());
        }
        if self.input.file_path.trim().is_empty() {
            return Err("input.file_path must not be empty".to_string());
        }
        if self.input.batch_size == 0 || self.input.batch_size > 50_000 {
            return Err(format!(
                "input.batch_size must be between 1 and 50000, got {}",
                self.input.batch_size
            ));
        }
        if self.input.format == InputFormat::Csv && self.input.csv_options.delimiter.as_bytes().len() != 1 {
            return Err("input.csv_options.delimiter must be a single ASCII byte".to_string());
        }

        validate_sql_identifier(&self.target.table)?;
        validate_sql_identifier(&self.target.quarantine_table)?;

        if self.target.conflict_columns.is_empty() {
            return Err("target.conflict_columns must contain at least one column".to_string());
        }
        for col in &self.target.conflict_columns {
            validate_sql_identifier(col)?;
        }
        for col in &self.target.update_columns {
            validate_sql_identifier(col)?;
        }
        if self.schema.rules.is_empty() {
            return Err("schema.rules must contain at least one field rule".to_string());
        }
        for rule in &self.schema.rules {
            validate_sql_identifier(&rule.field)?;
        }
        for req in &self.schema.required_columns {
            validate_sql_identifier(req)?;
        }
        Ok(())
    }

    pub fn canonical_data_columns(&self) -> Vec<String> {
        self.schema.rules.iter().map(|r| r.field.clone()).collect()
    }

    pub fn field_type_map(&self) -> HashMap<String, FieldType> {
        self.schema
            .rules
            .iter()
            .map(|r| (r.field.clone(), r.field_type))
            .collect()
    }
}

/// Emits a structured JSON log line to stderr so stdout remains strictly reserved
/// for the EngineReport JSON contract.
pub fn log_stderr(
    level: &str,
    source_id: &str,
    run_id: Option<Uuid>,
    msg: &str,
    extra: Value,
) {
    let mut obj = serde_json::Map::new();
    obj.insert("timestamp".to_string(), json!(Utc::now().to_rfc3339()));
    obj.insert("level".to_string(), json!(level));
    obj.insert("component".to_string(), json!("rust-engine"));
    obj.insert("source_id".to_string(), json!(source_id));
    if let Some(id) = run_id {
        obj.insert("run_id".to_string(), json!(id.to_string()));
    }
    obj.insert("msg".to_string(), json!(msg));
    if let Value::Object(extra_map) = extra {
        for (k, v) in extra_map {
            obj.insert(k, v);
        }
    }
    if let Ok(line) = serde_json::to_string(&Value::Object(obj)) {
        eprintln!("{}", line);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_sql_identifiers_strictly() {
        assert!(validate_sql_identifier("real_estate_assets").is_ok());
        assert!(validate_sql_identifier("_staging_1").is_ok());
        assert!(validate_sql_identifier("").is_err());
        assert!(validate_sql_identifier("1bad_start").is_err());
        assert!(validate_sql_identifier("table; DROP TABLE users").is_err());
        assert!(validate_sql_identifier("UpperCase").is_err());
    }

    #[test]
    fn deserializes_decimal_bounds_from_json_floats_and_strings() {
        let json_payload = r#"{"field":"progress_pct","type":"decimal","gte":0,"lte":100.5}"#;
        let rule: FieldRule = serde_json::from_str(json_payload).expect("should parse float bounds");
        assert_eq!(rule.gte, Some(Decimal::from(0)));
        assert_eq!(rule.lte, Some(Decimal::from_str("100.5").expect("valid decimal")));

        let str_payload = r#"{"field":"area_sqm","type":"decimal","gt":"0.25"}"#;
        let str_rule: FieldRule = serde_json::from_str(str_payload).expect("should parse string bounds");
        assert_eq!(str_rule.gt, Some(Decimal::from_str("0.25").expect("valid decimal")));
    }

    #[test]
    fn validates_shared_contract_v1_1_fixtures() {
        let job_raw = include_str!("../../tests/fixtures/contract_v1_1_job.json");
        let job: JobSpec = serde_json::from_str(job_raw).expect("shared v1.1 JobSpec fixture must deserialize");
        assert_eq!(job.contract_version, CONTRACT_VERSION);
        assert!(job.validate_contract().is_ok(), "shared v1.1 JobSpec fixture must pass validate_contract");
        assert_eq!(job.schema.drift_policy, Some(DriftPolicy::IgnoreExtra));
        assert!(job.schema.quality_gate.is_some());

        let report_raw = include_str!("../../tests/fixtures/contract_v1_1_report.json");
        let report: EngineReport =
            serde_json::from_str(report_raw).expect("shared v1.1 EngineReport fixture must deserialize");
        assert_eq!(report.contract_version, CONTRACT_VERSION);
        assert_eq!(report.status, RunStatus::Partial);
        assert_eq!(report.rows_read, 7);
        assert_eq!(report.rows_quarantined, 4);
    }
}
