-- Durable workflow jobs for verification and prior authorization stages.
-- This migration does not start a worker, call a payer, or approve treatment.
-- It is not applied to a hosted database by this change.

create table public.workflow_jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  idempotency_key text not null,
  stage text not null,
  state text not null,
  attempt_count integer not null default 0,
  lease_owner_member_id uuid,
  lease_token uuid,
  accepted_lease_token uuid,
  lease_expires_at timestamptz,
  next_attempt_at timestamptz,
  outcome_code text,
  failure_category text,
  authorizes_treatment boolean not null default false,
  submits_to_payer boolean not null default false,
  records_payer_decision boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workflow_jobs_key_unique unique (organization_id, idempotency_key),
  constraint workflow_jobs_key_format check (idempotency_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$'),
  constraint workflow_jobs_stage_check check (
    stage in (
      'eligibility_verification',
      'pa_requirement',
      'documentation_check',
      'packet_preparation',
      'authorization_monitoring',
      'reauthorization'
    )
  ),
  constraint workflow_jobs_state_check check (
    state in ('pending', 'running', 'completed', 'retry_wait', 'needs_review', 'failed')
  ),
  constraint workflow_jobs_attempt_check check (attempt_count between 0 and 3),
  constraint workflow_jobs_outcome_check check (
    outcome_code is null or outcome_code in (
      'eligibility_verified',
      'requirement_recorded',
      'documentation_ready',
      'packet_prepared',
      'monitored',
      'reauthorization_prepared',
      'cancelled',
      'retry_exhausted'
    )
  ),
  constraint workflow_jobs_failure_check check (
    failure_category is null or failure_category in (
      'transient',
      'permanent',
      'missing_eligibility',
      'conflicting_eligibility',
      'outdated_eligibility',
      'unverifiable',
      'missing_documentation',
      'retry_exhausted'
    )
  ),
  constraint workflow_jobs_no_approval check (
    authorizes_treatment = false
    and submits_to_payer = false
    and records_payer_decision = false
  ),
  constraint workflow_jobs_lease_owner_fk
    foreign key (organization_id, lease_owner_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict
);

create unique index workflow_jobs_id_org_unique on public.workflow_jobs (id, organization_id);

create index workflow_jobs_claim_idx
  on public.workflow_jobs (organization_id, state, next_attempt_at);

create table public.workflow_job_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  workflow_job_id uuid not null,
  from_state text,
  to_state text not null,
  actor_member_id uuid,
  occurred_at timestamptz not null default now(),
  outcome_code text,
  failure_category text,
  constraint workflow_job_events_job_fk
    foreign key (workflow_job_id, organization_id)
    references public.workflow_jobs (id, organization_id)
    on delete restrict,
  constraint workflow_job_events_state_check check (
    to_state in ('pending', 'running', 'completed', 'retry_wait', 'needs_review', 'failed')
  ),
  constraint workflow_job_events_outcome_check check (
    outcome_code is null or outcome_code in (
      'eligibility_verified',
      'requirement_recorded',
      'documentation_ready',
      'packet_prepared',
      'monitored',
      'reauthorization_prepared',
      'cancelled',
      'retry_exhausted'
    )
  ),
  constraint workflow_job_events_failure_check check (
    failure_category is null or failure_category in (
      'transient',
      'permanent',
      'missing_eligibility',
      'conflicting_eligibility',
      'outdated_eligibility',
      'unverifiable',
      'missing_documentation',
      'retry_exhausted'
    )
  )
);

create index workflow_job_events_org_idx
  on public.workflow_job_events (organization_id, occurred_at);

create function app_private.audit_workflow_job_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.workflow_job_events (
    organization_id, workflow_job_id, from_state, to_state, actor_member_id,
    outcome_code, failure_category
  ) values (
    new.organization_id,
    new.id,
    case when tg_op = 'INSERT' then null else old.state end,
    new.state,
    case when tg_op = 'INSERT' then new.lease_owner_member_id
      else coalesce(new.lease_owner_member_id, old.lease_owner_member_id)
    end,
    new.outcome_code,
    new.failure_category
  );
  return new;
end;
$$;

revoke all on function app_private.audit_workflow_job_change() from public, anon, authenticated, service_role;

create function public.enqueue_workflow_job(
  p_organization_id uuid,
  p_idempotency_key text,
  p_stage text
)
returns table (
  result_job_id uuid,
  result_outcome text,
  result_state text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inserted integer;
  v_job public.workflow_jobs%rowtype;
begin
  if p_organization_id is null or auth.uid() is null or app_private.is_operational(p_organization_id) is distinct from true then
    raise exception 'operational membership is required'
      using errcode = '42501';
  end if;
  if p_idempotency_key !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$'
     or p_stage not in (
       'eligibility_verification',
       'pa_requirement',
       'documentation_check',
       'packet_preparation',
       'authorization_monitoring',
       'reauthorization'
     ) then
    raise exception 'workflow job is not valid'
      using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_organization_id::text || ':' || p_idempotency_key, 0)
  );
  insert into public.workflow_jobs (organization_id, idempotency_key, stage, state)
  values (p_organization_id, p_idempotency_key, p_stage, 'pending')
  on conflict (organization_id, idempotency_key) do nothing;
  get diagnostics v_inserted = row_count;
  select * into v_job
  from public.workflow_jobs
  where organization_id = p_organization_id
    and idempotency_key = p_idempotency_key;
  result_job_id := v_job.id;
  result_outcome := case when v_inserted = 1 then 'created' else 'replay' end;
  result_state := v_job.state;
  return next;
end;
$$;

create function public.claim_workflow_job(
  p_organization_id uuid,
  p_job_id uuid
)
returns table (
  result_outcome text,
  result_state text,
  result_attempt_count integer,
  result_lease_token uuid
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_token uuid;
  v_job public.workflow_jobs%rowtype;
begin
  if p_organization_id is null or auth.uid() is null or app_private.is_administrator(p_organization_id) is distinct from true then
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
  select * into v_job
  from public.workflow_jobs
  where organization_id = p_organization_id
    and id = p_job_id
    and state in ('pending', 'retry_wait')
    and (next_attempt_at is null or next_attempt_at <= pg_catalog.now())
  for update skip locked;
  if v_job.id is null then
    result_outcome := 'unavailable';
    result_state := null;
    result_attempt_count := null;
    result_lease_token := null;
    return next;
    return;
  end if;
  v_token := gen_random_uuid();
  update public.workflow_jobs
  set state = 'running',
      lease_owner_member_id = v_actor,
      lease_token = v_token,
      lease_expires_at = pg_catalog.now() + interval '30 seconds',
      updated_at = pg_catalog.now()
  where id = v_job.id;
  result_outcome := 'claimed';
  result_state := 'running';
  result_attempt_count := v_job.attempt_count;
  result_lease_token := v_token;
  return next;
end;
$$;

create function public.settle_workflow_job(
  p_organization_id uuid,
  p_job_id uuid,
  p_lease_token uuid,
  p_disposition text,
  p_outcome_code text,
  p_failure_category text
)
returns table (
  result_outcome text,
  result_state text,
  result_attempt_count integer,
  authorizes_treatment boolean,
  submits_to_payer boolean,
  records_payer_decision boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_job public.workflow_jobs%rowtype;
  v_attempt integer;
begin
  if p_organization_id is null or auth.uid() is null or app_private.is_administrator(p_organization_id) is distinct from true then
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
  if p_disposition not in ('completed', 'retry', 'permanent', 'needs_review')
     or p_outcome_code not in (
       'eligibility_verified',
       'requirement_recorded',
       'documentation_ready',
       'packet_prepared',
       'monitored',
       'reauthorization_prepared',
       'retry_exhausted'
     ) then
    raise exception 'workflow settlement is not valid'
      using errcode = '22023';
  end if;
  select * into v_job
  from public.workflow_jobs
  where organization_id = p_organization_id
    and id = p_job_id
  for update;
  if v_job.id is null then
    raise exception 'workflow job was not found'
      using errcode = '42501';
  end if;
  if p_lease_token is not null
     and v_job.lease_token is null
     and v_job.accepted_lease_token = p_lease_token
     and (
       (v_job.state = 'completed' and v_job.outcome_code = p_outcome_code)
       or (v_job.state = 'needs_review' and v_job.failure_category = p_failure_category)
       or (v_job.state = 'failed' and v_job.failure_category = p_failure_category)
       or (v_job.state = 'retry_wait' and v_job.failure_category = 'transient' and p_failure_category = 'transient')
     ) then
    result_outcome := 'replay';
    result_state := v_job.state;
    result_attempt_count := v_job.attempt_count;
    authorizes_treatment := false;
    submits_to_payer := false;
    records_payer_decision := false;
    return next;
    return;
  end if;
  if v_job.state <> 'running'
     or v_job.lease_owner_member_id is distinct from v_actor
     or v_job.lease_token is distinct from p_lease_token
     or p_lease_token is null
     or v_job.lease_expires_at is null
     or v_job.lease_expires_at <= pg_catalog.now() then
    raise exception 'workflow lease is not held'
      using errcode = '42501';
  end if;
  if p_disposition = 'completed' then
    if p_failure_category is not null then
      raise exception 'workflow settlement is not valid'
        using errcode = '22023';
    end if;
    update public.workflow_jobs
    set state = 'completed',
        outcome_code = p_outcome_code,
        failure_category = null,
        lease_owner_member_id = null,
        lease_token = null,
        accepted_lease_token = p_lease_token,
        lease_expires_at = null,
        next_attempt_at = null,
        updated_at = pg_catalog.now()
    where id = v_job.id;
    result_state := 'completed';
    result_attempt_count := v_job.attempt_count;
  elsif p_disposition = 'needs_review' then
    if p_failure_category not in (
      'missing_eligibility',
      'conflicting_eligibility',
      'outdated_eligibility',
      'unverifiable',
      'missing_documentation'
    ) then
      raise exception 'workflow settlement is not valid'
        using errcode = '22023';
    end if;
    update public.workflow_jobs
    set state = 'needs_review',
        outcome_code = null,
        failure_category = p_failure_category,
        lease_owner_member_id = null,
        lease_token = null,
        accepted_lease_token = p_lease_token,
        lease_expires_at = null,
        next_attempt_at = null,
        updated_at = pg_catalog.now()
    where id = v_job.id;
    result_state := 'needs_review';
    result_attempt_count := v_job.attempt_count;
  elsif p_disposition = 'permanent' then
    if p_failure_category <> 'permanent' then
      raise exception 'workflow settlement is not valid'
        using errcode = '22023';
    end if;
    update public.workflow_jobs
    set state = 'failed',
        outcome_code = null,
        failure_category = 'permanent',
        attempt_count = greatest(v_job.attempt_count, 1),
        lease_owner_member_id = null,
        lease_token = null,
        accepted_lease_token = p_lease_token,
        lease_expires_at = null,
        next_attempt_at = null,
        updated_at = pg_catalog.now()
    where id = v_job.id;
    result_state := 'failed';
    result_attempt_count := greatest(v_job.attempt_count, 1);
  else
    if p_failure_category <> 'transient' then
      raise exception 'workflow settlement is not valid'
        using errcode = '22023';
    end if;
    v_attempt := least(v_job.attempt_count + 1, 3);
    if v_attempt >= 3 then
      update public.workflow_jobs
      set state = 'failed',
          outcome_code = 'retry_exhausted',
          failure_category = 'retry_exhausted',
          attempt_count = 3,
          lease_owner_member_id = null,
          lease_token = null,
          accepted_lease_token = p_lease_token,
          lease_expires_at = null,
          next_attempt_at = null,
          updated_at = pg_catalog.now()
      where id = v_job.id;
      result_state := 'failed';
      result_attempt_count := 3;
    else
      update public.workflow_jobs
      set state = 'retry_wait',
          outcome_code = null,
          failure_category = 'transient',
          attempt_count = v_attempt,
          lease_owner_member_id = null,
          lease_token = null,
          accepted_lease_token = p_lease_token,
          lease_expires_at = null,
          next_attempt_at = pg_catalog.now() + (interval '1 second' * (2 ^ (v_attempt - 1))),
          updated_at = pg_catalog.now()
      where id = v_job.id;
      result_state := 'retry_wait';
      result_attempt_count := v_attempt;
    end if;
  end if;
  result_outcome := 'settled';
  authorizes_treatment := false;
  submits_to_payer := false;
  records_payer_decision := false;
  return next;
end;
$$;

create function public.recover_expired_workflow_leases(p_organization_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_organization_id is null or auth.uid() is null or app_private.is_administrator(p_organization_id) is distinct from true then
    raise exception 'administrator authorization is required'
      using errcode = '42501';
  end if;
  update public.workflow_jobs
  set state = case
        when next_attempt_at is not null and next_attempt_at > pg_catalog.now() then 'retry_wait'
        else 'pending'
      end,
      lease_owner_member_id = null,
      lease_token = null,
      lease_expires_at = null,
      updated_at = pg_catalog.now()
  where organization_id = p_organization_id
    and state = 'running'
    and lease_expires_at < pg_catalog.now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create function public.cancel_workflow_job(
  p_organization_id uuid,
  p_job_id uuid
)
returns table (result_outcome text, result_state text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.workflow_jobs%rowtype;
begin
  if p_organization_id is null or auth.uid() is null or app_private.is_administrator(p_organization_id) is distinct from true then
    raise exception 'administrator authorization is required'
      using errcode = '42501';
  end if;
  select * into v_job
  from public.workflow_jobs
  where organization_id = p_organization_id
    and id = p_job_id
  for update;
  if v_job.id is null or v_job.state in ('completed', 'failed') then
    result_outcome := 'unavailable';
    result_state := v_job.state;
    return next;
    return;
  end if;
  update public.workflow_jobs
  set state = 'failed',
      outcome_code = 'cancelled',
      failure_category = 'permanent',
      lease_owner_member_id = null,
      lease_token = null,
      lease_expires_at = null,
      next_attempt_at = null,
      updated_at = pg_catalog.now()
  where id = v_job.id;
  result_outcome := 'cancelled';
  result_state := 'failed';
  return next;
end;
$$;

revoke all on function public.enqueue_workflow_job(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.claim_workflow_job(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.settle_workflow_job(uuid, uuid, uuid, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.recover_expired_workflow_leases(uuid) from public, anon, authenticated, service_role;
revoke all on function public.cancel_workflow_job(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.enqueue_workflow_job(uuid, text, text) to authenticated;
grant execute on function public.claim_workflow_job(uuid, uuid) to authenticated;
grant execute on function public.settle_workflow_job(uuid, uuid, uuid, text, text, text) to authenticated;
grant execute on function public.recover_expired_workflow_leases(uuid) to authenticated;
grant execute on function public.cancel_workflow_job(uuid, uuid) to authenticated;

alter table public.workflow_jobs enable row level security;
alter table public.workflow_job_events enable row level security;

revoke all on table public.workflow_jobs from public, anon, authenticated, service_role;
revoke all on table public.workflow_job_events from public, anon, authenticated, service_role;
grant select on public.workflow_jobs to authenticated;
grant select on public.workflow_job_events to authenticated;

create policy workflow_jobs_select_operational
on public.workflow_jobs
for select to authenticated
using (app_private.is_operational(organization_id));

create policy workflow_job_events_select_admin
on public.workflow_job_events
for select to authenticated
using (app_private.is_administrator(organization_id));

create trigger workflow_jobs_audit
after insert or update on public.workflow_jobs
for each row execute function app_private.audit_workflow_job_change();

create trigger workflow_job_events_append_only
before update or delete on public.workflow_job_events
for each row execute function app_private.reject_mutation();

create trigger workflow_jobs_reject_org_change
before update on public.workflow_jobs
for each row execute function app_private.reject_organization_change();

comment on table public.workflow_jobs is
  'Organization-scoped workflow jobs. A job cannot authorize treatment, submit to a payer, or record a payer decision.';

comment on table public.workflow_job_events is
  'Append-only workflow transitions. No clinical narrative or payer payload is stored.';
