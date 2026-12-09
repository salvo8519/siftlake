/**
 * Runs fn against a fresh in-memory PGlite (PostgreSQL 18) database with all
 * migrations applied and the demo tables seeded, then restores the previous
 * database environment. Shared by the Node test suites.
 */
export async function withFreshPg18<T>(fn: () => Promise<T>): Promise<T> {
  const prevDbUrl = process.env.DATABASE_URL;
  const prevDsn = process.env.COLLECTOR_POSTGRES_DSN;
  const prevPglite = process.env.PGLITE_DATA_DIR;
  const prevSeed = process.env.SEED_DEMO_TABLES;
  delete process.env.DATABASE_URL;
  delete process.env.COLLECTOR_POSTGRES_DSN;
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SEED_DEMO_TABLES = 'true';
  const { closeDb } = await import('../../server/db/client.js');
  const { runMigrations } = await import('../../server/db/migrate.js');
  await closeDb();
  try {
    await runMigrations({ seedDemoTables: true });
    return await fn();
  } finally {
    await closeDb();
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
    if (prevDsn === undefined) delete process.env.COLLECTOR_POSTGRES_DSN;
    else process.env.COLLECTOR_POSTGRES_DSN = prevDsn;
    if (prevPglite === undefined) delete process.env.PGLITE_DATA_DIR;
    else process.env.PGLITE_DATA_DIR = prevPglite;
    if (prevSeed === undefined) delete process.env.SEED_DEMO_TABLES;
    else process.env.SEED_DEMO_TABLES = prevSeed;
  }
}
