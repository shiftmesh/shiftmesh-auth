import Link from "next/link";
import { SectionCard } from "@/components/dashboard/section-card";
import { StatusBadge, priorityLabel } from "@/components/dashboard/status-badge";
import { PA_QUEUE_HREF } from "@/lib/prior-authorization/navigation";
import { VOB_WORK_QUEUE_HREF } from "@/lib/vob/navigation";
import type { DashboardActionItem } from "@/types/dashboard";

const DUE_CLASS = {
  overdue: "font-semibold text-red-800",
  today: "font-semibold text-orange-800",
  upcoming: "font-medium text-slate-700",
} as const;

export function ActionQueue({ items }: { items: DashboardActionItem[] }) {
  return (
    <SectionCard
      title="Priority Action Queue"
      subtitle="Cases requiring staff attention."
      emphasized
    >
      <p className="mb-4 text-sm">
        <Link
          href="/action-queue"
          className="font-medium text-[#0c2340] underline-offset-2 hover:underline"
        >
          View all actions
        </Link>
      </p>
      <div className="overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-left text-[15px] leading-6">
          <caption className="sr-only">
            Priority action queue of fictional cases requiring staff attention
          </caption>
          <colgroup>
            <col className="w-[7.5rem]" />
            <col className="w-[18%]" />
            <col className="w-[8rem]" />
            <col />
            <col className="w-[9.5rem]" />
            <col className="w-[6.5rem]" />
            <col className="w-[8.5rem]" />
          </colgroup>
          <thead>
            <tr className="border-b border-slate-200 text-xs tracking-wide text-slate-500 uppercase">
              <th scope="col" className="py-2.5 pr-3 font-medium">
                Priority
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium">
                Patient
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium">
                Program
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium">
                Issue
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium">
                Owner
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium">
                Due
              </th>
              <th scope="col" className="py-2.5 font-medium">
                Action
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr
                key={item.id}
                className="border-b border-slate-100 last:border-0 hover:bg-slate-50/80"
              >
                <td className="py-3.5 pr-3 align-middle">
                  <StatusBadge
                    label={priorityLabel(item.priority)}
                    variant={item.priority}
                  />
                </td>
                <td className="py-3.5 pr-3 align-middle font-semibold">
                  <Link
                    href={`/patients/${item.patientId}`}
                    className="text-[#0c2340] underline-offset-2 hover:underline"
                  >
                    {item.patientName}
                  </Link>
                </td>
                <td className="py-3.5 pr-3 align-middle text-slate-700">
                  {item.program}
                </td>
                <td className="py-3.5 pr-3 align-middle text-slate-700">
                  {item.issue}
                </td>
                <td className="py-3.5 pr-3 align-middle text-slate-700">
                  {item.owner}
                </td>
                <td className={`py-3.5 pr-3 align-middle ${DUE_CLASS[item.dueKind]}`}>
                  {item.dueLabel}
                </td>
                <td className="py-3.5 align-middle">
                  <Link
                    href={item.actionHref ?? `/patients/${item.patientId}`}
                    className="inline-flex rounded-md bg-[#0c2340] px-3 py-1.5 text-sm font-medium whitespace-nowrap text-white hover:bg-[#16365c]"
                  >
                    {item.actionHref === VOB_WORK_QUEUE_HREF
                      ? "VOB queue"
                      : item.actionHref === PA_QUEUE_HREF
                        ? "Prior authorization queue"
                        : "Review Case"}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}
