package lock

import (
	"context"
	"fmt"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Locker coordinates exclusive execution per source_id with TTL lease expiration.
type Locker interface {
	Acquire(ctx context.Context, sourceID, ownerID string, ttl time.Duration) (bool, error)
	Release(ctx context.Context, sourceID, ownerID string) error
}

// PostgresLocker implements distributed lease locks on the collector_locks table.
type PostgresLocker struct {
	pool *pgxpool.Pool
}

func NewPostgresLocker(pool *pgxpool.Pool) *PostgresLocker {
	return &PostgresLocker{pool: pool}
}

func (l *PostgresLocker) Acquire(ctx context.Context, sourceID, ownerID string, ttl time.Duration) (bool, error) {
	if ttl <= 0 {
		ttl = 5 * time.Minute
	}
	const query = `
		INSERT INTO collector_locks (source_id, locked_by, acquired_at, expires_at)
		VALUES ($1, $2, now(), now() + make_interval(secs => $3))
		ON CONFLICT (source_id) DO UPDATE
		SET locked_by = EXCLUDED.locked_by,
		    acquired_at = EXCLUDED.acquired_at,
		    expires_at = EXCLUDED.expires_at
		WHERE collector_locks.expires_at <= now()
	`
	tag, err := l.pool.Exec(ctx, query, sourceID, ownerID, ttl.Seconds())
	if err != nil {
		return false, fmt.Errorf("acquire lock for %q: %w", sourceID, err)
	}
	return tag.RowsAffected() == 1, nil
}

func (l *PostgresLocker) Release(ctx context.Context, sourceID, ownerID string) error {
	const query = `DELETE FROM collector_locks WHERE source_id = $1 AND locked_by = $2`
	if _, err := l.pool.Exec(ctx, query, sourceID, ownerID); err != nil {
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
