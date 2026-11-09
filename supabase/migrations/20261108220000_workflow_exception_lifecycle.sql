-- Durable workflow exceptions. This migration does not activate a worker or resolve missing evidence.
-- It is not applied to a hosted database by this change.

create table public.workflow_exceptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  workflow_job_id uuid not null,
  category text not null,
  stage text not null,
  opened_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolution text,
  actor_member_id uuid,
  constraint workflow_exceptions_job_fk
    foreign key (workflow_job_id, organization_id)
    references public.workflow_jobs (id, organization_id)
    on delete restrict,
  constraint workflow_exceptions_category_check check (
    category in (
      'abandoned_lease',
      'transient',
      'retry_exhausted',
      'permanent',
      'missing_eligibility',
      'conflicting_eligibility',
      'outdated_eligibility',
      'unverifiable',
      'missing_documentation'
    )
  ),
  constraint workflow_exceptions_resolution_check check (
    resolution is null or resolution in ('verified_state', 'authorized')
  ),
  constraint workflow_exceptions_identity unique (organization_id, workflow_job_id, category)
);

create unique index workflow_exceptions_open_unique
  on public.workflow_exceptions (organization_id, workflow_job_id, category)
  where resolved_at is null;

create table public.workflow_exception_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  workflow_exception_id uuid not null references public.workflow_exceptions (id) on delete restrict,
  action text not null,
  category text not null,
  actor_member_id uuid,
  occurred_at timestamptz not null default now(),
  constraint workflow_exception_events_action_check check (
    action in ('created', 'updated', 'resolved', 'reopened')
  )
);

create index workflow_exception_events_org_idx
  on public.workflow_exception_events (organization_id, occurred_at);

create function app_private.audit_workflow_exception_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action text;
begin
  if tg_op = 'INSERT' then
    v_action := 'created';
  elsif old.resolved_at is null and new.resolved_at is not null then
    v_action := 'resolved';
  elsif old.resolved_at is not null and new.resolved_at is null then
    v_action := 'reopened';
  else
    v_action := 'updated';
  end if;
  insert into public.workflow_exception_events (
    organization_id, workflow_exception_id, action, category, actor_member_id
  ) values (
    new.organization_id, new.id, v_action, new.category, new.actor_member_id
  );
  return new;
end;
$$;

revoke all on function app_private.audit_workflow_exception_change() from public, anon, authenticated, service_role, workflow_worker;

create function app_private.sync_workflow_exception_from_job()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_desired text;
begin
  if new.state = 'needs_review' and new.failure_category in (
    'missing_eligibility', 'conflicting_eligibility', 'outdated_eligibility', 'unverifiable', 'missing_documentation'
  ) then
    v_desired := new.failure_category;
  elsif new.state = 'failed' and new.failure_category = 'retry_exhausted' then
    v_desired := 'retry_exhausted';
  elsif new.state = 'failed' and new.failure_category = 'permanent' then
    v_desired := 'permanent';
  elsif new.state = 'retry_wait' and new.failure_category = 'transient' then
    v_desired := 'transient';
  elsif new.state = 'running' and (new.lease_expires_at is null or new.lease_expires_at <= pg_catalog.now()) then
    v_desired := 'abandoned_lease';
  else
    v_desired := null;
  end if;

  if v_desired is not null then
    insert into public.workflow_exceptions (
      organization_id, workflow_job_id, category, stage, actor_member_id
    ) values (
      new.organization_id, new.id, v_desired, new.stage, null
    )
    on conflict (organization_id, workflow_job_id, category) do update
    set stage = excluded.stage,
        resolved_at = null,
        resolution = null,
        actor_member_id = null,
        updated_at = pg_catalog.now()
    where public.workflow_exceptions.resolved_at is not null
       or public.workflow_exceptions.stage is distinct from excluded.stage;
  end if;

  update public.workflow_exceptions
  set resolved_at = pg_catalog.now(),
      resolution = 'verified_state',
      actor_member_id = null,
      updated_at = pg_catalog.now()
  where organization_id = new.organization_id
    and workflow_job_id = new.id
    and resolved_at is null
    and category in ('transient', 'abandoned_lease')
    and category is distinct from v_desired;

  return new;
end;
$$;

revoke all on function app_private.sync_workflow_exception_from_job() from public, anon, authenticated, service_role, workflow_worker;

create function public.resolve_workflow_exception(
  p_organization_id uuid,
  p_exception_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_category text;
begin
  if p_organization_id is null
     or auth.uid() is null
     or app_private.is_administrator(p_organization_id) is distinct from true then
    raise exception 'administrator authorization is required'
      using errcode = '42501';
  end if;
  select m.id into v_actor
  from public.organization_members m
  where m.organization_id = p_organization_id
    and m.profile_id = auth.uid()
    and m.status = 'active'
    and m.role = 'administrator'
  limit 1;
  if v_actor is null then
    raise exception 'administrator authorization is required'
      using errcode = '42501';
  end if;
  select category into v_category
  from public.workflow_exceptions
  where id = p_exception_id
    and organization_id = p_organization_id
    and resolved_at is null
  for update;
  if v_category is null or v_category not in (
    'retry_exhausted', 'permanent', 'missing_eligibility', 'conflicting_eligibility',
    'outdated_eligibility', 'unverifiable', 'missing_documentation'
  ) then
    raise exception 'workflow exception cannot be resolved'
      using errcode = '22023';
  end if;
  update public.workflow_exceptions
  set resolved_at = pg_catalog.now(),
      resolution = 'authorized',
      actor_member_id = v_actor,
      updated_at = pg_catalog.now()
  where id = p_exception_id;
  return 'resolved';
end;
$$;

revoke all on function public.resolve_workflow_exception(uuid, uuid) from public, anon, authenticated, service_role, workflow_worker;
grant execute on function public.resolve_workflow_exception(uuid, uuid) to authenticated;

alter table public.workflow_exceptions enable row level security;
alter table public.workflow_exception_events enable row level security;
revoke all on table public.workflow_exceptions from public, anon, authenticated, service_role, workflow_worker;
revoke all on table public.workflow_exception_events from public, anon, authenticated, service_role, workflow_worker;
grant select on public.workflow_exceptions to authenticated;
grant select on public.workflow_exception_events to authenticated;

create policy workflow_exceptions_select_operational
on public.workflow_exceptions
for select to authenticated
using (app_private.is_operational(organization_id));

create policy workflow_exception_events_select_admin
on public.workflow_exception_events
for select to authenticated
using (app_private.is_administrator(organization_id));

create trigger workflow_exceptions_audit
after insert or update on public.workflow_exceptions
for each row execute function app_private.audit_workflow_exception_change();

create trigger workflow_jobs_sync_exceptions
after insert or update on public.workflow_jobs
for each row execute function app_private.sync_workflow_exception_from_job();

create trigger workflow_exception_events_append_only
before update or delete on public.workflow_exception_events
for each row execute function app_private.reject_mutation();

comment on table public.workflow_exceptions is
  'One workflow exception per organization, job, and category. Missing evidence is not cleared by another stage completing.';
