# Phase 4B.4 — Verified resumption

A blocked synthetic workflow resumes only after an administrator records corrective facts and a separate reevaluation accepts them. Recording the facts does not complete the job. Closing an exception as an administrator does not prove that the facts were corrected, and it does not resume the job.

Corrective facts are append-only rows in `workflow_corrections`. The stored values are eligibility, documentation, and whether a reauthorization fact was recorded. The row has no patient name, member identifier, or payer payload. Latest row for the organization and case wins, so a newer outdated or conflicting fact replaces an older verified one.

Reevaluation uses the same stage rules as workflow planning. Missing or outdated eligibility resumes only from `eligibility_corrected` when eligibility is verified. A conflict resumes only from `conflict_resolved` when eligibility is verified. Missing documentation resumes only from `documentation_completed` when documentation is ready and the earlier eligibility rules pass. A transient technical failure resumes only from `transient_cleared`, and that returns the job to pending. It does not complete the stage or enqueue a later stage.

Payer denials, medical-necessity decisions, clinical judgment, permanent failures, and retry exhaustion are rejected. A running job is rejected because its lease is still held. A second resume of a completed job returns replay. The next stage uses the existing idempotency key, so a concurrent resume cannot insert a second downstream job. Resumption never sets treatment authorization, payer submission, or a payer decision.

The workflow page counts five postures: awaiting evidence, ready for reevaluation, resumed, still blocked, and administratively closed. The action queue uses those words and omits a resumed row. An administratively closed row stays visible as not evidence-verified.

No worker is scheduled. Real payer operations stay disabled. This migration is applied only to a disposable local database. It has not been applied to hosted Supabase.
