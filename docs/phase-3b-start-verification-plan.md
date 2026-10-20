# Phase 3B — Start Verification

Status: implementation is committed on draft PR #17, branch `feature/phase-3b-start-verification`. The final review is accepted. PR #17 is not merged.

Migration `supabase/migrations/20261014031000_start_vob_verification.sql` is deployed to hosted ShiftMesh Auth Dev (`wwevkmvazkdhjzspfnrq`). Browser testing passed for fictional case `VOB-1001`.

## Goal
An authorized operational staff member starts a VOB verification for one current insurance policy from the VOB queue. The action creates the first verification case and its initial checklist, records an audit event, then opens `/vob/VOB-####`. A repeated request opens that same case.

## One case per policy
`public.start_vob_verification(p_coverage_id, p_organization_id)` locks the current rank 1 or 2 coverage and returns the latest case for that policy (`opened_at` descending, then `vob_code` descending). When a case already exists, the function returns its code and does not insert another case, checklist, or audit event.

This is one case per policy for the Start Verification workflow. A finished case is still returned. Future verification episodes require a separate workflow; this RPC is not that workflow.

The schema still allows many `vob_cases` rows for one coverage. The one-case behavior is the coverage-row lock and the early return, not a unique constraint. A direct insert by an operational member can create another row. That path is outside Start Verification.

## Implemented behavior
- The server action checks the signed-in membership, rejects a scheduler, and re-reads the selected coverage in that membership's organization before calling the RPC.
- The RPC is `SECURITY INVOKER` with an empty `search_path`. It requires an active administrator, manager, or VOB/PA specialist in the coverage's organization.
- The inserted case is `in_progress`, stage 1, priority normal, with eligibility copied from the coverage. Prior authorization and referral stay `unknown`. `created_by_member_id` is the operational membership. Owner stays unset.
- The checklist items are eligibility, benefits, pa-requirement, evidence, and review, each `missing`.
- One sanitized audit event records the start. It does not copy insurance member or group identifiers.
- Execute is granted to `authenticated`. Execute is revoked from `public`, `anon`, and `service_role`.
- Current primary and secondary policies are separate. Rank 3, superseded policies, and patients without a current rank 1 or 2 policy cannot start.
- Any current rank 1 or 2 policy can start, including eligibility `inactive`, `pending`, and `unable_to_verify`. The case stores that eligibility as a snapshot.
- A deactivated member cannot start. The membership status value is `deactivated`.

## Verification recorded for the accepted review
Browser testing passed for `VOB-1001`. A later read-only check of ShiftMesh Auth Dev found that single hosted case unchanged:

- Organization: ShiftMesh Auth Demo
- Patient: Fictional Avery Quinn, `SM-1001`, Psychiatry
- Policy: current primary, Fictional Northwind Mutual, eligibility `active`
- Case: `in_progress`, stage 1, priority normal, eligibility `active`, prior authorization `unknown`, referral `unknown`, owner unset
- Five checklist items, one audit event, and one case for that coverage

Local checks of application commit `a1f3b11f2e10ab75b0efa601de69cdd1c2332aa0` on 2026-10-20:

- `npm test`: 35 passed, 0 failed
- `npx tsc --noEmit`: passed
- `npm run lint`: passed
- `npm run build`: passed

GitHub Actions did not run those checks. Workflow `.github/workflows/phase-3b-checks.yml` ends in `startup_failure` with no jobs and no logs. The latest run is [38508110441](https://github.com/shiftmesh/shiftmesh-auth/actions/runs/38508110441), titled `(Unknown event)`, and the earlier Phase 3B runs failed the same way. The local results above are the verification evidence. The GitHub check is not green.

A rolled-back local session, using fictional organizations that were not kept, also showed:

- An administrator's second start on the primary policy returned `VOB-1001`, with one case, five checklist items, and one audit event.
- A manager's second start on the secondary policy returned a different code, `VOB-1002`, with one case for that policy.
- Scheduler, deactivated administrator, and an administrator of another organization were denied with `P0002`.
- Rank 3 and a superseded policy were denied with `P0002`.
- `anon` and `service_role` received `42501 permission denied for function start_vob_verification`.
- An `authenticated` session with no user id received `42501 Sign in to start verification`.

Hosted catalog reads matched the migration: security invoker, empty `search_path`, row-level security enabled on the VOB tables, and execute limited to `authenticated` plus the function owner.

## Remaining limitations
- Starting another verification episode for the same policy requires a separate workflow.
- No unique constraint enforces one case per coverage. The RPC path returns the existing case; a direct operational insert does not.
- The page uses the earliest active membership. The RPC allows a call for any organization where the caller is an active operational member. A scheduler whose earliest membership is scheduler, and who is also operational in another organization, can call the RPC for that other organization. The cross-organization test did not cross tenants.
- Scheduler denial at the RPC is `P0002` because row-level security hides the coverage before the explicit role check. The server action rejects a scheduler before the RPC.
- GitHub Actions has not produced a passing check for this pull request.

## Approval gates
- RPC SQL and the single migration were reviewed before they were applied to ShiftMesh Auth Dev.
- Final review is accepted, including this documentation update.
- PR #17 stays unmerged until the owner merges it.
- No real PHI, secrets, or production patient data are in the fixtures. `VOB-1001` is fictional development data.
