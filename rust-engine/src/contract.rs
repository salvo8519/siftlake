use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashSet;
use std::fs::File;
use std::io::{BufRead, BufReader};

/// Universal Data Contract definitions matching Control Plane v3 schemas (Milestone 4).
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct DynamicFieldDef {
    pub name: String,
    #[serde(rename = "type")]
    pub field_type: String,
    pub required: bool,
    pub min: Option<f64>,
    pub max: Option<f64>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct CrossFieldRuleDef {
    pub id: String,
    #[serde(rename = "leftField")]
    pub left_field: String,
    pub operator: String,
    #[serde(rename = "rightField")]
    pub right_field: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ColumnMappingDef {
    #[serde(rename = "sourceColumn")]
    pub source_column: String,
    #[serde(rename = "targetField")]
    pub target_field: String,
    pub transform: String,
    #[serde(rename = "defaultValue")]
    pub default_value: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct DynamicContractSpec {
    pub id: String,
    pub version: u32,
    #[serde(rename = "primaryKey")]
    pub primary_key: Vec<String>,
    pub fields: Vec<DynamicFieldDef>,
    #[serde(rename = "crossFieldRules", default)]
    pub cross_field_rules: Vec<CrossFieldRuleDef>,
    #[serde(rename = "driftPolicy")]
    pub drift_policy: String, // STRICT | IGNORE_EXTRA | FLEX
    #[serde(rename = "maxQuarantinePct", default = "default_max_quarantine")]
    pub max_quarantine_pct: f64,
}

fn default_max_quarantine() -> f64 {
    100.0
}

#[derive(Debug, Serialize)]
pub struct StreamingChunkStats {
    pub rows_read: u64,
    pub rows_valid: u64,
    pub rows_quarantined: u64,
    pub chunks_flushed: u64,
    pub quality_gate_passed: bool,
}

/// Normalize European decimals (e.g. "1.250,75" -> 1250.75) in zero-copy streaming mode.
pub fn parse_eu_decimal(raw: &str) -> Option<f64> {
    let cleaned = raw
        .trim()
        .replace(['€', '$', '£', ' '], "");
    if cleaned.contains(',') && cleaned.contains('.') {
        cleaned.replace('.', "").replace(',', ".").parse::<f64>().ok()
    } else if cleaned.contains(',') {
        cleaned.replace(',', ".").parse::<f64>().ok()
    } else {
        cleaned.parse::<f64>().ok()
    }
}

/// Normalize European dates ("DD/MM/YYYY" -> "YYYY-MM-DD").
pub fn normalize_eu_date(raw: &str) -> String {
    let s = raw.trim();
    let parts: Vec<&str> = s.split(['/', '-', '.']).collect();
    if parts.len() == 3 && parts[2].len() == 4 && parts[0].len() <= 2 && parts[1].len() <= 2 {
        return format!("{}-{:0>2}-{:0>2}", parts[2], parts[1], parts[0]);
    }
    s.to_string()
}

/// Apply declarative column mappings & transforms to a single raw record.
pub fn apply_mapping(raw: &Map<String, Value>, mappings: &[ColumnMappingDef]) -> Map<String, Value> {
    if mappings.is_empty() {
        return raw.clone();
    }
    let mut out = raw.clone();
    for rule in mappings {
        let mut val = raw
            .get(&rule.source_column)
            .cloned()
            .unwrap_or(Value::Null);
        if val.is_null() {
            if let Some(def) = &rule.default_value {
                val = Value::String(def.clone());
            }
        }
        let transformed = match (rule.transform.as_str(), &val) {
            ("trim", Value::String(s)) => Value::String(s.trim().to_string()),
            ("uppercase", Value::String(s)) => Value::String(s.trim().to_uppercase()),
            ("lowercase", Value::String(s)) => Value::String(s.trim().to_lowercase()),
            ("eu_date", Value::String(s)) => Value::String(normalize_eu_date(s)),
            ("eu_decimal", Value::String(s)) => parse_eu_decimal(s)
                .and_then(serde_json::Number::from_f64)
                .map(Value::Number)
                .unwrap_or_else(|| val.clone()),
            _ => val,
        };
        out.insert(rule.target_field.clone(), transformed);
    }
    out
}

/// A row that passed contract validation: the declared fields with their
/// coerced values, and the undeclared columns kept under the FLEX drift policy.
pub type ValidatedRow = (Map<String, Value>, Map<String, Value>);

/// Validate a single mapped row against the dynamic contract & drift policy.
pub fn validate_row(
    row: &Map<String, Value>,
    spec: &DynamicContractSpec,
) -> Result<ValidatedRow, String> {
    let declared: HashSet<&str> = spec.fields.iter().map(|f| f.name.as_str()).collect();
    let mut extra = Map::new();
    for (k, v) in row {
        if !declared.contains(k.as_str()) {
            if spec.drift_policy == "STRICT" {
                return Err(format!("SCHEMA_DRIFT_EXTRA_COLUMN:{k}"));
            }
            if spec.drift_policy == "FLEX" {
                extra.insert(k.clone(), v.clone());
            }
        }
    }

    let mut validated = Map::new();
    for field in &spec.fields {
        let raw_val = row.get(&field.name);
        let is_missing = match raw_val {
            None | Some(Value::Null) => true,
            Some(Value::String(s)) => s.trim().is_empty(),
            _ => false,
        };
        if is_missing {
            if field.required {
                return Err(format!("MISSING_REQUIRED:{}", field.name));
            }
            validated.insert(field.name.clone(), Value::Null);
            continue;
        }
        let Some(v) = raw_val else {
            continue;
        };
        match field.field_type.as_str() {
            "integer" | "decimal" => {
                let num = match v {
                    Value::Number(n) => n.as_f64(),
                    Value::String(s) => parse_eu_decimal(s),
                    _ => None,
                };
                let n = num.ok_or_else(|| format!("TYPE_MISMATCH:{}", field.name))?;
                if let Some(min) = field.min {
                    if n < min {
                        return Err(format!("RANGE_MIN:{}", field.name));
                    }
                }
                if let Some(max) = field.max {
                    if n > max {
                        return Err(format!("RANGE_MAX:{}", field.name));
                    }
                }
                let json_num = serde_json::Number::from_f64(n)
                    .ok_or_else(|| format!("NON_FINITE:{}", field.name))?;
                validated.insert(field.name.clone(), Value::Number(json_num));
            }
            _ => {
                validated.insert(field.name.clone(), v.clone());
            }
        }
    }

    Ok((validated, extra))
}

/// Constant-memory streaming JSONL/CSV chunk validator for large files (>50 MB, 100k-1M+ rows).
pub fn stream_validate_jsonl_file<F>(
    path: &str,
    spec: &DynamicContractSpec,
    mappings: &[ColumnMappingDef],
    chunk_size: usize,
    mut on_chunk: F,
) -> std::io::Result<StreamingChunkStats>
where
    F: FnMut(&[ValidatedRow]),
{
    let file = File::open(path)?;
    let reader = BufReader::with_capacity(256 * 1024, file);
    let mut chunk = Vec::with_capacity(chunk_size.max(1));
    let mut rows_read = 0u64;
    let mut rows_valid = 0u64;
    let mut rows_quarantined = 0u64;
    let mut chunks_flushed = 0u64;

    for line_res in reader.lines() {
        let line = line_res?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        rows_read += 1;
        match serde_json::from_str::<Map<String, Value>>(trimmed) {
            Ok(raw_map) => {
                let mapped = apply_mapping(&raw_map, mappings);
                match validate_row(&mapped, spec) {
                    Ok(pair) => {
                        rows_valid += 1;
                        chunk.push(pair);
                        if chunk.len() >= chunk_size.max(1) {
                            on_chunk(&chunk);
                            chunk.clear();
                            chunks_flushed += 1;
                        }
                    }
                    Err(_) => {
                        rows_quarantined += 1;
                    }
                }
            }
            Err(_) => {
                rows_quarantined += 1;
            }
        }
    }

    if !chunk.is_empty() {
        on_chunk(&chunk);
        chunks_flushed += 1;
    }

    let quar_pct = if rows_read == 0 {
        0.0
    } else {
        (rows_quarantined as f64 / rows_read as f64) * 100.0
    };

    Ok(StreamingChunkStats {
        rows_read,
        rows_valid,
        rows_quarantined,
        chunks_flushed,
        quality_gate_passed: quar_pct <= spec.max_quarantine_pct,
    })
}
