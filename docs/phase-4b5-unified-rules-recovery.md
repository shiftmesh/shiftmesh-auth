# Phase 4B.5 — Unified rules and automated recovery

Workflow stage outcomes and evidence checks now come from one database contract, version `2026-11-08.1`. `workflow_stage_contract` is the stage and outcome list. `workflow_review_block` is the evidence check. `evaluate_workflow_rule` is what recovery calls. `workflow_transition_allowed` is what a worker completion must pass when no corrective fact is on the case. The TypeScript planner calls the same decisions, and a disposable-database test fails if the two sides disagree.

Recording a fact does not mark it payer-verified. The only stored provenance is `administrator_entered`. A transient technical clearance recovers the waiting job in that same transaction and returns it to pending. It does not complete the stage or enqueue a later one. Missing evidence, conflicting eligibility, and documentation still wait for an administrator to reevaluate them. Permanent failures, retry exhaustion, payer denials, medical necessity, and clinical judgment are not recovered.

If a newer fact is stale or contradictory before a pending stage runs, that stage moves to review and the recovery is recorded as blocked. A completed stage is not rewritten. Its verified exception is reopened only when the new fact fails that same stage and category. A running lease is left in place; completion is rejected while the newer fact fails the rule.

`workflow_rule_events` appends `evaluated`, `automated_recovery`, and `blocked_recovery`. Application roles cannot update or delete those rows. The workflow page shows automated recoveries, blocked recoveries, and human-required exceptions. The action queue uses those words and does not treat an automated transient release as staff work.

No worker is scheduled. Real payer operations stay disabled. This migration is applied only to a disposable local database. It has not been applied to hosted Supabase.
