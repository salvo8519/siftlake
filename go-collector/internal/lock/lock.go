package lock

import (
	"context"
	"fmt"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/universal-data-collector/go-collector/internal/db"
	"github.com/universal-data-collector/go-collector/internal/db/sqlc"
)

// Locker coordinates exclusive execution per source_id with TTL lease expiration.
type Locker interface {
	Acquire(ctx context.Context, sourceID, ownerID string, ttl time.Duration) (bool, error)
	Release(ctx context.Context, sourceID, ownerID string) error
}

// PostgresLocker implements distributed lease locks on the collector_locks table
// using sqlc queries inside RLS-scoped transactions.
type PostgresLocker struct {
	pool     *pgxpool.Pool
	tenantID string
}

func NewPostgresLocker(pool *pgxpool.Pool) *PostgresLocker {
	return NewPostgresLockerForTenant(pool, db.DefaultTenantID)
}

func NewPostgresLockerForTenant(pool *pgxpool.Pool, tenantID string) *PostgresLocker {
	return &PostgresLocker{
		pool:     pool,
		tenantID: db.NormalizeTenantID(tenantID),
	}
}

func (l *PostgresLocker) Acquire(ctx context.Context, sourceID, ownerID string, ttl time.Duration) (bool, error) {
	if ttl <= 0 {
		ttl = 5 * time.Minute
	}
	var rowsAffected int64
	err := db.WithTenantTx(ctx, l.pool, l.tenantID, func(q *sqlc.Queries) error {
		var qErr error
		rowsAffected, qErr = q.AcquireLock(ctx, sqlc.AcquireLockParams{
			TenantID:   l.tenantID,
			SourceID:   sourceID,
			LockedBy:   ownerID,
			TtlSeconds: ttl.Seconds(),
		})
		return qErr
	})
	if err != nil {
		return false, fmt.Errorf("acquire lock for %q: %w", sourceID, err)
	}
	return rowsAffected == 1, nil
}

func (l *PostgresLocker) Release(ctx context.Context, sourceID, ownerID string) error {
	err := db.WithTenantTx(ctx, l.pool, l.tenantID, func(q *sqlc.Queries) error {
		return q.ReleaseLock(ctx, sqlc.ReleaseLockParams{
			TenantID: l.tenantID,
			SourceID: sourceID,
			LockedBy: ownerID,
		})
	})
	if err != nil {
		return fmt.Errorf("release lock for %q: %w", sourceID, err)
	}
	return nil
}

// MemoryLocker mirrors PostgresLocker semantics in memory for deterministic race testing.
type MemoryLocker struct {
	mu    sync.Mutex
	locks map[string]memEntry
	now   func() time.Time
}

type memEntry struct {
	owner     string
	expiresAt time.Time
}

func NewMemoryLocker(nowFn func() time.Time) *MemoryLocker {
	if nowFn == nil {
		nowFn = time.Now
	}
	return &MemoryLocker{
		locks: make(map[string]memEntry),
		now:   nowFn,
	}
}

func (m *MemoryLocker) Acquire(_ context.Context, sourceID, ownerID string, ttl time.Duration) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	current := m.now()
	if existing, ok := m.locks[sourceID]; ok && existing.expiresAt.After(current) {
		return false, nil
	}
	m.locks[sourceID] = memEntry{
		owner:     ownerID,
		expiresAt: current.Add(ttl),
	}
	return true, nil
}

func (m *MemoryLocker) Release(_ context.Context, sourceID, ownerID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	if existing, ok := m.locks[sourceID]; ok && existing.owner == ownerID {
		delete(m.locks, sourceID)
	}
	return nil
}
