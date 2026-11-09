# Phase 4B.2 — Monitoring, recovery, and exceptions

This change watches the workflow jobs that already exist. It does not start a worker, add a migration, or authorize treatment.

`monitorWorkflow` classifies each job from its recorded state and lease time:

- A running job with a missing or past lease is stalled. Its id is recoverable. Recovery uses the existing lease-recovery functions, which clear the token and do not increment the attempt.
- `retry_wait` is a transient failure still inside the three-attempt limit.
- `retry_exhausted` and `needs_review` are staff exceptions.
- Permanent failures and missing, conflicting, outdated, or unverifiable evidence are not resolved when some other job completes.
- `abandoned_lease` and `transient` exceptions resolve only after the job is no longer in that failing state.
- Repeated inputs for the same job and category produce one exception.

The administrator workflow page shows those counts, recovery events, and synthetic completion totals. A synthetic completion is not a payer authorization. Real payer operations stay disabled, and the worker stays inactive.

Completed-job totals come from stored outcome codes. Recovery counts come from append-only events that move a job from `running` back to `pending` or `retry_wait`. The page does not write jobs.

## Boundaries

No hosted migration is included. The local database tests roll back. There is no scheduler, credential, patient narrative, or payer payload. Cross-organization recovery is rejected because the worker function checks the organization scope before it updates any row.
