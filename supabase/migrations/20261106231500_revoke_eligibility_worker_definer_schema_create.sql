-- Forward-only privilege tightening for the simulated eligibility worker.
-- The earlier migration grants CREATE on schema public so PostgreSQL will
-- accept ALTER FUNCTION ... OWNER TO eligibility_worker_definer. After that
-- ownership change, the function only inserts and updates existing tables
-- through explicit grants. It does not create objects at runtime.
-- This file does not edit that applied migration.
-- REVOKE is a no-op when the privilege is already absent. A database that
-- has not created the role yet skips the statement.

do $revoke_definer_create$
begin
  if exists (
    select 1 from pg_catalog.pg_roles where rolname = 'eligibility_worker_definer'
  ) then
    execute 'revoke create on schema public from eligibility_worker_definer';
  end if;
  if exists (
    select 1 from pg_catalog.pg_roles where rolname = 'eligibility_worker'
  ) then
    execute 'revoke create on schema public from eligibility_worker';
  end if;
end;
$revoke_definer_create$;
