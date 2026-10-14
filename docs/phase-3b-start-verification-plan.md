# Phase 3B — Start Verification: implementation plan

Status: implementation committed on draft PR #17. Migration NOT deployed; browser tests pending.

## Goal
An authorized operational staff member starts a VOB verification for one current insurance policy from the VOB queue. The action creates exactly one active verification case and its initial checklist, records an audit event, then opens /vob/VOB-####.

## Existing foundation confirmed on main
- public.vob_cases links organization, patient and coverage, with immutable case code and patient/coverage links.
- app_private.assign_vob_code() allocates organization-scoped codes via a counter-row update.
- public.vob_checklist_items has a unique (vob_case_id, item_code) constraint.
- public.audit_events is append-only and sanitizes sensitive metadata.
- Operational-role RLS policies exist for VOB cases and checklists.
- getOperatorContext() currently selects organization_members.id but does not expose it in OperatorContext.
- PA requirement defaults to unknown.

## Proposed transaction design
1. Add an authenticated SECURITY INVOKER database RPC start_vob_verification(coverage_id, organization_id), reviewed before deployment. The server action supplies the session organization after verifying the coverage. The RPC independently checks active operational membership in that organization; never trust a supplied patient ID, member ID or role.
2. Lock or otherwise serialize creation per coverage, verify it is current (superseded_at IS NULL), and prevent concurrent duplicate active cases. Define active status explicitly and ensure retry returns existing case or a clear conflict. Preserve historical cases and allow a new episode only after the previous one is complete under an agreed rule.
3. Insert VOB case with in_progress, stage 1, normal priority, eligibility_status copied from the current insurance coverage as a snapshot, PA requirement unknown, and created_by_member_id from membership.
4. Insert the initial checklist items (eligibility, benefits, pa-requirement, evidence, review) with allowed checklist statuses and stable sort order.
5. Insert sanitized audit_events creation record. All writes must be one transaction; any failure rolls back.
6. Grant execute only to authenticated; use SECURITY INVOKER with fixed search_path and explicit membership/tenant validation. Recheck RLS implications, execute grants, and migration ordering.
7. Wire a Start Verification action to the appropriate VOB queue row. Show a clear loading/error state; after success navigate to canonical /vob/VOB-####. Do not show action for existing active case.
8. Never create a PA case automatically, infer PA=no, copy insurance member/group identifiers into logs, or send real PHI to development.

## Acceptance tests
- Admin, manager, VOB/PA specialist may create; scheduler, unauthenticated, inactive, other-org users may not.
- Primary and secondary policies remain separate; uninsured patient cannot start.
- Superseded policy is rejected; linked patient/org always match.
- Concurrent double-clicks create one active case with one checklist set and one audit event.
- Failure during checklist/audit insert leaves no case.
- Existing case navigates correctly; historical cases remain readable.
- UI and server tests pass; npm test, npx tsc --noEmit, npm run lint, npm run build pass in a trusted local/CI environment.
- Browser sign-in and new-case workflow verified using fictional development data.

## Approval gates
- Review proposed RPC SQL and migration before applying it to hosted Supabase.
- Review PR and test results before merge to main.
- No real PHI, secrets, or production patient data in test fixtures.

## Open decisions
- What counts as a completed episode eligible for re-verification? (Queue status alone may not distinguish historical closure.)
- Should Start Verification be allowed for inactive/pending/unable-to-verify insurance? Prefer allow with explicit warnings, since verification may resolve uncertainty, but confirm business rule.
- Confirm eligibility enum and audit_action enum values before implementation.
