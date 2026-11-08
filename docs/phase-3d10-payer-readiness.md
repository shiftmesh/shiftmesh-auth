# Real payer integration readiness

This document is an engineering gate. It does not certify HIPAA compliance, and the tests in this repository do not establish compliance. Merging the code does not approve database migrations, credentials, payer connections, PHI processing, or deployment.

`src/lib/payer/gate.ts` refuses every real payer operation. A complete configuration still returns `real_operations_disabled`. Simulated adapter identifiers cannot be used as a real operation. The gate does not read environment secrets and does not open a network connection.

## Inventory

| Area | Current behavior | Real-payer change required |
| --- | --- | --- |
| Eligibility inquiry | Simulated payer adapter only | New adapter behind the gate, plus durable request identity |
| VOB workflow | Organization-scoped reads and simulated automation | Same gate; no direct payer call from the page |
| PA requirement rules | Fictional catalog `simulated-payer-rules` | Replace catalog with a contracted payer file; do not treat a missing rule as not required |
| Documentation rules | Fictional catalog `simulated-documentation-rules` | Same boundary; checklist status is not a clinical finding |
| Packet preparation | Read-only draft from stored facts and fictional rules | Draft completeness is not authorization or billing approval |
| Exception queue | Derived at read time | Real payer failures need a durable exception record |
| Authorization monitoring | Stored decision, expiration, and units only | Do not let a simulated or invented response change usable status |
| Simulated decisions | Request-local, not stored, source `simulated-payer` only | Cannot ingest real responses; see `docs/phase-3d8-simulated-replay.md` |
| Appeals | Stored denials only; no deadline column | Simulated denials must not start an appeal |

## Readiness matrix

| Control | State |
| --- | --- |
| Real operations hard-disabled | Implemented in code and covered by unit tests |
| Simulated and real adapter separation | Implemented and tested |
| Organization and operational-role checks on the gate | Implemented and tested |
| Malformed response and duplicate idempotency refusal | Implemented for the gate input; no durable store |
| Secret values refused in the gate configuration | Implemented and tested |
| HIPAA certification | Not claimed |
| Business associate agreement | Missing; approval-dependent |
| Security risk assessment | Missing; approval-dependent |
| Incident response ownership | Missing; approval-dependent |
| Retention schedule and access review | Missing; approval-dependent |
| Secrets manager and payer credentials | Missing; must not be committed |
| Durable organization-scoped idempotency ledger | Missing; design only |
| Appeal deadline column | Missing; must not be derived from another date |
| Hosted application of the procedure-code and service-date migration | Approval-dependent; the migration file already exists and is not applied here |

## Future payer adapter

A later adapter may implement eligibility inquiry, authorization submission, status inquiry, and decision retrieval. It must accept the envelopes in `src/lib/payer/adapter.ts`, call `evaluatePayerGate` first, and stop when `allowed` is false. This milestone provides the types and the gate only.

## Durable idempotency

Real request and response identity needs one organization-scoped transaction:

- Unique response and request identifiers per organization.
- Sequence ordering per authorization case.
- Quarantine when the same identifier arrives with a different fingerprint.
- Audit retention of the identifier, fingerprint, outcome, provenance, and timestamp, without clinical narrative or member identifiers.
- No second submission when the identifier was already accepted.

The in-memory ledger used by simulated decisions is not that store.

## Security prerequisites

Before any real payer call, a separate written approval is required for each of: applying migrations, configuring credentials, connecting a payer, processing PHI, and deploying. Authentication stays on the existing operational roles. Transport must be TLS. Secrets stay in a secret manager and never in the repository, the browser, or the gate result. Logs and exceptions keep the minimum necessary identifiers and must not include payer payloads, credentials, or database errors.

A business associate agreement, a current security risk assessment, an incident response owner, a retention schedule, and an access review are prerequisites. Their absence is a gap. Completing the unit tests does not close that gap.

## Safeguards already in force

Duplicate submissions are refused when the same idempotency key is presented again to the gate. The gate still does not store the key. Simulated approvals do not change stored authorization status. Appeal drafts do not create medical-necessity text, signatures, or an invented deadline. Packet completeness is not payer approval.

## Retries and exceptions

Future real calls may retry only recognized transient transport failures, at most three times, with a timeout and a rate limit defined by the payer contract. Malformed responses, permission failures, and unknown outcomes are not retried. Those failures become action-queue exceptions. They must not be recorded as approvals.

## Rollout

1. Keep using fictional data in local and CI databases.
2. After the written approvals above, use synthetic data in a nonproduction environment.
3. Production use requires a separate deploy approval and the durable ledger.

Merging this pull request authorizes none of those steps.

## Migrations not authorized by this pull request

- Hosted application of `supabase/migrations/20261107010000_prior_authorization_service_facts.sql` for procedure code and service date.
- A nullable appeal deadline. It must not be backfilled from `expiration_on` or `due_on`.
- A durable payer request and response ledger.
- A payer-exchange audit table with the minimum fields listed above.

No migration is added in this pull request.
