-- Verified workflow resumption. Recording a correction does not complete a job.
-- Administrative closure does not prove evidence. This migration does not activate a
-- worker, call a payer, or approve treatment, and it is not applied to a hosted database.

alter table public.workflow_exceptions
  add column evidence_verified_at timestamptz,
  add column resume_posture text not null default 'awaiting_evidence',
  add column resumed_from_correction_id uuid;

alter table public.workflow_exceptions
  drop constraint workflow_exceptions_resolution_check;

alter table public.workflow_exceptions
  add constraint workflow_exceptions_resolution_check check (
    resolution is null or resolution in ('verified_state', 'authorized', 'verified_evidence')
  );

alter table public.workflow_exceptions
  add constraint workflow_exceptions_posture_check check (
    resume_posture in (
      'awaiting_evidence',
      'ready_for_reevaluation',
      'resumed',
      'still_blocked',
      'administratively_closed'
    )
  );

alter table public.workflow_exceptions
  add constraint workflow_exceptions_evidence_check check (
    (resolution = 'verified_evidence' and evidence_verified_at is not null)
    or (resolution is distinct from 'verified_evidence' and evidence_verified_at is null)
  );

alter table public.workflow_exception_events
  drop constraint workflow_exception_events_action_check;

alter table public.workflow_exception_events
  add constraint workflow_exception_events_action_check check (
    action in ('created', 'updated', 'resolved', 'reopened', 'evidence_verified')
  );

alter table public.workflow_exception_events
  add column resolution text,
  add constraint workflow_exception_events_resolution_check check (
    resolution is null or resolution in ('verified_state', 'authorized', 'verified_evidence')
  );

create table public.workflow_corrections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  case_anchor text not null,
  correction_kind text not null,
  eligibility text not null,
  documentation text,
  reauthorization_recorded boolean not null,
  actor_member_id uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  seq bigint generated always as identity,
  constraint workflow_corrections_id_org unique (id, organization_id),
  constraint workflow_corrections_anchor_check check (
    case_anchor ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{3,40}$'
  ),
  constraint workflow_corrections_kind_check check (
    correction_kind in (
      'eligibility_corrected',
      'conflict_resolved',
      'documentation_completed',
      'transient_cleared'
    )
  ),
  constraint workflow_corrections_eligibility_check check (
    eligibility in ('verified', 'missing', 'conflicting', 'outdated', 'unverifiable')
  ),
  constraint workflow_corrections_documentation_check check (
    documentation is null or documentation in ('ready', 'missing', 'conflicting')
  ),
  constraint workflow_corrections_actor_fk
    foreign key (organization_id, actor_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict
);

create index workflow_corrections_case_idx
  on public.workflow_corrections (organization_id, case_anchor, seq desc);

alter table public.workflow_exceptions
  add constraint workflow_exceptions_correction_fk
  foreign key (resumed_from_correction_id, organization_id)
  references public.workflow_corrections (id, organization_id)
  on delete restrict;

create function app_private.workflow_review_block(
  p_stage text,
  p_eligibility text,
  p_documentation text,
  p_reauthorization boolean
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_eligibility = 'missing' then 'missing_eligibility'
    when p_eligibility = 'conflicting' then 'conflicting_eligibility'
    when p_eligibility = 'outdated' then 'outdated_eligibility'
    when p_eligibility = 'unverifiable' or p_eligibility is null then 'unverifiable'
    when p_stage = 'eligibility_verification' then null
    when p_documentation in ('missing', 'conflicting') then 'missing_documentation'
    when p_stage in ('documentation_check', 'packet_preparation', 'reauthorization')
      and p_documentation is distinct from 'ready' then 'missing_documentation'
    when p_stage = 'reauthorization' and p_reauthorization is distinct from true then 'unverifiable'
    else null
  end;
$$;

revoke all on function app_private.workflow_review_block(text, text, text, boolean)
  from public, anon, authenticated, service_role, workflow_worker;

create or replace function app_private.audit_workflow_exception_change()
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
  elsif old.evidence_verified_at is null and new.evidence_verified_at is not null then
    v_action := 'evidence_verified';
  elsif old.resolved_at is null and new.resolved_at is not null then
    v_action := 'resolved';
  elsif old.resolved_at is not null and new.resolved_at is null then
    v_action := 'reopened';
  else
    v_action := 'updated';
  end if;
  insert into public.workflow_exception_events (
    organization_id, workflow_exception_id, action, category, actor_member_id, resolution
  ) values (
    new.organization_id, new.id, v_action, new.category, new.actor_member_id, new.resolution
  );
  return new;
end;
$$;

create or replace function app_private.sync_workflow_exception_from_job()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_desired text;
  v_posture text;
begin
  if new.state = 'needs_review' and new.failure_category in (
    'missing_eligibility', 'conflicting_eligibility', 'outdated_eligibility', 'unverifiable', 'missing_documentation'
  ) then
    v_desired := new.failure_category;
    v_posture := 'awaiting_evidence';
  elsif new.state = 'failed' and new.failure_category = 'retry_exhausted' then
    v_desired := 'retry_exhausted';
    v_posture := 'still_blocked';
  elsif new.state = 'failed' and new.failure_category = 'permanent' then
    v_desired := 'permanent';
    v_posture := 'still_blocked';
  elsif new.state = 'retry_wait' and new.failure_category = 'transient' then
    v_desired := 'transient';
    v_posture := 'awaiting_evidence';
  elsif new.state = 'running' and (new.lease_expires_at is null or new.lease_expires_at <= pg_catalog.now()) then
    v_desired := 'abandoned_lease';
    v_posture := 'still_blocked';
  else
    v_desired := null;
    v_posture := null;
  end if;

  if v_desired is not null then
    insert into public.workflow_exceptions (
      organization_id, workflow_job_id, category, stage, actor_member_id, resume_posture
    ) values (
      new.organization_id, new.id, v_desired, new.stage, null, v_posture
    )
    on conflict (organization_id, workflow_job_id, category) do update
    set stage = excluded.stage,
        resolved_at = null,
        resolution = null,
        evidence_verified_at = null,
        resume_posture = case
          when public.workflow_exceptions.resolved_at is not null then 'awaiting_evidence'
          else public.workflow_exceptions.resume_posture
        end,
        actor_member_id = case
          when public.workflow_exceptions.resolved_at is not null then null
          else public.workflow_exceptions.actor_member_id
        end,
        updated_at = pg_catalog.now()
    where public.workflow_exceptions.resolution is distinct from 'authorized'
      and (
        public.workflow_exceptions.resolved_at is not null
        or public.workflow_exceptions.stage is distinct from excluded.stage
      );
  end if;

  update public.workflow_exceptions
  set resolved_at = pg_catalog.now(),
      resolution = 'verified_state',
      actor_member_id = null,
      resume_posture = case
        when category = 'transient' then 'resumed'
        else resume_posture
      end,
      updated_at = pg_catalog.now()
  where organization_id = new.organization_id
    and workflow_job_id = new.id
    and resolved_at is null
    and (
      (category = 'abandoned_lease' and new.state <> 'running')
      or (category = 'transient' and new.state in ('completed', 'pending'))
    )
    and category is distinct from v_desired;

  return new;
end;
$$;

create or replace function public.resolve_workflow_exception(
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
      resume_posture = 'administratively_closed',
      evidence_verified_at = null,
      actor_member_id = v_actor,
      updated_at = pg_catalog.now()
  where id = p_exception_id;
  return 'administratively_closed';
end;
$$;

create function public.record_workflow_correction(
  p_organization_id uuid,
  p_case_anchor text,
  p_correction_kind text,
  p_eligibility text,
  p_documentation text,
  p_reauthorization_recorded boolean
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_job public.workflow_jobs%rowtype;
  v_block text;
  v_posture text;
begin
  if p_organization_id is null
     or auth.uid() is null
     or app_private.is_administrator(p_organization_id) is distinct from true then
    raise exception 'administrator authorization is required'
      using errcode = '42501';
  end if;
  if p_case_anchor is null
     or p_case_anchor !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{3,40}$'
     or p_correction_kind not in (
       'eligibility_corrected', 'conflict_resolved', 'documentation_completed', 'transient_cleared'
     )
     or p_eligibility not in ('verified', 'missing', 'conflicting', 'outdated', 'unverifiable')
     or (p_documentation is not null and p_documentation not in ('ready', 'missing', 'conflicting'))
     or p_reauthorization_recorded is null then
    raise exception 'workflow correction is not valid'
      using errcode = '22023';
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

  insert into public.workflow_corrections (
    organization_id, case_anchor, correction_kind, eligibility, documentation,
    reauthorization_recorded, actor_member_id
  ) values (
    p_organization_id, p_case_anchor, p_correction_kind, p_eligibility, p_documentation,
    p_reauthorization_recorded, v_actor
  );

  for v_job in
    select *
    from public.workflow_jobs
    where organization_id = p_organization_id
      and case_anchor = p_case_anchor
    for update
  loop
    v_posture := null;
    if v_job.state = 'needs_review' and v_job.failure_category in (
      'missing_eligibility', 'conflicting_eligibility', 'outdated_eligibility',
      'unverifiable', 'missing_documentation'
    ) then
      v_block := app_private.workflow_review_block(
        v_job.stage, p_eligibility, p_documentation, p_reauthorization_recorded
      );
      if v_block is null and (
        (p_correction_kind = 'eligibility_corrected' and v_job.failure_category in (
          'missing_eligibility', 'outdated_eligibility', 'unverifiable'
        ))
        or (p_correction_kind = 'conflict_resolved' and v_job.failure_category = 'conflicting_eligibility')
        or (p_correction_kind = 'documentation_completed' and v_job.failure_category = 'missing_documentation')
      ) then
        v_posture := 'ready_for_reevaluation';
      else
        v_posture := 'still_blocked';
      end if;
    elsif v_job.state = 'retry_wait' and v_job.failure_category = 'transient' then
      v_posture := case
        when p_correction_kind = 'transient_cleared' then 'ready_for_reevaluation'
        else 'still_blocked'
      end;
    end if;
    if v_posture is not null then
      update public.workflow_exceptions
      set resume_posture = v_posture,
          updated_at = pg_catalog.now()
      where organization_id = p_organization_id
        and workflow_job_id = v_job.id
        and category = v_job.failure_category
        and resolved_at is null
        and resume_posture is distinct from v_posture;
    end if;
  end loop;
  return 'recorded';
end;
$$;

create function public.resume_verified_workflow(
  p_organization_id uuid,
  p_job_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_job public.workflow_jobs%rowtype;
  v_correction public.workflow_corrections%rowtype;
  v_exception uuid;
  v_block text;
  v_outcome text;
  v_next text;
  v_next_key text;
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
  select * into v_job
  from public.workflow_jobs
  where organization_id = p_organization_id
    and id = p_job_id
  for update;
  if v_job.id is null then
    raise exception 'administrator authorization is required'
      using errcode = '42501';
  end if;
  if v_job.state = 'running' then
    raise exception 'workflow lease is held'
      using errcode = '42501';
  end if;
  if v_job.failure_category in (
    'permanent', 'retry_exhausted', 'payer_denial', 'medical_necessity', 'clinical_judgment'
  ) or v_job.state = 'failed' then
    raise exception 'workflow resumption is not allowed for this decision'
      using errcode = '22023';
  end if;
  if v_job.state = 'completed' then
    return 'replay';
  end if;
  if v_job.state = 'pending' and exists (
    select 1
    from public.workflow_exceptions
    where workflow_job_id = v_job.id
      and category = 'transient'
      and resolution = 'verified_state'
  ) then
    return 'replay';
  end if;

  select * into v_correction
  from public.workflow_corrections
  where organization_id = p_organization_id
    and case_anchor = v_job.case_anchor
  order by seq desc
  limit 1;
  if v_correction.id is null then
    return 'awaiting_evidence';
  end if;

  if v_job.state = 'retry_wait' and v_job.failure_category = 'transient' then
    if v_correction.correction_kind <> 'transient_cleared' then
      update public.workflow_exceptions
      set resume_posture = 'still_blocked', updated_at = pg_catalog.now()
      where organization_id = p_organization_id
        and workflow_job_id = v_job.id
        and category = 'transient'
        and resolved_at is null
        and resume_posture is distinct from 'still_blocked';
      return 'still_blocked';
    end if;
    update public.workflow_jobs
    set state = 'pending',
        failure_category = null,
        lease_token = null,
        lease_expires_at = null,
        next_attempt_at = null,
        updated_at = pg_catalog.now()
    where id = v_job.id;
    update public.workflow_exceptions
    set resumed_from_correction_id = v_correction.id,
        actor_member_id = v_actor,
        updated_at = pg_catalog.now()
    where organization_id = p_organization_id
      and workflow_job_id = v_job.id
      and category = 'transient';
    return 'resumed';
  end if;

  if v_job.state <> 'needs_review' or v_job.failure_category not in (
    'missing_eligibility', 'conflicting_eligibility', 'outdated_eligibility',
    'unverifiable', 'missing_documentation'
  ) then
    raise exception 'workflow resumption is not allowed for this decision'
      using errcode = '22023';
  end if;

  v_block := app_private.workflow_review_block(
    v_job.stage,
    v_correction.eligibility,
    v_correction.documentation,
    v_correction.reauthorization_recorded
  );
  if v_block is not null or not (
    (v_correction.correction_kind = 'eligibility_corrected' and v_job.failure_category in (
      'missing_eligibility', 'outdated_eligibility', 'unverifiable'
    ))
    or (v_correction.correction_kind = 'conflict_resolved' and v_job.failure_category = 'conflicting_eligibility')
    or (v_correction.correction_kind = 'documentation_completed' and v_job.failure_category = 'missing_documentation')
  ) then
    update public.workflow_exceptions
    set resume_posture = 'still_blocked', updated_at = pg_catalog.now()
    where organization_id = p_organization_id
      and workflow_job_id = v_job.id
      and category = v_job.failure_category
      and resolved_at is null
      and resume_posture is distinct from 'still_blocked';
    return 'still_blocked';
  end if;

  v_outcome := case v_job.stage
    when 'eligibility_verification' then 'eligibility_verified'
    when 'pa_requirement' then 'requirement_recorded'
    when 'documentation_check' then 'documentation_ready'
    when 'packet_preparation' then 'packet_prepared'
    when 'authorization_monitoring' then 'monitored'
    when 'reauthorization' then 'reauthorization_prepared'
  end;
  v_next := case
    when v_job.stage = 'eligibility_verification' then 'pa_requirement'
    when v_job.stage = 'pa_requirement' then 'documentation_check'
    when v_job.stage = 'documentation_check' then 'packet_preparation'
    when v_job.stage = 'packet_preparation' then 'authorization_monitoring'
    when v_job.stage = 'authorization_monitoring' and v_correction.reauthorization_recorded then 'reauthorization'
    else null
  end;
  if v_outcome is null or v_job.case_anchor is null then
    raise exception 'workflow resumption is not allowed for this decision'
      using errcode = '22023';
  end if;

  update public.workflow_jobs
  set state = 'completed',
      outcome_code = v_outcome,
      failure_category = null,
      lease_token = null,
      lease_expires_at = null,
      next_attempt_at = null,
      updated_at = pg_catalog.now()
  where id = v_job.id;
  if v_next is not null then
    v_next_key := v_next || '-' || v_job.case_anchor;
    insert into public.workflow_jobs (organization_id, idempotency_key, stage, state, case_anchor)
    values (p_organization_id, v_next_key, v_next, 'pending', v_job.case_anchor)
    on conflict (organization_id, idempotency_key) do nothing;
  end if;

  select id into v_exception
  from public.workflow_exceptions
  where organization_id = p_organization_id
    and workflow_job_id = v_job.id
    and category = v_job.failure_category
  for update;
  if v_exception is null then
    raise exception 'workflow resumption is not allowed for this decision'
      using errcode = '22023';
  end if;
  update public.workflow_exceptions
  set resolved_at = coalesce(resolved_at, pg_catalog.now()),
      resolution = 'verified_evidence',
      evidence_verified_at = pg_catalog.now(),
      resume_posture = 'resumed',
      resumed_from_correction_id = v_correction.id,
      actor_member_id = v_actor,
      updated_at = pg_catalog.now()
  where id = v_exception;
  return 'resumed';
end;
$$;

revoke all on function public.record_workflow_correction(uuid, text, text, text, text, boolean)
  from public, anon, authenticated, service_role, workflow_worker;
grant execute on function public.record_workflow_correction(uuid, text, text, text, text, boolean) to authenticated;

revoke all on function public.resume_verified_workflow(uuid, uuid)
  from public, anon, authenticated, service_role, workflow_worker;
grant execute on function public.resume_verified_workflow(uuid, uuid) to authenticated;

alter table public.workflow_corrections enable row level security;
revoke all on table public.workflow_corrections from public, anon, authenticated, service_role, workflow_worker;
grant select on public.workflow_corrections to authenticated;

create policy workflow_corrections_select_admin
on public.workflow_corrections
for select to authenticated
using (app_private.is_administrator(organization_id));

create trigger workflow_corrections_append_only
before update or delete on public.workflow_corrections
for each row execute function app_private.reject_mutation();

comment on table public.workflow_corrections is
  'Append-only synthetic fact corrections. A row does not complete a workflow or authorize treatment.';

comment on column public.workflow_exceptions.resume_posture is
  'Awaiting evidence, ready for reevaluation, resumed, still blocked, or administratively closed. Authorized closure is not verified evidence.';
