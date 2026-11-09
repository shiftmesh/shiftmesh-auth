# Phase 4A.1 — Durable audit and idempotency

This change adds a local, organization-scoped ledger for future payer request and response tracking. It does not connect a payer, process real patient data, or turn on the Phase 3D.10 gate.

Merging this branch does not approve a hosted migration, credentials, payer connectivity, PHI processing, or deployment. `REAL_PAYER_OPERATIONS_ENABLED` stays `false`. `HIPAA_CERTIFICATION_CLAIMED` stays `false`. Tests do not establish HIPAA certification.

The migration `supabase/migrations/20261108160000_payer_idempotency_and_audit.sql` is forward-only. Apply it only to a disposable local database. It has not been applied to hosted Supabase.

## What the ledger stores

`payer_idempotency_ledger` keeps one row per organization, entry kind (`request` or `response`), and opaque idempotency key. The key and the SHA-256 fingerprint are format-checked. There is no column for a raw payload, credential, clinical narrative, member identifier, or patient name.

`case_anchor` is an optional opaque UUID used only to order responses. It is not a patient identifier.

`payer_call_made` is constrained to `false`. A row cannot record that a live payer call happened.

States are `received`, `processing`, `completed`, `failed`, and `quarantined`. A new accepted attempt is inserted as `received`, moved to `processing`, and then to `completed` in the same transaction. No background worker performs that transition.

## Idempotency behavior

`record_payer_idempotency_attempt` is `SECURITY INVOKER`. It requires `auth.uid()` and `app_private.is_operational` for the organization argument. A null organization, a missing session, a scheduler, or a forged organization id fails closed with `42501` before a row is written.

The function takes a transaction advisory lock on the organization, kind, and key, then:

- Inserts the first attempt.
- Returns `replay` when the same key and fingerprint are presented again, including from a later transaction. A replay does not insert another ledger row.
- Quarantines the original row when the same key arrives with a different fingerprint, and opens one `conflict` exception.
- Quarantines a response whose sequence is lower than the highest completed sequence for that case anchor, and opens one `out_of_order` exception.
- Leaves a quarantined row quarantined on a later replay.

A repeated request therefore cannot start a second downstream attempt. This ledger still does not call eligibility, prior authorization submission, status inquiry, or decision retrieval.

## Failures and exceptions

`payer_operation_exceptions` has one open row per organization, key, and category. A partial unique index enforces that.

Recognized failure categories on the function are `transient`, `permanent`, and `missing_facts`.

- Transient failures schedule another attempt, up to three. The recorded backoff is one second, then four seconds. The function does not sleep and does not enqueue a worker.
- The third transient failure resolves the open transient exception and opens one `retry_exhausted` exception. Further calls stay exhausted.
- Permanent failures and missing facts do not increment the attempt count and are not retried.
- A later accepted attempt with the same fingerprint resolves open `transient` and `missing_facts` exceptions. It does not resolve `conflict`, `out_of_order`, `permanent`, or `retry_exhausted`.

## Audit

`payer_operation_audit` is append-only. `UPDATE` and `DELETE` call `app_private.reject_mutation()`, including for the table owner. Ordinary grants do not include update or delete. Restricted retention is a maintenance action: the table owner disables `payer_operation_audit_append_only` for that statement, then enables it again. Application roles cannot disable the trigger.

An audit row stores the organization id, operation, actor member id, idempotency key, timestamp, outcome, adapter version, and an optional failure category. It does not store a payload, token, secret, narrative, or patient identifier.

Identity columns on the ledger and on exceptions cannot be updated. Resolution may set `resolved_at` once.

## Database access

Row-level security is enabled on all three tables. Policies allow only an operational member of that organization. `anon`, `public`, and `service_role` have no table privileges and no execute privilege on the function. The eligibility worker is not granted access. Runtime roles are not granted `CREATE` on a schema.

The new functions are not `SECURITY DEFINER`. They cannot bypass row-level security by forging an organization id: membership is read from `organization_members` for `auth.uid()`.

## Simulated work stays separate

The request-local simulated decision ledger from Phase 3D.8 is unchanged. `mode: "payer_ingestion"` and `durableReplay: true` still return `not_durable`. This PostgreSQL ledger is the durable foundation. It is not a simulated-decision writer and it is not a real payer adapter.

`prepareDurablePayerAttempt` always returns `permitted: false` because `evaluatePayerGate` remains closed.
