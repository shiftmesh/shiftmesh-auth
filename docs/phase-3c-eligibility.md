# Phase 3C.1 — Eligibility verification

Status: implemented on draft branch `feature/phase-3c-eligibility`. Migration `supabase/migrations/20261103140000_save_vob_eligibility.sql` is applied to ShiftMesh Auth Dev only. It is not applied to production.

## Behavior

Operational staff can edit the eligibility finding on an existing VOB workspace. The editable fields are the case snapshot already stored on `public.vob_cases`:

- `eligibility_status` (`active`, `inactive`, `pending`, `unable_to_verify`)
- `eligibility_effective_on`
- `eligibility_termination_on`
- `coverage_status_text`
- `verification_source`
- `eligibility_reference_number`

Save draft stores those fields and sets the `eligibility` checklist item to `needs_review`. Complete eligibility stores the same fields and sets that item to `complete` after validation. Neither action changes `queue_status`, `current_stage`, `review_outcome`, `completed_at`, the patient, the coverage, or any other checklist item. Neither action inserts a `vob_cases` row.

`public.vob_queue_status` is `not_started`, `in_progress`, `needs_review`, `verified`, and `unable_to_verify`. There is no `closed` value. `verified` is the completed queue outcome. `completed_at` is the closure timestamp. The RPC accepts an edit only when `completed_at` is null and `queue_status` is `not_started`, `in_progress`, or `needs_review`. `verified`, queue `unable_to_verify`, and any row with `completed_at` set are rejected with `P0003` before the case update and before the audit insert. `review_outcome` does not close the case.

A draft may omit the source and both dates. Completion requires a non-blank verification source. An `active` or `inactive` finding also requires an effective date. `pending` and `unable_to_verify` can be completed without dates. The saved status is the selected status. Nothing rewrites `pending`, `inactive`, or `unable_to_verify` to `active`.

The end date must be on or after the effective date when both are present.

`eligibility_status` is the Postgres enum, so a value outside those four findings is rejected by the function signature. The text columns have no table length check. This RPC rejects payer wording longer than 500 characters, a verification source longer than 200 characters, and a reference number longer than 100 characters. That rejection also happens before any write.

## Authorization and audit

`public.save_vob_eligibility` is `SECURITY INVOKER` with an empty `search_path`. It requires a signed-in user and an active administrator, manager, or VOB/PA specialist in the case organization. It locks the case row, updates only the eligibility columns, updates the eligibility checklist item, and inserts one `audit_events` row. Execute is granted to `authenticated` and revoked from `public`, `anon`, and `service_role`.

The server action uses the earliest active membership and rejects a scheduler before the RPC. The organization id and case id come from that membership and the workspace, not from a caller-supplied organization.

Audit metadata contains `source` (`eligibility_draft` or `eligibility_complete`), `eligibility_status`, `checklist_code`, and `checklist_status`. It does not include the reference number, verification source text, payer wording, member identifier, or group number.

## Verification

Automated coverage is `src/lib/vob/eligibility.test.ts`, `src/lib/vob/eligibility.contract.test.mjs`, `src/lib/vob/eligibility.rpc.integration.test.mjs`, and `tests/e2e/eligibility.spec.ts`. The form test submits the fictional draft values `Payer portal (demo)`, `2026-11-01`, `Active coverage confirmed - demo`, and `DEMO-ELIG-001` for both draft and completion, and it checks that a blank draft becomes null. The RPC test runs those same values through `save_vob_eligibility` on the local database and rolls the transaction back. It skips when that database is not running.

`npm run test:e2e` repeats the browser flow on a disposable local Supabase only. It signs in a seeded operational user, starts verification, saves those draft values, reloads, completes eligibility, and checks the audit, the original coverage, and a single case. The runner refuses any Supabase URL other than `https://127.0.0.1:8443`. It removes the fixture when the run finishes, including after a failure. `npm test` does not start this browser run. GitHub Actions does not have this local database. Do not create a second hosted case.

## Remaining limitations

- An operational member can still update `vob_cases` directly through the existing table grant. This RPC is the application path. It does not revoke that older grant.
- `vob_code`, `organization_id`, and `created_by_member_id` are not given a new immutability trigger in this migration. This RPC does not write those columns.
- Each save appends one audit event, including a repeated save of the same finding.
- A draft moves the eligibility checklist item to `needs_review`, including when that item was already `complete`.
- Completing eligibility does not mark the case verified and does not advance the stage.
- A verified, queue unable-to-verify, or completed case cannot be edited through this RPC. Direct table updates by an operational member are still granted by the earlier policies.
- `needs_review` and `not_started` remain editable while `completed_at` is null. `review_outcome` alone does not lock the case.
- The reference number and verification source are stored on the case. They are omitted from the audit payload and from this document's examples.
- Scheduler denial inside the RPC is `P0002` when row-level security hides the case. The server action returns the access message before calling the RPC.
- The page uses the earliest active membership. The RPC allows any organization where the caller is an active operational member.
- GitHub Actions workflow `.github/workflows/phase-3b-checks.yml` is active, and earlier runs were `startup_failure` on the deleted `BuildFailed` workflow. Local checks remain required until a job runs.
- This migration is deployed to ShiftMesh Auth Dev. It is not deployed to production. The manual form remains the exception path. The primary workflow is the automation roadmap in `docs/phase-3c-automation-roadmap.md`.
