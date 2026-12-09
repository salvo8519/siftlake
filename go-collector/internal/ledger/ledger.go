package ledger

import (
	"context"
	"fmt"
	"math"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/universal-data-collector/go-collector/internal/db"
	"github.com/universal-data-collector/go-collector/internal/db/sqlc"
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
	pool     *pgxpool.Pool
	tenantID string
}

func NewPostgresLedger(pool *pgxpool.Pool) *PostgresLedger {
	return NewPostgresLedgerForTenant(pool, db.DefaultTenantID)
}

func NewPostgresLedgerForTenant(pool *pgxpool.Pool, tenantID string) *PostgresLedger {
	return &PostgresLedger{
		pool:     pool,
		tenantID: db.NormalizeTenantID(tenantID),
	}
}

func clampInt32(v int64) int32 {
	if v > math.MaxInt32 {
		return math.MaxInt32
	}
	if v < math.MinInt32 {
		return math.MinInt32
	}
	return int32(v)
}

func (l *PostgresLedger) HasCompletedPayload(ctx context.Context, sourceID, payloadSHA256 string) (bool, error) {
	var exists bool
	err := db.WithTenantTx(ctx, l.pool, l.tenantID, func(q *sqlc.Queries) error {
		var qErr error
		exists, qErr = q.HasCompletedPayload(ctx, sqlc.HasCompletedPayloadParams{
			TenantID:      l.tenantID,
			SourceID:      sourceID,
			PayloadSha256: payloadSHA256,
		})
		return qErr
	})
	if err != nil {
		return false, fmt.Errorf("check payload idempotency: %w", err)
	}
	return exists, nil
}

func (l *PostgresLedger) InsertRun(ctx context.Context, run RunRecord) error {
	parsedRunID, err := uuid.Parse(run.RunID)
	if err != nil {
		return fmt.Errorf("invalid run_id UUID %q: %w", run.RunID, err)
	}
	err = db.WithTenantTx(ctx, l.pool, l.tenantID, func(q *sqlc.Queries) error {
		return q.InsertRun(ctx, sqlc.InsertRunParams{
			RunID:           parsedRunID,
			TenantID:        l.tenantID,
			SourceID:        run.SourceID,
			PayloadSha256:   run.PayloadSHA256,
			StartedAt:       run.StartedAt,
			FinishedAt:      run.FinishedAt,
			Status:          run.Status,
			RowsRead:        clampInt32(run.RowsRead),
			RowsValid:       clampInt32(run.RowsValid),
			RowsQuarantined: clampInt32(run.RowsQuarantined),
			ErrorSummary:    run.ErrorSummary,
		})
	})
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
	parsedRunID, err := uuid.Parse(runID)
	if err != nil {
		return fmt.Errorf("invalid run_id UUID %q: %w", runID, err)
	}
	err = db.WithTenantTx(ctx, l.pool, l.tenantID, func(q *sqlc.Queries) error {
		return q.CompleteRun(ctx, sqlc.CompleteRunParams{
			TenantID:        l.tenantID,
			RunID:           parsedRunID,
			Status:          status,
			RowsRead:        clampInt32(rowsRead),
			RowsValid:       clampInt32(rowsValid),
			RowsQuarantined: clampInt32(rowsQuarantined),
			ErrorSummary:    errorSummary,
		})
	})
	if err != nil {
		return fmt.Errorf("complete collector_runs row %s: %w", runID, err)
	}
	return nil
}
