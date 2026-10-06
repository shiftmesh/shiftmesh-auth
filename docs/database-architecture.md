# ShiftMesh Auth database architecture

Specification for a future Supabase/PostgreSQL backend. The approved schema lives in `supabase/migrations/`. This document is the design record for that schema.

No Supabase project, package, environment secret, or application wiring is part of this work. Development data remains fictional. No real protected health information belongs in this repository or in future seed data.

The prototype UI and mock types stay the product language. The database corrects the structural gaps found in inspection: single-tenant fixtures, human-readable codes used as primary keys, one VOB per patient, one authorization snapshot per patient, reauthorization described in copy but stored as a flag, display-string dates, and settings that do not persist.

## 1. Architecture principles

1. **Tenant first.** Every operational row carries `organization_id`, or is reached through a parent that carries it and is protected by a composite foreign key. A row in one organization cannot point at a row in another.
2. **Internal identity is a UUID.** Primary keys are `uuid`. Human-readable codes (`patient_code`, `vob_code`, `case_code`) are separate attributes, unique inside one organization.
3. **Names and payer reference numbers are attributes.** `display_name`, `member_id`, and `authorization_number` are never primary keys or foreign keys.
4. **History is new rows.** A change of insurance inserts an `insurance_coverages` row and supersedes the previous row. A new verification inserts a `vob_cases` row. A reauthorization inserts a `prior_authorization_cases` row linked by `previous_authorization_case_id`. Historical decision, evidence, and authorization numbers stay on the original rows.
5. **UNKNOWN is a stored state.** Prior-authorization requirement uses `yes | no | unknown`. The default is `unknown`. Resolving it to `yes` or `no` requires a member and a timestamp. No default, trigger, or job may write `no` in place of `unknown`.
6. **Eligibility is the gate.** `active | inactive | pending | unable_to_verify` are distinct. `unable_to_verify` stays a human-review state and is never stored or treated as `inactive`. When the organization rule is on, authorization progression reads the linked coverage and linked VOB eligibility. A human-readable block reason may explain that state. It cannot open or close the gate by itself.
7. **Facts are typed.** Instants are `timestamptz`. Calendar dates are `date`. Units are `integer`. Money is `numeric(12,2)`. Percents are `numeric(5,2)`. Unknown measurements are `null`, which is different from zero.
8. **Derived numbers stay derived.** Remaining units, remaining deductible, remaining out-of-pocket, overdue follow-up, expiration risk, and low-unit alerts are calculated. They are not editable columns.
9. **Evidence and audit are append-oriented.** Verification evidence and audit events are inserted. Corrections add a new row. Audit payloads record operational field changes and omit clinical content, member identifiers, and free-text that may contain clinical detail.
10. **The database records operations.** It stores checklist status, eligibility, payer decisions entered by staff, and utilization counts. It does not encode diagnosis, medical-necessity determination, approval probability, autonomous payer decisions, or autonomous appeal submission. `appeal_recommended_for_review` is a staff flag only.
11. **Row Level Security is part of the design.** Supabase Auth identifies the person. `profiles.id` references `auth.users.id`. `organization_members` is the authority for tenant and role. Auth user metadata is not the authorization source. Scheduler reads go through least-privilege views that omit member identifiers and group numbers entirely. Browser access uses an authenticated user session. Table-owner and service-role sessions that bypass Row Level Security stay off the client.
12. **Prototype settings that express rules become data.** Organization rules live in `organization_settings`. Notification rows and notification preferences are different tables.

PostgreSQL 15+ `gen_random_uuid()` is the assumed UUID default. Supabase provides it without a separate extension.

## 2. Table-by-table schema

Supporting tables are marked. They exist so tenant rules, human-readable codes, VOB checklist state, and notification preferences have a home without overloading the core operational tables.

| Table | Kind | Purpose |
| --- | --- | --- |
| `organizations` | Core | Tenant root |
| `profiles` | Core | Person, aligned with Supabase Auth |
| `organization_members` | Core | Membership and role |
| `organization_settings` | Supporting | Persisted operational rules for one organization |
| `organization_counters` | Supporting | Per-organization sequences for `SM-`, `VOB-`, and `PA-` codes |
| `patients` | Core | Operational patient, not an EHR chart |
| `insurance_coverages` | Core | One row per policy period |
| `vob_cases` | Core | One verification episode |
| `vob_checklist_items` | Supporting | Per-case verification checklist |
| `vob_verification_evidence` | Core | Append-only evidence for a VOB case |
| `prior_authorization_cases` | Core | One authorization episode, including each reauthorization |
| `pa_document_items` | Core | Checklist items for one authorization case |
| `pa_decisions` | Core | Payer decision history for one case |
| `pa_utilization` | Core | Units used against the current decision |
| `action_items` | Core | Staff work with an owner, due date, and completion state |
| `notification_preferences` | Supporting | Per-member preference flags |
| `notifications` | Core | Delivered in-app notification rows |
| `audit_events` | Core | Append-only operational audit |

`organization_settings` is separate from `organizations` so renaming a tenant is not the same write as changing a workflow rule.

`organization_counters` is separate so two concurrent intakes can allocate the next `SM-` or `PA-` code without using a patient name or a global sequence.

`vob_checklist_items` is separate because each item has its own status, matching `pa_document_items`. The checklist is operational (eligibility confirmed, benefits verified), not a clinical document store.

`notification_preferences` is separate because a preference is configuration and a notification is an event.

Benefits, the current review, the current submission, and the current payer follow-up stay on `vob_cases` and `prior_authorization_cases`. Each of those is a single current snapshot of its case. Their changes are audited. A follow-up log table is deferred.

### `organizations`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | no | Primary key. Default `gen_random_uuid()` |
| `name` | `text` | no | Legal or operating name |
| `display_name` | `text` | no | Name shown in the product |
| `time_zone` | `text` | no | IANA name, for example `America/Chicago`. Due-date labels such as “Today” are computed in this zone |
| `created_at` | `timestamptz` | no | Default `now()` |
| `updated_at` | `timestamptz` | no | |

### `profiles`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | no | Primary key and foreign key to `auth.users(id)` |
| `display_name` | `text` | no | Staff name shown as owner or actor |
| `created_at` | `timestamptz` | no | |
| `updated_at` | `timestamptz` | no | |

Supabase Auth is the identity provider. `profiles.id` is the same UUID as `auth.users.id` and references it. Email and credentials stay in Supabase Auth. A later migration inserts a profile when an auth user is created. Invitation workflow before an auth user exists is deferred, so `organization_members.profile_id` is required.

Role and tenant live on `organization_members`. `auth.users` raw app metadata and user metadata are not the authority for organization, role, or permission. A later token claim may cache a role for convenience. Any check still reads `organization_members` for an active membership.

### `organization_members`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | no | Primary key |
| `organization_id` | `uuid` | no | Foreign key to `organizations` |
| `profile_id` | `uuid` | no | Foreign key to `profiles` |
| `role` | `app_role` | no | See enums |
| `status` | `member_status` | no | Default `invited` |
| `created_at` | `timestamptz` | no | |
| `updated_at` | `timestamptz` | no | |

One profile may belong to more than one organization. Access exists only where `status = active`.

### `organization_settings`

One row per organization.

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `organization_id` | `uuid` | no | Primary key and foreign key to `organizations` |
| `default_owner_member_id` | `uuid` | yes | Composite foreign key to `organization_members` |
| `vob_follow_up_interval` | `text` | no | Prototype values such as `1 business day` |
| `unable_to_verify_escalation` | `text` | no | Prototype values such as `Same business day` |
| `require_human_review_when_unknown` | `boolean` | no | Default `true`. Extra review. It does not change `unknown` into `no` |
| `inactive_coverage_blocks_workflow` | `boolean` | no | Default `true` |
| `payer_follow_up_days` | `integer` | no | Default `3` |
| `low_unit_threshold` | `integer` | no | Default `3` |
| `expiration_upcoming_days` | `integer` | no | Default `14` |
| `expiration_high_days` | `integer` | no | Default `7` |
| `expiration_urgent_days` | `integer` | no | Default `3` |
| `require_documentation_before_submission` | `boolean` | no | Default `true` |
| `require_human_review_before_submission` | `boolean` | no | Default `true` |
| `updated_at` | `timestamptz` | no | |

There is no column that disables the `unknown` requirement state.

### `organization_counters`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `organization_id` | `uuid` | no | Foreign key to `organizations` |
| `series` | `text` | no | `patient`, `vob`, or `prior_authorization` |
| `prefix` | `text` | no | `SM`, `VOB`, or `PA` |
| `next_value` | `integer` | no | Next integer to assign. Display form is `{prefix}-{value}`, for example `SM-1001`. After a seed load, this is one greater than the highest code already stored for that series |

Primary key is `(organization_id, series)`.

### `patients`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | no | Primary key. Used by foreign keys and routes once the app is wired |
| `organization_id` | `uuid` | no | |
| `patient_code` | `text` | no | Human code, for example `SM-1001` |
| `display_name` | `text` | no | Operational display only. Never a key. Development values stay fictional |
| `program` | `text` | no | Operational program label such as `TMS` or `Psychiatry`. Not a diagnosis |
| `created_at` | `timestamptz` | no | |
| `updated_at` | `timestamptz` | no | |

The patient row does not embed a single insurance policy, a single VOB, or a single authorization.

### `insurance_coverages`

One row is one policy period for one patient. A patient has many rows over time. Current and historical rows share the table.

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | no | Primary key |
| `organization_id` | `uuid` | no | |
| `patient_id` | `uuid` | no | Composite foreign key with `organization_id` |
| `payer_name` | `text` | no | Immutable after insert |
| `member_id` | `text` | no | Immutable after insert. Not a key |
| `group_number` | `text` | yes | Immutable after insert |
| `plan_type` | `text` | yes | |
| `subscriber_relationship` | `text` | yes | |
| `coverage_rank` | `smallint` | no | Coordination order. `1` is primary, `2` is secondary. `3` and above are reserved for later coordination-of-benefits order |
| `eligibility_status` | `eligibility_status` | no | Authoritative current status of this policy. History of verifications lives on `vob_cases` |
| `effective_on` | `date` | no | |
| `termination_on` | `date` | yes | |
| `superseded_at` | `timestamptz` | yes | Set when a replacement policy row is created |
| `superseded_by_coverage_id` | `uuid` | yes | Composite self foreign key |
| `created_at` | `timestamptz` | no | |
| `updated_at` | `timestamptz` | no | |

A patient may have more than one active coverage at the same time. Active means `superseded_at` is null. The model does not limit a patient to a single active coverage.

`coverage_rank` orders those policies. Rank `1` is primary and rank `2` is secondary. Higher ranks remain valid so later coordination-of-benefits order does not need a new table. A partial unique index allows one current row per patient and rank. Two current primary rows are rejected. A current primary plus a current secondary is allowed. Historical rows keep their rank and do not occupy the current slot once `superseded_at` is set.

Same policy, new verification: insert a `vob_cases` row. The coverage row may update `eligibility_status` only, and only from that verification.

Different payer, member, or group: insert a new coverage row, set `superseded_at` and `superseded_by_coverage_id` on the old row, and leave the old payer and member values in place.

`eligibility_status` on the coverage row is the authoritative current eligibility for that policy. `unable_to_verify` remains its own value. Recording it does not write `inactive`.

### `vob_cases`

One row is one verification episode for one patient and one coverage. The same pair can have many cases.

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | no | Primary key |
| `organization_id` | `uuid` | no | |
| `vob_code` | `text` | no | Human code, for example `VOB-1001`, unique per organization |
| `patient_id` | `uuid` | no | |
| `coverage_id` | `uuid` | no | The policy verified by this episode |
| `queue_status` | `vob_queue_status` | no | |
| `current_stage` | `smallint` | no | `1` through `6`. Labels stay in the application |
| `priority` | `action_priority` | no | |
| `owner_member_id` | `uuid` | yes | |
| `due_on` | `date` | yes | |
| `review_outcome` | `vob_review_outcome` | yes | |
| `eligibility_status` | `eligibility_status` | no | Authoritative snapshot for this episode. `unable_to_verify` is not `inactive` |
| `eligibility_effective_on` | `date` | yes | |
| `eligibility_termination_on` | `date` | yes | |
| `coverage_status_text` | `text` | yes | Payer wording. The workflow gate is `eligibility_status` |
| `verification_source` | `text` | yes | |
| `eligibility_reference_number` | `text` | yes | Not a key |
| `network_status` | `network_status` | yes | |
| `behavioral_health_coverage` | `text` | yes | Operational phrase. `null` means not verified |
| `copay_amount` | `numeric(12,2)` | yes | |
| `coinsurance_percent` | `numeric(5,2)` | yes | |
| `deductible_amount` | `numeric(12,2)` | yes | |
| `deductible_met_amount` | `numeric(12,2)` | yes | |
| `oop_maximum_amount` | `numeric(12,2)` | yes | |
| `oop_met_amount` | `numeric(12,2)` | yes | |
| `service_name` | `text` | yes | |
| `service_coverage` | `service_coverage` | yes | |
| `referral_required` | `requirement_answer` | no | Default `unknown` |
| `pa_requirement` | `requirement_answer` | no | Default `unknown` |
| `pa_requirement_resolved_by_member_id` | `uuid` | yes | Required when `pa_requirement` is `yes` or `no` |
| `pa_requirement_resolved_at` | `timestamptz` | yes | Required when `pa_requirement` is `yes` or `no` |
| `requirement_service` | `text` | yes | |
| `requirement_source` | `text` | yes | |
| `requirement_reference_number` | `text` | yes | Not a key |
| `requirement_verified_on` | `date` | yes | |
| `opened_at` | `timestamptz` | no | |
| `completed_at` | `timestamptz` | yes | |
| `created_by_member_id` | `uuid` | yes | |
| `created_at` | `timestamptz` | no | |
| `updated_at` | `timestamptz` | no | |

`deductible_remaining_amount` and `oop_remaining_amount` are not stored. A later view computes `deductible_amount - deductible_met_amount` and `oop_maximum_amount - oop_met_amount` when both inputs are present. If either input is `null`, the remainder is `null`, which preserves “not verified” instead of showing zero.

Stage labels, stored as `current_stage`:

| Stage | Application label |
| --- | --- |
| 1 | Patient & Insurance |
| 2 | Eligibility |
| 3 | Benefits |
| 4 | Authorization Requirement |
| 5 | Verification Evidence |
| 6 | Review & Complete |

### `vob_checklist_items`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | no | Primary key |
| `organization_id` | `uuid` | no | |
| `vob_case_id` | `uuid` | no | |
| `item_code` | `text` | no | Stable code such as `eligibility` or `pa-requirement` |
| `label` | `text` | no | |
| `status` | `checklist_state` | no | |
| `sort_order` | `smallint` | no | |

### `vob_verification_evidence`

Many rows per VOB case. Each contact, portal check, or eligibility response is its own row. Staff correct a mistake by inserting a new row that points at the row it replaces. Application grants for this table are insert and select.

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | no | Primary key |
| `organization_id` | `uuid` | no | |
| `vob_case_id` | `uuid` | no | |
| `method` | `verification_method` | no | |
| `verified_by_member_id` | `uuid` | no | |
| `verified_at` | `timestamptz` | no | |
| `payer_representative` | `text` | yes | |
| `reference_number` | `text` | yes | Not a key |
| `source_notes` | `text` | yes | Short operational note. Not a clinical narrative |
| `supersedes_evidence_id` | `uuid` | yes | Composite self foreign key |
| `created_at` | `timestamptz` | no | |

### `prior_authorization_cases`

One row is one authorization episode. Reauthorization inserts another row.

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | no | Primary key |
| `organization_id` | `uuid` | no | |
| `case_code` | `text` | no | Human code, for example `PA-1001` |
| `patient_id` | `uuid` | no | |
| `coverage_id` | `uuid` | no | Coverage in force for this episode |
| `vob_case_id` | `uuid` | yes | VOB episode that established the requirement, when there is one |
| `previous_authorization_case_id` | `uuid` | yes | Prior case in this organization. `null` on a first case |
| `service_name` | `text` | no | |
| `queue_status` | `pa_queue_status` | no | Staff workflow state |
| `current_stage` | `smallint` | no | `1` through `8` |
| `blocked_stage` | `smallint` | yes | Stage that cannot proceed |
| `priority` | `action_priority` | no | |
| `owner_member_id` | `uuid` | yes | |
| `due_on` | `date` | yes | |
| `pa_requirement` | `requirement_answer` | no | Default `unknown`. Copied from the source VOB at creation and then independent |
| `pa_requirement_resolved_by_member_id` | `uuid` | yes | |
| `pa_requirement_resolved_at` | `timestamptz` | yes | |
| `requirement_source` | `text` | yes | |
| `requirement_verified_on` | `date` | yes | |
| `requirement_payer_reference` | `text` | yes | Not a key |
| `review_status` | `pa_review_status` | no | Default `not_started` |
| `reviewed_by_member_id` | `uuid` | yes | |
| `reviewed_on` | `date` | yes | |
| `review_notes` | `text` | yes | Operational note |
| `submitted` | `boolean` | no | Default `false` |
| `submitted_at` | `timestamptz` | yes | |
| `submission_method` | `text` | yes | |
| `payer_name` | `text` | yes | Snapshot of the payer name at submission |
| `confirmation_number` | `text` | yes | Not a key |
| `submitted_by_member_id` | `uuid` | yes | |
| `last_follow_up_at` | `timestamptz` | yes | |
| `next_follow_up_on` | `date` | yes | |
| `payer_representative` | `text` | yes | |
| `follow_up_reference_number` | `text` | yes | |
| `follow_up_notes` | `text` | yes | |
| `additional_information_requested` | `boolean` | no | Default `false` |
| `additional_information_detail` | `text` | yes | |
| `workflow_block_reason` | `workflow_block_reason` | yes | Optional explanation for the UI and audit. Not a gate. Clearing it does not make eligibility active |
| `created_by_member_id` | `uuid` | yes | |
| `created_at` | `timestamptz` | no | |
| `updated_at` | `timestamptz` | no | |

`submission_blocked`, `follow_up_overdue`, expiration risk, and low-unit state are not columns.

- Follow-up is overdue when `next_follow_up_on` is before the current date in the organization time zone.
- Expiration risk is computed from the current `pa_decisions.expiration_on` and the organization day thresholds.
- Low units are computed from the utilization view and `low_unit_threshold`.
- Documentation and human-review gates read checklist rows, `review_status`, and `organization_settings`. They do not read `workflow_block_reason`.

#### Eligibility remains authoritative

The relevant eligibility for a prior-authorization case is:

- `insurance_coverages.eligibility_status` on `coverage_id`
- `vob_cases.eligibility_status` on `vob_case_id`, when that link is present

Those columns are the gate. `workflow_block_reason` and `blocked_stage` explain the stop for staff and for audit. A write that sets either of them, or clears them, does not change eligibility and does not permit progression on its own.

When `organization_settings.inactive_coverage_blocks_workflow` is true, a later trigger rejects progression while either relevant eligibility value is `inactive`. Progression means a write that sets `submitted` to true, moves `current_stage` to `4` or beyond, or sets `queue_status` to any value in the submitted set (`submitted` through `reauthorization_needed`). The trigger joins the coverage row, the linked VOB row, and the organization setting at write time. It does not consult `workflow_block_reason`. A stale or manually cleared reason cannot admit a case whose coverage or linked VOB is still `inactive`.

A case that was already submitted while eligibility was active stays as history if eligibility later becomes `inactive`. The trigger does not clear `submitted`, delete the case, or rewrite the decision. It refuses further stage or queue movement. Operational follow-up notes on that historical case may still be recorded.

The gate is per linked policy. Another active coverage on the same patient, such as a secondary policy, does not open progression for a case whose own `coverage_id` is `inactive`.

`unable_to_verify` is not `inactive`. It does not trip the inactive-coverage trigger. It remains a human-review state: submission still waits on the organization’s human-review rule and a completed review, and no write rewrites `unable_to_verify` into `inactive` or into `pa_requirement = no`.

Staff may store `workflow_block_reason = inactive_coverage` when the gate is closed, and `unable_to_verify` or `human_review_required` when those states apply. The application treats that value as a label. Enforcement reads eligibility, checklist, and review state.

A later VOB must not update `pa_requirement` on an existing authorization case. A new determination creates a new VOB case. If staff open a new authorization episode, that episode copies the requirement at insert time.

Stage labels:

| Stage | Application label |
| --- | --- |
| 1 | Authorization Requirement |
| 2 | Documentation |
| 3 | Review |
| 4 | Submission |
| 5 | Payer Review |
| 6 | Decision |
| 7 | Utilization |
| 8 | Reauthorization |

### `pa_document_items`

Checklist status only. The row stores an item name and a status. It does not store file bytes, diagnosis codes, clinical notes, or a medical-necessity score.

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | no | Primary key |
| `organization_id` | `uuid` | no | |
| `prior_authorization_case_id` | `uuid` | no | |
| `item_code` | `text` | no | Stable code such as `order` or `plan` |
| `name` | `text` | no | Display label |
| `status` | `pa_doc_status` | no | |
| `sort_order` | `smallint` | no | |

The patient profile document tab reads items from the patient’s current authorization case. Before a case exists, that tab is empty. The prototype’s pre-case checklist is a fixture, not a second table.

### `pa_decisions`

The payer outcome entered by staff. A revision inserts a new row and supersedes the previous row. The authorization number on a superseded row stays as it was recorded.

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | no | Primary key |
| `organization_id` | `uuid` | no | |
| `prior_authorization_case_id` | `uuid` | no | |
| `kind` | `pa_decision_kind` | no | |
| `decision_on` | `date` | yes | Required unless `kind` is `none` |
| `authorization_number` | `text` | yes | Payer number. Not a key |
| `approved_service` | `text` | yes | |
| `effective_on` | `date` | yes | |
| `expiration_on` | `date` | yes | Source date for expiration alerts |
| `requested_units` | `integer` | no | Default `0` |
| `approved_units` | `integer` | no | Default `0`. Source of authorized units |
| `payer_reference` | `text` | yes | Not a key |
| `denial_reason_category` | `text` | yes | Category recorded by staff |
| `denial_explanation` | `text` | yes | Payer explanation recorded by staff |
| `appeal_recommended_for_review` | `boolean` | no | Default `false`. Staff flag. No appeal is sent |
| `recorded_by_member_id` | `uuid` | yes | |
| `recorded_at` | `timestamptz` | no | |
| `superseded_at` | `timestamptz` | yes | |
| `superseded_by_decision_id` | `uuid` | yes | |

A partial unique index allows one current decision per case (`superseded_at is null`).

### `pa_utilization`

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | no | Primary key |
| `organization_id` | `uuid` | no | |
| `prior_authorization_case_id` | `uuid` | no | One utilization row per case |
| `used_units` | `integer` | no | Default `0`. The only utilization quantity staff edit |
| `updated_by_member_id` | `uuid` | yes | |
| `updated_at` | `timestamptz` | no | |

Authorized units live on the current `pa_decisions.approved_units` row. A later view, `pa_utilization_balances`, exposes:

- `authorized_units` = current decision `approved_units`, or `0` when the case has no current decision
- `used_units` = `pa_utilization.used_units`
- `remaining_units` = `authorized_units - used_units`

`remaining_units` is not a column and cannot be inserted or updated. A generated column on `pa_utilization` would require copying `approved_units` onto that table, which can drift from the decision. The view keeps one source of truth. A later constraint or trigger refuses `used_units` greater than the current `approved_units`. Low-unit alerts use the view and `organization_settings.low_unit_threshold`.

### `action_items`

Persisted staff work. Command Center and Action Queue screens can read this table. Open rows may be created when a VOB or authorization exception appears. Completion is stored here so a rebuild of derived exceptions does not erase work a person finished.

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | no | Primary key |
| `organization_id` | `uuid` | no | |
| `source_type` | `action_source` | no | `vob`, `prior_authorization`, `patient`, or `general` |
| `patient_id` | `uuid` | yes | Required for `patient`. Also set when the source case has a patient |
| `vob_case_id` | `uuid` | yes | Required for `vob` |
| `prior_authorization_case_id` | `uuid` | yes | Required for `prior_authorization` |
| `issue` | `text` | no | |
| `next_action` | `text` | no | |
| `priority` | `action_priority` | no | |
| `owner_member_id` | `uuid` | yes | `null` means unassigned |
| `due_on` | `date` | yes | |
| `status` | `action_status` | no | Default `open` |
| `completed_at` | `timestamptz` | yes | |
| `completed_by_member_id` | `uuid` | yes | |
| `created_at` | `timestamptz` | no | |
| `updated_at` | `timestamptz` | no | |

Due labels (`overdue`, `today`, `upcoming`) are computed from `due_on` and the organization time zone.

### `notification_preferences`

One row per member.

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `organization_member_id` | `uuid` | no | Primary key |
| `organization_id` | `uuid` | no | |
| `in_app` | `boolean` | no | Default `true` |
| `critical` | `boolean` | no | Default `true` |
| `overdue` | `boolean` | no | Default `true` |
| `expiration` | `boolean` | no | Default `true` |
| `low_unit` | `boolean` | no | Default `true` |
| `additional_information` | `boolean` | no | Default `true` |
| `denial` | `boolean` | no | Default `true` |
| `updated_at` | `timestamptz` | no | |

### `notifications`

One row is one in-app notification for one member. Preferences decide whether a row is created. They are not the notification.

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | no | Primary key |
| `organization_id` | `uuid` | no | |
| `recipient_member_id` | `uuid` | no | |
| `kind` | `notification_kind` | no | |
| `title` | `text` | no | Operational summary |
| `body` | `text` | no | Operational summary. No clinical detail and no member id |
| `entity_type` | `text` | yes | |
| `entity_id` | `uuid` | yes | |
| `read_at` | `timestamptz` | yes | `null` means unread |
| `created_at` | `timestamptz` | no | |

### `audit_events`

Insert-only. The table has no `updated_at`. Application grants do not include update or delete.

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `uuid` | no | Primary key |
| `organization_id` | `uuid` | no | |
| `actor_profile_id` | `uuid` | yes | `null` for a system job |
| `actor_member_id` | `uuid` | yes | |
| `action` | `audit_action` | no | |
| `entity_type` | `text` | no | Table or domain name, for example `prior_authorization_cases` |
| `entity_id` | `uuid` | no | |
| `occurred_at` | `timestamptz` | no | Default `now()` |
| `change_metadata` | `jsonb` | no | Default `{}`. Safe operational diff only |
| `request_id` | `text` | yes | Correlates writes from one request |

## 3. Important columns and PostgreSQL data types

| Use | PostgreSQL type | Examples |
| --- | --- | --- |
| Identity | `uuid` | All primary keys. `profiles.id` matches `auth.users.id` |
| Tenant | `uuid` | `organization_id` on every tenant table |
| Human code | `text` | `patient_code`, `vob_code`, `case_code` |
| Closed set | PostgreSQL `enum` | Requirement, eligibility, role, queue status |
| Calendar day | `date` | `effective_on`, `due_on`, `expiration_on`, `decision_on` |
| Instant | `timestamptz` | `created_at`, `verified_at`, `submitted_at`, `occurred_at` |
| Units | `integer` | `requested_units`, `approved_units`, `used_units` |
| Money | `numeric(12,2)` | `copay_amount`, `deductible_amount` |
| Percent | `numeric(5,2)` | `coinsurance_percent` |
| Short phrase | `text` | Payer name, program, service, operational notes |
| Flag | `boolean` | `submitted`, `appeal_recommended_for_review` |
| Coverage order | `smallint` | `coverage_rank` (`1` primary, `2` secondary, higher ranks later) |
| Safe audit diff | `jsonb` | `change_metadata` |
| Stage | `smallint` | `current_stage`, `blocked_stage` |

`real` and `double precision` are not used for money, units, or percents.

Display strings in the prototype (`Today`, `Oct 6, 2026`, `Last updated 12 min ago`, `—`, `Not verified`) are presentation. Dates and amounts use the types above. `null` means unknown or not applicable. The application formats values in `organizations.time_zone`.

## 4. Primary keys

| Table | Primary key |
| --- | --- |
| `organizations` | `id` |
| `profiles` | `id` |
| `organization_members` | `id` |
| `organization_settings` | `organization_id` |
| `organization_counters` | `(organization_id, series)` |
| `patients` | `id` |
| `insurance_coverages` | `id` |
| `vob_cases` | `id` |
| `vob_checklist_items` | `id` |
| `vob_verification_evidence` | `id` |
| `prior_authorization_cases` | `id` |
| `pa_document_items` | `id` |
| `pa_decisions` | `id` |
| `pa_utilization` | `id` |
| `action_items` | `id` |
| `notification_preferences` | `organization_member_id` |
| `notifications` | `id` |
| `audit_events` | `id` |

Every UUID primary key except `profiles.id` defaults to `gen_random_uuid()`. `profiles.id` is the auth user id.

Tables that are targets of a composite foreign key also have a unique constraint on `(organization_id, id)` or, for members, `(organization_id, id)`. That constraint is what lets a child row prove it belongs to the same organization as its parent.

## 5. Foreign keys

Composite foreign keys include `organization_id` so a child cannot attach an identifier from another tenant.

| From | To | Columns |
| --- | --- | --- |
| `profiles.id` | `auth.users.id` | `id` |
| `organization_members` | `organizations` | `organization_id` |
| `organization_members` | `profiles` | `profile_id` |
| `organization_settings` | `organizations` | `organization_id` |
| `organization_settings` | `organization_members` | `(organization_id, default_owner_member_id)` |
| `organization_counters` | `organizations` | `organization_id` |
| `patients` | `organizations` | `organization_id` |
| `insurance_coverages` | `patients` | `(organization_id, patient_id)` |
| `insurance_coverages` | `insurance_coverages` | `(organization_id, superseded_by_coverage_id)` |
| `vob_cases` | `patients` | `(organization_id, patient_id)` |
| `vob_cases` | `insurance_coverages` | `(organization_id, coverage_id)` |
| `vob_cases` | `organization_members` | owner, resolver, and created-by member columns |
| `vob_checklist_items` | `vob_cases` | `(organization_id, vob_case_id)` |
| `vob_verification_evidence` | `vob_cases` | `(organization_id, vob_case_id)` |
| `vob_verification_evidence` | `vob_verification_evidence` | `(organization_id, supersedes_evidence_id)` |
| `vob_verification_evidence` | `organization_members` | `verified_by_member_id` |
| `prior_authorization_cases` | `patients` | `(organization_id, patient_id)` |
| `prior_authorization_cases` | `insurance_coverages` | `(organization_id, coverage_id)` |
| `prior_authorization_cases` | `vob_cases` | `(organization_id, vob_case_id)` |
| `prior_authorization_cases` | `prior_authorization_cases` | `(organization_id, previous_authorization_case_id)` |
| `prior_authorization_cases` | `organization_members` | owner, reviewer, submitter, resolver, created-by |
| `pa_document_items` | `prior_authorization_cases` | `(organization_id, prior_authorization_case_id)` |
| `pa_decisions` | `prior_authorization_cases` | `(organization_id, prior_authorization_case_id)` |
| `pa_decisions` | `pa_decisions` | `(organization_id, superseded_by_decision_id)` |
| `pa_decisions` | `organization_members` | `recorded_by_member_id` |
| `pa_utilization` | `prior_authorization_cases` | `(organization_id, prior_authorization_case_id)` |
| `action_items` | `patients`, `vob_cases`, `prior_authorization_cases`, `organization_members` | Matching composite keys, nullable by source |
| `notification_preferences` | `organization_members` | `(organization_id, organization_member_id)` |
| `notifications` | `organization_members` | `(organization_id, recipient_member_id)` |
| `audit_events` | `organizations` | `organization_id` |
| `audit_events` | `profiles` | `actor_profile_id` |
| `audit_events` | `organization_members` | `(organization_id, actor_member_id)` |

`audit_events.entity_id` is intentionally not a foreign key. Audit rows must remain after operational retention rules change, and a single column points at more than one table.

Member foreign keys are composite `(organization_id, organization_members.id)` so an owner, verifier, or actor is a member of that same organization. This is the membership id, not `insurance_coverages.member_id`.

## 6. Unique constraints

| Table | Unique constraint |
| --- | --- |
| `organization_members` | `(organization_id, profile_id)` |
| `organization_members` | `(organization_id, id)` |
| `patients` | `(organization_id, id)` and `(organization_id, patient_code)` |
| `insurance_coverages` | `(organization_id, id)` |
| `insurance_coverages` | partial unique `(organization_id, patient_id, coverage_rank)` where `superseded_at is null` |
| `vob_cases` | `(organization_id, id)` and `(organization_id, vob_code)` |
| `vob_checklist_items` | `(vob_case_id, item_code)` |
| `vob_verification_evidence` | `(organization_id, id)` |
| `prior_authorization_cases` | `(organization_id, id)` and `(organization_id, case_code)` |
| `pa_document_items` | `(prior_authorization_case_id, item_code)` |
| `pa_decisions` | `(organization_id, id)` |
| `pa_decisions` | partial unique `(prior_authorization_case_id)` where `superseded_at is null` |
| `pa_utilization` | `(prior_authorization_case_id)` and `(organization_id, id)` |
| `notification_preferences` | `(organization_id, organization_member_id)` |

`authorization_number` is not unique. Two cases must be able to retain the numbers they were given, and the relational identity of a case is `id` plus `case_code`.

## 7. Important check constraints

| Rule | Constraint |
| --- | --- |
| Counter values are positive | `organization_counters.next_value > 0` |
| Series names are known | `series in ('patient', 'vob', 'prior_authorization')` |
| Expiration thresholds nest | `expiration_urgent_days <= expiration_high_days <= expiration_upcoming_days`, all `>= 0` |
| Follow-up and unit settings are usable | `payer_follow_up_days > 0` and `low_unit_threshold >= 0` |
| Coverage rank is usable | `coverage_rank >= 1`. No upper bound, so later coordination-of-benefits ranks fit the same column |
| Coverage dates are ordered | `termination_on is null or termination_on >= effective_on` |
| Supersession is complete | A superseding id is present only when `superseded_at` is present, and a row does not supersede itself |
| VOB stage | `current_stage between 1 and 6` |
| Authorization stage | `current_stage between 1 and 8` and `blocked_stage` is null or in that range |
| Requirement resolution | `pa_requirement = 'unknown'` or both resolver member and `pa_requirement_resolved_at` are present. Same shape on VOB and authorization cases |
| Money and percent ranges | Amounts are `>= 0` when present. `coinsurance_percent` is `null` or between `0` and `100`. Met amounts are less than or equal to their totals when both are present |
| Evidence does not replace itself | `supersedes_evidence_id is distinct from id` |
| Reauthorization is another row | `previous_authorization_case_id is null or previous_authorization_case_id <> id` |
| Submission has a time | `submitted = false or submitted_at is not null` |
| Inactive eligibility blocks progression | Trigger, not a check on `workflow_block_reason`. Reject submission, stage `4+`, or a submitted-set `queue_status` when `inactive_coverage_blocks_workflow` is true and the linked coverage or linked VOB `eligibility_status` is `inactive` |
| Submitted workflow has been submitted | Queue statuses from `submitted` through `reauthorization_needed` require `submitted = true` |
| Decision shape | `kind = 'none'` or `decision_on` is present. `denied` requires `approved_units = 0`. Unit counts are `>= 0`. `expiration_on` is null or on/after `effective_on` |
| Utilization | `used_units >= 0` |
| Action source | `vob` requires `vob_case_id`. `prior_authorization` requires `prior_authorization_case_id`. `patient` requires `patient_id`. `general` may omit all three |
| Action completion | `completed` requires `completed_at`. Other statuses require `completed_at` to be null |

Database checks keep `unknown` from being stored without the enum, and they require a person and a time before `yes` or `no` is stored. They do not, by themselves, stop an application from choosing `no`. That prohibition is also an application rule: the only writes that set `yes` or `no` are explicit staff actions, and each of those writes inserts an `audit_events` row. No scheduled job, import, or default maps `unknown` to `no`.

## 8. Recommended enums and status values

Database values are lowercase snake case. The application keeps the current labels.

### `app_role`

| Value | Product role |
| --- | --- |
| `administrator` | Administrator |
| `manager` | Manager |
| `vob_pa_specialist` | VOB/PA Specialist |
| `scheduler` | Scheduler |

### `member_status`

`invited`, `active`, `deactivated`.

### `eligibility_status`

| Value | Product label |
| --- | --- |
| `active` | Active |
| `inactive` | Inactive |
| `pending` | Pending |
| `unable_to_verify` | Unable to Verify |

`unable_to_verify` is a human-review state. It is not a synonym of `inactive`, and it is not stored in the inactive-coverage gate.

### `requirement_answer`

| Value | Product label |
| --- | --- |
| `yes` | YES |
| `no` | NO |
| `unknown` | UNKNOWN |

Used for `pa_requirement` and `referral_required`. Default `unknown`.

### `vob_queue_status`

| Value | Product label |
| --- | --- |
| `not_started` | Not Started |
| `in_progress` | In Progress |
| `needs_review` | Needs Review |
| `verified` | Verified |
| `unable_to_verify` | Unable to Verify |

The legacy `src/types/vob.ts` values `draft | in_progress | complete | needs_review` are not a second stored enum. `draft` maps to `not_started`, and `complete` maps to `verified`.

### `vob_review_outcome`

`ready_to_complete`, `needs_review`, `blocked`.

### `verification_method`

`payer_portal`, `phone`, `electronic_eligibility`, `other`.

### `network_status`

`in_network`, `out_of_network`, `unknown`.

### `service_coverage`

`covered`, `not_covered`, `requires_review`.

### `checklist_state`

`complete`, `missing`, `needs_review`.

### `pa_queue_status`

| Value | Product label |
| --- | --- |
| `documentation_required` | Documentation Required |
| `ready_for_review` | Ready for Review |
| `ready_for_submission` | Ready for Submission |
| `submitted` | Submitted |
| `payer_review` | Payer Review |
| `additional_information_requested` | Additional Information Requested |
| `approved` | Approved |
| `partial_approval` | Partial Approval |
| `denied` | Denied |
| `expiring_soon` | Expiring Soon |
| `expired` | Expired |
| `reauthorization_needed` | Reauthorization Needed |

`expiring_soon`, `expired`, and `reauthorization_needed` are workflow labels on the case. Setting them does not change the current `pa_decisions` row. The deprecated `PriorAuthorizationStatus` stub (`draft`, `submitted`, `pending`, `approved`, `denied`, `needs_info`) is not stored.

### `pa_doc_status`

`complete`, `missing`, `not_required`.

### `pa_review_status`

`not_started`, `in_review`, `complete`.

### `pa_decision_kind`

`none`, `approved`, `partial_approval`, `denied`.

### `workflow_block_reason`

`inactive_coverage`, `unable_to_verify`, `documentation_incomplete`, `human_review_required`.

These values are explanations. `inactive_coverage` may be shown when eligibility is `inactive`. `unable_to_verify` may be shown when eligibility is `unable_to_verify`. Neither value is the rule that allows or refuses progression.

### `action_priority`

`critical`, `urgent`, `high`, `normal`.

### `action_source`

`vob`, `prior_authorization`, `patient`, `general`.

### `action_status`

`open`, `completed`, `cancelled`.

### `notification_kind`

`critical`, `overdue`, `expiration`, `low_unit`, `additional_information`, `denial`, `general`.

### `audit_action`

`insert`, `update`, `delete`, `view`, `status_change`.

## 9. Relationships and cardinality

```text
organizations 1 ──── * organization_members * ──── 1 profiles
organizations 1 ──── 1 organization_settings
organizations 1 ──── * organization_counters
organizations 1 ──── * patients

patients 1 ──── * insurance_coverages
insurance_coverages 0..1 ──── superseded by ──── 1 insurance_coverages

patients 1 ──── * vob_cases * ──── 1 insurance_coverages
vob_cases 1 ──── * vob_checklist_items
vob_cases 1 ──── * vob_verification_evidence
vob_verification_evidence 0..1 ──── supersedes ──── 1 vob_verification_evidence

patients 1 ──── * prior_authorization_cases * ──── 1 insurance_coverages
prior_authorization_cases * ──── 0..1 vob_cases
prior_authorization_cases 0..1 ──── previous case ──── * prior_authorization_cases

prior_authorization_cases 1 ──── * pa_document_items
prior_authorization_cases 1 ──── * pa_decisions
pa_decisions 0..1 ──── superseded by ──── 1 pa_decisions
prior_authorization_cases 1 ──── 1 pa_utilization

action_items * ──── 0..1 patients
action_items * ──── 0..1 vob_cases
action_items * ──── 0..1 prior_authorization_cases
action_items * ──── 0..1 organization_members   (owner)

organization_members 1 ──── 1 notification_preferences
organization_members 1 ──── * notifications

organizations 1 ──── * audit_events
```

| Relationship | Cardinality |
| --- | --- |
| Organization to patients, cases, actions, notifications, audits | One to many |
| Profile to memberships | One to many |
| Patient to coverages | One to many, including more than one active coverage ordered by `coverage_rank` |
| Patient to VOB cases | One to many |
| Patient to authorization cases | One to many |
| Coverage to VOB cases | One to many |
| Coverage to authorization cases | One to many |
| VOB case to evidence rows | One to many |
| VOB case to checklist items | One to many |
| Authorization case to document items | One to many |
| Authorization case to decisions | One to many, one current |
| Authorization case to utilization | One to one |
| Authorization case to previous authorization case | Many to zero or one |
| Action item to source case | Many to zero or one, required for VOB and authorization sources |
| Member to notification preference | One to one |
| Member to notifications | One to many |

## 10. Reauthorization and history design

A reauthorization is a new `prior_authorization_cases` row in the same organization.

- `previous_authorization_case_id` stores the UUID of the earlier case.
- The new row receives a new `id` and a new `case_code`.
- The earlier row keeps its `case_code`, its decision rows, its `authorization_number`, its document items, and its utilization.
- `previous_authorization_case_id` and `case_code` are immutable after insert. A later update cannot retarget the chain or rename the historical case.
- The new row starts with its own document items, a current decision of `kind = none`, and `used_units = 0`.
- The earlier row may move to `queue_status = reauthorization_needed` or `expired`. That status change does not rewrite the decision.
- The chain is read by following `previous_authorization_case_id`. The link is a case UUID, not an authorization number and not a patient name.
- The composite foreign key keeps the previous case in the same organization.
- A case cannot list itself as its previous case.

The prototype’s `PaReauthorization` object (`needed`, `reason`, `historicalAuthorizationNumber`) becomes this link plus the previous case’s current decision. The payer authorization number remains on `pa_decisions.authorization_number` of the historical case. The button labeled “Begin reauthorization review” is visual only today; a future write creates the new row.

Coverage history uses the same pattern. Ending a policy sets `termination_on`, `superseded_at`, and `superseded_by_coverage_id` on the current row. Payer, member identifier, group number, and patient stay fixed on every coverage row. Once `superseded_at` is set, that coverage row accepts no further updates, so eligibility and the supersession pointer cannot be rewritten. A current row may still update eligibility, plan text, rank, and dates.

VOB history is the set of `vob_cases` for a patient and coverage, ordered by `opened_at`. `vob_code`, patient, and coverage on a VOB case stay fixed after insert. Evidence history is the set of `vob_verification_evidence` rows. A correction is a new evidence row with `supersedes_evidence_id`. Authenticated clients have select and insert on evidence, and the append-only trigger rejects update and delete even for the table owner.

`patient_code` is immutable after insert.

Patient activity in the profile is a filtered read of `audit_events` for that patient and the child records the member is allowed to see. It is not a second history table.

## 11. Multi-tenant and Row Level Security strategy

Supabase Auth identifies the person as `auth.uid()`, which equals `profiles.id` and `auth.users.id`. Membership and role come from `organization_members` where `status = active`. Auth metadata is not read as the role source.

A later migration adds a security-definer function, private to the database, that returns the organization ids where that user has an `organization_members` row with `status = active`. Policies call that function. They do not trust an `organization_id` sent from the browser unless the membership row confirms it.

Every tenant table includes `organization_id`. Policies follow one shape: the row’s `organization_id` is in the caller’s active organization set. Child tables still store `organization_id` so a policy does not join through a parent to decide access. Composite foreign keys keep that column honest.

| Role | Intended access inside the member’s organizations |
| --- | --- |
| Scheduler | Select least-privilege views only. No select on base `insurance_coverages` rows. No inserts or updates on patients, coverages, VOB, authorization, decisions, utilization, settings, membership, or evidence |
| VOB/PA Specialist | Select and update operational tables, including full coverage identifiers. Insert and update patients, coverages, VOB cases, checklist items, evidence, authorization cases, document items, and utilization. Insert decisions. Update action items, including owner and priority. Insert notifications addressed to members of the same organization. No changes to membership, roles, organization settings, or recorded decision facts |
| Manager | The same operational access as a specialist, including action-item owner and priority, plus broader queue oversight. No changes to membership or organization settings |
| Administrator | Manager access, plus insert and update of members, roles, and organization settings. Administrators still cannot update or delete audit events, verification evidence, or recorded decision facts |

#### Organization provisioning

An authenticated client cannot insert into `organizations`. There is no insert policy and no insert grant for `authenticated`. There is no public or security-definer RPC that creates an organization.

Initial provisioning is a trusted administrative process, run later by a database role that is allowed to insert the tenant root. That role is the table owner, or a reviewed server role granted insert on `organizations` and execute on `app_private.bootstrap_organization()`. It is never the browser `authenticated` role, and it is never a client-held service-role key.

The trusted process does two explicit writes:

1. Insert the `organizations` row. The existing bootstrap trigger creates `organization_settings` and `organization_counters`. It does not create a membership, even when the session has a user id.
2. Insert the first `organization_members` row with `role = administrator` and `status = active` for an existing `profiles` row.

Later administrators of that organization can insert additional members through the normal membership policy. They still cannot create another organization from the client.

#### Table owner, Row Level Security, and service role

Row Level Security is enabled on every public table and is not forced. The table owner bypasses policies. That bypass is what lets the narrowly scoped security-definer helpers read and write rows the caller cannot touch directly: code allocation, organization bootstrap, decision supersession, authorization initialization, and the scheduler views.

Those helpers are not a client API. `app_private` is revoked from `public`. `allocate_human_code` and `bootstrap_organization` are not granted to `authenticated`.

Rules for any later runtime:

- A table owner, a role with `BYPASSRLS`, and a Supabase service role bypass Row Level Security. Those sessions must never be exposed to browser or other client code.
- Browser application access uses an authenticated user session. Authorization continues to come from `organization_members`.
- If a service-role credential is introduced later, it stays on the server. This repository does not add that credential, and the RLS migration revokes service-role table grants when that role exists.

`audit_events` accepts inserts from active members and selects for active members of that organization. Authenticated clients have no update or delete grant. The append-only trigger rejects both operations for every role, including the table owner. Administrators are included in that restriction.

#### Action item ownership

VOB/PA Specialists can update action items in their organization, including `owner_member_id` and `priority`. This is an intentional Phase 2 permission so the specialist coordinating a case can assign the next owner and urgency. The policy is row-level, matching the other operational tables: a specialist update may also change the remaining action-item columns. Administrators and managers keep that same operational update, and administrators additionally manage membership, roles, and organization settings.

`notification_preferences` are readable and writable by the member who owns them, and readable by administrators of that organization. Preference rows are not notification rows. Creating a preference does not create a notification, and marking a notification read does not change preferences.

#### Scheduler least privilege

Scheduler access is minimum-necessary. The base table policies for `insurance_coverages` allow select only when `current_app_role(organization_id)` is `administrator`, `manager`, or `vob_pa_specialist`. There is no scheduler select policy on that table.

Scheduler reads use security-barrier views with `security_invoker = false`. Each view inner-joins `organization_members` on the row’s `organization_id`, `profile_id = auth.uid()`, `status = active`, and `role = scheduler`. A scheduler in organization A therefore receives no rows from organization B. A specialist, manager, or administrator receives no rows from these views. The view bodies do not reference `member_id`, `group_number`, authorization numbers, payer reference numbers, confirmation numbers, verification evidence, or free-text notes. Administrators, managers, and specialists read the base tables with their own policies.

| View | Exposes |
| --- | --- |
| `scheduler_coverage_summary` | Organization id, coverage id, patient id, patient code, display name, program, payer name, plan type, coverage rank, eligibility status, effective date, termination date |
| `scheduler_authorization_summary` | Organization id, case id, case code, patient id, patient code, display name, program, payer name, plan type, coverage rank, coverage eligibility, linked VOB eligibility, service, queue status, current decision kind, authorization effective and expiration dates, authorized units, used units, remaining units |

The result is scheduling status and payer display text. VOB benefit amounts and evidence stay off these views.

Because these views are the only scheduler grant on coverage and authorization data, a scheduler session cannot clear a block, edit eligibility, or read member and group identifiers from `insurance_coverages`.

Anon key access, once the client exists, is the `authenticated` role under these policies. A service-role key bypasses Row Level Security and stays off the client, out of `NEXT_PUBLIC_*` variables, and out of the repository.

Indexing for the policies and the work queues, to be created with the later migration:

- `organization_id` on every tenant table
- `(organization_id, patient_code)`, `(organization_id, vob_code)`, `(organization_id, case_code)`
- `(organization_id, patient_id)` on coverages, VOB cases, and authorization cases
- `(organization_id, status, due_on)` on action items
- `(organization_id, recipient_member_id, read_at)` on notifications
- `(organization_id, occurred_at)` and `(organization_id, entity_type, entity_id)` on audit events

## 12. Audit strategy

Each successful insert, update, or delete of an operational row inserts an `audit_events` row in the same organization. Status transitions use `action = status_change`.

The production audit model also records `action = view` when a member opens any of these sensitive records:

- `patients`
- `insurance_coverages`
- `vob_cases`
- `prior_authorization_cases`

The view payload is organization, actor, `view`, entity type, entity id, and `occurred_at`. It does not copy identifiers, eligibility notes, or clinical text. Application view logging is not built in this phase. The `audit_action` value and the entity list above are the contract for that later wiring. No screen writes view events until that work is approved.

`change_metadata` lists operational fields that changed and their stored enum or numeric values. Examples of fields that may appear: `queue_status`, `eligibility_status`, `pa_requirement`, `owner_member_id`, `due_on`, `used_units`, `decision.kind`.

`change_metadata` omits:

- `display_name`
- `member_id` and `group_number`
- `authorization_number` and other payer reference numbers
- `source_notes`, `review_notes`, `follow_up_notes`, `denial_explanation`, and notification body
- document file contents, diagnosis codes, and clinical note text

Those values stay on the operational row, which is itself tenant-scoped. The audit row proves who changed which record and which operational state moved. It is not a second copy of the chart.

Evidence remains independently auditable because each verification insert is both a `vob_verification_evidence` row and, when the application writes it, an `audit_events` row whose metadata records `method` and `verified_at`, not `source_notes`.

Authenticated clients cannot update or delete `vob_verification_evidence`. Recorded `pa_decisions` facts are insert-only for those clients. Inserting a newer decision is the revision path: the insert trigger marks the previous current row superseded, and a direct update of facts or of the supersession pointer is rejected. Application audit inserts are still a later task. The database already prevents ordinary authenticated clients from erasing or rewriting the audit, evidence, decision, superseded-coverage, and reauthorization records that do exist.

## 13. How existing mock types map

The files under `src/data/` stay the prototype source until a later task connects the app. This mapping is the intended destination.

| Prototype | Future rows |
| --- | --- |
| `DashboardWorkspace.organization`, `operatorName`, `operatorRole` | `organizations`, `profiles`, `organization_members.role` |
| `PrototypeSettingsDraft` organization and rule fields | `organizations` and `organization_settings` |
| `PROTOTYPE_ROLES` | `app_role` |
| `NotificationPreferences` | `notification_preferences` |
| `unreadNotifications` | Count of `notifications` where `read_at` is null |
| `OperationalPatient.id` such as `SM-1001` | `patients.patient_code`. A new `patients.id` UUID becomes the relational id |
| `OperationalPatient.displayName`, `program` | `patients.display_name`, `patients.program` |
| `PatientInsurance` | One or more current `insurance_coverages` rows (`coverage_rank` 1 primary, 2 secondary), plus superseded rows when insurance changes |
| `PatientVobSummary` and `VobWorkspaceRecord` | One `vob_cases` row. Repeated verification becomes another row, not an overwrite |
| `VobWorkspaceRecord.evidence` | One or more `vob_verification_evidence` rows |
| `VobWorkspaceRecord.checklist` | `vob_checklist_items` |
| `VobWorkspaceRecord.paRequirement` | `vob_cases.pa_requirement` |
| `EligibilityStatus` | `eligibility_status` |
| Nested benefit strings | Numeric columns and enums on `vob_cases`. `null` replaces “Not verified” |
| `PriorAuthorizationCase.id` such as `PA-1002` | `prior_authorization_cases.case_code` plus a UUID `id` |
| `PriorAuthorizationCase.patientId` | Foreign key to `patients.id`, resolved from `patient_code` |
| `PaRequirement`, review, submission, follow-up | Columns on `prior_authorization_cases` |
| `PaDocumentItem` | `pa_document_items` |
| `PaDecision` | `pa_decisions`. `authorizationNumber` becomes `authorization_number` |
| `PaUtilization.authorizedUnits` | Current `pa_decisions.approved_units` |
| `PaUtilization.usedUnits` | `pa_utilization.used_units` |
| `PaUtilization.remainingUnits` and `lowUnits` | View columns and a comparison with `low_unit_threshold` |
| `PaReauthorization` | New `prior_authorization_cases` row with `previous_authorization_case_id` |
| `PatientAuthorizationSummary` | Read model over the current case, current decision, and utilization view |
| `StaffAction` and deprecated `ActionQueueItem` | `action_items` |
| `PatientActivityItem` | `audit_events` |
| `DashboardMetric`, pipeline, reports, expiration tables | Queries and views over the tables above. Not stored as their own entities |
| `src/types/vob.ts` `Vob` and `mockVobs` | Unused stub. Superseded by `vob_cases` |
| `src/lib/auth/` placeholder | Supabase Auth for identity, `profiles.id` referencing `auth.users.id`, and `organization_members` for tenant role |

Route parameters that today are `SM-1001` or `PA-1002` can keep accepting the human code inside an organization. The database join key is the UUID. That wiring is a later application change and is out of scope here.

## 14. Proposed migration order

The implemented files under `supabase/migrations/` follow this order, with `20261006211100_security_hardening.sql` after the Row Level Security migration:

1. Enums listed in section 8.
2. `organizations`.
3. `profiles`, with `id` referencing `auth.users`.
4. `organization_members`.
5. `organization_settings` and `organization_counters`.
6. `patients`.
7. `insurance_coverages`.
8. `vob_cases`, then `vob_checklist_items`, then `vob_verification_evidence`.
9. `prior_authorization_cases`.
10. `pa_document_items`, `pa_decisions`, `pa_utilization`.
11. `action_items`.
12. `notification_preferences` and `notifications`.
13. `audit_events`.
14. Unique `(organization_id, id)` constraints and composite foreign keys that depend on later tables.
15. Partial unique indexes and check constraints.
16. The utilization balance view and the scheduler summary views.
17. Row Level Security, the membership and role helpers, policies, and grants. Scheduler selects are granted on the summary views only.
18. The eligibility progression trigger on `prior_authorization_cases`.
19. Indexes listed in section 11.
20. Profile creation when an auth user is created. The profile id is the new `auth.users.id`. The trigger does not copy a role into auth metadata.

Seed data, if added later, uses fictional `DEMO-` member identifiers and may keep the existing invented `SM-10xx` and `PA-10xx` codes. After those rows are inserted, each `organization_counters.next_value` is set to one greater than the highest numeric suffix already stored for that series in that organization. The next allocated code is therefore new. The unique constraint on `(organization_id, patient_code)` and `(organization_id, case_code)` still rejects a duplicate if a counter is set too low. VOB codes follow the same rule when any `VOB-` values are seeded. Seed data stays a separate task from the migration files.

## 15. Items intentionally deferred

- SQL migrations, generated types, Supabase client, environment keys, and any connection from the Next.js app.
- Supabase project creation, Auth providers, MFA, session timeout, and invitation emails.
- A payer directory and a program or service catalog. Payer and program stay `text` until the values need to be managed centrally.
- A `pa_follow_up_events` history table. The current follow-up snapshot lives on the case. Each change is an audit event.
- Document file storage. Checklist status is in Postgres. Binaries, if the product needs them, belong in a later storage design with their own access rules.
- Email, SMS, and push delivery. Notifications in this schema are in-app rows.
- Command Center, Reports, and queue projections as materialized views. They can be ordinary queries first.
- Automated jobs that move a case to `expiring_soon`, `expired`, or `reauthorization_needed`. The columns support those statuses. The job is later.
- Application writes of `audit_action = view`. The production model already names Patient, Insurance Coverage, VOB, and Prior Authorization as view-audited entities. Hooking screens to those inserts waits for a later task.
- Break-glass support access, retention, and legal hold. Audit rows are append-only so those policies have a place to land.
- Business associate agreements, encryption claims, and production hosting. This specification does not make the prototype a production system.
- Clinical decision support of any kind: diagnosis logic, medical-necessity determination, approval prediction, autonomous payer decisions, and autonomous appeal submission.

## Decisions recorded for review

- Human codes are unique per organization, including a new `vob_code`, so VOB history is addressable the same way patients and authorization cases are.
- Insurance identity columns are immutable. Eligibility of the same policy can change. A different policy is a new coverage row.
- VOB requirement and authorization requirement are both stored. An authorization case keeps the value it was opened with.
- Inactive eligibility blocks authorization progression through the linked coverage and linked VOB `eligibility_status`, together with `inactive_coverage_blocks_workflow`. `workflow_block_reason` is an explanation and is not that gate.
- `unable_to_verify` stays a separate human-review state.
- A patient may hold multiple active coverages. `coverage_rank` 1 is primary, 2 is secondary, and higher ranks leave room for later coordination of benefits.
- Remaining units are a view over `approved_units` and `used_units`.
- Remaining deductible and remaining out-of-pocket are calculated the same way and are not stored.
- Notification preferences and notification rows are different tables.
- Audit metadata records operational state changes and excludes direct identifiers and free-text clinical or payer narrative. Production view audit covers Patient, Insurance Coverage, VOB, and Prior Authorization. Application view logging is not implemented yet.
- Scheduler reads operational coverage and authorization summaries. Those views omit member identifiers, group numbers, and any masked fragment of them. Full `member_id` and `group_number` stay on the base table for Administrator, Manager, and VOB/PA Specialist.
- Organization creation is a trusted administrative insert. Authenticated clients cannot insert `organizations`.
- VOB/PA Specialists may update action-item owner and priority. Administrators and managers keep broader oversight.
- Superseded coverage rows, human codes, reauthorization links, decision facts, audit events, and verification evidence cannot be rewritten by ordinary authenticated clients.
- Later fictional seeds may reuse `SM-10xx` and `PA-10xx`. Counters then start one past the highest seeded suffix.
- Supabase Auth is the identity provider. `profiles.id` references `auth.users.id`. Role is stored on `organization_members`.

## Resolved decisions

1. **Scheduler identifiers.** Scheduler has no policy that selects `member_id` or `group_number`. Scheduling views expose patient, payer display, coverage status, authorization status, service, validity dates, and operational scheduling status. They include no member identifier, group number, or masked fragment of either.
2. **View audit.** The audit model records `view` for `patients`, `insurance_coverages`, `vob_cases`, and `prior_authorization_cases`. Screen logging is deferred.
3. **Multiple active coverages.** Allowed. Primary and secondary are `coverage_rank` 1 and 2. Further ranks are allowed. The schema does not enforce a single active coverage.
4. **Demo seeds.** Fictional `SM-10xx` and `PA-10xx` codes may be inserted as themselves. `organization_counters.next_value` is then set above the highest seeded code in that series.
5. **Identity.** Supabase Auth issues identity. `profiles.id` references `auth.users.id`. Organization and role live on `organization_members`, which is the authorization source.
