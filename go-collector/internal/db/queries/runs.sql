-- name: HasCompletedPayload :one
SELECT EXISTS (
    SELECT 1
    FROM collector_runs
    WHERE tenant_id = $1
      AND source_id = $2
      AND payload_sha256 = $3
      AND status IN ('SUCCESS', 'PARTIAL')
) AS completed;

-- name: InsertRun :exec
INSERT INTO collector_runs (
    run_id,
    tenant_id,
    source_id,
    payload_sha256,
    started_at,
    finished_at,
    status,
    rows_read,
    rows_valid,
    rows_quarantined,
    error_summary
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
);

-- name: CompleteRun :exec
UPDATE collector_runs
SET finished_at = now(),
    status = $3,
    rows_read = $4,
    rows_valid = $5,
    rows_quarantined = $6,
    error_summary = $7
WHERE tenant_id = $1
  AND run_id = $2;
