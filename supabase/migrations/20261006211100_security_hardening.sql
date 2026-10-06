-- Security hardening after the initial schema review.
-- Authenticated clients cannot insert organizations.
-- Scheduler views return operational status only, with no member or group identifier.
-- Historical coverage, reauthorization links, human codes, and decision facts stay fixed.
-- This migration does not create a project, a credential, or an organization-creation RPC.

drop policy if exists organizations_insert_authenticated on public.organizations;

revoke insert on table public.organizations from authenticated;
revoke insert on table public.organizations from public;

do $extra_roles$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke insert on table public.organizations from anon';
    execute 'revoke execute on function app_private.bootstrap_organization() from anon';
  end if;

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'revoke all on table public.organizations from service_role';
  end if;
end;
$extra_roles$;

create or replace function app_private.bootstrap_organization()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.organization_settings (organization_id)
  values (new.id);

  insert into public.organization_counters (organization_id, series, prefix, next_value)
  values
    (new.id, 'patient', 'SM', 1001),
    (new.id, 'vob', 'VOB', 1001),
    (new.id, 'prior_authorization', 'PA', 1001);

  return new;
end;
$$;

comment on function app_private.bootstrap_organization() is
  'Trusted organization insert creates settings and counters only. It does not grant membership. The first administrator is a separate insert by that same trusted process.';

revoke all on function app_private.bootstrap_organization() from public;
revoke execute on function app_private.bootstrap_organization() from authenticated;

drop view if exists public.scheduler_coverage_summary;
drop view if exists public.scheduler_authorization_summary;
drop function if exists app_private.mask_identifier(text);

create view public.scheduler_coverage_summary
with (security_barrier = true, security_invoker = false)
as
select
  c.organization_id,
  c.id as coverage_id,
  c.patient_id,
  p.patient_code,
  p.display_name,
  p.program,
  c.payer_name,
  c.plan_type,
  c.coverage_rank,
  c.eligibility_status,
  c.effective_on,
  c.termination_on
from public.insurance_coverages c
join public.patients p
  on p.id = c.patient_id
 and p.organization_id = c.organization_id
join public.organization_members m
  on m.organization_id = c.organization_id
 and m.profile_id = auth.uid()
 and m.status = 'active'
 and m.role = 'scheduler';

comment on view public.scheduler_coverage_summary is
  'Scheduler coverage status for organizations where auth.uid() is an active scheduler. The query does not read member_id or group_number.';

create view public.scheduler_authorization_summary
with (security_barrier = true, security_invoker = false)
as
select
  a.organization_id,
  a.id as prior_authorization_case_id,
  a.case_code,
  a.patient_id,
  p.patient_code,
  p.display_name,
  p.program,
  c.payer_name,
  c.plan_type,
  c.coverage_rank,
  c.eligibility_status as coverage_eligibility_status,
  v.eligibility_status as vob_eligibility_status,
  a.service_name,
  a.queue_status,
  d.kind as decision_kind,
  d.effective_on as authorization_effective_on,
  d.expiration_on as authorization_expiration_on,
  coalesce(d.approved_units, 0) as authorized_units,
  coalesce(u.used_units, 0) as used_units,
  coalesce(d.approved_units, 0) - coalesce(u.used_units, 0) as remaining_units
from public.prior_authorization_cases a
join public.patients p
  on p.id = a.patient_id
 and p.organization_id = a.organization_id
join public.insurance_coverages c
  on c.id = a.coverage_id
 and c.organization_id = a.organization_id
left join public.vob_cases v
  on v.id = a.vob_case_id
 and v.organization_id = a.organization_id
left join public.pa_decisions d
  on d.prior_authorization_case_id = a.id
 and d.organization_id = a.organization_id
 and d.superseded_at is null
left join public.pa_utilization u
  on u.prior_authorization_case_id = a.id
 and u.organization_id = a.organization_id
join public.organization_members m
  on m.organization_id = a.organization_id
 and m.profile_id = auth.uid()
 and m.status = 'active'
 and m.role = 'scheduler';

comment on view public.scheduler_authorization_summary is
  'Scheduler authorization status. Membership is checked inside the view. Authorization numbers, payer references, confirmation numbers, evidence, and notes are omitted.';

revoke all on table public.scheduler_coverage_summary from public;
revoke all on table public.scheduler_authorization_summary from public;
grant select on public.scheduler_coverage_summary to authenticated;
grant select on public.scheduler_authorization_summary to authenticated;

comment on column public.insurance_coverages.member_id is
  'Insurance member identifier. Not a relational key. Scheduler views do not read this column.';

revoke update on table public.pa_decisions from authenticated;
drop policy if exists pa_decisions_update_operational on public.pa_decisions;

comment on table public.pa_decisions is
  'Decision facts are insert-only for authenticated clients. A new decision row supersedes the current row. Ordinary clients cannot update or delete a recorded decision.';

create or replace function app_private.protect_coverage_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.superseded_at is not null then
    raise exception 'superseded coverage history is immutable'
      using errcode = '55000';
  end if;

  if new.patient_id is distinct from old.patient_id
     or new.payer_name is distinct from old.payer_name
     or new.member_id is distinct from old.member_id
     or new.group_number is distinct from old.group_number then
    raise exception 'coverage payer, member, group, and patient are immutable; insert a new coverage row'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

comment on function app_private.protect_coverage_identity() is
  'Identity columns never change. A superseded coverage row cannot be updated, including its supersession pointer.';

create or replace function app_private.assert_vob_coverage_patient()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patient_id uuid;
begin
  if tg_op = 'UPDATE'
     and (
       new.patient_id is distinct from old.patient_id
       or new.coverage_id is distinct from old.coverage_id
       or new.vob_code is distinct from old.vob_code
     ) then
    raise exception 'vob patient, coverage, and vob_code are immutable'
      using errcode = '23514';
  end if;

  select c.patient_id
    into v_patient_id
  from public.insurance_coverages c
  where c.id = new.coverage_id
    and c.organization_id = new.organization_id;

  if v_patient_id is null or v_patient_id is distinct from new.patient_id then
    raise exception 'vob coverage must belong to the same patient and organization'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

create or replace function app_private.assert_authorization_links()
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
  if tg_op = 'UPDATE' and (
       new.patient_id is distinct from old.patient_id
       or new.case_code is distinct from old.case_code
       or new.previous_authorization_case_id is distinct from old.previous_authorization_case_id
     ) then
    raise exception 'authorization patient, case_code, and reauthorization link are immutable'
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

create or replace function app_private.protect_decision_history()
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

  if pg_catalog.pg_trigger_depth() <= 1
     and (
       new.superseded_at is distinct from old.superseded_at
       or new.superseded_by_decision_id is distinct from old.superseded_by_decision_id
     ) then
    raise exception 'decision supersession changes only when a new decision row is inserted'
      using errcode = '55000';
  end if;

  return new;
end;
$$;

comment on function app_private.protect_decision_history() is
  'Recorded decision facts never change. Supersession pointers move only from the insert trigger that records a newer decision.';

create function app_private.protect_patient_code()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.patient_code is distinct from old.patient_code then
    raise exception 'patient_code is immutable'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger patients_protect_code
before update on public.patients
for each row execute function app_private.protect_patient_code();

revoke all on function app_private.protect_patient_code() from public;
grant execute on function app_private.protect_patient_code() to authenticated;

comment on function app_private.protect_patient_code() is
  'patient_code is assigned once and stays the human identifier for that patient row.';
