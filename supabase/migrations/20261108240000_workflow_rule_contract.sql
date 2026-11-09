-- One workflow rule contract for execution and recovery.
-- Administrator-entered facts are not payer-verified. This migration does not
-- activate a worker or apply to a hosted database.

create function app_private.workflow_rule_version()
returns text
language sql
immutable
set search_path = ''
as $$
  select '2026-11-08.1'::text;
$$;

create function app_private.workflow_stage_contract(p_stage text)
returns table (outcome_code text, next_stage text)
language sql
immutable
set search_path = ''
as $$
  select contract.outcome_code, contract.next_stage
  from (
    values
      ('eligibility_verification'::text, 'eligibility_verified'::text, 'pa_requirement'::text),
      ('pa_requirement', 'requirement_recorded', 'documentation_check'),
      ('documentation_check', 'documentation_ready', 'packet_preparation'),
      ('packet_preparation', 'packet_prepared', 'authorization_monitoring'),
      ('authorization_monitoring', 'monitored', 'reauthorization'),
      ('reauthorization', 'reauthorization_prepared', null)
  ) as contract(stage, outcome_code, next_stage)
  where contract.stage = p_stage;
$$;

create function app_private.workflow_transition_allowed(
  p_stage text,
  p_outcome text,
  p_next text
)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from app_private.workflow_stage_contract(p_stage) contract
    where contract.outcome_code = p_outcome
      and (
        (p_stage = 'authorization_monitoring' and (p_next = contract.next_stage or p_next is null))
        or (p_stage <> 'authorization_monitoring' and p_next is not distinct from contract.next_stage)
      )
  );
$$;

create function app_private.evaluate_workflow_rule(
  p_stage text,
  p_eligibility text,
  p_documentation text,
  p_reauthorization boolean,
  p_correction_kind text
)
returns table (
  rule_version text,
  block_category text,
  outcome_code text,
  next_stage text,
  recovery_mode text,
  payer_verified boolean
)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_block text;
  v_outcome text;
  v_next text;
begin
  select contract.outcome_code, contract.next_stage
  into v_outcome, v_next
  from app_private.workflow_stage_contract(p_stage) contract;
  v_block := app_private.workflow_review_block(
    p_stage, p_eligibility, p_documentation, p_reauthorization
  );
  if p_stage = 'authorization_monitoring' and p_reauthorization is distinct from true then
    v_next := null;
  end if;
  if v_block is not null then
    v_next := null;
  end if;
  rule_version := app_private.workflow_rule_version();
  block_category := v_block;
  outcome_code := v_outcome;
  next_stage := v_next;
  recovery_mode := case
    when p_correction_kind = 'transient_cleared' then 'automated'
    when p_correction_kind in (
      'eligibility_corrected', 'conflict_resolved', 'documentation_completed'
    ) then 'human_required'
    else 'not_recoverable'
  end;
  payer_verified := false;
  return next;
end;
$$;

revoke all on function app_private.workflow_rule_version() from public, anon, authenticated, service_role, workflow_worker;
revoke all on function app_private.workflow_stage_contract(text) from public, anon, authenticated, service_role, workflow_worker;
revoke all on function app_private.workflow_transition_allowed(text, text, text) from public, anon, authenticated, service_role, workflow_worker;
revoke all on function app_private.evaluate_workflow_rule(text, text, text, boolean, text) from public, anon, authenticated, service_role, workflow_worker;

alter table public.workflow_corrections
  add column provenance text not null default 'administrator_entered';

alter table public.workflow_corrections
  add constraint workflow_corrections_provenance_check
  check (provenance = 'administrator_entered');

comment on column public.workflow_corrections.provenance is
  'Administrator-entered synthetic facts. This column cannot record an independently payer-verified fact.';

create table public.workflow_rule_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  workflow_job_id uuid,
  case_anchor text not null,
  rule_version text not null,
  action text not null,
  detail text not null,
  actor_member_id uuid,
  occurred_at timestamptz not null default now(),
  constraint workflow_rule_events_action_check check (
    action in ('evaluated', 'automated_recovery', 'blocked_recovery')
  ),
  constraint workflow_rule_events_detail_check check (
    detail in ('not_payer_verified', 'transient', 'stale_or_invalid', 'lease_held')
  )
);

create index workflow_rule_events_org_idx
  on public.workflow_rule_events (organization_id, action, occurred_at);

alter table public.workflow_rule_events enable row level security;
revoke all on table public.workflow_rule_events from public, anon, authenticated, service_role, workflow_worker;
grant select on public.workflow_rule_events to authenticated;

create policy workflow_rule_events_select_admin
on public.workflow_rule_events
for select to authenticated
using (app_private.is_administrator(organization_id));

create trigger workflow_rule_events_append_only
before update or delete on public.workflow_rule_events
for each row execute function app_private.reject_mutation();

comment on table public.workflow_rule_events is
  'Append-only rule evaluations. Automated recovery is limited to transient technical failures.';

create or replace function public.worker_finish_job(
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
  v_correction public.workflow_corrections%rowtype;
  v_attempt integer;
  v_next_key text;
  v_block text;
  v_rule_outcome text;
  v_rule_next text;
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
    select * into v_correction
    from public.workflow_corrections
    where organization_id = p_organization_id
      and case_anchor = v_job.case_anchor
    order by seq desc
    limit 1;
    if v_correction.id is not null and v_correction.correction_kind <> 'transient_cleared' then
      select rule.block_category, rule.outcome_code, rule.next_stage
      into v_block, v_rule_outcome, v_rule_next
      from app_private.evaluate_workflow_rule(
        v_job.stage,
        v_correction.eligibility,
        v_correction.documentation,
        v_correction.reauthorization_recorded,
        v_correction.correction_kind
      ) rule;
      if p_failure_category is not null
         or v_block is not null
         or p_outcome_code is distinct from v_rule_outcome
         or p_next_stage is distinct from v_rule_next then
        raise exception 'workflow settlement is not valid'
          using errcode = '22023';
      end if;
    elsif p_failure_category is not null
       or not app_private.workflow_transition_allowed(v_job.stage, p_outcome_code, p_next_stage) then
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

create or replace function public.record_workflow_correction(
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
  v_updated integer;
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
    reauthorization_recorded, actor_member_id, provenance
  ) values (
    p_organization_id, p_case_anchor, p_correction_kind, p_eligibility, p_documentation,
    p_reauthorization_recorded, v_actor, 'administrator_entered'
  );
  insert into public.workflow_rule_events (
    organization_id, case_anchor, rule_version, action, detail, actor_member_id
  ) values (
    p_organization_id, p_case_anchor, app_private.workflow_rule_version(),
    'evaluated', 'not_payer_verified', v_actor
  );

  for v_job in
    select *
    from public.workflow_jobs
    where organization_id = p_organization_id
      and case_anchor = p_case_anchor
    for update
  loop
    if p_correction_kind = 'transient_cleared'
       and v_job.state = 'retry_wait'
       and v_job.failure_category = 'transient' then
      update public.workflow_jobs
      set state = 'pending',
          failure_category = null,
          lease_token = null,
          lease_expires_at = null,
          next_attempt_at = null,
          updated_at = pg_catalog.now()
      where id = v_job.id
        and state = 'retry_wait';
      get diagnostics v_updated = row_count;
      if v_updated = 1 then
        insert into public.workflow_rule_events (
          organization_id, workflow_job_id, case_anchor, rule_version, action, detail, actor_member_id
        ) values (
          p_organization_id, v_job.id, p_case_anchor, app_private.workflow_rule_version(),
          'automated_recovery', 'transient', v_actor
        );
        v_job.state := 'pending';
        v_job.failure_category := null;
      end if;
    end if;

    select rule.block_category into v_block
    from app_private.evaluate_workflow_rule(
      v_job.stage, p_eligibility, p_documentation, p_reauthorization_recorded, p_correction_kind
    ) rule;

    if p_correction_kind <> 'transient_cleared' and v_job.state = 'pending' and v_block is not null then
      update public.workflow_jobs
      set state = 'needs_review',
          failure_category = v_block,
          lease_token = null,
          lease_expires_at = null,
          next_attempt_at = null,
          updated_at = pg_catalog.now()
      where id = v_job.id
        and state = 'pending';
      get diagnostics v_updated = row_count;
      if v_updated = 1 then
        insert into public.workflow_rule_events (
          organization_id, workflow_job_id, case_anchor, rule_version, action, detail, actor_member_id
        ) values (
          p_organization_id, v_job.id, p_case_anchor, app_private.workflow_rule_version(),
          'blocked_recovery', 'stale_or_invalid', v_actor
        );
        v_job.state := 'needs_review';
        v_job.failure_category := v_block;
      end if;
    elsif p_correction_kind <> 'transient_cleared' and v_job.state = 'running' and v_block is not null then
      insert into public.workflow_rule_events (
        organization_id, workflow_job_id, case_anchor, rule_version, action, detail, actor_member_id
      ) values (
        p_organization_id, v_job.id, p_case_anchor, app_private.workflow_rule_version(),
        'blocked_recovery', 'lease_held', v_actor
      );
    elsif p_correction_kind <> 'transient_cleared'
      and v_job.state = 'completed'
      and v_block is not null then
      update public.workflow_exceptions
      set resolved_at = null,
          resolution = null,
          evidence_verified_at = null,
          resume_posture = 'still_blocked',
          actor_member_id = null,
          updated_at = pg_catalog.now()
      where organization_id = p_organization_id
        and workflow_job_id = v_job.id
        and category = v_block
        and resolution = 'verified_evidence';
      get diagnostics v_updated = row_count;
      if v_updated = 1 then
        insert into public.workflow_rule_events (
          organization_id, workflow_job_id, case_anchor, rule_version, action, detail, actor_member_id
        ) values (
          p_organization_id, v_job.id, p_case_anchor, app_private.workflow_rule_version(),
          'blocked_recovery', 'stale_or_invalid', v_actor
        );
      end if;
    end if;

    v_posture := null;
    if v_job.state = 'needs_review' and v_job.failure_category in (
      'missing_eligibility', 'conflicting_eligibility', 'outdated_eligibility',
      'unverifiable', 'missing_documentation'
    ) then
      if v_block is null and (
        (p_correction_kind = 'eligibility_corrected' and v_job.failure_category in (
          'missing_eligibility', 'outdated_eligibility', 'unverifiable'
        ))
        or (p_correction_kind = 'conflict_resolved' and v_job.failure_category = 'conflicting_eligibility')
        or (p_correction_kind = 'documentation_completed' and v_job.failure_category = 'missing_documentation')
      ) and (
        select rule.recovery_mode = 'human_required' and rule.payer_verified = false
        from app_private.evaluate_workflow_rule(
          v_job.stage, p_eligibility, p_documentation, p_reauthorization_recorded, p_correction_kind
        ) rule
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

create or replace function public.resume_verified_workflow(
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
  v_recovery text;
  v_payer boolean;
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

  select rule.block_category, rule.outcome_code, rule.next_stage, rule.recovery_mode, rule.payer_verified
  into v_block, v_outcome, v_next, v_recovery, v_payer
  from app_private.evaluate_workflow_rule(
    v_job.stage,
    v_correction.eligibility,
    v_correction.documentation,
    v_correction.reauthorization_recorded,
    v_correction.correction_kind
  ) rule;
  if v_payer
     or v_recovery is distinct from 'human_required'
     or v_block is not null
     or not (
       (v_correction.correction_kind = 'eligibility_corrected' and v_job.failure_category in (
         'missing_eligibility', 'outdated_eligibility', 'unverifiable'
       ))
       or (v_correction.correction_kind = 'conflict_resolved' and v_job.failure_category = 'conflicting_eligibility')
       or (v_correction.correction_kind = 'documentation_completed' and v_job.failure_category = 'missing_documentation')
     )
     or not app_private.workflow_transition_allowed(v_job.stage, v_outcome, v_next) then
    update public.workflow_exceptions
    set resume_posture = 'still_blocked', updated_at = pg_catalog.now()
    where organization_id = p_organization_id
      and workflow_job_id = v_job.id
      and category = v_job.failure_category
      and resolved_at is null
      and resume_posture is distinct from 'still_blocked';
    return 'still_blocked';
  end if;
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
