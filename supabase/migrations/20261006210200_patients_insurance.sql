-- Patients and insurance coverage history.
-- patient_code is the human identifier. id is the relational key.
-- member_id and group_number are attributes, never keys.

create table public.patients (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  patient_code text not null,
  display_name text not null,
  program text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint patients_org_id_unique unique (organization_id, id),
  constraint patients_code_unique unique (organization_id, patient_code),
  constraint patients_code_format check (patient_code ~ '^SM-[0-9]+$'),
  constraint patients_display_name_not_blank check (length(btrim(display_name)) > 0),
  constraint patients_program_not_blank check (length(btrim(program)) > 0)
);

create index patients_organization_idx on public.patients (organization_id);

create trigger patients_touch_updated_at
before update on public.patients
for each row execute function app_private.touch_updated_at();

create trigger patients_reject_org_change
before update on public.patients
for each row execute function app_private.reject_organization_change();

comment on column public.patients.patient_code is
  'Organization-scoped human code such as SM-1001. Not the primary key.';

create table public.insurance_coverages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  patient_id uuid not null,
  payer_name text not null,
  member_id text not null,
  group_number text,
  plan_type text,
  subscriber_relationship text,
  coverage_rank smallint not null,
  eligibility_status public.eligibility_status not null,
  effective_on date not null,
  termination_on date,
  superseded_at timestamptz,
  superseded_by_coverage_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint insurance_coverages_org_id_unique unique (organization_id, id),
  constraint insurance_coverages_patient_fk
    foreign key (organization_id, patient_id)
    references public.patients (organization_id, id)
    on delete restrict,
  constraint insurance_coverages_rank_positive check (coverage_rank >= 1),
  constraint insurance_coverages_dates check (
    termination_on is null or termination_on >= effective_on
  ),
  constraint insurance_coverages_supersession_pair check (
    (superseded_by_coverage_id is null and superseded_at is null)
    or (superseded_by_coverage_id is not null and superseded_at is not null)
  ),
  constraint insurance_coverages_not_self check (
    superseded_by_coverage_id is distinct from id
  ),
  constraint insurance_coverages_payer_not_blank check (length(btrim(payer_name)) > 0),
  constraint insurance_coverages_member_not_blank check (length(btrim(member_id)) > 0)
);

alter table public.insurance_coverages
  add constraint insurance_coverages_superseded_by_fk
  foreign key (organization_id, superseded_by_coverage_id)
  references public.insurance_coverages (organization_id, id)
  on delete restrict;

create unique index insurance_coverages_one_current_rank
  on public.insurance_coverages (organization_id, patient_id, coverage_rank)
  where superseded_at is null;

create index insurance_coverages_patient_idx
  on public.insurance_coverages (organization_id, patient_id);

create trigger insurance_coverages_touch_updated_at
before update on public.insurance_coverages
for each row execute function app_private.touch_updated_at();

create trigger insurance_coverages_reject_org_change
before update on public.insurance_coverages
for each row execute function app_private.reject_organization_change();

create function app_private.protect_coverage_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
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

create trigger insurance_coverages_protect_identity
before update on public.insurance_coverages
for each row execute function app_private.protect_coverage_identity();

comment on table public.insurance_coverages is
  'One row per policy period. Multiple current ranks are allowed. Supersede a policy by inserting a new row.';

comment on column public.insurance_coverages.eligibility_status is
  'Authoritative current eligibility for this policy. unable_to_verify is not inactive.';

comment on column public.insurance_coverages.member_id is
  'Insurance member identifier. Not a relational key. Scheduler views receive a mask, not this column.';

revoke all on function app_private.protect_coverage_identity() from public;
