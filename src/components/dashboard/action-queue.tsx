import { SectionCard } from "@/components/dashboard/section-card";
import { StatusBadge, priorityLabel } from "@/components/dashboard/status-badge";
import type { DashboardActionItem } from "@/types/dashboard";

const DUE_CLASS = {
  overdue: "font-medium text-red-800",
  today: "font-medium text-amber-900",
  upcoming: "text-slate-700",
} as const;

export function ActionQueue({ items }: { items: DashboardActionItem[] }) {
  return (
    <SectionCard
      title="Priority Action Queue"
      subtitle="Cases requiring staff attention."
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[52rem] border-collapse text-left text-sm">
          <caption className="sr-only">
            Priority action queue of fictional cases requiring staff attention
          </caption>
          <thead>
            <tr className="border-b border-slate-200 text-xs tracking-wide text-slate-500 uppercase">
              <th scope="col" className="py-2 pr-3 font-medium">
                Priority
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Patient
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Program
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Issue
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Owner
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Due
              </th>
              <th scope="col" className="py-2 font-medium">
                Action
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} className="border-b border-slate-100 last:border-0">
                <td className="py-3 pr-3">
                  <StatusBadge
                    label={priorityLabel(item.priority)}
                    variant={item.priority}
                  />
                </td>
                <td className="py-3 pr-3 font-medium text-slate-900">
                  {item.patientName}
                </td>
                <td className="py-3 pr-3 text-slate-700">{item.program}</td>
                <td className="py-3 pr-3 text-slate-700">{item.issue}</td>
                <td className="py-3 pr-3 text-slate-700">{item.owner}</td>
                <td className={`py-3 pr-3 ${DUE_CLASS[item.dueKind]}`}>
                  {item.dueLabel}
                </td>
                <td className="py-3">
                  <button
                    type="button"
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50"
                  >
                    Review Case
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}
