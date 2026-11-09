# Phase 4A.2 — Security and compliance controls

This change adds an administrator readiness review for access, retention, incident ownership, and organizational controls. It does not claim HIPAA certification or compliance. `HIPAA_CERTIFICATION_CLAIMED` and `REAL_PAYER_OPERATIONS_ENABLED` stay `false`.

Merging this branch does not approve a hosted migration, a permission change, credentials, payer connectivity, PHI processing, patient or regulator notification, or deployment.

The migration `supabase/migrations/20261108180000_security_governance.sql` is forward-only. Apply it only to a disposable local database. It has not been applied to hosted Supabase.

## Access control

Application roles remain `administrator`, `manager`, `vob_pa_specialist`, and `scheduler`. Governance reads and writes require an active administrator. Managers and specialists keep operational access and do not receive governance access. Schedulers remain outside operational and governance data.

Service identities `anon`, `service_role`, `eligibility_worker`, and `eligibility_worker_definer` receive no grant on the new tables or functions. `authenticated` can call the functions; row-level security still requires `app_private.is_administrator` for the organization argument. A missing session, a null organization, or another organization's id fails closed.

The readiness screen lists membership id, role, and status. It does not show email addresses. It does not revoke memberships or change grants.

Dormancy is not determined. The database has no verified last-activity timestamp, so account age is not treated as inactivity. Invited and deactivated memberships are flagged for administrator review.

Service-grant inspection runs in the local database test. The screen does not claim that catalog grants were checked.

## Retention

A retention period exists only after an administrator records a day count and a decision date. There is no default period and no invented deadline.

Authenticated administrators do not have direct insert or update grants on the governance tables. The record functions are narrowly `SECURITY DEFINER`, check `app_private.is_administrator`, and write the current row. An after-insert-or-update trigger appends exactly one `security_governance_events` row in the same transaction. The functions do not insert a second event. A direct table write by an application role is rejected, so it cannot change governance state without that event. `record_security_retention_policy` returns `deletion_executed = false` and `trigger_disabled = false`.

`authorize_security_audit_maintenance` appends a maintenance authorization for `payer_operation_audit`. It does not delete payer audit rows and does not disable `payer_operation_audit_append_only`.

Ordinary application roles cannot update or delete `security_governance_events`. The append-only trigger also rejects those changes for the table owner. A hosted environment must not disable that trigger or delete rows as part of this change. Any future deletion of payer audit rows remains a separate, explicit maintenance action outside this application.

## Incident response

The framework covers unauthorized access, suspected PHI exposure, credential compromise, and system misuse. Severities are low, moderate, high, and critical. Stages are detect, contain, investigate, recover, and document.

An incident owner is optional until an administrator assigns an active administrator who already belongs to the organization. The application does not invent a person. It does not notify patients or regulators.

## Readiness

Technical controls recorded as implemented are organization-scoped access control, append-only audit, HTTPS transmission to the configured Supabase URL, and this incident-response framework.

Organizational controls stay missing until an administrator records an attestation date: business associate agreement, security risk analysis, workforce training, breach assessment, vendor oversight, backup and disaster recovery, and storage safeguards. Data retention stays missing until a retention decision is recorded. An access review is overdue only when an administrator recorded a due date and that date is before the evaluation date.

## Queue

The administrator queue is derived from those verified gaps. A repeated fact does not create a second current row. Recording the missing fact removes the item on the next read. The treatment action queue does not import these items.

## Evidence still required

Hosted migration approval, signed business associate agreements, a security risk analysis, workforce training records, a breach-assessment procedure, vendor and subcontractor reviews, backup and disaster-recovery tests, and a named incident owner are organizational evidence. Tests in this repository do not supply them and do not establish HIPAA compliance.
