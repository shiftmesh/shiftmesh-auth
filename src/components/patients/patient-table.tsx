import Link from "next/link";
import { formatPatientTimestamp } from "@/lib/patients/format";
import type { OrganizationPatient } from "@/lib/patients/types";

export function PatientTable({
  patients,
  query,
  matchCount,
}: {
  patients: OrganizationPatient[];
  query: string;
  matchCount: number;
}) {
  const summary = query
    ? `Showing ${patients.length} of ${matchCount} matches.`
    : `Showing ${patients.length} patients in this organization.`;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <header className="mb-5">
        <h2 className="text-lg font-semibold text-slate-900">Patient roster</h2>
        <p className="mt-1 text-[15px] text-slate-600">{summary}</p>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-left text-[15px] leading-6">
          <caption className="sr-only">
            Patients in the signed-in organization, with code, program, and last update
          </caption>
          <colgroup>
            <col className="w-[34%]" />
            <col className="w-[10rem]" />
            <col className="w-[24%]" />
            <col className="w-[14rem]" />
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
                    href={`/patients/${patient.patientCode}`}
                    className="text-base font-semibold text-[#0c2340] underline decoration-[#0c2340]/40 underline-offset-4 hover:decoration-[#0c2340]"
                  >
                    {patient.displayName}
                  </Link>
                </td>
                <td className="py-3.5 pr-3 align-middle whitespace-nowrap text-slate-700">
                  {patient.patientCode}
                </td>
                <td className="py-3.5 pr-3 align-middle text-slate-700">{patient.program}</td>
                <td className="py-3.5 align-middle whitespace-nowrap text-slate-700">
                  {formatPatientTimestamp(patient.updatedAt)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {patients.length === 0 ? (
        <p className="mt-4 text-sm text-slate-600">No patients match this search.</p>
      ) : null}
    </section>
  );
}
