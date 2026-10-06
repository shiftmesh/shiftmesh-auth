import Link from "next/link";
import { StatusBadge, priorityLabel } from "@/components/dashboard/status-badge";
import { OperationalBadge } from "@/components/patients/operational-badge";
import { nextActionEmphasis } from "@/lib/authorization-display";
import { queueStatusTone } from "@/data/prior-authorizations";
import type { OperationalPatient } from "@/types/patient";
import type { PriorAuthorizationCase } from "@/types/prior-authorization";

function dueClass(dueDate: string, priority: PriorAuthorizationCase["priority"]) {
  const emphasis = nextActionEmphasis({
    summary: "",
    priority,
    owner: "",
    dueDate,
  });
  if (emphasis === "critical") {
    return "font-semibold text-red-800";
  }
  if (emphasis === "urgent") {
    return "font-semibold text-orange-800";
  }
  return "text-slate-800";
}

export function PaWorkQueue({
  rows,
}: {
  rows: { patient: OperationalPatient; authorization: PriorAuthorizationCase }[];
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-md">
      <header className="mb-5">
        <h2 className="text-lg font-semibold text-slate-900">
          Prior Authorization Work Queue
        </h2>
        <p className="mt-1 text-[15px] text-slate-600">
          Cases requiring documentation, submission, payer follow-up, or utilization
          review.
        </p>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[78rem] border-collapse text-left text-[15px] leading-6">
          <caption className="sr-only">
            Fictional prior authorization work queue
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
                Program
              </th>
              <th scope="col" className="min-w-[10rem] py-2.5 pr-4 font-medium whitespace-nowrap">
                Service
              </th>
              <th scope="col" className="min-w-[10rem] py-2.5 pr-4 font-medium whitespace-nowrap">
                Payer
              </th>
              <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                Authorization Status
              </th>
              <th scope="col" className="min-w-[14rem] py-2.5 pr-4 font-medium">
                Next Action
              </th>
              <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                Owner
              </th>
              <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                Due
              </th>
              <th scope="col" className="py-2.5 pr-4 font-medium whitespace-nowrap">
                Last Updated
              </th>
              <th scope="col" className="py-2.5 font-medium whitespace-nowrap">
                Action
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ patient, authorization }) => (
              <tr
                key={authorization.id}
                className="border-b border-slate-100 last:border-0 hover:bg-slate-50/80"
              >
                <td className="py-3.5 pr-4 align-middle">
                  <StatusBadge
                    label={priorityLabel(authorization.priority)}
                    variant={authorization.priority}
                  />
                </td>
                <td className="py-3.5 pr-4 align-middle">
                  <Link
                    href={`/patients/${patient.id}`}
                    className="font-semibold text-[#0c2340] underline decoration-[#0c2340]/40 underline-offset-4 hover:decoration-[#0c2340]"
                  >
                    {patient.displayName}
                  </Link>
                  <p className="mt-0.5 text-sm text-slate-500">{patient.id}</p>
                </td>
                <td className="py-3.5 pr-4 align-middle text-slate-700">
                  {patient.program}
                </td>
                <td className="py-3.5 pr-4 align-middle text-slate-700">
                  {authorization.service}
                </td>
                <td className="py-3.5 pr-4 align-middle text-slate-700">
                  {patient.insurance.primaryPayer}
                </td>
                <td className="py-3.5 pr-4 align-middle">
                  <OperationalBadge
                    label={authorization.queueStatus}
                    tone={queueStatusTone(authorization.queueStatus)}
                  />
                </td>
                <td className="py-3.5 pr-4 align-middle text-slate-700">
                  {authorization.nextAction.summary}
                </td>
                <td className="py-3.5 pr-4 align-middle text-slate-700">
                  {authorization.owner}
                </td>
                <td
                  className={`py-3.5 pr-4 align-middle ${dueClass(authorization.dueDate, authorization.priority)}`}
                >
                  {authorization.dueDate}
                </td>
                <td className="py-3.5 pr-4 align-middle text-slate-700">
                  {authorization.lastUpdatedLabel}
                </td>
                <td className="py-3.5 align-middle">
                  <Link
                    href={`/prior-authorizations/${authorization.id}`}
                    className="inline-flex rounded-md bg-[#0c2340] px-3 py-1.5 text-sm font-medium whitespace-nowrap text-white hover:bg-[#16365c]"
                  >
                    Open Authorization
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-slate-600">
          No fictional authorization records match this search.
        </p>
      ) : null}
    </section>
  );
}
