use crate::schema::validate_sql_identifier;
use crate::validator::QuarantineEntry;
use postgres::Transaction;
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error)]
pub enum QuarantineError {
    #[error("invalid quarantine table name: {0}")]
    InvalidTable(String),
    #[error("PostgreSQL error while writing quarantine rows: {0}")]
    Postgres(#[from] postgres::Error),
}

pub fn write_quarantine_batch(
    tx: &mut Transaction<'_>,
    quarantine_table: &str,
    run_id: Uuid,
    source_id: &str,
    entries: &[QuarantineEntry],
) -> Result<u64, QuarantineError> {
    if entries.is_empty() {
        return Ok(0);
    }
    validate_sql_identifier(quarantine_table).map_err(QuarantineError::InvalidTable)?;

    let sql = format!(
        "INSERT INTO {} (run_id, source_id, row_index, error_code, error_detail, raw_record) \
         VALUES ($1, $2, $3, $4, $5, $6)",
        quarantine_table
    );
    let stmt = tx.prepare(&sql)?;
    let mut inserted: u64 = 0;

    for entry in entries {
        let row_index_i64 = i64::try_from(entry.row_index).unwrap_or(i64::MAX);
        tx.execute(
            &stmt,
            &[
                &run_id,
                &source_id,
                &row_index_i64,
                &entry.error_code,
                &entry.error_detail,
                &entry.raw_record,
            ],
        )?;
        inserted += 1;
    }

    Ok(inserted)
}
