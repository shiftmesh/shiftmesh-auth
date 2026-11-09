import Link from "next/link";
import { MetricCard } from "@/components/dashboard/metric-card";
import type { ExceptionBoard, NextAction, WorkItem } from "@/lib/exceptions/consolidate";

const ACTION_LABEL: Record<NextAction, string> = {
  retry_read: "Retry the read",
  review_failed_read: "Review the failed read",
  record_procedure_code: "Record the procedure code",
  record_service_date: "Record the service date",
  record_payer: "Record the payer",
  record_plan: "Record the plan",
  review_checklist_item: "Review the checklist item",
  review_prerequisite: "Review the prerequisite",
  resolve_conflict: "Resolve the conflict",
  confirm_current_rule: "Confirm the current rule",
  review_unknown_requirement: "Review the unknown requirement",
  review_eligibility: "Review eligibility",
  prepare_reauthorization: "Prepared reauthorization draft",
  review_reauthorization: "Review reauthorization",
  record_expiration: "Record the expiration date",
  record_utilization: "Record utilization",
  review_simulated_response: "Review the simulated response",
  record_denial_reason: "Record a structured denial reason",
  review_appeal_documents: "Review missing appeal documents",
  resolve_appeal_conflict: "Resolve conflicting appeal records",
  await_corrective_evidence: "Await corrective evidence",
  reevaluate_workflow: "Reevaluate the workflow",
  review_blocked_workflow: "Review the blocked workflow",
  review_administrative_closure: "Review the administrative closure",
};

export function ExceptionBoardView({
  board,
  query,
}: {
  board: ExceptionBoard;
  query?: string;
}) {
  const needle = query?.trim().toLocaleLowerCase() ?? "";
  const staff = needle
    ? board.staff.filter((item) => item.subjectCode.toLocaleLowerCase().includes(needle))
    : board.staff;
  return (
    <>
      <section aria-label="Exception counts" className="grid gap-4 sm:grid-cols-3">
        <MetricCard
          metric={{
            id: "actionable",
            label: "Actionable exceptions",
            value: String(board.actionableCount),
            supportingText: "Staff review after deduplication",
            tone: board.actionableCount > 0 ? "attention" : "neutral",
          }}
        />
        <MetricCard
          metric={{
            id: "blocked",
            label: "Blocked cases",
            value: board.blockedCaseCount === null ? "Unknown" : String(board.blockedCaseCount),
            supportingText: board.sourcesIncomplete
              ? "A source could not be loaded, so this count is unknown"
              : "Cases with an open issue, including automatic retry",
            tone: "attention",
          }}
        />
        <MetricCard
          metric={{
            id: "clear",
            label: "No human action",
            value: board.noHumanActionCount === null ? "Unknown" : String(board.noHumanActionCount),
            supportingText: board.sourcesIncomplete
              ? "A source could not be loaded, so this count is unknown"
              : "Loaded cases with nothing for staff",
            tone: "neutral",
          }}
        />
      </section>
      <section aria-label="Workflow operation counts" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          metric={{
            id: "recovered",
            label: "Recovered",
            value: board.workflowOperations ? String(board.workflowOperations.recovered) : "Unknown",
            supportingText: board.workflowOperations
              ? "Technical jobs released by the health sweep"
              : "A workflow source could not be loaded, so this count is unknown",
            tone: "neutral",
          }}
        />
        <MetricCard
          metric={{
            id: "automated-recoveries",
            label: "Automated recoveries",
            value: board.workflowOperations ? String(board.workflowOperations.automated) : "Unknown",
            supportingText: board.workflowOperations
              ? "Transient technical recoveries for this organization"
              : "A workflow source could not be loaded, so this count is unknown",
            tone: "neutral",
          }}
        />
        <MetricCard
          metric={{
            id: "blocked-recoveries",
            label: "Blocked recoveries",
            value: board.workflowOperations ? String(board.workflowOperations.blocked) : "Unknown",
            supportingText: board.workflowOperations
              ? "Recoveries stopped by stale or invalid evidence"
              : "A workflow source could not be loaded, so this count is unknown",
            tone: "attention",
          }}
        />
        <MetricCard
          metric={{
            id: "human-required",
            label: "Human required",
            value: board.workflowOperations ? String(board.workflowOperations.humanRequired) : "Unknown",
            supportingText: board.workflowOperations
              ? "The same workflow exceptions shown on Workflow health"
              : "A workflow source could not be loaded, so this count is unknown",
            tone: board.workflowOperations && board.workflowOperations.humanRequired > 0 ? "attention" : "neutral",
          }}
        />
      </section>
      {board.eligibilityUnavailable ? (
        <section
          role="alert"
          aria-label="Eligibility exceptions unavailable"
          className="rounded-xl border border-red-200 bg-white p-6 shadow-sm"
        >
          <h2 className="text-lg font-semibold text-slate-900">
            Eligibility exceptions could not be loaded
          </h2>
          <p className="mt-2 max-w-2xl text-[15px] leading-6 text-slate-600">
            Eligibility exceptions could not be loaded. This is not an empty queue and it did
            not create an approval.
          </p>
        </section>
      ) : null}
      {board.retrying.length > 0 ? (
        <p className="text-sm text-slate-600">
          {board.retrying.length} read{board.retrying.length === 1 ? "" : "s"} can still be retried
          automatically. {board.retrying.length === 1 ? "It is" : "They are"} not staff tasks.
        </p>
      ) : null}
      <section
        aria-label="Actionable exceptions"
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <h2 className="text-lg font-semibold text-slate-900">Actionable exceptions</h2>
        <p className="mt-2 max-w-3xl text-[15px] leading-6 text-slate-600">
          Each row is one underlying issue. A missing fact, a failed read, and a checklist item
          are not separate tasks when they describe the same problem. Nothing here is submitted
          or approved.
        </p>
        {staff.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No exceptions need staff.</p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-200">
            {staff.map((item) => (
              <ExceptionRow key={item.id} item={item} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function ExceptionRow({ item }: { item: WorkItem }) {
  return (
    <li className="py-3">
      <p className="font-medium text-slate-900">
        {item.href ? (
          <Link href={item.href} className="underline underline-offset-4">
            {item.subjectCode}
          </Link>
        ) : (
          item.subjectCode
        )}{" "}
        · {item.type.replaceAll("_", " ")} · {item.urgency}
      </p>
      <p className="mt-1 text-sm text-slate-600">{item.audit.explanation}</p>
      <p className="mt-1 text-sm text-slate-600">
        Next action: {ACTION_LABEL[item.nextAction]}. Sources: {item.audit.sources.join(", ")}.
      </p>
    </li>
  );
}
