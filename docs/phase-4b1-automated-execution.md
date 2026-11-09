# Phase 4B.1 — Automated workflow execution

This change adds an execution step that claims one durable workflow job, applies the existing stage planner, records the outcome, and enqueues the next stage only after that outcome commits. It does not start a scheduled or hosted worker.

`REAL_PAYER_OPERATIONS_ENABLED` stays false. A prepared packet still cannot authorize treatment or submit to a payer. Merging this branch does not approve a hosted migration, a worker login, credentials, PHI processing, or deployment.

The migration `supabase/migrations/20261108210000_workflow_execution.sql` is forward-only. Apply it only to a disposable local database. It has not been applied to hosted Supabase. It inserts no worker scope.

## Execution

`executeWorkflowOnce` recovers expired leases, claims the next due job, and calls `planWorkflow`. The planner remains the only stage rule. The database also rejects a success code or next stage that does not belong to the claimed stage, including a skipped, backward, or extra stage after reauthorization. On completion, the same database function writes the outcome and inserts the next stage with the idempotency key `stage-caseAnchor`. A rejected finish changes nothing. A repeat uses that key and does not add a second job. Missing, conflicting, outdated, or unverifiable facts settle to `needs_review` and do not enqueue a later stage.

The caller supplies structured facts. The engine does not read patient narratives, member identifiers, or payer payloads, and it does not write them to logs.

## Worker identity

`workflow_worker` is `NOLOGIN`, `NOBYPASSRLS`, and `NOINHERIT`. It is granted to the database owner so that owner can assume it for maintenance. It is not granted to `authenticated`, `anon`, `service_role`, or the eligibility worker. Its functions are not granted to those roles.

`workflow_worker_scopes` has row-level security and no application grants. A function runs only when the session role is `workflow_worker` and the organization has `activation_approved`. This migration does not insert that approval. An administrator login cannot call the worker functions. Provisioning the role and approving a scope are separate; this change does the first and not the second.

## Reliability

Each claim stores a new lease token. Finish, recovery, and the existing administrator recovery clear that token. A superseded token cannot finish a later claim. Two claims of one job produce one token. Transient retries stay bounded by the existing three-attempt rule. A failure inside the finish function rolls back the outcome and the next stage together.

## Visibility

The administrator workflow page lists execution outcome counts and blocked cases. It reports that the worker is not activated and not scheduled. Staff treatment queues are unchanged.

## Unresolved risks

- No organization has an approved worker scope, so execution cannot run in the application.
- Hosted Supabase has not received this migration.
- No runtime login, scheduler, or credential exists for the worker.
- Synthetic facts are supplied by the caller. A future approved worker still must not receive clinical narratives or payer payloads.
