# Phase 3C.2 — Automated eligibility verification

Status: first increment prepared on `feature/phase-3c2-automated-eligibility`. The worker migration is not applied to local or hosted databases.

Staff still use the Phase 3C.1 form only when automation cannot accept a response. The form continues to call `save_vob_eligibility`. The unattended path does not call that RPC and does not set a user JWT.

## Pipeline

1. `workerScopeAllows` checks an explicit organization scope. An empty scope denies every organization. A worker scoped to one organization does not receive the payer response for another organization.
2. `inquireSimulatedPayer` returns a catalogued fictional 271-shaped response. An unknown policy code returns `unrecognized_policy`. It does not reuse another policy's benefit.
3. `mapSimulatedResponse` copies supported benefit fields into the eligibility model. Unknown statuses, invalid dates, inverted dates, and over-length text fail mapping. Missing dates stay null.
4. `classifyEligibilityResponse` returns `accepted`, `retryable`, or `human_review`.
5. `resolveAttempt` treats the transaction id as the idempotency key inside one organization. The same key and result replay. The same key with a different case or result conflicts. A repeated apply does not update the case again.
6. `automationAuditMetadata` allows only `source`, `adapter`, `outcome`, and, for an accepted active or inactive finding, `eligibility_status`. `sanitizeEvidencePayload` drops identifier and credential keys from any untrusted payload.

Accepted findings are verified active or inactive responses that include a verification source and an effective date. Pending, unknown, incomplete, unreliable, rejected, and unrecognized responses do not complete the checklist and do not supply eligibility columns. A timeout is retryable and also does not change the case.

The fictional verified active catalog entry uses `Payer portal (demo)`, `2026-11-01`, `Active coverage confirmed - demo`, and `DEMO-ELIG-001`. Those values are stored only because the catalog states them.

## Worker boundary prepared for review

`supabase/migrations/20261103220000_automated_eligibility_worker.sql` is the database boundary. It is not applied.

The migration refuses to run until this role exists outside the migration transaction:

```sql
create role eligibility_worker nologin nobypassrls noinherit;
```

`apply_automated_eligibility` is `SECURITY INVOKER` with an empty `search_path`. It requires `current_user` to be `eligibility_worker` and requires a row in `app_private.eligibility_worker_scopes` for the organization. This migration inserts no scope rows. Execute is granted only to `eligibility_worker` and revoked from `public`, `anon`, `authenticated`, and `service_role`. Execute on `save_vob_eligibility` is revoked from `eligibility_worker`.

The function locks the case in that organization, rejects a closed case before any write, and recomputes the accepted-field rules. Only an accepted result updates eligibility columns and marks the eligibility checklist complete. Retry and human review insert an attempt, evidence, and audit, and leave the case columns unchanged. A repeated transaction returns `replay` before the case update. Evidence is built from the checked columns, not from caller-supplied JSON. The audit insert uses the allowlisted keys. `eligibility_automation_exceptions` is a `security_invoker` view of open cases whose latest attempt is `human_review`, and it does not include the evidence payload.

The worker grant on `vob_cases` is limited to the eligibility columns. It cannot insert a case or update insurance coverage. Existing `vob_verification_evidence` requires a member id, so automation evidence is a separate append-only table. No server action calls this function.

## Decisions awaiting approval

- Create `eligibility_worker` as `NOLOGIN`, `NOBYPASSRLS`, and `NOINHERIT`, then apply the migration. Until that approval, the migration stays unapplied.
- Grant each organization explicitly in `app_private.eligibility_worker_scopes`. No organization is granted here.
- Choose the runtime connection that may `SET ROLE eligibility_worker`. This increment does not add one.
- Verified inactive coverage is accepted and can complete the eligibility checklist. Pending and unknown statuses cannot.
- GitHub Actions runs `npm test`, which includes these pure tests and the SQL contract test. It does not execute the worker migration.

## Verification

`src/lib/vob/automation/automation.test.ts` covers the fictional active response, incomplete and rejected responses, retryable timeout, unrecognized policies, pending responses, inactive responses, duplicate transactions, cross-organization denial, and payload sanitizing. `src/lib/vob/automation/worker.contract.test.mjs` reads the unapplied migration. Neither test connects to hosted Supabase.
