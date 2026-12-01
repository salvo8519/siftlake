package ledger

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	StatusRunning = "RUNNING"
	StatusSuccess = "SUCCESS"
	StatusPartial = "PARTIAL"
	StatusFailed  = "FAILED"
	StatusSkipped = "SKIPPED"
)

type RunRecord struct {
	RunID           string
	SourceID        string
	PayloadSHA256   string
	StartedAt       time.Time
	FinishedAt      *time.Time
	Status          string
	RowsRead        int64
	RowsValid       int64
	RowsQuarantined int64
	ErrorSummary    *string
}

type RunLedger interface {
	HasCompletedPayload(ctx context.Context, sourceID, payloadSHA256 string) (bool, error)
	InsertRun(ctx context.Context, run RunRecord) error
	CompleteRun(ctx context.Context, runID, status string, rowsRead, rowsValid, rowsQuarantined int64, errorSummary *string) error
}

type PostgresLedger struct {
	pool *pgxpool.Pool
}

func NewPostgresLedger(pool *pgxpool.Pool) *PostgresLedger {
	return &PostgresLedger{pool: pool}
}

func (l *PostgresLedger) HasCompletedPayload(ctx context.Context, sourceID, payloadSHA256 string) (bool, error) {
	const query = `
		SELECT EXISTS (
			SELECT 1
			FROM collector_runs
			WHERE source_id = $1
			  AND payload_sha256 = $2
			  AND status IN ('SUCCESS', 'PARTIAL')
		)
	`
	var exists bool
	if err := l.pool.QueryRow(ctx, query, sourceID, payloadSHA256).Scan(&exists); err != nil {
		return false, fmt.Errorf("check payload idempotency: %w", err)
	}
	return exists, nil
}

func (l *PostgresLedger) InsertRun(ctx context.Context, run RunRecord) error {
	const query = `
		INSERT INTO collector_runs (
			run_id, source_id, payload_sha256, started_at, finished_at,
			status, rows_read, rows_valid, rows_quarantined, error_summary
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
	`
	_, err := l.pool.Exec(
		ctx,
		query,
		run.RunID,
		run.SourceID,
		run.PayloadSHA256,
		run.StartedAt,
		run.FinishedAt,
		run.Status,
		run.RowsRead,
		run.RowsValid,
		run.RowsQuarantined,
		run.ErrorSummary,
	)
	if err != nil {
		return fmt.Errorf("insert collector_runs row %s: %w", run.RunID, err)
	}
	return nil
}

func (l *PostgresLedger) CompleteRun(
	ctx context.Context,
	runID, status string,
	rowsRead, rowsValid, rowsQuarantined int64,
	errorSummary *string,
) error {
	const query = `
		UPDATE collector_runs
		SET finished_at = now(),
		    status = $2,
		    rows_read = $3,
		    rows_valid = $4,
		    rows_quarantined = $5,
		    error_summary = $6
		WHERE run_id = $1
	`
	_, err := l.pool.Exec(ctx, query, runID, status, rowsRead, rowsValid, rowsQuarantined, errorSummary)
	if err != nil {
		return fmt.Errorf("complete collector_runs row %s: %w", runID, err)
	}
	return nil
}
