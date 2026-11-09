# Phase 4A.4 — Nonproduction readiness

This change validates the synthetic verification and prior-authorization path and adds a read-only administrator report. The report decision is NO-GO. Passing a synthetic check does not apply a hosted migration, create a worker, store credentials, connect a payer, process PHI, or deploy.

`REAL_PAYER_OPERATIONS_ENABLED` and `HIPAA_CERTIFICATION_CLAIMED` stay false. Merging this branch is not an operational approval.

No new hosted migration is included. Local tests use the disposable database and roll back.

## Synthetic path

A complete fictional case walks eligibility verification, prior-authorization requirement determination, documentation completeness, packet preparation, authorization monitoring, and reauthorization. Each completed stage keeps treatment authorization, payer submission, and stored payer decisions false.

Missing, conflicting, or outdated eligibility stops at eligibility verification. Missing documentation stops before a later stage is treated as approval. The database scenario records those stops with lease tokens and does not enqueue a follow-on job after a review stop.

The same database scenario repeats a packet key without a second job, rejects a superseded lease token after recovery and reclaim, accepts only the current token once, and rejects a scheduler, a forged organization, a direct table write, and an audit update. A second connection cannot claim the same job.

## Readiness report

`/readiness` is visible to an administrator. It separates passed synthetic and gate checks from missing attestations and deployment blockers.

Business associate agreement and security risk analysis are missing evidence until an administrator has recorded those attestations. A recorded attestation is evidence only. Hosted migrations, a worker identity, credentials, a live payer connection, PHI processing, and deployment stay blockers because no approval record exists for them.

The decision remains NO-GO when every synthetic check passes and when attestations are present. The page does not start a worker or change a gate.

## Unresolved blockers

- Hosted Supabase has not received the workflow, governance, or idempotency migrations through this change.
- No reviewed worker identity is authorized, and no worker is scheduled.
- No business associate agreement, security risk analysis, credential approval, payer connection, PHI processing approval, or deployment approval is granted by the synthetic tests.
- The report does not establish HIPAA certification or compliance.
