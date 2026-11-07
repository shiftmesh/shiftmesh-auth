# Procedure code and service date

Phase 3D.3 can evaluate a requirement only when the inquiry includes a procedure code and a service date. Stored prior authorization cases do not have either fact.

`prior_authorization_cases.due_on` is an operational due date. It is not the date of service and is not used as one. `payer_name` and coverage `plan_type` are already read when present. `pa_document_items` stores checklist status only (`item_code`, `status`) and an opaque row id. Those indicators are read. Document names, clinical narratives, diagnosis text, and file bytes are not selected.

No procedure code or service date is invented for a stored case. A null value stays null. Packet preparation stays blocked until both facts are recorded. A documentation or requirement proposal that needs a dated rule stays unresolved while either fact is null.

## Forward-only migration

The nullable columns are added by `supabase/migrations/20261107010000_prior_authorization_service_facts.sql`. Existing rows stay null. The migration does not copy `due_on` and does not backfill codes or dates. It is not applied to a hosted database by the packet-preparation change.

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

The columns are nullable. A case inserted without them remains valid. Packet assembly reads the stored values and does not substitute the operational due date.
