import Link from "next/link";
import { StatusBadge, priorityLabel } from "@/components/dashboard/status-badge";
import {
  OperationalBadge,
  vobBadgeTone,
} from "@/components/patients/operational-badge";
import { nextActionEmphasis } from "@/lib/authorization-display";
import type { OperationalPatient, VobStatus } from "@/types/patient";
import type { PaRequirementAnswer, QueueVobStatus, VobWorkspaceRecord } from "@/types/vob-workspace";

function paTone(value: PaRequirementAnswer) {
  if (value === "YES") {
    return "attention" as const;
  }
  if (value === "UNKNOWN") {
    return "warning" as const;
  }
  return "positive" as const;
}

function eligibilityTone(status: string) {
  if (status === "Active") {
    return "positive" as const;
  }
  if (status === "Inactive" || status === "Unable to Verify") {
    return "negative" as const;
  }
  return "warning" as const;
}

function queueVobTone(status: QueueVobStatus) {
  if (status === "Needs Review") {
    return "warning" as const;
  }
  return vobBadgeTone(status as VobStatus);
}

function dueClass(dueDate: string, priority: VobWorkspaceRecord["priority"]) {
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

export function VobWorkQueue({
  rows,
}: {
  rows: { patient: OperationalPatient; vob: VobWorkspaceRecord }[];
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-md">
      <header className="mb-5">
        <h2 className="text-lg font-semibold text-slate-900">VOB Work Queue</h2>
        <p className="mt-1 text-[15px] text-slate-600">
          Patients requiring insurance verification or benefits review.
        </p>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-left text-[15px] leading-6">
          <caption className="sr-only">
            Fictional VOB work queue of patients requiring verification
          </caption>
          <colgroup>
            <col className="w-[7rem]" />
            <col className="w-[14%]" />
            <col className="w-[7rem]" />
            <col className="w-[14%]" />
            <col className="w-[8.5rem]" />
            <col className="w-[8.5rem]" />
            <col className="w-[7.5rem]" />
            <col className="w-[8.5rem]" />
            <col className="w-[6.5rem]" />
            <col className="w-[7.5rem]" />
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
                Payer
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium">
                Eligibility
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium">
                VOB Status
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium">
                PA Requirement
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
            {rows.map(({ patient, vob }) => (
              <tr
                key={patient.id}
                className="border-b border-slate-100 last:border-0 hover:bg-slate-50/80"
              >
                <td className="py-3.5 pr-3 align-middle">
                  <StatusBadge
                    label={priorityLabel(vob.priority)}
                    variant={vob.priority}
                  />
                </td>
                <td className="py-3.5 pr-3 align-middle">
                  <Link
                    href={`/patients/${patient.id}`}
                    className="font-semibold text-[#0c2340] underline decoration-[#0c2340]/40 underline-offset-4 hover:decoration-[#0c2340]"
                  >
                    {patient.displayName}
                  </Link>
                </td>
                <td className="py-3.5 pr-3 align-middle text-slate-700">
                  {patient.program}
                </td>
                <td className="py-3.5 pr-3 align-middle text-slate-700">
                  {patient.insurance.primaryPayer}
                </td>
                <td className="py-3.5 pr-3 align-middle">
                  <OperationalBadge
                    label={vob.eligibilityStatus}
                    tone={eligibilityTone(vob.eligibilityStatus)}
                  />
                </td>
                <td className="py-3.5 pr-3 align-middle">
                  <OperationalBadge
                    label={vob.queueStatus}
                    tone={queueVobTone(vob.queueStatus)}
                  />
                </td>
                <td className="py-3.5 pr-3 align-middle">
                  <OperationalBadge
                    label={vob.paRequirement}
                    tone={paTone(vob.paRequirement)}
                  />
                </td>
                <td className="py-3.5 pr-3 align-middle text-slate-700">{vob.owner}</td>
                <td className={`py-3.5 pr-3 align-middle ${dueClass(vob.dueDate, vob.priority)}`}>
                  {vob.dueDate}
                </td>
                <td className="py-3.5 align-middle">
                  <Link
                    href={`/vob/${patient.id}`}
                    className="inline-flex rounded-md bg-[#0c2340] px-3 py-1.5 text-sm font-medium whitespace-nowrap text-white hover:bg-[#16365c]"
                  >
                    Open VOB
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-slate-600">
          No fictional VOB records match this search.
        </p>
      ) : null}
    </section>
  );
}
