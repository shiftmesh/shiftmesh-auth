-- Verification of benefits history.
-- Many vob_cases may exist for one patient and coverage.
-- pa_requirement defaults to unknown and is never rewritten to no by a trigger.

create table public.vob_cases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  vob_code text not null,
  patient_id uuid not null,
  coverage_id uuid not null,
  queue_status public.vob_queue_status not null,
  current_stage smallint not null,
  priority public.action_priority not null,
  owner_member_id uuid,
  due_on date,
  review_outcome public.vob_review_outcome,
  eligibility_status public.eligibility_status not null,
  eligibility_effective_on date,
  eligibility_termination_on date,
  coverage_status_text text,
  verification_source text,
  eligibility_reference_number text,
  network_status public.network_status,
  behavioral_health_coverage text,
  copay_amount numeric(12, 2),
  coinsurance_percent numeric(5, 2),
  deductible_amount numeric(12, 2),
  deductible_met_amount numeric(12, 2),
  oop_maximum_amount numeric(12, 2),
  oop_met_amount numeric(12, 2),
  service_name text,
  service_coverage public.service_coverage,
  referral_required public.requirement_answer not null default 'unknown',
  pa_requirement public.requirement_answer not null default 'unknown',
  pa_requirement_resolved_by_member_id uuid,
  pa_requirement_resolved_at timestamptz,
  requirement_service text,
  requirement_source text,
  requirement_reference_number text,
  requirement_verified_on date,
  opened_at timestamptz not null default now(),
  completed_at timestamptz,
  created_by_member_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vob_cases_org_id_unique unique (organization_id, id),
  constraint vob_cases_code_unique unique (organization_id, vob_code),
  constraint vob_cases_code_format check (vob_code ~ '^VOB-[0-9]+$'),
  constraint vob_cases_stage check (current_stage between 1 and 6),
  constraint vob_cases_patient_fk
    foreign key (organization_id, patient_id)
    references public.patients (organization_id, id)
    on delete restrict,
  constraint vob_cases_coverage_fk
    foreign key (organization_id, coverage_id)
    references public.insurance_coverages (organization_id, id)
    on delete restrict,
  constraint vob_cases_owner_fk
    foreign key (organization_id, owner_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict,
  constraint vob_cases_requirement_resolver_fk
    foreign key (organization_id, pa_requirement_resolved_by_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict,
  constraint vob_cases_created_by_fk
    foreign key (organization_id, created_by_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict,
  constraint vob_cases_requirement_resolution check (
    pa_requirement = 'unknown'
    or (
      pa_requirement_resolved_by_member_id is not null
      and pa_requirement_resolved_at is not null
    )
  ),
  constraint vob_cases_eligibility_dates check (
    eligibility_termination_on is null
    or eligibility_effective_on is null
    or eligibility_termination_on >= eligibility_effective_on
  ),
  constraint vob_cases_money_nonnegative check (
    (copay_amount is null or copay_amount >= 0)
    and (deductible_amount is null or deductible_amount >= 0)
    and (deductible_met_amount is null or deductible_met_amount >= 0)
    and (oop_maximum_amount is null or oop_maximum_amount >= 0)
    and (oop_met_amount is null or oop_met_amount >= 0)
  ),
  constraint vob_cases_coinsurance_range check (
    coinsurance_percent is null
    or (coinsurance_percent >= 0 and coinsurance_percent <= 100)
  ),
  constraint vob_cases_deductible_met check (
    deductible_amount is null
    or deductible_met_amount is null
    or deductible_met_amount <= deductible_amount
  ),
  constraint vob_cases_oop_met check (
    oop_maximum_amount is null
    or oop_met_amount is null
    or oop_met_amount <= oop_maximum_amount
  )
);

create index vob_cases_patient_idx
  on public.vob_cases (organization_id, patient_id, opened_at);

create index vob_cases_coverage_idx
  on public.vob_cases (organization_id, coverage_id, opened_at);

create trigger vob_cases_touch_updated_at
before update on public.vob_cases
for each row execute function app_private.touch_updated_at();

create trigger vob_cases_reject_org_change
before update on public.vob_cases
for each row execute function app_private.reject_organization_change();

comment on column public.vob_cases.pa_requirement is
  'Defaults to unknown. A stored yes or no requires the member and timestamp. No trigger assigns no.';

comment on column public.vob_cases.eligibility_status is
  'Snapshot for this verification episode. unable_to_verify remains distinct from inactive.';

create table public.vob_checklist_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  vob_case_id uuid not null,
  item_code text not null,
  label text not null,
  status public.checklist_state not null,
  sort_order smallint not null,
  constraint vob_checklist_items_org_id_unique unique (organization_id, id),
  constraint vob_checklist_items_code_unique unique (vob_case_id, item_code),
  constraint vob_checklist_items_case_fk
    foreign key (organization_id, vob_case_id)
    references public.vob_cases (organization_id, id)
    on delete restrict,
  constraint vob_checklist_items_label_not_blank check (length(btrim(label)) > 0),
  constraint vob_checklist_items_code_not_blank check (length(btrim(item_code)) > 0)
);

create trigger vob_checklist_items_reject_org_change
before update on public.vob_checklist_items
for each row execute function app_private.reject_organization_change();

create table public.vob_verification_evidence (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  vob_case_id uuid not null,
  method public.verification_method not null,
  verified_by_member_id uuid not null,
  verified_at timestamptz not null,
  payer_representative text,
  reference_number text,
  source_notes text,
  supersedes_evidence_id uuid,
  created_at timestamptz not null default now(),
  constraint vob_verification_evidence_org_id_unique unique (organization_id, id),
  constraint vob_verification_evidence_case_fk
    foreign key (organization_id, vob_case_id)
    references public.vob_cases (organization_id, id)
    on delete restrict,
  constraint vob_verification_evidence_verifier_fk
    foreign key (organization_id, verified_by_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict,
  constraint vob_verification_evidence_not_self check (
    supersedes_evidence_id is distinct from id
  )
);

alter table public.vob_verification_evidence
  add constraint vob_verification_evidence_supersedes_fk
  foreign key (organization_id, supersedes_evidence_id)
  references public.vob_verification_evidence (organization_id, id)
  on delete restrict;

create index vob_verification_evidence_case_idx
  on public.vob_verification_evidence (organization_id, vob_case_id, verified_at);

create trigger vob_verification_evidence_append_only
before update or delete on public.vob_verification_evidence
for each row execute function app_private.reject_mutation();

comment on table public.vob_verification_evidence is
  'Append-only verification evidence. A correction is a new row with supersedes_evidence_id.';

create function app_private.assert_vob_coverage_patient()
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
     ) then
    raise exception 'vob patient and coverage links are immutable'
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

create trigger vob_cases_assert_links
before insert or update on public.vob_cases
for each row execute function app_private.assert_vob_coverage_patient();

revoke all on function app_private.assert_vob_coverage_patient() from public;
