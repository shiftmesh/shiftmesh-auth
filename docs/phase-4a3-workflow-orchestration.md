# Phase 4A.3 — Workflow orchestration

This change adds an organization-scoped job model for eligibility verification, prior-authorization requirement checks, documentation checks, packet preparation, authorization monitoring, and reauthorization. It does not start a worker, call a payer, or treat a prepared packet as approval.

`REAL_PAYER_OPERATIONS_ENABLED` stays `false`. Merging this branch does not approve a hosted migration, credentials, PHI processing, a scheduled job, or deployment.

The migration `supabase/migrations/20261108200000_workflow_orchestration.sql` is forward-only. Apply it only to a disposable local database. It has not been applied to hosted Supabase.

## Lifecycle

Jobs move through `pending`, `running`, `completed`, `retry_wait`, `needs_review`, and `failed`.

`enqueue_workflow_job` is idempotent on organization and idempotency key. A repeat returns the existing job and does not insert a second row. `claim_workflow_job` takes one pending or due retry with `FOR UPDATE SKIP LOCKED`, a 30-second lease, and a new random lease token. A second claim of that row is unavailable.

`settle_workflow_job` requires the same administrator, an unexpired lease, and the exact token from that claim. Recovery, cancellation, completion, and retry clear the current token. A later claim issues a different token. An older token cannot settle the new lease, and repeating a superseded token does not change the job. A repeated call with the token that already settled the current result returns replay and does not apply a second outcome. Completion records an allow-listed outcome code. The row cannot set treatment authorization, payer submission, or a stored payer decision; those columns are constrained false.

Missing, conflicting, outdated, or unverifiable eligibility, and missing documentation, settle to `needs_review`. Those stops are not retried. A permanent failure settles to `failed` and a later retry is rejected. A transient failure uses attempts one and two with a one-second then two-second backoff, then the third attempt becomes `retry_exhausted`.

`recover_expired_workflow_leases` returns a running job whose lease is already past to `pending` or `retry_wait`. It does not increment the attempt count and does not record a new outcome. Nothing in the application calls this on a schedule.

`cancel_workflow_job` is limited to an administrator and does not cancel a completed or failed job.

## Permissions

Operational members of the organization may enqueue. Only an administrator may claim, settle, recover, or cancel. Schedulers, anonymous clients, `service_role`, and the eligibility worker receive no execute grant. Row-level security lets an operational member select jobs in that organization and lets an administrator select the event trail. There is no insert or update grant for application roles. Direct writes are rejected.

The functions are narrow `SECURITY DEFINER` routines with an empty search path. Each one checks membership for the supplied organization. A null organization or another organization's id fails closed.

## Audit

`workflow_job_events` is append-only. A trigger writes one event for each job insert or update. The state functions do not write a second event. The event stores organization, job, prior state, new state, actor member, outcome code, and failure category. It has no narrative, payload, credential, or patient identifier column.

## Progression

`planWorkflow` decides the next stage from structured facts only. A prepared packet plans `packet_prepared` and does not authorize treatment, billing, or submission. Monitoring does not open reauthorization unless a recorded reauthorization fact is supplied. The treatment action queue does not import these jobs. Administrators can read counts and unresolved jobs at `/workflows`. No background worker is registered.

## Not done

Hosted migration approval, a reviewed worker identity, and any live payer connection remain outside this change.
