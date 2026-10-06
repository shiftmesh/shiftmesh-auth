-- Cross-table rules that a CHECK constraint cannot see.
-- Inactive eligibility is read from coverage and the linked VOB.
-- workflow_block_reason is not an input to this gate.
-- unknown is rejected for progression and is never updated to no.

create function app_private.queue_status_is_submitted_set(p_status public.pa_queue_status)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_status = any (array[
    'submitted',
    'payer_review',
    'additional_information_requested',
    'approved',
    'partial_approval',
    'denied',
    'expiring_soon',
    'expired',
    'reauthorization_needed'
  ]::public.pa_queue_status[]);
$$;

create function app_private.enforce_authorization_progression()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_block boolean;
  v_require_docs boolean;
  v_require_review boolean;
  v_coverage public.eligibility_status;
  v_vob public.eligibility_status;
  v_progressing boolean;
  v_missing boolean;
  v_has_required boolean;
begin
  v_progressing :=
    (new.submitted and (tg_op = 'INSERT' or not old.submitted))
    or (
      new.current_stage >= 4
      and (tg_op = 'INSERT' or new.current_stage > old.current_stage)
    )
    or (
      app_private.queue_status_is_submitted_set(new.queue_status)
      and (tg_op = 'INSERT' or new.queue_status is distinct from old.queue_status)
    );

  if not v_progressing then
    return new;
  end if;

  select
    s.inactive_coverage_blocks_workflow,
    s.require_documentation_before_submission,
    s.require_human_review_before_submission
  into v_block, v_require_docs, v_require_review
  from public.organization_settings s
  where s.organization_id = new.organization_id;

  if not found then
    raise exception 'organization settings are required before authorization progression'
      using errcode = '23514';
  end if;

  select c.eligibility_status
    into v_coverage
  from public.insurance_coverages c
  where c.id = new.coverage_id
    and c.organization_id = new.organization_id;

  if v_coverage is null then
    raise exception 'authorization coverage was not found in this organization'
      using errcode = '23514';
  end if;

  if new.vob_case_id is not null then
    select v.eligibility_status
      into v_vob
    from public.vob_cases v
    where v.id = new.vob_case_id
      and v.organization_id = new.organization_id;

    if v_vob is null then
      raise exception 'linked vob was not found in this organization'
        using errcode = '23514';
    end if;
  end if;

  if v_block and (v_coverage = 'inactive' or v_vob = 'inactive') then
    raise exception 'inactive eligibility blocks authorization progression'
      using errcode = '23514';
  end if;

  if new.pa_requirement = 'unknown' then
    raise exception 'unknown prior authorization requirement cannot progress to submission'
      using errcode = '23514';
  end if;

  if v_coverage = 'unable_to_verify' or v_vob = 'unable_to_verify' then
    if new.review_status is distinct from 'complete'::public.pa_review_status then
      raise exception 'unable_to_verify requires completed human review before progression'
        using errcode = '23514';
    end if;
  end if;

  if v_require_review and new.review_status is distinct from 'complete'::public.pa_review_status then
    raise exception 'human review is required before authorization progression'
      using errcode = '23514';
  end if;

  if v_require_docs then
    select
      exists (
        select 1
        from public.pa_document_items i
        where i.prior_authorization_case_id = new.id
          and i.organization_id = new.organization_id
          and i.status = 'missing'
      ),
      exists (
        select 1
        from public.pa_document_items i
        where i.prior_authorization_case_id = new.id
          and i.organization_id = new.organization_id
          and i.status <> 'not_required'
      )
    into v_missing, v_has_required;

    if v_missing or not coalesce(v_has_required, false) then
      raise exception 'required documentation must be complete before authorization progression'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

comment on function app_private.enforce_authorization_progression() is
  'Blocks authorization progression from authoritative eligibility and checklist state. Does not read workflow_block_reason and does not change unknown to no.';

create trigger prior_authorization_cases_enforce_progression
before insert or update on public.prior_authorization_cases
for each row execute function app_private.enforce_authorization_progression();

create function app_private.assert_authorization_links()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_coverage_patient uuid;
  v_vob_patient uuid;
  v_vob_coverage uuid;
  v_previous_patient uuid;
begin
  if tg_op = 'UPDATE' and new.patient_id is distinct from old.patient_id then
    raise exception 'authorization patient is immutable'
      using errcode = '23514';
  end if;

  select c.patient_id
    into v_coverage_patient
  from public.insurance_coverages c
  where c.id = new.coverage_id
    and c.organization_id = new.organization_id;

  if v_coverage_patient is distinct from new.patient_id then
    raise exception 'authorization coverage must belong to the same patient'
      using errcode = '23514';
  end if;

  if new.vob_case_id is not null then
    select v.patient_id, v.coverage_id
      into v_vob_patient, v_vob_coverage
    from public.vob_cases v
    where v.id = new.vob_case_id
      and v.organization_id = new.organization_id;

    if v_vob_patient is distinct from new.patient_id
       or v_vob_coverage is distinct from new.coverage_id then
      raise exception 'linked vob must match the authorization patient and coverage'
        using errcode = '23514';
    end if;
  end if;

  if new.previous_authorization_case_id is not null then
    select c.patient_id
      into v_previous_patient
    from public.prior_authorization_cases c
    where c.id = new.previous_authorization_case_id
      and c.organization_id = new.organization_id;

    if v_previous_patient is distinct from new.patient_id then
      raise exception 'reauthorization must stay on the same patient'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

create trigger prior_authorization_cases_assert_links
before insert or update on public.prior_authorization_cases
for each row execute function app_private.assert_authorization_links();

create function app_private.protect_decision_history()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.organization_id is distinct from old.organization_id
     or new.prior_authorization_case_id is distinct from old.prior_authorization_case_id
     or new.kind is distinct from old.kind
     or new.decision_on is distinct from old.decision_on
     or new.authorization_number is distinct from old.authorization_number
     or new.approved_service is distinct from old.approved_service
     or new.effective_on is distinct from old.effective_on
     or new.expiration_on is distinct from old.expiration_on
     or new.requested_units is distinct from old.requested_units
     or new.approved_units is distinct from old.approved_units
     or new.payer_reference is distinct from old.payer_reference
     or new.denial_reason_category is distinct from old.denial_reason_category
     or new.denial_explanation is distinct from old.denial_explanation
     or new.appeal_recommended_for_review is distinct from old.appeal_recommended_for_review
     or new.recorded_by_member_id is distinct from old.recorded_by_member_id
     or new.recorded_at is distinct from old.recorded_at then
    raise exception 'decision history is immutable; insert a new decision row'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger pa_decisions_protect_history
before update on public.pa_decisions
for each row execute function app_private.protect_decision_history();

create function app_private.supersede_current_decision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.pa_decisions
  set superseded_at = pg_catalog.now(),
      superseded_by_decision_id = new.id
  where organization_id = new.organization_id
    and prior_authorization_case_id = new.prior_authorization_case_id
    and superseded_at is null
    and id <> new.id;

  return new;
end;
$$;

create trigger pa_decisions_supersede_current
before insert on public.pa_decisions
for each row execute function app_private.supersede_current_decision();

create function app_private.assert_used_within_approved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_used integer;
  v_approved integer;
begin
  if tg_table_name = 'pa_utilization' then
    v_used := new.used_units;
    select d.approved_units
      into v_approved
    from public.pa_decisions d
    where d.organization_id = new.organization_id
      and d.prior_authorization_case_id = new.prior_authorization_case_id
      and d.superseded_at is null;
    v_approved := coalesce(v_approved, 0);
  else
    if new.superseded_at is not null then
      return new;
    end if;
    v_approved := new.approved_units;
    select u.used_units
      into v_used
    from public.pa_utilization u
    where u.organization_id = new.organization_id
      and u.prior_authorization_case_id = new.prior_authorization_case_id;
    v_used := coalesce(v_used, 0);
  end if;

  if v_used > v_approved then
    raise exception 'used units cannot exceed approved units on the current decision'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

create trigger pa_utilization_assert_units
before insert or update on public.pa_utilization
for each row execute function app_private.assert_used_within_approved();

create trigger pa_decisions_assert_units
before insert or update on public.pa_decisions
for each row execute function app_private.assert_used_within_approved();

create function app_private.initialize_authorization_case()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.pa_decisions (
    organization_id,
    prior_authorization_case_id,
    kind,
    requested_units,
    approved_units
  ) values (
    new.organization_id,
    new.id,
    'none',
    0,
    0
  );

  insert into public.pa_utilization (
    organization_id,
    prior_authorization_case_id,
    used_units
  ) values (
    new.organization_id,
    new.id,
    0
  );

  return new;
end;
$$;

create trigger prior_authorization_cases_initialize
after insert on public.prior_authorization_cases
for each row execute function app_private.initialize_authorization_case();

create function app_private.assert_action_source_links()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patient_id uuid;
begin
  if new.vob_case_id is not null then
    select v.patient_id
      into v_patient_id
    from public.vob_cases v
    where v.id = new.vob_case_id
      and v.organization_id = new.organization_id;

    if v_patient_id is null then
      raise exception 'action vob case was not found in this organization'
        using errcode = '23514';
    end if;

    if new.patient_id is not null and new.patient_id is distinct from v_patient_id then
      raise exception 'action patient must match the vob case patient'
        using errcode = '23514';
    end if;
  end if;

  if new.prior_authorization_case_id is not null then
    select a.patient_id
      into v_patient_id
    from public.prior_authorization_cases a
    where a.id = new.prior_authorization_case_id
      and a.organization_id = new.organization_id;

    if v_patient_id is null then
      raise exception 'action authorization case was not found in this organization'
        using errcode = '23514';
    end if;

    if new.patient_id is not null and new.patient_id is distinct from v_patient_id then
      raise exception 'action patient must match the authorization case patient'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

create trigger action_items_assert_links
before insert or update on public.action_items
for each row execute function app_private.assert_action_source_links();

revoke all on function app_private.queue_status_is_submitted_set(public.pa_queue_status) from public;
revoke all on function app_private.enforce_authorization_progression() from public;
revoke all on function app_private.assert_authorization_links() from public;
revoke all on function app_private.protect_decision_history() from public;
revoke all on function app_private.supersede_current_decision() from public;
revoke all on function app_private.assert_used_within_approved() from public;
revoke all on function app_private.initialize_authorization_case() from public;
revoke all on function app_private.assert_action_source_links() from public;
