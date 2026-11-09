# Phase 4B.7 — Workflow health and self-recovery

`sweep_workflow_health` examines one organization and at most 25 jobs. It selects expired or missing running leases, and transient retries whose wait has ended. Rows are locked in id order with `skip locked`, so a second sweep cannot recover the same job. A running job whose lease is still in the future is not selected.

A technical row returns to pending, or to retry wait when its backoff is still in the future. The attempt count is not increased by releasing a lease. The third attempt is already the limit: a transient row at that count becomes `retry_exhausted` instead of running again. If the latest administrator-entered fact fails the versioned workflow rule, the sweep escalates the job to review and does not clear that evidence. Missing eligibility, conflicting or outdated eligibility, missing documentation, permanent failure, and retry exhaustion are not selected for technical recovery. The sweep does not enqueue a stage and does not authorize treatment.

Each change appends `health_detected` and `health_recovered`, or a single `health_exhausted` or `health_escalated` event. A repeated sweep that changes nothing appends nothing. Those events cannot be updated. Workflow health and the Action Queue both count `health_recovered`. A failed read stays unknown rather than zero. The Action Queue still omits transient and abandoned-lease rows.

The function is executable by an authenticated administrator of that organization. The worker role cannot call it. No sweep is scheduled. Real payer operations stay disabled. This migration is applied only to a disposable local database. It has not been applied to hosted Supabase.
