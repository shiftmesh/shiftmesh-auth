-- Remove residual privileges on the scheduler summary views.
-- Migration 12 recreates those views after the earlier revoke loop, so hosted
-- default privileges can leave truncate, references, trigger, and maintain.
-- Authenticated query access stays select-only. View definitions, security
-- barrier settings, and scheduler membership filters are not changed.

revoke all on table public.scheduler_coverage_summary from public;
revoke all on table public.scheduler_authorization_summary from public;

do $scheduler_view_grants$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.scheduler_coverage_summary from anon';
    execute 'revoke all on table public.scheduler_authorization_summary from anon';
  end if;

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'revoke all on table public.scheduler_coverage_summary from service_role';
    execute 'revoke all on table public.scheduler_authorization_summary from service_role';
  end if;

  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.scheduler_coverage_summary from authenticated';
    execute 'revoke all on table public.scheduler_authorization_summary from authenticated';
    execute 'grant select on table public.scheduler_coverage_summary to authenticated';
    execute 'grant select on table public.scheduler_authorization_summary to authenticated';
  end if;
end;
$scheduler_view_grants$;
