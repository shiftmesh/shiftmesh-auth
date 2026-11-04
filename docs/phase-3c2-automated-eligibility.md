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

## Runtime identity

Three database roles are required. This migration does not create them and does not set a password.

```sql
create role eligibility_worker_definer nologin nobypassrls noinherit;
create role eligibility_worker nologin nobypassrls noinherit;
create role eligibility_worker_runtime login nobypassrls noinherit;
grant eligibility_worker to eligibility_worker_runtime;
grant eligibility_worker_definer to postgres;
```

`eligibility_worker_runtime` is the unattended connection identity. It is `LOGIN` and `NOINHERIT`, so connecting does not grant worker privileges. ShiftMesh Auth Dev reaches Postgres through the IPv4 session pooler `aws-0-us-east-1.pooler.supabase.com:5432`. The direct host `db.wwevkmvazkdhjzspfnrq.supabase.co` is IPv6-only. A custom role uses the pooler username `eligibility_worker_runtime.wwevkmvazkdhjzspfnrq` on port 5432, where `SET ROLE` lasts for the session. Port 6543 is transaction mode and drops `SET ROLE` between transactions, so it cannot be used. The connection is not Supabase Auth, not the publishable key, and not `service_role`. After approval, its password is set outside this repository with `ALTER ROLE ... PASSWORD` from a secret store. The migration contains no password.

Hosted migrations run as `postgres`, which is not a superuser. Postgres must be a member of `eligibility_worker_definer` before the migration, and the definer needs `USAGE` and `CREATE` on schema `public`, or `ALTER FUNCTION ... OWNER` fails. The migration grants that schema privilege and then revokes the admin option from `postgres`. Membership remains so ownership stays valid. The runtime role is not a member of the definer.

The session then runs `SET ROLE eligibility_worker` and calls `apply_automated_eligibility`. Membership has no admin option, so the runtime role cannot grant `eligibility_worker` to anyone else. `authenticated`, `anon`, and `service_role` are not members of it.

`eligibility_worker` has execute on that function only. It has no table privileges and no usage on `app_private`. A direct `UPDATE` of `vob_cases` or `vob_checklist_items` is denied before row level security.

`eligibility_worker_definer` owns the function. The function is `SECURITY DEFINER`, with an empty `search_path` and `row_security = on`. It is `NOLOGIN`. Neither the runtime role nor the worker can `SET ROLE` to it. Its table privileges are the eligibility columns, checklist status, attempt and evidence inserts, and audit insert. Row level security still limits those writes to organizations present in `app_private.eligibility_worker_scopes`. The function also checks that scope and raises `42501` before it reads another organization's case. This migration inserts no scope rows.

The function accepts a session only when `session_user` is `eligibility_worker_runtime`. It does not call `save_vob_eligibility` and does not set a JWT. Execute on the human RPC is revoked from all three worker roles. The human RPC's grant to `authenticated` is unchanged.

A compromised runtime credential can call only the function, and only for organizations that have been granted in the scope table. It cannot read the scope table, update a case directly, assume the definer, or use the signed-in eligibility RPC. Removing or withholding a scope row closes that organization without rotating the credential. Rotating the runtime password closes the connection.

The scope table currently allows one shared `eligibility_worker` identity to hold many organizations. One password would then be able to act in every scoped organization. That does not meet tenant isolation. Before more than one organization is enabled, each login must map to exactly one organization, with a unique constraint on the runtime role in the scope table.

## Evidence, identifiers, and retention

Transaction ids must be opaque ShiftMesh tokens matching `^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$`. Email addresses, names, and free text are rejected before a write. The function builds evidence from checked columns. It does not accept a caller JSON payload. Audit metadata remains `source`, `adapter`, `outcome`, and `eligibility_status` when the finding is accepted. Evidence can contain the payer reference and coverage wording for an accepted finding. Operational members of that organization can read attempts and evidence. Schedulers, anonymous clients, and the worker role cannot. Both tables are append-only. The worker cannot delete them. A retention purge is not part of this migration. It needs a later owner-level procedure and a stated retention period. Until then, the rows stay for the life of the database.

## Decisions awaiting approval

- Create the three roles exactly as written, set the runtime password outside the repository, and apply the migration. Until that approval, nothing is deployed.
- Grant each organization explicitly in `app_private.eligibility_worker_scopes`. No organization is granted here.
- Choose where the runtime connection string is stored. No server action calls the function yet.
- Verified inactive coverage is accepted and can complete the eligibility checklist. Pending and unknown statuses cannot.
- Set an evidence retention period before production use. This increment does not delete evidence.
- GitHub Actions runs `npm test`. The local role test uses disposable Supabase and rolls the migration back. Actions does not run that database test.

## Verification

`src/lib/vob/automation/automation.test.ts` covers the fictional responses, duplicate transactions, cross-organization denial, and identifier-shaped transaction ids. `src/lib/vob/automation/worker.contract.test.mjs` reads the migration. `src/lib/vob/automation/worker.security.integration.test.mjs` creates the local roles, applies the migration inside a transaction, and rolls it back. It checks privileges, row access, triggers, inactive acceptance, replay, conflicting replay, cross-organization denial, and the human RPC. It does not connect to hosted Supabase.
