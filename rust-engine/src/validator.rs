use crate::parser::RawRow;
use crate::schema::{FieldRule, FieldType, SchemaSpec};
use chrono::{DateTime, NaiveDate, NaiveDateTime, Utc};
use rust_decimal::Decimal;
use serde_json::Value;
use std::collections::BTreeMap;
use std::str::FromStr;

#[derive(Debug, Clone, PartialEq)]
pub enum TypedValue {
    Text(String),
    Decimal(Decimal),
    Integer(i64),
    Date(NaiveDate),
    Timestamp(DateTime<Utc>),
    Boolean(bool),
    Null,
}

#[derive(Debug, Clone)]
pub struct ValidatedRecord {
    pub row_index: u64,
    pub values: BTreeMap<String, TypedValue>,
}

#[derive(Debug, Clone)]
pub struct QuarantineEntry {
    pub row_index: u64,
    pub error_code: String,
    pub error_detail: String,
    pub raw_record: Value,
}

pub fn validate_and_normalize(
    row: RawRow,
    schema: &SchemaSpec,
) -> Result<ValidatedRecord, QuarantineEntry> {
    // 1. Apply column_mapping into canonical column names.
    // Canonical keys present directly in the row are also accepted.
    let mut canonical: BTreeMap<String, Option<String>> = BTreeMap::new();
    for (raw_key, raw_val) in &row.fields {
        if let Some(mapped_target) = schema.column_mapping.get(raw_key) {
            canonical.insert(mapped_target.clone(), raw_val.clone());
        } else {
            canonical
                .entry(raw_key.clone())
                .or_insert_with(|| raw_val.clone());
        }
    }

    // 2. Verify all required columns are present and non-empty.
    for required in &schema.required_columns {
        match canonical.get(required).and_then(|v| v.as_deref()) {
            Some(val) if !val.trim().is_empty() => {}
            _ => {
                return Err(QuarantineEntry {
                    row_index: row.row_index,
                    error_code: "MISSING_REQUIRED_FIELD".to_string(),
                    error_detail: format!("required field '{}' is missing or empty", required),
                    raw_record: row.raw_json,
                });
            }
        }
    }

    // 3. Parse, normalize, and validate each configured field rule.
    let mut typed_values = BTreeMap::new();
    for rule in &schema.rules {
        let raw_opt = canonical.get(&rule.field).and_then(|v| v.as_deref());
        let parsed = match raw_opt {
            None => TypedValue::Null,
            Some(raw_str) => parse_and_check_rule(raw_str.trim(), rule).map_err(|(code, detail)| {
                QuarantineEntry {
                    row_index: row.row_index,
                    error_code: code,
                    error_detail: detail,
                    raw_record: row.raw_json.clone(),
                }
            })?,
        };
        typed_values.insert(rule.field.clone(), parsed);
    }

    Ok(ValidatedRecord {
        row_index: row.row_index,
        values: typed_values,
    })
}

fn parse_and_check_rule(raw: &str, rule: &FieldRule) -> Result<TypedValue, (String, String)> {
    match rule.field_type {
        FieldType::String => {
            let normalized = raw.trim().to_string();
            let char_len = normalized.chars().count();
            if let Some(min_len) = rule.min_len {
                if char_len < min_len {
                    return Err((
                        "STRING_TOO_SHORT".to_string(),
                        format!(
                            "field '{}' length {} is below minimum {}",
                            rule.field, char_len, min_len
                        ),
                    ));
                }
            }
            if let Some(max_len) = rule.max_len {
                if char_len > max_len {
                    return Err((
                        "STRING_TOO_LONG".to_string(),
                        format!(
                            "field '{}' length {} exceeds maximum {}",
                            rule.field, char_len, max_len
                        ),
                    ));
                }
            }
            Ok(TypedValue::Text(normalized))
        }
        FieldType::Decimal => {
            let dec = Decimal::from_str(raw).map_err(|e| {
                (
                    "INVALID_DECIMAL".to_string(),
                    format!("field '{}' value '{}' is not a valid decimal: {}", rule.field, raw, e),
                )
            })?;
            check_numeric_bounds(&rule.field, dec, rule)?;
            Ok(TypedValue::Decimal(dec))
        }
        FieldType::Integer => {
            let num = raw.parse::<i64>().map_err(|e| {
                (
                    "INVALID_INTEGER".to_string(),
                    format!("field '{}' value '{}' is not a valid integer: {}", rule.field, raw, e),
                )
            })?;
            check_numeric_bounds(&rule.field, Decimal::from(num), rule)?;
            Ok(TypedValue::Integer(num))
        }
        FieldType::Date => {
            let fmt = rule.format.as_deref().unwrap_or("%Y-%m-%d");
            let date = NaiveDate::parse_from_str(raw, fmt).map_err(|e| {
                (
                    "INVALID_DATE".to_string(),
                    format!(
                        "field '{}' value '{}' does not match date format '{}': {}",
                        rule.field, raw, fmt, e
                    ),
                )
            })?;
            Ok(TypedValue::Date(date))
        }
        FieldType::Timestamp => {
            let ts = parse_timestamp_utc(raw, rule.format.as_deref()).map_err(|e| {
                (
                    "INVALID_TIMESTAMP".to_string(),
                    format!("field '{}' value '{}' is not a valid timestamp: {}", rule.field, raw, e),
                )
            })?;
            Ok(TypedValue::Timestamp(ts))
        }
        FieldType::Boolean => {
            let parsed = match raw.to_ascii_lowercase().as_str() {
                "true" | "1" | "yes" | "y" => true,
                "false" | "0" | "no" | "n" => false,
                _ => {
                    return Err((
                        "INVALID_BOOLEAN".to_string(),
                        format!("field '{}' value '{}' is not a valid boolean", rule.field, raw),
                    ));
                }
            };
            Ok(TypedValue::Boolean(parsed))
        }
    }
}

fn check_numeric_bounds(field: &str, value: Decimal, rule: &FieldRule) -> Result<(), (String, String)> {
    if let Some(gt) = rule.gt {
        if value <= gt {
            return Err((
                "OUT_OF_RANGE".to_string(),
                format!("field '{}' value {} must be strictly greater than {}", field, value, gt),
            ));
        }
    }
    if let Some(gte) = rule.gte {
        if value < gte {
            return Err((
                "OUT_OF_RANGE".to_string(),
                format!("field '{}' value {} must be >= {}", field, value, gte),
            ));
        }
    }
    if let Some(lt) = rule.lt {
        if value >= lt {
            return Err((
                "OUT_OF_RANGE".to_string(),
                format!("field '{}' value {} must be strictly less than {}", field, value, lt),
            ));
        }
    }
    if let Some(lte) = rule.lte {
        if value > lte {
            return Err((
                "OUT_OF_RANGE".to_string(),
                format!("field '{}' value {} must be <= {}", field, value, lte),
            ));
        }
    }
    Ok(())
}

fn parse_timestamp_utc(raw: &str, custom_format: Option<&str>) -> Result<DateTime<Utc>, String> {
    if let Ok(dt) = DateTime::parse_from_rfc3339(raw) {
        return Ok(dt.with_timezone(&Utc));
    }
    if let Some(fmt) = custom_format {
        if let Ok(dt) = DateTime::parse_from_str(raw, fmt) {
            return Ok(dt.with_timezone(&Utc));
        }
        if let Ok(ndt) = NaiveDateTime::parse_from_str(raw, fmt) {
            return Ok(ndt.and_utc());
        }
    }
    if let Ok(ndt) = NaiveDateTime::parse_from_str(raw, "%Y-%m-%d %H:%M:%S") {
        return Ok(ndt.and_utc());
    }
    Err("expected RFC3339 or configured timestamp format".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sample_real_estate_schema() -> SchemaSpec {
        let mut mapping = BTreeMap::new();
        mapping.insert("codice_immobile".to_string(), "asset_code".to_string());
        mapping.insert("superficie_mq".to_string(), "area_sqm".to_string());
        mapping.insert("prezzo_eur".to_string(), "price_eur".to_string());
        mapping.insert("data_rilevazione".to_string(), "quote_date".to_string());

        SchemaSpec {
            required_columns: vec![
                "asset_code".to_string(),
                "area_sqm".to_string(),
                "price_eur".to_string(),
                "quote_date".to_string(),
            ],
            column_mapping: mapping,
            drift_policy: None,
            quality_gate: None,
            rules: vec![
                FieldRule {
                    field: "asset_code".to_string(),
                    field_type: FieldType::String,
                    min_len: Some(1),
                    max_len: None,
                    gt: None,
                    gte: None,
                    lt: None,
                    lte: None,
                    format: None,
                },
                FieldRule {
                    field: "area_sqm".to_string(),
                    field_type: FieldType::Decimal,
                    min_len: None,
                    max_len: None,
                    gt: Some(Decimal::ZERO),
                    gte: None,
                    lt: None,
                    lte: None,
                    format: None,
                },
                FieldRule {
                    field: "price_eur".to_string(),
                    field_type: FieldType::Decimal,
                    min_len: None,
                    max_len: None,
                    gt: None,
                    gte: Some(Decimal::ZERO),
                    lt: None,
                    lte: None,
                    format: None,
                },
                FieldRule {
                    field: "quote_date".to_string(),
                    field_type: FieldType::Date,
                    min_len: None,
                    max_len: None,
                    gt: None,
                    gte: None,
                    lt: None,
                    lte: None,
                    format: Some("%Y-%m-%d".to_string()),
                },
            ],
        }
    }

    #[test]
    fn validates_and_maps_clean_row() {
        let schema = sample_real_estate_schema();
        let mut fields = BTreeMap::new();
        fields.insert("codice_immobile".to_string(), Some("MI-001".to_string()));
        fields.insert("superficie_mq".to_string(), Some("85.50".to_string()));
        fields.insert("prezzo_eur".to_string(), Some("340000.00".to_string()));
        fields.insert("data_rilevazione".to_string(), Some("2026-11-28".to_string()));

        let row = RawRow {
            row_index: 1,
            fields,
            raw_json: json!({"codice_immobile": "MI-001"}),
        };

        let validated = validate_and_normalize(row, &schema).expect("row should be valid");
        assert_eq!(
            validated.values.get("asset_code"),
            Some(&TypedValue::Text("MI-001".to_string()))
        );
        assert_eq!(
            validated.values.get("area_sqm"),
            Some(&TypedValue::Decimal(Decimal::from_str("85.50").unwrap()))
        );
    }

    #[test]
    fn quarantines_negative_area_and_non_numeric_price() {
        let schema = sample_real_estate_schema();

        let mut bad_area_fields = BTreeMap::new();
        bad_area_fields.insert("codice_immobile".to_string(), Some("MI-002".to_string()));
        bad_area_fields.insert("superficie_mq".to_string(), Some("-12.0".to_string()));
        bad_area_fields.insert("prezzo_eur".to_string(), Some("120000".to_string()));
        bad_area_fields.insert("data_rilevazione".to_string(), Some("2026-11-28".to_string()));

        let err1 = validate_and_normalize(
            RawRow {
                row_index: 2,
                fields: bad_area_fields,
                raw_json: json!({"codice_immobile": "MI-002"}),
            },
            &schema,
        )
        .unwrap_err();
        assert_eq!(err1.error_code, "OUT_OF_RANGE");

        let mut bad_price_fields = BTreeMap::new();
        bad_price_fields.insert("codice_immobile".to_string(), Some("MI-003".to_string()));
        bad_price_fields.insert("superficie_mq".to_string(), Some("70".to_string()));
        bad_price_fields.insert("prezzo_eur".to_string(), Some("N/A".to_string()));
        bad_price_fields.insert("data_rilevazione".to_string(), Some("2026-11-28".to_string()));

        let err2 = validate_and_normalize(
            RawRow {
                row_index: 3,
                fields: bad_price_fields,
                raw_json: json!({"codice_immobile": "MI-003"}),
            },
            &schema,
        )
        .unwrap_err();
        assert_eq!(err2.error_code, "INVALID_DECIMAL");
    }
}
