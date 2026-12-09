-- Row-Level Security applies to `collector_app`, not to the table owner.
--
-- 0001 enabled and FORCED RLS on every protected table, with policies written only
-- `TO collector_app`. FORCE extends RLS to the table owner, which then matches no policy
-- and is denied everything. The owner is the login role that runs migrations and the
-- system transactions (`withSystemTx`: bootstrap seed, login, session and API-key lookup,
-- KMS key ring). A superuser bypasses RLS regardless of FORCE, so PGlite, the default
-- Docker image and CI never showed the problem; with a non-superuser owner (managed
-- PostgreSQL such as Cloud SQL) the console could not even seed its first tenant.
--
-- Without FORCE the model is the same everywhere: tenant traffic runs as collector_app
-- (NOBYPASSRLS, fail-closed policies on app.tenant_id), system work runs as the owner.
DO $$
DECLARE
  tbl regclass;
BEGIN
  FOR tbl IN
    SELECT c.oid::regclass
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relforcerowsecurity
  LOOP
    EXECUTE format('ALTER TABLE %s NO FORCE ROW LEVEL SECURITY', tbl);
  END LOOP;
END
$$;
