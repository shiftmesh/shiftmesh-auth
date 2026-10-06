import type { PatientActivityItem } from "@/types/patient";

export function ActivityTimeline({ items }: { items: PatientActivityItem[] }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">Operational activity</h2>
      <p className="mt-1 mb-5 text-sm text-slate-600">
        Workflow events only. No clinical notes.
      </p>
      <ol className="relative space-y-5 border-l border-slate-200 pl-5">
        {items.map((item) => (
          <li key={item.id} className="relative">
            <span
              aria-hidden="true"
              className="absolute top-1.5 -left-[1.45rem] h-2.5 w-2.5 rounded-full bg-[#0c2340]"
            />
            <p className="text-[15px] font-semibold text-slate-900">{item.event}</p>
            <p className="mt-0.5 text-sm text-slate-500">
              {item.timestamp} · {item.staffMember}
            </p>
            <p className="mt-1 text-[15px] text-slate-700">{item.description}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
