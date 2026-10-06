-- Concurrency-safe organization-scoped human codes.
-- The counter row is updated in place. Codes are not derived from max(existing code) + 1.
-- A later seed may insert SM-10xx or PA-10xx explicitly, then set next_value above those suffixes.

create function app_private.allocate_human_code(
  p_organization_id uuid,
  p_series text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prefix text;
  v_assigned integer;
begin
  if auth.uid() is null
     or not app_private.is_operational(p_organization_id) then
    raise exception 'code allocation requires an active operational member'
      using errcode = '42501';
  end if;

  if p_series not in ('patient', 'vob', 'prior_authorization') then
    raise exception 'unknown code series'
      using errcode = '23514';
  end if;

  update public.organization_counters
  set next_value = next_value + 1
  where organization_id = p_organization_id
    and series = p_series
  returning prefix, next_value - 1
  into v_prefix, v_assigned;

  if v_assigned is null then
    raise exception 'organization code counter is missing'
      using errcode = '23514';
  end if;

  return v_prefix || '-' || v_assigned::text;
end;
$$;

comment on function app_private.allocate_human_code(uuid, text) is
  'Locks the organization counter row with UPDATE and returns the assigned code. Does not query existing codes.';

create function app_private.assign_patient_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.patient_code is null or btrim(new.patient_code) = '' then
    new.patient_code := app_private.allocate_human_code(new.organization_id, 'patient');
  end if;
  return new;
end;
$$;

create function app_private.assign_vob_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.vob_code is null or btrim(new.vob_code) = '' then
    new.vob_code := app_private.allocate_human_code(new.organization_id, 'vob');
  end if;
  return new;
end;
$$;

create function app_private.assign_case_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.case_code is null or btrim(new.case_code) = '' then
    new.case_code := app_private.allocate_human_code(new.organization_id, 'prior_authorization');
  end if;
  return new;
end;
$$;

create trigger patients_assign_code
before insert on public.patients
for each row execute function app_private.assign_patient_code();

create trigger vob_cases_assign_code
before insert on public.vob_cases
for each row execute function app_private.assign_vob_code();

create trigger prior_authorization_cases_assign_code
before insert on public.prior_authorization_cases
for each row execute function app_private.assign_case_code();

revoke all on function app_private.allocate_human_code(uuid, text) from public;
revoke all on function app_private.assign_patient_code() from public;
revoke all on function app_private.assign_vob_code() from public;
revoke all on function app_private.assign_case_code() from public;
