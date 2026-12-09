-- name: AcquireLock :execrows
INSERT INTO collector_locks (
    tenant_id,
    source_id,
    locked_by,
    acquired_at,
    expires_at,
    active
) VALUES (
    $1,
    $2,
    $3,
    now(),
    now() + make_interval(secs => sqlc.arg(ttl_seconds)::double precision),
    true
)
ON CONFLICT (tenant_id, source_id) DO UPDATE
SET locked_by = EXCLUDED.locked_by,
    acquired_at = EXCLUDED.acquired_at,
    expires_at = EXCLUDED.expires_at,
    active = true
WHERE collector_locks.expires_at <= now()
   OR collector_locks.active = false;

-- name: ReleaseLock :exec
DELETE FROM collector_locks
WHERE tenant_id = $1
  AND source_id = $2
  AND locked_by = $3;
