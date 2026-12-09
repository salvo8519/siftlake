use crate::quarantine::{write_quarantine_batch, QuarantineError};
use crate::schema::{validate_sql_identifier, FieldType, JobSpec, TargetSpec};
use crate::validator::{QuarantineEntry, TypedValue, ValidatedRecord};
use chrono::{DateTime, NaiveDate, Utc};
use rust_decimal::Decimal;
use sqlx::{Connection, PgConnection};
use std::collections::HashMap;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum LoaderError {
    #[error("invalid SQL configuration: {0}")]
    InvalidSql(String),
    #[error("PostgreSQL connection/query error: {0}")]
    Sqlx(#[from] sqlx::Error),
    #[error("quarantine write failed: {0}")]
    Quarantine(#[from] QuarantineError),
}

pub async fn connect_postgres(dsn: &str) -> Result<PgConnection, LoaderError> {
    PgConnection::connect(dsn).await.map_err(LoaderError::Sqlx)
}

/// Builds a deterministic parameterized UPSERT statement for the configured target table,
/// automatically scoping inserts and conflict keys by `tenant_id` for PostgreSQL 18 RLS.
pub fn build_upsert_sql(target: &TargetSpec, data_columns: &[String]) -> Result<String, LoaderError> {
    validate_sql_identifier(&target.table).map_err(LoaderError::InvalidSql)?;
    if data_columns.is_empty() {
        return Err(LoaderError::InvalidSql("data_columns must not be empty".to_string()));
    }
    if target.conflict_columns.is_empty() {
        return Err(LoaderError::InvalidSql("conflict_columns must not be empty".to_string()));
    }

    let mut all_columns: Vec<String> = Vec::with_capacity(data_columns.len() + 3);
    if !data_columns.iter().any(|c| c == "tenant_id") {
        all_columns.push("tenant_id".to_string());
    }
    for col in data_columns {
        validate_sql_identifier(col).map_err(LoaderError::InvalidSql)?;
        all_columns.push(col.clone());
    }
    if !all_columns.iter().any(|c| c == "source_run_id") {
        all_columns.push("source_run_id".to_string());
    }
    if !all_columns.iter().any(|c| c == "updated_at") {
        all_columns.push("updated_at".to_string());
    }

    let mut placeholders: Vec<String> = Vec::with_capacity(all_columns.len());
    let mut param_idx = 1usize;
    for col in &all_columns {
        if col == "updated_at" {
            placeholders.push("now()".to_string());
        } else {
            placeholders.push(format!("${param_idx}"));
            param_idx += 1;
        }
    }

    let mut conflict_cols: Vec<String> = Vec::with_capacity(target.conflict_columns.len() + 1);
    if !target.conflict_columns.iter().any(|c| c == "tenant_id") {
        conflict_cols.push("tenant_id".to_string());
    }
    for col in &target.conflict_columns {
        validate_sql_identifier(col).map_err(LoaderError::InvalidSql)?;
        conflict_cols.push(col.clone());
    }

    let conflict_clause = conflict_cols.join(", ");
    let on_conflict_action = if target.update_columns.is_empty() {
        "DO NOTHING".to_string()
    } else {
        let mut assignments = Vec::with_capacity(target.update_columns.len());
        for col in &target.update_columns {
            validate_sql_identifier(col).map_err(LoaderError::InvalidSql)?;
            if col == "updated_at" {
                assignments.push("updated_at = now()".to_string());
            } else {
                assignments.push(format!("{col} = EXCLUDED.{col}"));
            }
        }
        format!("DO UPDATE SET {}", assignments.join(", "))
    };

    Ok(format!(
        "INSERT INTO {} ({}) VALUES ({}) ON CONFLICT ({}) {}",
        target.table,
        all_columns.join(", "),
        placeholders.join(", "),
        conflict_clause,
        on_conflict_action
    ))
}

/// Deduplicates records sharing the same conflict key within a batch (last-write-wins)
/// so PostgreSQL batch upserts remain deterministic and idempotent.
pub fn deduplicate_batch<'a>(
    records: &'a [ValidatedRecord],
    conflict_columns: &[String],
) -> Vec<&'a ValidatedRecord> {
    let mut index_by_key: HashMap<String, usize> = HashMap::with_capacity(records.len());
    let mut deduped: Vec<&'a ValidatedRecord> = Vec::with_capacity(records.len());

    for rec in records {
        let key = conflict_columns
            .iter()
            .map(|col| match rec.values.get(col) {
                Some(TypedValue::Text(s)) => s.clone(),
                Some(TypedValue::Decimal(d)) => d.to_string(),
                Some(TypedValue::Integer(i)) => i.to_string(),
                Some(TypedValue::Date(d)) => d.to_string(),
                Some(TypedValue::Timestamp(t)) => t.to_rfc3339(),
                Some(TypedValue::Boolean(b)) => b.to_string(),
                _ => String::new(),
            })
            .collect::<Vec<_>>()
            .join("\u{1f}");

        if let Some(&existing_pos) = index_by_key.get(&key) {
            deduped[existing_pos] = rec;
        } else {
            index_by_key.insert(key, deduped.len());
            deduped.push(rec);
        }
    }

    deduped
}

/// Flushes both valid records (via transactional UPSERT) and quarantined records
/// in a single RLS-scoped PostgreSQL 18 transaction (`SET LOCAL ROLE collector_app`).
pub async fn flush_batch(
    conn: &mut PgConnection,
    job: &JobSpec,
    data_columns: &[String],
    valid_records: &[ValidatedRecord],
    quarantine_entries: &[QuarantineEntry],
) -> Result<u64, LoaderError> {
    if valid_records.is_empty() && quarantine_entries.is_empty() {
        return Ok(0);
    }

    let tenant_id = if job.tenant_id.trim().is_empty() {
        "default"
    } else {
        job.tenant_id.trim()
    };

    let mut tx = conn.begin().await?;
    sqlx::query("SET LOCAL ROLE collector_app")
        .execute(&mut *tx)
        .await?;
    sqlx::query("SELECT set_config('app.tenant_id', $1, true)")
        .bind(tenant_id)
        .execute(&mut *tx)
        .await?;

    let mut upserted: u64 = 0;

    if !valid_records.is_empty() {
        let upsert_sql = build_upsert_sql(&job.target, data_columns)?;
        let deduped = deduplicate_batch(valid_records, &job.target.conflict_columns);
        let col_types = job.field_type_map();
        let needs_tenant_bind = !data_columns.iter().any(|c| c == "tenant_id");
        let needs_run_id_bind = !data_columns.iter().any(|c| c == "source_run_id");

        for rec in deduped {
            let mut query = sqlx::query(&upsert_sql);
            if needs_tenant_bind {
                query = query.bind(tenant_id);
            }
            for col in data_columns {
                if col == "updated_at" {
                    continue;
                }
                query = match rec.values.get(col) {
                    Some(TypedValue::Text(s)) => query.bind(Some(s.as_str())),
                    Some(TypedValue::Decimal(d)) => query.bind(Some(*d)),
                    Some(TypedValue::Integer(i)) => query.bind(Some(*i)),
                    Some(TypedValue::Date(d)) => query.bind(Some(*d)),
                    Some(TypedValue::Timestamp(ts)) => query.bind(Some(*ts)),
                    Some(TypedValue::Boolean(b)) => query.bind(Some(*b)),
                    Some(TypedValue::Null) | None => match col_types.get(col) {
                        Some(FieldType::Decimal) => query.bind(Option::<Decimal>::None),
                        Some(FieldType::Integer) => query.bind(Option::<i64>::None),
                        Some(FieldType::Date) => query.bind(Option::<NaiveDate>::None),
                        Some(FieldType::Timestamp) => query.bind(Option::<DateTime<Utc>>::None),
                        Some(FieldType::Boolean) => query.bind(Option::<bool>::None),
                        _ => query.bind(Option::<&str>::None),
                    },
                };
            }
            if needs_run_id_bind {
                query = query.bind(job.run_id);
            }

            let res = query.execute(&mut *tx).await?;
            upserted += res.rows_affected();
        }
    }

    if !quarantine_entries.is_empty() {
        write_quarantine_batch(
            &mut tx,
            &job.target.quarantine_table,
            tenant_id,
            job.run_id,
            &job.source_id,
            quarantine_entries,
        )
        .await?;
    }

    tx.commit().await?;
    Ok(upserted)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    #[test]
    fn builds_parameterized_upsert_sql_deterministically() {
        let target = TargetSpec {
            postgres_dsn: "postgres://localhost/db".to_string(),
            table: "real_estate_assets".to_string(),
            quarantine_table: "quarantine_rows".to_string(),
            conflict_columns: vec!["asset_code".to_string()],
            update_columns: vec![
                "price_eur".to_string(),
                "source_run_id".to_string(),
                "updated_at".to_string(),
            ],
        };
        let cols = vec!["asset_code".to_string(), "price_eur".to_string()];
        let sql = build_upsert_sql(&target, &cols).unwrap();
        assert_eq!(
            sql,
            "INSERT INTO real_estate_assets (tenant_id, asset_code, price_eur, source_run_id, updated_at) \
             VALUES ($1, $2, $3, $4, now()) ON CONFLICT (tenant_id, asset_code) \
             DO UPDATE SET price_eur = EXCLUDED.price_eur, source_run_id = EXCLUDED.source_run_id, updated_at = now()"
        );
    }

    #[test]
    fn deduplicates_records_within_same_batch_last_write_wins() {
        let mut v1 = BTreeMap::new();
        v1.insert("asset_code".to_string(), TypedValue::Text("A-1".to_string()));
        v1.insert("price_eur".to_string(), TypedValue::Integer(100));

        let mut v2 = BTreeMap::new();
        v2.insert("asset_code".to_string(), TypedValue::Text("A-1".to_string()));
        v2.insert("price_eur".to_string(), TypedValue::Integer(250));

        let records = vec![
            ValidatedRecord { row_index: 1, values: v1 },
            ValidatedRecord { row_index: 2, values: v2 },
        ];
        let deduped = deduplicate_batch(&records, &["asset_code".to_string()]);
        assert_eq!(deduped.len(), 1);
        assert_eq!(deduped[0].row_index, 2);
        assert_eq!(deduped[0].values.get("price_eur"), Some(&TypedValue::Integer(250)));
    }
}
