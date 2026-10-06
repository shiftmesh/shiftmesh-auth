import { OperationalBadge } from "@/components/patients/operational-badge";
import { vobCompletenessPercent } from "@/data/vob";
import type { ChecklistState, VobWorkspaceRecord } from "@/types/vob-workspace";

function checklistTone(status: ChecklistState) {
  if (status === "Complete") {
    return "positive" as const;
  }
  if (status === "Needs Review") {
    return "warning" as const;
  }
  return "negative" as const;
}

export function VobChecklist({ vob }: { vob: VobWorkspaceRecord }) {
  const percent = vobCompletenessPercent(vob);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">VOB completeness checklist</h2>
      <p className="mt-1 text-sm text-slate-600">
        This percentage is completion of required verification fields only. It is not
        likelihood of approval, insurance certainty, medical necessity, or probability
        of payment.
      </p>
      <p className="mt-4 text-[15px] font-medium text-slate-900">
        VOB Completeness: {percent}% Complete
      </p>
      <div
        className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-200"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={`VOB field completeness ${percent} percent`}
      >
        <div
          className="h-full rounded-full bg-[#0c2340]"
          style={{ width: `${percent}%` }}
        />
      </div>
      <ul className="mt-5 divide-y divide-slate-100">
        {vob.checklist.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-4 py-3">
            <span className="text-[15px] text-slate-800">{item.label}</span>
            <OperationalBadge label={item.status} tone={checklistTone(item.status)} />
          </li>
        ))}
      </ul>
    </section>
  );
}
