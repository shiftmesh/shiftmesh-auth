import { OperationalBadge } from "@/components/patients/operational-badge";
import { formatEligibilityStatus, NOT_RECORDED } from "@/lib/patients/coverage";
import { formatPatientTimestamp } from "@/lib/patients/format";
import {
  checklistCompleteness,
  formatChecklistState,
  formatNetworkStatus,
  formatOptionalText,
  formatRequirementAnswer,
  formatReviewOutcome,
  type VobWorkspace,
} from "@/lib/vob/model";

export function VobReview({ workspace }: { workspace: VobWorkspace }) {
  const { vobCase, checklist, evidence } = workspace;
  const percent = checklistCompleteness(checklist);
  const openItems = checklist.filter((item) => item.status !== "complete");
  const outcome = vobCase.reviewOutcome;
  const latestEvidence = evidence[0]?.referenceNumber ?? null;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">6. Review</h2>
      <p className="mt-1 text-sm leading-6 text-slate-600">
        Stage {vobCase.currentStage} of 6. Opened {formatPatientTimestamp(vobCase.openedAt)}.
        Updated {formatPatientTimestamp(vobCase.updatedAt)}.
        {vobCase.completedAt
          ? ` Completed ${formatPatientTimestamp(vobCase.completedAt)}.`
          : " Not completed."}
      </p>
      <dl className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
          <dt className="text-xs tracking-wide text-slate-500 uppercase">VOB eligibility</dt>
          <dd className="mt-1 font-medium text-slate-900">
            {formatEligibilityStatus(vobCase.eligibilityStatus)}
          </dd>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
          <dt className="text-xs tracking-wide text-slate-500 uppercase">
            Insurance eligibility
          </dt>
          <dd className="mt-1 font-medium text-slate-900">
            {formatEligibilityStatus(workspace.coverage.eligibilityStatus)}
          </dd>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Network</dt>
          <dd className="mt-1 font-medium text-slate-900">
            {vobCase.networkStatus ? formatNetworkStatus(vobCase.networkStatus) : NOT_RECORDED}
          </dd>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
          <dt className="text-xs tracking-wide text-slate-500 uppercase">PA requirement</dt>
          <dd className="mt-1 font-medium text-slate-900">
            {formatRequirementAnswer(vobCase.paRequirement)}
          </dd>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Latest evidence</dt>
          <dd className="mt-1 font-medium text-slate-900">
            {formatOptionalText(latestEvidence)}
          </dd>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Checklist</dt>
          <dd className="mt-1 font-medium text-slate-900">
            {percent === null ? "No items recorded" : `${percent}% complete`}
          </dd>
        </div>
      </dl>
      <p className="mt-5">
        {outcome ? (
          <OperationalBadge
            label={formatReviewOutcome(outcome)}
            tone={
              outcome === "ready_to_complete"
                ? "positive"
                : outcome === "blocked"
                  ? "negative"
                  : "warning"
            }
          />
        ) : (
          <span className="text-[15px] text-slate-700">Review outcome: {NOT_RECORDED}</span>
        )}
      </p>
      {openItems.length > 0 ? (
        <div className="mt-4">
          <p className="text-[15px] font-semibold text-slate-900">Open checklist items</p>
          <ul className="mt-2 list-disc pl-5 text-[15px] text-slate-800">
            {openItems.map((item) => (
              <li key={item.id}>
                {item.label} — {formatChecklistState(item.status)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
