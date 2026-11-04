# Phase 3C automation-first roadmap

ShiftMesh Auth is an automation-first verification and prior-authorization platform. A person handles an item only when automation cannot safely finish it: an exception, missing information, a payer restriction, or a clinical or administrative decision.

The Phase 3C.1 eligibility form stays in the product as the manual fallback. It is not the primary path.

## Primary workflow

1. A current policy or an open VOB case triggers verification. The trigger is a new case, a scheduled re-check, or a staff request. It does not wait for someone to type eligibility fields.
2. An organization-scoped payer adapter requests eligibility. The target transaction is X12 270, and the response is X12 271. The adapter is the only component that knows a payer's credentials.
3. A mapper turns the payer response into the existing case columns: eligibility status, effective and termination dates, payer wording, verification source, and reference. It does not write member or group identifiers into the audit.
4. Validation and confidence rules decide the result. A verified response can update the case and the eligibility checklist. A low-confidence, incomplete, or restricted response opens a human exception instead. The interactive `save_vob_eligibility` RPC requires `auth.uid()` and an active operational membership, and `service_role` cannot execute it. An unattended worker must not call that RPC. A background write needs its own authorization boundary: a worker identity, an organization scope, an idempotency key, and an audit actor that is not a signed-in person's session.
5. The exception queue shows only items a person must decide. The manual form is how that person records the finding.
6. Every attempt writes an audit event and retains source evidence: adapter name, transaction id, received time, and the mapped fields that were accepted. Retries use an idempotency key so a repeated 271 does not create a second case.
7. Monitoring records attempt, success, exception, and retry counts per organization. Failures stay inside the tenant. Schedulers do not read or submit eligibility.

## What can be built now

Use fictional patients and a simulated payer adapter. No clearinghouse contract or payer credential is required.

- A `SimulatedPayerAdapter` that returns a fixed fictional 271-shaped result for a known demo policy, including the values already used in tests: active coverage, effective date `2026-11-01`, source `Payer portal (demo)`, wording `Active coverage confirmed - demo`, and reference `DEMO-ELIG-001`.
- A pure mapper and rule set with tests. High confidence and a complete active response produce the same field set the manual form saves. Missing dates, `pending`, `unable_to_verify`, or a payer rejection become an exception and do not mark the checklist complete. Tests can call `save_vob_eligibility` only by assuming a fictional signed-in member inside a rolled-back session. That test setup is not a worker credential.
- Idempotency: the same transaction id applied twice updates one case and does not insert another.
- Exception queue read model: open cases whose latest attempt is an exception. The existing manual form remains the editor.
- Audit metadata for the attempt: `source = eligibility_automation`, adapter name, outcome, and eligibility status. No reference number, member identifier, or raw payload in the audit row. The raw fictional payload can live in an evidence record that the operational role can read and a scheduler cannot.

This work can land behind the current organization and RLS boundaries. It can be tested with the local database and rolled back. It does not call a real payer.

## What waits for a real integration

Do not start these until there is a contract, credentials, and a compliance review.

- Live 270/271 credentials, endpoints, and trading-partner enrollment.
- Production secret storage. Credentials stay out of `.env.local`, the repository, and the browser.
- A business associate agreement and a decision about what payload is retained.
- Production rate limits, timeout budgets, and payer-specific error catalogs.
- Real payer certification and a production go-live. ShiftMesh Auth Dev is not that environment.

## Immediate next step

Phase 3C.2 is documented in `docs/phase-3c2-automated-eligibility.md`. The local orchestrator runs the simulated adapter, mapper, and rules, then calls `apply_automated_eligibility` as an organization runtime. Hosted runtime credentials are not created. Keep the manual form on `save_vob_eligibility`. Do not route the unattended simulator through that user-authenticated RPC. Do not connect a real payer in this step.
