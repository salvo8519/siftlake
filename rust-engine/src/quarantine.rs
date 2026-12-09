use crate::schema::validate_sql_identifier;
use crate::validator::QuarantineEntry;
use sqlx::{Postgres, Transaction};
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error)]
pub enum QuarantineError {
    #[error("invalid quarantine table name: {0}")]
    InvalidTable(String),
    #[error("PostgreSQL error while writing quarantine rows: {0}")]
    Sqlx(#[from] sqlx::Error),
}

/// Inserts quarantined rows inside the caller's RLS-scoped PostgreSQL transaction,
/// matching the canonical `quarantine_rows` schema in `migrations/0000_baseline.sql`.
pub async fn write_quarantine_batch(
    tx: &mut Transaction<'_, Postgres>,
    quarantine_table: &str,
    tenant_id: &str,
    run_id: Uuid,
    source_id: &str,
    entries: &[QuarantineEntry],
) -> Result<u64, QuarantineError> {
    if entries.is_empty() {
        return Ok(0);
    }
    validate_sql_identifier(quarantine_table).map_err(QuarantineError::InvalidTable)?;

    let sql = format!(
        "INSERT INTO {quarantine_table} (tenant_id, run_id, source_id, row_index, error_code, error_detail, raw_record) \
         VALUES ($1, $2, $3, $4, $5, $6, $7)"
    );
    let mut inserted: u64 = 0;

    for entry in entries {
        let row_index_i32 = i32::try_from(entry.row_index).unwrap_or(i32::MAX);
        sqlx::query(&sql)
            .bind(tenant_id)
            .bind(run_id)
            .bind(source_id)
            .bind(row_index_i32)
            .bind(&entry.error_code)
            .bind(&entry.error_detail)
            .bind(&entry.raw_record)
            .execute(&mut **tx)
            .await?;
        inserted += 1;
    }

    Ok(inserted)
}
