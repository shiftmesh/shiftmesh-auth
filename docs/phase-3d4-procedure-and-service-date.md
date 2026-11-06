# Procedure code and service date

Phase 3D.3 can evaluate a requirement only when the inquiry includes a procedure code and a service date. Stored prior authorization cases do not have either fact.

`prior_authorization_cases.due_on` is an operational due date. It is not the date of service and is not used as one. `payer_name` and coverage `plan_type` are already read when present. `pa_document_items` stores checklist status only (`item_code`, `status`) and an opaque row id. Those indicators are read. Document names, clinical narratives, diagnosis text, and file bytes are not selected.

No procedure code or service date is invented for a stored case. Until the columns below exist, a documentation proposal that needs a dated rule stays `unknown`, and a requirement proposal stays incomplete.

## Proposed forward-only migration

Not approved for hosted databases. This statement is not in `supabase/migrations` and is not applied by this pull request.

```sql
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
```

The columns are nullable. Existing rows stay null. A later approved migration can add them without backfilling codes or dates.
