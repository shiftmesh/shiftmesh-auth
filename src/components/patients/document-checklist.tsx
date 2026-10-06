import {
  OperationalBadge,
  documentBadgeTone,
} from "@/components/patients/operational-badge";
import type { DocumentChecklistItem } from "@/types/patient";

export function DocumentChecklist({
  items,
  completenessPercent,
}: {
  items: DocumentChecklistItem[];
  completenessPercent: number;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">Documentation readiness</h2>
      <p className="mt-1 text-sm text-slate-600">
        Upload is not available in this prototype. Completeness is a checklist
        score only — not a prediction of authorization approval.
      </p>
      <p className="mt-4 text-[15px] font-medium text-slate-900">
        Documentation Completeness: {completenessPercent}%
      </p>
      <div
        className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-200"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={completenessPercent}
        aria-label={`Documentation completeness ${completenessPercent} percent`}
      >
        <div
          className="h-full rounded-full bg-[#0c2340]"
          style={{ width: `${completenessPercent}%` }}
        />
      </div>
      <ul className="mt-5 divide-y divide-slate-100">
        {items.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-4 py-3">
            <span className="text-[15px] text-slate-800">{item.name}</span>
            <OperationalBadge
              label={item.status}
              tone={documentBadgeTone(item.status)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
