# Phase 4B.6 — Workflow reliability and Action Queue repair

The Action Queue reported “Eligibility exceptions could not be loaded” because `public.eligibility_automation_exceptions` was missing. The eligibility automation tests drop that view, its tables, and the worker roles while they install a private copy, and their cleanup left the shared local database without the view. PostgREST then failed the queue read. The queue already treated that failure as incomplete and did not invent an empty eligibility list.

Those tests still remove their runtime logins and fixture rows. Afterward they restore the application view with the existing migration and the CREATE revoke. A signed-in operational member receives an empty list when no synthetic eligibility exception exists. An empty list is a successful read. A failed read still marks the queue incomplete and does not show zero as a healthy count.

Workflow health and the Action Queue use `summarizeWorkflowOperations` for automated recoveries, blocked recoveries, and human-required workflow exceptions. If either workflow source fails, those counts are unknown. Duplicate queue rows keep the more urgent item, combine sources and evidence references, and keep both explanations. Retry exhaustion and conflicting evidence sort ahead of overdue, due-today, and missing-evidence items.

Transient technical alerts still clear from verified job state. Clinical, payer, and evidence exceptions stay open until a verified correction or an authorized resolution. The versioned workflow rule contract is unchanged. No worker is scheduled. Real payer operations stay disabled. This change does not apply a hosted migration.
