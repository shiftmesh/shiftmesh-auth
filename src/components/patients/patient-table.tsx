import Link from "next/link";
import {
  OperationalBadge,
  authorizationBadgeTone,
  vobBadgeTone,
} from "@/components/patients/operational-badge";
import { nextActionEmphasis } from "@/lib/authorization-display";
import type { OperationalPatient } from "@/types/patient";

function nextActionClass(patient: OperationalPatient) {
  const emphasis = nextActionEmphasis(patient.nextAction);
  if (emphasis === "critical") {
    return "font-semibold text-red-800";
  }
  if (emphasis === "urgent") {
    return "font-semibold text-orange-800";
  }
  if (emphasis === "high") {
    return "font-medium text-amber-900";
  }
  return "text-slate-800";
}

export function PatientTable({ patients }: { patients: OperationalPatient[] }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <header className="mb-5">
        <h2 className="text-lg font-semibold text-slate-900">Patient roster</h2>
        <p className="mt-1 text-[15px] text-slate-600">
          Showing {patients.length} fictional demo records. Organization census
          remains 1,248 in this prototype.
        </p>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-left text-[15px] leading-6">
          <caption className="sr-only">
            Fictional patients and operational VOB and authorization status
          </caption>
          <colgroup>
            <col className="w-[14%]" />
            <col className="w-[7.5rem]" />
            <col className="w-[7rem]" />
            <col className="w-[13%]" />
            <col className="w-[9.5rem]" />
            <col className="w-[13rem]" />
            <col />
            <col className="w-[7.5rem]" />
          </colgroup>
          <thead>
            <tr className="border-b border-slate-200 text-xs tracking-wide text-slate-500 uppercase">
              <th scope="col" className="py-2.5 pr-3 font-medium">
                Patient
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium">
                Patient ID
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium">
                Program
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium">
                Primary Payer
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium">
                VOB Status
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium">
                Authorization Status
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium">
                Next Action
              </th>
              <th scope="col" className="py-2.5 font-medium">
                Last Updated
              </th>
            </tr>
          </thead>
          <tbody>
            {patients.map((patient) => (
              <tr
                key={patient.id}
                className="border-b border-slate-100 last:border-0 hover:bg-slate-50/80"
              >
                <td className="py-3.5 pr-3 align-middle">
                  <Link
                    href={`/patients/${patient.id}`}
                    className="text-base font-semibold text-[#0c2340] underline decoration-[#0c2340]/40 underline-offset-4 hover:decoration-[#0c2340]"
                  >
                    {patient.displayName}
                  </Link>
                </td>
                <td className="py-3.5 pr-3 align-middle whitespace-nowrap text-slate-700">
                  {patient.id}
                </td>
                <td className="py-3.5 pr-3 align-middle text-slate-700">
                  {patient.program}
                </td>
                <td className="py-3.5 pr-3 align-middle text-slate-700">
                  {patient.insurance.primaryPayer}
                </td>
                <td className="py-3.5 pr-3 align-middle">
                  <OperationalBadge
                    label={patient.vobStatus}
                    tone={vobBadgeTone(patient.vobStatus)}
                  />
                </td>
                <td className="py-3.5 pr-3 align-middle">
                  <OperationalBadge
                    label={patient.authorizationStatus}
                    tone={authorizationBadgeTone(patient.authorizationStatus)}
                  />
                </td>
                <td className={`py-3.5 pr-3 align-middle ${nextActionClass(patient)}`}>
                  {patient.nextAction.summary}
                </td>
                <td className="py-3.5 align-middle whitespace-nowrap text-slate-700">
                  {patient.lastUpdated}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {patients.length === 0 ? (
        <p className="mt-4 text-sm text-slate-600">
          No fictional demo records match this search.
        </p>
      ) : null}
    </section>
  );
}
