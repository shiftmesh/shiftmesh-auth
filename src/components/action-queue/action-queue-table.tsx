import Link from "next/link";
import { StatusBadge, priorityLabel } from "@/components/dashboard/status-badge";
import { OperationalBadge } from "@/components/patients/operational-badge";
import { caseLinkLabel } from "@/lib/vob/navigation";
import type { StaffAction } from "@/types/action-queue";

function dueClass(action: StaffAction) {
  if (action.dueKind === "overdue") {
    return "font-semibold text-red-800";
  }
  if (action.dueKind === "today") {
    return "font-semibold text-orange-800";
  }
  return "text-slate-800";
}

function sourceTone(source: StaffAction["source"]) {
  return source === "VOB" ? ("attention" as const) : ("neutral" as const);
}

export function ActionQueueTable({ actions }: { actions: StaffAction[] }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-md">
      <header className="mb-5">
        <h2 className="text-lg font-semibold text-slate-900">Work requiring attention</h2>
        <p className="mt-1 text-[15px] text-slate-600">
          Staff work the exceptions. Sorted by priority, then overdue or due soon.
        </p>
      </header>
      {actions.length === 0 ? (
        <p className="text-[15px] text-slate-600">No actions match the current filters.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[76rem] border-collapse text-left text-[15px] leading-6">
            <caption className="sr-only">
              Prioritized fictional VOB and prior authorization actions
            </caption>
            <thead>
              <tr className="border-b border-slate-200 text-xs tracking-wide text-slate-500 uppercase">
                <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                  Priority
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                  Patient
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                  Source
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                  Issue
                </th>
                <th scope="col" className="min-w-[16rem] py-2.5 pr-4 font-medium">
                  Next Required Action
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                  Owner
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                  Due
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                  Status
                </th>
                <th scope="col" className="py-2.5 font-medium whitespace-nowrap">
                  Action
                </th>
              </tr>
            </thead>
            <tbody>
              {actions.map((action) => (
                <tr
                  key={action.id}
                  className="border-b border-slate-100 last:border-0 hover:bg-slate-50/80"
                >
                  <td className="py-3.5 pr-4 align-middle">
                    <StatusBadge
                      label={priorityLabel(action.priority)}
                      variant={action.priority}
                    />
                  </td>
                  <td className="py-3.5 pr-4 align-middle">
                    <Link
                      href={`/patients/${action.patientId}`}
                      className="font-semibold text-[#0c2340] underline decoration-[#0c2340]/40 underline-offset-4 hover:decoration-[#0c2340]"
                    >
                      {action.patientName}
                    </Link>
                    <p className="mt-0.5 text-sm text-slate-500">{action.patientId}</p>
                  </td>
                  <td className="py-3.5 pr-4 align-middle">
                    <OperationalBadge label={action.source} tone={sourceTone(action.source)} />
                  </td>
                  <td className="py-3.5 pr-4 align-middle text-slate-800">{action.issue}</td>
                  <td className="py-3.5 pr-4 align-middle text-slate-800">
                    {action.nextAction}
                  </td>
                  <td className="py-3.5 pr-4 align-middle text-slate-700">
                    {action.owner || "Unassigned"}
                  </td>
                  <td className={`py-3.5 pr-4 align-middle ${dueClass(action)}`}>
                    {action.dueDate}
                    {action.dueKind === "overdue" ? (
                      <span className="mt-0.5 block text-xs font-semibold text-red-800">
                        Overdue
                      </span>
                    ) : null}
                  </td>
                  <td className="py-3.5 pr-4 align-middle text-slate-700">{action.status}</td>
                  <td className="py-3.5 align-middle">
                    <Link
                      href={action.href}
                      className="inline-flex rounded-md bg-[#0c2340] px-3 py-1.5 text-sm font-medium whitespace-nowrap text-white hover:bg-[#16365c]"
                    >
                      {caseLinkLabel(action.href, "Open Case")}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
