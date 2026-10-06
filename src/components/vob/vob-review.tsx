import { OperationalBadge } from "@/components/patients/operational-badge";
import { vobCompletenessPercent } from "@/data/vob";
import type { VobWorkspaceRecord } from "@/types/vob-workspace";

export function VobReview({ vob }: { vob: VobWorkspaceRecord }) {
  const percent = vobCompletenessPercent(vob);
  const missing = vob.checklist.filter((item) => item.status !== "Complete");
  const ready = vob.reviewOutcome === "Ready to Complete";
  const outcomeTone =
    vob.reviewOutcome === "Ready to Complete"
      ? "positive"
      : vob.reviewOutcome === "Blocked"
        ? "negative"
        : "warning";

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">6. Review &amp; Complete</h2>
      <dl className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Eligibility</dt>
          <dd className="mt-1 font-medium text-slate-900">{vob.eligibilityStatus}</dd>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Benefits</dt>
          <dd className="mt-1 font-medium text-slate-900">
            {vob.benefits.behavioralHealthCoverage}
          </dd>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Network</dt>
          <dd className="mt-1 font-medium text-slate-900">{vob.benefits.inNetworkStatus}</dd>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
          <dt className="text-xs tracking-wide text-slate-500 uppercase">PA Requirement</dt>
          <dd className="mt-1 font-medium text-slate-900">{vob.paRequirement}</dd>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Evidence</dt>
          <dd className="mt-1 font-medium text-slate-900">{vob.evidence.referenceNumber}</dd>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
          <dt className="text-xs tracking-wide text-slate-500 uppercase">Completeness</dt>
          <dd className="mt-1 font-medium text-slate-900">{percent}% Complete</dd>
        </div>
      </dl>
      <p className="mt-5">
        <OperationalBadge label={vob.reviewOutcome} tone={outcomeTone} />
      </p>
      {ready ? (
        <button
          type="button"
          className="mt-4 rounded-lg bg-[#0c2340] px-3 py-2 text-sm font-medium text-white"
        >
          Mark VOB Complete
        </button>
      ) : (
        <div className="mt-4">
          <p className="text-[15px] font-semibold text-slate-900">Resolve Required Items</p>
          <p className="mt-1 text-sm text-slate-600">
            This VOB cannot be marked complete until required verification items are
            resolved. UNKNOWN PA is never treated as NO.
          </p>
          <ul className="mt-2 list-disc pl-5 text-[15px] text-slate-800">
            {missing.map((item) => (
              <li key={item.id}>
                {item.label} — {item.status}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
