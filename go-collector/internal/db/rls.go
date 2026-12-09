package db

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/universal-data-collector/go-collector/internal/db/sqlc"
)

const DefaultTenantID = "default"

// NormalizeTenantID resolves an empty tenant identifier to the default workspace.
func NormalizeTenantID(tenantID string) string {
	trimmed := strings.TrimSpace(tenantID)
	if trimmed == "" {
		return DefaultTenantID
	}
	return trimmed
}

// WithTenantTx executes fn inside a PostgreSQL transaction scoped to the non-bypass
// collector_app role with app.tenant_id configured via transaction-local set_config.
func WithTenantTx(ctx context.Context, pool *pgxpool.Pool, tenantID string, fn func(q *sqlc.Queries) error) error {
	resolvedTenant := NormalizeTenantID(tenantID)

	tx, err := pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin tenant transaction: %w", err)
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	if _, err := tx.Exec(ctx, "SET LOCAL ROLE collector_app"); err != nil {
		return fmt.Errorf("set local role collector_app: %w", err)
	}
	if _, err := tx.Exec(ctx, "SELECT set_config('app.tenant_id', $1, true)", resolvedTenant); err != nil {
		return fmt.Errorf("set app.tenant_id: %w", err)
	}

	if err := fn(sqlc.New(tx)); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit tenant transaction: %w", err)
	}
	return nil
}
