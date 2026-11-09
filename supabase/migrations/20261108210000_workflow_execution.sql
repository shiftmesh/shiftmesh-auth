-- Workflow execution primitives for a future worker.
-- This migration does not activate a worker, grant a login, or approve a scope.
-- It is not applied to a hosted database by this change.

do $role$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'workflow_worker') then
    create role workflow_worker nologin nobypassrls noinherit;
  end if;
end
$role$;

alter table public.workflow_jobs
  add column case_anchor text;

alter table public.workflow_jobs
  add constraint workflow_jobs_anchor_format check (
    case_anchor is null or case_anchor ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{3,40}$'
  );

create table public.workflow_worker_scopes (
  organization_id uuid primary key references public.organizations (id) on delete restrict,
  activation_approved boolean not null default false
);

alter table public.workflow_worker_scopes enable row level security;
revoke all on table public.workflow_worker_scopes from public, anon, authenticated, service_role, workflow_worker;

create function app_private.assert_workflow_worker(p_organization_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_organization_id is null
     or pg_catalog.current_setting('role', true) is distinct from 'workflow_worker' then
    raise exception 'workflow worker authorization is required'
      using errcode = '42501';
  end if;
  if not exists (
    select 1
    from public.workflow_worker_scopes scope
    where scope.organization_id = p_organization_id
      and scope.activation_approved
  ) then
    raise exception 'workflow worker authorization is required'
      using errcode = '42501';
  end if;
end;
$$;

revoke all on function app_private.assert_workflow_worker(uuid) from public, anon, authenticated, service_role, workflow_worker;

create function public.worker_enqueue_job(
  p_organization_id uuid,
  p_case_anchor text,
  p_stage text
)
returns table (result_job_id uuid, result_outcome text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_inserted integer;
begin
  perform app_private.assert_workflow_worker(p_organization_id);
  if p_case_anchor !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{3,40}$'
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
  v_key := p_stage || '-' || p_case_anchor;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_organization_id::text || ':' || v_key, 0)
  );
  insert into public.workflow_jobs (organization_id, idempotency_key, stage, state, case_anchor)
  values (p_organization_id, v_key, p_stage, 'pending', p_case_anchor)
  on conflict (organization_id, idempotency_key) do nothing;
  get diagnostics v_inserted = row_count;
  select id into result_job_id
  from public.workflow_jobs
  where organization_id = p_organization_id
    and idempotency_key = v_key;
  result_outcome := case when v_inserted = 1 then 'created' else 'replay' end;
  return next;
end;
$$;

create function public.worker_claim_next_job(p_organization_id uuid)
returns table (
  result_job_id uuid,
  result_stage text,
  result_case_anchor text,
  result_lease_token uuid
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.workflow_jobs%rowtype;
  v_token uuid;
begin
  perform app_private.assert_workflow_worker(p_organization_id);
  select * into v_job
  from public.workflow_jobs
  where organization_id = p_organization_id
    and state in ('pending', 'retry_wait')
    and (next_attempt_at is null or next_attempt_at <= pg_catalog.now())
  order by created_at
  for update skip locked
  limit 1;
  if v_job.id is null then
    result_job_id := null;
    result_stage := null;
    result_case_anchor := null;
    result_lease_token := null;
    return next;
    return;
  end if;
  v_token := gen_random_uuid();
  update public.workflow_jobs
  set state = 'running',
      lease_token = v_token,
      lease_expires_at = pg_catalog.now() + interval '30 seconds',
      updated_at = pg_catalog.now()
  where id = v_job.id;
  result_job_id := v_job.id;
  result_stage := v_job.stage;
  result_case_anchor := v_job.case_anchor;
  result_lease_token := v_token;
  return next;
end;
$$;

create function public.worker_finish_job(
  p_organization_id uuid,
  p_job_id uuid,
  p_lease_token uuid,
  p_disposition text,
  p_outcome_code text,
  p_failure_category text,
  p_next_stage text
)
returns table (
  result_outcome text,
  result_state text,
  result_next_job_id uuid
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.workflow_jobs%rowtype;
  v_attempt integer;
  v_next_key text;
begin
  perform app_private.assert_workflow_worker(p_organization_id);
  if p_disposition not in ('completed', 'retry', 'permanent', 'needs_review') then
    raise exception 'workflow settlement is not valid'
      using errcode = '22023';
  end if;
  select * into v_job
  from public.workflow_jobs
  where organization_id = p_organization_id
    and id = p_job_id
  for update;
  if v_job.id is null then
    raise exception 'workflow worker authorization is required'
      using errcode = '42501';
  end if;
  if p_lease_token is not null
     and v_job.lease_token is null
     and v_job.accepted_lease_token = p_lease_token
     and v_job.state in ('completed', 'failed', 'needs_review', 'retry_wait')
     and (v_job.state <> 'completed' or v_job.outcome_code = p_outcome_code) then
    result_outcome := 'replay';
    result_state := v_job.state;
    result_next_job_id := null;
    return next;
    return;
  end if;
  if v_job.state <> 'running'
     or v_job.lease_token is distinct from p_lease_token
     or p_lease_token is null
     or v_job.lease_expires_at is null
     or v_job.lease_expires_at <= pg_catalog.now() then
    raise exception 'workflow lease is not held'
      using errcode = '42501';
  end if;
  if p_disposition <> 'completed' and p_next_stage is not null then
    raise exception 'workflow settlement is not valid'
      using errcode = '22023';
  end if;
  if p_disposition = 'completed' then
    if p_failure_category is not null
       or not (
         (v_job.stage = 'eligibility_verification' and p_outcome_code = 'eligibility_verified' and p_next_stage = 'pa_requirement')
         or (v_job.stage = 'pa_requirement' and p_outcome_code = 'requirement_recorded' and p_next_stage = 'documentation_check')
         or (v_job.stage = 'documentation_check' and p_outcome_code = 'documentation_ready' and p_next_stage = 'packet_preparation')
         or (v_job.stage = 'packet_preparation' and p_outcome_code = 'packet_prepared' and p_next_stage = 'authorization_monitoring')
         or (v_job.stage = 'authorization_monitoring' and p_outcome_code = 'monitored' and (p_next_stage = 'reauthorization' or p_next_stage is null))
         or (v_job.stage = 'reauthorization' and p_outcome_code = 'reauthorization_prepared' and p_next_stage is null)
       ) then
      raise exception 'workflow settlement is not valid'
        using errcode = '22023';
    end if;
    update public.workflow_jobs
    set state = 'completed',
        outcome_code = p_outcome_code,
        failure_category = null,
        lease_token = null,
        accepted_lease_token = p_lease_token,
        lease_expires_at = null,
        next_attempt_at = null,
        updated_at = pg_catalog.now()
    where id = v_job.id;
    result_state := 'completed';
    if p_next_stage is not null then
      if v_job.case_anchor is null
         or p_next_stage not in (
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
      v_next_key := p_next_stage || '-' || v_job.case_anchor;
      insert into public.workflow_jobs (organization_id, idempotency_key, stage, state, case_anchor)
      values (p_organization_id, v_next_key, p_next_stage, 'pending', v_job.case_anchor)
      on conflict (organization_id, idempotency_key) do nothing;
      select id into result_next_job_id
      from public.workflow_jobs
      where organization_id = p_organization_id
        and idempotency_key = v_next_key;
    end if;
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
        failure_category = p_failure_category,
        lease_token = null,
        accepted_lease_token = p_lease_token,
        lease_expires_at = null,
        next_attempt_at = null,
        updated_at = pg_catalog.now()
    where id = v_job.id;
    result_state := 'needs_review';
  elsif p_disposition = 'permanent' then
    update public.workflow_jobs
    set state = 'failed',
        failure_category = 'permanent',
        attempt_count = greatest(v_job.attempt_count, 1),
        lease_token = null,
        accepted_lease_token = p_lease_token,
        lease_expires_at = null,
        next_attempt_at = null,
        updated_at = pg_catalog.now()
    where id = v_job.id;
    result_state := 'failed';
  else
    v_attempt := least(v_job.attempt_count + 1, 3);
    if v_attempt >= 3 then
      update public.workflow_jobs
      set state = 'failed',
          outcome_code = 'retry_exhausted',
          failure_category = 'retry_exhausted',
          attempt_count = 3,
          lease_token = null,
          accepted_lease_token = p_lease_token,
          lease_expires_at = null,
          next_attempt_at = null,
          updated_at = pg_catalog.now()
      where id = v_job.id;
      result_state := 'failed';
    else
      update public.workflow_jobs
      set state = 'retry_wait',
          failure_category = 'transient',
          attempt_count = v_attempt,
          lease_token = null,
          accepted_lease_token = p_lease_token,
          lease_expires_at = null,
          next_attempt_at = pg_catalog.now() + (interval '1 second' * (2 ^ (v_attempt - 1))),
          updated_at = pg_catalog.now()
      where id = v_job.id;
      result_state := 'retry_wait';
    end if;
  end if;
  result_outcome := 'settled';
  return next;
end;
$$;

create function public.worker_recover_expired_leases(p_organization_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform app_private.assert_workflow_worker(p_organization_id);
  update public.workflow_jobs
  set state = case
        when next_attempt_at is not null and next_attempt_at > pg_catalog.now() then 'retry_wait'
        else 'pending'
      end,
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

revoke all on function public.worker_enqueue_job(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.worker_claim_next_job(uuid) from public, anon, authenticated, service_role;
revoke all on function public.worker_finish_job(uuid, uuid, uuid, text, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.worker_recover_expired_leases(uuid) from public, anon, authenticated, service_role;
grant workflow_worker to postgres;
grant execute on function public.worker_enqueue_job(uuid, text, text) to workflow_worker;
grant execute on function public.worker_claim_next_job(uuid) to workflow_worker;
grant execute on function public.worker_finish_job(uuid, uuid, uuid, text, text, text, text) to workflow_worker;
grant execute on function public.worker_recover_expired_leases(uuid) to workflow_worker;

comment on role workflow_worker is
  'NOLOGIN execution identity. It has no approved organization scope until a separate approval inserts one.';

comment on table public.workflow_worker_scopes is
  'Empty unless an explicit approval activates execution for one organization. This migration inserts no rows.';
