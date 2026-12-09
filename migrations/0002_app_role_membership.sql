-- Lets the login role that runs the console switch to `collector_app`.
--
-- Every tenant transaction starts with `SET LOCAL ROLE collector_app` (server/db/rls.ts).
-- A superuser can always do that, which is why PGlite and the default Docker image work
-- without this grant. A login role without SUPERUSER (managed PostgreSQL such as Cloud SQL,
-- or a dedicated owner role) needs an explicit membership with the SET option: on
-- PostgreSQL 16 and later, creating a role with CREATEROLE grants ADMIN on it but not SET.
--
-- The console and `npm run db:migrate` connect with the same DATABASE_URL, so the member is
-- the current user. INHERIT FALSE keeps the login role from gaining collector_app privileges
-- implicitly: it only acts as collector_app inside the transactions that switch to it.
DO $$
BEGIN
  IF NOT pg_has_role(current_user, 'collector_app', 'SET') THEN
    BEGIN
      EXECUTE format('GRANT collector_app TO %I WITH INHERIT FALSE, SET TRUE', current_user);
    EXCEPTION WHEN insufficient_privilege THEN
      -- collector_app was created by another owner on this server (cluster-wide role).
      -- Fail with the exact fix instead of letting the console fail on every tenant request.
      RAISE EXCEPTION 'role % cannot switch to collector_app', current_user
        USING HINT = format(
          'Run as a role with ADMIN on collector_app (for example the server administrator): GRANT collector_app TO %I WITH INHERIT FALSE, SET TRUE; then run npm run db:migrate again.',
          current_user);
    END;
  END IF;
END
$$;
