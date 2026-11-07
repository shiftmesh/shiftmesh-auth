-- Nullable service facts for prior authorization cases.
-- Existing rows stay null. This migration does not backfill procedure codes or service dates.

alter table public.prior_authorization_cases
  add column procedure_code text,
  add column service_on date;

alter table public.prior_authorization_cases
  add constraint prior_authorization_cases_procedure_code_format
    check (
      procedure_code is null
      or procedure_code ~ '^[A-Z0-9]{4,5}$'
    );

comment on column public.prior_authorization_cases.procedure_code is
  'CPT or HCPCS code for the requested service. Null until staff or an approved source records it.';

comment on column public.prior_authorization_cases.service_on is
  'Date of service used for rule selection. Not the operational due date.';
