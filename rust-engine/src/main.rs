#[allow(dead_code)]
mod contract;
mod loader;
mod parser;
mod quarantine;
mod schema;
mod validator;

use clap::Parser;
use loader::{connect_postgres, deduplicate_batch, flush_batch};
use parser::stream_input;
use schema::{
    log_stderr, EngineErrorDetail, EngineReport, JobSpec, RunStatus, CONTRACT_VERSION,
};
use serde_json::json;
use std::fs;
use std::io::{self, Read};
use std::process::ExitCode;
use std::time::Instant;
use uuid::Uuid;
use validator::{validate_and_normalize, QuarantineEntry, ValidatedRecord};

#[derive(Parser, Debug)]
#[command(
    name = "rust-engine",
    version,
    about = "Streaming validator and PostgreSQL batch loader for Universal Data Collector"
)]
struct Cli {
    /// Path to the JSON job specification file (omit or pass '-' to read from stdin)
    #[arg(long)]
    job_file: Option<String>,

    /// Validate and stream records without writing to PostgreSQL
    #[arg(long, default_value_t = false)]
    dry_run: bool,
}

fn main() -> ExitCode {
    let cli = Cli::parse();
    let started = Instant::now();

    let raw_job = match read_job_payload(cli.job_file.as_deref()) {
        Ok(content) => content,
        Err(err) => {
            emit_fatal_report(
                Uuid::nil(),
                "unknown",
                started,
                "JOB_READ_ERROR",
                &err,
                None,
            );
            return ExitCode::from(1);
        }
    };

    let job: JobSpec = match serde_json::from_str(&raw_job) {
        Ok(spec) => spec,
        Err(err) => {
            emit_fatal_report(
                Uuid::nil(),
                "unknown",
                started,
                "JOB_JSON_INVALID",
                "failed to deserialize job contract JSON",
                Some(err.to_string()),
            );
            return ExitCode::from(1);
        }
    };

    if let Err(err) = job.validate_contract() {
        emit_fatal_report(
            job.run_id,
            &job.source_id,
            started,
            "CONTRACT_VALIDATION_ERROR",
            &err,
            None,
        );
        return ExitCode::from(1);
    }

    log_stderr(
        "info",
        &job.source_id,
        Some(job.run_id),
        "starting streaming ingestion",
        json!({
            "format": job.input.format,
            "batch_size": job.input.batch_size,
            "target_table": job.target.table,
            "dry_run": cli.dry_run
        }),
    );

    match execute_job(&job, cli.dry_run, started) {
        Ok(report) => {
            let exit_failed = report.status == RunStatus::Failed;
            log_stderr(
                if exit_failed { "error" } else if report.status == RunStatus::Partial { "warn" } else { "info" },
                &job.source_id,
                Some(job.run_id),
                "ingestion finished",
                json!({
                    "status": report.status,
                    "rows_read": report.rows_read,
                    "rows_valid": report.rows_valid,
                    "rows_quarantined": report.rows_quarantined,
                    "rows_upserted": report.rows_upserted,
                    "batches_executed": report.batches_executed,
                    "duration_ms": report.duration_ms
                }),
            );
            print_report_json(&report);
            if exit_failed {
                ExitCode::from(1)
            } else {
                ExitCode::SUCCESS
            }
        }
        Err((code, message, details)) => {
            emit_fatal_report(job.run_id, &job.source_id, started, &code, &message, details);
            ExitCode::from(1)
        }
    }
}

fn read_job_payload(path: Option<&str>) -> Result<String, String> {
    match path {
        Some(p) if p != "-" => {
            fs::read_to_string(p).map_err(|e| format!("unable to read job file '{}': {}", p, e))
        }
        _ => {
            let mut buf = String::new();
            io::stdin()
                .read_to_string(&mut buf)
                .map_err(|e| format!("unable to read job JSON from stdin: {}", e))?;
            Ok(buf)
        }
    }
}

fn execute_job(
    job: &JobSpec,
    dry_run: bool,
    started: Instant,
) -> Result<EngineReport, (String, String, Option<String>)> {
    let mut pg_client = if dry_run {
        None
    } else {
        Some(connect_postgres(&job.target.postgres_dsn).map_err(|e| {
            (
                "POSTGRES_CONNECT_ERROR".to_string(),
                "failed to connect to PostgreSQL".to_string(),
                Some(e.to_string()),
            )
        })?)
    };

    let data_columns = job.canonical_data_columns();
    let batch_size = job.input.batch_size;

    let mut valid_buf: Vec<ValidatedRecord> = Vec::with_capacity(batch_size);
    let mut quarantine_buf: Vec<QuarantineEntry> = Vec::with_capacity(batch_size);

    let mut rows_read: u64 = 0;
    let mut rows_valid: u64 = 0;
    let mut rows_quarantined: u64 = 0;
    let mut rows_upserted: u64 = 0;
    let mut batches_executed: u64 = 0;

    let stream_res = stream_input(&job.input, |record_result| {
        rows_read += 1;
        match record_result {
            Ok(raw_row) => match validate_and_normalize(raw_row, &job.schema) {
                Ok(valid) => {
                    rows_valid += 1;
                    valid_buf.push(valid);
                }
                Err(q_entry) => {
                    rows_quarantined += 1;
                    log_stderr(
                        "warn",
                        &job.source_id,
                        Some(job.run_id),
                        "row routed to quarantine",
                        json!({
                            "row_index": q_entry.row_index,
                            "error_code": q_entry.error_code,
                            "error_detail": q_entry.error_detail
                        }),
                    );
                    quarantine_buf.push(q_entry);
                }
            },
            Err(parse_err) => {
                rows_quarantined += 1;
                log_stderr(
                    "warn",
                    &job.source_id,
                    Some(job.run_id),
                    "parse error routed to quarantine",
                    json!({
                        "row_index": parse_err.row_index,
                        "error_code": parse_err.error_code,
                        "error_detail": parse_err.error_detail
                    }),
                );
                quarantine_buf.push(QuarantineEntry {
                    row_index: parse_err.row_index,
                    error_code: parse_err.error_code,
                    error_detail: parse_err.error_detail,
                    raw_record: parse_err.raw_record,
                });
            }
        }

        if valid_buf.len() + quarantine_buf.len() >= batch_size {
            let affected = flush_chunk(
                &mut pg_client,
                job,
                &data_columns,
                &valid_buf,
                &quarantine_buf,
            )?;
            rows_upserted += affected;
            batches_executed += 1;
            valid_buf.clear();
            quarantine_buf.clear();
        }
        Ok(())
    });

    if let Err(err) = stream_res {
        return Err((
            "STREAM_PROCESSING_ERROR".to_string(),
            "failed while streaming or flushing batch".to_string(),
            Some(err.to_string()),
        ));
    }

    if !valid_buf.is_empty() || !quarantine_buf.is_empty() {
        let affected = flush_chunk(
            &mut pg_client,
            job,
            &data_columns,
            &valid_buf,
            &quarantine_buf,
        )
        .map_err(|e| {
            (
                "POSTGRES_FLUSH_ERROR".to_string(),
                "failed to commit final batch to PostgreSQL".to_string(),
                Some(e),
            )
        })?;
        rows_upserted += affected;
        batches_executed += 1;
    }

    let duration_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    let (status, error) = if rows_quarantined == 0 {
        (RunStatus::Success, None)
    } else if rows_valid > 0 {
        (RunStatus::Partial, None)
    } else {
        (
            RunStatus::Failed,
            Some(EngineErrorDetail {
                code: "ALL_ROWS_QUARANTINED".to_string(),
                message: "all rows in input failed schema validation".to_string(),
                details: Some(format!("rows_quarantined={}", rows_quarantined)),
            }),
        )
    };

    Ok(EngineReport {
        contract_version: CONTRACT_VERSION.to_string(),
        run_id: job.run_id,
        source_id: job.source_id.clone(),
        status,
        rows_read,
        rows_valid,
        rows_quarantined,
        rows_upserted,
        batches_executed,
        duration_ms,
        error,
    })
}

fn flush_chunk(
    pg_client: &mut Option<postgres::Client>,
    job: &JobSpec,
    data_columns: &[String],
    valid_buf: &[ValidatedRecord],
    quarantine_buf: &[QuarantineEntry],
) -> Result<u64, String> {
    if let Some(client) = pg_client.as_mut() {
        flush_batch(client, job, data_columns, valid_buf, quarantine_buf).map_err(|e| e.to_string())
    } else {
        let deduped = deduplicate_batch(valid_buf, &job.target.conflict_columns);
        Ok(deduped.len() as u64)
    }
}

fn emit_fatal_report(
    run_id: Uuid,
    source_id: &str,
    started: Instant,
    code: &str,
    message: &str,
    details: Option<String>,
) {
    log_stderr(
        "error",
        source_id,
        if run_id.is_nil() { None } else { Some(run_id) },
        message,
        json!({ "error_code": code, "details": details }),
    );
    let report = EngineReport {
        contract_version: CONTRACT_VERSION.to_string(),
        run_id,
        source_id: source_id.to_string(),
        status: RunStatus::Failed,
        rows_read: 0,
        rows_valid: 0,
        rows_quarantined: 0,
        rows_upserted: 0,
        batches_executed: 0,
        duration_ms: u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
        error: Some(EngineErrorDetail {
            code: code.to_string(),
            message: message.to_string(),
            details,
        }),
    };
    print_report_json(&report);
}

fn print_report_json(report: &EngineReport) {
    match serde_json::to_string(report) {
        Ok(serialized) => println!("{}", serialized),
        Err(err) => {
            log_stderr(
                "error",
                &report.source_id,
                Some(report.run_id),
                "failed to serialize EngineReport",
                json!({ "error": err.to_string() }),
            );
            println!(
                r#"{{"contract_version":"{}","run_id":"{}","source_id":"{}","status":"FAILED","rows_read":0,"rows_valid":0,"rows_quarantined":0,"rows_upserted":0,"batches_executed":0,"duration_ms":0,"error":{{"code":"REPORT_SERIALIZE_ERROR","message":"failed to serialize report"}}}}"#,
                CONTRACT_VERSION, report.run_id, report.source_id
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rust_decimal::Decimal;
    use schema::{CsvOptions, FieldRule, FieldType, InputFormat, InputSpec, SchemaSpec, TargetSpec};
    use std::collections::BTreeMap;
    use std::io::Write;
    use tempfile::NamedTempFile;

    #[test]
    fn dry_run_processes_dirty_csv_into_partial_status() {
        let mut csv_file = NamedTempFile::new().unwrap();
        writeln!(
            csv_file,
            "codice_immobile,codice_comune,zona_omi,tipologia,superficie_mq,prezzo_eur,data_rilevazione"
        )
        .unwrap();
        writeln!(csv_file, "RE-001,F205,B1,Residenziale,92.5,410000,2026-11-20").unwrap();
        writeln!(csv_file, "RE-002,F205,B2,Residenziale,-15,200000,2026-11-20").unwrap();
        writeln!(csv_file, "RE-003,H501,C1,Ufficio,140,non_numerico,2026-11-20").unwrap();
        writeln!(csv_file, "RE-001,F205,B1,Residenziale,92.5,415000,2026-11-21").unwrap();

        let mut mapping = BTreeMap::new();
        mapping.insert("codice_immobile".into(), "asset_code".into());
        mapping.insert("codice_comune".into(), "municipality_code".into());
        mapping.insert("zona_omi".into(), "zone_code".into());
        mapping.insert("tipologia".into(), "property_type".into());
        mapping.insert("superficie_mq".into(), "area_sqm".into());
        mapping.insert("prezzo_eur".into(), "price_eur".into());
        mapping.insert("data_rilevazione".into(), "quote_date".into());

        let job = JobSpec {
            contract_version: "1.0".into(),
            run_id: Uuid::new_v4(),
            source_id: "public_csv_feed".into(),
            payload_sha256: "abc123".into(),
            raw_object_uri: "s3://collector-raw/raw/public_csv_feed/2026-11-28/test.csv".into(),
            input: InputSpec {
                file_path: csv_file.path().to_string_lossy().into_owned(),
                format: InputFormat::Csv,
                csv_options: CsvOptions::default(),
                batch_size: 10,
            },
            target: TargetSpec {
                postgres_dsn: "postgres://unused".into(),
                table: "real_estate_assets".into(),
                quarantine_table: "quarantine_rows".into(),
                conflict_columns: vec!["asset_code".into()],
                update_columns: vec!["price_eur".into(), "source_run_id".into(), "updated_at".into()],
            },
            schema: SchemaSpec {
                required_columns: vec![
                    "asset_code".into(),
                    "municipality_code".into(),
                    "zone_code".into(),
                    "property_type".into(),
                    "area_sqm".into(),
                    "price_eur".into(),
                    "quote_date".into(),
                ],
                column_mapping: mapping,
                drift_policy: None,
                quality_gate: None,
                rules: vec![
                    FieldRule { field: "asset_code".into(), field_type: FieldType::String, min_len: Some(1), max_len: None, gt: None, gte: None, lt: None, lte: None, format: None },
                    FieldRule { field: "municipality_code".into(), field_type: FieldType::String, min_len: Some(1), max_len: None, gt: None, gte: None, lt: None, lte: None, format: None },
                    FieldRule { field: "zone_code".into(), field_type: FieldType::String, min_len: Some(1), max_len: None, gt: None, gte: None, lt: None, lte: None, format: None },
                    FieldRule { field: "property_type".into(), field_type: FieldType::String, min_len: Some(1), max_len: None, gt: None, gte: None, lt: None, lte: None, format: None },
                    FieldRule { field: "area_sqm".into(), field_type: FieldType::Decimal, min_len: None, max_len: None, gt: Some(Decimal::ZERO), gte: None, lt: None, lte: None, format: None },
                    FieldRule { field: "price_eur".into(), field_type: FieldType::Decimal, min_len: None, max_len: None, gt: None, gte: Some(Decimal::ZERO), lt: None, lte: None, format: None },
                    FieldRule { field: "quote_date".into(), field_type: FieldType::Date, min_len: None, max_len: None, gt: None, gte: None, lt: None, lte: None, format: Some("%Y-%m-%d".into()) },
                ],
            },
        };

        let report = execute_job(&job, true, Instant::now()).unwrap();
        assert_eq!(report.status, RunStatus::Partial);
        assert_eq!(report.rows_read, 4);
        assert_eq!(report.rows_valid, 2);
        assert_eq!(report.rows_quarantined, 2);
        assert_eq!(report.rows_upserted, 1); // RE-001 deduplicated within same batch
        assert_eq!(report.batches_executed, 1);
    }
}
