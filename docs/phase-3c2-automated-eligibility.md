# Phase 3C.2 — Automated eligibility verification

Status: local orchestration is implemented on `feature/phase-3c2-automated-eligibility`. ShiftMesh Auth Dev has migration `20261103220000` applied, `CREATE` on schema `public` revoked from `eligibility_worker_definer`, an empty scope table, and no runtime login. This step does not create hosted credentials, change Dev, or start a worker.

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

## Local orchestration

`planAutomatedEligibility` binds the inquiry to one organization. An inquiry for any other organization stops before the simulated payer is called. An opaque transaction id is required. The plan calls `inquireSimulatedPayer`, `mapSimulatedResponse`, and `classifyEligibilityResponse`. Accepted active and inactive findings keep the classified status. Pending, incomplete, rejected, and unrecognized responses become human review and send no eligibility columns. A timeout is retryable and also sends no eligibility columns. The plan never sets prior-authorization or billing fields. `authorizesBilling` is false for every result, including accepted inactive coverage.

`runAutomatedEligibility` takes ownership of one runtime session from `openRuntimeSession`. The connection must already be authenticated as that organization's `eligibility_runtime_<org>` login: `session_user` and `current_user` are that role. A connection that exposes a pool `release` method is destroyed and rejected. The runner then issues `SET ROLE eligibility_worker`, checks that `session_user` is still the runtime, and calls `apply_automated_eligibility` with the planned arguments. It does not call `save_vob_eligibility` and it does not set a staff JWT. A repeated transaction returns `replay` and does not update the case again. A reused transaction id with a different case or result returns a conflict (`23505`) and writes nothing new. The runner then issues `RESET ROLE`, checks that `current_user` is the runtime again, and closes the connection. Planning failures, role-change failures, database failures, and reset failures still close it. A failed close is retried by the outer cleanup. The closed session cannot be queried again, and it is not returned to a pool. The module does not read a password, `.env.local`, or a hosted database URL. The caller supplies the connection.

`runAutomatedEligibilityWithRetry` uses a new connection and a new transaction id for each payer attempt. A timeout waits 1 second and then 4 seconds. The third timeout records `Payer timed out after 3 attempts` as human review. That row is what staff see. A lost response is retried with the same transaction id: a committed attempt returns `replay` and does not write again. Accepted, human-review, and conflicting results are not retried.

The signed-in VOB queue reads `eligibility_automation_exceptions`. Human-review rows for open cases appear there. Retryable attempts do not. The queue does not mark the case complete.

GitHub Actions runs `npm test`, which skips the database integration tests when `supabase_db_workspace` is absent. `npm run test:local-db` runs those tests and fails if that disposable database is down. It allows only `127.0.0.1:54322` and refuses a hosted host. The hosted runner does not boot Supabase: migration `20261103220000` refuses to apply until the NOLOGIN roles exist, so `supabase start` would fail. Do not point the local-database command at ShiftMesh Auth Dev.

## Runtime identity

Three database roles are required. This migration does not create them and does not set a password.

```sql
create role eligibility_worker_definer nologin nobypassrls noinherit;
create role eligibility_worker nologin nobypassrls noinherit;
grant eligibility_worker_definer to postgres;
```

Each organization is onboarded later with its own login. The application function does not change:

```sql
create role eligibility_runtime_example login nobypassrls noinherit;
grant eligibility_worker to eligibility_runtime_example;
insert into app_private.eligibility_worker_scopes (runtime_role, organization_id)
values ('eligibility_runtime_example', '<organization uuid>');
```

`runtime_role` is the primary key and `organization_id` is unique, so one login maps to one organization and one organization has one login. A trigger rejects a runtime that is not `LOGIN`, `NOINHERIT`, and `NOBYPASSRLS`, or that can assume the definer. The function accepts a call only when `session_user` is the runtime mapped to the supplied organization. A caller-supplied organization id is not enough.

ShiftMesh Auth Dev reaches Postgres through the IPv4 session pooler `aws-0-us-east-1.pooler.supabase.com:5432`. The direct host is IPv6-only. The pooler username is `eligibility_runtime_<org>.wwevkmvazkdhjzspfnrq`. `SET ROLE eligibility_worker` lasts for that session. Port 6543 drops `SET ROLE` between transactions and must not be used. The password is set with `ALTER ROLE ... PASSWORD` from a secret manager. It is not stored in Git, `.env.local`, GitHub Actions, or this migration.

Rotation replaces that organization's password, updates its secret, and restarts only that organization's worker. Revocation deletes the scope row, which fails the next call, and sets the role to `NOLOGIN` so new sessions cannot connect. Existing sessions should be terminated by the database operator. The other organizations keep their own roles and passwords.

Hosted migrations run as `postgres`, which is not a superuser. Postgres must be a member of `eligibility_worker_definer` before the migration, and the definer needs `USAGE` and `CREATE` on schema `public`, or `ALTER FUNCTION ... OWNER` fails. The migration grants that schema privilege and then revokes the admin option on the grant `postgres` made. On Dev, `supabase_admin` remains the grantor of a separate admin option, and `CREATE` was revoked after the migration. The runtime roles are not members of the definer.

The session then runs `SET ROLE eligibility_worker` and calls `apply_automated_eligibility`. Membership has no admin option, so the runtime role cannot grant `eligibility_worker` to anyone else. `authenticated`, `anon`, and `service_role` are not members of it.

`eligibility_worker` has execute on that function only. It has no table privileges and no usage on `app_private`. A direct `UPDATE` of `vob_cases` or `vob_checklist_items` is denied before row level security.

`eligibility_worker_definer` owns the function. The function is `SECURITY DEFINER`, with an empty `search_path` and `row_security = on`. It is `NOLOGIN`. Neither a runtime role nor the worker can `SET ROLE` to it. Its table privileges are the eligibility columns, checklist status, attempt and evidence inserts, and audit insert. Row level security allows the definer to touch only the organization mapped to the current `session_user`. The function checks that same mapping and raises `42501` before it reads another organization's case. This migration inserts no scope rows.

The function does not call `save_vob_eligibility` and does not set a JWT. Execute on the human RPC is revoked from the worker and the definer. The human RPC's grant to `authenticated` is unchanged.

A compromised runtime password can call the function only for its one mapped organization. It cannot read the scope table, update a case directly, assume the definer, use another organization's id, or use the signed-in eligibility RPC. Adding an organization is a new role, one scope row, and one secret. It does not require an application release or a new table grant.

## Future worker deployment and secrets

Do not deploy this until a later approval. The local orchestrator is not a running worker, and ShiftMesh Auth Dev still has no runtime login.

- Run one worker process per organization. Its only database login is `eligibility_runtime_<org>`. Do not share a login, a password, or a scope row across organizations.
- Store that password and the session-pooler URL in a secret manager. The pooler username is `eligibility_runtime_<org>.wwevkmvazkdhjzspfnrq`. Use port `5432`. Port `6543` drops `SET ROLE` between statements and must not be used.
- The worker calls `openRuntimeSession` with a connection it opened as that runtime, then `runAutomatedEligibility`. The runner switches to `eligibility_worker` for one call and closes the connection before the process handles another organization. Do not return the connection to a pool while `current_user` is `eligibility_worker`. If `RESET ROLE` fails, close and discard the connection.
- Do not put the password in Git, `.env.local`, GitHub Actions, the browser, or the migration. Do not use `postgres`, `supabase_admin`, `service_role`, or a staff JWT for the worker.
- Rotation replaces one organization's password in the secret manager and restarts only that organization's worker. Revocation deletes its scope row, sets the role to `NOLOGIN`, and asks a database operator to terminate that role's existing sessions.
- Do not grant `CREATE` on schema `public` back to `eligibility_worker_definer`. The Dev migration needed it only so `postgres` could assign function ownership. That privilege was revoked after the migration. The platform-managed admin option granted by `supabase_admin` to `postgres` stays as Supabase records it; removing it needs a superuser session and is not part of worker startup.
- Local tests generate runtime passwords in memory, connect only to `127.0.0.1:54322`, and drop those roles. Those passwords are not Dev or production credentials.
- Choose the secret manager before any hosted runtime is created. No server action calls the function.

## Evidence, identifiers, and retention

Transaction ids must be opaque ShiftMesh tokens matching `^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$`. Email addresses, names, and free text are rejected before a write. The function builds evidence from checked columns. It does not accept a caller JSON payload. Audit metadata remains `source`, `adapter`, `outcome`, and `eligibility_status` when the finding is accepted. Evidence can contain the payer reference and coverage wording for an accepted finding. Operational members of that organization can read attempts and evidence. Schedulers, anonymous clients, and the worker role cannot. Both tables are append-only. The worker cannot delete them. A retention purge is not part of this migration. It needs a later owner-level procedure and a stated retention period. Until then, the rows stay for the life of the database.

## Decisions awaiting approval

- For each organization, create one hosted `eligibility_runtime_<org>` login, grant only `eligibility_worker`, insert one scope row, and store that password in the chosen secret manager. Dev does not have these logins.
- Choose the secret manager for those per-organization session-pooler URLs. No server action calls the function yet.
- Verified inactive coverage is accepted and can complete the eligibility checklist. It does not authorize billing or prior authorization. Pending and unknown statuses cannot complete the checklist.
- Set an evidence retention period before production use. This increment does not delete evidence.
- GitHub Actions runs `npm test`. The local database tests use disposable Supabase. Actions does not run those database tests.

## Verification

`src/lib/vob/automation/automation.test.ts` covers the fictional responses, duplicate transactions, cross-organization denial, and identifier-shaped transaction ids. `src/lib/vob/automation/orchestrate.test.ts` covers the plan, the worker-role switch, reset, and connection close. `src/lib/vob/automation/worker.contract.test.mjs` reads the migration. `src/lib/vob/automation/worker.security.integration.test.mjs` creates two fictional runtime logins, applies the migration inside a transaction, and rolls it back. `src/lib/vob/automation/orchestrate.integration.test.mjs` logs in as two disposable local runtimes, processes fictional inquiries through the orchestrator, and then drops those roles and rows. Each login processes only its own organization. The tests cover accepted active and inactive coverage, retryable timeouts, incomplete responses, human review, replay, conflicting transactions, audit metadata, and session cleanup. They do not connect to hosted Supabase.
