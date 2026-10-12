import { OperationalBadge } from "@/components/patients/operational-badge";
import {
  checklistCompleteness,
  formatChecklistState,
  type ChecklistState,
  type VobChecklistRecord,
} from "@/lib/vob/model";

function checklistTone(status: ChecklistState) {
  if (status === "complete") {
    return "positive" as const;
  }
  if (status === "needs_review") {
    return "warning" as const;
  }
  return "negative" as const;
}

export function VobChecklist({ items }: { items: VobChecklistRecord[] }) {
  const percent = checklistCompleteness(items);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">VOB checklist</h2>
      <p className="mt-1 text-sm leading-6 text-slate-600">
        Checklist completion is the share of recorded items marked complete. It is not
        likelihood of approval or prior authorization.
      </p>
      {percent === null ? (
        <p className="mt-4 text-[15px] leading-6 text-slate-600">
          No checklist items are recorded for this case.
        </p>
      ) : (
        <>
          <p className="mt-4 text-[15px] font-medium text-slate-900">
            Checklist: {percent}% complete
          </p>
          <div
            className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-200"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label={`VOB checklist ${percent} percent complete`}
          >
            <div className="h-full rounded-full bg-[#0c2340]" style={{ width: `${percent}%` }} />
          </div>
          <ul className="mt-5 divide-y divide-slate-100">
            {items.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-4 py-3">
                <span className="text-[15px] text-slate-800">{item.label}</span>
                <OperationalBadge
                  label={formatChecklistState(item.status)}
                  tone={checklistTone(item.status)}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
