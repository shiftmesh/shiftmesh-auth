# Phase 4B.3 — Durable exception lifecycle

Workflow exceptions are stored per organization, job, and category. A database trigger maintains them in the same transaction as the job change. The application does not grant insert or update on the tables.

Open rows are unique. A second write for the same organization, job, and category updates or reopens that row instead of inserting another. `created`, `updated`, `resolved`, and `reopened` are appended to `workflow_exception_events`. Those events cannot be updated or deleted by application roles.

`transient` and `abandoned_lease` resolve with `verified_state` only when the job leaves that condition. Missing, conflicting, outdated, unverifiable, permanent, and retry-exhausted exceptions stay open. Completing a different stage does not close them. An administrator of the same organization can record an authorized resolution. The worker role cannot.

The action queue shows open staff categories for the signed-in organization and omits automatic retry rows. It does not show another organization's records and does not include patient names or payer payloads. If the exception read fails, the queue reports that the read failed. The workflow page shows the persisted open count beside the synthetic completion total.

No worker is scheduled. Real payer operations stay disabled. This migration is applied only to a disposable local database. It has not been applied to hosted Supabase.
