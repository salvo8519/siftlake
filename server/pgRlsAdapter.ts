export interface StorageRuntimeStatus {
  activeEngine: 'sqlite-wal' | 'postgresql-16-rls';
  rlsPolicyReady: boolean;
  rlsSessionVariable: string;
  postgresConfigured: boolean;
  migrationsApplied: string[];
}

export function getStorageRuntimeStatus(): StorageRuntimeStatus {
  const pgDsn = (process.env.POSTGRES_DSN || process.env.DATABASE_URL || '').trim();
  const explicitEngine = (process.env.DB_ENGINE || '').trim().toLowerCase();
  const postgresConfigured = pgDsn.startsWith('postgres://') || pgDsn.startsWith('postgresql://');

  return {
    activeEngine: explicitEngine === 'postgres' && postgresConfigured ? 'postgresql-16-rls' : 'sqlite-wal',
    rlsPolicyReady: true,
    rlsSessionVariable: 'app.tenant_id',
    postgresConfigured,
    migrationsApplied: [
      '001_init.sql',
      '002_multitenant_console.sql',
      '003_rls_security.sql',
    ],
  };
}

/**
 * Generates the parameterized PostgreSQL 16 transaction preamble used by
 * the Docker production worker and PG16 connection pool to enforce Row-Level Security.
 */
export function buildPostgresRlsSessionStatements(tenantId: string): Array<{ sql: string; params: string[] }> {
  return [
    { sql: 'BEGIN', params: [] },
    { sql: "SELECT set_config('app.tenant_id', $1, true)", params: [tenantId] },
  ];
}
