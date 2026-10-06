-- Prior authorization episodes, checklist items, decisions, and utilization.
-- Reauthorization inserts a new case linked by previous_authorization_case_id.
-- authorization_number is an attribute of a decision, never a key.
-- remaining units are not stored on pa_utilization.

create table public.prior_authorization_cases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  case_code text not null,
  patient_id uuid not null,
  coverage_id uuid not null,
  vob_case_id uuid,
  previous_authorization_case_id uuid,
  service_name text not null,
  queue_status public.pa_queue_status not null,
  current_stage smallint not null,
  blocked_stage smallint,
  priority public.action_priority not null,
  owner_member_id uuid,
  due_on date,
  pa_requirement public.requirement_answer not null default 'unknown',
  pa_requirement_resolved_by_member_id uuid,
  pa_requirement_resolved_at timestamptz,
  requirement_source text,
  requirement_verified_on date,
  requirement_payer_reference text,
  review_status public.pa_review_status not null default 'not_started',
  reviewed_by_member_id uuid,
  reviewed_on date,
  review_notes text,
  submitted boolean not null default false,
  submitted_at timestamptz,
  submission_method text,
  payer_name text,
  confirmation_number text,
  submitted_by_member_id uuid,
  last_follow_up_at timestamptz,
  next_follow_up_on date,
  payer_representative text,
  follow_up_reference_number text,
  follow_up_notes text,
  additional_information_requested boolean not null default false,
  additional_information_detail text,
  workflow_block_reason public.workflow_block_reason,
  created_by_member_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint prior_authorization_cases_org_id_unique unique (organization_id, id),
  constraint prior_authorization_cases_code_unique unique (organization_id, case_code),
  constraint prior_authorization_cases_code_format check (case_code ~ '^PA-[0-9]+$'),
  constraint prior_authorization_cases_stage check (current_stage between 1 and 8),
  constraint prior_authorization_cases_blocked_stage check (
    blocked_stage is null or blocked_stage between 1 and 8
  ),
  constraint prior_authorization_cases_not_self check (
    previous_authorization_case_id is null
    or previous_authorization_case_id <> id
  ),
  constraint prior_authorization_cases_service_not_blank check (length(btrim(service_name)) > 0),
  constraint prior_authorization_cases_requirement_resolution check (
    pa_requirement = 'unknown'
    or (
      pa_requirement_resolved_by_member_id is not null
      and pa_requirement_resolved_at is not null
    )
  ),
  constraint prior_authorization_cases_submitted_timestamp check (
    submitted = false or submitted_at is not null
  ),
  constraint prior_authorization_cases_submitted_status check (
    queue_status not in (
      'submitted',
      'payer_review',
      'additional_information_requested',
      'approved',
      'partial_approval',
      'denied',
      'expiring_soon',
      'expired',
      'reauthorization_needed'
    )
    or submitted = true
  ),
  constraint prior_authorization_cases_patient_fk
    foreign key (organization_id, patient_id)
    references public.patients (organization_id, id)
    on delete restrict,
  constraint prior_authorization_cases_coverage_fk
    foreign key (organization_id, coverage_id)
    references public.insurance_coverages (organization_id, id)
    on delete restrict,
  constraint prior_authorization_cases_vob_fk
    foreign key (organization_id, vob_case_id)
    references public.vob_cases (organization_id, id)
    on delete restrict,
  constraint prior_authorization_cases_owner_fk
    foreign key (organization_id, owner_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict,
  constraint prior_authorization_cases_requirement_resolver_fk
    foreign key (organization_id, pa_requirement_resolved_by_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict,
  constraint prior_authorization_cases_reviewer_fk
    foreign key (organization_id, reviewed_by_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict,
  constraint prior_authorization_cases_submitter_fk
    foreign key (organization_id, submitted_by_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict,
  constraint prior_authorization_cases_created_by_fk
    foreign key (organization_id, created_by_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict
);

alter table public.prior_authorization_cases
  add constraint prior_authorization_cases_previous_fk
  foreign key (organization_id, previous_authorization_case_id)
  references public.prior_authorization_cases (organization_id, id)
  on delete restrict;

create index prior_authorization_cases_patient_idx
  on public.prior_authorization_cases (organization_id, patient_id);

create index prior_authorization_cases_previous_idx
  on public.prior_authorization_cases (organization_id, previous_authorization_case_id);

create trigger prior_authorization_cases_touch_updated_at
before update on public.prior_authorization_cases
for each row execute function app_private.touch_updated_at();

create trigger prior_authorization_cases_reject_org_change
before update on public.prior_authorization_cases
for each row execute function app_private.reject_organization_change();

comment on column public.prior_authorization_cases.case_code is
  'Organization-scoped human code such as PA-1001. Not the primary key.';

comment on column public.prior_authorization_cases.previous_authorization_case_id is
  'Prior case UUID for reauthorization. A new row is inserted. The previous case is not overwritten.';

comment on column public.prior_authorization_cases.workflow_block_reason is
  'Optional explanation for staff and audit. Not the eligibility gate.';

comment on column public.prior_authorization_cases.pa_requirement is
  'Copied at insert from the source VOB when staff open the case. Later VOB rows do not update this value.';

create table public.pa_document_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  prior_authorization_case_id uuid not null,
  item_code text not null,
  name text not null,
  status public.pa_doc_status not null,
  sort_order smallint not null,
  constraint pa_document_items_org_id_unique unique (organization_id, id),
  constraint pa_document_items_code_unique unique (prior_authorization_case_id, item_code),
  constraint pa_document_items_case_fk
    foreign key (organization_id, prior_authorization_case_id)
    references public.prior_authorization_cases (organization_id, id)
    on delete restrict,
  constraint pa_document_items_name_not_blank check (length(btrim(name)) > 0),
  constraint pa_document_items_code_not_blank check (length(btrim(item_code)) > 0)
);

create trigger pa_document_items_reject_org_change
before update on public.pa_document_items
for each row execute function app_private.reject_organization_change();

comment on table public.pa_document_items is
  'Checklist status only. No document bytes, diagnosis codes, or medical-necessity score.';

create table public.pa_decisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  prior_authorization_case_id uuid not null,
  kind public.pa_decision_kind not null,
  decision_on date,
  authorization_number text,
  approved_service text,
  effective_on date,
  expiration_on date,
  requested_units integer not null default 0,
  approved_units integer not null default 0,
  payer_reference text,
  denial_reason_category text,
  denial_explanation text,
  appeal_recommended_for_review boolean not null default false,
  recorded_by_member_id uuid,
  recorded_at timestamptz not null default now(),
  superseded_at timestamptz,
  superseded_by_decision_id uuid,
  constraint pa_decisions_org_id_unique unique (organization_id, id),
  constraint pa_decisions_case_fk
    foreign key (organization_id, prior_authorization_case_id)
    references public.prior_authorization_cases (organization_id, id)
    on delete restrict,
  constraint pa_decisions_recorder_fk
    foreign key (organization_id, recorded_by_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict,
  constraint pa_decisions_kind_date check (
    kind = 'none' or decision_on is not null
  ),
  constraint pa_decisions_units_nonnegative check (
    requested_units >= 0 and approved_units >= 0
  ),
  constraint pa_decisions_denied_units check (
    kind <> 'denied' or approved_units = 0
  ),
  constraint pa_decisions_expiration check (
    expiration_on is null or effective_on is null or expiration_on >= effective_on
  ),
  constraint pa_decisions_supersession_pair check (
    (superseded_by_decision_id is null and superseded_at is null)
    or (superseded_by_decision_id is not null and superseded_at is not null)
  ),
  constraint pa_decisions_not_self check (
    superseded_by_decision_id is distinct from id
  )
);

alter table public.pa_decisions
  add constraint pa_decisions_superseded_by_fk
  foreign key (organization_id, superseded_by_decision_id)
  references public.pa_decisions (organization_id, id)
  on delete restrict
  deferrable initially deferred;

create unique index pa_decisions_one_current
  on public.pa_decisions (prior_authorization_case_id)
  where superseded_at is null;

create index pa_decisions_case_idx
  on public.pa_decisions (organization_id, prior_authorization_case_id, recorded_at);

comment on column public.pa_decisions.authorization_number is
  'Payer authorization number. Not a primary key and not a foreign key.';

comment on column public.pa_decisions.appeal_recommended_for_review is
  'Staff flag only. No appeal is submitted by the database.';

create table public.pa_utilization (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  prior_authorization_case_id uuid not null,
  used_units integer not null default 0,
  updated_by_member_id uuid,
  updated_at timestamptz not null default now(),
  constraint pa_utilization_org_id_unique unique (organization_id, id),
  constraint pa_utilization_case_unique unique (prior_authorization_case_id),
  constraint pa_utilization_case_fk
    foreign key (organization_id, prior_authorization_case_id)
    references public.prior_authorization_cases (organization_id, id)
    on delete restrict,
  constraint pa_utilization_updater_fk
    foreign key (organization_id, updated_by_member_id)
    references public.organization_members (organization_id, id)
    on delete restrict,
  constraint pa_utilization_used_units_nonnegative check (used_units >= 0)
);

create trigger pa_utilization_touch_updated_at
before update on public.pa_utilization
for each row execute function app_private.touch_updated_at();

create trigger pa_utilization_reject_org_change
before update on public.pa_utilization
for each row execute function app_private.reject_organization_change();

comment on table public.pa_utilization is
  'Stores used_units only. Authorized units live on the current pa_decisions row. Remaining units are a view.';

create trigger pa_decisions_reject_org_change
before update on public.pa_decisions
for each row execute function app_private.reject_organization_change();
