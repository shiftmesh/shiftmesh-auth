# ShiftMesh Auth database migrations

These files are the initial PostgreSQL schema for a future Supabase project. Nothing here connects to a live project.

## Not connected

- No Supabase project is created or linked.
- No database URL, anon key, service-role key, or other secret belongs in this directory.
- No real patient information belongs in this directory or in future seed data.
- The Next.js prototype still reads fictional mock data. These migrations do not replace it.

## Apply later

Supabase provides the `auth` schema, `auth.users`, `auth.uid()`, and the `anon`, `authenticated`, and `supabase_auth_admin` roles before application migrations run. From a linked project, the intended command is:

```bash
supabase db push
```

A maintainer can also apply the files in filename order with `psql` against an empty database that already has those Supabase auth objects. Do not point that command at a database that contains real PHI until a separate review says the environment is ready.

## Migration order

1. `20261006210000_foundation_enums.sql` — enums and private helper schema
2. `20261006210100_organizations_identity.sql` — organizations, profiles, members, settings, counters
3. `20261006210200_patients_insurance.sql` — patients and coverage history
4. `20261006210300_vob.sql` — VOB cases, checklist items, and append-only evidence
5. `20261006210400_prior_authorization.sql` — authorization cases, documents, decisions, utilization
6. `20261006210500_actions_notifications.sql` — action items, notifications, preferences
7. `20261006210600_audit.sql` — append-only audit events
8. `20261006210700_code_generation.sql` — organization-scoped `SM-`, `VOB-`, and `PA-` codes
9. `20261006210800_views.sql` — derived balances and scheduler summaries
10. `20261006210900_progression_guards.sql` — cross-table progression and history guards
11. `20261006211000_rls.sql` — row level security and grants
12. `20261006211100_security_hardening.sql` — organization provisioning, scheduler views, and history locks

The source of truth for the shape of these objects is `docs/database-architecture.md`.

## How the sensitive rules are enforced

- Human codes are allocated by updating `organization_counters` in place. The allocator does not compute `max(code) + 1`. A later fictional seed can insert `SM-10xx` and `PA-10xx`, then set `next_value` to one past the highest seeded suffix.
- `profiles.id` references `auth.users.id`. Authorization role is `organization_members.role`.
- Inactive eligibility blocks authorization progression in `app_private.enforce_authorization_progression()`. That function reads the linked coverage and linked VOB. It does not read `workflow_block_reason`.
- `unknown` stays `unknown` until a person stores `yes` or `no` with a member and a timestamp. Progression to submission is rejected while the requirement is still `unknown`. No function changes it to `no`.
- `unable_to_verify` is a separate enum value. Progression while that status is present requires a completed human review. It is not treated as `inactive`.
- Scheduler has no select policy on `insurance_coverages`. Scheduling reads `scheduler_coverage_summary` and `scheduler_authorization_summary`. Those views return patient, payer display, eligibility, authorization status, service, validity dates, and scheduling status. They do not return `member_id`, `group_number`, a mask of either, authorization numbers, confirmation numbers, payer references, evidence, or notes. Each view keeps rows inside organizations where `auth.uid()` is an active scheduler.
- `audit_events` and `vob_verification_evidence` reject update and delete, including for the table owner. Audit metadata drops direct identifiers and free-text narrative keys on insert.
- Recorded `pa_decisions` facts are insert-only for `authenticated`. A new insert supersedes the current decision. A direct update of facts or supersession pointers is rejected.
- Coverage identity columns are immutable. A superseded coverage row cannot be updated. `patient_code`, `vob_code`, `case_code`, and `previous_authorization_case_id` stay fixed after insert.
- VOB/PA Specialists can update action-item ownership and priority. That row-level operational update is an intentional Phase 2 permission. Administrators and managers keep broader oversight, including membership and settings for administrators.
- Remaining units, remaining deductible, and remaining out-of-pocket amounts are views.

## Organization provisioning

`authenticated` cannot insert `organizations`. There is no client RPC that creates one.

A later trusted operator, using the table owner or a reviewed server role, inserts the organization. `bootstrap_organization` then creates settings and counters only. The same trusted process inserts the first `organization_members` administrator for an existing profile. Browser sessions stay on `authenticated` and do not receive that insert privilege.

## Row Level Security and privileged roles

Row Level Security is enabled and not forced, so the table owner can run the security-definer helpers. That bypass must never be exposed to browser or other client code. Application access uses authenticated user sessions, and authorization stays on `organization_members`.

`service_role`, when that role exists, has its table grants revoked. Do not put a service-role key in the client. If a server credential is introduced later, it stays server-side and needs its own reviewed grant. This directory does not add one.

Private functions live in `app_private`, which is not an API schema. `allocate_human_code`, `bootstrap_organization`, and the removed identifier mask are not granted to `authenticated`. Insert triggers call the code allocator after checking operational membership.

## Deferred

- Live Supabase project, Auth providers, and environment keys
- Application wiring and replacement of mock data
- Fictional demo seed rows
- Application writes of audit `view` events
- Email, SMS, document storage, payer integrations, and clinical decision support
- Hard delete and retention jobs

Server access, if added later, needs its own reviewed grant. Do not add a service-role key to the client or to this directory.
