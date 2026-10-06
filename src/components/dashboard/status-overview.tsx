import { SectionCard } from "@/components/dashboard/section-card";
import type { StatusCount } from "@/types/dashboard";

function StatusList({
  title,
  items,
}: {
  title: string;
  items: StatusCount[];
}) {
  return (
    <div>
      <h3 className="text-[15px] font-semibold text-slate-900">{title}</h3>
      <ul className="mt-3 divide-y divide-slate-100">
        {items.map((item) => (
          <li
            key={item.id}
            className="flex items-center justify-between gap-4 py-2.5 text-[15px]"
          >
            <span className="text-slate-700">{item.label}</span>
            <span className="text-base font-semibold text-slate-900 tabular-nums">
              {item.count}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function StatusOverview({
  vobStatus,
  paStatus,
}: {
  vobStatus: StatusCount[];
  paStatus: StatusCount[];
}) {
  return (
    <SectionCard
      title="VOB / PA Overview"
      subtitle="Operational status of the monitored population."
    >
      <div className="grid gap-8 md:grid-cols-2">
        <StatusList title="VOB Status" items={vobStatus} />
        <StatusList title="Prior Authorization Status" items={paStatus} />
      </div>
    </SectionCard>
  );
}
